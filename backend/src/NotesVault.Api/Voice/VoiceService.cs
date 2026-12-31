using System.Text;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Ai;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Voice;

public static class VoiceStatus
{
	public const string Queued = "queued";
	public const string Downloading = "downloading";
	public const string Transcribing = "transcribing";
	public const string Summarizing = "summarizing";
	/// <summary>The text is there, but not in the note yet.</summary>
	public const string Ready = "ready";
	public const string Failed = "failed";
}

public record VoiceStatusDto(bool Enabled, string Model);

/// <param name="Converted">The browser has uploaded a converted copy, because the server cannot read the file itself.</param>
public record VoiceJobRequest(Guid Id, string? AudioPath, string? NotePath, string? Language, bool Speakers, bool Summarize, bool Converted);

public record VoiceJobDto(Guid Id, Guid VaultId, string AudioPath, string NotePath, string Status, int Progress, string? Message, string? Result,
	string? TranscriptPath, long CreatedAt);

public record VoiceAdminRequest(bool Enabled, string? Model);

public record VoiceAdminDto(bool Enabled, string Model, List<VoiceModelDto> Models);

public record VoiceModelDto(string Id, string Name, string Description, long Bytes, bool Downloaded);

/// <summary>
/// Recordings on their way to text. The browser puts a placeholder into a note and adds a job; <see cref="VoiceWorker"/> does
/// the work. The app that is open then puts the text in place of the placeholder, since the note may be being edited there;
/// when no app does, the server does it itself.
/// </summary>
public partial class VoiceService(NotesDbContext db, VaultService vaults, ServerSettingsService settings, AiService ai, AiClient aiClient,
	SpeechModels models, VoiceQueue queue, TimeProvider time, ILogger<VoiceService> log)
{
	public const long MaxConvertedBytes = 500L * 1024 * 1024; // 4.5 hours
	/// <summary>All converted copies of one user together: two of the longest, or many usual ones.</summary>
	public const long MaxUploadedBytes = 2 * MaxConvertedBytes;
	public const int MaxOpenJobs = 30;

	/// <summary>Shorter texts go into the note as they are.</summary>
	public const int ShortText = 700;

	/// <summary>How long an open app has to put the text into the note.</summary>
	public static readonly TimeSpan Grace = TimeSpan.FromSeconds(45);

	private const string ModelKey = "voice.model";

	private DateTime Now => time.GetUtcNow().UtcDateTime;

	private string UploadFile(Guid userId, Guid id) => Path.Combine(models.Root, "uploads", $"{userId:N}-{id:N}.wav");

	public static string Placeholder(Guid id) => $"<!--voice:{id:D}-->";

	// ---------- settings ----------

	public async Task<VoiceStatusDto> GetStatusAsync(CancellationToken ct = default)
	{
		var model = await settings.GetValueAsync(ModelKey, ct);
		return new VoiceStatusDto(await settings.IsOnAsync(Features.Voice, ct),
			SpeechModels.All.Any(m => m.Id == model) ? model! : SpeechModels.Default);
	}

	public async Task<VoiceAdminDto> GetAdminAsync(CancellationToken ct)
	{
		var status = await GetStatusAsync(ct);
		return new VoiceAdminDto(status.Enabled, status.Model,
			SpeechModels.All.Select(m => new VoiceModelDto(m.Id, m.Name, m.Description, m.Bytes, models.IsDownloaded(m.Id))).ToList());
	}

	public async Task<VoiceAdminDto> UpdateAdminAsync(VoiceAdminRequest request, CancellationToken ct)
	{
		if (SpeechModels.All.All(m => m.Id != request.Model))
		{
			throw new VaultException(VaultError.BadRequest, "Unknown speech model.");
		}

		await settings.SetAsync(Features.Voice.Key, request.Enabled ? "true" : "false", ct);
		await settings.SetAsync(ModelKey, request.Model!, ct);
		await db.SaveChangesAsync(ct);
		return await GetAdminAsync(ct);
	}

	// ---------- jobs, as the browser sees them ----------

	public async Task<List<VoiceJobDto>> ListAsync(Guid userId, CancellationToken ct) =>
		(await db.VoiceJobs.AsNoTracking().Where(j => j.UserId == userId).OrderBy(j => j.CreatedAt).ToListAsync(ct)).Select(ToDto).ToList();

	public async Task SaveConvertedAsync(Guid userId, Guid id, long from, Stream body, CancellationToken ct)
	{
		await EnsureEnabledAsync(ct);
		var file = UploadFile(userId, id);
		Directory.CreateDirectory(Path.GetDirectoryName(file)!);
		RemoveOldUploads(Path.GetDirectoryName(file)!);
		if (new DirectoryInfo(Path.GetDirectoryName(file)!).EnumerateFiles($"{userId:N}-*").Where(f => f.FullName != Path.GetFullPath(file)).Sum(f => f.Length) >= MaxUploadedBytes)
		{
			throw new VaultException(VaultError.BadRequest, "Too many recordings are waiting already. Try again when some are done.");
		}

		await using var output = new FileStream(file, FileMode.OpenOrCreate, FileAccess.Write, FileShare.None);
		if (from < 0 || from > output.Length || from >= MaxConvertedBytes)
		{
			throw new VaultException(VaultError.BadRequest, from >= MaxConvertedBytes ? "This recording is too long." : "A part of the recording is missing.");
		}

		// A part that was cut off can be sent again.
		output.SetLength(from);
		output.Position = from;
		await body.CopyToAsync(output, ct);
	}

	/// <summary>Uploads without a job: the browser was closed in between.</summary>
	private void RemoveOldUploads(string folder)
	{
		foreach (var old in new DirectoryInfo(folder).EnumerateFiles().Where(f => f.LastWriteTimeUtc < DateTime.UtcNow.AddDays(-7)))
		{
			old.Delete();
		}
	}

	public async Task<VoiceJobDto> AddAsync(Guid userId, Guid vaultId, VoiceJobRequest request, CancellationToken ct)
	{
		await EnsureEnabledAsync(ct);
		var (_, audio) = await vaults.FindFileAsync(userId, vaultId, request.AudioPath, ct);
		var note = VaultPath.Normalize(request.NotePath);
		if (request.Converted && await vaults.IsLockedAsync(vaultId, audio, ct) && !await db.VoiceJobs.AnyAsync(j => j.Id == request.Id, ct))
		{
			File.Delete(UploadFile(userId, request.Id)); // locked while the copy was on its way
		}

		await vaults.EnsureNotLockedAsync(vaultId, audio, ct);
		await vaults.EnsureNotLockedAsync(vaultId, note, ct);
		var language = request.Language ?? "";
		if (request.Id == Guid.Empty || !note.EndsWith(".md", StringComparison.OrdinalIgnoreCase) || !LanguageCode().IsMatch(language)
			|| (request.Converted && !File.Exists(UploadFile(userId, request.Id))))
		{
			throw new VaultException(VaultError.BadRequest, "This recording cannot be transcribed.");
		}

		if (await db.VoiceJobs.CountAsync(j => j.UserId == userId, ct) >= MaxOpenJobs)
		{
			throw new VaultException(VaultError.BadRequest, "Too many recordings are waiting already. Try again when some are done.");
		}

		if (await db.VoiceJobs.AnyAsync(j => j.Id == request.Id, ct))
		{
			throw new VaultException(VaultError.Conflict, "This recording is being transcribed already.");
		}

		var job = new VoiceJob
		{
			Id = request.Id, UserId = userId, VaultId = vaultId, AudioPath = audio, NotePath = note, Language = language,
			Speakers = request.Speakers, Summarize = request.Summarize, Status = VoiceStatus.Queued, CreatedAt = Now,
		};
		db.VoiceJobs.Add(job);
		await db.SaveChangesAsync(ct);
		queue.Wake();
		return ToDto(job);
	}

	public async Task RetryAsync(Guid userId, Guid id, CancellationToken ct)
	{
		await EnsureEnabledAsync(ct);
		var job = await FindAsync(userId, id, ct);
		if (job.Status == VoiceStatus.Failed)
		{
			(job.Status, job.Progress, job.Message) = (VoiceStatus.Queued, 0, null);
			await db.SaveChangesAsync(ct);
			queue.Wake();
		}
	}

	/// <summary>
	/// A folder that gets locked leaves no copy of its recordings behind that can be heard, also when none is transcribed at
	/// the moment. A text that is ready is about to go into its note, or is deleted with its job: see <see cref="ApplyOverdueAsync"/>.
	/// </summary>
	public async Task ForgetLockedAsync(CancellationToken ct)
	{
		foreach (var job in await db.VoiceJobs.AsNoTracking().Where(j => j.Status != VoiceStatus.Ready).ToListAsync(ct))
		{
			var upload = UploadFile(job.UserId, job.Id);
			if ((job.Status == VoiceStatus.Failed && !File.Exists(upload)) || !await vaults.IsLockedAsync(job.VaultId, job.AudioPath, ct))
			{
				continue;
			}

			queue.Cancel(job.Id);
			await SetAsync(job.Id, VoiceStatus.Failed, 0, "The recording is in a locked folder now, so it was not transcribed.", ct);
			File.Delete(upload);
		}
	}

	/// <summary>Stops a job, or removes one that is finished.</summary>
	public async Task RemoveAsync(Guid userId, Guid id, CancellationToken ct)
	{
		var job = await FindAsync(userId, id, ct);
		queue.Cancel(id);
		await DeleteAsync(job, ct);
	}

	private async Task DeleteAsync(VoiceJob job, CancellationToken ct)
	{
		await db.VoiceJobs.Where(j => j.Id == job.Id).ExecuteDeleteAsync(ct);
		File.Delete(UploadFile(job.UserId, job.Id));
	}

	private async Task<VoiceJob> FindAsync(Guid userId, Guid id, CancellationToken ct) =>
		await db.VoiceJobs.FirstOrDefaultAsync(j => j.Id == id && j.UserId == userId, ct)
		?? throw new VaultException(VaultError.NotFound, "This recording is not being transcribed.");

	private async Task EnsureEnabledAsync(CancellationToken ct)
	{
		if (!(await GetStatusAsync(ct)).Enabled)
		{
			throw new VaultException(VaultError.BadRequest, "Voice notes are turned off on this server.");
		}
	}

	private static VoiceJobDto ToDto(VoiceJob j) => new(j.Id, j.VaultId, j.AudioPath, j.NotePath, j.Status, j.Progress, j.Message, j.Result,
		j.TranscriptPath, j.CreatedAt.ToUnixMs());

	// ---------- the work ----------

	/// <summary>Jobs that were interrupted when the server stopped start again.</summary>
	public Task RequeueInterruptedAsync(CancellationToken ct) =>
		db.VoiceJobs.Where(j => j.Status == VoiceStatus.Downloading || j.Status == VoiceStatus.Transcribing || j.Status == VoiceStatus.Summarizing)
			.ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, VoiceStatus.Queued).SetProperty(j => j.Progress, 0), ct);

	public async Task<Guid?> NextAsync(CancellationToken ct) =>
		(await GetStatusAsync(ct)).Enabled
			? await db.VoiceJobs.AsNoTracking().Where(j => j.Status == VoiceStatus.Queued).OrderBy(j => j.CreatedAt).Select(j => (Guid?)j.Id).FirstOrDefaultAsync(ct)
			: null;

	public async Task RunAsync(Guid id, ISpeechEngine engine, CancellationToken ct)
	{
		if (await db.VoiceJobs.AsNoTracking().FirstOrDefaultAsync(j => j.Id == id, ct) is not { } job)
		{
			return;
		}

		string? copy = null;
		try
		{
			// The lock may be newer than the job.
			await vaults.EnsureNotLockedAsync(job.VaultId, job.AudioPath, ct);
			var upload = UploadFile(job.UserId, job.Id);
			var file = upload;
			if (!File.Exists(upload))
			{
				var (bytes, _) = await vaults.ReadBinaryAsync(job.UserId, job.VaultId, job.AudioPath, ct);
				if (!AudioReader.IsSupported(bytes))
				{
					throw new SpeechException("The server cannot read this kind of recording.");
				}

				Directory.CreateDirectory(Path.GetDirectoryName(upload)!);
				file = copy = Path.ChangeExtension(upload, ".audio");
				await File.WriteAllBytesAsync(file, bytes, ct);
			}

			var said = await TranscribeAsync(engine, job, file, ct);
			await FinishAsync(job, said, ct);
		}
		catch (Exception e) when (e is SpeechException or VaultException)
		{
			await SetAsync(id, VoiceStatus.Failed, 0, e.Message, CancellationToken.None);
		}
		catch (Exception e) when (!ct.IsCancellationRequested)
		{
			log.LogError(e, "Could not transcribe a recording");
			await SetAsync(id, VoiceStatus.Failed, 0, "Something went wrong while transcribing. The server's log says what.", CancellationToken.None);
		}
		finally
		{
			if (copy is not null)
			{
				File.Delete(copy);
			}
		}
	}

	private async Task<List<SpokenText>> TranscribeAsync(ISpeechEngine engine, VoiceJob job, string file, CancellationToken ct)
	{
		// Reported from other threads, and far more often than anyone looks: written one at a time.
		(string Stage, int Percent) latest = (VoiceStatus.Transcribing, 0), written = default;
		var model = (await GetStatusAsync(ct)).Model;
		var work = engine.TranscribeAsync(file, model, job.Language, job.Speakers, (stage, done) => latest = (stage, (int)(done * 100)), ct);
		while (true)
		{
			var finished = await Task.WhenAny(work, Task.Delay(TimeSpan.FromSeconds(1), ct)) == work;
			if (finished)
			{
				return await work;
			}

			ct.ThrowIfCancellationRequested();
			var now = latest;
			if (now != written)
			{
				await SetAsync(job.Id, now.Stage, now.Percent, null, ct);
				written = now;
			}
		}
	}

	private Task SetAsync(Guid id, string status, int progress, string? message, CancellationToken ct) =>
		db.VoiceJobs.Where(j => j.Id == id).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, status)
			.SetProperty(j => j.Progress, progress).SetProperty(j => j.Message, message), ct);

	private async Task FinishAsync(VoiceJob job, List<SpokenText> said, CancellationToken ct)
	{
		if (said.Count == 0)
		{
			await SaveResultAsync(job, "*Nothing was said in this recording.*", null, null, ct);
			return;
		}

		var plain = PlainText(said);
		var brief = plain.Length <= ShortText;
		string? notes = null, message = null;
		if (job.Summarize)
		{
			await SetAsync(job.Id, VoiceStatus.Summarizing, 0, null, ct);
			(notes, message) = await SummarizeAsync(job.UserId, plain, brief, ct);
		}

		if (brief)
		{
			await SaveResultAsync(job, Join(plain, notes), null, message, ct);
			return;
		}

		await vaults.EnsureNotLockedAsync(job.VaultId, job.AudioPath, ct);
		var transcript = await WriteTranscriptAsync(job, said, ct);
		await SaveResultAsync(job, Join(notes, $"[[{transcript[..^3]}|Transcript]]"), transcript, message, ct);
	}

	private static string Join(params string?[] parts) => string.Join("\n\n", parts.Where(p => !string.IsNullOrWhiteSpace(p)));

	private async Task SaveResultAsync(VoiceJob job, string result, string? transcript, string? message, CancellationToken ct)
	{
		await db.VoiceJobs.Where(j => j.Id == job.Id).ExecuteUpdateAsync(s => s
			.SetProperty(j => j.Status, VoiceStatus.Ready).SetProperty(j => j.Progress, 100).SetProperty(j => j.Result, result)
			.SetProperty(j => j.TranscriptPath, transcript).SetProperty(j => j.Message, message).SetProperty(j => j.ReadyAt, Now), ct);
		File.Delete(UploadFile(job.UserId, job.Id));
	}

	/// <summary>The transcript is there in any case, so a failing AI only leaves a message.</summary>
	private async Task<(string? Notes, string? Message)> SummarizeAsync(Guid userId, string text, bool brief, CancellationToken ct)
	{
		try
		{
			var target = await ai.GetTargetAsync(userId, ct);
			var answer = new StringBuilder();
			await foreach (var part in aiClient.StreamAsync(target, AiPrompts.BuildVoice(text, brief), ct))
			{
				answer.Append(part);
			}

			var notes = WithoutLoading(answer.ToString().Trim());
			return (notes is "NONE" or "" ? null : notes, null);
		}
		catch (Exception e) when (!ct.IsCancellationRequested)
		{
			var reason = e is VaultException ? e.Message : AiClient.Describe(e);
			if (reason is null)
			{
				log.LogError(e, "Could not summarize a recording");
			}

			return (null, $"The recording was transcribed, but not summarized: {reason ?? "the AI request failed."}");
		}
	}

	/// <summary>
	/// Takes out what would load an address when the note is opened: pictures, and HTML. Whoever speaks in a recording could
	/// otherwise make the AI write one that sends the text away.
	/// </summary>
	public static string WithoutLoading(string text) => HtmlTag().Replace(PictureSign().Replace(text, ""), "&lt;");

	[GeneratedRegex(@"!+(?=\[)")]
	private static partial Regex PictureSign();

	[GeneratedRegex("<(?=[a-zA-Z/!?])")]
	private static partial Regex HtmlTag();

	private async Task<string> WriteTranscriptAsync(VoiceJob job, List<SpokenText> said, CancellationToken ct)
	{
		var name = VaultPath.Parent(job.AudioPath) is { } folder ? job.AudioPath[(folder.Length + 1)..] : job.AudioPath;
		var stem = Path.ChangeExtension(job.AudioPath, null);
		var text = $"![[{name}]]\n\n{Transcript(said)}\n";
		for (var i = 0; ; i++)
		{
			try
			{
				// Version 0 is one that no file has, so this never overwrites anything.
				return (await vaults.WriteTextAsync(job.UserId, job.VaultId, $"{stem}{(i == 0 ? "" : $" {i}")}.md", text, 0, ct)).Path;
			}
			catch (VaultException e) when (e.Error == VaultError.Conflict && i < 100)
			{
				db.ChangeTracker.Clear();
			}
		}
	}

	// ---------- texts ----------

	private static string Speaker(SpokenText s) => $"Speaker {s.Speaker + 1}";

	/// <summary>For the AI, and for a note when it is short.</summary>
	public static string PlainText(List<SpokenText> said)
	{
		if (said.All(s => s.Speaker is null))
		{
			return string.Join(' ', said.Select(s => s.Text));
		}

		var several = said.Select(s => s.Speaker).Distinct().Count() > 1;
		return several ? string.Join("\n\n", said.Select(s => $"**{Speaker(s)}:** {s.Text}")) : string.Join(' ', said.Select(s => s.Text));
	}

	public static string Transcript(List<SpokenText> said) => string.Join("\n\n", said.Select(s =>
	{
		var at = TimeSpan.FromSeconds(s.Start);
		var clock = said[^1].Start >= 3600 ? $"{(int)at.TotalHours}:{at:mm\\:ss}" : $"{at:mm\\:ss}";
		return s.Speaker is null ? $"**{clock}** {s.Text}" : $"**{clock} · {Speaker(s)}:** {s.Text}";
	}));

	[GeneratedRegex("^([a-z]{2,3})?$")]
	private static partial Regex LanguageCode();

	// ---------- into the note, when no app is open ----------

	public async Task ApplyOverdueAsync(CancellationToken ct)
	{
		var before = Now - Grace;
		foreach (var job in await db.VoiceJobs.AsNoTracking().Where(j => j.Status == VoiceStatus.Ready && j.ReadyAt < before).ToListAsync(ct))
		{
			try
			{
				await ApplyAsync(job, ct);
			}
			catch (VaultException e) when (e.Error == VaultError.Conflict)
			{
				db.ChangeTracker.Clear(); // edited this moment: next time
				continue;
			}
			catch (VaultException)
			{
				db.ChangeTracker.Clear(); // the note or the vault is gone, or in a locked folder now
			}

			await DeleteAsync(job, ct);
		}
	}

	private async Task ApplyAsync(VoiceJob job, CancellationToken ct)
	{
		await vaults.EnsureNotLockedAsync(job.VaultId, job.NotePath, ct);
		var note = await vaults.ReadTextAsync(job.UserId, job.VaultId, job.NotePath, ct);
		if (Insert(note.Content, job.Id, job.Result!) is { } text)
		{
			await vaults.WriteTextAsync(job.UserId, job.VaultId, job.NotePath, text, note.Version, ct);
		}
	}

	/// <summary>Replaces the line with the placeholder; null when it is not there any more.</summary>
	public static string? Insert(string note, Guid id, string result)
	{
		var at = note.IndexOf(Placeholder(id), StringComparison.OrdinalIgnoreCase);
		if (at < 0)
		{
			return null;
		}

		var start = at == 0 ? 0 : note.LastIndexOf('\n', at - 1) + 1;
		var end = note.IndexOf('\n', at) is var next and >= 0 ? next : note.Length;
		return note[..start] + result + note[end..];
	}
}
