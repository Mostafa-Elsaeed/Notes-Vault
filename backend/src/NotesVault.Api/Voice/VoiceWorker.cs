using System.Collections.Concurrent;
using System.Threading.Channels;

namespace NotesVault.Api.Voice;

/// <summary>Tells the worker about new jobs, and about jobs that are no longer wanted.</summary>
public class VoiceQueue
{
	private readonly Channel<bool> _wake = Channel.CreateBounded<bool>(new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropWrite });
	private readonly ConcurrentDictionary<Guid, CancellationTokenSource> _running = new();

	public void Wake() => _wake.Writer.TryWrite(true);

	public async Task WaitAsync(CancellationToken ct) => await _wake.Reader.ReadAsync(ct);

	public void Cancel(Guid id)
	{
		if (_running.TryGetValue(id, out var source))
		{
			try
			{
				source.Cancel();
			}
			catch (ObjectDisposedException)
			{
				// It has just finished.
			}
		}
	}

	public async Task RunAsync(Guid id, Func<CancellationToken, Task> work, CancellationToken ct)
	{
		using var source = CancellationTokenSource.CreateLinkedTokenSource(ct);
		_running[id] = source;
		try
		{
			await work(source.Token);
		}
		catch (OperationCanceledException) when (!ct.IsCancellationRequested)
		{
			// The user stopped it.
		}
		finally
		{
			_running.TryRemove(id, out _);
		}
	}
}

/// <summary>Transcribes one recording at a time: each needs all the computing power that it can get.</summary>
public class VoiceWorker(IServiceScopeFactory scopes, VoiceQueue queue, ISpeechEngine engine, TimeProvider time, ILogger<VoiceWorker> log) : BackgroundService
{
	protected override async Task ExecuteAsync(CancellationToken stoppingToken)
	{
		// The database is set up only after the background services have been created.
		await Task.Yield();
		await TryAsync(s => s.RequeueInterruptedAsync(stoppingToken), stoppingToken);
		await Task.WhenAll(TranscribeAsync(stoppingToken), ApplyAsync(stoppingToken));
	}

	private async Task TranscribeAsync(CancellationToken ct)
	{
		while (true)
		{
			Guid? next = null;
			await TryAsync(async s =>
			{
				next = await s.NextAsync(ct);
				if (next is { } id)
				{
					await queue.RunAsync(id, token => s.RunAsync(id, engine, token), ct);
				}
			}, ct);

			if (next is null)
			{
				await queue.WaitAsync(ct);
			}
		}
	}

	private async Task ApplyAsync(CancellationToken ct)
	{
		using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15), time);
		while (await timer.WaitForNextTickAsync(ct))
		{
			await TryAsync(s => s.ApplyOverdueAsync(ct), ct);
			await TryAsync(s => s.ForgetLockedAsync(ct), ct);
		}
	}

	private async Task TryAsync(Func<VoiceService, Task> work, CancellationToken ct)
	{
		await using var scope = scopes.CreateAsyncScope();
		try
		{
			await work(scope.ServiceProvider.GetRequiredService<VoiceService>());
		}
		catch (Exception e) when (!ct.IsCancellationRequested)
		{
			log.LogError(e, "Voice notes: a step failed");
			await Task.Delay(TimeSpan.FromSeconds(5), ct); // a database that is away must not keep the processor busy
		}
	}
}
