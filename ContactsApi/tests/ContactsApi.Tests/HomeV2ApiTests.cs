using System.Net;
using System.Text;
using System.Text.Json;
using ContactsApi.Infrastructure.Home;
using ContactsApi.WebApi.Services;
using Microsoft.Extensions.DependencyInjection;

namespace ContactsApi.Tests;

/// <summary>The Owner's choices document: only what the schema names gets in (AD-59 rule 1)</summary>
public class HomePrefsTests
{
    private static JsonElement Json(string text)
    {
        using var doc = JsonDocument.Parse(text);
        return doc.RootElement.Clone();
    }

    private static string Entry(string body) => "{\"version\":1,\"devices\":{\"dev-light-0001\":{" + body + "}}}";

    [Fact]
    public void A_full_document_is_read_and_stored_in_canonical_form()
    {
        var prefs = HomePrefs.Parse(Json(Entry("\"name\":\" Lamp \",\"room\":\"Hall\",\"hidden\":false,\"order\":3,\"controlEnabled\":true,\"mergeGroup\":\"lamps_1\"")));
        var p = prefs.Devices["dev-light-0001"];
        Assert.Equal(("Lamp", "Hall", false, 3, true, "lamps_1"), (p.Name, p.Room, p.Hidden, p.Order, p.ControlEnabled, p.MergeGroup));
        var stored = prefs.ToJson();
        Assert.Equal(1, stored.GetProperty("version").GetInt32());
        Assert.Equal("Lamp", stored.GetProperty("devices").GetProperty("dev-light-0001").GetProperty("name").GetString());
        Assert.Equal(p, HomePrefs.Parse(stored).Devices["dev-light-0001"]);
    }

    [Fact]
    public void An_empty_document_and_no_devices_are_fine_and_a_null_text_clears_the_choice()
    {
        Assert.Empty(HomePrefs.Parse(Json("{}")).Devices);
        Assert.Empty(HomePrefs.Empty.Devices);
        Assert.Null(HomePrefs.Parse(Json(Entry("\"name\":null"))).Devices["dev-light-0001"].Name);
        Assert.Equal(JsonValueKind.Object, HomePrefs.Empty.ToJson().GetProperty("devices").ValueKind);
    }

    [Theory]
    [InlineData("[]")]
    [InlineData("\"x\"")]
    [InlineData("{\"version\":2}")]
    [InlineData("{\"version\":\"1\"}")]
    [InlineData("{\"extra\":1}")]
    [InlineData("{\"devices\":[]}")]
    [InlineData("{\"devices\":{\"../etc\":{}}}")]
    [InlineData("{\"devices\":{\"short\":{}}}")]
    [InlineData("{\"devices\":{\"dev light 0001\":{}}}")]
    [InlineData("{\"devices\":{\"dev-light-0001\":[]}}")]
    [InlineData("{\"devices\":{\"dev-light-0001\":{},\"dev-light-0001\":{}}}")]
    [InlineData("{\"devices\":{},\"devices\":{}}")]
    public void A_document_outside_the_schema_is_refused(string json) =>
        Assert.Throws<HomeInvalidInputException>(() => HomePrefs.Parse(Json(json)));

    [Theory]
    [InlineData("\"name\":\"\"")]
    [InlineData("\"name\":\"   \"")]
    [InlineData("\"name\":5")]
    [InlineData("\"name\":\"a\\nb\"")]
    [InlineData("\"name\":\"a\\u0000b\"")]
    [InlineData("\"room\":\"\"")]
    [InlineData("\"hidden\":\"true\"")]
    [InlineData("\"hidden\":1")]
    [InlineData("\"controlEnabled\":\"yes\"")]
    [InlineData("\"controlEnabled\":null")]
    [InlineData("\"order\":-1")]
    [InlineData("\"order\":10001")]
    [InlineData("\"order\":1.5")]
    [InlineData("\"order\":\"1\"")]
    [InlineData("\"mergeGroup\":\"Upper\"")]
    [InlineData("\"mergeGroup\":\"has space\"")]
    [InlineData("\"mergeGroup\":\"\"")]
    [InlineData("\"mergeGroup\":5")]
    [InlineData("\"entityId\":\"lock.front_door\"")]
    [InlineData("\"allowed\":[\"unlock\"]")]
    [InlineData("\"name\":\"a\",\"name\":\"b\"")]
    public void A_bad_value_or_unknown_field_in_a_device_entry_is_refused(string body) =>
        Assert.Throws<HomeInvalidInputException>(() => HomePrefs.Parse(Json(Entry(body))));

    [Fact]
    public void Lengths_are_capped()
    {
        HomePrefs.Parse(Json(Entry("\"name\":\"" + new string('n', HomePrefs.MaxNameLength) + "\",\"room\":\"" + new string('r', HomePrefs.MaxRoomLength) + "\"")));
        Assert.Throws<HomeInvalidInputException>(() => HomePrefs.Parse(Json(Entry("\"name\":\"" + new string('n', HomePrefs.MaxNameLength + 1) + "\""))));
        Assert.Throws<HomeInvalidInputException>(() => HomePrefs.Parse(Json(Entry("\"room\":\"" + new string('r', HomePrefs.MaxRoomLength + 1) + "\""))));
        Assert.Throws<HomeInvalidInputException>(() => HomePrefs.Parse(Json(Entry("\"mergeGroup\":\"" + new string('g', 41) + "\""))));
    }

    [Fact]
    public void The_number_of_devices_is_capped_and_a_full_document_fits_the_settings_limit()
    {
        string Doc(int n) => "{\"devices\":{" + string.Join(",", Enumerable.Range(0, n).Select(i =>
            $"\"{i:D8}\":{{\"name\":\"{new string('n', 80)}\",\"room\":\"{new string('r', 60)}\",\"hidden\":true,\"order\":10000,\"controlEnabled\":true,\"mergeGroup\":\"{new string('g', 40)}\"}}")) + "}}";
        var full = HomePrefs.Parse(Json(Doc(HomePrefs.MaxDevices)));
        Assert.True(Encoding.UTF8.GetByteCount(full.ToJson().GetRawText()) < ContactsApi.Infrastructure.Atlas.OwnerSettingsService.MaxBytes);
        Assert.Throws<HomeInvalidInputException>(() => HomePrefs.Parse(Json(Doc(HomePrefs.MaxDevices + 1))));
    }

