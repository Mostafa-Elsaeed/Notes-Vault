using NotesVault.Api.Data;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public class VaultPathTests
{
	[Theory]
	[InlineData("Note.md", "Note.md")]
	[InlineData("/Folder/Note.md/", "Folder/Note.md")]
	[InlineData("Folder\\Sub\\Note.md", "Folder/Sub/Note.md")]
	[InlineData(".obsidian/plugins/x/data.json", ".obsidian/plugins/x/data.json")]
	[InlineData("Ünïcode ✓/日本語.md", "Ünïcode ✓/日本語.md")]
	public void Normalize_accepts_valid_paths(string input, string expected) =>
		Assert.Equal(expected, VaultPath.Normalize(input));

	[Theory]
	[InlineData("")]
	[InlineData("   ")]
	[InlineData("/")]
	[InlineData("../etc/passwd")]
	[InlineData("a/../../b.md")]
	[InlineData("a/./b.md")]
	[InlineData("a//b.md")]
	[InlineData("bad:name.md")]
	[InlineData("what?.md")]
	[InlineData("tab\tname.md")]
	[InlineData(" leading.md")]
	public void Normalize_rejects_unsafe_paths(string input)
	{
		var error = Assert.Throws<VaultException>(() => VaultPath.Normalize(input));
		Assert.Equal(VaultError.BadRequest, error.Error);
	}

	[Fact]
	public void Normalize_rejects_overlong_paths() =>
		Assert.Throws<VaultException>(() => VaultPath.Normalize(new string('a', VaultPath.MaxLength + 1)));

	[Fact]
	public void Ancestors_lists_parent_folders_outermost_first() =>
		Assert.Equal(["a", "a/b"], VaultPath.Ancestors("a/b/c.md"));

	[Theory]
	[InlineData("a/b", "a", true)]
	[InlineData("a", "a", true)]
	[InlineData("ab", "a", false)]
	public void IsSameOrDescendant_matches_whole_segments(string candidate, string folder, bool expected) =>
		Assert.Equal(expected, VaultPath.IsSameOrDescendant(candidate, folder));

	[Theory]
	[InlineData(null, DatabaseProvider.Sqlite)]
	[InlineData("SQLite", DatabaseProvider.Sqlite)]
	[InlineData("postgres", DatabaseProvider.Postgres)]
	[InlineData("PostgreSQL", DatabaseProvider.Postgres)]
	public void ParseProvider_reads_configuration(string? value, DatabaseProvider expected) =>
		Assert.Equal(expected, DatabaseSetup.ParseProvider(value));

	[Fact]
	public void ParseProvider_rejects_unknown_provider() =>
		Assert.Throws<InvalidOperationException>(() => DatabaseSetup.ParseProvider("oracle"));
}
