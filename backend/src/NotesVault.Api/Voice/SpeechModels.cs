using System.Security.Cryptography;

namespace NotesVault.Api.Voice;

/// <param name="Bytes">What has to be downloaded once.</param>
public record SpeechModelInfo(string Id, string Name, string Description, long Bytes);

/// <summary>
/// The models that understand speech. They are too large for the app's image, so the server downloads the chosen one when
/// it is first needed, and checks that it is exactly the expected file.
/// </summary>
public class SpeechModels(IHttpClientFactory httpFactory, IConfiguration config, ILogger<SpeechModels> log)
{
	public const string HttpClientName = "speech-models";
	public const string Default = "small";
	public const string Tokens = "tokens.txt";
	public const string VoiceDetector = "silero-vad.onnx";
	public const string SpeakerSegmentation = "speaker-segmentation.onnx";
	public const string SpeakerVoices = "speaker-voices.onnx";

	private record ModelFile(string Name, string Url, long Bytes, string Sha256);

	public static readonly SpeechModelInfo[] All =
	[
		new("base", "Fast", "For slow servers and clear English. Needs about 0.6 GB of memory while it works.", 159_792_560),
		new("small", "Balanced", "Good in most languages. Needs about 1.2 GB of memory while it works.", 374_668_597),
		new("medium", "Accurate", "Better with accents and languages other than English, and slow. Needs about 2.5 GB of memory while it works.", 945_255_540),
		new("turbo", "Best", "The most accurate, and faster than \"Accurate\". Needs about 2 GB of memory while it works.", 1_035_797_061),
	];

	private static ModelFile Whisper(string model, string commit, string part, long bytes, string sha) => new($"{model}-{part}.int8.onnx",
		$"https://huggingface.co/csukuangfj/sherpa-onnx-whisper-{model}/resolve/{commit}/{model}-{part}.int8.onnx", bytes, sha);

	private static readonly Dictionary<string, ModelFile[]> WhisperFiles = new()
	{
		["base"] =
		[
			Whisper("base", "bb53ee204431c90d314c1cc08d28d23e5b7927cc", "encoder", 29_120_534, "0b8fb1304b6109976038efff5ace81720e00386f3ff6b54ee8c75291ca0a1e11"),
			Whisper("base", "bb53ee204431c90d314c1cc08d28d23e5b7927cc", "decoder", 130_672_026, "9759d217388a01b3a4c7c15533201067b48ae819c4daafc8624e64b9409dc02d"),
		],
		["small"] =
		[
			Whisper("small", "8f3c18b358db4d1f2fc1eae49d75cd20989e4309", "encoder", 112_442_483, "4cbe7b22fa9026b843b60a68640c747de05bafb1a11b57edc0e66c232d9f33a9"),
			Whisper("small", "8f3c18b358db4d1f2fc1eae49d75cd20989e4309", "decoder", 262_226_114, "acad50b5c782696e91b55914cc5ab4f756f1532f76e22aa6fc615f39fb69a8ee"),
		],
		["medium"] =
		[
			Whisper("medium", "8c31d28503847560985df21f90e14f0c736e075e", "encoder", 374_196_283, "1c54582b4d829de0089f6cb63bbbdb3bf7555398bacaf855fbecf1a84dfd193e"),
			Whisper("medium", "8c31d28503847560985df21f90e14f0c736e075e", "decoder", 571_059_257, "595d00a338a365a7bfa0ca7f296cabc639583bef770ab6130df90f49a6412747"),
		],
		["turbo"] =
		[
			Whisper("turbo", "2ca6ff69fc878651b770880507669577ac41c2ff", "encoder", 674_716_297, "b02dcdf54f348741e93fe732b67d933c8dcb6735655f710640143081db38878b"),
			Whisper("turbo", "2ca6ff69fc878651b770880507669577ac41c2ff", "decoder", 361_080_764, "20accd02388482eb3a46bd615631adfdc85e1eb2c7db9ea3f02a40ffe6b81547"),
		],
	};

