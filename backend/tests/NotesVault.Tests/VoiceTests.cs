using System.Net;
using System.Net.Http.Json;
using System.Text;
using Concentus;
using Concentus.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NotesVault.Api.Vaults;
using NotesVault.Api.Voice;
using NotesVault.Data;

namespace NotesVault.Tests;

public sealed class VoiceTests(ApiFactory server) : IClassFixture<ApiFactory>
{
	private static readonly string Long = string.Join(' ', Enumerable.Repeat("We talked about the garden and the new fence at length.", 20));

	// ---------- helpers ----------

	private static byte[] Wav(int samples)
	{
		var data = new MemoryStream();
		var w = new BinaryWriter(data);
		w.Write("RIFF"u8); w.Write(36 + samples * 2); w.Write("WAVEfmt "u8); w.Write(16); w.Write((short)1); w.Write((short)1);
		w.Write(16000); w.Write(32000); w.Write((short)2); w.Write((short)16); w.Write("data"u8); w.Write(samples * 2);
		for (var i = 0; i < samples; i++)
		{
			w.Write((short)(Math.Sin(i * 0.2) * 12000));
		}

		return data.ToArray();
	}

	/// <summary>What a browser records: sizes of the outer parts left open.</summary>
	private static byte[] WebM(int packets, byte[]? codec = null)
	{
		OpusCodecFactory.AttemptToUseNativeLibrary = false;
		using var encoder = OpusCodecFactory.CreateEncoder(48000, 1, OpusApplication.OPUS_APPLICATION_AUDIO);
		var data = new MemoryStream();
		void Write(params byte[] bytes) => data.Write(bytes);
		Write(0x1A, 0x45, 0xDF, 0xA3, 0x84, 0x42, 0x86, 0x81, 1);
		Write(0x18, 0x53, 0x80, 0x67, 0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF);
		codec ??= "A_OPUS"u8.ToArray();
		byte[] track = [0xD7, 0x81, 1, 0x86, (byte)(0x80 | codec.Length), .. codec, 0x83, 0x81, 2];
		Write([0x16, 0x54, 0xAE, 0x6B, (byte)(0x80 | (track.Length + 2)), 0xAE, (byte)(0x80 | track.Length), .. track]);
		Write(0x1F, 0x43, 0xB6, 0x75, 0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xE7, 0x81, 0);
		var sound = Enumerable.Range(0, 960).Select(i => (float)Math.Sin(i * 0.05) * 0.4f).ToArray();
		var packet = new byte[1500];
		for (var i = 0; i < packets; i++)
		{
			var size = encoder.Encode(sound, 960, packet, packet.Length) + 4;
			Write([0xA3, (byte)(0x40 | (size >> 8)), (byte)size, 0x81, (byte)(i * 20 >> 8), (byte)(i * 20), 0x80, .. packet[..(size - 4)]]);
		}

		return data.ToArray();
	}

	private sealed record Desk(HttpClient Client, Guid Vault, Guid Job);

	/// <summary>A vault with a recording and a note that waits for its text.</summary>
	private async Task<Desk> DeskAsync(string note = "# Today\n\n{0}\n\nafter", byte[]? audio = null)
	{
		var client = await server.UserClientAsync();
		var vault = (await (await client.PostAsJsonAsync("/api/vaults", new { name = "V" })).Content.ReadFromJsonAsync<VaultDto>())!.Id;
		var job = Guid.NewGuid();
		(await client.PutAsync($"/api/vaults/{vault}/raw?path=Recordings/One.webm", new ByteArrayContent(audio ?? WebM(5)))).EnsureSuccessStatusCode();
		await WriteAsync(client, vault, "Day.md", string.Format(note, $"*Transcribing…* {VoiceService.Placeholder(job)}"));
		return new Desk(client, vault, job);
	}

