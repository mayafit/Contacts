using System.Text.Json;
using ContactsApi.Infrastructure.Home;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace ContactsApi.Tests;

/// <summary>Rooms, devices and entities built from the Owner's registries (AD-59 rule 4)</summary>
public class HomeSnapshotTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 6, 12, 0, 0, TimeSpan.Zero);

    private static HomeSnapshot Build(HomePrefs? prefs = null, params string[] legacy) =>
        HomeSnapshot.Build(new HomeFixture(Now).Raw(), prefs ?? HomePrefs.Empty, legacy.ToHashSet(), Now);

    private static HomeDeviceView Device(HomeSnapshot s, string id) => s.Devices.Single(d => d.SourceDeviceIds.Contains(id));

    [Fact]
    public void System_entities_and_service_devices_are_not_devices()
    {
        var s = Build();
        var all = s.Devices.SelectMany(d => d.Entities).Select(e => e.EntityId).ToList();
        Assert.DoesNotContain(all, id => id.StartsWith("sun.") || id.StartsWith("update.") || id.StartsWith("event.")
            || id.StartsWith("script.") || id.StartsWith("weather.") || id.Contains("backup_"));
        Assert.DoesNotContain(s.Devices, d => d.SourceDeviceIds.Intersect(new[] { HomeFixture.SunDevice, HomeFixture.BackupDevice, HomeFixture.MetDevice }).Any());
    }

    [Fact]
    public void Disabled_and_hidden_entities_stay_out_but_config_and_diagnostic_ones_stay_as_details()
    {
        var s = Build();
        var heater = Device(s, HomeFixture.Switcher);
        Assert.DoesNotContain(heater.Entities, e => e.EntityId == "sensor.switcher_touch_cdde_auto_off");
        Assert.DoesNotContain(Device(s, HomeFixture.PrinterIpp).Entities, e => e.EntityId.EndsWith("marker_hidden"));
        var shutdown = heater.Entities.Single(e => e.EntityId == HomeFixture.HeaterSensor);
        Assert.True(shutdown.IsDetail);
        Assert.Equal("diagnostic", shutdown.Category);
        Assert.True(heater.Entities.Last().IsDetail);
    }

    [Fact]
    public void A_device_takes_its_room_from_the_area_else_other_and_the_owner_can_override_it()
    {
        var s = Build(HomeFixture.PrefsJson(new Dictionary<string, string> { [HomeFixture.PartnerOne] = "\"room\":\"Kids room\"" }));
        Assert.Equal("Living room", Device(s, HomeFixture.SamsungTv).Room);
        Assert.Equal("Bedroom", Device(s, HomeFixture.TclTv).Room);
        Assert.Equal("Mamad", Device(s, HomeFixture.PrinterIpp).Room);
        Assert.Equal("Other", Device(s, HomeFixture.Router).Room);
        Assert.Equal("Other", Device(s, HomeFixture.TclCast).Room);
        Assert.Equal("Kids room", Device(s, HomeFixture.PartnerOne).Room);
        Assert.Equal("Other", s.Rooms[^1].Name);
        Assert.Contains(s.Rooms, r => r.Name == "Living room" && r.DeviceIds.Contains(HomeFixture.SamsungTv));
    }

    [Fact]
    public void An_entity_name_loses_the_device_name_in_front()
    {
        var s = Build();
        Assert.Equal("Water heater", Device(s, HomeFixture.Switcher).Entities.First(e => e.EntityId == HomeFixture.Heater).Name);
        Assert.Equal("Remote", Device(s, HomeFixture.SamsungTv).Entities.First(e => e.EntityId == HomeFixture.SamsungRemote).Name);
    }

    [Fact]
    public void The_owner_can_rename_hide_and_order_devices()
    {
        var s = Build(HomeFixture.PrefsJson(new Dictionary<string, string>
        {
            [HomeFixture.Light] = "\"name\":\"Lamp\",\"order\":1",
            [HomeFixture.Ac] = "\"hidden\":true"
        }));
        Assert.Equal("Lamp", Device(s, HomeFixture.Light).Name);
        Assert.Equal(HomeFixture.Light, s.Devices[0].SourceDeviceIds[0]);
        Assert.DoesNotContain(s.Devices, d => d.SourceDeviceIds.Contains(HomeFixture.Ac));
        Assert.Single(s.HiddenDevices);
        Assert.False(s.TryFindEntity("climate.ac", out _, out _));
    }

    [Fact]
    public void The_printers_two_devices_merge_into_one_and_the_tcl_tv_takes_its_cast_device()
    {
        var s = Build(HomeFixture.PrefsJson(new Dictionary<string, string>
        {
            [HomeFixture.PrinterIpp] = "\"mergeGroup\":\"printer\",\"order\":0",
            [HomeFixture.PrinterHp] = "\"mergeGroup\":\"printer\"",
            [HomeFixture.TclTv] = "\"mergeGroup\":\"tcl\",\"order\":0",
            [HomeFixture.TclCast] = "\"mergeGroup\":\"tcl\""
        }));
        var printer = Device(s, HomeFixture.PrinterHp);
        Assert.Equal(new[] { HomeFixture.PrinterIpp, HomeFixture.PrinterHp }, printer.SourceDeviceIds);
        Assert.Equal("HP Color LaserJet", printer.Name);
        Assert.Contains(printer.Entities, e => e.EntityId == "sensor.hp_color_laserjet_black_cartridge");
        Assert.Contains(printer.Entities, e => e.EntityId == "sensor.hp_printer_cyan_cartridge");
        Assert.Single(s.Devices, d => d.SourceDeviceIds.Contains(HomeFixture.PrinterIpp));

        var tv = Device(s, HomeFixture.TclCast);
        Assert.Equal("Bedroom", tv.Room);
        Assert.Contains(tv.Entities, e => e.EntityId == HomeFixture.TclCastMedia);
        Assert.Contains(tv.Entities, e => e.EntityId == HomeFixture.TclMedia);
        Assert.Contains(tv.Entities, e => e.EntityId == HomeFixture.TclRemote);
        Assert.Equal(HomeFixture.TclTv, tv.Id);
    }

    [Fact]
    public void A_new_device_is_read_only_until_the_owner_turns_its_control_on()
    {
        var s = Build();
        Assert.All(s.Devices, d => Assert.False(d.ControlEnabled));
        Assert.All(s.Devices.SelectMany(d => d.Entities), e => Assert.Empty(HomeFence.AllowedActions(e)));

        var on = Build(HomeFixture.PrefsJson(new Dictionary<string, string> { [HomeFixture.Light] = "\"controlEnabled\":true" }));
        Assert.True(Device(on, HomeFixture.Light).ControlEnabled);
        Assert.NotEmpty(HomeFence.AllowedActions(Device(on, HomeFixture.Light).Entities.Single()));
        Assert.False(Device(on, HomeFixture.Ac).ControlEnabled);
    }

    [Fact]
    public void A_device_of_the_retired_catalog_counts_as_control_enabled_until_the_owner_decides()
    {
        Assert.True(Device(Build(null, HomeFixture.Heater), HomeFixture.Switcher).ControlEnabled);
        Assert.False(Device(Build(null, HomeFixture.Heater), HomeFixture.Light).ControlEnabled);

        var off = Build(HomeFixture.PrefsJson(new Dictionary<string, string> { [HomeFixture.Switcher] = "\"controlEnabled\":false" }), HomeFixture.Heater);
        Assert.False(Device(off, HomeFixture.Switcher).ControlEnabled);

        // An entry that says nothing about control keeps the default
        var named = Build(HomeFixture.PrefsJson(new Dictionary<string, string> { [HomeFixture.Switcher] = "\"name\":\"Boiler\"" }), HomeFixture.Heater);
        Assert.True(Device(named, HomeFixture.Switcher).ControlEnabled);
    }

    [Fact]
    public void Merging_never_gives_an_entity_control_its_own_device_has_not_got()
    {
        var s = Build(HomeFixture.PrefsJson(new Dictionary<string, string>
        {
            [HomeFixture.TclTv] = "\"mergeGroup\":\"tcl\",\"order\":0,\"controlEnabled\":true",
            [HomeFixture.TclCast] = "\"mergeGroup\":\"tcl\""
        }));
        var tv = Device(s, HomeFixture.TclCast);
        Assert.NotEmpty(HomeFence.AllowedActions(tv.Entities.Single(e => e.EntityId == HomeFixture.TclMedia)));
        Assert.Empty(HomeFence.AllowedActions(tv.Entities.Single(e => e.EntityId == HomeFixture.TclCastMedia)));
    }

    [Fact]
    public void A_merge_with_a_hidden_device_leaves_the_hidden_one_out()
    {
        var s = Build(HomeFixture.PrefsJson(new Dictionary<string, string>
        {
            [HomeFixture.TclTv] = "\"mergeGroup\":\"tcl\"",
            [HomeFixture.TclCast] = "\"mergeGroup\":\"tcl\",\"hidden\":true"
        }));
        Assert.DoesNotContain(s.Devices.SelectMany(d => d.Entities), e => e.EntityId == HomeFixture.TclCastMedia);
        Assert.False(s.TryFindEntity(HomeFixture.TclCastMedia, out _, out _));
        Assert.Single(s.HiddenDevices);
    }

    [Fact]
    public void A_camera_shows_only_on_a_device_with_a_vacuum()
    {
        var s = Build();
        Assert.Contains(s.Devices.SelectMany(d => d.Entities), e => e.EntityId == "camera.robot_map");
        Assert.DoesNotContain(s.Devices.SelectMany(d => d.Entities), e => e.EntityId == "camera.porch");
        Assert.DoesNotContain(s.Devices, d => d.SourceDeviceIds.Contains(HomeFixture.Porch));
    }

    [Fact]
    public void The_device_kind_follows_the_leading_domain()
    {
        var s = Build();
        Assert.Equal("media_player", Device(s, HomeFixture.SamsungTv).Kind);
        Assert.Equal("switch", Device(s, HomeFixture.Switcher).Kind);
        Assert.Equal("sensor", Device(s, HomeFixture.PrinterIpp).Kind);
        Assert.Equal("vacuum", Device(s, HomeFixture.Vacuum).Kind);
        Assert.Equal("climate", Device(s, HomeFixture.Ac).Kind);
    }

    [Fact]
    public void The_whole_home_has_weather_sun_internet_and_backup_apart_from_devices()
    {
        var w = Build().Whole;
        Assert.Equal(("weather.home", "sunny", 21.5), (w.Weather!.EntityId, w.Weather.Condition, w.Weather.Temperature));
        Assert.Equal(Now.AddHours(4), w.Sun!.NextSetting);
        Assert.Equal(Now.AddHours(10), w.Sun.NextRising);
        Assert.True(w.Internet!.Online);
        Assert.Equal("idle", w.Backup!.State);
        Assert.Equal(Now.AddHours(-5), w.Backup.LastSuccessfulAt);
    }

    [Theory]
    [InlineData(20, 80, 20 * 60)]
    [InlineData(80, 80, 60 * 60)]
    public void The_heaters_time_left_is_the_lower_of_its_sensor_and_90_minutes_minus_time_on(int sensorMinutes, int unused, long expectedSeconds)
    {
        var fixture = new HomeFixture(Now);
        var raw = fixture.Raw();
        var states = raw.States.ToDictionary(p => p.Key, p => p.Value);
        states[HomeFixture.HeaterSensor] = states[HomeFixture.HeaterSensor] with { State = Now.AddMinutes(sensorMinutes).ToString("o") };
        var s = HomeSnapshot.Build(raw with { States = states }, HomePrefs.Empty, new HashSet<string>(), Now);
        Assert.Equal(expectedSeconds, Device(s, HomeFixture.Switcher).AutoOff!.SecondsLeft);
    }

    [Fact]
    public void Without_a_sensor_time_the_heater_counts_down_from_when_it_came_on()
    {
        Assert.Equal(60 * 60, Device(Build(), HomeFixture.Switcher).AutoOff!.SecondsLeft);
        Assert.Null(Device(Build(), HomeFixture.Light).AutoOff);
    }
}

