using System.Net;

namespace NotesVault.Tests;

/// <summary>Serves fixed responses by URL; anything else is a 404, like a missing file on GitHub.</summary>
public class FakeWeb : HttpMessageHandler
{
	private readonly Dictionary<string, string> _files = new();

	public List<string> Requests { get; } = [];

	public void Serve(string url, string body)
	{
		lock (_files)
		{
			_files[url] = body;
		}
	}

	protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
	{
		var url = request.RequestUri!.ToString();
		lock (_files)
		{
			Requests.Add(url);
			return Task.FromResult(_files.TryGetValue(url, out var body)
				? new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body) }
				: new HttpResponseMessage(HttpStatusCode.NotFound));
		}
	}
}