    [Fact]
    public void Home_and_home_shortcuts_are_internal_settings_kinds()
    {
        Assert.DoesNotContain(HomeNetworkPrefs.Kind, ContactsApi.Infrastructure.Atlas.OwnerSettingsService.Kinds);
        Assert.Contains(HomeNetworkPrefs.Kind, ContactsApi.Infrastructure.Atlas.OwnerSettingsService.InternalKinds);
        Assert.DoesNotContain("home", ContactsApi.Infrastructure.Atlas.OwnerSettingsService.Kinds);
        Assert.DoesNotContain("home-shortcuts", ContactsApi.Infrastructure.Atlas.OwnerSettingsService.Kinds);
        Assert.Contains("home", ContactsApi.Infrastructure.Atlas.OwnerSettingsService.InternalKinds);
        Assert.Contains("home-shortcuts", ContactsApi.Infrastructure.Atlas.OwnerSettingsService.InternalKinds);
    }
}

/// <summary>Which entity_picture values may be fetched (the SSRF boundary of the artwork endpoint)</summary>
public class HomeImagePathTests
{
    [Theory]
    [InlineData("/api/media_player_proxy/media_player.tv?token=abc123&cache=7")]
    [InlineData("/api/media_player_proxy/media_player.tv")]
    [InlineData("/api/camera_proxy/camera.robot_map?token=abc")]
    [InlineData("/api/image_proxy/image.map?token=abc&time=5")]
    public void Home_Assistants_own_proxy_paths_are_allowed(string path) => Assert.True(HomeImagePath.IsAllowed(path));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("http://evil.example/a.png")]
    [InlineData("https://evil.example/api/media_player_proxy/media_player.tv")]
    [InlineData("//evil.example/api/media_player_proxy/media_player.tv")]
    [InlineData("/\\evil.example/a.png")]
    [InlineData("\\api\\media_player_proxy\\media_player.tv")]
    [InlineData("api/media_player_proxy/media_player.tv")]
    [InlineData("/api/media_player_proxy/../config")]
    [InlineData("/api/media_player_proxy/media_player.tv/../../config")]
    [InlineData("/api/media_player_proxy/%2e%2e/config")]
    [InlineData("/api/media_player_proxy/media_player.tv%2f..")]
    [InlineData("/api/media_player_proxy/media_player.tv?token=a%20b")]
    [InlineData("/api/media_player_proxy/media_player.tv#frag")]
    [InlineData("/api/media_player_proxy/media_player.tv?token=a\nb")]
    [InlineData("/api/media_player_proxy/media_player.tv\n")]
    [InlineData("/api/media_player_proxy/Media_Player.tv")]
    [InlineData("/api/media_player_proxy/")]
    [InlineData("/api/config")]
    [InlineData("/api/states/lock.front_door")]
    [InlineData("/api/hassio/ingress")]
    [InlineData("/local/x.png")]
    [InlineData("/api/media_player_proxy_evil/media_player.tv")]
    [InlineData("javascript:alert(1)")]
    [InlineData("data:image/png;base64,AAAA")]
    public void Anything_else_is_refused(string? path) => Assert.False(HomeImagePath.IsAllowed(path));

    [Fact]
    public void The_path_must_be_for_the_entity_asked_about()
    {
        Assert.Equal("/api/media_player_proxy/media_player.tv?token=a", HomeImagePath.For("media_player.tv", "/api/media_player_proxy/media_player.tv?token=a"));
        Assert.Equal("/api/camera_proxy/camera.x", HomeImagePath.For("camera.x", "/api/camera_proxy/camera.x"));
        Assert.Null(HomeImagePath.For("media_player.other", "/api/media_player_proxy/media_player.tv?token=a"));
        Assert.Null(HomeImagePath.For("media_player.tv", "/api/camera_proxy/camera.robot_map"));
        Assert.Null(HomeImagePath.For("media_player.tv", "http://evil.example/x.png"));
        Assert.Null(HomeImagePath.For("media_player.tv", null));
    }
}

/// <summary>The directory's short cache and single refresh</summary>
public class HomeDirectoryTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 6, 12, 0, 0, TimeSpan.Zero);

    private static (HomeDirectory Directory, FakeSocketFactory Sockets, TestClock Clock) Make(int cacheSeconds = 10)
    {
        var sockets = FakeSocketFactory.From(new HomeFixture(Now));
        var clock = new TestClock(Now);
        var options = new HomeOptions { DirectoryCacheSeconds = cacheSeconds, SocketCommandTimeoutSeconds = 5 };
        return (new HomeDirectory(sockets, options, clock, Microsoft.Extensions.Logging.Abstractions.NullLogger<HomeDirectory>.Instance), sockets, clock);
    }

    [Fact]
    public async Task It_reads_the_four_registries_once_and_reuses_them_for_ten_seconds()
    {
        var (dir, sockets, clock) = Make();
        var first = await dir.GetAsync(false, default);
        Assert.Equal(4, sockets.Commands);
        Assert.Contains(first.Devices, d => d.Id == HomeFixture.Switcher);
        Assert.Contains(first.Entities, e => e.EntityId == HomeFixture.Heater && e.Platform == "switcher_kis");
        Assert.Equal("Living room", first.Areas["living_room"]);
        Assert.Equal("on", first.States[HomeFixture.Heater].State);

        clock.Advance(TimeSpan.FromSeconds(9));
        Assert.Same(first, await dir.GetAsync(false, default));
        Assert.Equal(1, sockets.Connections);

        clock.Advance(TimeSpan.FromSeconds(2));
        Assert.NotSame(first, await dir.GetAsync(false, default));
        Assert.Equal(2, sockets.Connections);
    }

    [Fact]
    public async Task Concurrent_callers_share_one_refresh_and_fresh_forces_a_new_one()
    {
        var (dir, sockets, _) = Make();
        sockets.Delay = TimeSpan.FromMilliseconds(150);
        var all = await Task.WhenAll(Enumerable.Range(0, 20).Select(_ => dir.GetAsync(false, default)));
        Assert.Equal(1, sockets.Connections);
        Assert.All(all, a => Assert.Same(all[0], a));

        sockets.Delay = TimeSpan.Zero;
        var fresh = await dir.GetAsync(true, default);
        Assert.Equal(2, sockets.Connections);
        Assert.NotSame(all[0], fresh);
        Assert.Same(fresh, await dir.GetAsync(false, default));
    }

    [Fact]
    public async Task A_failed_read_is_not_cached_and_a_caller_who_cancels_does_not_cancel_the_refresh()
    {
        var (dir, sockets, _) = Make();
        sockets.FailWith = new HomeUnavailableException("down");
        await Assert.ThrowsAsync<HomeUnavailableException>(() => dir.GetAsync(false, default));
        sockets.FailWith = null;
        Assert.NotNull(await dir.GetAsync(false, default));
        Assert.Equal(2, sockets.Connections);

        var (dir2, sockets2, _) = Make();
        sockets2.Delay = TimeSpan.FromMilliseconds(200);
        using var cts = new CancellationTokenSource(TimeSpan.FromMilliseconds(20));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => dir2.GetAsync(false, cts.Token));
        await Task.Delay(400);
        await dir2.GetAsync(false, default);
        Assert.Equal(1, sockets2.Connections);
    }
}

