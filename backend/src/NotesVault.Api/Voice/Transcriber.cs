using System.Text.Json;
using System.Text.RegularExpressions;
using SherpaOnnx;

namespace NotesVault.Api.Voice;

/// <param name="Models">The folder with the model files.</param>
/// <param name="Language">Two letters, or empty to find out.</param>
public record TranscriberTask(string Audio, string Models, string Model, string Language, bool Speakers, int Threads);

/// <summary>A piece of what was said. The speaker is a number from 0, or null without speaker labels.</summary>
public record SpokenText(double Start, int? Speaker, string Text);

/// <summary>One line of the output: progress, a piece of text or an error.</summary>
public record TranscriberLine(double? Progress = null, SpokenText? Said = null, string? Error = null);

/// <summary>
/// Turns speech into text. It runs in a process of its own (see <see cref="SpeechEngine"/>): it needs a lot of memory and
/// native code, and neither may ever take the notes down with it.
/// </summary>
public static partial class Transcriber
{
	public const string Command = "transcribe-audio";

	private const int Rate = AudioReader.SampleRate;

	/// <summary>Whisper listens to at most 30 seconds at a time, and understands more when it gets close to that.</summary>
	private const double MaxPiece = 27;

	/// <summary>Pieces are filled up with silence to this many seconds.</summary>
	private const int ShortPiece = 10;

	/// <summary>Pauses longer than this start a new piece.</summary>
	private const double MaxPause = 2;

	/// <summary>Telling speakers apart needs the whole recording in memory: 230 MB for an hour.</summary>
	private const double MaxSpeakerSeconds = 2 * 3600;

	private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
	{
		DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
	};

	/// <param name="taskFile">A file with a <see cref="TranscriberTask"/>.</param>
	public static int Run(string taskFile)
	{
		using var output = Console.OpenStandardOutput();
		void Write(TranscriberLine line)
		{
			output.Write(JsonSerializer.SerializeToUtf8Bytes(line, Json));
			output.Write("\n"u8);
			output.Flush();
		}

		try
		{
			Transcribe(JsonSerializer.Deserialize<TranscriberTask>(File.ReadAllText(taskFile), Json)!, Write);
			return 0;
		}
		catch (InvalidDataException e)
		{
			Write(new TranscriberLine(Error: e.Message));
			return 1;
		}
	}

	public static TranscriberLine? Parse(string line) => line.StartsWith('{') ? JsonSerializer.Deserialize<TranscriberLine>(line, Json) : null;

	public static string Serialize(TranscriberTask task) => JsonSerializer.Serialize(task, Json);

	private static void Transcribe(TranscriberTask task, Action<TranscriberLine> write)
	{
		using var file = File.OpenRead(task.Audio);
		var reader = new AudioReader(file);
		string Model(string name) => Path.Combine(task.Models, name);

		var config = new OfflineRecognizerConfig();
		config.ModelConfig.Whisper.Encoder = Model($"{task.Model}-encoder.int8.onnx");
		config.ModelConfig.Whisper.Decoder = Model($"{task.Model}-decoder.int8.onnx");
		config.ModelConfig.Whisper.Language = task.Language;
		config.ModelConfig.Whisper.Task = "transcribe";
		// Silence added to each piece, in hundredths of a second. With less, short sentences get repeated.
		config.ModelConfig.Whisper.TailPaddings = 300;
		config.ModelConfig.Tokens = Model(SpeechModels.Tokens);
		config.ModelConfig.NumThreads = task.Threads;

		if (task.Speakers)
		{
			var samples = ReadAll(reader);
			if (samples is not null)
			{
				var turns = Diarize(samples, task, p => write(new TranscriberLine(Progress: p * 0.4)));
				using var recognizer = new OfflineRecognizer(config);
				foreach (var turn in turns)
				{
					Recognize(recognizer, samples[(int)(turn.Start * Rate)..Math.Min(samples.Length, (int)(turn.End * Rate))], turn.Start, turn.Speaker, write);
					write(new TranscriberLine(Progress: 0.4 + 0.6 * turn.End * Rate / samples.Length));
				}

				return;
			}

			file.Position = 0;
		}

		using var whisper = new OfflineRecognizer(config);
		foreach (var (start, samples) in FindSpeech(reader, Model(SpeechModels.VoiceDetector)))
		{
			Recognize(whisper, samples, start, null, write);
			write(new TranscriberLine(Progress: reader.Progress));
		}
	}

	private static void Recognize(OfflineRecognizer recognizer, float[] samples, double start, int? speaker, Action<TranscriberLine> write)
	{
		using var stream = recognizer.CreateStream();
		// The default stops fast speech early, most of all in languages that need more tokens for each word.
		stream.SetOption("max_tokens_per_second", "14");
		// Whisper tends to say a short sentence several times when nothing follows it.
		stream.AcceptWaveform(Rate, samples.Length < ShortPiece * Rate ? [.. samples, .. new float[ShortPiece * Rate - samples.Length]] : samples);
		recognizer.Decode(stream);
		var text = Clean(stream.Result.Text);
		if (text.Length > 0)
		{
			write(new TranscriberLine(Said: new SpokenText(Math.Round(start, 1), speaker, text)));
		}
	}

	/// <summary>Removes what Whisper makes up: the same words over and over, and notes like "(music)" for a piece without speech.</summary>
	public static string Clean(string text)
	{
		text = text.Trim();
		if (Repeated().Match(text) is { Success: true } match)
		{
			// The last time is often cut off in the middle.
			var said = match.Groups[1].Value;
			var rest = text[(match.Index + match.Length)..].Trim();
			text = text[..match.Index] + said + (said.StartsWith(rest, StringComparison.OrdinalIgnoreCase) ? "" : " " + rest);
		}

		return OnlySounds().IsMatch(text) || !text.Any(char.IsLetterOrDigit) ? "" : text;
	}

