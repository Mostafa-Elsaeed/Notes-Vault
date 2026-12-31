using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Calendars.Accounts;

/// <param name="IsFixed">Given with the environment of the server, so the admin panel cannot change it.</param>
public record CalendarAppDto(string Provider, string Name, string? ClientId, bool HasSecret, bool IsFixed);

/// <param name="Secret">Empty keeps the one that is there.</param>
public record CalendarAppRequest(string? ClientId, string? Secret);

/// <summary>The registrations of this server with Google and Microsoft. Whoever runs it makes them there, and enters them in the admin panel or as environment variables.</summary>
public class CalendarApps(NotesDbContext db, ServerSettingsService settings, IEnumerable<ICalendarProvider> providers, IDataProtectionProvider protection, IConfiguration config)
{
	private const int MaxLength = 500;

	private IDataProtector Protector => protection.CreateProtector("NotesVault.Calendars.App");

	private static string IdKey(string provider) => $"calendars.{provider}.clientId";
	private static string SecretKey(string provider) => $"calendars.{provider}.secret";

	public ICalendarProvider Provider(string? id) =>
		providers.FirstOrDefault(p => p.Id == id) ?? throw new VaultException(VaultError.NotFound, "There is no such calendar service.");

	/// <returns>Null when this server is not registered there.</returns>
	public async Task<CalendarApp?> FindAsync(string provider, CancellationToken ct)
	{
		var tenant = config[$"Calendars:{provider}:Tenant"] is { Length: > 0 } t ? t : "common";
		if (Fixed(provider) is { } app)
		{
			return app with { Tenant = tenant };
		}

		var id = await settings.GetValueAsync(IdKey(provider), ct);
		var secret = Decrypt(await settings.GetValueAsync(SecretKey(provider), ct));
		return id is { Length: > 0 } && secret is not null ? new CalendarApp(id, secret, tenant) : null;
	}

	/// <summary>Where people of this server can sign in.</summary>
	public async Task<List<string>> ReadyAsync(CancellationToken ct)
	{
		var ready = new List<string>();
		foreach (var provider in providers)
		{
			if (await FindAsync(provider.Id, ct) is not null)
			{
				ready.Add(provider.Id);
			}
		}

		return ready;
	}

	public async Task<List<CalendarAppDto>> ListAsync(CancellationToken ct)
	{
		var list = new List<CalendarAppDto>();
		foreach (var provider in providers)
		{
			var app = await FindAsync(provider.Id, ct);
			list.Add(new CalendarAppDto(provider.Id, provider.Name, app?.ClientId, app is not null, Fixed(provider.Id) is not null));
		}

		return list;
	}

	public async Task<List<CalendarAppDto>> SaveAsync(string provider, CalendarAppRequest request, CancellationToken ct)
	{
		provider = Provider(provider).Id;
		var (id, secret) = (request.ClientId?.Trim() ?? "", request.Secret?.Trim() ?? "");
		if (id.Length is 0 or > MaxLength || secret.Length > MaxLength || (secret.Length == 0 && await FindAsync(provider, ct) is null))
		{
			throw new VaultException(VaultError.BadRequest, "Enter the client ID and the client secret.");
		}

		await settings.SetAsync(IdKey(provider), id, ct);
		if (secret.Length > 0)
		{
			await settings.SetAsync(SecretKey(provider), Protector.Protect(secret), ct);
		}

		await db.SaveChangesAsync(ct);
		return await ListAsync(ct);
	}

	/// <summary>The accounts of the users stay, and work again when it is entered again.</summary>
	public async Task<List<CalendarAppDto>> RemoveAsync(string provider, CancellationToken ct)
	{
		provider = Provider(provider).Id;
		await settings.SetAsync(IdKey(provider), "", ct);
		await settings.SetAsync(SecretKey(provider), "", ct);
		await db.SaveChangesAsync(ct);
		return await ListAsync(ct);
	}

	private CalendarApp? Fixed(string provider) =>
		config[$"Calendars:{provider}:ClientId"] is { Length: > 0 } id && config[$"Calendars:{provider}:ClientSecret"] is { Length: > 0 } secret ? new CalendarApp(id, secret, "") : null;

	private string? Decrypt(string? encrypted)
	{
		if (string.IsNullOrEmpty(encrypted))
		{
			return null;
		}

		try
		{
			return Protector.Unprotect(encrypted);
		}
		catch (CryptographicException)
		{
			return null;
		}
	}
}
