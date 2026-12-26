/**
 * @fileoverview The network view with the Owner's choices applied: the collector's facts, their
 * device names, types and tags, and the alerts they cleared.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Text.Json;
using Microsoft.Extensions.Logging;

namespace ContactsApi.Infrastructure.Home;

/// <summary>Joins the collector's answers with the Owner's choices</summary>
public class HomeNetworkService
{
    /// <summary>The most events one answer of the collector holds</summary>
    private const int MaxEvents = 200;

    // Each change reads the document, edits it and writes it back; two tabs must not lose one another's change
    private static readonly SemaphoreSlim Writes = new(1, 1);

    private readonly HomeNetworkClient _client;
    private readonly IHomeNetworkPrefsStore _store;
    private readonly TimeProvider _time;
    private readonly ILogger<HomeNetworkService> _logger;

    /// <summary>Creates the service</summary>
    public HomeNetworkService(HomeNetworkClient client, IHomeNetworkPrefsStore store, TimeProvider time, ILogger<HomeNetworkService> logger)
    {
        _client = client;
        _store = store;
        _time = time;
        _logger = logger;
    }

    /// <summary>Every known device, with the Owner's name, type and tags</summary>
    public async Task<IReadOnlyList<NetDevice>> GetDevicesAsync(string owner, CancellationToken ct)
    {
        var prefs = await PrefsAsync(owner, ct);
        return (await _client.GetDevicesAsync(ct)).Select(d =>
        {
            var choice = prefs.Device(d.Mac);
            return d with
            {
                CustomName = choice?.Name,
                Tags = choice?.Tags ?? Array.Empty<string>(),
                Kind = choice?.Kind ?? d.Kind,
                DetectedKind = d.Kind
            };
        }).ToList();
    }

    /// <summary>Recent events, each marked when the Owner cleared it</summary>
    public async Task<IReadOnlyList<NetEvent>> GetEventsAsync(string owner, int limit, DateTimeOffset? since, CancellationToken ct)
    {
        var prefs = await PrefsAsync(owner, ct);
        return (await _client.GetEventsAsync(limit, since, ct)).Select(e => e with { Cleared = prefs.IsCleared(e) }).ToList();
    }

    /// <summary>The overview; cleared alerts are not counted as open</summary>
    public async Task<NetSummary> GetSummaryAsync(string owner, CancellationToken ct)
    {
        var summary = await _client.GetSummaryAsync(ct);
        var prefs = await PrefsAsync(owner, ct);
        if (!prefs.AnyCleared)
        {
            return summary;
        }

        // Whole minutes, so requests in the same minute share the collector's cached answer
        var now = _time.GetUtcNow();
        var dayAgo = now.AddDays(-1).AddSeconds(-now.Second);
        var open = (await _client.GetEventsAsync(MaxEvents, dayAgo, ct))
            .Where(e => e.Severity is "warning" or "critical" && !prefs.IsCleared(e)).ToList();
        return summary with { Alerts = new NetAlerts(open.Count, open.Count(e => e.Severity == "critical"), open.Take(5).ToList()) };
    }

    /// <summary>Saves the name, type and tags of a device; an empty choice forgets them</summary>
    /// <exception cref="HomeInvalidInputException">The choice is outside the schema</exception>
    public async Task<NetDeviceChoice> SaveDeviceAsync(string owner, string mac, JsonElement body, CancellationToken ct)
    {
        var choice = HomeNetworkPrefs.ParseChoice(body);
        await ChangeAsync(owner, p => p.WithDevice(mac, choice), ct);
        return choice;
    }

    /// <summary>
    /// Clears alerts: <c>{ "through": {id, at} }</c> clears that event and everything older, <c>{ "event": {id, at} }</c>
    /// only that one. The browser names the newest event it showed, so an alert that arrived since stays open.
    /// </summary>
    /// <exception cref="HomeInvalidInputException">The body is outside the schema, or names a moment in the future</exception>
    public async Task ClearAlertsAsync(string owner, JsonElement body, CancellationToken ct)
    {
        var fields = body.ValueKind == JsonValueKind.Object ? body.EnumerateObject().ToList() : new List<JsonProperty>();
        if (fields.Count != 1 || fields[0].Name is not ("through" or "event"))
        {
            throw new HomeInvalidInputException("The body must name either through or event.");
        }

        var key = HomeNetworkPrefs.ParseKey(fields[0].Value);
        if (key.At > _time.GetUtcNow().AddMinutes(5))
        {
            throw new HomeInvalidInputException("The event is in the future.");
        }

        await ChangeAsync(owner, p => fields[0].Name == "through" ? p.WithClearedThrough(key) : p.WithCleared(key), ct);
        _logger.LogInformation("Network alerts cleared by Owner {OwnerId}: {Scope} {EventId}", owner, fields[0].Name, key.Id);
    }

    /// <summary>Brings every cleared alert back</summary>
    public Task RestoreAlertsAsync(string owner, CancellationToken ct) => ChangeAsync(owner, p => p.WithNothingCleared(), ct);

    private async Task ChangeAsync(string owner, Func<HomeNetworkPrefs, HomeNetworkPrefs> change, CancellationToken ct)
    {
        await Writes.WaitAsync(ct);
        try
        {
            await _store.SaveAsync(owner, change(await _store.GetAsync(owner, ct)), ct);
        }
        finally
        {
            Writes.Release();
        }
    }

    /// <summary>The choices, or none when the database cannot be read: the monitor stays usable without names</summary>
    private async Task<HomeNetworkPrefs> PrefsAsync(string owner, CancellationToken ct)
    {
        try
        {
            return await _store.GetAsync(owner, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogWarning(ex, "The network choices could not be read; names and cleared alerts are not applied");
            return HomeNetworkPrefs.Empty;
        }
    }
}
