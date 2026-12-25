using NotesVault.Api.Voice;

namespace NotesVault.Tests;

/// <summary>Stands in for the speech model, which is too large and slow for tests.</summary>
public class FakeSpeech : ISpeechEngine
{
	public record Call(byte[] Audio, string Model, string Language, bool Speakers);

	public List<Call> Calls { get; } = [];

	public Func<CancellationToken, Task<List<SpokenText>>> Heard { get; set; } = _ => Task.FromResult(new List<SpokenText>());

	public void Hears(params SpokenText[] said) => Heard = _ => Task.FromResult(said.ToList());

	public async Task<List<SpokenText>> TranscribeAsync(string audioFile, string model, string language, bool speakers,
		Action<string, double> progress, CancellationToken ct)
	{
		lock (Calls)
		{
			Calls.Add(new Call(File.ReadAllBytes(audioFile), model, language, speakers));
		}

		progress(VoiceStatus.Transcribing, 0.5);
		return await Heard(ct);
	}
}
