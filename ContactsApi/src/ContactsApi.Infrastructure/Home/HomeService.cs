/**
 * @fileoverview The Home module's logic (Epic 23, AD-59): device state with the auto-off time
 * left, actions checked against the catalog, the activity feed with who acted, and health.
 * Nothing is stored; Home Assistant is the only source.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Globalization;
using System.Text.Json;
using Microsoft.Extensions.Logging;

namespace ContactsApi.Infrastructure.Home;

/// <summary>The pure rules: auto-off time, attribute allow-list, actors and messages</summary>
public static class HomeRules
{
    /// <summary>Attributes passed to the app per kind; everything else stays in Home Assistant</summary>
    private static readonly IReadOnlyDictionary<string, string[]> AllowedAttributes = new Dictionary<string, string[]>(StringComparer.Ordinal)
    {
        [HomeCatalog.MediaPlayer] = new[] { "volume_level", "is_volume_muted", "source", "source_list", "media_title" },
        [HomeCatalog.Climate] = new[] { "hvac_modes", "temperature", "current_temperature", "min_temp", "max_temp" }
    };

    /// <summary>The attribute names a Switcher may report its own remaining time under</summary>
    private static readonly string[] RemainingAttributes = { "remaining_time", "auto_off_time" };

    /// <summary>
    /// When the device switches itself off. The catalog rule is <c>lastChanged + AutoOffMinutes</c>
    /// (AD-58 rule 2). If the entity also reports its own remaining time (<c>remaining_time</c> or
    /// <c>auto_off_time</c>, as <c>H:MM:SS</c> text or seconds) the earlier of the two wins. Reading the
    /// attribute is defensive: an absent or unreadable value is ignored. Null unless the device
    /// is on and has an auto-off rule.
    /// </summary>
    public static HomeAutoOff? AutoOff(DateTimeOffset now, string state, DateTimeOffset? lastChanged, int? autoOffMinutes,
        IReadOnlyDictionary<string, JsonElement> attributes)
    {
        if (autoOffMinutes is not > 0 || state != "on")
        {
            return null;
        }

        DateTimeOffset? at = lastChanged?.AddMinutes(autoOffMinutes.Value);
        foreach (var name in RemainingAttributes)
        {
            if (attributes.TryGetValue(name, out var v) && ReadSeconds(v) is { } secs && secs > 0)
            {
                var reported = now.AddSeconds(secs);
                at = at == null || reported < at ? reported : at;
            }
        }

        if (at is not { } when)
        {
            return null;
        }

        return new HomeAutoOff(when, Math.Max(0, (long)Math.Floor((when - now).TotalSeconds)));
    }

    /// <summary>The allow-listed attributes of a kind (the mode of a climate device comes from its state)</summary>
    public static IReadOnlyDictionary<string, JsonElement> Attributes(string kind, string state, IReadOnlyDictionary<string, JsonElement> all)
    {
        var result = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        if (AllowedAttributes.TryGetValue(kind, out var names))
        {
            foreach (var name in names)
            {
                if (all.TryGetValue(name, out var v))
                {
                    result[name] = v;
                }
            }
        }

        if (kind == HomeCatalog.Climate)
        {
            result["hvac_mode"] = JsonSerializer.SerializeToElement(state);
        }

        return result;
    }

    /// <summary>Who did it, from the logbook's context and the configured Home Assistant users</summary>
    public static HomeActor Actor(HaLogbookEntry entry, HomeUsers users)
    {
        if (!string.IsNullOrEmpty(entry.ContextUserId))
        {
            if (Same(entry.ContextUserId, users.Owner))
            {
                return new HomeActor("owner", "Owner");
            }

            if (Same(entry.ContextUserId, users.AiAssistant))
            {
                return new HomeActor("ai", "AI assistant");
            }

            return Same(entry.ContextUserId, users.Echo) ? new HomeActor("echo", "Echo") : new HomeActor("unknown", "Unknown user");
        }

        if (entry.ContextEventType == "automation_triggered" || entry.ContextDomain == "automation")
        {
            return new HomeActor("automation", string.IsNullOrWhiteSpace(entry.ContextName) ? "Automation" : entry.ContextName!);
        }

        return new HomeActor("device", "Device");
    }

    /// <summary>The line to show: Home Assistant's own message, or one derived from the state</summary>
    public static string Message(HaLogbookEntry entry) => !string.IsNullOrWhiteSpace(entry.Message)
        ? entry.Message!
        : entry.State switch
        {
            "on" => "turned on",
            "off" => "turned off",
            null or "" => "changed",
            var s => "changed to " + s
        };

    private static bool Same(string a, string? b) => !string.IsNullOrEmpty(b) && string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    private static double? ReadSeconds(JsonElement v)
    {
        if (v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var n))
        {
            return n;
        }

        if (v.ValueKind == JsonValueKind.String)
        {
            var s = v.GetString();
            if (TimeSpan.TryParse(s, CultureInfo.InvariantCulture, out var span))
            {
                return span.TotalSeconds;
            }

            if (double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var d))
            {
                return d;
            }
        }

        return null;
    }
}

/// <summary>The Home module's operations, called by the controller</summary>
public class HomeService
{
    /// <summary>The most activity lines returned</summary>
    public const int MaxActivityEntries = 500;

    private readonly HomeAssistantClient _client;
    private readonly HomeCatalog _catalog;
    private readonly HomeOptions _options;
    private readonly TimeProvider _time;
    private readonly ILogger<HomeService> _logger;

    /// <summary>Creates the service</summary>
    public HomeService(HomeAssistantClient client, HomeCatalog catalog, HomeOptions options, TimeProvider time, ILogger<HomeService> logger)
    {
        _client = client;
        _catalog = catalog;
        _options = options;
        _time = time;
        _logger = logger;
    }

    /// <summary>The state of every device</summary>
    public async Task<HomeStateResponse> GetStateAsync(CancellationToken ct)
    {
        var devices = await Task.WhenAll(_catalog.Devices.Select(d => ReadDeviceAsync(d, ct)));
        return new HomeStateResponse(_time.GetUtcNow(), devices);
    }

    /// <summary>Checks and runs an action, then re-reads the device</summary>
    /// <param name="ownerId">Who asked (logged, with the device and action)</param>
    /// <param name="deviceId">The catalog slug</param>
    /// <param name="action">The action</param>
    /// <param name="body">The optional values</param>
    /// <param name="ct">Cancellation</param>
    public async Task<HomeDeviceDto> ActAsync(string ownerId, string deviceId, string action, HomeActionRequest? body, CancellationToken ct)
    {
        var call = _catalog.Plan(deviceId, action, body, out var device);
        _logger.LogInformation("Home action {Action} on device {DeviceId} by Owner {OwnerId}", action, device.Id, ownerId);
        await _client.CallServiceAsync(call, ct);
        return await ReadDeviceAsync(device, ct);
    }

    /// <summary>What happened to the devices in the last hours, newest first</summary>
    public async Task<HomeActivityResponse> GetActivityAsync(int hours, CancellationToken ct)
    {
        var devices = _catalog.Devices;
        if (devices.Count == 0)
        {
            return new HomeActivityResponse(Array.Empty<HomeActivityEntry>());
        }

        var now = _time.GetUtcNow();
        var raw = await _client.GetLogbookAsync(now.AddHours(-hours), now, devices.Select(d => d.EntityId), ct);
        var entries = raw
            .Select(e => (Entry: e, Device: _catalog.ByEntity(e.EntityId)))
            .Where(x => x.Device != null)
            .OrderByDescending(x => x.Entry.When)
            .Take(MaxActivityEntries)
            .Select(x => new HomeActivityEntry(x.Entry.When, x.Device!.Id, x.Device.Label, x.Entry.State,
                HomeRules.Message(x.Entry), HomeRules.Actor(x.Entry, _options.Users)))
            .ToList();
        return new HomeActivityResponse(entries);
    }

    /// <summary>
    /// Whether Home Assistant answers and its version. Never throws: an unreachable Home
    /// Assistant is the answer. The last backup is null: the status-agent's Redis record
    /// carries no backup age, and the backend gets no cluster access to find one.
    /// </summary>
    public async Task<HomeHealthResponse> GetHealthAsync(CancellationToken ct)
    {
        try
        {
            var version = await _client.GetVersionAsync(ct);
            return new HomeHealthResponse(true, version, null, _time.GetUtcNow());
        }
        catch (Exception ex) when (ex is HomeUnavailableException or HomeUpstreamException)
        {
            return new HomeHealthResponse(false, null, null, _time.GetUtcNow());
        }
    }

    private async Task<HomeDeviceDto> ReadDeviceAsync(HomeDeviceConfig device, CancellationToken ct)
    {
        var state = await _client.GetStateAsync(device.EntityId, ct);
        var now = _time.GetUtcNow();
        var value = state?.State ?? "unknown";
        var attributes = state?.Attributes ?? new Dictionary<string, JsonElement>();
        return new HomeDeviceDto(device.Id, device.Label, device.Room, device.Kind, device.EntityId, value,
            value is not ("unavailable" or "unknown"), state?.LastChanged,
            HomeRules.AutoOff(now, value, state?.LastChanged, device.AutoOffMinutes, attributes),
            HomeRules.Attributes(device.Kind, value, attributes), HomeCatalog.ActionsFor(device.Kind));
    }
}