/// <summary>The v2 endpoints: admin gate first, the contract shapes, the fence in front of Home Assistant</summary>
public class HomeV2EndpointTests
{
    private const string Admin = "admin@example.com";
    private const string Family = "family@example.com";

    private sealed record Rig(SecurityTestHost Host, FakeHomeAssistant Ha, FakeSocketFactory Sockets, FakePrefsStore Prefs) : IAsyncDisposable
    {
        public ValueTask DisposeAsync() => Host.DisposeAsync();

        public int ServiceCalls => Ha.Requests.Count(r => r.PathAndQuery.StartsWith("/api/services/", StringComparison.Ordinal));
    }

    private static async Task<Rig> StartAsync(bool enabled = true, bool signInAdmin = true, bool signIn = true)
    {
        var fixture = new HomeFixture(DateTimeOffset.UtcNow);
        var ha = new FakeHomeAssistant();
        ha.States[HomeFixture.Heater] = FakeHomeAssistant.State(HomeFixture.Heater, "on", DateTimeOffset.UtcNow.AddMinutes(-30).ToString("o"));
        ha.States[HomeFixture.SamsungMedia] = FakeHomeAssistant.State(HomeFixture.SamsungMedia, "playing", "2026-12-06T09:00:00+00:00",
            "{\"entity_picture\":\"/api/media_player_proxy/" + HomeFixture.SamsungMedia + "?token=SECRETTOKEN&cache=7\"}");
        var sockets = FakeSocketFactory.From(fixture);
        var prefs = new FakePrefsStore();
        var config = new Dictionary<string, string?>
        {
            ["Echo:AdminEmails"] = Admin,
            ["Home:Enabled"] = enabled ? "true" : "false",
            ["Home:AccessToken"] = FakeHomeAssistant.Token,
            ["Home:Devices:0:Id"] = "water-heater",
            ["Home:Devices:0:EntityId"] = HomeFixture.Heater,
            ["Home:Devices:0:Room"] = "Bathroom",
            ["Home:Devices:0:Label"] = "Water heater",
            ["Home:Devices:0:Kind"] = "switch",
            ["Home:Devices:0:AutoOffMinutes"] = "90"
        };
        var host = await SecurityTestHost.StartAsync($"{Admin}; {Family}", config: config, services: s =>
        {
            s.AddHttpClient<HomeAssistantClient>().ConfigurePrimaryHttpMessageHandler(() => ha);
            s.AddSingleton<IHomeAssistantSocketFactory>(sockets);
            s.AddSingleton<IHomePrefsStore>(prefs);
            s.AddSingleton(new AtlasReadiness { Configured = true, Ready = true });
        });
        if (signIn)
        {
            var email = signInAdmin ? Admin : Family;
            Assert.Equal(HttpStatusCode.Redirect, (await host.SignInAsync(subject: "sub-" + email, email: email)).StatusCode);
        }

        return new Rig(host, ha, sockets, prefs);
    }

    private static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    private static async Task<JsonElement> DataAsync(HttpResponseMessage response)
    {
        var text = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(text);
        Assert.True(doc.RootElement.GetProperty("success").GetBoolean(), text);
        return doc.RootElement.GetProperty("data").Clone();
    }

    private static async Task<string> ErrorCodeAsync(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.False(doc.RootElement.GetProperty("success").GetBoolean());
        return doc.RootElement.GetProperty("error").GetProperty("code").GetString()!;
    }

    private static JsonElement DeviceOf(JsonElement state, string entityId) =>
        state.GetProperty("devices").EnumerateArray().Single(d => d.GetProperty("entities").EnumerateArray().Any(e => e.GetProperty("entityId").GetString() == entityId));

    private static JsonElement EntityOf(JsonElement device, string entityId) =>
        device.GetProperty("entities").EnumerateArray().Single(e => e.GetProperty("entityId").GetString() == entityId);

    [Fact]
    public async Task State_lists_rooms_devices_entities_actions_and_the_whole_home_without_leaking_tokens()
    {
        await using var rig = await StartAsync();
        var res = await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/state", appHeaders: false);
        var raw = await res.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        foreach (var secret in new[] { "SECRETTOKEN", "access_token", "LOCKSECRET", "WEATHERSECRET", "MAPTOKEN", "PORCH", "token=", FakeHomeAssistant.Token })
        {
            Assert.DoesNotContain(secret, raw);
        }

        using var doc = JsonDocument.Parse(raw);
        var data = doc.RootElement.GetProperty("data");
        var heater = DeviceOf(data, HomeFixture.Heater);
        Assert.True(heater.GetProperty("controlEnabled").GetBoolean());
        Assert.Equal("switch", heater.GetProperty("kind").GetString());
        Assert.Equal("Bathroom", heater.GetProperty("room").GetString());
        Assert.Equal(HomeFixture.Heater, heater.GetProperty("primaryEntityId").GetString());
        Assert.Equal(new[] { "turn_on", "turn_off", "turn_on_with_timer" },
            EntityOf(heater, HomeFixture.Heater).GetProperty("actions").EnumerateArray().Select(a => a.GetString()).ToArray());
        Assert.InRange(heater.GetProperty("autoOff").GetProperty("secondsLeft").GetInt64(), 3500, 3600);
        Assert.True(EntityOf(heater, HomeFixture.HeaterSensor).GetProperty("readOnly").GetBoolean());
        Assert.Equal("diagnostic", EntityOf(heater, HomeFixture.HeaterSensor).GetProperty("category").GetString());

        var tv = DeviceOf(data, HomeFixture.SamsungMedia);
        Assert.False(tv.GetProperty("controlEnabled").GetBoolean());
        var media = EntityOf(tv, HomeFixture.SamsungMedia);
        Assert.True(media.GetProperty("readOnly").GetBoolean());
        Assert.Equal(0, media.GetProperty("actions").GetArrayLength());
        Assert.Equal($"/api/home/v2/entities/{HomeFixture.SamsungMedia}/image", media.GetProperty("picture").GetString());
        Assert.Equal(0.3, media.GetProperty("attributes").GetProperty("volume_level").GetDouble());
        Assert.False(media.GetProperty("attributes").TryGetProperty("entity_picture", out _));

        Assert.Equal("sunny", data.GetProperty("home").GetProperty("weather").GetProperty("condition").GetString());
        Assert.True(data.GetProperty("home").GetProperty("internet").GetProperty("online").GetBoolean());
        Assert.Contains(data.GetProperty("rooms").EnumerateArray(), r => r.GetProperty("name").GetString() == "Living room");
        Assert.Equal(0, data.GetProperty("hiddenDevices").GetArrayLength());
        Assert.Empty(rig.Ha.Requests);
    }

