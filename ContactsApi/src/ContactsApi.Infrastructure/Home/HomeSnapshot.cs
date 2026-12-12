/**
 * @fileoverview The home as Echo shows it (Epic 23, AD-59 rule 4): rooms, devices and entities built
 * from Home Assistant's registries and states, the Owner's choices applied, system entities out.
 * The builder is pure (raw data in, snapshot out) so every rule is testable without Home Assistant.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Globalization;
using System.Text.Json;

namespace ContactsApi.Infrastructure.Home;

/// <summary>An entity as the entity registry lists it</summary>
public sealed record HaRawEntity(
    string EntityId, string? Platform, string? DeviceId, string? AreaId, string? Category,
    bool Disabled, bool Hidden, string? Name, string? OriginalName, string? UniqueId, string? TranslationKey = null);

/// <summary>A device as the device registry lists it</summary>
public sealed record HaRawDevice(
    string Id, string? Name, string? NameByUser, string? AreaId, string? EntryType, bool Disabled, string? Manufacturer, string? Model);

/// <summary>What one read of Home Assistant returned: areas, devices, entities and every state</summary>
public sealed record HomeRawData(
    DateTimeOffset FetchedAt,
    IReadOnlyDictionary<string, string> Areas,
    IReadOnlyList<HaRawDevice> Devices,
    IReadOnlyList<HaRawEntity> Entities,
    IReadOnlyDictionary<string, HaState> States);

/// <summary>An entity of a device that the tab shows</summary>
/// <param name="EntityId">Home Assistant's entity id</param>
/// <param name="Domain">The part before the dot</param>
/// <param name="Platform">The integration that provides it (<c>switcher_kis</c>, <c>cast</c>); null when unknown</param>
/// <param name="Name">The display name, without the device's name in front</param>
/// <param name="Category">Home Assistant's <c>entity_category</c>: <c>config</c>, <c>diagnostic</c> or null</param>
/// <param name="SourceDeviceId">The Home Assistant device that owns it (a merge does not change this)</param>
/// <param name="ControlEnabled">Whether the Owner turned control on for the owning device</param>
/// <param name="State">The state read from Home Assistant</param>
/// <param name="TranslationKey">The integration's key for the entity (read for a Dreame vacuum's sensors and map); null elsewhere</param>
public sealed record HomeEntityView(
    string EntityId, string Domain, string? Platform, string Name, string? Category,
    string SourceDeviceId, bool ControlEnabled, HaState State, string? TranslationKey = null)
{
    /// <summary>Configuration and diagnostic entities are details only and are never controllable</summary>
    public bool IsDetail => Category != null;
}

/// <summary>A device as shown: possibly several Home Assistant devices merged by the Owner</summary>
public sealed record HomeDeviceView(
    string Id, string Name, string Room, string Kind, int Order, bool Hidden, bool ControlEnabled,
    string? Manufacturer, string? Model, IReadOnlyList<string> SourceDeviceIds, IReadOnlyList<HomeEntityView> Entities,
    HomeAutoOff? AutoOff);

/// <summary>Weather from the first <c>weather.*</c> entity</summary>
public sealed record HomeWeather(string EntityId, string Condition, double? Temperature, string? TemperatureUnit, double? Humidity);

/// <summary>The sun: whether it is up and when it next rises and sets</summary>
public sealed record HomeSun(string? State, DateTimeOffset? NextRising, DateTimeOffset? NextSetting);

/// <summary>Whether the router sees the internet (a WAN status binary sensor); Online is null when unknown</summary>
public sealed record HomeInternet(string EntityId, bool? Online);

/// <summary>Home Assistant's own backup: its manager's state and the last and next automatic backup</summary>
public sealed record HomeBackup(string? State, DateTimeOffset? LastSuccessfulAt, DateTimeOffset? NextScheduledAt);

/// <summary>What belongs to the whole home and not to a device</summary>
public sealed record HomeWhole(HomeWeather? Weather, HomeSun? Sun, HomeInternet? Internet, HomeBackup? Backup);

/// <summary>A room and the ids of the devices in it, in display order</summary>
public sealed record HomeRoomView(string Name, IReadOnlyList<string> DeviceIds);

/// <summary>The built home</summary>
public sealed class HomeSnapshot
{
    /// <summary>The room of a device that has no area</summary>
    public const string OtherRoom = "Other";

    /// <summary>The platforms and domains that are Home Assistant's own, not devices (AD-59 rule 4)</summary>
    public static readonly HashSet<string> SystemNames = new(StringComparer.Ordinal)
    {
        "sun", "backup", "update", "automation", "script", "tts", "person", "conversation", "zone", "todo", "event"
    };

    private static readonly string[] DomainRank =
        { "climate", "vacuum", "media_player", "light", "fan", "switch", "remote", "camera", "image", "sensor", "binary_sensor" };

    private readonly Dictionary<string, (HomeDeviceView Device, HomeEntityView Entity)> _entities = new(StringComparer.Ordinal);

    private HomeSnapshot(DateTimeOffset at, IReadOnlyList<HomeRoomView> rooms, IReadOnlyList<HomeDeviceView> devices,
        IReadOnlyList<HomeDeviceView> hidden, HomeWhole whole)
    {
        FetchedAt = at;
        Rooms = rooms;
        Devices = devices;
        HiddenDevices = hidden;
        Whole = whole;
        foreach (var d in devices)
        {
            foreach (var e in d.Entities)
            {
                _entities[e.EntityId] = (d, e);
            }
        }
    }

    /// <summary>When Home Assistant was read</summary>
    public DateTimeOffset FetchedAt { get; }

    /// <summary>Rooms with their devices</summary>
    public IReadOnlyList<HomeRoomView> Rooms { get; }

    /// <summary>The devices the Owner has not hidden</summary>
    public IReadOnlyList<HomeDeviceView> Devices { get; }

    /// <summary>The devices the Owner hid (listed so they can be shown again; never controllable or served)</summary>
    public IReadOnlyList<HomeDeviceView> HiddenDevices { get; }

    /// <summary>Weather, sun, internet and backup</summary>
    public HomeWhole Whole { get; }

    /// <summary>The visible entity with this id and the device it is shown under; never a hidden device's entity</summary>
    public bool TryFindEntity(string entityId, out HomeDeviceView device, out HomeEntityView entity)
    {
        if (_entities.TryGetValue(entityId, out var found))
        {
            (device, entity) = found;
            return true;
        }

        device = null!;
        entity = null!;
        return false;
    }

    /// <summary>The visible device with this id</summary>
    public HomeDeviceView? FindDevice(string id) => Devices.FirstOrDefault(d => d.Id == id);

    /// <summary>
    /// Builds the home. Device rules (AD-59 rule 4): service-type and disabled devices out; disabled and
    /// hidden entities out; Home Assistant's own platforms and domains out; the room is the Owner's
    /// override, else the device's area, else an entity's area, else Other; devices with the same
    /// merge group join into one; <c>camera</c> entities appear only on a device that also has a vacuum
    /// (the map). A device starts read-only: control is on only when the Owner turned it on, or, until
    /// the Owner decides, when the first release's catalog listed one of its entities.
    /// </summary>
    /// <param name="raw">One read of Home Assistant</param>
    /// <param name="prefs">The Owner's choices</param>
    /// <param name="legacyControlledEntities">Entity ids of the retired catalog (<c>Home:Devices</c>)</param>
    /// <param name="now">The current time (the heater's time left)</param>
    public static HomeSnapshot Build(HomeRawData raw, HomePrefs prefs, ISet<string> legacyControlledEntities, DateTimeOffset now)
    {
        var devices = raw.Devices
            .Where(d => !d.Disabled && !string.Equals(d.EntryType, "service", StringComparison.Ordinal))
            .ToDictionary(d => d.Id, StringComparer.Ordinal);
        var byDevice = raw.Entities
            .Where(e => e.DeviceId != null && devices.ContainsKey(e.DeviceId) && !e.Disabled && !e.Hidden
                && raw.States.ContainsKey(e.EntityId) && !IsSystem(e))
            .GroupBy(e => e.DeviceId!, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.Ordinal);

        // A Dreame device is curated even when its vacuum entity is disabled or hidden (its ~255 entities must not be sent)
        var dreameVacuums = raw.Entities.Where(e => e.DeviceId != null).GroupBy(e => e.DeviceId!, StringComparer.Ordinal)
            .Select(g => (Device: g.Key, Vacuum: HomeDreame.VacuumOf(g)))
            .Where(x => x.Vacuum != null).ToDictionary(x => x.Device, x => x.Vacuum!, StringComparer.Ordinal);

        var built = new List<(HaRawDevice Raw, HomePrefsEntry Pref, string Room, List<HaRawEntity> Entities)>();
        foreach (var (id, entities) in byDevice)
        {
            var device = devices[id];
            if (!entities.Any(e => Domain(e.EntityId) == "vacuum"))
            {
                entities.RemoveAll(e => Domain(e.EntityId) == "camera");
            }

            if (dreameVacuums.TryGetValue(id, out var dreame))
            {
                // A Dreame device has ~260 entities: keep the vacuum, the listed readings and the live map only
                var kept = HomeDreame.Curate(entities, dreame).Select(k => k.EntityId).ToHashSet(StringComparer.Ordinal);
                entities.RemoveAll(e => !kept.Contains(e.EntityId));
            }

            if (entities.Count == 0)
            {
                continue;
            }

            prefs.Devices.TryGetValue(id, out var pref);
            var room = pref?.Room
                ?? (device.AreaId != null && raw.Areas.TryGetValue(device.AreaId, out var area) ? area : null)
                ?? entities.OrderBy(e => e.EntityId, StringComparer.Ordinal)
                    .Select(e => e.AreaId != null && raw.Areas.TryGetValue(e.AreaId, out var ea) ? ea : null)
                    .FirstOrDefault(r => r != null)
                ?? OtherRoom;
            built.Add((device, new HomePrefsEntry(pref), room, entities));
        }

        var views = new List<HomeDeviceView>();
        var hidden = new List<HomeDeviceView>();
        var groups = built.Where(b => !b.Pref.Hidden && b.Pref.MergeGroup != null).GroupBy(b => b.Pref.MergeGroup!, StringComparer.Ordinal);
        foreach (var b in built.Where(b => b.Pref.Hidden))
        {
            hidden.Add(ToView(raw, new[] { b }, legacyControlledEntities, now, hiddenView: true));
        }

        foreach (var b in built.Where(b => !b.Pref.Hidden && b.Pref.MergeGroup == null))
        {
            views.Add(ToView(raw, new[] { b }, legacyControlledEntities, now, hiddenView: false));
        }

        foreach (var g in groups)
        {
            views.Add(ToView(raw, g.ToList(), legacyControlledEntities, now, hiddenView: false));
        }

        views = views.OrderBy(d => d.Order).ThenBy(d => d.Name, StringComparer.CurrentCultureIgnoreCase).ThenBy(d => d.Id, StringComparer.Ordinal).ToList();
        var rooms = views.GroupBy(d => d.Room, StringComparer.Ordinal)
            .OrderBy(g => g.Key == OtherRoom ? 1 : 0)
            .ThenBy(g => g.Min(d => d.Order))
            .ThenBy(g => g.Key, StringComparer.CurrentCultureIgnoreCase)
            .Select(g => new HomeRoomView(g.Key, g.Select(d => d.Id).ToList()))
            .ToList();
        return new HomeSnapshot(raw.FetchedAt, rooms, views, hidden.OrderBy(d => d.Name, StringComparer.CurrentCultureIgnoreCase).ToList(), WholeHome(raw));
    }

    private static HomeDeviceView ToView(HomeRawData raw,
        IReadOnlyList<(HaRawDevice Raw, HomePrefsEntry Pref, string Room, List<HaRawEntity> Entities)> members,
        ISet<string> legacy, DateTimeOffset now, bool hiddenView)
    {
        var ordered = members.OrderBy(m => m.Pref.Order).ThenBy(m => DeviceName(m.Raw, m.Pref), StringComparer.CurrentCultureIgnoreCase)
            .ThenBy(m => m.Raw.Id, StringComparer.Ordinal).ToList();
        var primary = ordered[0];
        var entities = new List<HomeEntityView>();
        foreach (var m in ordered)
        {
            var control = m.Pref.ControlEnabled ?? m.Entities.Any(e => legacy.Contains(e.EntityId));
            var name = DeviceName(m.Raw, m.Pref);
            var dreame = HomeDreame.VacuumOf(raw.Entities.Where(x => x.DeviceId == m.Raw.Id));
            entities.AddRange(m.Entities.Select(e => ToEntity(raw, e, name, m.Raw.Id, control, dreame == null ? null : HomeDreame.KeyOf(e, dreame))));
        }

        entities = entities.OrderBy(e => e.IsDetail ? 1 : 0).ThenBy(e => Rank(e.Domain)).ThenBy(e => e.Name, StringComparer.CurrentCultureIgnoreCase)
            .ThenBy(e => e.EntityId, StringComparer.Ordinal).ToList();
        var kind = (entities.FirstOrDefault(e => !e.IsDetail) ?? entities[0]).Domain;
        return new HomeDeviceView(primary.Raw.Id, DeviceName(primary.Raw, primary.Pref), primary.Room, kind, primary.Pref.Order, hiddenView,
            entities.Any(e => e.ControlEnabled), primary.Raw.Manufacturer, primary.Raw.Model,
            ordered.Select(m => m.Raw.Id).ToList(), entities, HeaterAutoOff(entities, now));
    }

    private static HomeEntityView ToEntity(HomeRawData raw, HaRawEntity e, string deviceName, string sourceDeviceId, bool control, string? key)
    {
        var state = raw.States[e.EntityId];
        var friendly = state.Attributes.TryGetValue("friendly_name", out var f) && f.ValueKind == JsonValueKind.String ? f.GetString() : null;
        var name = Clean(e.Name) ?? Clean(e.OriginalName) ?? Clean(friendly) ?? e.EntityId;
        if (name.Length > deviceName.Length && name.StartsWith(deviceName, StringComparison.CurrentCultureIgnoreCase))
        {
            name = name[deviceName.Length..].Trim(' ', '-', ':');
        }

        return new HomeEntityView(e.EntityId, Domain(e.EntityId), e.Platform, name.Length == 0 ? deviceName : name,
            e.Category, sourceDeviceId, control, state, key);
    }

    /// <summary>
    /// A Switcher device's time left: the lower of its shutdown-time sensor and 90 minutes minus the
    /// time it has been on (AD-58 rule 2); null for other devices or while it is off
    /// </summary>
    private static HomeAutoOff? HeaterAutoOff(IReadOnlyList<HomeEntityView> entities, DateTimeOffset now)
    {
        var heater = entities.FirstOrDefault(e => e.Domain == "switch" && e.Platform == HomeFence.SwitcherPlatform && !e.IsDetail);
        if (heater == null)
        {
            return null;
        }

        var sensor = entities.FirstOrDefault(e => e.Domain == "sensor" && e.SourceDeviceId == heater.SourceDeviceId
            && e.EntityId.EndsWith("_shutdown_time", StringComparison.Ordinal));
        return HomeRules.AutoOff(now, heater.State.State, heater.State.LastChanged, HomeFence.MaxTimerMinutes, sensor?.State.State);
    }

    private static HomeWhole WholeHome(HomeRawData raw)
    {
        bool Usable(string entityId) => !raw.Entities.Any(e => e.EntityId == entityId && (e.Disabled || e.Hidden));
        string? Platform(string entityId) => raw.Entities.FirstOrDefault(e => e.EntityId == entityId)?.Platform;

        var weatherState = raw.States.Values.Where(s => Domain(s.EntityId) == "weather" && Usable(s.EntityId))
            .OrderBy(s => s.EntityId == "weather.home" ? 0 : 1).ThenBy(s => s.EntityId, StringComparer.Ordinal).FirstOrDefault();
        HomeWeather? weather = weatherState == null ? null : new HomeWeather(weatherState.EntityId, weatherState.State,
            Num(weatherState.Attributes, "temperature"), Str(weatherState.Attributes, "temperature_unit"), Num(weatherState.Attributes, "humidity"));

        HomeSun? sun = null;
        if (raw.States.TryGetValue("sun.sun", out var sunState))
        {
            sun = new HomeSun(sunState.State, Time(Str(sunState.Attributes, "next_rising")), Time(Str(sunState.Attributes, "next_setting")));
        }
        else
        {
            var rising = raw.States.GetValueOrDefault("sensor.sun_next_rising");
            var setting = raw.States.GetValueOrDefault("sensor.sun_next_setting");
            if (rising != null || setting != null)
            {
                sun = new HomeSun(null, Time(rising?.State), Time(setting?.State));
            }
        }

        var wan = raw.States.Values.Where(s => Domain(s.EntityId) == "binary_sensor" && s.EntityId.EndsWith("_wan_status", StringComparison.Ordinal)
                && Usable(s.EntityId)).OrderBy(s => s.EntityId, StringComparer.Ordinal).FirstOrDefault();
        HomeInternet? internet = wan == null ? null
            : new HomeInternet(wan.EntityId, wan.State == "on" ? true : wan.State == "off" ? false : null);

        var backupSensors = raw.States.Values.Where(s => Domain(s.EntityId) == "sensor" && Platform(s.EntityId) == "backup" && Usable(s.EntityId)).ToList();
        HomeBackup? backup = null;
        if (backupSensors.Count > 0)
        {
            backup = new HomeBackup(
                backupSensors.FirstOrDefault(s => s.EntityId.EndsWith("backup_manager_state", StringComparison.Ordinal))?.State,
                Time(backupSensors.FirstOrDefault(s => s.EntityId.EndsWith("last_successful_automatic_backup", StringComparison.Ordinal))?.State),
                Time(backupSensors.FirstOrDefault(s => s.EntityId.EndsWith("next_scheduled_automatic_backup", StringComparison.Ordinal))?.State));
        }

        return new HomeWhole(weather, sun, internet, backup);
    }

    private static string DeviceName(HaRawDevice d, HomePrefsEntry pref) =>
        pref.Name ?? Clean(d.NameByUser) ?? Clean(d.Name) ?? d.Id;

    private static bool IsSystem(HaRawEntity e) =>
        SystemNames.Contains(Domain(e.EntityId)) || (e.Platform != null && SystemNames.Contains(e.Platform));

    private static int Rank(string domain)
    {
        var i = Array.IndexOf(DomainRank, domain);
        return i < 0 ? DomainRank.Length : i;
    }

    /// <summary>The domain of an entity id</summary>
    public static string Domain(string entityId) => entityId[..Math.Max(0, entityId.IndexOf('.'))];

    private static string? Clean(string? s)
    {
        var t = s?.Trim();
        return string.IsNullOrEmpty(t) || t.Any(char.IsControl) ? null : t.Length > 120 ? t[..120] : t;
    }

    private static double? Num(IReadOnlyDictionary<string, JsonElement> a, string name) =>
        a.TryGetValue(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var n) && double.IsFinite(n) ? n : null;

    private static string? Str(IReadOnlyDictionary<string, JsonElement> a, string name) =>
        a.TryGetValue(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static DateTimeOffset? Time(string? s) =>
        s != null && DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var t) ? t : null;

    /// <summary>The Owner's choices for one device with defaults filled in</summary>
    private sealed class HomePrefsEntry
    {
        public HomePrefsEntry(HomeDevicePref? p)
        {
            Name = p?.Name;
            Room = p?.Room;
            Hidden = p?.Hidden ?? false;
            Order = p?.Order ?? 1000;
            ControlEnabled = p?.ControlEnabled;
            MergeGroup = p?.MergeGroup;
        }

        public string? Name { get; }

        public string? Room { get; }

        public bool Hidden { get; }

        public int Order { get; }

        public bool? ControlEnabled { get; }

        public string? MergeGroup { get; }
    }
}
