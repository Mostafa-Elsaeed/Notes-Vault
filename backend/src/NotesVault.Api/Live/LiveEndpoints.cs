using System.Security.Claims;
using System.Text.Json;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Live;

public static class LiveEndpoints
{
	/// <summary>Shorter than the time after which proxies close a silent connection.</summary>
	private static readonly TimeSpan KeepAlive = TimeSpan.FromSeconds(15);

	/// <summary>Then the app connects again, which checks the login again.</summary>
	private static readonly TimeSpan MaxDuration = TimeSpan.FromMinutes(10);

	private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

	public static IServiceCollection AddLiveUpdates(this IServiceCollection services)
	{
		services.AddSingleton<VaultFeed>();
		services.AddSingleton<VaultFeedInterceptor>();
		return services;
	}

	public static IEndpointRouteBuilder MapLiveUpdates(this IEndpointRouteBuilder app)
	{
		app.MapGet("/api/vaults/{vaultId:guid}/changes", StreamAsync).RequireAuthorization().WithTags("Vaults").RequireFeature(Features.Live);
		return app;
	}

	/// <summary>One JSON object per line for as long as the app listens. The first one says whether it has missed something.</summary>
	/// <param name="since">The last state that the app knows.</param>
	private static async Task StreamAsync(Guid vaultId, string? since, ClaimsPrincipal user, HttpContext http, VaultService vaults,
		VaultFeed feed, ServerSettingsService settings, IHostApplicationLifetime lifetime)
	{
		await vaults.EnsureVaultAsync(VaultEndpoints.UserId(user), vaultId, http.RequestAborted);

		// Without ApplicationStopping, open apps would hold up a restart of the server.
		using var end = CancellationTokenSource.CreateLinkedTokenSource(http.RequestAborted, lifetime.ApplicationStopping);
		end.CancelAfter(MaxDuration);
		var ct = end.Token;

		http.Response.ContentType = "application/x-ndjson";
		http.Response.Headers.CacheControl = "no-store, no-transform"; // no-transform: compressing would hold the lines back
		http.Response.Headers["X-Accel-Buffering"] = "no"; // the same for nginx

		async Task WriteAsync(VaultChange? change)
		{
			await http.Response.WriteAsync((change is null ? "" : JsonSerializer.Serialize(change, Json)) + "\n", ct);
			await http.Response.Body.FlushAsync(ct);
		}

		using var subscription = feed.Subscribe(vaultId);
		try
		{
			await WriteAsync(new VaultChange(subscription.At, [], [], Relist: since != subscription.At));
			var more = subscription.Changes.WaitToReadAsync(ct).AsTask();
			while (true)
			{
				if (await Task.WhenAny(more, Task.Delay(KeepAlive, ct)) != more)
				{
					ct.ThrowIfCancellationRequested();
					if (!await settings.IsOnAsync(Features.Live, ct))
					{
						return;
					}

					await WriteAsync(null);
					continue;
				}

				if (!await more)
				{
					return;
				}

				while (subscription.Changes.TryRead(out var change))
				{
					await WriteAsync(change);
				}

				more = subscription.Changes.WaitToReadAsync(ct).AsTask();
			}
		}
		catch (OperationCanceledException) when (ct.IsCancellationRequested)
		{
			// The app is gone, or it is time to connect again.
		}
	}
}
