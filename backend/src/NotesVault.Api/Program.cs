using Microsoft.AspNetCore.DataProtection;
using NotesVault.Api.Demo;
using NotesVault.Api;
using NotesVault.Api.Admin;
using NotesVault.Api.Ai;
using NotesVault.Api.Auth;
using NotesVault.Api.Calendars;
using NotesVault.Api.Clipper;
using NotesVault.Api.Data;
using NotesVault.Api.GitHub;
using NotesVault.Api.Handwriting;
using NotesVault.Api.Live;
using NotesVault.Api.Mcp;
using NotesVault.Api.Peers;
using NotesVault.Api.Plugins;
using NotesVault.Api.Preferences;
using NotesVault.Api.Reminders;
using NotesVault.Api.Sharing;
using NotesVault.Api.Quotas;
using NotesVault.Api.Vaults;
using NotesVault.Api.Voice;

// The server starts itself like this to transcribe a recording.
if (args is [Transcriber.Command, var task])
{
	return Transcriber.Run(task);
}

var builder = WebApplication.CreateBuilder(args);

// Kestrel's own limit is lower than what the upload of an attachment allows.
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = VaultEndpoints.MaxUploadBytes + 1024 * 1024);

builder.Services.AddNotesDatabase(builder.Configuration);
builder.Services.AddNotesAuth();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<VaultService>();
builder.Services.AddScoped<DeletedFiles>();
builder.Services.AddHostedService<DeletedFilesCleaner>();
builder.Services.AddScoped<VaultExport>();
builder.Services.AddScoped<ServerSettingsService>();
builder.Services.AddScoped<AdminService>();
builder.Services.AddSingleton<SetupState>();
builder.Services.AddGitHubSync();
builder.Services.AddPeerSync();
builder.Services.AddPlugins();
builder.Services.AddSharing();
builder.Services.AddAi();
builder.Services.AddVaultMcp();
builder.Services.AddWebClipper();
builder.Services.AddVoiceNotes();
builder.Services.AddLiveUpdates();
builder.Services.AddHandwriting();
builder.Services.AddReminders();
builder.Services.AddCalendars();
builder.Services.AddDemo();
builder.Services.AddStorageQuota();
builder.Services.AddWebApp();
builder.Services.AddApiDocs(builder.Configuration);
builder.Services.AddRateLimiter(o => o.RejectionStatusCode = StatusCodes.Status429TooManyRequests);
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<VaultExceptionHandler>();

// Keep login cookies valid across restarts / containers by persisting the key ring.
if (builder.Configuration["DataProtection:KeysPath"] is { Length: > 0 } keysPath)
{
	builder.Services.AddDataProtection().PersistKeysToFileSystem(new DirectoryInfo(keysPath));
}

var app = builder.Build();

app.UseBrowserSafety();
app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseWebApp();
app.UseApiDocs();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapGet("/api/health", (IConfiguration config) => Results.Ok(new
{
	status = "ok",
	database = DatabaseSetup.ParseProvider(config["Database:Provider"]).ToString(),
})).WithTags("Health");

app.MapApiDocs(app.Configuration);
app.MapNotesAuth();
app.MapSetup();
app.MapAdminEndpoints();
app.MapGitHubEndpoints();
app.MapPeerEndpoints();
app.MapPluginEndpoints();
app.MapVaultEndpoints();
app.MapShareEndpoints();
app.MapAiEndpoints();
app.MapVaultMcp();
app.MapWebClipper();
app.MapVoiceNotes();
app.MapLiveUpdates();
app.MapHandwriting();
app.MapReminders();
app.MapCalendars();
app.MapPreferences();
app.MapDemo();

await app.MigrateNotesDatabaseAsync();
await app.InitializeSetupAsync();
await app.RunAsync();
return 0;

public partial class Program;
