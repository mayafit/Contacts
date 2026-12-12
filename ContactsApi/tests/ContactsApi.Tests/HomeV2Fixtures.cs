using System.Text.Json;
using ContactsApi.Infrastructure.Home;

namespace ContactsApi.Tests;

/// <summary>Home Assistant's WebSocket API, replaced: canned results by command type, and a count of connections</summary>
public sealed class FakeSocketFactory : IHomeAssistantSocketFactory
{
    public Dictionary<string, JsonElement> Results { get; } = new();
    public int Connections;
    public int Commands;
    public TimeSpan Delay { get; set; }
    public Exception? FailWith { get; set; }
    public int? FailAfter { get; set; }

    public async Task<IHomeAssistantSocket> ConnectAsync(CancellationToken ct)
    {
        var count = Interlocked.Increment(ref Connections);
        if (FailAfter is { } n && count > n)
        {
            throw new HomeUnavailableException("down");
        }

        if (FailWith != null)
        {
            throw FailWith;
        }

        if (Delay > TimeSpan.Zero)
        {
            await Task.Delay(Delay, ct);
        }

        return new FakeSocket(this);
    }

    public static FakeSocketFactory From(HomeFixture fixture)
    {
        var factory = new FakeSocketFactory();
        factory.Results["config/area_registry/list"] = fixture.AreasJson();
        factory.Results["config/device_registry/list"] = fixture.DevicesJson();
        factory.Results["config/entity_registry/list"] = fixture.EntitiesJson();
        factory.Results["get_states"] = fixture.StatesJson();
        return factory;
    }

    private sealed class FakeSocket : IHomeAssistantSocket
    {
        private readonly FakeSocketFactory _owner;

        public FakeSocket(FakeSocketFactory owner) => _owner = owner;

        public Task Closed => Task.Delay(Timeout.Infinite);

        public Task<JsonElement> SendCommandAsync(string type, IReadOnlyDictionary<string, object?>? fields, CancellationToken ct)
        {
            Interlocked.Increment(ref _owner.Commands);
            return Task.FromResult(_owner.Results[type]);
        }

        public Task<HomeSocketSubscription> SubscribeAsync(string type, IReadOnlyDictionary<string, object?>? fields, CancellationToken ct) =>
            throw new NotSupportedException();

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }
}

/// <summary>The Owner's choices, in memory</summary>
public sealed class FakePrefsStore : IHomePrefsStore
{
    public Dictionary<string, HomePrefs> Stored { get; } = new();
    public int Calls;

    /// <summary>When set, reading the choices throws it (the database is down)</summary>
    public Exception? Fail { get; set; }

    public Task<HomePrefs> GetAsync(string owner, CancellationToken ct)
    {
        Interlocked.Increment(ref Calls);
        if (Fail != null)
        {
            throw Fail;
        }

        return Task.FromResult(Stored.GetValueOrDefault(owner) ?? HomePrefs.Empty);
    }

    public Task SaveAsync(string owner, HomePrefs prefs, CancellationToken ct)
    {
        Interlocked.Increment(ref Calls);
        Stored[owner] = prefs;
        return Task.CompletedTask;
    }
}

/// <summary>
/// Registries and states of the Owner's Home Assistant (read 2026-12-06): the Samsung TV, the TCL
/// bedroom TV and its separate cast device, two Partner TV boxes, the Switcher Touch water heater, the
/// HP printer twice, the TP-Link router, and the Sun, Backup and Met.no service devices; plus a vacuum, a
/// light, an air conditioner, a lock and cameras to exercise the fence.
/// </summary>
public sealed class HomeFixture
{
    public const string SamsungTv = "dev-samsung-tv";
    public const string TclTv = "dev-tcl-tv";
    public const string TclCast = "dev-tcl-cast";
    public const string PartnerOne = "dev-partner-1";
    public const string PartnerTwo = "dev-partner-2";
    public const string Switcher = "dev-switcher-touch";
    public const string PrinterIpp = "dev-printer-ipp";
    public const string PrinterHp = "dev-printer-hp";
    public const string Router = "dev-router-m9";
    public const string Vacuum = "dev-vacuum";
    public const string Light = "dev-light";
    public const string Ac = "dev-aircon";
    public const string Lock = "dev-lock";
    public const string Plug = "dev-plug";
    public const string Porch = "dev-porch-cam";
    public const string SunDevice = "dev-sun-service";
    public const string BackupDevice = "dev-backup";
    public const string MetDevice = "dev-met-service";

