using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using NotesVault.Api.GitHub;

namespace NotesVault.Tests;

/// <summary>
/// An in-memory GitHub with one repository, implementing the REST calls the sync uses with GitHub's semantics:
/// content-addressed blobs, trees built on a base tree, commits with parents, fast-forward-only ref updates,
/// and a repository that starts empty (Git Data API writes refused until the first commit).
/// </summary>
public class FakeGitHub : HttpMessageHandler
{
	public const string Token = "github_pat_test";

	private readonly Lock _gate = new();
	private readonly Dictionary<string, byte[]> _blobs = new();
	private readonly Dictionary<string, Dictionary<string, string>> _trees = new(); // sha -> path -> blob sha
	private readonly Dictionary<string, (string Tree, string[] Parents)> _commits = new();
	private readonly Dictionary<string, string> _branches = new();
	private int _counter;

	public string Owner { get; init; } = "octo";
	public string Repo { get; init; } = "notes";
	public bool CanPush { get; set; } = true;

	/// <summary>Runs right before the next ref update, e.g. to simulate a push from another device.</summary>
	public Action? BeforeNextRefUpdate { get; set; }

	/// <summary>Runs before the next file is sent, e.g. to simulate that somebody writes in the vault during a sync.</summary>
	public Func<Task>? BeforeNextBlob { get; set; }

	public int RefUpdates { get; private set; }

	public Dictionary<string, string> Files(string branch = "main")
	{
		lock (_gate)
		{
			if (!_branches.TryGetValue(branch, out var head))
			{
				return new();
			}

			return _trees[_commits[head].Tree].ToDictionary(kv => kv.Key, kv => Encoding.UTF8.GetString(_blobs[kv.Value]));
		}
	}

	public byte[] FileBytes(string path, string branch = "main")
	{
		lock (_gate)
		{
			return _blobs[_trees[_commits[_branches[branch]].Tree][path]];
		}
	}

	/// <summary>A commit made on GitHub by someone else: null content deletes the file.</summary>
	public void Commit(Dictionary<string, string?> changes, string branch = "main")
	{
		lock (_gate)
		{
			var parent = _branches.GetValueOrDefault(branch);
			var files = parent is null ? new Dictionary<string, string>() : new(_trees[_commits[parent].Tree]);
			foreach (var (path, content) in changes)
			{
				if (content is null)
				{
					files.Remove(path);
				}
				else
				{
					files[path] = AddBlob(Encoding.UTF8.GetBytes(content));
				}
			}

			_branches[branch] = AddCommit(AddTree(files), parent is null ? [] : [parent]);
		}
	}

	protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
	{
		if (request.Headers.Authorization?.Parameter != Token)
		{
			return Error(HttpStatusCode.Unauthorized, "Bad credentials");
		}

		var body = request.Content is null ? default : await request.Content.ReadFromJsonAsync<JsonElement>(ct);
		var path = request.RequestUri!.AbsolutePath.Trim('/');
		var prefix = $"repos/{Owner}/{Repo}";
		if (!path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
		{
			return Error(HttpStatusCode.NotFound, "Not Found");
		}

		var rest = Uri.UnescapeDataString(path[prefix.Length..].TrimStart('/'));
		if (request.Method == HttpMethod.Get && rest.StartsWith("git/blobs/") && BeforeNextBlob is { } before)
		{
			BeforeNextBlob = null;
			await before();
		}

		lock (_gate)
		{
			return Handle(request.Method.Method, rest, body);
		}
	}

	private HttpResponseMessage Handle(string method, string rest, JsonElement body)
	{
		var empty = _branches.Count == 0;
		switch (method)
		{
			case "GET" when rest == "":
				return Ok(new
				{
					full_name = $"{Owner}/{Repo}", default_branch = "main", @private = true,
					permissions = new { push = CanPush },
				});

			case "GET" when rest.StartsWith("commits"):
				return empty ? Error(HttpStatusCode.Conflict, "Git Repository is empty.") : Ok(Array.Empty<object>());

			case "GET" when rest.StartsWith("git/ref/heads/"):
				if (empty)
				{
					return Error(HttpStatusCode.Conflict, "Git Repository is empty.");
				}

				return _branches.TryGetValue(rest["git/ref/heads/".Length..], out var head)
					? Ok(new { @object = new { sha = head } })
					: Error(HttpStatusCode.NotFound, "Not Found");

			case "GET" when rest.StartsWith("git/commits/"):
				return Ok(new { tree = new { sha = _commits[rest["git/commits/".Length..]].Tree } });

			case "GET" when rest.StartsWith("git/trees/"):
				var treeSha = rest["git/trees/".Length..].Split('?')[0];
				return Ok(new
				{
					truncated = false,
					tree = _trees[treeSha].Select(kv => new
					{
						path = kv.Key, mode = "100644", type = "blob", sha = kv.Value, size = _blobs[kv.Value].Length,
					}),
				});

			case "GET" when rest.StartsWith("git/blobs/"):
				return Ok(new { content = Convert.ToBase64String(_blobs[rest["git/blobs/".Length..]]), encoding = "base64" });

			case "POST" when empty && rest.StartsWith("git/"):
				return Error(HttpStatusCode.Conflict, "Git Repository is empty.");

			case "POST" when rest == "git/blobs":
				return Ok(new { sha = AddBlob(Convert.FromBase64String(body.GetProperty("content").GetString()!)) });

			case "POST" when rest == "git/trees":
				var files = body.TryGetProperty("base_tree", out var baseTree)
					? new Dictionary<string, string>(_trees[baseTree.GetString()!])
					: new Dictionary<string, string>();
				foreach (var entry in body.GetProperty("tree").EnumerateArray())
				{
					var entryPath = entry.GetProperty("path").GetString()!;
					if (entry.GetProperty("sha").ValueKind == JsonValueKind.Null)
					{
						if (!files.Remove(entryPath))
						{
							return Error(HttpStatusCode.UnprocessableEntity, "GitRPC::BadObjectState");
						}
					}
					else
					{
						files[entryPath] = entry.GetProperty("sha").GetString()!;
					}
				}

				return Ok(new { sha = AddTree(files) });

			case "POST" when rest == "git/commits":
				var parents = body.GetProperty("parents").EnumerateArray().Select(p => p.GetString()!).ToArray();
				return Ok(new { sha = AddCommit(body.GetProperty("tree").GetString()!, parents) });

			case "PATCH" when rest.StartsWith("git/refs/heads/"):
				var hook = BeforeNextRefUpdate;
				BeforeNextRefUpdate = null;
				hook?.Invoke(); // the lock is re-entrant, so the hook may call Commit()

				var branch = rest["git/refs/heads/".Length..];
				var newSha = body.GetProperty("sha").GetString()!;
				if (!CanPush)
				{
					return Error(HttpStatusCode.Forbidden, "Resource not accessible by personal access token");
				}

				if (!_commits[newSha].Parents.Contains(_branches[branch]))
				{
					return Error(HttpStatusCode.UnprocessableEntity, "Update is not a fast forward");
				}

				_branches[branch] = newSha;
				RefUpdates++;
				return Ok(new { @object = new { sha = newSha } });

			case "POST" when rest == "git/refs":
				var name = body.GetProperty("ref").GetString()!["refs/heads/".Length..];
				if (_branches.ContainsKey(name))
				{
					return Error(HttpStatusCode.UnprocessableEntity, "Reference already exists");
				}

				_branches[name] = body.GetProperty("sha").GetString()!;
				RefUpdates++;
				return Ok(new { @ref = $"refs/heads/{name}" });

			case "PUT" when rest.StartsWith("contents/"):
				var target = body.TryGetProperty("branch", out var b) ? b.GetString()! : "main";
				var tree = new Dictionary<string, string>
				{
					[rest["contents/".Length..]] = AddBlob(Convert.FromBase64String(body.GetProperty("content").GetString()!)),
				};
				var commit = AddCommit(AddTree(tree), []);
				_branches[target] = commit;
				return Ok(new { commit = new { sha = commit } });

			default:
				return Error(HttpStatusCode.NotFound, $"Not Found: {method} {rest}");
		}
	}

	private string AddBlob(byte[] content)
	{
		var sha = GitHubClient.BlobSha(content);
		_blobs[sha] = content;
		return sha;
	}

	private string AddTree(Dictionary<string, string> files)
	{
		var text = string.Join("\n", files.OrderBy(kv => kv.Key, StringComparer.Ordinal).Select(kv => $"{kv.Key} {kv.Value}"));
		var sha = Convert.ToHexStringLower(SHA1.HashData(Encoding.UTF8.GetBytes("tree " + text)));
		_trees[sha] = new Dictionary<string, string>(files);
		return sha;
	}

	private string AddCommit(string tree, string[] parents)
	{
		var sha = Convert.ToHexStringLower(SHA1.HashData(Encoding.UTF8.GetBytes($"commit {tree} {string.Join(",", parents)} {++_counter}")));
		_commits[sha] = (tree, parents);
		return sha;
	}

	private static HttpResponseMessage Ok(object value) =>
		new(HttpStatusCode.OK) { Content = JsonContent.Create(value) };

	private static HttpResponseMessage Error(HttpStatusCode status, string message) =>
		new(status) { Content = JsonContent.Create(new { message }) };
}
