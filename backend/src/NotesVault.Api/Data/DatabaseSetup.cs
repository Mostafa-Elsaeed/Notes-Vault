using Microsoft.EntityFrameworkCore;
using NotesVault.Data;

namespace NotesVault.Api.Data;

public enum DatabaseProvider
{
	Sqlite,
	Postgres,
}

/// <summary>
/// Picks the EF Core provider from configuration at deploy time:
///   Database__Provider = Sqlite | Postgres
///   ConnectionStrings__Notes = ...
/// Each provider has its own migrations assembly, because SQLite and PostgreSQL produce different migration code.
/// </summary>
public static class DatabaseSetup
{
	public static DatabaseProvider ParseProvider(string? value) =>
		value?.Trim().ToLowerInvariant() switch
		{
			null or "" or "sqlite" => DatabaseProvider.Sqlite,
			"postgres" or "postgresql" or "npgsql" => DatabaseProvider.Postgres,
			_ => throw new InvalidOperationException(
				$"Unknown Database:Provider '{value}'. Use 'Sqlite' or 'Postgres'."),
		};

	public static IServiceCollection AddNotesDatabase(this IServiceCollection services, IConfiguration config)
	{
		var provider = ParseProvider(config["Database:Provider"]);
		var connection = config.GetConnectionString("Notes");

		services.AddDbContext<NotesDbContext>(options =>
		{
			switch (provider)
			{
				case DatabaseProvider.Sqlite:
					options.UseSqlite(connection ?? "Data Source=notes.db",
						o => o.MigrationsAssembly("NotesVault.Migrations.Sqlite"));
					break;
				case DatabaseProvider.Postgres:
					if (string.IsNullOrWhiteSpace(connection))
					{
						throw new InvalidOperationException(
							"ConnectionStrings:Notes is required when Database:Provider is Postgres.");
					}

					options.UseNpgsql(connection, o => o.MigrationsAssembly("NotesVault.Migrations.Postgres"));
					break;
			}
		});

		return services;
	}

	public static async Task MigrateNotesDatabaseAsync(this WebApplication app)
	{
		if (!app.Configuration.GetValue("Database:MigrateOnStartup", true))
		{
			return;
		}

		await using var scope = app.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<NotesDbContext>();
		await db.Database.MigrateAsync();
	}
}
