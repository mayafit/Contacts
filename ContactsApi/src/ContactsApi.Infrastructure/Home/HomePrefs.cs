/**
 * @fileoverview The Owner's choices for the Home tab (Epic 23, AD-59 rule 1): per Home Assistant
 * device a name, a room, hidden or shown, an order, whether control is on, and a merge group. The
 * document is kept as an Owner settings document of kind <c>home</c>, but unlike <c>ui</c> it is
 * validated here and written only through <c>PUT /api/home/v2/prefs</c>.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ContactsApi.Infrastructure.Home;

/// <summary>The Owner's choices for one device; a null field means "not chosen, use the default"</summary>
public record HomeDevicePref(string? Name, string? Room, bool? Hidden, int? Order, bool? ControlEnabled, string? MergeGroup);

/// <summary>Where the <c>home</c> document is kept; replaced in tests</summary>
public interface IHomePrefsStore
{
    /// <summary>The Owner's validated choices (empty when none were saved or the stored document is unusable)</summary>
    Task<HomePrefs> GetAsync(string owner, CancellationToken ct);

    /// <summary>Stores already validated choices</summary>
    /// <exception cref="HomeUnavailableException">The database is not ready</exception>
    /// <exception cref="HomeInvalidInputException">The stored form would be larger than the settings document limit</exception>
    Task SaveAsync(string owner, HomePrefs prefs, CancellationToken ct);
}

/// <summary>
/// The validated <c>home</c> document. <see cref="Parse"/> is the only way in from input; the stored
/// form is rebuilt from the parsed values, so nothing the validation did not look at is kept.
/// </summary>
public sealed partial class HomePrefs
{
    /// <summary>The settings kind of the document</summary>
    public const string Kind = "home";

    /// <summary>The document version written</summary>
    public const int Version = 1;

    /// <summary>The most devices a document may name</summary>
    public const int MaxDevices = 200;

    /// <summary>Longest display name</summary>
    public const int MaxNameLength = 80;

    /// <summary>Longest room name</summary>
    public const int MaxRoomLength = 60;

    /// <summary>Highest order value</summary>
    public const int MaxOrder = 10_000;

    /// <summary>No choices at all</summary>
    public static HomePrefs Empty { get; } = new(new Dictionary<string, HomeDevicePref>());

    private HomePrefs(IReadOnlyDictionary<string, HomeDevicePref> devices) => Devices = devices;

    /// <summary>The choices by Home Assistant device id</summary>
    public IReadOnlyDictionary<string, HomeDevicePref> Devices { get; }

    /// <summary>Whether a string is shaped like a Home Assistant device id (32 hex digits in practice; kept looser)</summary>
    public static bool IsDeviceId(string? id) => id != null && DeviceIdPattern().IsMatch(id);

    /// <summary>Checks a document from the browser and builds the choices</summary>
    /// <param name="json">The document: <c>{ "version": 1, "devices": { "&lt;deviceId&gt;": { name, room, hidden, order, controlEnabled, mergeGroup } } }</c></param>
    /// <exception cref="HomeInvalidInputException">Anything outside the schema: unknown fields, wrong types, bad lengths, malformed ids, too many devices</exception>
    public static HomePrefs Parse(JsonElement json)
    {
        if (json.ValueKind != JsonValueKind.Object)
        {
            throw Bad("The document must be a JSON object.");
        }

        var devices = new Dictionary<string, HomeDevicePref>(StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var top in json.EnumerateObject())
        {
            if (!seen.Add(top.Name))
            {
                throw Bad("Duplicate field.");
            }

            switch (top.Name)
            {
                case "version":
                    if (top.Value.ValueKind != JsonValueKind.Number || !top.Value.TryGetInt32(out var v) || v != Version)
                    {
                        throw Bad($"version must be {Version}.");
                    }

                    break;
                case "devices":
                    ParseDevices(top.Value, devices);
                    break;
                default:
                    throw Bad("Unknown field in the document.");
            }
        }

        return new HomePrefs(devices);
    }

    /// <summary>The document as it is stored: only validated values, in a stable order</summary>
    public JsonElement ToJson()
    {
        var devices = new SortedDictionary<string, Dictionary<string, object>>(StringComparer.Ordinal);
        foreach (var (id, p) in Devices)
        {
            var o = new Dictionary<string, object>();
            if (p.Name != null)
            {
                o["name"] = p.Name;
            }

            if (p.Room != null)
            {
                o["room"] = p.Room;
            }

            if (p.Hidden is { } h)
            {
                o["hidden"] = h;
            }

            if (p.Order is { } order)
            {
                o["order"] = order;
            }

            if (p.ControlEnabled is { } c)
            {
                o["controlEnabled"] = c;
            }

            if (p.MergeGroup != null)
            {
                o["mergeGroup"] = p.MergeGroup;
            }

            devices[id] = o;
        }

        return JsonSerializer.SerializeToElement(new Dictionary<string, object> { ["version"] = Version, ["devices"] = devices });
    }

    private static void ParseDevices(JsonElement element, Dictionary<string, HomeDevicePref> into)
    {
        if (element.ValueKind != JsonValueKind.Object)
        {
            throw Bad("devices must be an object.");
        }

        foreach (var d in element.EnumerateObject())
        {
            if (!IsDeviceId(d.Name))
            {
                throw Bad("A device id is not well formed.");
            }

            if (into.Count >= MaxDevices || into.ContainsKey(d.Name))
            {
                throw Bad($"At most {MaxDevices} devices, each once.");
            }

            into[d.Name] = ParseDevice(d.Value);
        }
    }

    private static HomeDevicePref ParseDevice(JsonElement e)
    {
        if (e.ValueKind != JsonValueKind.Object)
        {
            throw Bad("A device entry must be an object.");
        }

        string? name = null, room = null, group = null;
        bool? hidden = null, control = null;
        int? order = null;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var p in e.EnumerateObject())
        {
            if (!seen.Add(p.Name))
            {
                throw Bad("Duplicate field.");
            }

            switch (p.Name)
            {
                case "name":
                    name = Text(p.Value, MaxNameLength, "name");
                    break;
                case "room":
                    room = Text(p.Value, MaxRoomLength, "room");
                    break;
                case "hidden":
                    hidden = Flag(p.Value, "hidden");
                    break;
                case "controlEnabled":
                    control = Flag(p.Value, "controlEnabled");
                    break;
                case "order":
                    order = p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetInt32(out var o) && o is >= 0 and <= MaxOrder
                        ? o
                        : throw Bad($"order must be a whole number from 0 to {MaxOrder}.");
                    break;
                case "mergeGroup":
                    group = p.Value.ValueKind == JsonValueKind.String && p.Value.GetString() is { } g && MergeGroupPattern().IsMatch(g)
                        ? g
                        : throw Bad("mergeGroup must be 1 to 40 characters of a-z, 0-9, - and _.");
                    break;
                default:
                    throw Bad("Unknown field in a device entry.");
            }
        }

        return new HomeDevicePref(name, room, hidden, order, control, group);
    }

    /// <summary>A trimmed, non-empty text of at most <paramref name="max"/> characters without control characters; JSON null clears it</summary>
    private static string? Text(JsonElement v, int max, string field)
    {
        if (v.ValueKind == JsonValueKind.Null)
        {
            return null;
        }

        var text = v.ValueKind == JsonValueKind.String ? v.GetString()!.Trim() : null;
        return text is { Length: > 0 } && text.Length <= max && !text.Any(char.IsControl)
            ? text
            : throw Bad($"{field} must be 1 to {max} characters of plain text.");
    }

    private static bool Flag(JsonElement v, string field) =>
        v.ValueKind is JsonValueKind.True or JsonValueKind.False ? v.GetBoolean() : throw Bad($"{field} must be true or false.");

    private static HomeInvalidInputException Bad(string message) => new(message);

    [GeneratedRegex("^[A-Za-z0-9_-]{8,64}\\z")]
    private static partial Regex DeviceIdPattern();

    [GeneratedRegex("^[a-z0-9_-]{1,40}\\z")]
    private static partial Regex MergeGroupPattern();
}
