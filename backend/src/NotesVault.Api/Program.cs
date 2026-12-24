using Microsoft.AspNetCore.DataProtection;
using NotesVault.Api;
using NotesVault.Api.Admin;
using NotesVault.Api.Ai;
using NotesVault.Api.Auth;
using NotesVault.Api.Clipper;
using NotesVault.Api.Data;
using NotesVault.Api.GitHub;
using NotesVault.Api.Mcp;
using NotesVault.Api.Peers;
using NotesVault.Api.Plugins;
using NotesVault.Api.Sharing;
using NotesVault.Api.Vaults;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddNotesDatabase(builder.Configuration);
builder.Services.AddNotesAuth();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<VaultService>();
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
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<VaultExceptionHandler>();

// Keep login cookies valid across restarts / containers by persisting the key ring.
if (builder.Configuration["DataProtection:KeysPath"] is { Length: > 0 } keysPath)
{
	builder.Services.AddDataProtection().PersistKeysToFileSystem(new DirectoryInfo(keysPath));
}

var app = builder.Build();

app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapGet("/api/health", (IConfiguration config) => Results.Ok(new
{
	status = "ok",
	database = DatabaseSetup.ParseProvider(config["Database:Provider"]).ToString(),
}));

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

await app.MigrateNotesDatabaseAsync();
await app.InitializeSetupAsync();
await app.RunAsync();

public partial class Program;