	/// <summary>A few words four times in a row, or a sentence three times.</summary>
	[GeneratedRegex(@"(?<!\w)(?:(?=(\S.{1,200}?)(?:[\s,.،]*\1){3})|(?=(?<1>\S.{14,200}?)(?:[\s,.،]*\1){2}))(?:[\s,.،]*\1)+", RegexOptions.Singleline, 5000)]
	private static partial Regex Repeated();

	[GeneratedRegex(@"^\s*(?:[\(\[\*♪][^\)\]\*♪]*[\)\]\*♪]\s*)+$")]
	private static partial Regex OnlySounds();

	// ---------- where someone speaks ----------

	/// <summary>Finds speech and joins sentences to pieces of up to <see cref="MaxPiece"/> seconds.</summary>
	private static IEnumerable<(double Start, float[] Samples)> FindSpeech(AudioReader reader, string model)
	{
		var config = new VadModelConfig { SampleRate = Rate };
		config.SileroVad.Model = model;
		config.SileroVad.MinSilenceDuration = 0.4f;
		config.SileroVad.MaxSpeechDuration = 25;
		using var detector = new VoiceActivityDetector(config, 60);
		var window = config.SileroVad.WindowSize;

		var piece = new List<float>();
		double start = 0, end = 0;
		var rest = new List<float>();

		IEnumerable<(double, float[])> Take()
		{
			while (!detector.IsEmpty())
			{
				var segment = detector.Front();
				detector.Pop();
				var at = (double)segment.Start / Rate;
				var length = (double)segment.Samples.Length / Rate;
				if (piece.Count > 0 && (at - end > MaxPause || at + length - start > MaxPiece))
				{
					yield return (start, piece.ToArray());
					piece.Clear();
				}

				if (piece.Count == 0)
				{
					start = at;
				}
				else
				{
					piece.AddRange(new float[Math.Max(0, (int)((at - end) * Rate))]);
				}

				piece.AddRange(segment.Samples);
				end = at + length;
			}
		}

		foreach (var block in reader.Read())
		{
			rest.AddRange(block);
			var used = 0;
			for (; rest.Count - used >= window; used += window)
			{
				detector.AcceptWaveform(rest.GetRange(used, window).ToArray());
				foreach (var found in Take())
				{
					yield return found;
				}
			}

			rest.RemoveRange(0, used);
		}

		detector.Flush();
		foreach (var found in Take())
		{
			yield return found;
		}

		if (piece.Count > 0)
		{
			yield return (start, piece.ToArray());
		}
	}

	// ---------- who speaks ----------

	/// <summary>All samples, or null when the recording is too long for that.</summary>
	private static float[]? ReadAll(AudioReader reader)
	{
		var all = new List<float>();
		foreach (var block in reader.Read())
		{
			all.AddRange(block);
			if (all.Count > MaxSpeakerSeconds * Rate)
			{
				return null;
			}
		}

		return all.ToArray();
	}

	private static List<Turn> Diarize(float[] samples, TranscriberTask task, Action<double> progress)
	{
		var config = new OfflineSpeakerDiarizationConfig();
		config.Segmentation.Pyannote.Model = Path.Combine(task.Models, SpeechModels.SpeakerSegmentation);
		config.Segmentation.NumThreads = task.Threads;
		config.Embedding.Model = Path.Combine(task.Models, SpeechModels.SpeakerVoices);
		config.Embedding.NumThreads = task.Threads;
		config.Clustering.NumClusters = -1;
		config.Clustering.Threshold = 0.6f;
		using var diarization = new OfflineSpeakerDiarization(config);
		OfflineSpeakerDiarizationProgressCallback callback = (done, total, _) =>
		{
			progress((double)done / Math.Max(1, total));
			return 0;
		};
		var found = samples.Length < Rate / 2 ? [] : diarization.ProcessWithCallback(samples, callback, IntPtr.Zero);
		GC.KeepAlive(callback);
		return JoinTurns(found.Select(s => new Turn(s.Start, s.End, s.Speaker)));
	}

	public record struct Turn(double Start, double End, int Speaker);

	/// <summary>One turn per stretch of a speaker, without the "mhm"s inside, and with speakers numbered as they first speak.</summary>
	public static List<Turn> JoinTurns(IEnumerable<Turn> segments)
	{
		var turns = new List<Turn>();
		foreach (var next in segments.OrderBy(s => s.Start))
		{
			if (turns.Count > 0 && next.End <= turns[^1].End && next.End - next.Start < 1)
			{
				continue;
			}

			if (turns.Count > 0 && turns[^1] is var last && last.Speaker == next.Speaker && next.Start - last.End < MaxPause
				&& next.End - last.Start <= MaxPiece)
			{
				turns[^1] = last with { End = Math.Max(last.End, next.End) };
				continue;
			}

			// Longer than Whisper can listen to at once.
			var start = next.Start;
			for (; next.End - start > MaxPiece; start += MaxPiece)
			{
				turns.Add(next with { Start = start, End = start + MaxPiece });
			}

			turns.Add(next with { Start = start });
		}

		var numbers = new Dictionary<int, int>();
		return turns.Where(t => t.End - t.Start >= 0.3)
			.Select(t =>
			{
				numbers.TryAdd(t.Speaker, numbers.Count);
				return t with { Speaker = numbers[t.Speaker] };
			}).ToList();
	}
}
