using NotesVault.Api.Calendars.Sync;

namespace NotesVault.Tests;

public class TaskFieldsTests
{
	[Fact]
	public void A_task_with_a_date_keeps_its_title_and_reads_the_day()
	{
		var task = TaskNote.Parse("Buy milk @Date:03/01/2027");
		Assert.Equal("Buy milk", task.Title);
		Assert.Equal(new DateOnly(2027, 1, 3), task.Day);
		Assert.Null(task.Time);
		Assert.False(task.Done);
	}

	[Fact]
	public void An_iso_date_is_read_the_same_as_a_day_month_year_one()
	{
		Assert.Equal(new DateOnly(2027, 1, 3), TaskNote.Parse("x @Date:2027-01-03").Day);
		Assert.Equal(new DateOnly(2027, 1, 3), TaskNote.Parse("x @Day:3/1/2027").Day);
	}

	[Fact]
	public void A_time_is_read_and_the_title_stays_clean()
	{
		var task = TaskNote.Parse("Call the bank @Date:2027-01-03, @Time:6:30pm");
		Assert.Equal("Call the bank", task.Title);
		Assert.Equal(new TimeOnly(18, 30), task.Time);
	}

	[Fact]
	public void A_twenty_four_hour_time_works_and_so_does_midday()
	{
		Assert.Equal(new TimeOnly(18, 30), TaskNote.Parse("x @Time:18:30").Time);
		Assert.Equal(new TimeOnly(12, 0), TaskNote.Parse("x @Time:12:00pm").Time);
		Assert.Equal(new TimeOnly(0, 0), TaskNote.Parse("x @Time:12:00am").Time);
	}

	[Fact]
	public void A_done_status_is_seen()
	{
		Assert.True(TaskNote.Parse("Ship it %Status:Done @Date:2027-01-03").Done);
		Assert.False(TaskNote.Parse("Ship it %Status:Doing @Date:2027-01-03").Done);
	}

	[Fact]
	public void A_task_with_no_date_has_no_day()
	{
		var task = TaskNote.Parse("Someday maybe !Priority:Low");
		Assert.Null(task.Day);
		Assert.Equal("Someday maybe", task.Title);
	}

	[Fact]
	public void An_impossible_date_is_not_read()
	{
		Assert.Null(TaskNote.Parse("x @Date:31/02/2027").Day);
	}

	[Fact]
	public void Properties_above_the_first_line_are_skipped()
	{
		var task = TaskNote.Parse("---\ntitle: note\n---\n\nPay rent @Date:2027-01-03");
		Assert.Equal("Pay rent", task.Title);
		Assert.Equal(new DateOnly(2027, 1, 3), task.Day);
	}

	[Fact]
	public void Every_field_is_taken_out_of_the_title()
	{
		var task = TaskNote.Parse("Plan the week !Priority:High, %Status:Todo, @Date:2027-01-03, @Time:9:00am, ^Reminder:1h, *Repeat:1w, ~List:Home");
		Assert.Equal("Plan the week", task.Title);
		Assert.Equal(new DateOnly(2027, 1, 3), task.Day);
		Assert.Equal(new TimeOnly(9, 0), task.Time);
	}
}
