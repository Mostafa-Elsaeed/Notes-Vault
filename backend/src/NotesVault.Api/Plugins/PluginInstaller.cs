using System.Net;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Plugins;

/// <summary>An entry of Obsidian's community plugin directory.</summary>
public record PluginListing(string Id, string Name, string Author, string Description, string Repo);

public record PluginDirectoryDto(bool Enabled, IReadOnlyList<PluginListing> Plugins);

/// <summary>The fields of a plugin's manifest.json that the app uses.</summary>
public record PluginManifest(
	string Id,
	string Name,
	string Version,
	string? MinAppVersion,
	string? Description,
	string? Author,
	string? AuthorUrl,
	bool IsDesktopOnly);

public record InstallPluginRequest(string? Id);

/// <summary>
/// Installs community plugins the way Obsidian does: the version comes from manifest.json in the repository, and
/// manifest.json, main.js and styles.css from the GitHub release with that tag. Files go to
/// <c>.obsidian/plugins/&lt;id&gt;/</c> in the vault. Only plugins listed in Obsidian's directory can be installed,
/// so users cannot make the server fetch arbitrary addresses.
/// </summary>
public partial class PluginInstaller(
	IHttpClientFactory http,
	VaultService vaults,
	ServerSettingsService settings,
	ILogger<PluginInstaller> log)
{
	public const string HttpClientName = "plugins";
	public const string DirectoryUrl =
		"https://raw.githubusercontent.com/obsidianmd/obsidian-releases/HEAD/community-plugins.json";

	private const long MaxFileBytes = 20 * 1024 * 1024;
	private static readonly TimeSpan DirectoryLifetime = TimeSpan.FromHours(1);
	private static readonly SemaphoreSlim DirectoryLock = new(1, 1);
	private static (DateTime LoadedAt, List<PluginListing> Plugins)? _directory;

	private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
	{
		NumberHandling = JsonNumberHandling.AllowReadingFromString,
	};

	[GeneratedRegex("^[a-z0-9][a-z0-9_-]*$")]
	private static partial Regex IdPattern();

	[GeneratedRegex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")]
	private static partial Regex RepoPattern();

	[GeneratedRegex("^[0-9A-Za-z][0-9A-Za-z.+-]*$")]
	private static partial Regex VersionPattern();

	public async Task<PluginDirectoryDto> DirectoryAsync(CancellationToken ct)
	{
		if (!(await settings.GetAsync(ct)).PluginsEnabled)
		{
			return new PluginDirectoryDto(false, []);
		}

		return new PluginDirectoryDto(true, await LoadDirectoryAsync(ct));
	}

	public async Task<PluginManifest> InstallAsync(Guid userId, Guid vaultId, string? id, CancellationToken ct)
	{
		if (!(await settings.GetAsync(ct)).PluginsEnabled)
		{
			throw new VaultException(VaultError.BadRequest, "Community plugins are turned off on this server.");
		}

		// Checks the vault belongs to the user before anything is downloaded.
		await vaults.ListEntriesAsync(userId, vaultId, ct);

		id = id?.Trim() ?? "";
		var listing = (await LoadDirectoryAsync(ct)).FirstOrDefault(p => p.Id == id)
			?? throw new VaultException(VaultError.NotFound, $"There is no community plugin with the id \"{id}\".");
		if (!RepoPattern().IsMatch(listing.Repo))
		{
			throw new VaultException(VaultError.BadRequest, $"The plugin's repository \"{listing.Repo}\" is not valid.");
		}

		var latest = ParseManifest(await GetTextAsync($"https://raw.githubusercontent.com/{listing.Repo}/HEAD/manifest.json", ct)
			?? throw Unavailable(listing, "its repository has no manifest.json"));
		if (!VersionPattern().IsMatch(latest.Version))
		{
			throw Unavailable(listing, $"its version \"{latest.Version}\" is not valid");
		}

		var release = $"https://github.com/{listing.Repo}/releases/download/{Uri.EscapeDataString(latest.Version)}";
		var mainJs = await GetTextAsync($"{release}/main.js", ct)
			?? throw Unavailable(listing, $"release {latest.Version} has no main.js");
		var manifestText = await GetTextAsync($"{release}/manifest.json", ct);
		var manifest = manifestText is null ? latest : ParseManifest(manifestText);
		if (manifest.Id != listing.Id)
		{
			throw Unavailable(listing, $"its manifest says it is \"{manifest.Id}\"");
		}

		if (manifest.IsDesktopOnly)
		{
			throw new VaultException(VaultError.BadRequest,
				$"{listing.Name} is made for desktop Obsidian only. It needs parts of the computer a browser cannot reach.");
		}

		var styles = await GetTextAsync($"{release}/styles.css", ct);
		var folder = $".obsidian/plugins/{manifest.Id}";
		await vaults.WriteTextAsync(userId, vaultId, $"{folder}/manifest.json", manifestText ?? JsonSerializer.Serialize(manifest, Json), null, ct);
		await vaults.WriteTextAsync(userId, vaultId, $"{folder}/main.js", mainJs, null, ct);
		if (styles is not null)
		{
			await vaults.WriteTextAsync(userId, vaultId, $"{folder}/styles.css", styles, null, ct);
		}

		log.LogInformation("Installed plugin {Plugin} {Version} into vault {Vault}", manifest.Id, manifest.Version, vaultId);
		return manifest;
	}

	private async Task<List<PluginListing>> LoadDirectoryAsync(CancellationToken ct)
	{
		if (_directory is { } cached && DateTime.UtcNow - cached.LoadedAt < DirectoryLifetime)
		{
			return cached.Plugins;
		}

		await DirectoryLock.WaitAsync(ct);
		try
		{
			if (_directory is { } again && DateTime.UtcNow - again.LoadedAt < DirectoryLifetime)
			{
				return again.Plugins;
			}

			var text = await GetTextAsync(DirectoryUrl, ct)
				?? throw new VaultException(VaultError.BadRequest, "The community plugin directory could not be loaded.");
			var plugins = (JsonSerializer.Deserialize<List<PluginListing>>(text, Json) ?? [])
				.Where(p => p is { Id: not null, Repo: not null } && IdPattern().IsMatch(p.Id))
				.Select(p => p with { Name = p.Name ?? p.Id, Author = p.Author ?? "", Description = p.Description ?? "" })
				.ToList();
			_directory = (DateTime.UtcNow, plugins);
			return plugins;
		}
		finally
		{
			DirectoryLock.Release();
		}
	}

	/// <summary>Forgets the cached directory (tests swap the directory between cases).</summary>
	public static void ClearCache() => _directory = null;

	private static PluginManifest ParseManifest(string text)
	{
		try
		{
			var manifest = JsonSerializer.Deserialize<PluginManifest>(text, Json);
			if (manifest is { Id: not null, Name: not null, Version: not null } && IdPattern().IsMatch(manifest.Id))
			{
				return manifest;
			}
		}
		catch (JsonException)
		{
			// reported below
		}

		throw new VaultException(VaultError.BadRequest, "The plugin's manifest.json is not valid.");
	}

	/// <summary>The body of a file, or null when it does not exist.</summary>
	private async Task<string?> GetTextAsync(string url, CancellationToken ct)
	{
		using var response = await http.CreateClient(HttpClientName).GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
		if (response.StatusCode == HttpStatusCode.NotFound)
		{
			return null;
		}

		if (!response.IsSuccessStatusCode)
		{
			throw new VaultException(VaultError.BadRequest, $"GitHub answered {(int)response.StatusCode} for {url}.");
		}

		if (response.Content.Headers.ContentLength > MaxFileBytes)
		{
			throw new VaultException(VaultError.BadRequest, $"{url} is larger than {MaxFileBytes / 1024 / 1024} MB.");
		}

		var text = await response.Content.ReadAsStringAsync(ct);
		return text.Length > MaxFileBytes
			? throw new VaultException(VaultError.BadRequest, $"{url} is larger than {MaxFileBytes / 1024 / 1024} MB.")
			: text;
	}

	private static VaultException Unavailable(PluginListing listing, string why) =>
		new(VaultError.BadRequest, $"{listing.Name} cannot be installed: {why}.");
}