    [Fact]
    public async Task Hidden_devices_are_listed_only_when_asked_for_and_a_bad_flag_is_400()
    {
        await using var rig = await StartAsync();
        var put = await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs", content: Body($"{{\"devices\":{{\"{HomeFixture.Ac}\":{{\"hidden\":true}}}}}}"));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);

        var plain = await DataAsync(await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/state", appHeaders: false));
        Assert.Equal(0, plain.GetProperty("hiddenDevices").GetArrayLength());
        Assert.DoesNotContain(plain.GetProperty("devices").EnumerateArray(), d => d.GetProperty("sourceDeviceIds").EnumerateArray().Any(i => i.GetString() == HomeFixture.Ac));

        var withHidden = await DataAsync(await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/state?includeHidden=true", appHeaders: false));
        Assert.Equal(1, withHidden.GetProperty("hiddenDevices").GetArrayLength());
        Assert.True(withHidden.GetProperty("hiddenDevices")[0].GetProperty("hidden").GetBoolean());

        var bad = await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/state?includeHidden=maybe", appHeaders: false);
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(bad));
    }

    [Fact]
    public async Task An_action_on_a_device_the_old_catalog_listed_works_and_calls_one_service_on_one_entity()
    {
        await using var rig = await StartAsync();
        var res = await rig.Host.SendAsync(HttpMethod.Post, $"/api/home/v2/entities/{HomeFixture.Heater}/actions/turn_on");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var device = await DataAsync(res);
        Assert.Equal(HomeFixture.Heater, device.GetProperty("primaryEntityId").GetString());
        var call = Assert.Single(rig.Ha.Requests, r => r.PathAndQuery.StartsWith("/api/services/", StringComparison.Ordinal));
        Assert.Equal("/api/services/switch/turn_on", call.PathAndQuery);
        Assert.Equal("{\"entity_id\":\"switch.water_heater\"}", call.Body);
        Assert.Equal("Bearer " + FakeHomeAssistant.Token, call.Authorization);
    }

    [Fact]
    public async Task An_action_that_ran_is_200_even_when_the_device_cannot_be_re_read()
    {
        await using var rig = await StartAsync();
        rig.Sockets.FailAfter = 1;
        var res = await rig.Host.SendAsync(HttpMethod.Post, $"/api/home/v2/entities/{HomeFixture.Heater}/actions/turn_off");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal(1, rig.ServiceCalls);
    }

    [Fact]
    public async Task The_heater_timer_is_capped_at_90_minutes_and_calls_the_switcher_service()
    {
        await using var rig = await StartAsync();
        var over = await rig.Host.SendAsync(HttpMethod.Post, $"/api/home/v2/entities/{HomeFixture.Heater}/actions/turn_on_with_timer", content: Body("{\"minutes\":91}"));
        Assert.Equal(HttpStatusCode.BadRequest, over.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(over));
        Assert.Equal(0, rig.ServiceCalls);

        var ok = await rig.Host.SendAsync(HttpMethod.Post, $"/api/home/v2/entities/{HomeFixture.Heater}/actions/turn_on_with_timer", content: Body("{\"minutes\":90}"));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        var call = Assert.Single(rig.Ha.Requests, r => r.PathAndQuery.StartsWith("/api/services/", StringComparison.Ordinal));
        Assert.Equal("/api/services/switcher_kis/turn_on_with_timer", call.PathAndQuery);
        Assert.Equal("{\"entity_id\":\"switch.water_heater\",\"timer_minutes\":90}", call.Body);
    }

    [Fact]
    public async Task A_new_device_is_read_only_until_the_owner_turns_control_on()
    {
        await using var rig = await StartAsync();
        var url = $"/api/home/v2/entities/{HomeFixture.SamsungMedia}/actions/volume_set";
        var before = await rig.Host.SendAsync(HttpMethod.Post, url, content: Body("{\"volume\":0.5}"));
        Assert.Equal(HttpStatusCode.BadRequest, before.StatusCode);
        Assert.Equal(0, rig.ServiceCalls);

        var put = await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs", content: Body($"{{\"devices\":{{\"{HomeFixture.SamsungTv}\":{{\"controlEnabled\":true}}}}}}"));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        var after = await rig.Host.SendAsync(HttpMethod.Post, url, content: Body("{\"volume\":0.5}"));
        Assert.Equal(HttpStatusCode.OK, after.StatusCode);
        var call = Assert.Single(rig.Ha.Requests, r => r.PathAndQuery.StartsWith("/api/services/", StringComparison.Ordinal));
        Assert.Equal("/api/services/media_player/volume_set", call.PathAndQuery);
        Assert.Equal("{\"entity_id\":\"" + HomeFixture.SamsungMedia + "\",\"volume_level\":0.5}", call.Body);
    }

