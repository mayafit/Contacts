/**
 * @fileoverview The Owner's choices for the network view: a name, type and tags per device (by
 * MAC address), and which alerts they cleared. Kept as an Owner settings document of kind
 * <c>home-network</c>; the collector itself stays read-only and never learns them.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Globalization;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ContactsApi.Infrastructure.Home;

/// <summary>What the Owner chose for one device; null or empty means "use what was detected"</summary>
public record NetDeviceChoice(string? Name, string? Kind, IReadOnlyList<string> Tags)
{
    /// <summary>Whether nothing was chosen</summary>
    public bool IsEmpty => Name == null && Kind == null && Tags.Count == 0;
}

/// <summary>
/// One event, by its number and moment. Both are kept because the numbers start again at 1 when
/// the collector's database is replaced, and a new alert must never look already cleared.
/// </summary>
public record NetEventKey(long Id, DateTimeOffset At);

/// <summary>Where the document is kept; replaced in tests</summary>
public interface IHomeNetworkPrefsStore
{
    /// <summary>The Owner's choices (empty when none were saved or the stored document is unusable)</summary>
    /// <exception cref="HomeUnavailableException">The database is not ready</exception>
    Task<HomeNetworkPrefs> GetAsync(string owner, CancellationToken ct);

    /// <summary>Stores the choices</summary>
    /// <exception cref="HomeUnavailableException">The database is not ready</exception>
    /// <exception cref="HomeInvalidInputException">The document would be larger than the settings limit</exception>
    Task SaveAsync(string owner, HomeNetworkPrefs prefs, CancellationToken ct);
}

/// <summary>The validated document; immutable, each change returns a new one</summary>
public sealed partial class HomeNetworkPrefs
{
    /// <summary>The settings kind of the document</summary>
    public const string Kind = "home-network";

    /// <summary>The document version written</summary>
    public const int Version = 1;

    /// <summary>The most devices with choices</summary>
    public const int MaxDevices = 200;

    /// <summary>The most tags on one device</summary>
    public const int MaxTags = 5;

    /// <summary>Longest tag</summary>
    public const int MaxTagLength = 20;

    /// <summary>The most alerts cleared one by one; the oldest are forgotten first</summary>
    public const int MaxCleared = 300;

    /// <summary>The device types the Owner may choose (the ones the collector uses)</summary>
    public static readonly IReadOnlySet<string> Kinds = new HashSet<string>(StringComparer.Ordinal)
    {
        "router/mesh", "raspberry-pi", "printer", "console", "phone", "computer", "tv", "appliance", "iot"
    };

    // Hebrew names stay readable and small in the stored JSON; it is never written into HTML
    private static readonly JsonSerializerOptions Stored = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    private readonly IReadOnlyDictionary<string, NetDeviceChoice> _devices;
    private readonly IReadOnlyList<NetEventKey> _cleared;

    private HomeNetworkPrefs(IReadOnlyDictionary<string, NetDeviceChoice> devices, NetEventKey? through, IReadOnlyList<NetEventKey> cleared)
    {
        _devices = devices;
        ClearedThrough = through;
        _cleared = cleared;
    }

    /// <summary>No choices at all</summary>
    public static HomeNetworkPrefs Empty { get; } = new(new Dictionary<string, NetDeviceChoice>(), null, Array.Empty<NetEventKey>());

    /// <summary>The newest event of the last "clear all"</summary>
    public NetEventKey? ClearedThrough { get; }

    /// <summary>Whether any alert was cleared</summary>
    public bool AnyCleared => ClearedThrough != null || _cleared.Count > 0;

    /// <summary>The choice for a device, or null</summary>
    public NetDeviceChoice? Device(string? mac) => mac == null ? null : _devices.GetValueOrDefault(mac);

    /// <summary>Whether the Owner cleared this event</summary>
    public bool IsCleared(NetEvent e)
    {
        if (!TryMoment(e.At, out var at))
        {
            return false;
        }

        return (ClearedThrough is { } t && (at < t.At || (at == t.At && e.Id <= t.Id))) || _cleared.Contains(new NetEventKey(e.Id, at));
    }

    /// <summary>With a device's choice replaced; an empty choice removes it</summary>
    /// <exception cref="HomeInvalidInputException">Too many devices</exception>
    public HomeNetworkPrefs WithDevice(string mac, NetDeviceChoice choice)
    {
        var devices = new Dictionary<string, NetDeviceChoice>(_devices, StringComparer.Ordinal);
        devices.Remove(mac);
        if (!choice.IsEmpty)
        {
            devices[mac] = devices.Count < MaxDevices ? choice : throw Bad($"At most {MaxDevices} devices can be named.");
        }

        return new HomeNetworkPrefs(devices, ClearedThrough, _cleared);
    }

    /// <summary>With every event up to this one cleared; an older mark never replaces a newer one</summary>
    public HomeNetworkPrefs WithClearedThrough(NetEventKey newest)
    {
        var through = ClearedThrough is { } t && (t.At > newest.At || (t.At == newest.At && t.Id > newest.Id)) ? t : newest;
        return new HomeNetworkPrefs(_devices, through, _cleared.Where(c => c.At >= through.At).ToList());
    }

    /// <summary>With one event cleared</summary>
    public HomeNetworkPrefs WithCleared(NetEventKey key) =>
        new(_devices, ClearedThrough, _cleared.Where(c => c != key).Append(key).OrderBy(c => c.At).TakeLast(MaxCleared).ToList());

    /// <summary>With no alert cleared</summary>
    public HomeNetworkPrefs WithNothingCleared() => new(_devices, null, Array.Empty<NetEventKey>());

    /// <summary>Checks a device choice from the browser: <c>{ name, kind, tags }</c>, each optional</summary>
    /// <exception cref="HomeInvalidInputException">Unknown fields, wrong types, bad lengths, an unknown type of device</exception>
    public static NetDeviceChoice ParseChoice(JsonElement json)
    {
        string? name = null, kind = null;
        IReadOnlyList<string> tags = Array.Empty<string>();
        foreach (var p in Fields(json))
        {
            switch (p.Name)
            {
                case "name":
                    name = Text(p.Value, HomeNetworkClient.MaxNameLength, "name");
                    break;
                case "kind":
                    kind = p.Value.ValueKind == JsonValueKind.Null ? null
                        : p.Value.ValueKind == JsonValueKind.String && Kinds.Contains(p.Value.GetString()!) ? p.Value.GetString()
                        : throw Bad("kind is not a known device type.");
                    break;
                case "tags":
                    tags = ParseTags(p.Value);
                    break;
                default:
                    throw Bad("Unknown field in a device entry.");
            }
        }

        return new NetDeviceChoice(name, kind, tags);
    }

    /// <summary>Checks an event key <c>{ id, at }</c></summary>
    /// <exception cref="HomeInvalidInputException">Anything else</exception>
    public static NetEventKey ParseKey(JsonElement json)
    {
        long? id = null;
        DateTimeOffset? at = null;
        foreach (var p in Fields(json))
        {
            switch (p.Name)
            {
                case "id" when p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetInt64(out var n) && n > 0:
                    id = n;
                    break;
                case "at" when p.Value.ValueKind == JsonValueKind.String && TryMoment(p.Value.GetString(), out var moment):
                    at = moment;
                    break;
                default:
                    throw Bad("An event needs a positive id and an ISO-8601 at.");
            }
        }

        return id is { } i && at is { } a ? new NetEventKey(i, a) : throw Bad("An event needs a positive id and an ISO-8601 at.");
    }

    /// <summary>Reads the stored document</summary>
    /// <exception cref="HomeInvalidInputException">It is outside the schema</exception>
    public static HomeNetworkPrefs Parse(JsonElement json)
    {
        var devices = new Dictionary<string, NetDeviceChoice>(StringComparer.Ordinal);
        NetEventKey? through = null;
        var cleared = new List<NetEventKey>();
        foreach (var top in Fields(json))
        {
            switch (top.Name)
            {
                case "version" when top.Value.ValueKind == JsonValueKind.Number && top.Value.TryGetInt32(out var v) && v == Version:
                    break;
                case "devices":
                    foreach (var d in Fields(top.Value))
                    {
                        if (!IsMac(d.Name) || devices.Count >= MaxDevices)
                        {
                            throw Bad("The devices are not well formed.");
                        }

                        devices[d.Name] = ParseChoice(d.Value);
                    }

                    break;
                case "clearedThrough":
                    through = ParseKey(top.Value);
                    break;
                case "cleared" when top.Value.ValueKind == JsonValueKind.Array && top.Value.GetArrayLength() <= MaxCleared:
                    cleared.AddRange(top.Value.EnumerateArray().Select(ParseKey));
                    break;
                default:
                    throw Bad("Unknown field in the document.");
            }
        }

        return new HomeNetworkPrefs(devices, through, cleared);
    }

    /// <summary>The document as it is stored</summary>
    public JsonElement ToJson()
    {
        static object Key(NetEventKey k) => new Dictionary<string, object>
        {
            ["id"] = k.Id,
            ["at"] = k.At.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.FFFFFFFZ", CultureInfo.InvariantCulture)
        };
        var doc = new Dictionary<string, object>
        {
            ["version"] = Version,
            ["devices"] = _devices.OrderBy(d => d.Key, StringComparer.Ordinal).ToDictionary(d => d.Key, d =>
            {
                var o = new Dictionary<string, object>();
                if (d.Value.Name is { } name)
                {
                    o["name"] = name;
                }

                if (d.Value.Kind is { } kind)
                {
                    o["kind"] = kind;
                }

                if (d.Value.Tags.Count > 0)
                {
                    o["tags"] = d.Value.Tags;
                }

                return o;
            }),
            ["cleared"] = _cleared.Select(Key).ToList()
        };
        if (ClearedThrough is { } t)
        {
            doc["clearedThrough"] = Key(t);
        }

        return JsonSerializer.SerializeToElement(doc, Stored);
    }

    /// <summary>Whether a text is a lower-case, colon separated MAC address</summary>
    public static bool IsMac(string? mac) => mac != null && MacPattern().IsMatch(mac);

    private static IReadOnlyList<string> ParseTags(JsonElement v)
    {
        if (v.ValueKind == JsonValueKind.Null)
        {
            return Array.Empty<string>();
        }

        if (v.ValueKind != JsonValueKind.Array)
        {
            throw Bad("tags must be a list.");
        }

        var tags = v.EnumerateArray().Select(t => Text(t, MaxTagLength, "a tag") ?? throw Bad("A tag cannot be empty."))
            .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        return tags.Count <= MaxTags ? tags : throw Bad($"At most {MaxTags} tags.");
    }

    private static IEnumerable<JsonProperty> Fields(JsonElement json)
    {
        if (json.ValueKind != JsonValueKind.Object)
        {
            throw Bad("A JSON object is required.");
        }

        var all = json.EnumerateObject().ToList();
        return all.Select(p => p.Name).Distinct(StringComparer.Ordinal).Count() == all.Count ? all : throw Bad("Duplicate field.");
    }

    /// <summary>Trimmed text without control or invisible characters; null and blank clear it</summary>
    private static string? Text(JsonElement v, int max, string field)
    {
        if (v.ValueKind == JsonValueKind.Null)
        {
            return null;
        }

        if (v.ValueKind != JsonValueKind.String)
        {
            throw Bad($"{field} must be text.");
        }

        string raw;
        try
        {
            raw = v.GetString()!;
        }
        catch (InvalidOperationException)
        {
            throw Bad($"{field} is not valid text.");
        }

        var text = HomeNetworkClient.Clean(raw).Trim();
        return text.Length == 0 ? null : text.Length <= max ? text : throw Bad($"{field} must be at most {max} characters.");
    }

    private static bool TryMoment(string? text, out DateTimeOffset at) =>
        DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out at);

    private static HomeInvalidInputException Bad(string message) => new(message);

    [GeneratedRegex(@"\A[0-9a-f]{2}(:[0-9a-f]{2}){5}\z")]
    private static partial Regex MacPattern();
}