	private static readonly ModelFile[] Shared =
	[
		new(Tokens, "https://huggingface.co/csukuangfj/sherpa-onnx-whisper-small/resolve/8f3c18b358db4d1f2fc1eae49d75cd20989e4309/small-tokens.txt",
			816_730, "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126"),
		new(VoiceDetector, "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx",
			643_854, "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6"),
	];

	private static readonly ModelFile[] Speakers =
	[
		new(SpeakerSegmentation, "https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.int8.onnx",
			1_540_506, "d582f4b4c6b48205de7e0643c57df0df5615a3c176189be3fc461e9d18827b5d"),
		new(SpeakerVoices, "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/nemo_en_titanet_small.onnx",
			40_257_283, "ad4a1802485d8b34c722d2a9d04249662f2ece5d28a7a039063ca22f515a789e"),
	];

	/// <summary>Where models and uploaded sound are kept.</summary>
	public string Root => config["Voice:Path"] is { Length: > 0 } path ? path : Path.Combine(AppContext.BaseDirectory, "voice");

	public string Folder => Path.Combine(Root, "models");

	public bool IsDownloaded(string model) => WhisperFiles[model].Concat(Shared).All(IsHere);

	private bool IsHere(ModelFile file) => new FileInfo(Path.Combine(Folder, file.Name)) is { Exists: true } info && info.Length == file.Bytes;

	/// <summary>Downloads what is missing.</summary>
	/// <param name="progress">Gets the part that is done, from 0 to 1; not called when everything is there.</param>
	public async Task EnsureAsync(string model, bool speakers, Action<double> progress, CancellationToken ct)
	{
		var missing = WhisperFiles[model].Concat(Shared).Concat(speakers ? Speakers : []).Where(f => !IsHere(f)).ToList();
		long done = 0, total = missing.Sum(f => f.Bytes);
		Directory.CreateDirectory(Folder);
		foreach (var file in missing)
		{
			log.LogInformation("Downloading {File} ({Size} MB)", file.Name, file.Bytes / 1_000_000);
			await DownloadAsync(file, bytes => progress((double)(done + bytes) / total), ct);
			done += file.Bytes;
		}
	}

	private async Task DownloadAsync(ModelFile file, Action<long> progress, CancellationToken ct)
	{
		var target = Path.Combine(Folder, file.Name);
		var part = target + ".part";
		try
		{
			using var response = await httpFactory.CreateClient(HttpClientName).GetAsync(file.Url, HttpCompletionOption.ResponseHeadersRead, ct);
			response.EnsureSuccessStatusCode();
			using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
			long bytes = 0;
			await using (var output = File.Create(part))
			{
				await using var input = await response.Content.ReadAsStreamAsync(ct);
				var buffer = new byte[1 << 20];
				while (true)
				{
					// A download that stands still would otherwise hold up every recording.
					using var stalled = CancellationTokenSource.CreateLinkedTokenSource(ct);
					stalled.CancelAfter(TimeSpan.FromMinutes(1));
					var read = await input.ReadAsync(buffer, stalled.Token);
					if (read == 0 || (bytes += read) > file.Bytes)
					{
						break;
					}

					hash.AppendData(buffer, 0, read);
					await output.WriteAsync(buffer.AsMemory(0, read), ct);
					progress(bytes);
				}
			}

			if (bytes != file.Bytes || Convert.ToHexStringLower(hash.GetHashAndReset()) != file.Sha256)
			{
				throw new SpeechException("The speech model did not arrive complete. Try again.");
			}

			File.Move(part, target, overwrite: true);
		}
		catch (Exception e) when (!ct.IsCancellationRequested && e is HttpRequestException or IOException or OperationCanceledException)
		{
			ct.ThrowIfCancellationRequested();
			log.LogWarning(e, "Could not download {Url}", file.Url);
			throw new SpeechException(e is IOException and not HttpIOException && e.InnerException is null
				? "The speech model could not be saved. The server's disk may be full."
				: "The server could not download the speech model. It needs access to huggingface.co and github.com once.");
		}
		finally
		{
			File.Delete(part);
		}
	}
}

/// <summary>A failure with a message meant for the user.</summary>
public class SpeechException(string message) : Exception(message);
