namespace NotesVault.Api;

public static class UnixTime
{
	/// <summary>Milliseconds since 1970, as the app counts. Times come from the database without their kind, and are always UTC.</summary>
	public static long ToUnixMs(this DateTime utc) => new DateTimeOffset(DateTime.SpecifyKind(utc, DateTimeKind.Utc)).ToUnixTimeMilliseconds();
}