    [Theory]
    [InlineData("lock.front_door", "unlock", "")]
    [InlineData("alarm_control_panel.home", "alarm_disarm", "")]
    [InlineData("cover.gate", "open_cover", "")]
    [InlineData("script.goodnight", "turn_on", "")]
    [InlineData("switch.space_heater", "toggle", "")]
    [InlineData("switch.space_heater", "turn_on", "{\"entity_id\":\"all\"}")]
    [InlineData("switch.nobody_home", "turn_on", "")]
    [InlineData("switch.water_heater", "set_auto_off", "{\"minutes\":5}")]
    [InlineData("sensor.hp_color_laserjet_black_cartridge", "turn_on", "")]
    public async Task Whatever_the_fence_refuses_is_400_and_never_reaches_Home_Assistant(string entity, string action, string body)
    {
        await using var rig = await StartAsync();
        await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs", content: Body(
            "{\"devices\":{" + string.Join(",", new HomeFixture(DateTimeOffset.UtcNow).DeviceIds.Select(d => $"\"{d}\":{{\"controlEnabled\":true}}")) + "}}"));
        var res = await rig.Host.SendAsync(HttpMethod.Post, $"/api/home/v2/entities/{entity}/actions/{action}", content: body.Length == 0 ? null : Body(body));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(res));
        Assert.Equal(0, rig.ServiceCalls);
    }

    [Theory]
    [InlineData("Switch.Water_Heater")]
    [InlineData("switch.water%2Fheater")]
    [InlineData("switch.water_heater%2F..%2Flock.front_door")]
    [InlineData("%2e%2e%2fconfig")]
    [InlineData("switch.water_heater%0a")]
    [InlineData("switch.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")]
    public async Task A_malformed_entity_id_in_the_url_never_reaches_Home_Assistant(string id)
    {
        await using var rig = await StartAsync();
        var res = await rig.Host.SendAsync(HttpMethod.Post, $"/api/home/v2/entities/{id}/actions/turn_on");
        Assert.Contains(res.StatusCode, new[] { HttpStatusCode.BadRequest, HttpStatusCode.NotFound });
        Assert.Equal(0, rig.ServiceCalls);
        Assert.Empty(rig.Ha.Requests);
    }

    [Fact]
    public async Task One_action_per_entity_per_two_seconds_is_429_with_a_retry_hint()
    {
        await using var rig = await StartAsync();
        var url = $"/api/home/v2/entities/{HomeFixture.Heater}/actions/turn_off";
        Assert.Equal(HttpStatusCode.OK, (await rig.Host.SendAsync(HttpMethod.Post, url)).StatusCode);
        var second = await rig.Host.SendAsync(HttpMethod.Post, url);
        Assert.Equal(HttpStatusCode.TooManyRequests, second.StatusCode);
        Assert.Equal("RATE_LIMITED", await ErrorCodeAsync(second));
        Assert.Equal("2", second.Headers.RetryAfter!.Delta!.Value.TotalSeconds.ToString());
        Assert.Equal(1, rig.ServiceCalls);

        rig.Host.Clock.Advance(TimeSpan.FromSeconds(3));
        Assert.Equal(HttpStatusCode.OK, (await rig.Host.SendAsync(HttpMethod.Post, url)).StatusCode);
        Assert.Equal(2, rig.ServiceCalls);
    }

    [Fact]
    public async Task Home_Assistant_failing_a_service_call_is_502_and_a_dead_socket_is_503()
    {
        await using var rig = await StartAsync();
        rig.Ha.FailWith = HttpStatusCode.InternalServerError;
        var failed = await rig.Host.SendAsync(HttpMethod.Post, $"/api/home/v2/entities/{HomeFixture.Heater}/actions/turn_on");
        Assert.Equal(HttpStatusCode.BadGateway, failed.StatusCode);
        Assert.Equal("HOME_UPSTREAM_ERROR", await ErrorCodeAsync(failed));

        await using var down = await StartAsync();
        down.Sockets.FailWith = new HomeUnavailableException("down");
        var state = await down.Host.SendAsync(HttpMethod.Get, "/api/home/v2/state", appHeaders: false);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, state.StatusCode);
        Assert.Equal("HOME_UNAVAILABLE", await ErrorCodeAsync(state));
    }

    [Fact]
    public async Task Prefs_are_validated_stored_and_applied_to_the_state()
    {
        await using var rig = await StartAsync();
        var empty = await DataAsync(await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/prefs", appHeaders: false));
        Assert.Equal(0, empty.GetProperty("devices").EnumerateObject().Count());

        var doc = $"{{\"version\":1,\"devices\":{{\"{HomeFixture.Light}\":{{\"name\":\"Lamp\",\"room\":\"Study\",\"order\":0}}}}}}";
        var saved = await DataAsync(await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs", content: Body(doc)));
        Assert.Equal("Lamp", saved.GetProperty("devices").GetProperty(HomeFixture.Light).GetProperty("name").GetString());
        var again = await DataAsync(await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/prefs", appHeaders: false));
        Assert.Equal("Study", again.GetProperty("devices").GetProperty(HomeFixture.Light).GetProperty("room").GetString());

        var state = await DataAsync(await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/state", appHeaders: false));
        var lamp = DeviceOf(state, "light.hall");
        Assert.Equal(("Lamp", "Study"), (lamp.GetProperty("name").GetString(), lamp.GetProperty("room").GetString()));
        Assert.False(lamp.GetProperty("controlEnabled").GetBoolean());
    }

    [Theory]
    [InlineData("{ malformed")]
    [InlineData("[]")]
    [InlineData("{\"devices\":{\"../x\":{}}}")]
    [InlineData("{\"devices\":{\"dev-light\":{\"entityId\":\"lock.front_door\"}}}")]
    [InlineData("{\"devices\":{\"dev-light-0001\":{\"name\":5}}}")]
    [InlineData("{\"surprise\":true}")]
    public async Task A_prefs_document_outside_the_schema_is_400_and_nothing_is_stored(string body)
    {
        await using var rig = await StartAsync();
        var res = await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs", content: Body(body));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(res));
        Assert.Empty(rig.Prefs.Stored);
    }

    [Fact]
    public async Task A_prefs_document_naming_a_device_that_is_not_in_the_registry_is_400_and_nothing_is_stored()
    {
        await using var rig = await StartAsync();
        var res = await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs",
            content: Body($"{{\"devices\":{{\"{HomeFixture.Light}\":{{\"hidden\":true}},\"dev-made-up-by-the-browser\":{{\"name\":\"x\"}}}}}}"));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(res));
        Assert.Empty(rig.Prefs.Stored);
    }

    [Fact]
    public async Task A_device_already_in_the_stored_choices_may_stay_after_it_left_the_registry()
    {
        await using var rig = await StartAsync();
        const string gone = "dev-removed-from-home-assistant";
        rig.Prefs.Stored["sub-" + Admin] = HomeFixture.PrefsJson(new Dictionary<string, string> { [gone] = "\"name\":\"Old lamp\"" });
        var keep = await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs",
            content: Body($"{{\"devices\":{{\"{gone}\":{{\"name\":\"Old lamp\"}},\"{HomeFixture.Light}\":{{\"hidden\":true}}}}}}"));
        Assert.Equal(HttpStatusCode.OK, keep.StatusCode);
        var drop = await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs", content: Body("{\"devices\":{}}"));
        Assert.Equal(HttpStatusCode.OK, drop.StatusCode);
        var readd = await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs", content: Body($"{{\"devices\":{{\"{gone}\":{{\"name\":\"x\"}}}}}}"));
        Assert.Equal(HttpStatusCode.BadRequest, readd.StatusCode);
    }

    [Fact]
    public async Task Hidden_devices_are_listed_read_only_with_no_actions()
    {
        await using var rig = await StartAsync();
        Assert.Equal(HttpStatusCode.OK, (await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs",
            content: Body($"{{\"devices\":{{\"{HomeFixture.Switcher}\":{{\"hidden\":true,\"controlEnabled\":true}}}}}}"))).StatusCode);
        var state = await DataAsync(await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/state?includeHidden=true", appHeaders: false));
        var hidden = state.GetProperty("hiddenDevices").EnumerateArray().Single(d => d.GetProperty("id").GetString() == HomeFixture.Switcher);
        Assert.True(hidden.GetProperty("hidden").GetBoolean());
        Assert.All(hidden.GetProperty("entities").EnumerateArray(), e =>
        {
            Assert.True(e.GetProperty("readOnly").GetBoolean());
            Assert.Empty(e.GetProperty("actions").EnumerateArray());
        });
    }

    [Fact]
    public async Task A_missing_wrong_typed_or_oversized_prefs_body_is_400()
    {
        await using var rig = await StartAsync();
        var none = await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs");
        Assert.Equal(HttpStatusCode.BadRequest, none.StatusCode);
        var text = await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs", content: new StringContent("{}", Encoding.UTF8, "text/plain"));
        Assert.Equal(HttpStatusCode.BadRequest, text.StatusCode);
        var big = await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs", content: Body("{\"pad\":\"" + new string('x', 70 * 1024) + "\"}"));
        Assert.Equal(HttpStatusCode.BadRequest, big.StatusCode);
        Assert.Empty(rig.Prefs.Stored);
    }

    [Theory]
    [InlineData("GET", "home")]
    [InlineData("PUT", "home")]
    [InlineData("DELETE", "home")]
    [InlineData("GET", "home-shortcuts")]
    [InlineData("PUT", "home-shortcuts")]
    [InlineData("DELETE", "home-shortcuts")]
    public async Task The_generic_settings_endpoint_refuses_the_home_kinds(string method, string kind)
    {
        await using var rig = await StartAsync();
        var res = await rig.Host.SendAsync(new HttpMethod(method), "/api/settings/" + kind, appHeaders: method != "GET",
            content: method == "PUT" ? Body("{\"devices\":{\"dev-light-0001\":{\"controlEnabled\":true}}}") : null);
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(res));
    }

    [Fact]
    public async Task History_returns_a_series_for_a_visible_entity_up_to_48_hours()
    {
        await using var rig = await StartAsync();
        rig.Ha.History = "[[{\"entity_id\":\"sensor.second_floor_switcher_touch_cdde_power\",\"state\":\"0\",\"last_changed\":\"2026-12-06T06:00:00+00:00\"},"
            + "{\"state\":\"2400\",\"last_changed\":\"2026-12-06T07:00:00+00:00\"},{\"state\":\"unavailable\",\"last_changed\":\"2026-12-06T07:35:00+00:00\"}]]";
        var res = await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/history/sensor.second_floor_switcher_touch_cdde_power?hours=48", appHeaders: false);
        var data = await DataAsync(res);
        Assert.Equal(new[] { "0", "2400", "unavailable" }, data.GetProperty("points").EnumerateArray().Select(p => p.GetProperty("state").GetString()).ToArray());
        var call = Assert.Single(rig.Ha.Requests);
        Assert.Contains("filter_entity_id=sensor.second_floor_switcher_touch_cdde_power", call.PathAndQuery);
        Assert.Contains("minimal_response", call.PathAndQuery);

        var def = await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/history/sensor.second_floor_switcher_touch_cdde_power", appHeaders: false);
        Assert.Equal(HttpStatusCode.OK, def.StatusCode);
    }

    [Theory]
    [InlineData("sensor.second_floor_switcher_touch_cdde_power?hours=49")]
    [InlineData("sensor.second_floor_switcher_touch_cdde_power?hours=0")]
    [InlineData("sensor.second_floor_switcher_touch_cdde_power?hours=abc")]
    [InlineData("sensor.second_floor_switcher_touch_cdde_power?hours=1.5")]
    [InlineData("sensor.nobody_home?hours=2")]
    [InlineData("sensor.switcher_touch_cdde_auto_off?hours=2")]
    [InlineData("sun.sun?hours=2")]
    [InlineData("camera.porch?hours=2")]
    [InlineData("Sensor.X?hours=2")]
    public async Task History_outside_the_limits_or_for_an_entity_the_tab_does_not_show_is_400(string tail)
    {
        await using var rig = await StartAsync();
        var res = await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/history/" + tail, appHeaders: false);
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(res));
        Assert.Empty(rig.Ha.Requests);
    }

    private static readonly byte[] Png = { 0x89, 0x50, 0x4E, 0x47, 1, 2, 3 };

    [Fact]
    public async Task The_image_is_fetched_from_the_entitys_own_proxy_path_and_served_with_safe_headers()
    {
        await using var rig = await StartAsync();
        rig.Ha.Binary["/api/media_player_proxy/" + HomeFixture.SamsungMedia] = ("image/png", Png);
        var res = await rig.Host.SendAsync(HttpMethod.Get, $"/api/home/v2/entities/{HomeFixture.SamsungMedia}/image", appHeaders: false);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("image/png", res.Content.Headers.ContentType!.MediaType);
        Assert.Equal(Png, await res.Content.ReadAsByteArrayAsync());
        Assert.True(res.Headers.CacheControl!.Private);
        Assert.Equal(TimeSpan.FromSeconds(60), res.Headers.CacheControl.MaxAge);
        Assert.Equal("nosniff", res.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Contains("sandbox", res.Headers.GetValues("Content-Security-Policy").Single());
        Assert.DoesNotContain("SECRETTOKEN", string.Join(";", res.Headers.Select(h => string.Join(",", h.Value))));
        Assert.Equal("/api/media_player_proxy/" + HomeFixture.SamsungMedia + "?token=SECRETTOKEN&cache=7", rig.Ha.Requests.Last().PathAndQuery);
    }

    [Theory]
    [InlineData("http://evil.example/a.png")]
    [InlineData("https://169.254.169.254/latest/meta-data")]
    [InlineData("//evil.example/a.png")]
    [InlineData("/api/media_player_proxy/../config")]
    [InlineData("/api/media_player_proxy/%2e%2e/config")]
    [InlineData("/api/config")]
    [InlineData("/api/states/lock.front_door")]
    [InlineData("/api/media_player_proxy/media_player.another")]
    [InlineData("/api/camera_proxy/camera.robot_map?token=x")]
    [InlineData("\\\\evil.example\\a.png")]
    [InlineData("a.png")]
    public async Task An_absolute_third_party_or_other_path_is_404_and_is_never_fetched(string picture)
    {
        await using var rig = await StartAsync();
        rig.Ha.States[HomeFixture.SamsungMedia] = FakeHomeAssistant.State(HomeFixture.SamsungMedia, "playing", "2026-12-06T09:00:00+00:00",
            JsonSerializer.Serialize(new { entity_picture = picture }));
        foreach (var path in new[] { "/a.png", "/latest/meta-data", "/config", "/api/config", "/api/states/lock.front_door", "/api/camera_proxy/camera.robot_map", "/a.png" })
        {
            rig.Ha.Binary[path] = ("image/png", Png);
        }

        var res = await rig.Host.SendAsync(HttpMethod.Get, $"/api/home/v2/entities/{HomeFixture.SamsungMedia}/image", appHeaders: false);
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        Assert.Equal("NOT_FOUND", await ErrorCodeAsync(res));
        Assert.All(rig.Ha.Requests, r => Assert.StartsWith("/api/states/" + HomeFixture.SamsungMedia, r.PathAndQuery));
    }

    [Theory]
    [InlineData("text/html")]
    [InlineData("image/svg+xml")]
    [InlineData("application/octet-stream")]
    [InlineData("image/gif")]
    public async Task A_picture_that_is_not_jpeg_png_or_webp_is_404(string contentType)
    {
        await using var rig = await StartAsync();
        rig.Ha.Binary["/api/media_player_proxy/" + HomeFixture.SamsungMedia] = (contentType, Png);
        var res = await rig.Host.SendAsync(HttpMethod.Get, $"/api/home/v2/entities/{HomeFixture.SamsungMedia}/image", appHeaders: false);
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
    }

    [Fact]
    public async Task A_picture_over_2_MB_is_404_and_the_limit_is_exact()
    {
        await using var rig = await StartAsync();
        var path = "/api/media_player_proxy/" + HomeFixture.SamsungMedia;
        rig.Ha.Binary[path] = ("image/jpeg", new byte[HomeImagePath.MaxBytes + 1]);
        Assert.Equal(HttpStatusCode.NotFound, (await rig.Host.SendAsync(HttpMethod.Get, $"/api/home/v2/entities/{HomeFixture.SamsungMedia}/image", appHeaders: false)).StatusCode);
        rig.Ha.Binary[path] = ("image/jpeg", new byte[HomeImagePath.MaxBytes]);
        Assert.Equal(HttpStatusCode.OK, (await rig.Host.SendAsync(HttpMethod.Get, $"/api/home/v2/entities/{HomeFixture.SamsungMedia}/image", appHeaders: false)).StatusCode);
    }

    [Theory]
    [InlineData("media_player.nobody")]
    [InlineData("camera.porch")]
    [InlineData("Media_Player.X")]
    [InlineData("sun.sun")]
    public async Task The_image_of_an_unknown_or_unshown_entity_is_404(string id)
    {
        await using var rig = await StartAsync();
        var res = await rig.Host.SendAsync(HttpMethod.Get, $"/api/home/v2/entities/{id}/image", appHeaders: false);
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        Assert.Empty(rig.Ha.Requests);
    }

    [Fact]
    public async Task An_entity_without_a_picture_is_404()
    {
        await using var rig = await StartAsync();
        rig.Ha.States[HomeFixture.SamsungMedia] = FakeHomeAssistant.State(HomeFixture.SamsungMedia, "playing", "2026-12-06T09:00:00+00:00");
        Assert.Equal(HttpStatusCode.NotFound,
            (await rig.Host.SendAsync(HttpMethod.Get, $"/api/home/v2/entities/{HomeFixture.SamsungMedia}/image", appHeaders: false)).StatusCode);
    }

    private const string MapUrl = "/api/home/v2/entities/camera.robot_map/image";

    private static void ServeMap(Rig rig)
    {
        rig.Ha.States["camera.robot_map"] = FakeHomeAssistant.State("camera.robot_map", "idle", "2026-12-06T09:00:00+00:00",
            "{\"entity_picture\":\"/api/camera_proxy/camera.robot_map?token=MAPTOKEN\"}");
        rig.Ha.Binary["/api/camera_proxy/camera.robot_map"] = ("image/png", Png);
    }

    [Fact]
    public async Task The_live_map_is_served_with_a_short_browser_cache_and_reused_server_side()
    {
        await using var rig = await StartAsync();
        ServeMap(rig);
        var first = await rig.Host.SendAsync(HttpMethod.Get, MapUrl, appHeaders: false);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(Png, await first.Content.ReadAsByteArrayAsync());
        Assert.True(first.Headers.CacheControl!.Private);
        Assert.Equal(TimeSpan.FromSeconds(15), first.Headers.CacheControl.MaxAge);
        Assert.Equal("nosniff", first.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.DoesNotContain("MAPTOKEN", string.Join(";", first.Headers.Select(h => string.Join(",", h.Value))));

        var second = await rig.Host.SendAsync(HttpMethod.Get, MapUrl, appHeaders: false);
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        Assert.Equal(Png, await second.Content.ReadAsByteArrayAsync());
        Assert.Equal(1, rig.Ha.Requests.Count(r => r.PathAndQuery.StartsWith("/api/camera_proxy/", StringComparison.Ordinal)));
        Assert.Equal(1, rig.Ha.Requests.Count(r => r.PathAndQuery.StartsWith("/api/states/camera.robot_map", StringComparison.Ordinal)));
    }

    [Theory]
    [InlineData("camera.robot_map_1")]
    [InlineData("camera.porch")]
    [InlineData("camera.robot_map_2")]
    public async Task A_saved_map_or_any_other_camera_is_404_and_never_fetched(string id)
    {
        await using var rig = await StartAsync();
        ServeMap(rig);
        rig.Ha.Binary["/api/camera_proxy/" + id] = ("image/png", Png);
        var res = await rig.Host.SendAsync(HttpMethod.Get, $"/api/home/v2/entities/{id}/image", appHeaders: false);
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        Assert.Empty(rig.Ha.Requests);
    }

    [Fact]
    public async Task A_map_that_is_not_a_picture_is_404_and_is_not_kept()
    {
        await using var rig = await StartAsync();
        ServeMap(rig);
        rig.Ha.Binary["/api/camera_proxy/camera.robot_map"] = ("text/html", Png);
        Assert.Equal(HttpStatusCode.NotFound, (await rig.Host.SendAsync(HttpMethod.Get, MapUrl, appHeaders: false)).StatusCode);
        rig.Ha.Binary["/api/camera_proxy/camera.robot_map"] = ("image/png", Png);
        Assert.Equal(HttpStatusCode.OK, (await rig.Host.SendAsync(HttpMethod.Get, MapUrl, appHeaders: false)).StatusCode);
    }

    [Fact]
    public async Task The_state_carries_the_vacuums_readings_rooms_and_map_and_nothing_else_of_the_dreame_device()
    {
        await using var rig = await StartAsync();
        var state = await DataAsync(await rig.Host.SendAsync(HttpMethod.Get, "/api/home/v2/state", appHeaders: false));
        var device = DeviceOf(state, "vacuum.robot");
        var entities = device.GetProperty("entities").EnumerateArray().ToList();
        Assert.Equal(4, entities.Count);
        var vacuum = entities.Single(e => e.GetProperty("entityId").GetString() == "vacuum.robot");
        Assert.Equal(2, vacuum.GetProperty("attributes").GetProperty("rooms").GetArrayLength());
        var map = entities.Single(e => e.GetProperty("entityId").GetString() == "camera.robot_map");
        Assert.Equal("map", map.GetProperty("key").GetString());
        Assert.Equal(MapUrl, map.GetProperty("picture").GetString());
        Assert.Equal("cleaning_progress", entities.Single(e => e.GetProperty("entityId").GetString() == "sensor.robot_cleaning_progress").GetProperty("key").GetString());
        Assert.DoesNotContain("MAPTOKEN", state.GetRawText());
        Assert.DoesNotContain("robot_carpet_boost", state.GetRawText());
    }

    public static IEnumerable<object[]> V2Calls() => new[]
    {
        new object[] { "GET", "/api/home/v2/state" },
        new object[] { "GET", "/api/home/v2/state?includeHidden=maybe" },
        new object[] { "GET", "/api/home/v2/history/sensor.second_floor_switcher_touch_cdde_power" },
        new object[] { "GET", "/api/home/v2/history/sensor.second_floor_switcher_touch_cdde_power?hours=abc" },
        new object[] { "GET", "/api/home/v2/prefs" },
        new object[] { "PUT", "/api/home/v2/prefs" },
        new object[] { "GET", "/api/home/v2/entities/media_player.living_room_samsung_7_series_65_ue65ru7090uxsq/image" },
        new object[] { "POST", "/api/home/v2/entities/switch.water_heater/actions/turn_on" },
        new object[] { "POST", "/api/home/v2/entities/switch.water_heater/actions/turn_on_with_timer" },
        new object[] { "POST", "/api/home/v2/entities/lock.front_door/actions/unlock" },
        new object[] { "POST", "/api/home/v2/entities/Not%2FAn%2FId/actions/turn_on" }
    };

    private static HttpContent? BodyFor(string method) => method == "GET" ? null : Body("{ malformed");

    [Theory]
    [MemberData(nameof(V2Calls))]
    public async Task An_invited_user_who_is_not_an_admin_gets_404_on_every_v2_endpoint_even_with_a_malformed_body(string method, string url)
    {
        await using var rig = await StartAsync(signInAdmin: false);
        var res = await rig.Host.SendAsync(new HttpMethod(method), url, appHeaders: method != "GET", content: BodyFor(method));
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        Assert.Equal("NOT_FOUND", await ErrorCodeAsync(res));
        Assert.Empty(rig.Ha.Requests);
        Assert.Equal(0, rig.Sockets.Connections);
        Assert.Equal(0, rig.Prefs.Calls);
    }

    [Theory]
    [MemberData(nameof(V2Calls))]
    public async Task Every_v2_endpoint_is_404_while_the_module_is_off(string method, string url)
    {
        await using var rig = await StartAsync(enabled: false);
        var res = await rig.Host.SendAsync(new HttpMethod(method), url, appHeaders: method != "GET", content: BodyFor(method));
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        Assert.Empty(rig.Ha.Requests);
        Assert.Equal(0, rig.Sockets.Connections);
        Assert.Equal(0, rig.Prefs.Calls);
    }

    [Theory]
    [MemberData(nameof(V2Calls))]
    public async Task Without_a_session_every_v2_endpoint_is_401(string method, string url)
    {
        await using var rig = await StartAsync(signIn: false);
        var res = await rig.Host.SendAsync(new HttpMethod(method), url, appHeaders: method != "GET", content: BodyFor(method));
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        Assert.Equal("SESSION_EXPIRED", await ErrorCodeAsync(res));
        Assert.Empty(rig.Ha.Requests);
        Assert.Equal(0, rig.Sockets.Connections);
        Assert.Equal(0, rig.Prefs.Calls);
    }

    [Theory]
    [InlineData("POST", "/api/home/v2/entities/switch.water_heater/actions/turn_on")]
    [InlineData("PUT", "/api/home/v2/prefs")]
    public async Task A_write_without_the_apps_headers_is_403_and_does_nothing(string method, string url)
    {
        await using var rig = await StartAsync();
        var res = await rig.Host.SendAsync(new HttpMethod(method), url, appHeaders: false, content: Body("{}"));
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
        Assert.Equal(0, rig.ServiceCalls);
        Assert.Empty(rig.Prefs.Stored);
    }

    [Fact]
    public async Task The_v1_catalog_endpoints_still_answer_beside_v2()
    {
        await using var rig = await StartAsync();
        var res = await rig.Host.SendAsync(HttpMethod.Get, "/api/home/state", appHeaders: false);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var data = await DataAsync(res);
        Assert.Equal("water-heater", data.GetProperty("devices")[0].GetProperty("id").GetString());
    }
}
