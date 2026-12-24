using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace NotesVault.Api.GitHub;

/// <summary>A GitHub API call that failed, with a message a user can act on.</summary>
public class GitHubException(string message, HttpStatusCode? status = null) : Exception(message)
{
	public HttpStatusCode? Status { get; } = status;
}

/// <summary>The branch moved while we were building a commit on top of it; the sync starts over.</summary>
public class GitHubRaceException() : GitHubException("The branch changed on GitHub during the sync.");

public record GitHubRepoInfo(string FullName, string DefaultBranch, bool Private, bool CanPush);

public record GitHubTreeItem(string Path, string Sha, long Size);

/// <summary>
/// The few GitHub REST calls the sync needs: the Git Data API (refs, commits, trees, blobs), which works on the
/// repository directly, so the server needs no git binary and no working copy on disk.
/// </summary>
public class GitHubClient(HttpClient http, string owner, string repo, string token)
{
	public const string HttpClientName = "github";

	private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
	{
		DefaultIgnoreCondition = JsonIgnoreCondition.Never,
	};

	private string RepoPath => $"repos/{Uri.EscapeDataString(owner)}/{Uri.EscapeDataString(repo)}";

	public static void Configure(HttpClient client, IConfiguration config)
	{
		client.BaseAddress = new Uri((config["GitHub:ApiUrl"] ?? "https://api.github.com").TrimEnd('/') + "/");
		client.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("NotesVault", "1.0"));
		client.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
		client.DefaultRequestHeaders.Add("X-GitHub-Api-Version", "2022-11-28");
		client.Timeout = TimeSpan.FromMinutes(2);
	}

	/// <summary>The git object id of a file's content ("blob &lt;size&gt;\0" + bytes, hashed with SHA-1).</summary>
	public static string BlobSha(ReadOnlySpan<byte> content)
	{
		var header = Encoding.ASCII.GetBytes($"blob {content.Length}\0");
		using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA1);
		sha.AppendData(header);
		sha.AppendData(content);
		return Convert.ToHexStringLower(sha.GetHashAndReset());
	}

	public async Task<GitHubRepoInfo> GetRepoAsync(CancellationToken ct)
	{
		var repoJson = await SendAsync(HttpMethod.Get, RepoPath, null, ct);
		return new GitHubRepoInfo(
			repoJson.GetProperty("full_name").GetString()!,
			repoJson.GetProperty("default_branch").GetString() ?? "main",
			repoJson.TryGetProperty("private", out var p) && p.GetBoolean(),
			repoJson.TryGetProperty("permissions", out var perms) && perms.TryGetProperty("push", out var push) && push.GetBoolean());
	}

	/// <summary>The commit the branch points at; null when the branch does not exist or the repository is empty.</summary>
	public async Task<string?> GetBranchHeadAsync(string branch, CancellationToken ct)
	{
		try
		{
			var refJson = await SendAsync(HttpMethod.Get, $"{RepoPath}/git/ref/heads/{EscapePath(branch)}", null, ct);
			return refJson.GetProperty("object").GetProperty("sha").GetString();
		}
		catch (GitHubException e) when (e.Status is HttpStatusCode.NotFound or HttpStatusCode.Conflict)
		{
			return null;
		}
	}

	/// <summary>True when the repository has no commits at all (GitHub then refuses Git Data API writes).</summary>
	public async Task<bool> IsEmptyAsync(CancellationToken ct)
	{
		try
		{
			await SendAsync(HttpMethod.Get, $"{RepoPath}/commits?per_page=1", null, ct);
			return false;
		}
		catch (GitHubException e) when (e.Status == HttpStatusCode.Conflict)
		{
			return true;
		}
	}

	public async Task<string> GetCommitTreeAsync(string commitSha, CancellationToken ct)
	{
		var commit = await SendAsync(HttpMethod.Get, $"{RepoPath}/git/commits/{commitSha}", null, ct);
		return commit.GetProperty("tree").GetProperty("sha").GetString()!;
	}

	/// <summary>All regular files of a tree, recursively. Symlinks and submodules are left out.</summary>
	public async Task<List<GitHubTreeItem>> GetFilesAsync(string treeSha, CancellationToken ct)
	{
		var tree = await SendAsync(HttpMethod.Get, $"{RepoPath}/git/trees/{treeSha}?recursive=1", null, ct);
		if (tree.TryGetProperty("truncated", out var truncated) && truncated.GetBoolean())
		{
			throw new GitHubException("The repository has too many files for GitHub to list in one request.");
		}

		var files = new List<GitHubTreeItem>();
		foreach (var item in tree.GetProperty("tree").EnumerateArray())
		{
			var mode = item.GetProperty("mode").GetString();
			if (item.GetProperty("type").GetString() == "blob" && mode is "100644" or "100755")
			{
				files.Add(new GitHubTreeItem(item.GetProperty("path").GetString()!, item.GetProperty("sha").GetString()!,
					item.TryGetProperty("size", out var size) ? size.GetInt64() : 0));
			}
		}

		return files;
	}

	public async Task<byte[]> GetBlobAsync(string sha, CancellationToken ct)
	{
		var blob = await SendAsync(HttpMethod.Get, $"{RepoPath}/git/blobs/{sha}", null, ct);
		return Convert.FromBase64String(blob.GetProperty("content").GetString()!.Replace("\n", ""));
	}

	public async Task<string> CreateBlobAsync(byte[] content, CancellationToken ct)
	{
		var blob = await SendAsync(HttpMethod.Post, $"{RepoPath}/git/blobs",
			new { content = Convert.ToBase64String(content), encoding = "base64" }, ct);
		return blob.GetProperty("sha").GetString()!;
	}

	/// <summary>A tree that is <paramref name="baseTree"/> with files added, replaced (sha) or removed (null sha).</summary>
	public async Task<string> CreateTreeAsync(string? baseTree, IEnumerable<(string Path, string? Sha)> changes, CancellationToken ct)
	{
		var entries = changes.Select(c => new { path = c.Path, mode = "100644", type = "blob", sha = c.Sha }).ToList();
		object body = baseTree is null ? new { tree = entries } : new { base_tree = baseTree, tree = entries };
		var tree = await SendAsync(HttpMethod.Post, $"{RepoPath}/git/trees", body, ct);
		return tree.GetProperty("sha").GetString()!;
	}

	public async Task<string> CreateCommitAsync(string message, string treeSha, string? parent, CancellationToken ct)
	{
		var commit = await SendAsync(HttpMethod.Post, $"{RepoPath}/git/commits",
			new { message, tree = treeSha, parents = parent is null ? Array.Empty<string>() : [parent] }, ct);
		return commit.GetProperty("sha").GetString()!;
	}

	/// <summary>Moves the branch to <paramref name="commitSha"/>, only as a fast-forward (never overwrites history).</summary>
	public async Task UpdateBranchAsync(string branch, string commitSha, CancellationToken ct)
	{
		try
		{
			await SendAsync(HttpMethod.Patch, $"{RepoPath}/git/refs/heads/{EscapePath(branch)}",
				new { sha = commitSha, force = false }, ct);
		}
		catch (GitHubException e) when (e.Status is HttpStatusCode.UnprocessableEntity or HttpStatusCode.Conflict)
		{
			throw new GitHubRaceException();
		}
	}

	public async Task CreateBranchAsync(string branch, string commitSha, CancellationToken ct)
	{
		try
		{
			await SendAsync(HttpMethod.Post, $"{RepoPath}/git/refs", new { @ref = $"refs/heads/{branch}", sha = commitSha }, ct);
		}
		catch (GitHubException e) when (e.Status == HttpStatusCode.UnprocessableEntity)
		{
			throw new GitHubRaceException();
		}
	}

	/// <summary>
	/// Makes the first commit of an empty repository with the Contents API (the Git Data API refuses to work on a
	/// repository without commits). Returns the new commit.
	/// </summary>
	public async Task<string> CreateFirstFileAsync(string branch, string path, byte[] content, string message, CancellationToken ct)
	{
		var result = await SendAsync(HttpMethod.Put, $"{RepoPath}/contents/{EscapePath(path)}",
			new { message, content = Convert.ToBase64String(content), branch }, ct);
		return result.GetProperty("commit").GetProperty("sha").GetString()!;
	}

	private static string EscapePath(string path) => string.Join('/', path.Split('/').Select(Uri.EscapeDataString));

	private async Task<JsonElement> SendAsync(HttpMethod method, string url, object? body, CancellationToken ct)
	{
		using var request = new HttpRequestMessage(method, url);
		request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
		if (body is not null)
		{
			request.Content = JsonContent.Create(body, options: Json);
		}

		HttpResponseMessage response;
		try
		{
			response = await http.SendAsync(request, ct);
		}
		catch (HttpRequestException e)
		{
			throw new GitHubException($"Could not reach GitHub: {e.Message}");
		}

		using (response)
		{
			if (response.IsSuccessStatusCode)
			{
				return response.Content.Headers.ContentLength == 0
					? default
					: await response.Content.ReadFromJsonAsync<JsonElement>(ct);
			}

			var detail = "";
			try
			{
				var error = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
				detail = error.TryGetProperty("message", out var m) ? m.GetString() ?? "" : "";
			}
			catch (JsonException)
			{
			}

			throw new GitHubException(response.StatusCode switch
			{
				HttpStatusCode.Unauthorized => "GitHub rejected the access token. It may be wrong, expired or revoked.",
				HttpStatusCode.Forbidden when detail.Contains("rate limit", StringComparison.OrdinalIgnoreCase) =>
					"GitHub's rate limit was reached. The sync will try again later.",
				HttpStatusCode.Forbidden =>
					"The access token is not allowed to do this. Give it Contents: Read and write on this repository.",
				HttpStatusCode.NotFound when url == RepoPath =>
					$"Repository {owner}/{repo} was not found, or the token cannot see it.",
				_ => $"GitHub returned {(int)response.StatusCode}{(detail.Length > 0 ? $": {detail}" : "")}.",
			}, response.StatusCode);
		}
	}
}
