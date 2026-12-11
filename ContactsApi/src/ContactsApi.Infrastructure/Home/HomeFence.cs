/**
 * @fileoverview Echo's fence around Home Assistant (Epic 23, AD-59 rule 5). A non-admin Home
 * Assistant user can still call any service on any entity, so the narrowing is this code: exact
 * (service domain, service) pairs, a typed body per action that rejects unknown fields, values
 * checked against the entity's own limits, one <c>entity_id</c> as the only target, and one action
 * per entity per two seconds. Anything outside is refused before Home Assistant is called. Adding
 * a domain or a service means changing this file and passing the security review.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging;

namespace ContactsApi.Infrastructure.Home;

/// <summary>A checked action: the one service call to make, and what it acts on</summary>
public sealed record HomePlan(HomeServiceCall Call, HomeDeviceView Device, HomeEntityView Entity);

/// <summary>The fence: what Echo may do to which entity</summary>
public sealed partial class HomeFence
{
    /// <summary>The Switcher integration; its timer service is allowed on its own switches only</summary>
    public const string SwitcherPlatform = "switcher_kis";

    /// <summary>The Dreame integration; its segment-clean service is allowed on its own vacuums only</summary>
    public const string DreamePlatform = "dreame_vacuum";

    /// <summary>The longest heater timer in minutes (AD-58 rule 2)</summary>
    public const int MaxTimerMinutes = 90;

    /// <summary>The lowest and highest climate set-points, whatever the device reports</summary>
    public const double MinTemperature = 16, MaxTemperature = 30;

    /// <summary>The longest entity id accepted from a URL</summary>
    public const int MaxEntityIdLength = 100;

    /// <summary>The shortest gap between two actions on one entity</summary>
    public static readonly TimeSpan MinInterval = TimeSpan.FromSeconds(2);

    private const int MaxSegments = 10;

    // MediaPlayerEntityFeature
    private const int MpPause = 1, MpVolumeSet = 4, MpVolumeMute = 8, MpPrevious = 16, MpNext = 32, MpTurnOn = 128, MpTurnOff = 256,
        MpSelectSource = 2048, MpPlay = 16384;

    // ClimateEntityFeature and FanEntityFeature
    private const int ClimateTargetTemperature = 1, FanSetSpeed = 1;

    private static readonly string[] RgbModes = { "rgb", "rgbw", "rgbww", "hs", "xy" };

    private static readonly string[] HvacModes = { "off", "heat", "cool", "heat_cool", "auto", "dry", "fan_only" };

    /// <summary>The fixed list of remote commands, and what each is called by the integrations that may send them</summary>
    private static readonly IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> RemoteCommands =
        new Dictionary<string, IReadOnlyDictionary<string, string>>(StringComparer.Ordinal)
        {
            ["androidtv_remote"] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["up"] = "DPAD_UP", ["down"] = "DPAD_DOWN", ["left"] = "DPAD_LEFT", ["right"] = "DPAD_RIGHT", ["select"] = "DPAD_CENTER",
                ["back"] = "BACK", ["home"] = "HOME", ["menu"] = "MENU", ["volume_up"] = "VOLUME_UP", ["volume_down"] = "VOLUME_DOWN",
                ["mute"] = "MUTE", ["channel_up"] = "CHANNEL_UP", ["channel_down"] = "CHANNEL_DOWN"
            },
            ["samsungtv"] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["up"] = "KEY_UP", ["down"] = "KEY_DOWN", ["left"] = "KEY_LEFT", ["right"] = "KEY_RIGHT", ["select"] = "KEY_ENTER",
                ["back"] = "KEY_RETURN", ["home"] = "KEY_HOME", ["menu"] = "KEY_MENU", ["volume_up"] = "KEY_VOLUP", ["volume_down"] = "KEY_VOLDOWN",
                ["mute"] = "KEY_MUTE", ["channel_up"] = "KEY_CHUP", ["channel_down"] = "KEY_CHDOWN"
            }
        };

    private readonly TimeProvider _time;
    private readonly ILogger<HomeFence> _logger;
    private readonly ConcurrentDictionary<string, long> _lastAction = new(StringComparer.Ordinal);

    /// <summary>Creates the fence</summary>
    public HomeFence(TimeProvider time, ILogger<HomeFence> logger)
    {
        _time = time;
        _logger = logger;
    }

    /// <summary>Whether an id from a URL is shaped like an entity id and not too long</summary>
    public static bool IsValidEntityId(string? entityId) =>
        entityId != null && entityId.Length <= MaxEntityIdLength && EntityIdPattern().IsMatch(entityId);

    /// <summary>
    /// The actions the Owner may take on an entity right now: none for a detail entity, a device
    /// whose control is off, a domain outside the table, or one the entity does not support.
    /// </summary>
    public static IReadOnlyList<string> AllowedActions(HomeEntityView e)
    {
        if (e.IsDetail || !e.ControlEnabled)
        {
            return Array.Empty<string>();
        }

        var attrs = e.State.Attributes;
        var f = Features(attrs);
        var actions = new List<string>();
        switch (e.Domain)
        {
            case "switch":
                actions.AddRange(new[] { "turn_on", "turn_off" });
                if (e.Platform == SwitcherPlatform)
                {
                    actions.Add("turn_on_with_timer");
                }

                break;
            case "light":
                actions.AddRange(new[] { "turn_on", "turn_off" });
                break;
            case "fan":
                actions.AddRange(new[] { "turn_on", "turn_off" });
                if ((f & FanSetSpeed) != 0)
                {
                    actions.Add("set_percentage");
                }

                break;
            case "media_player":
                AddIf(actions, f, MpTurnOn, "turn_on");
                AddIf(actions, f, MpTurnOff, "turn_off");
                AddIf(actions, f, MpVolumeSet, "volume_set");
                AddIf(actions, f, MpVolumeMute, "volume_mute");
                AddIf(actions, f, MpSelectSource, "select_source");
                AddIf(actions, f, MpPause | MpPlay, "media_play_pause");
                AddIf(actions, f, MpNext, "media_next_track");
                AddIf(actions, f, MpPrevious, "media_previous_track");
                break;
            case "remote":
                actions.AddRange(new[] { "turn_on", "turn_off" });
                if (e.Platform != null && RemoteCommands.ContainsKey(e.Platform))
                {
                    actions.Add("send_command");
                }

                break;
            case "climate":
                actions.AddRange(new[] { "turn_on", "turn_off" });
                if (Strings(attrs, "hvac_modes").Any(m => HvacModes.Contains(m, StringComparer.Ordinal)))
                {
                    actions.Add("set_hvac_mode");
                }

                if ((f & ClimateTargetTemperature) != 0)
                {
                    actions.Add("set_temperature");
                }

                break;
            case "vacuum":
                actions.AddRange(new[] { "start", "pause", "stop", "return_to_base", "locate" });
                if (e.Platform == DreamePlatform && SegmentIds(attrs).Count > 0)
                {
                    actions.Add("clean_segment");
                }

                break;
        }

        return actions;
    }

    /// <summary>
    /// Checks a request against the directory and the table and builds the one service call.
    /// </summary>
    /// <param name="snapshot">The home as it is now</param>
    /// <param name="entityId">The entity id from the URL</param>
    /// <param name="action">The action from the URL</param>
    /// <param name="body">The optional JSON body</param>
    /// <exception cref="HomeInvalidInputException">Anything outside the fence; Home Assistant is not called</exception>
    public HomePlan Plan(HomeSnapshot snapshot, string? entityId, string? action, JsonElement? body)
    {
        if (!IsValidEntityId(entityId) || action == null || !ActionPattern().IsMatch(action))
        {
            throw Refuse(entityId, action, "malformed id or action");
        }

        if (!snapshot.TryFindEntity(entityId!, out var device, out var entity))
        {
            throw Refuse(entityId, action, "not in the directory (unknown, hidden or system)");
        }

        if (entity.IsDetail)
        {
            throw Refuse(entityId, action, "a config or diagnostic entity");
        }

        if (!entity.ControlEnabled)
        {
            throw Refuse(entityId, action, "control is not turned on for its device");
        }

        if (!AllowedActions(entity).Contains(action, StringComparer.Ordinal))
        {
            throw Refuse(entityId, action, "domain, service or support is not in the table");
        }

        var data = new Dictionary<string, object> { ["entity_id"] = entity.EntityId };
        var fenceBody = new FenceBody(body);
        var call = Build(entity, action, fenceBody, data);
        fenceBody.RejectLeftovers(() => Refuse(entityId, action, "unknown body field"));
        return new HomePlan(call, device, entity);
    }

    /// <summary>
    /// Takes the entity's slot: one action per entity per <see cref="MinInterval"/>. Call it after
    /// <see cref="Plan"/> accepted the request and just before Home Assistant is called.
    /// </summary>
    /// <exception cref="HomeRateLimitedException">Another action on this entity ran less than two seconds ago</exception>
    public void TakeSlot(string entityId)
    {
        var now = _time.GetUtcNow().UtcTicks;
        var window = MinInterval.Ticks;
        while (true)
        {
            if (!_lastAction.TryGetValue(entityId, out var last))
            {
                if (_lastAction.TryAdd(entityId, now))
                {
                    return;
                }

                continue;
            }

            var gap = now - last;
            if (gap >= 0 && gap < window)
            {
                throw new HomeRateLimitedException();
            }

            if (_lastAction.TryUpdate(entityId, now, last))
            {
                return;
            }
        }
    }

    private HomeServiceCall Build(HomeEntityView e, string action, FenceBody body, Dictionary<string, object> data)
    {
        switch (e.Domain, action)
        {
            case ("switch", "turn_on_with_timer"):
                data["timer_minutes"] = body.Int("minutes", 1, MaxTimerMinutes, required: true)!.Value;
                return new HomeServiceCall(SwitcherPlatform, "turn_on_with_timer", data);
            case ("light", "turn_on"):
                var modes = Strings(e.State.Attributes, "supported_color_modes");
                if (body.Int("brightness", 1, 255, required: false) is { } brightness)
                {
                    data["brightness"] = modes.Any(m => m != "onoff") ? brightness : throw Refuse(e.EntityId, action, "no brightness support");
                }

                if (body.IntList("rgb_color", 0, 255, 3, 3) is { } rgb)
                {
                    data["rgb_color"] = modes.Any(m => RgbModes.Contains(m, StringComparer.Ordinal)) ? rgb : throw Refuse(e.EntityId, action, "no colour support");
                }

                return Done(e, action, body, data);
            case ("fan", "set_percentage"):
                data["percentage"] = body.Int("percentage", 0, 100, required: true)!.Value;
                return Done(e, action, body, data);
            case ("media_player", "volume_set"):
                data["volume_level"] = body.Number("volume", 0, 1, required: true)!.Value;
                return Done(e, action, body, data);
            case ("media_player", "volume_mute"):
                data["is_volume_muted"] = body.Bool("muted", required: true)!.Value;
                return Done(e, action, body, data);
            case ("media_player", "select_source"):
                var source = body.Text("source", 100, required: true)!;
                data["source"] = Strings(e.State.Attributes, "source_list").Contains(source, StringComparer.Ordinal)
                    ? source
                    : throw Refuse(e.EntityId, action, "source is not in the entity's source list");
                return Done(e, action, body, data);
            case ("remote", "send_command"):
                var name = body.Text("command", 20, required: true)!;
                data["command"] = RemoteCommands[e.Platform!].TryGetValue(name, out var mapped) ? mapped : throw Refuse(e.EntityId, action, "command is not in the fixed list");
                return Done(e, action, body, data);
            case ("climate", "set_hvac_mode"):
                var mode = body.Text("mode", 20, required: true)!;
                data["hvac_mode"] = HvacModes.Contains(mode, StringComparer.Ordinal) && Strings(e.State.Attributes, "hvac_modes").Contains(mode, StringComparer.Ordinal)
                    ? mode
                    : throw Refuse(e.EntityId, action, "mode is not one of the entity's modes");
                return Done(e, action, body, data);
            case ("climate", "set_temperature"):
                var low = Math.Max(MinTemperature, Number(e.State.Attributes, "min_temp") ?? MinTemperature);
                var high = Math.Min(MaxTemperature, Number(e.State.Attributes, "max_temp") ?? MaxTemperature);
                data["temperature"] = body.Number("temperature", low, high, required: true)!.Value;
                return Done(e, action, body, data);
            case ("vacuum", "clean_segment"):
                var reported = SegmentIds(e.State.Attributes);
                var segments = body.IntList("segments", int.MinValue, int.MaxValue, 1, MaxSegments) ?? throw Refuse(e.EntityId, action, "segments are required");
                data["segments"] = segments.All(reported.Contains) ? segments : throw Refuse(e.EntityId, action, "a segment is not one the vacuum reports");
                return new HomeServiceCall(DreamePlatform, "vacuum_clean_segment", data);
            default:
                return Done(e, action, body, data);
        }
    }

    /// <summary>A service of the entity's own domain; <see cref="Plan"/> then refuses any body field that was not read</summary>
    private static HomeServiceCall Done(HomeEntityView e, string action, FenceBody body, Dictionary<string, object> data) =>
        new(e.Domain, action, data);

    private HomeInvalidInputException Refuse(string? entityId, string? action, string reason)
    {
        // The id is logged only when it passed the pattern: a refused request must not write caller text to the log
        _logger.LogWarning("Home fence refused action {Action} on {EntityId}: {Reason}",
            action != null && ActionPattern().IsMatch(action) ? action : "(malformed)",
            IsValidEntityId(entityId) ? entityId : "(malformed)", reason);
        return new HomeInvalidInputException("That action is not allowed for this device.");
    }

    private static void AddIf(List<string> actions, int features, int mask, string name)
    {
        if ((features & mask) != 0)
        {
            actions.Add(name);
        }
    }

    private static int Features(IReadOnlyDictionary<string, JsonElement> attrs) =>
        attrs.TryGetValue("supported_features", out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var n) ? n : 0;

    private static List<string> Strings(IReadOnlyDictionary<string, JsonElement> attrs, string name) =>
        attrs.TryGetValue(name, out var v) && v.ValueKind == JsonValueKind.Array
            ? v.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToList()
            : new List<string>();

    private static double? Number(IReadOnlyDictionary<string, JsonElement> attrs, string name) =>
        attrs.TryGetValue(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var n) && double.IsFinite(n) ? n : null;

    /// <summary>
    /// The room ids a Dreame vacuum reports: <c>rooms</c> is a map of floor name to a list of
    /// <c>{ "id": n, "name": ... }</c> (or a plain list of them); <c>segments</c> is read the same way
    /// </summary>
    private static HashSet<int> SegmentIds(IReadOnlyDictionary<string, JsonElement> attrs)
    {
        var ids = new HashSet<int>();
        foreach (var key in new[] { "rooms", "segments" })
        {
            if (!attrs.TryGetValue(key, out var v))
            {
                continue;
            }

            var lists = v.ValueKind == JsonValueKind.Object ? v.EnumerateObject().Select(p => p.Value) : new[] { v };
            foreach (var list in lists.Where(l => l.ValueKind == JsonValueKind.Array))
            {
                foreach (var item in list.EnumerateArray())
                {
                    if (item.ValueKind == JsonValueKind.Object && item.TryGetProperty("id", out var id) && id.TryGetInt32(out var n))
                    {
                        ids.Add(n);
                    }
                }
            }
        }

        return ids;
    }

    [GeneratedRegex("^[a-z_]+\\.[a-z0-9_]+\\z")]
    private static partial Regex EntityIdPattern();

    [GeneratedRegex("^[a-z_]{1,40}\\z")]
    private static partial Regex ActionPattern();

    /// <summary>
    /// The typed reader of a request body: an object whose fields are read by name and type; a field
    /// that was never read, a duplicate, a wrong type or an out-of-range value is refused.
    /// </summary>
    private sealed class FenceBody
    {
        private readonly Dictionary<string, JsonElement> _fields = new(StringComparer.Ordinal);

        public FenceBody(JsonElement? body)
        {
            if (body is not { ValueKind: not (JsonValueKind.Undefined or JsonValueKind.Null) } b)
            {
                return;
            }

            if (b.ValueKind != JsonValueKind.Object)
            {
                throw new HomeInvalidInputException("The body must be a JSON object.");
            }

            foreach (var p in b.EnumerateObject())
            {
                if (!_fields.TryAdd(p.Name, p.Value))
                {
                    throw new HomeInvalidInputException("Duplicate field in the body.");
                }
            }
        }

        public void RejectLeftovers(Func<Exception> refuse)
        {
            if (_fields.Count > 0)
            {
                throw refuse();
            }
        }

        public int? Int(string name, int min, int max, bool required)
        {
            if (!Take(name, required, out var v))
            {
                return null;
            }

            return v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var n) && n >= min && n <= max
                ? n
                : throw Bad($"{name} must be a whole number from {min} to {max}.");
        }

        public double? Number(string name, double min, double max, bool required)
        {
            if (!Take(name, required, out var v))
            {
                return null;
            }

            return v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var n) && double.IsFinite(n) && n >= min && n <= max
                ? n
                : throw Bad(string.Create(CultureInfo.InvariantCulture, $"{name} must be {min} to {max}."));
        }

        public bool? Bool(string name, bool required)
        {
            if (!Take(name, required, out var v))
            {
                return null;
            }

            return v.ValueKind is JsonValueKind.True or JsonValueKind.False ? v.GetBoolean() : throw Bad($"{name} must be true or false.");
        }

        public string? Text(string name, int max, bool required)
        {
            if (!Take(name, required, out var v))
            {
                return null;
            }

            var s = v.ValueKind == JsonValueKind.String ? v.GetString() : null;
            return s is { Length: > 0 } && s.Length <= max && !s.Any(char.IsControl) ? s : throw Bad($"{name} must be plain text of 1 to {max} characters.");
        }

        public List<int>? IntList(string name, int min, int max, int minCount, int maxCount)
        {
            if (!Take(name, false, out var v))
            {
                return null;
            }

            if (v.ValueKind != JsonValueKind.Array || v.GetArrayLength() < minCount || v.GetArrayLength() > maxCount)
            {
                throw Bad($"{name} must be a list of {minCount} to {maxCount} whole numbers.");
            }

            var list = new List<int>();
            foreach (var item in v.EnumerateArray())
            {
                list.Add(item.ValueKind == JsonValueKind.Number && item.TryGetInt32(out var n) && n >= min && n <= max
                    ? n
                    : throw Bad($"{name} holds a value that is out of range."));
            }

            return list;
        }

        private bool Take(string name, bool required, out JsonElement value)
        {
            if (_fields.Remove(name, out value))
            {
                return true;
            }

            return required ? throw Bad($"{name} is required.") : false;
        }

        private static HomeInvalidInputException Bad(string message) => new(message);
    }
}