    public const string SamsungMedia = "media_player.living_room_samsung_7_series_65_ue65ru7090uxsq";
    public const string SamsungRemote = "remote.living_room_samsung_7_series_65_ue65ru7090uxsq";
    public const string TclMedia = "media_player.bedroom_tlvyzyh_khdr_shynh";
    public const string TclRemote = "remote.bedroom_tlvyzyh_khdr_shynh";
    public const string TclCastMedia = "media_player.khdr_shynh";
    public const string Heater = "switch.water_heater";
    public const string HeaterSensor = "sensor.second_floor_switcher_touch_cdde_shutdown_time";

    public const int MediaFeatures = 1 | 4 | 8 | 16 | 32 | 128 | 256 | 2048 | 16384;

    private readonly Dictionary<string, string> _areas = new();
    private readonly List<object> _devices = new();
    private readonly List<object> _entities = new();
    private readonly List<object> _states = new();

    public HomeFixture(DateTimeOffset now)
    {
        Now = now;
        Build();
    }

    public DateTimeOffset Now { get; }

    public JsonElement AreasJson() =>
        JsonSerializer.SerializeToElement(_areas.Select(a => new Dictionary<string, object?> { ["area_id"] = a.Key, ["name"] = a.Value }));

    public JsonElement DevicesJson() => JsonSerializer.SerializeToElement(_devices);

    public JsonElement EntitiesJson() => JsonSerializer.SerializeToElement(_entities);

    public JsonElement StatesJson() => JsonSerializer.SerializeToElement(_states);

    public HomeRawData Raw() => new(Now, HomeDirectory.ParseAreas(AreasJson()), HomeDirectory.ParseDevices(DevicesJson()),
        HomeDirectory.ParseEntities(EntitiesJson()), HomeDirectory.ParseStates(StatesJson()));

    public IEnumerable<string> DeviceIds => _devices.Cast<Dictionary<string, object?>>().Select(d => (string)d["id"]!);

    /// <summary>Choices turning control on for every device</summary>
    public HomePrefs ControlEverything() => PrefsJson(DeviceIds.ToDictionary(id => id, id => "\"controlEnabled\":true"));

    public static HomePrefs PrefsJson(IDictionary<string, string> entries)
    {
        var body = string.Join(",", entries.Select(e => $"\"{e.Key}\":{{{e.Value}}}"));
        using var doc = JsonDocument.Parse("{\"version\":1,\"devices\":{" + body + "}}");
        return HomePrefs.Parse(doc.RootElement);
    }

    public void Device(string id, string name, string? area = null, string? entryType = null, bool disabled = false, string? maker = null)
    {
        _devices.Add(new Dictionary<string, object?>
        {
            ["id"] = id, ["name"] = name, ["name_by_user"] = null, ["area_id"] = area, ["entry_type"] = entryType,
            ["disabled_by"] = disabled ? "user" : null, ["manufacturer"] = maker, ["model"] = null
        });
    }

    public void Entity(string entityId, string platform, string? device, string state = "off", object? attributes = null, string? category = null,
        bool disabled = false, bool hidden = false, string? name = null, string? area = null, DateTimeOffset? changed = null, string? key = null)
    {
        _entities.Add(new Dictionary<string, object?>
        {
            ["entity_id"] = entityId, ["platform"] = platform, ["device_id"] = device, ["area_id"] = area, ["entity_category"] = category,
            ["disabled_by"] = disabled ? "integration" : null, ["hidden_by"] = hidden ? "user" : null, ["name"] = name,
            ["original_name"] = null, ["unique_id"] = "uid-" + entityId, ["translation_key"] = key
        });
        _states.Add(new Dictionary<string, object?>
        {
            ["entity_id"] = entityId, ["state"] = state, ["attributes"] = attributes ?? new { },
            ["last_changed"] = (changed ?? Now.AddHours(-1)).ToString("o")
        });
    }

