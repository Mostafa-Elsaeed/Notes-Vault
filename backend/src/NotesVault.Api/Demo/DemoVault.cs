using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Demo;

/// <summary>The notes that a demo starts with: the files in the folder Sample, which are part of the program.</summary>
public partial class DemoVault(VaultService vaults, TimeProvider time)
{
	public const string Name = "Demo vault";

	private const string Folder = "demo/";
	private static readonly Assembly Program = typeof(DemoVault).Assembly;

	public async Task CreateAsync(Guid userId, CancellationToken ct)
	{
		var vault = await vaults.CreateVaultAsync(userId, Name, ct);
		foreach (var resource in Program.GetManifestResourceNames().Where(n => n.StartsWith(Folder)).Order())
		{
			using var reader = new StreamReader(Program.GetManifestResourceStream(resource)!, Encoding.UTF8);
			// Windows writes the separators of folders differently.
			var path = resource[Folder.Length..].Replace('\\', '/');
			await vaults.WriteTextAsync(userId, vault.Id, path, Dated(await reader.ReadToEndAsync(ct)), null, ct);
		}
	}

	/// <summary>Fills in days such as {{today}} or {{today+3}}, so that the calendar is never empty.</summary>
	private string Dated(string text) => Day().Replace(text, m =>
		time.GetUtcNow().AddDays(m.Groups[1].Success ? int.Parse(m.Groups[1].Value) : 0).ToString("yyyy-MM-dd"));

	[GeneratedRegex(@"\{\{today([+-]\d+)?\}\}")]
	private static partial Regex Day();
}