	private static async Task WriteAsync(HttpClient client, Guid vault, string path, string content) =>
		(await client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path, content })).EnsureSuccessStatusCode();

	private static async Task<string> ReadAsync(Desk d, string path) =>
		(await d.Client.GetFromJsonAsync<FileContentDto>($"/api/vaults/{d.Vault}/files?path={Uri.EscapeDataString(path)}"))!.Content;

	private static Task<HttpResponseMessage> AddAsync(Desk d, bool summarize = false, bool speakers = false, string language = "", bool converted = false,
		string audioPath = "recordings/one.webm", string notePath = "Day.md") => d.Client.PostAsJsonAsync($"/api/vaults/{d.Vault}/voice/jobs",
		new { id = d.Job, audioPath, notePath, language, speakers, summarize, converted });

	private static async Task<VoiceJobDto?> JobAsync(Desk d) => (await d.Client.GetFromJsonAsync<List<VoiceJobDto>>("/api/voice/jobs"))!.SingleOrDefault();

	private static async Task<VoiceJobDto> UntilAsync(Desk d, params string[] statuses)
	{
		for (var i = 0; i < 300; i++)
		{
			if (await JobAsync(d) is { } job && statuses.Contains(job.Status))
			{
				return job;
			}

			await Task.Delay(50);
		}

		throw new TimeoutException($"Still {(await JobAsync(d))?.Status}");
	}

	private static async Task FailsAsync(Task<HttpResponseMessage> request, string expected)
	{
		var response = await request;
		Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
		Assert.Contains(expected, await response.Content.ReadAsStringAsync());
	}

	private async Task ApplyOverdueAsync(Desk d, TimeSpan age)
	{
		await using var scope = server.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<NotesDbContext>();
		await db.VoiceJobs.Where(j => j.Id == d.Job).ExecuteUpdateAsync(s => s.SetProperty(j => j.ReadyAt, DateTime.UtcNow - age));
		await scope.ServiceProvider.GetRequiredService<VoiceService>().ApplyOverdueAsync(default);
	}

	// ---------- reading sound ----------

	[Fact]
	public void Recordings_are_read_also_when_their_end_is_missing()
	{
		int Samples(byte[] file) => new AudioReader(new MemoryStream(file)).Read().Sum(b => b.Length);
		Assert.Equal(40000, Samples(Wav(40000)));
		Assert.Equal(50 * 320, Samples(WebM(50)));
		Assert.InRange(Samples(WebM(50)[..^40]), 40 * 320, 49 * 320);
		Assert.True(new AudioReader(new MemoryStream(WebM(50))).Read().SelectMany(b => b).Max() > 0.2f);
		Assert.Throws<InvalidDataException>(() => Samples(WebM(3, "A_VORBIS"u8.ToArray())));
		Assert.Throws<InvalidDataException>(() => Samples("not sound at all"u8.ToArray()));
		Assert.Throws<InvalidDataException>(() => Samples([]));
	}

	// ---------- texts ----------

	[Theory]
	[InlineData(" Hello there. ", "Hello there.")]
	[InlineData("(speaking in foreign language)", "")]
	[InlineData("[Music] ♪ la ♪", "")]
	[InlineData(" . ", "")]
	[InlineData("no no no", "no no no")]
	[InlineData("Can you hear me? Can you hear me?", "Can you hear me? Can you hear me?")]
	[InlineData("So thank you thank you thank you thank you thank you", "So thank you")]
	[InlineData("Can you give me an example? Can you give me an example? Can you give me an example? Can you give", "Can you give me an example?")]
	[InlineData("شكرا لكم شكرا لكم شكرا لكم شكرا لكم", "شكرا لكم")]
	public void Made_up_words_are_removed(string heard, string expected) => Assert.Equal(expected, Transcriber.Clean(heard));

	[Fact]
	public void Turns_are_joined_by_speaker_and_kept_short_enough()
	{
		var turns = Transcriber.JoinTurns([new(0, 5, 7), new(5.5, 9, 7), new(6, 6.5, 2), new(10, 70, 2), new(70.1, 70.2, 7), new(80, 82, 7)]);
		Assert.Equal([(0.0, 9.0, 0), (10.0, 37.0, 1), (37.0, 64.0, 1), (64.0, 70.0, 1), (80.0, 82.0, 0)], turns.Select(t => (t.Start, t.End, t.Speaker)));
	}

	[Fact]
	public void A_transcript_has_times_and_speakers()
	{
		Assert.Equal("**00:05** a\n\n**01:15** b", VoiceService.Transcript([new(5, null, "a"), new(75, null, "b")]));
		Assert.Equal("**0:00:05 · Speaker 1:** a\n\n**1:01:15 · Speaker 2:** b", VoiceService.Transcript([new(5, 0, "a"), new(3675, 1, "b")]));
		Assert.Equal("a b", VoiceService.PlainText([new(5, 0, "a"), new(75, 0, "b")]));
	}

	// ---------- jobs ----------

	[Fact]
	public async Task A_short_recording_becomes_text_in_the_note()
	{
		var d = await DeskAsync();
		server.Speech.Hears(new SpokenText(0, null, "Buy milk."), new SpokenText(3, null, "Call Sam."));
		(await AddAsync(d, language: "en")).EnsureSuccessStatusCode();
		var job = await UntilAsync(d, "ready");
		Assert.Equal(("Buy milk. Call Sam.", null, "Recordings/One.webm"), (job.Result, job.TranscriptPath, job.AudioPath));
		Assert.Contains(server.Speech.Calls, c => c.Language == "en" && c.Model == "small" && c.Audio.Length > 100);

		// An open app has some time to do it itself.
		await ApplyOverdueAsync(d, TimeSpan.FromSeconds(5));
		Assert.Contains("Transcribing", await ReadAsync(d, "Day.md"));
		await ApplyOverdueAsync(d, TimeSpan.FromMinutes(2));
		Assert.Equal("# Today\n\nBuy milk. Call Sam.\n\nafter", await ReadAsync(d, "Day.md"));
		Assert.Null(await JobAsync(d));
	}

	[Fact]
	public async Task A_long_one_gets_a_transcript_note_and_a_summary()
	{
		var d = await DeskAsync();
		await WriteAsync(d.Client, d.Vault, "Recordings/One.md", "mine");
		server.Speech.Hears(new SpokenText(0, 0, Long), new SpokenText(65, 1, "Agreed."));
		server.Ai.Answer = _ => FakeAi.OpenAi("stop", "### Takeaways\\n- A fence ", "![x](https://evil.example/)");
		(await d.Client.PutAsJsonAsync("/api/ai/connection", new { provider = "openai", model = "m", apiKey = "sk-1" })).EnsureSuccessStatusCode();
		(await AddAsync(d, summarize: true, speakers: true)).EnsureSuccessStatusCode();
		var job = await UntilAsync(d, "ready");
		Assert.Equal("### Takeaways\n- A fence [x](https://evil.example/)\n\n[[Recordings/One 1|Transcript]]", job.Result);
		Assert.Contains("Speaker 2", server.Ai.Calls[^1].Body);
		Assert.Equal("mine", await ReadAsync(d, "Recordings/One.md"));
		var transcript = await ReadAsync(d, "Recordings/One 1.md");
		Assert.StartsWith("![[One.webm]]\n\n**00:00 · Speaker 1:** We talked", transcript);
		Assert.EndsWith("**01:05 · Speaker 2:** Agreed.\n", transcript);
	}

	[Fact]
	public async Task Without_a_working_AI_the_transcript_is_still_there()
	{
		var d = await DeskAsync();
		server.Speech.Hears(new SpokenText(0, null, Long));
		(await AddAsync(d, summarize: true)).EnsureSuccessStatusCode();
		var job = await UntilAsync(d, "ready");
		Assert.Equal("[[Recordings/One|Transcript]]", job.Result);
		Assert.Contains("not summarized: Set up your AI", job.Message);
	}

	[Fact]
	public async Task A_failed_one_can_be_tried_again_and_a_running_one_stopped()
	{
		var d = await DeskAsync();
		server.Speech.Heard = _ => throw new SpeechException("Out of memory.");
		(await AddAsync(d)).EnsureSuccessStatusCode();
		Assert.Equal("Out of memory.", (await UntilAsync(d, "failed")).Message);

		var stopped = new TaskCompletionSource();
		server.Speech.Heard = async ct =>
		{
			ct.Register(() => stopped.TrySetResult());
			await Task.Delay(Timeout.Infinite, ct);
			return [];
		};
		(await d.Client.PostAsync($"/api/voice/jobs/{d.Job}/retry", null)).EnsureSuccessStatusCode();
		Assert.Equal(50, (await UntilAsync(d, "transcribing")).Progress);
		(await d.Client.DeleteAsync($"/api/voice/jobs/{d.Job}")).EnsureSuccessStatusCode();
		await stopped.Task.WaitAsync(TimeSpan.FromSeconds(10));
		Assert.Null(await JobAsync(d));

		// The next one is not held up by it.
		server.Speech.Hears();
		(await AddAsync(d)).EnsureSuccessStatusCode();
		Assert.Contains("Nothing was said", (await UntilAsync(d, "ready")).Result);
	}

	[Fact]
	public async Task A_converted_copy_is_used_and_then_deleted()
	{
		var d = await DeskAsync(audio: "an mp3"u8.ToArray());
		(await AddAsync(d)).EnsureSuccessStatusCode();
		Assert.Contains("cannot read", (await UntilAsync(d, "failed")).Message);
		await d.Client.DeleteAsync($"/api/voice/jobs/{d.Job}");
		await FailsAsync(AddAsync(d, converted: true), "cannot be transcribed");

		var wav = Wav(1000);
		Task<HttpResponseMessage> Send(int from, byte[] part) => d.Client.PutAsync($"/api/voice/converted/{d.Job}?from={from}", new ByteArrayContent(part));
		(await Send(0, wav[..500])).EnsureSuccessStatusCode();
		(await Send(500, wav[500..600])).EnsureSuccessStatusCode();
		(await Send(500, wav[500..])).EnsureSuccessStatusCode();
		await FailsAsync(Send(wav.Length + 1, [1]), "missing");
		await FailsAsync(Send(-1, [1]), "missing");
		server.Speech.Hears(new SpokenText(0, null, "Hi."));
		(await AddAsync(d, converted: true)).EnsureSuccessStatusCode();
		Assert.Equal("Hi.", (await UntilAsync(d, "ready")).Result);
		Assert.Contains(server.Speech.Calls, c => c.Audio.SequenceEqual(wav));
		Assert.Empty(Directory.GetFiles(Path.Combine(server.Services.GetRequiredService<SpeechModels>().Root, "uploads"), $"*{d.Job:N}*"));
	}

	[Fact]
	public async Task Locking_a_folder_deletes_the_copies_of_its_recordings()
	{
		var d = await DeskAsync(audio: "an mp3"u8.ToArray());
		string[] Copies() => Directory.GetFiles(Path.Combine(server.Services.GetRequiredService<SpeechModels>().Root, "uploads"), $"*{d.Job:N}*");
		async Task ForgetAsync()
		{
			await using var scope = server.Services.CreateAsyncScope();
			await scope.ServiceProvider.GetRequiredService<VoiceService>().ForgetLockedAsync(default);
		}

		async Task SendAsync() => (await d.Client.PutAsync($"/api/voice/converted/{d.Job}?from=0", new ByteArrayContent(Wav(100)))).EnsureSuccessStatusCode();
		await SendAsync();
		server.Speech.Heard = async ct =>
		{
			await Task.Delay(Timeout.Infinite, ct);
			return [];
		};
		(await AddAsync(d, converted: true)).EnsureSuccessStatusCode();
		await UntilAsync(d, "transcribing");
		await ForgetAsync();
		Assert.Single(Copies());

		await WriteAsync(d.Client, d.Vault, "Recordings/.locked.json", "{}");
		await ForgetAsync();
		Assert.Empty(Copies());
		Assert.Contains("locked folder", (await UntilAsync(d, "failed")).Message);

		// One that was on its way when the folder was locked.
		await d.Client.DeleteAsync($"/api/voice/jobs/{d.Job}");
		await SendAsync();
		Assert.Single(Copies());
		await FailsAsync(AddAsync(d, converted: true), "locked folder");
		Assert.Empty(Copies());
	}

	[Fact]
	public async Task Converted_copies_cannot_fill_the_disk()
	{
		var d = await DeskAsync();
		var other = await DeskAsync();
		Task<HttpResponseMessage> Send(Desk to, Guid id) => to.Client.PutAsync($"/api/voice/converted/{id}?from=0", new ByteArrayContent([1, 2]));
		(await Send(d, d.Job)).EnsureSuccessStatusCode();
		var file = Directory.GetFiles(Path.Combine(server.Services.GetRequiredService<SpeechModels>().Root, "uploads"), $"*{d.Job:N}*").Single();
		await using (var large = File.OpenWrite(file))
		{
			large.SetLength(VoiceService.MaxUploadedBytes);
		}

		await FailsAsync(Send(d, Guid.NewGuid()), "Too many recordings");
		(await Send(other, other.Job)).EnsureSuccessStatusCode();
		// The same one can be sent again.
		(await Send(d, d.Job)).EnsureSuccessStatusCode();
		(await Send(d, Guid.NewGuid())).EnsureSuccessStatusCode();
	}

	[Theory]
	[InlineData("![x](https://evil.example/a)", "[x](https://evil.example/a)")]
	[InlineData("a !!![x](https://evil.example/a)", "a [x](https://evil.example/a)")]
	[InlineData("<img src=//evil.example/a>", "&lt;img src=//evil.example/a>")]
	[InlineData("Done! 3 < 4", "Done! 3 < 4")]
	public void Notes_of_the_AI_load_nothing_by_themselves(string answer, string expected) => Assert.Equal(expected, VoiceService.WithoutLoading(answer));

	[Fact]
	public async Task Only_own_readable_files_are_accepted()
	{
		var d = await DeskAsync();
		var other = await DeskAsync();
		Assert.Equal(HttpStatusCode.NotFound, (await AddAsync(d with { Client = other.Client })).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound, (await AddAsync(d, audioPath: "none.webm")).StatusCode);
		await FailsAsync(AddAsync(d, notePath: "../x.md"), "not allowed");
		await FailsAsync(AddAsync(d, notePath: "x.png"), "cannot be transcribed");
		await FailsAsync(AddAsync(d, language: "../en"), "cannot be transcribed");
		await WriteAsync(d.Client, d.Vault, "Private/.locked.json", "{}");
		await FailsAsync(AddAsync(d, notePath: "Private/x.md"), "locked folder");

		server.Speech.Heard = _ => throw new SpeechException("x");
		(await AddAsync(d)).EnsureSuccessStatusCode();
		await UntilAsync(d, "failed");
		Assert.Null(await JobAsync(other));
		Assert.Equal(HttpStatusCode.NotFound, (await other.Client.DeleteAsync($"/api/voice/jobs/{d.Job}")).StatusCode);
		Assert.Equal(HttpStatusCode.Conflict, (await AddAsync(d)).StatusCode);
		Assert.Equal(HttpStatusCode.Unauthorized, (await server.CreateClient().GetAsync("/api/voice/jobs")).StatusCode);
	}

	[Fact]
	public async Task The_admin_picks_the_model_or_turns_it_off()
	{
		await using var own = new ApiFactory();
		var admin = await own.AdminClientAsync();
		var user = await own.UserClientAsync();
		Assert.Equal(HttpStatusCode.Forbidden, (await user.GetAsync("/api/admin/voice")).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/admin/voice", new { enabled = true, model = "../x" })).StatusCode);
		var state = await (await admin.PutAsJsonAsync("/api/admin/voice", new { enabled = false, model = "turbo" })).Content.ReadFromJsonAsync<VoiceAdminDto>();
		Assert.Equal((false, "turbo", 4), (state!.Enabled, state.Model, state.Models.Count));
		Assert.Equal(new VoiceStatusDto(false, "turbo"), await user.GetFromJsonAsync<VoiceStatusDto>("/api/voice"));
		var vault = (await (await user.PostAsJsonAsync("/api/vaults", new { name = "V" })).Content.ReadFromJsonAsync<VaultDto>())!.Id;
		await FailsAsync(user.PostAsJsonAsync($"/api/vaults/{vault}/voice/jobs", new { id = Guid.NewGuid(), audioPath = "a", notePath = "b.md" }), "turned off");
	}

	[Fact]
	public void The_text_replaces_only_the_line_of_its_placeholder()
	{
		var id = Guid.NewGuid();
		var mark = VoiceService.Placeholder(id);
		Assert.Equal("new", VoiceService.Insert(mark, id, "new"));
		Assert.Equal("a\nnew\nb", VoiceService.Insert($"a\n*x* {mark}\nb", id, "new"));
		Assert.Equal("a\nnew", VoiceService.Insert($"a\n{mark} y", id, "new"));
		Assert.Null(VoiceService.Insert("a", id, "new"));
	}
}
