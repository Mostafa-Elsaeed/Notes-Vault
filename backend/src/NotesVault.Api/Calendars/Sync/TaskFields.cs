using System.Globalization;
using System.Text.RegularExpressions;

namespace NotesVault.Api.Calendars.Sync;

/// <summary>What a task note says about itself, read from its first line. Mirrors lib/tasks/fields.ts on the server.</summary>
/// <param name="Day">The due date, or none.</param>
/// <param name="Time">The time of day, or none when it is a whole day.</param>
/// <param name="Done">Whether its status is "done".</param>
public partial record TaskNote(string Title, DateOnly? Day, TimeOnly? Time, bool Done)
{
	/// <summary>Reads the fields of a task note. Empty title and no day when there is nothing to sync.</summary>
	public static TaskNote Parse(string content)
	{
		var line = FirstLine(content);
		var title = line;
		DateOnly? day = null;
		TimeOnly? time = null;
		var done = false;

		// From the back, so removing one does not move the next.
		foreach (var (kind, match) in Fields(line).OrderByDescending(f => f.Match.Index))
		{
			var value = match.Groups[1].Value.Trim();
			switch (kind)
			{
				case "day" when day is null && ReadDay(value) is { } d:
					day = d;
					break;
				case "time" when time is null && ReadClock(value) is { } t:
					time = t;
					break;
				case "status" when StatusIsDone(value):
					done = true;
					break;
			}

			// The title is what stays when every field and the comma after it is taken out.
			var end = match.Index + match.Length;
			end += CommaAfter().Match(line[end..]).Value.Length;
			title = $"{title[..match.Index]} {title[Math.Min(end, title.Length)..]}";
		}

		return new TaskNote(title.Trim(), day, time, done);
	}

	/// <summary>The first line with text, below a "---" block of properties if there is one.</summary>
	private static string FirstLine(string content)
	{
		var lines = content.ReplaceLineEndings("\n").Split('\n');
		var start = lines.Length > 0 && lines[0].TrimEnd() == "---" ? Array.FindIndex(lines, 1, l => l.TrimEnd() == "---") : -1;
		return lines.Skip(start + 1).FirstOrDefault(l => !string.IsNullOrWhiteSpace(l))?.Trim() ?? "";
	}

	/// <summary>Turns "2027-01-03" or "03/01/2027" into a day. The year is the part over 31, else it comes last.</summary>
	public static DateOnly? ReadDay(string text)
	{
		var parts = text.Split('/', '.', '-');
		if (parts.Length != 3 || !parts.All(p => int.TryParse(p, NumberStyles.None, CultureInfo.InvariantCulture, out _)))
		{
			return null;
		}

		var numbers = parts.Select(p => int.Parse(p, CultureInfo.InvariantCulture)).ToArray();
		var (year, month, day) = numbers[0] > 31 ? (numbers[0], numbers[1], numbers[2]) : (numbers[2], numbers[1], numbers[0]);
		// A real day only: "31/02/2027" is not one.
		if (year is < 1 or > 9999 || month is < 1 or > 12 || day < 1 || day > DateTime.DaysInMonth(year, month))
		{
			return null;
		}

		return new DateOnly(year, month, day);
	}

	/// <summary>Turns "6:30pm", "18:30" or "7" into a time. Null for what is no time.</summary>
	public static TimeOnly? ReadClock(string text)
	{
		var m = Clock().Match(text.Trim());
		// "7m" without an a or p is not a time.
		if (!m.Success || (!m.Groups[4].Success && text.Contains('m', StringComparison.OrdinalIgnoreCase)))
		{
			return null;
		}

		var hour = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture);
		var minutes = m.Groups[2].Success ? int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture) : 0;
		var seconds = m.Groups[3].Success ? int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture) : 0;
		var half = m.Groups[4].Success;
		if (minutes > 59 || seconds > 59 || (half ? hour is < 1 or > 12 : hour > 23))
		{
			return null;
		}

		var afternoon = half && m.Groups[4].Value.Equals("p", StringComparison.OrdinalIgnoreCase);
		return new TimeOnly(half ? hour % 12 + (afternoon ? 12 : 0) : hour, minutes, seconds);
	}

	/// <summary>A status counts as done when its name, lower-case and without spaces, is "done".</summary>
	private static bool StatusIsDone(string value) =>
		value.Trim('"').Replace(" ", "").Equals("done", StringComparison.OrdinalIgnoreCase);

	private static IEnumerable<(string Kind, Match Match)> Fields(string line) =>
		Specs.SelectMany(spec => spec.Pattern.Matches(line).Select(m => (spec.Kind, m)));

	/// <param name="Pattern">Captures the value in group 1, like the field patterns of fields.ts.</param>
	private sealed record Spec(string Kind, Regex Pattern);

	// The same fields as lib/tasks/fields.ts, in the same notation. Only day, time and status are read; the rest are removed so the title is clean.
	private static readonly Spec[] Specs =
	[
		Field("priority", "!", "Priority", @"\p{L}+"),
		Field("status", "%", "Status", @"to do|""[^""\n]+""|[\p{L}\p{N}_-]+"),
		Field("day", "@", "Date|Day", @"\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}"),
		Field("time", "@", "Time", @"\d{1,2}(?::\d{2}){0,2}(?: ?[ap]m)?"),
		Field("remind", @"\^", "Reminder|Remind|Every", @"[\dwdhms]+|at its time"),
		Field("repeat", "*@", "Repeat", @"[\w ]+"),
		Field("done", "@", "Done", @"\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}"),
		Field("spent", "@", "Spent", @"[\dwdhms]+"),
		Field("list", "~", "List", @"""[^""\n]+""|[\p{L}\p{N}_-]+"),
	];

	private static Spec Field(string kind, string sign, string names, string value) =>
		new(kind, new Regex($@"(?<![^\s,(])[{sign}](?:{names}):\s?({value})(?![\p{{L}}\p{{N}}:/])", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled));

	[GeneratedRegex(@"^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))? ?([ap])?\.?m?\.?$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
	private static partial Regex Clock();

	[GeneratedRegex(@"^\s*,", RegexOptions.CultureInvariant)]
	private static partial Regex CommaAfter();
}
