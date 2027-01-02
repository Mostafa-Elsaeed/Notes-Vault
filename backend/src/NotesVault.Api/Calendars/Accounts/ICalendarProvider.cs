namespace NotesVault.Api.Calendars.Accounts;

/// <summary>What Google or Microsoft gave to whoever runs this server, for signing in there.</summary>
/// <param name="Tenant">Only for Microsoft: whose accounts may sign in.</param>
public record CalendarApp(string ClientId, string Secret, string Tenant);

/// <param name="Refresh">Not always given: then the one from before stays.</param>
/// <param name="Scope">What the person has allowed, which can be less than what was asked for.</param>
public record Tokens(string Access, TimeSpan For, string? Refresh, string Scope);

/// <param name="IsShown">Whether it is on in the calendar of the provider, too.</param>
public record RemoteCalendar(string Id, string Name, bool CanChange, bool IsShown);

/// <param name="Name">The address, to tell accounts apart.</param>
public record RemoteAccount(string Name, List<RemoteCalendar> Calendars);

/// <param name="Start">In UTC, or a day without a time.</param>
/// <param name="End">Not in it any more. For whole days the day after the last.</param>
public record EventTimes(DateTime Start, DateTime End, bool AllDay);

/// <summary>What is null stays as it is.</summary>
public record EventChange(string? Title, string? Place, EventTimes? Times);

/// <summary>A calendar on the internet where people sign in, and which lets apps change events.</summary>
public interface ICalendarProvider
{
	string Id { get; }

	/// <summary>For people: "Google".</summary>
	string Name { get; }

	/// <summary>The page where the person signs in and allows it.</summary>
	string SignInUrl(CalendarApp app, string returnTo, string state, string challenge);

	/// <param name="verifier">Shows that this server has begun the sign-in.</param>
	Task<Tokens> SignInAsync(CalendarApp app, string returnTo, string code, string verifier, CancellationToken ct);

	Task<Tokens> RefreshAsync(CalendarApp app, string refreshToken, CancellationToken ct);

	/// <summary>Tells the provider that the account is not used here any more, where that is possible.</summary>
	Task ForgetAsync(string refreshToken, CancellationToken ct);

	Task<RemoteAccount> GetAccountAsync(string token, CancellationToken ct);

	/// <summary>The events between two days, with those that repeat on each of their days.</summary>
	Task<List<CalendarEventDto>> GetEventsAsync(string token, CalendarRef calendar, DateOnly from, DateOnly to, CancellationToken ct);

	Task AddAsync(string token, string calendar, EventChange what, CancellationToken ct);

	/// <summary>One of several that repeat changes alone. Guests are told.</summary>
	Task ChangeAsync(string token, string calendar, string id, EventChange change, CancellationToken ct);

	Task DeleteAsync(string token, string calendar, string id, CancellationToken ct);
}

/// <param name="Id">Here.</param>
/// <param name="RemoteId">At the provider.</param>
public record CalendarRef(Guid Id, string RemoteId, bool CanChange);

/// <param name="needsSignIn">The person has taken it back, or it has ended.</param>
/// <param name="gone">What was asked for is not at the provider any more.</param>
public class CalendarProviderException(string message, bool needsSignIn = false, bool gone = false) : Exception(message)
{
	public bool NeedsSignIn { get; } = needsSignIn;
	public bool Gone { get; } = gone;
}
