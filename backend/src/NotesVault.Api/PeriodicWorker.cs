namespace NotesVault.Api;

/// <summary>Does something again and again while the server runs. When it fails, it is logged and tried again the next time.</summary>
public abstract class PeriodicWorker(TimeProvider time, ILogger logger) : BackgroundService
{
	protected TimeProvider Time { get; } = time;

	protected abstract TimeSpan Interval { get; }

	/// <summary>Asked once, at the start.</summary>
	protected virtual bool Enabled => true;

	protected abstract Task RunOnceAsync(CancellationToken ct);

	protected override async Task ExecuteAsync(CancellationToken stoppingToken)
	{
		if (!Enabled)
		{
			return;
		}

		using var timer = new PeriodicTimer(Interval, Time);
		while (await timer.WaitForNextTickAsync(stoppingToken))
		{
			try
			{
				await RunOnceAsync(stoppingToken);
			}
			catch (Exception e) when (e is not OperationCanceledException)
			{
				logger.LogError(e, "{Worker} failed", GetType().Name);
			}
		}
	}
}
