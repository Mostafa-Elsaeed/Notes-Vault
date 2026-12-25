using System.Diagnostics;

namespace NotesVault.Api.Voice;

public interface ISpeechEngine
{
	/// <param name="progress">The stage ("downloading" or "transcribing") and how far it is, from 0 to 1.</param>
	Task<List<SpokenText>> TranscribeAsync(string audioFile, string model, string language, bool speakers, Action<string, double> progress, CancellationToken ct);
}

/// <summary>Runs <see cref="Transcriber"/> in a process of its own, which gives way to everything else on the server.</summary>
public class SpeechEngine(SpeechModels models, IConfiguration config, ILogger<SpeechEngine> log) : ISpeechEngine
{
	public async Task<List<SpokenText>> TranscribeAsync(string audioFile, string model, string language, bool speakers,
		Action<string, double> progress, CancellationToken ct)
	{
		await models.EnsureAsync(model, speakers, p => progress(VoiceStatus.Downloading, p), ct);
		progress(VoiceStatus.Transcribing, 0);

		var threads = config.GetValue("Voice:Threads", Math.Clamp(Environment.ProcessorCount, 1, 8));
		var taskFile = audioFile + ".json";
		await File.WriteAllTextAsync(taskFile, Transcriber.Serialize(new TranscriberTask(audioFile, models.Folder, model, language, speakers, threads)), ct);
		try
		{
			return await RunAsync(taskFile, progress, ct);
		}
		finally
		{
			File.Delete(taskFile);
		}
	}

	private async Task<List<SpokenText>> RunAsync(string taskFile, Action<string, double> progress, CancellationToken ct)
	{
		// Not the file of the running process: that can be a test runner.
		var start = new ProcessStartInfo("dotnet", [typeof(SpeechEngine).Assembly.Location, Transcriber.Command, taskFile])
		{
			RedirectStandardOutput = true,
			RedirectStandardError = true,
			StandardOutputEncoding = System.Text.Encoding.UTF8,
		};
		if (Environment.ProcessPath is { } host && Path.GetFileNameWithoutExtension(host) == "dotnet")
		{
			start.FileName = host;
		}

		using var process = Process.Start(start) ?? throw new SpeechException("Transcription could not be started.");
		try
		{
			LowerPriority(process);
			var errors = new Queue<string>();
			process.ErrorDataReceived += (_, e) =>
			{
				lock (errors)
				{
					errors.Enqueue(e.Data ?? "");
					if (errors.Count > 20)
					{
						errors.Dequeue();
					}
				}
			};
			process.BeginErrorReadLine();

			var said = new List<SpokenText>();
			string? problem = null;
			while (await process.StandardOutput.ReadLineAsync(ct) is { } text)
			{
				var line = Transcriber.Parse(text);
				problem ??= line?.Error;
				if (line?.Said is { } piece)
				{
					said.Add(piece);
				}

				if (line?.Progress is { } done)
				{
					progress(VoiceStatus.Transcribing, Math.Clamp(done, 0, 1));
				}
			}

			await process.WaitForExitAsync(ct);
			if (process.ExitCode == 0)
			{
				return said;
			}

			lock (errors)
			{
				log.LogError("Transcription ended with code {Code}: {Output}", process.ExitCode, string.Join('\n', errors));
			}

			// 137: the system stopped it because the memory was full.
			throw new SpeechException(problem ?? (process.ExitCode == 137
				? "The server ran out of memory while transcribing. The admin can choose a smaller speech model."
				: "The recording could not be transcribed. The server's log says why."));
		}
		finally
		{
			if (!process.HasExited)
			{
				process.Kill(entireProcessTree: true);
			}
		}
	}

	private void LowerPriority(Process process)
	{
		try
		{
			process.PriorityClass = ProcessPriorityClass.BelowNormal;
		}
		catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception)
		{
			log.LogDebug(e, "Could not lower the priority of the transcription");
		}
	}
}
