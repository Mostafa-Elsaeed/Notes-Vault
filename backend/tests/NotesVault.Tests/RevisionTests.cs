using System.Net.Http.Json;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public class RevisionTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
	private static readonly DateTime Now = new(2026, 6, 15, 12, 0, 0, DateTimeKind.Utc);

	[Fact]
	public async Task Restoring_keeps_the_overwritten_text_even_right_after_another_version()
	{
		var client = await factory.UserClientAsync();
		var vault = (await (await client.PostAsJsonAsync("/api/vaults", new { name = "Main" })).Content.ReadFromJsonAsync<VaultDto>())!.Id;
		foreach (var content in new[] { "one", "two" })
		{
			await client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path = "n.md", content });
		}

		// "one" was kept a moment ago, so an ordinary write would not keep "two".
		(await client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path = "n.md", content = "one", keepRevision = true }))
			.EnsureSuccessStatusCode();

		var revisions = (await client.GetFromJsonAsync<List<RevisionDto>>($"/api/vaults/{vault}/revisions?path=n.md"))!;
		var newest = await client.GetFromJsonAsync<RevisionContentDto>($"/api/vaults/{vault}/revisions/{revisions[0].Id}");
		Assert.Equal(2, revisions.Count);
		Assert.Equal("two", newest!.Content);
	}

	private static List<(Guid Id, DateTime CreatedAt)> Every(TimeSpan step, TimeSpan startAge, int count) =>
		Enumerable.Range(0, count).Select(i => (Guid.NewGuid(), Now - startAge - step * i)).ToList();

	[Fact]
	public void Recent_versions_all_stay_and_older_ones_thin_out()
	{
		var recent = Every(TimeSpan.FromMinutes(2), TimeSpan.FromMinutes(1), 25);
		Assert.Empty(VaultService.StaleRevisions(recent, Now));

		// Every five minutes from 09:00 today back to 08:20: the quarters starting 09:00, 08:45, 08:30 and 08:15.
		var quarters = Every(TimeSpan.FromMinutes(5), TimeSpan.FromHours(3), 9);
		Assert.Equal(9 - 4, VaultService.StaleRevisions(quarters, Now).Count);

		// Four per hour two days ago, 12:00 back to 09:15: hours 12, 11, 10 and 9.
		var hourly = Every(TimeSpan.FromMinutes(15), TimeSpan.FromDays(2), 12);
		Assert.Equal(12 - 4, VaultService.StaleRevisions(hourly, Now).Count);

		// Every six hours from 40 days ago at noon: 12:00 and 06:00 and 00:00, then two full days.
		var daily = Every(TimeSpan.FromHours(6), TimeSpan.FromDays(40), 11);
		Assert.Equal(11 - 3, VaultService.StaleRevisions(daily, Now).Count);
	}

	[Fact]
	public void The_number_of_versions_is_limited_and_the_oldest_go_first()
	{
		var many = Every(TimeSpan.FromDays(1), TimeSpan.FromDays(10), VaultService.MaxRevisionsPerFile + 5);
		var stale = VaultService.StaleRevisions(many, Now);
		Assert.Equal(many.TakeLast(6).Select(r => r.Id), stale);
	}
}