    private void Build()
    {
        _areas["living_room"] = "Living room";
        _areas["bedroom"] = "Bedroom";
        _areas["mamad"] = "Mamad";
        _areas["bathroom"] = "Bathroom";

        Device(SamsungTv, "Living Room Samsung 7 Series (65)", "living_room", maker: "Samsung");
        Entity(SamsungMedia, "samsungtv", SamsungTv, "playing", new
        {
            friendly_name = "Living Room Samsung 7 Series (65)", supported_features = MediaFeatures, volume_level = 0.3, is_volume_muted = false,
            source = "HDMI 1", source_list = new[] { "TV", "HDMI 1", "HDMI 2" }, media_title = "News",
            entity_picture = "/api/media_player_proxy/" + SamsungMedia + "?token=SECRETTOKEN&cache=7", access_token = "SECRETTOKEN"
        });
        Entity(SamsungRemote, "samsungtv", SamsungTv, "on", new { friendly_name = "Living Room Samsung 7 Series (65) Remote", activity_list = (string[]?)null });

        Device(TclTv, "TCL bedroom TV", "bedroom");
        Entity(TclMedia, "androidtv_remote", TclTv, "on", new { supported_features = MediaFeatures, volume_level = 0.2, source_list = new[] { "Netflix" } });
        Entity(TclRemote, "androidtv_remote", TclTv, "on", new { });
        Device(TclCast, "TCL cast");
        Entity(TclCastMedia, "cast", TclCast, "idle", new { supported_features = MediaFeatures, volume_level = 0.5 });

        Device(PartnerOne, "Partner TV Box 1", "living_room");
        Entity("media_player.partner_tv_1", "cast", PartnerOne, "off", new { supported_features = MediaFeatures });
        Device(PartnerTwo, "Partner TV Box 2", "bedroom");
        Entity("media_player.partner_tv_2", "cast", PartnerTwo, "off", new { supported_features = MediaFeatures });

        Device(Switcher, "Second floor Switcher Touch", "bathroom", maker: "Switcher");
        Entity(Heater, "switcher_kis", Switcher, "on", new { friendly_name = "Water heater" }, name: "Water heater", changed: Now.AddMinutes(-30));
        Entity("sensor.second_floor_switcher_touch_cdde_power", "switcher_kis", Switcher, "2400", new { unit_of_measurement = "W", device_class = "power" });
        Entity("sensor.second_floor_switcher_touch_cdde_current", "switcher_kis", Switcher, "10.4", new { unit_of_measurement = "A" });
        Entity(HeaterSensor, "switcher_kis", Switcher, "unknown", new { device_class = "timestamp" }, category: "diagnostic");
        Entity("sensor.switcher_touch_cdde_auto_off", "switcher_kis", Switcher, "unknown", disabled: true);

        Device(PrinterIpp, "HP Color LaserJet", "mamad", maker: "HP");
        Entity("sensor.hp_color_laserjet_black_cartridge", "ipp", PrinterIpp, "71", new { unit_of_measurement = "%" });
        Entity("sensor.hp_color_laserjet_uptime", "ipp", PrinterIpp, "2026-12-01T00:00:00+00:00", category: "diagnostic");
        Entity("sensor.hp_color_laserjet_marker_hidden", "ipp", PrinterIpp, "1", hidden: true);
        Device(PrinterHp, "HP Printer", "mamad", maker: "HP");
        Entity("sensor.hp_printer_cyan_cartridge", "hp_printer", PrinterHp, "40", new { unit_of_measurement = "%" });
        Entity("sensor.hp_printer_pages", "hp_printer", PrinterHp, "1200", category: "diagnostic");
        Entity("update.hp_printer_firmware", "hp_printer", PrinterHp, "off");
        Entity("event.hp_printer_alert", "hp_printer", PrinterHp, "unknown");

        Device(Router, "TP-Link M9 Plus");
        Entity("sensor.living_room_m9plus_download_speed", "upnp", Router, "5.2", new { unit_of_measurement = "MB/s" });
        Entity("binary_sensor.living_room_m9plus_wan_status", "upnp", Router, "on", category: "diagnostic");

        Device(Vacuum, "Robot vacuum", "living_room");
        Entity("vacuum.robot", "dreame_vacuum", Vacuum, "docked", new
        {
            battery_level = 90, status = "Charging",
            rooms = new Dictionary<string, object> { ["Home"] = new[] { new { id = 1, name = "Kitchen" }, new { id = 2, name = "Hall" } } }
        });
        Entity("camera.robot_map", "dreame_vacuum", Vacuum, "idle", new { entity_picture = "/api/camera_proxy/camera.robot_map?token=MAPTOKEN" });
        Entity("switch.robot_child_lock", "dreame_vacuum", Vacuum, "off", category: "config");
        // The rest of a Dreame device (the real one has ~260): the tab keeps only the listed readings and the live map
        Entity("sensor.robot_cleaning_progress", "dreame_vacuum", Vacuum, "42", new { unit_of_measurement = "%" });
        Entity("sensor.robot_dust_bag_status", "dreame_vacuum", Vacuum, "installed", key: "dust_bag_status");
        Entity("sensor.robot_filter_left", "dreame_vacuum", Vacuum, "80", new { unit_of_measurement = "%" });
        Entity("camera.robot_map_1", "dreame_vacuum", Vacuum, "idle", new { entity_picture = "/api/camera_proxy/camera.robot_map_1?token=SAVED" }, key: "map_1");
        Entity("switch.robot_carpet_boost", "dreame_vacuum", Vacuum, "on");
        Entity("button.robot_empty_dustbin", "dreame_vacuum", Vacuum, "unknown");
        Entity("select.robot_suction_level", "dreame_vacuum", Vacuum, "strong");
        Entity("number.robot_volume", "dreame_vacuum", Vacuum, "60");

        Device(Light, "Hall light", "living_room");
        Entity("light.hall", "hue", Light, "on", new { brightness = 120, supported_color_modes = new[] { "rgb", "color_temp" }, color_mode = "rgb" });
        Device(Plug, "Space heater plug", "bedroom");
        Entity("switch.space_heater", "tuya", Plug, "off");

        Device("dev-bedroom-fan", "Bedroom fan", "bedroom");
        Entity("fan.bedroom", "tuya", "dev-bedroom-fan", "off", new { supported_features = 1, percentage = 33 });

        Device(Ac, "Air conditioner", "living_room");
        Entity("climate.ac", "tuya", Ac, "cool", new
        {
            hvac_modes = new[] { "off", "cool", "heat" }, min_temp = 17, max_temp = 26, temperature = 23, current_temperature = 24, supported_features = 1
        });

        Device(Lock, "Front door", "living_room");
        Entity("lock.front_door", "nuki", Lock, "locked", new { access_token = "LOCKSECRET" });
        Entity("alarm_control_panel.home", "manual", Lock, "disarmed");
        Entity("cover.gate", "tuya", Lock, "closed");
        Entity("script.goodnight", "script", Lock, "off");

        Device(Porch, "Porch camera", "living_room");
        Entity("camera.porch", "generic", Porch, "idle", new { entity_picture = "/api/camera_proxy/camera.porch?token=PORCH" });

        Device(SunDevice, "Sun", entryType: "service");
        Entity("sun.sun", "sun", SunDevice, "above_horizon", new { next_rising = Now.AddHours(10).ToString("o"), next_setting = Now.AddHours(4).ToString("o") });
        Entity("sensor.sun_next_rising", "sun", SunDevice, Now.AddHours(10).ToString("o"));
        Device(BackupDevice, "Backup", entryType: "service");
        Entity("sensor.backup_backup_manager_state", "backup", BackupDevice, "idle");
        Entity("sensor.backup_last_successful_automatic_backup", "backup", BackupDevice, Now.AddHours(-5).ToString("o"));
        Entity("sensor.backup_next_scheduled_automatic_backup", "backup", BackupDevice, Now.AddHours(19).ToString("o"));
        Device(MetDevice, "Home", entryType: "service");
        Entity("weather.home", "met", MetDevice, "sunny", new { temperature = 21.5, temperature_unit = "°C", humidity = 40, access_token = "WEATHERSECRET" });
    }
}
