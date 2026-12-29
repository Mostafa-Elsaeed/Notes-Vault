using NotesVault.Api.Admin;

namespace NotesVault.Api.Reminders;

/// <summary>Looks every few seconds whether it is time for a reminder.</summary>
public class ReminderWorker(IServiceScopeFactory scopes, IConfiguration config, TimeProvider time, ILogger<ReminderWorker> logger) : PeriodicWorker(time, logger)
{
	protected override TimeSpan Interval => TimeSpan.FromSeconds(10);

	protected override bool Enabled => config.GetValue("Reminders:Background", true);

	protected override async Task RunOnceAsync(CancellationToken ct)
	{
		await using var scope = scopes.CreateAsyncScope();
		if (await scope.ServiceProvider.GetRequiredService<ServerSettingsService>().IsOnAsync(Features.Reminders, ct))
		{
			await scope.ServiceProvider.GetRequiredService<ReminderService>().SendDueAsync(ct);
		}
	}
}