/// <summary>The fence: AD-59 rule 5 as code</summary>
public class HomeFenceTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 6, 12, 0, 0, TimeSpan.Zero);

    private readonly HomeFence _fence = new(new TestClock(Now), NullLogger<HomeFence>.Instance);
    private readonly HomeSnapshot _all;

    public HomeFenceTests()
    {
        var f = new HomeFixture(Now);
        _all = HomeSnapshot.Build(f.Raw(), f.ControlEverything(), new HashSet<string>(), Now);
    }

    private HomePlan Plan(string entity, string action, string? body = null, HomeSnapshot? snapshot = null)
    {
        JsonElement? json = null;
        if (body != null)
        {
            using var doc = JsonDocument.Parse(body);
            json = doc.RootElement.Clone();
        }

        return _fence.Plan(snapshot ?? _all, entity, action, json);
    }

    private void Refused(string entity, string action, string? body = null, HomeSnapshot? snapshot = null) =>
        Assert.Throws<HomeInvalidInputException>(() => Plan(entity, action, body, snapshot));

    [Fact]
    public void A_switch_turns_on_and_off_with_the_one_entity_as_the_only_target()
    {
        var call = Plan("switch.space_heater", "turn_on").Call;
        Assert.Equal(("switch", "turn_on"), (call.Domain, call.Service));
        Assert.Equal(new Dictionary<string, object> { ["entity_id"] = "switch.space_heater" }, call.Data);
        Assert.Equal("turn_off", Plan("switch.space_heater", "turn_off").Call.Service);
    }

    [Fact]
    public void There_is_no_toggle_and_no_service_outside_the_table()
    {
        foreach (var action in new[] { "toggle", "reload", "set_auto_off", "play_media", "volume_up", "send_message", "turn_on ", "TURN_ON", "" })
        {
            Refused("switch.space_heater", action);
        }

        Refused(HomeFixture.Heater, "set_auto_off");
        Refused(HomeFixture.SamsungMedia, "play_media", "{\"media_content_id\":\"x\",\"media_content_type\":\"music\"}");
        Refused("vacuum.robot", "send_command", "{\"command\":\"x\"}");
    }

    [Theory]
    [InlineData("lock.front_door", "unlock")]
    [InlineData("lock.front_door", "turn_on")]
    [InlineData("alarm_control_panel.home", "alarm_disarm")]
    [InlineData("alarm_control_panel.home", "turn_off")]
    [InlineData("cover.gate", "open_cover")]
    [InlineData("cover.gate", "turn_on")]
    [InlineData("script.goodnight", "turn_on")]
    [InlineData("sensor.hp_color_laserjet_black_cartridge", "turn_on")]
    [InlineData("binary_sensor.living_room_m9plus_wan_status", "turn_off")]
    public void A_domain_outside_the_table_is_refused(string entity, string action) => Refused(entity, action);

    [Fact]
    public void The_water_heater_timer_is_a_switcher_service_of_1_to_90_minutes()
    {
        var call = Plan(HomeFixture.Heater, "turn_on_with_timer", "{\"minutes\":90}").Call;
        Assert.Equal(("switcher_kis", "turn_on_with_timer"), (call.Domain, call.Service));
        Assert.Equal(90, call.Data["timer_minutes"]);
        Assert.Equal(1, Plan(HomeFixture.Heater, "turn_on_with_timer", "{\"minutes\":1}").Call.Data["timer_minutes"]);
        foreach (var body in new[] { "{\"minutes\":91}", "{\"minutes\":150}", "{\"minutes\":0}", "{\"minutes\":-5}", "{\"minutes\":1.5}", "{\"minutes\":\"30\"}", "{}", "null" })
        {
            Refused(HomeFixture.Heater, "turn_on_with_timer", body);
        }
    }

    [Fact]
    public void An_integration_service_works_only_on_entities_of_that_integration()
    {
        Refused("switch.space_heater", "turn_on_with_timer", "{\"minutes\":30}");
        Refused("light.hall", "turn_on_with_timer", "{\"minutes\":30}");
        Refused("switch.robot_child_lock", "turn_on_with_timer", "{\"minutes\":30}");
        Refused("vacuum.robot", "clean_segment", "{\"segments\":[1]}", OtherPlatformVacuum());
    }

    private HomeSnapshot OtherPlatformVacuum()
    {
        // The same vacuum, but provided by another integration
        var f = new HomeFixture(Now);
        var raw = f.Raw();
        var entities = raw.Entities.Select(e => e.EntityId == "vacuum.robot" ? e with { Platform = "roborock" } : e).ToList();
        return HomeSnapshot.Build(raw with { Entities = entities }, f.ControlEverything(), new HashSet<string>(), Now);
    }

    [Fact]
    public void A_unknown_body_field_is_refused_whatever_the_action()
    {
        Refused("switch.space_heater", "turn_on", "{\"timer_minutes\":5}");
        Refused(HomeFixture.Heater, "turn_on_with_timer", "{\"minutes\":30,\"extra\":1}");
        Refused(HomeFixture.SamsungRemote, "turn_on", "{\"activity\":\"Netflix\"}");
        Refused(HomeFixture.SamsungMedia, "volume_set", "{\"volume\":0.5,\"media_content_id\":\"x\"}");
        Refused("light.hall", "turn_on", "{\"brightness\":100,\"transition\":5}");
        Refused("switch.space_heater", "turn_on", "[1]");
        Refused("switch.space_heater", "turn_on", "\"x\"");
    }

    [Fact]
    public void A_target_other_than_the_one_entity_cannot_be_smuggled_in()
    {
        foreach (var body in new[]
        {
            "{\"entity_id\":\"switch.other\"}", "{\"entity_id\":\"all\"}", "{\"area_id\":\"bedroom\"}", "{\"device_id\":\"dev-x\"}",
            "{\"label_id\":\"x\"}", "{\"target\":{\"entity_id\":\"all\"}}"
        })
        {
            Refused("switch.space_heater", "turn_on", body);
        }
    }

    [Fact]
    public void A_duplicate_body_field_is_refused()
    {
        Refused(HomeFixture.SamsungMedia, "volume_set", "{\"volume\":0.5,\"volume\":0.9}");
    }

    [Fact]
    public void Remote_commands_come_from_the_fixed_list_in_the_integrations_own_words()
    {
        Assert.Equal("KEY_UP", Plan(HomeFixture.SamsungRemote, "send_command", "{\"command\":\"up\"}").Call.Data["command"]);
        Assert.Equal("DPAD_UP", Plan(HomeFixture.TclRemote, "send_command", "{\"command\":\"up\"}").Call.Data["command"]);
        Assert.Equal("turn_off", Plan(HomeFixture.SamsungRemote, "turn_off").Call.Service);
        foreach (var body in new[]
        {
            "{\"command\":\"KEY_POWER\"}", "{\"command\":\"reboot\"}", "{\"command\":[\"up\",\"down\"]}", "{\"command\":\"up\",\"num_repeats\":50}",
            "{\"command\":\"up\",\"delay_secs\":1}", "{\"command\":\"up\",\"hold_secs\":5}", "{\"command\":\"up\",\"device\":\"x\"}", "{}", "{\"command\":\"\"}"
        })
        {
            Refused(HomeFixture.SamsungRemote, "send_command", body);
        }

        Refused(HomeFixture.SamsungRemote, "turn_on_with_activity");
    }

    [Fact]
    public void Media_values_are_checked_against_the_entitys_own_limits()
    {
        Assert.Equal(0.5, Plan(HomeFixture.SamsungMedia, "volume_set", "{\"volume\":0.5}").Call.Data["volume_level"]);
        Plan(HomeFixture.SamsungMedia, "volume_set", "{\"volume\":0}");
        Plan(HomeFixture.SamsungMedia, "volume_set", "{\"volume\":1}");
        foreach (var body in new[] { "{\"volume\":1.01}", "{\"volume\":-0.1}", "{\"volume\":\"loud\"}", "{}" })
        {
            Refused(HomeFixture.SamsungMedia, "volume_set", body);
        }

        Assert.Equal("HDMI 2", Plan(HomeFixture.SamsungMedia, "select_source", "{\"source\":\"HDMI 2\"}").Call.Data["source"]);
        Refused(HomeFixture.SamsungMedia, "select_source", "{\"source\":\"Rickroll\"}");
        Refused(HomeFixture.SamsungMedia, "select_source", "{\"source\":\"hdmi 2\"}");
        Assert.Equal(true, Plan(HomeFixture.SamsungMedia, "volume_mute", "{\"muted\":true}").Call.Data["is_volume_muted"]);
        Refused(HomeFixture.SamsungMedia, "volume_mute", "{\"muted\":\"yes\"}");
        foreach (var action in new[] { "turn_on", "turn_off", "media_play_pause", "media_next_track", "media_previous_track" })
        {
            Assert.Equal(("media_player", action), (Plan(HomeFixture.SamsungMedia, action).Call.Domain, Plan(HomeFixture.SamsungMedia, action).Call.Service));
        }
    }

    [Fact]
    public void An_action_the_entity_does_not_support_is_refused()
    {
        // The cast device has no source list and no SELECT_SOURCE feature in this fixture
        Refused(HomeFixture.TclCastMedia, "select_source", "{\"source\":\"Netflix\"}", Cast(features: 4));
        Refused(HomeFixture.TclCastMedia, "volume_set", "{\"volume\":0.1}", Cast(features: 0));
    }

    private HomeSnapshot Cast(int features)
    {
        var f = new HomeFixture(Now);
        var raw = f.Raw();
        var states = raw.States.ToDictionary(p => p.Key, p => p.Value);
        var attrs = new Dictionary<string, JsonElement>(states[HomeFixture.TclCastMedia].Attributes)
        {
            ["supported_features"] = JsonSerializer.SerializeToElement(features)
        };
        states[HomeFixture.TclCastMedia] = states[HomeFixture.TclCastMedia] with { Attributes = attrs };
        return HomeSnapshot.Build(raw with { States = states }, f.ControlEverything(), new HashSet<string>(), Now);
    }

    [Fact]
    public void Climate_modes_and_temperatures_stay_inside_the_entitys_and_the_fixed_range()
    {
        Assert.Equal("heat", Plan("climate.ac", "set_hvac_mode", "{\"mode\":\"heat\"}").Call.Data["hvac_mode"]);
        Refused("climate.ac", "set_hvac_mode", "{\"mode\":\"dry\"}");
        Refused("climate.ac", "set_hvac_mode", "{\"mode\":\"turbo\"}");
        Assert.Equal(22.5, Plan("climate.ac", "set_temperature", "{\"temperature\":22.5}").Call.Data["temperature"]);
        Plan("climate.ac", "set_temperature", "{\"temperature\":17}");
        Plan("climate.ac", "set_temperature", "{\"temperature\":26}");
        foreach (var t in new[] { "16", "15", "27", "30", "31", "-1", "\"hot\"" })
        {
            Refused("climate.ac", "set_temperature", "{\"temperature\":" + t + "}");
        }

        Refused("climate.ac", "set_temperature", "{\"temperature\":22,\"hvac_mode\":\"heat\"}");
        Refused("climate.ac", "set_temperature", "{\"target_temp_high\":25}");
    }

    [Fact]
    public void A_light_takes_brightness_and_colour_only_when_it_supports_them()
    {
        var call = Plan("light.hall", "turn_on", "{\"brightness\":200,\"rgb_color\":[255,0,10]}").Call;
        Assert.Equal(200, call.Data["brightness"]);
        Plan("light.hall", "turn_on");
        foreach (var body in new[] { "{\"brightness\":0}", "{\"brightness\":256}", "{\"rgb_color\":[1,2]}", "{\"rgb_color\":[1,2,300]}", "{\"rgb_color\":\"red\"}" })
        {
            Refused("light.hall", "turn_on", body);
        }
    }

    [Fact]
    public void A_fan_takes_a_percentage_from_0_to_100()
    {
        Assert.Equal("set_percentage", Plan("fan.bedroom", "set_percentage", "{\"percentage\":50}").Call.Service);
        Assert.Equal(0, Plan("fan.bedroom", "set_percentage", "{\"percentage\":0}").Call.Data["percentage"]);
        foreach (var body in new[] { "{\"percentage\":101}", "{\"percentage\":-1}", "{\"percentage\":50.5}", "{}" })
        {
            Refused("fan.bedroom", "set_percentage", body);
        }

        Plan("fan.bedroom", "turn_on");
        Refused("fan.bedroom", "oscillate", "{\"oscillating\":true}");
    }

    [Fact]
    public void A_vacuum_cleans_only_segments_it_reports_and_only_for_its_own_integration()
    {
        foreach (var action in new[] { "start", "pause", "stop", "return_to_base", "locate" })
        {
            Assert.Equal(("vacuum", action), (Plan("vacuum.robot", action).Call.Domain, Plan("vacuum.robot", action).Call.Service));
        }

        var call = Plan("vacuum.robot", "clean_segment", "{\"segments\":[1,2]}").Call;
        Assert.Equal(("dreame_vacuum", "vacuum_clean_segment"), (call.Domain, call.Service));
        Assert.Equal(new List<int> { 1, 2 }, call.Data["segments"]);
        foreach (var body in new[] { "{\"segments\":[3]}", "{\"segments\":[1,99]}", "{\"segments\":[]}", "{\"segments\":1}", "{}", "{\"segments\":[1,1,1,1,1,1,1,1,1,1,1]}" })
        {
            Refused("vacuum.robot", "clean_segment", body);
        }
    }

    [Fact]
    public void Config_and_diagnostic_entities_are_never_controllable()
    {
        Refused("switch.robot_child_lock", "turn_on");
        Refused(HomeFixture.HeaterSensor, "turn_on");
        Assert.Empty(HomeFence.AllowedActions(Entity(HomeFixture.HeaterSensor)));
    }

    [Theory]
    [InlineData("switch.robot_child_lock", "switch", "turn_on")]
    [InlineData("switch.robot_carpet_boost", "switch", "turn_off")]
    [InlineData("button.robot_empty_dustbin", "button", "press")]
    [InlineData("select.robot_suction_level", "select", "select_option")]
    [InlineData("number.robot_volume", "number", "set_value")]
    public void Only_the_dreame_vacuum_is_controllable_every_other_entity_of_the_device_is_read_only(string id, string domain, string action)
    {
        // Control is on for every device, and the entity is a plain (non-config) one: still no action
        var state = new HaState(id, "on", null, new Dictionary<string, JsonElement>());
        var entity = new HomeEntityView(id, domain, HomeFence.DreamePlatform, "X", null, HomeFixture.Vacuum, true, state);
        Assert.Empty(HomeFence.AllowedActions(entity));

        // Through the whole fence: the directory no longer lists it, and a snapshot that did would still not allow it
        Refused(id, action);
        Refused(id, "turn_on");
        Refused(id, "turn_off");
    }

    [Fact]
    public void The_vacuum_keeps_only_its_listed_readings_and_the_live_map_of_the_many_dreame_entities()
    {
        var ids = _all.FindDevice(HomeFixture.Vacuum)!.Entities.Select(e => e.EntityId).OrderBy(x => x, StringComparer.Ordinal).ToList();
        Assert.Equal(new[] { "camera.robot_map", "sensor.robot_cleaning_progress", "sensor.robot_dust_bag_status", "vacuum.robot" }, ids);
        var map = _all.FindDevice(HomeFixture.Vacuum)!.Entities.Single(e => e.EntityId == "camera.robot_map");
        Assert.Equal(HomeDreame.MapKey, map.TranslationKey);
        Assert.Equal("dust_bag_status", _all.FindDevice(HomeFixture.Vacuum)!.Entities.Single(e => e.EntityId == "sensor.robot_dust_bag_status").TranslationKey);
        Assert.Equal("cleaning_progress", _all.FindDevice(HomeFixture.Vacuum)!.Entities.Single(e => e.EntityId == "sensor.robot_cleaning_progress").TranslationKey);
    }

    [Fact]
    public void Clean_segment_is_refused_for_a_room_of_another_floor_when_a_map_is_selected()
    {
        var f = new HomeFixture(Now);
        var raw = f.Raw();
        var attrs = new Dictionary<string, JsonElement>
        {
            ["selected_map"] = JsonSerializer.SerializeToElement("Floor 1"),
            ["rooms"] = JsonSerializer.SerializeToElement(new Dictionary<string, object>
            {
                ["Floor 1"] = new[] { new { id = 2, name = "A" }, new { id = 5, name = "B" } },
                ["Map 2"] = new[] { new { id = 1, name = "C" } }
            })
        };
        var states = raw.States.ToDictionary(s => s.Key, s => s.Key == "vacuum.robot" ? s.Value with { Attributes = attrs } : s.Value);
        var snapshot = HomeSnapshot.Build(raw with { States = states }, f.ControlEverything(), new HashSet<string>(), Now);
        Assert.Equal(new List<int> { 5, 2 }, Plan("vacuum.robot", "clean_segment", "{\"segments\":[5,2]}", snapshot).Call.Data["segments"]);
        Refused("vacuum.robot", "clean_segment", "{\"segments\":[1]}", snapshot);
        Refused("vacuum.robot", "clean_segment", "{\"segments\":[2,1]}", snapshot);
    }

    [Fact]
    public void Only_a_dreame_vacuums_own_map_camera_counts_as_the_live_map()
    {
        var device = _all.FindDevice(HomeFixture.Vacuum)!;
        Assert.True(_all.TryFindEntity("camera.robot_map", out _, out var map));
        Assert.True(HomeDreame.IsLiveMapCamera(device, map));
        Assert.False(HomeDreame.IsLiveMapCamera(device, map with { TranslationKey = "map_1" }));
        Assert.False(HomeDreame.IsLiveMapCamera(device, map with { TranslationKey = null }));
        Assert.False(HomeDreame.IsLiveMapCamera(device, map with { Platform = "generic" }));
        Assert.False(HomeDreame.IsLiveMapCamera(device, map with { SourceDeviceId = "another-device" }));

        // The vacuum is another integration's: its camera is not a Dreame map
        var other = OtherPlatformVacuum();
        Assert.True(other.TryFindEntity("camera.robot_map", out var otherDevice, out var otherMap));
        Assert.False(HomeDreame.IsLiveMapCamera(otherDevice, otherMap));
    }

    private static Dictionary<string, JsonElement> RoomAttrs(object rooms, string? selected)
    {
        var attrs = new Dictionary<string, JsonElement> { ["rooms"] = JsonSerializer.SerializeToElement(rooms) };
        if (selected != null)
        {
            attrs["selected_map"] = JsonSerializer.SerializeToElement(selected);
        }

        return attrs;
    }

    [Fact]
    public void Several_floors_without_a_matching_selected_map_give_no_rooms_because_ids_repeat_across_maps()
    {
        var floors = new Dictionary<string, object> { ["A"] = new[] { new { id = 1, name = "X" } }, ["B"] = new[] { new { id = 1, name = "Y" } } };
        Assert.Empty(HomeDreame.Rooms(RoomAttrs(floors, null)));
        Assert.Empty(HomeDreame.Rooms(RoomAttrs(floors, "Unknown")));
        Assert.Equal("Y", Assert.Single(HomeDreame.Rooms(RoomAttrs(floors, "B"))).Name);

        // One floor, or a plain list, needs no selection
        Assert.Single(HomeDreame.Rooms(RoomAttrs(new Dictionary<string, object> { ["A"] = new[] { new { id = 1, name = "X" } } }, null)));
        Assert.Single(HomeDreame.Rooms(RoomAttrs(new[] { new { id = 3, name = "Z" } }, null)));
    }

    [Fact]
    public void A_vacuum_with_several_floors_and_no_selected_map_offers_no_clean_segment()
    {
        var f = new HomeFixture(Now);
        var raw = f.Raw();
        var attrs = RoomAttrs(new Dictionary<string, object> { ["A"] = new[] { new { id = 1, name = "X" } }, ["B"] = new[] { new { id = 1, name = "Y" } } }, null);
        var states = raw.States.ToDictionary(s => s.Key, s => s.Key == "vacuum.robot" ? s.Value with { Attributes = attrs } : s.Value);
        var snapshot = HomeSnapshot.Build(raw with { States = states }, f.ControlEverything(), new HashSet<string>(), Now);
        Assert.DoesNotContain("clean_segment", HomeFence.AllowedActions(snapshot.FindDevice(HomeFixture.Vacuum)!.Entities.Single(e => e.EntityId == "vacuum.robot")));
        Refused("vacuum.robot", "clean_segment", "{\"segments\":[1]}", snapshot);
    }

    [Fact]
    public void A_room_name_loses_invisible_format_characters()
    {
        var attrs = RoomAttrs(new[] { new { id = 4, name = "Kit\u202Echen" } }, null);
        Assert.Equal("#4", Assert.Single(HomeDreame.Rooms(attrs)).Name);
    }

    [Fact]
    public void Clean_segment_refuses_a_repeated_room()
    {
        Refused("vacuum.robot", "clean_segment", "{\"segments\":[1,1]}");
        Refused("vacuum.robot", "clean_segment", "{\"segments\":[1,2,1]}");
        Assert.Equal(new List<int> { 2, 1 }, Plan("vacuum.robot", "clean_segment", "{\"segments\":[2,1]}").Call.Data["segments"]);
    }

    [Fact]
    public void A_dreame_device_is_curated_and_read_only_even_when_its_vacuum_entity_is_disabled()
    {
        var f = new HomeFixture(Now);
        var raw = f.Raw();
        var entities = raw.Entities.Select(e => e.EntityId == "vacuum.robot" ? e with { Disabled = true } : e).ToList();
        var snapshot = HomeSnapshot.Build(raw with { Entities = entities }, f.ControlEverything(), new HashSet<string>(), Now);
        var ids = snapshot.FindDevice(HomeFixture.Vacuum)!.Entities.Select(e => e.EntityId).OrderBy(x => x, StringComparer.Ordinal).ToList();
        Assert.Equal(new[] { "sensor.robot_cleaning_progress", "sensor.robot_dust_bag_status" }, ids);
        foreach (var id in new[] { "switch.robot_carpet_boost", "button.robot_empty_dustbin", "number.robot_volume" })
        {
            Refused(id, "turn_on", null, snapshot);
            Refused(id, "press", null, snapshot);
        }
    }

    [Fact]
    public void The_dangerous_dreame_services_are_not_actions_of_the_vacuum()
    {
        foreach (var action in new[] { "send_command", "set_property", "vacuum_set_property", "call_action", "vacuum_call_action", "install_voice_pack",
                     "restore_map_from_file", "vacuum_restore_map_from_file", "clean_zone", "vacuum_clean_zone", "set_fan_speed" })
        {
            Refused("vacuum.robot", action, "{}");
        }

        Assert.Equal(new[] { "start", "pause", "stop", "return_to_base", "locate", "clean_segment" }, HomeFence.AllowedActions(Entity("vacuum.robot")));
    }

    [Fact]
    public void The_vacuums_attributes_carry_the_selected_maps_rooms_flat_and_its_readings()
    {
        var attrs = new Dictionary<string, JsonElement>
        {
            ["status"] = JsonSerializer.SerializeToElement("sleeping"), ["has_error"] = JsonSerializer.SerializeToElement(false),
            ["selected_map"] = JsonSerializer.SerializeToElement("Floor 1"), ["cleaning_sequence"] = JsonSerializer.SerializeToElement(new[] { 2, 5 }),
            ["access_token"] = JsonSerializer.SerializeToElement("SECRET"), ["map_data"] = JsonSerializer.SerializeToElement(new { a = 1 }),
            ["rooms"] = JsonSerializer.SerializeToElement(new Dictionary<string, object>
            {
                ["Floor 1"] = new[] { new { id = 2, name = "Room", icon = "mdi:sofa" } }, ["Map 2"] = new[] { new { id = 1, name = "Other" } }
            })
        };
        var filtered = HomeAttributes.Filter("vacuum", "docked", attrs);
        Assert.False(filtered.ContainsKey("access_token"));
        Assert.False(filtered.ContainsKey("map_data"));
        Assert.Equal("sleeping", filtered["status"].GetString());
        Assert.Equal("Floor 1", filtered["selected_map"].GetString());
        var rooms = filtered["rooms"].EnumerateArray().ToList();
        Assert.Single(rooms);
        Assert.Equal((2, "Room", "mdi:sofa"), (rooms[0].GetProperty("id").GetInt32(), rooms[0].GetProperty("name").GetString(), rooms[0].GetProperty("icon").GetString()));
    }

    private HomeEntityView Entity(string id)
    {
        Assert.True(_all.TryFindEntity(id, out _, out var e));
        return e;
    }

    [Fact]
    public void Unknown_hidden_and_disabled_entities_are_refused()
    {
        Refused("switch.nobody_home", "turn_on");
        Refused("sensor.switcher_touch_cdde_auto_off", "turn_on");
        Refused("update.hp_printer_firmware", "turn_on");
        Refused("sun.sun", "turn_on");
        Refused("camera.porch", "turn_on");
        var f = new HomeFixture(Now);
        var hidden = HomeSnapshot.Build(f.Raw(), HomeFixture.PrefsJson(new Dictionary<string, string> { [HomeFixture.Plug] = "\"controlEnabled\":true,\"hidden\":true" }),
            new HashSet<string>(), Now);
        Refused("switch.space_heater", "turn_on", null, hidden);
    }

    [Fact]
    public void A_device_whose_control_is_not_on_is_refused()
    {
        var f = new HomeFixture(Now);
        var s = HomeSnapshot.Build(f.Raw(), HomePrefs.Empty, new HashSet<string>(), Now);
        Refused(HomeFixture.Heater, "turn_on", null, s);
        Refused(HomeFixture.SamsungMedia, "turn_on", null, s);
        var onlyLight = HomeSnapshot.Build(f.Raw(), HomeFixture.PrefsJson(new Dictionary<string, string> { [HomeFixture.Light] = "\"controlEnabled\":true" }),
            new HashSet<string>(), Now);
        Plan("light.hall", "turn_on", null, onlyLight);
        Refused("switch.space_heater", "turn_on", null, onlyLight);
    }

    public static IEnumerable<object[]> BadIds() => new[]
    {
        "", "switch", "switch.", ".water_heater", "../etc/passwd", "switch.../x", "switch%2Fwater", "switch.water%2Fheater", "%2e%2e/x",
        "Switch.water_heater", "switch.Water_Heater", "switch.water-heater", "switch.water heater", "switch.water_heater\n", "switch.water_heater ",
        "switch.water_heater/../lock.front_door", "all", "switch.*", "switch.water_heater,lock.front_door", "switch.water_heater;", "switch.é",
        "switch." + new string('a', 120), new string('a', 101) + ".x", "switch.a.b", "1switch.x"
    }.Select(i => new object[] { i });

    [Theory]
    [MemberData(nameof(BadIds))]
    public void A_malformed_entity_id_is_refused_without_a_lookup(string id)
    {
        Assert.False(HomeFence.IsValidEntityId(id));
        Refused(id, "turn_on");
    }

    [Fact]
    public void A_well_formed_id_is_valid_and_only_a_directory_entity_is_accepted()
    {
        Assert.True(HomeFence.IsValidEntityId("binary_sensor.living_room_m9plus_wan_status"));
        Assert.True(HomeFence.IsValidEntityId(HomeFixture.SamsungMedia));
        Refused("switch.well_formed_but_unknown", "turn_on");
    }

    [Fact]
    public void Actions_are_listed_per_entity_from_what_it_supports()
    {
        Assert.Equal(new[] { "turn_on", "turn_off", "turn_on_with_timer" }, Entity(HomeFixture.Heater).Let(HomeFence.AllowedActions));
        Assert.Equal(new[] { "turn_on", "turn_off", "send_command" }, Entity(HomeFixture.SamsungRemote).Let(HomeFence.AllowedActions));
        Assert.Equal(new[] { "turn_on", "turn_off", "volume_set", "volume_mute", "select_source", "media_play_pause", "media_next_track", "media_previous_track" },
            Entity(HomeFixture.SamsungMedia).Let(HomeFence.AllowedActions));
        Assert.Empty(HomeFence.AllowedActions(Entity("lock.front_door")));
        Assert.Empty(HomeFence.AllowedActions(Entity("sensor.hp_color_laserjet_black_cartridge")));
        Assert.Equal(new[] { "turn_on", "turn_off", "set_hvac_mode", "set_temperature" }, Entity("climate.ac").Let(HomeFence.AllowedActions));
    }

    [Fact]
    public void One_action_per_entity_per_two_seconds()
    {
        var clock = new TestClock(Now);
        var fence = new HomeFence(clock, NullLogger<HomeFence>.Instance);
        fence.TakeSlot("switch.a");
        Assert.Throws<HomeRateLimitedException>(() => fence.TakeSlot("switch.a"));
        fence.TakeSlot("switch.b");
        clock.Advance(TimeSpan.FromSeconds(1.9));
        Assert.Throws<HomeRateLimitedException>(() => fence.TakeSlot("switch.a"));
        clock.Advance(TimeSpan.FromSeconds(0.2));
        fence.TakeSlot("switch.a");
        Assert.Throws<HomeRateLimitedException>(() => fence.TakeSlot("switch.a"));
    }

    [Fact]
    public async Task Racing_callers_get_exactly_one_slot()
    {
        var fence = new HomeFence(new TestClock(Now), NullLogger<HomeFence>.Instance);
        var results = await Task.WhenAll(Enumerable.Range(0, 50).Select(_ => Task.Run(() =>
        {
            try
            {
                fence.TakeSlot("switch.race");
                return true;
            }
            catch (HomeRateLimitedException)
            {
                return false;
            }
        })));
        Assert.Equal(1, results.Count(r => r));
    }

    [Fact]
    public void A_refused_request_does_not_write_caller_text_to_the_log()
    {
        var logs = new CapturingLoggerProvider();
        using var factory = LoggerFactory.Create(b => b.AddProvider(logs));
        var fence = new HomeFence(new TestClock(Now), factory.CreateLogger<HomeFence>());
        Assert.Throws<HomeInvalidInputException>(() => fence.Plan(_all, "x\nFORGED LOG LINE", "turn_on\r\nforged", null));
        Assert.DoesNotContain(logs.Events, e => e.Contains("FORGED") || e.Contains("forged"));
        Assert.Contains(logs.Events, e => e.Contains("(malformed)"));
    }
}

internal static class HomeTestExtensions
{
    public static TResult Let<T, TResult>(this T value, Func<T, TResult> f) => f(value);
}
