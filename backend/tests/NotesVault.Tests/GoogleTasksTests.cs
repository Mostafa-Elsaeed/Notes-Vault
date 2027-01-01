using System.Net;
using NotesVault.Api.Calendars.Accounts;

namespace NotesVault.Tests;

public class GoogleTasksTests
{
	[Fact]
	public void A_good_answer_means_the_api_works_and_counts_the_lists()
	{
		var probe = GoogleTasks.Read(HttpStatusCode.OK, """{"items":[{"id":"a"},{"id":"b"}]}""");
		Assert.Equal(TasksReady.Ok, probe.State);
		Assert.Equal(2, probe.Lists);
	}

	[Fact]
	public void A_missing_scope_means_the_api_is_on_but_the_account_has_to_allow_tasks()
	{
		var body = """{"error":{"code":403,"message":"Request had insufficient authentication scopes.","status":"PERMISSION_DENIED","details":[{"reason":"ACCESS_TOKEN_SCOPE_INSUFFICIENT"}]}}""";
		Assert.Equal(TasksReady.NeedsPermission, GoogleTasks.Read(HttpStatusCode.Forbidden, body).State);
	}

	[Fact]
	public void A_disabled_service_means_the_api_is_not_turned_on_for_the_project()
	{
		var body = """{"error":{"code":403,"message":"Google Tasks API has not been used in project 123 before or it is disabled.","status":"PERMISSION_DENIED","details":[{"reason":"SERVICE_DISABLED"}]}}""";
		Assert.Equal(TasksReady.NotTurnedOn, GoogleTasks.Read(HttpStatusCode.Forbidden, body).State);
	}

	[Fact]
	public void An_expired_token_asks_for_the_permission_again()
	{
		Assert.Equal(TasksReady.NeedsPermission, GoogleTasks.Read(HttpStatusCode.Unauthorized, "{}").State);
	}

	[Fact]
	public void Anything_else_is_an_error_with_the_message_from_google()
	{
		var probe = GoogleTasks.Read(HttpStatusCode.InternalServerError, """{"error":{"message":"Backend error","status":"INTERNAL"}}""");
		Assert.Equal(TasksReady.Error, probe.State);
		Assert.Equal("Backend error", probe.Detail);
	}
}
