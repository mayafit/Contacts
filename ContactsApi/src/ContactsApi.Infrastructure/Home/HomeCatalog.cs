/**
 * @fileoverview The device catalog and its action rules (AD-59 rules 3 and 4). The entity id a
 * Home Assistant call uses comes from here and from nowhere else: a request's id is only a key.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging;

namespace ContactsApi.Infrastructure.Home;

/// <summary>A Home Assistant service call, built from a validated action</summary>
/// <param name="Domain">The service domain</param>
/// <param name="Service">The service</param>
/// <param name="Data">The service data, including <c>entity_id</c></param>
public record HomeServiceCall(string Domain, string Service, IReadOnlyDictionary<string, object> Data);

/// <summary>
/// The configured devices with what Echo may do to each kind. Devices whose entry is malformed
/// (unknown kind, an entity id that is not <c>domain.object_id</c>, a duplicate slug) are left
/// out, so a configuration mistake can never widen what Echo can reach.
/// </summary>
public sealed partial class HomeCatalog
{
    /// <summary>A plain switch (the water heater)</summary>
    public const string Switch = "switch";

    /// <summary>A media player (the TV)</summary>
    public const string MediaPlayer = "media_player";

    /// <summary>A climate device (the air conditioner)</summary>
    public const string Climate = "climate";

    /// <summary>Read-only: no action at all</summary>
    public const string Appliance = "appliance";

    /// <summary>The longest timer Echo starts, in minutes</summary>
    public const int MaxTimerMinutes = 150;

    /// <summary>The lowest set-point</summary>
    public const double MinTemperature = 16;

    /// <summary>The highest set-point</summary>
    public const double MaxTemperature = 30;

    private static readonly string[] HvacModes = { "off", "heat", "cool", "heat_cool", "auto", "dry", "fan_only" };

    private static readonly IReadOnlyDictionary<string, string[]> KindActions = new Dictionary<string, string[]>(StringComparer.Ordinal)
    {
        [Switch] = new[] { "turn_on", "turn_off", "turn_on_with_timer" },
        [MediaPlayer] = new[] { "turn_on", "turn_off", "volume_set", "select_source" },
        [Climate] = new[] { "turn_on", "turn_off", "set_hvac_mode", "set_temperature" },
        [Appliance] = Array.Empty<string>()
    };

    private readonly Dictionary<string, HomeDeviceConfig> _devices = new(StringComparer.Ordinal);

    /// <summary>Builds the catalog from the configured devices</summary>
    /// <param name="devices">The configured devices</param>
    /// <param name="logger">Where skipped entries are reported (ids only)</param>
    public HomeCatalog(IEnumerable<HomeDeviceConfig> devices, ILogger? logger = null)
    {
        foreach (var d in devices)
        {
            var id = (d.Id ?? string.Empty).Trim();
            var kind = (d.Kind ?? string.Empty).Trim();
            var entity = (d.EntityId ?? string.Empty).Trim();
            if (!SlugPattern().IsMatch(id) || !KindActions.ContainsKey(kind) || !EntityPattern().IsMatch(entity)
                || d.AutoOffMinutes is < 1 || _devices.ContainsKey(id))
            {
                logger?.LogWarning("Home device entry {DeviceId} is invalid or a duplicate and is ignored", id);
                continue;
            }

            _devices[id] = new HomeDeviceConfig
            {
                Id = id, EntityId = entity, Kind = kind, Label = d.Label ?? id, Room = d.Room ?? string.Empty,
                AutoOffMinutes = d.AutoOffMinutes
            };
        }
    }

    /// <summary>The devices, in a stable order</summary>
    public IReadOnlyList<HomeDeviceConfig> Devices =>
        _devices.Values.OrderBy(d => d.Room, StringComparer.Ordinal).ThenBy(d => d.Id, StringComparer.Ordinal).ToList();

    /// <summary>Looks a device up by its slug</summary>
    public bool TryGet(string? id, out HomeDeviceConfig device)
    {
        if (id != null && _devices.TryGetValue(id, out var found))
        {
            device = found;
            return true;
        }

        device = null!;
        return false;
    }

    /// <summary>The device with this entity id, for the activity feed</summary>
    public HomeDeviceConfig? ByEntity(string? entityId) =>
        entityId == null ? null : _devices.Values.FirstOrDefault(d => string.Equals(d.EntityId, entityId, StringComparison.Ordinal));

    /// <summary>What Echo allows for a kind (none for an appliance)</summary>
    public static IReadOnlyList<string> ActionsFor(string kind) => KindActions.TryGetValue(kind, out var a) ? a : Array.Empty<string>();

    /// <summary>
    /// Checks a request against the catalog and builds the Home Assistant call.
    /// </summary>
    /// <param name="deviceId">The slug from the URL</param>
    /// <param name="action">The action from the URL</param>
    /// <param name="body">The optional body</param>
    /// <param name="device">The catalog entry when the check passes</param>
    /// <returns>The service call</returns>
    /// <exception cref="HomeInvalidInputException">Unknown device, an action the kind does not allow, or a value out of range</exception>
    public HomeServiceCall Plan(string? deviceId, string? action, HomeActionRequest? body, out HomeDeviceConfig device)
    {
        if (!TryGet(deviceId, out device))
        {
            throw new HomeInvalidInputException("Unknown device.");
        }

        if (action == null || !ActionsFor(device.Kind).Contains(action, StringComparer.Ordinal))
        {
            throw new HomeInvalidInputException("That action is not allowed for this device.");
        }

        body ??= new HomeActionRequest();
        var domain = device.EntityId[..device.EntityId.IndexOf('.')];
        var data = new Dictionary<string, object> { ["entity_id"] = device.EntityId };
        switch (action)
        {
            case "turn_on":
            case "turn_off":
                return new HomeServiceCall(domain, action, data);
            case "turn_on_with_timer":
                data["timer_minutes"] = body.Minutes is >= 1 and <= MaxTimerMinutes
                    ? body.Minutes.Value
                    : throw new HomeInvalidInputException($"minutes must be 1 to {MaxTimerMinutes}.");
                return new HomeServiceCall("switcher_kis", "turn_on_with_timer", data);
            case "volume_set":
                data["volume_level"] = body.Volume is { } v && v >= 0 && v <= 1
                    ? v
                    : throw new HomeInvalidInputException("volume must be 0 to 1.");
                return new HomeServiceCall(domain, action, data);
            case "select_source":
                data["source"] = ValidText(body.Source, 100) ?? throw new HomeInvalidInputException("source is required.");
                return new HomeServiceCall(domain, action, data);
            case "set_hvac_mode":
                data["hvac_mode"] = body.Mode != null && HvacModes.Contains(body.Mode, StringComparer.Ordinal)
                    ? body.Mode
                    : throw new HomeInvalidInputException("mode is not a known mode.");
                return new HomeServiceCall(domain, action, data);
            case "set_temperature":
                data["temperature"] = body.Temperature is { } t && t >= MinTemperature && t <= MaxTemperature
                    ? t
                    : throw new HomeInvalidInputException(string.Create(CultureInfo.InvariantCulture,
                        $"temperature must be {MinTemperature} to {MaxTemperature}."));
                return new HomeServiceCall(domain, action, data);
            default:
                throw new HomeInvalidInputException("That action is not allowed for this device.");
        }
    }

    private static string? ValidText(string? value, int max)
    {
        var text = value?.Trim();
        return string.IsNullOrEmpty(text) || text.Length > max || text.Any(char.IsControl) ? null : text;
    }

    [GeneratedRegex("^[a-z0-9][a-z0-9_-]{0,63}$")]
    private static partial Regex SlugPattern();

    [GeneratedRegex("^[a-z0-9_]+\\.[a-z0-9_]+$")]
    private static partial Regex EntityPattern();
}
