using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using ContactsApi.Infrastructure.Home;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace ContactsApi.Tests;

/// <summary>Home Assistant, replaced: canned states, logbook and answers, and a record of what was asked</summary>
public sealed class FakeHomeAssistant : HttpMessageHandler
{
    public const string Token = "secret-ha-token-value";

    public Dictionary<string, string> States { get; } = new();
    public string Logbook { get; set; } = "[]";
    public HttpStatusCode? FailWith { get; set; }
    public Exception? Throw { get; set; }
    public List<(HttpMethod Method, string PathAndQuery, string? Authorization, string Body)> Requests { get; } = new();

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var body = request.Content == null ? string.Empty : await request.Content.ReadAsStringAsync(cancellationToken);
        Requests.Add((request.Method, request.RequestUri!.PathAndQuery, request.Headers.Authorization?.ToString(), body));
        if (Throw != null)
        {
            throw Throw;
        }

        if (FailWith is { } status)
        {
            return new HttpResponseMessage(status);
        }

        var path = request.RequestUri.AbsolutePath;
        if (path.StartsWith("/api/states/", StringComparison.Ordinal))
        {
            var entity = Uri.UnescapeDataString(path["/api/states/".Length..]);
            return States.TryGetValue(entity, out var json) ? Json(json) : new HttpResponseMessage(HttpStatusCode.NotFound);
        }

        if (path.StartsWith("/api/logbook/", StringComparison.Ordinal))
        {
            return Json(Logbook);
        }

        return path switch
        {
            "/api/config" => Json("{\"version\":\"2026.12.0\"}"),
            _ when path.StartsWith("/api/services/", StringComparison.Ordinal) => Json("[]"),
            _ => new HttpResponseMessage(HttpStatusCode.NotFound)
        };
    }

    public static string State(string entity, string state, string lastChanged, string attributes = "{}") =>
        $"{{\"entity_id\":\"{entity}\",\"state\":\"{state}\",\"last_changed\":\"{lastChanged}\",\"attributes\":{attributes}}}";

    private static HttpResponseMessage Json(string json) =>
        new(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
}

public class HomeCatalogTests
{
    private static HomeCatalog Catalog() => new(new[]
    {
        new HomeDeviceConfig { Id = "water-heater", EntityId = "switch.water_heater", Room = "Bathroom", Label = "Water heater", Kind = "switch", AutoOffMinutes = 90 },
        new HomeDeviceConfig { Id = "tv", EntityId = "media_player.tv", Room = "Living room", Label = "TV", Kind = "media_player" },
        new HomeDeviceConfig { Id = "ac", EntityId = "climate.ac", Room = "Living room", Label = "AC", Kind = "climate" },
        new HomeDeviceConfig { Id = "oven", EntityId = "sensor.oven", Room = "Kitchen", Label = "Oven", Kind = "appliance" }
    });

    [Fact]
    public void An_unknown_device_is_invalid_input()
    {
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("garage-door", "turn_on", null, out _));
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan(null, "turn_on", null, out _));
    }

    [Fact]
    public void The_request_cannot_name_an_entity_id()
    {
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("switch.water_heater", "turn_on", null, out _));
    }

    [Theory]
    [InlineData("water-heater", "volume_set")]
    [InlineData("water-heater", "set_temperature")]
    [InlineData("tv", "turn_on_with_timer")]
    [InlineData("tv", "set_hvac_mode")]
    [InlineData("ac", "select_source")]
    [InlineData("ac", "volume_set")]
    [InlineData("water-heater", "reload_config")]
    [InlineData("water-heater", "")]
    public void An_action_the_kind_does_not_allow_is_invalid_input(string id, string action)
    {
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan(id, action, new HomeActionRequest { Minutes = 10, Volume = 0.5, Mode = "cool", Temperature = 22, Source = "x" }, out _));
    }

    [Theory]
    [InlineData("turn_on")]
    [InlineData("turn_off")]
    [InlineData("turn_on_with_timer")]
    public void An_appliance_allows_nothing(string action)
    {
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("oven", action, new HomeActionRequest { Minutes = 10 }, out _));
        Assert.Empty(HomeCatalog.ActionsFor("appliance"));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-5)]
    [InlineData(151)]
    [InlineData(null)]
    public void The_timer_minutes_must_be_1_to_150(int? minutes)
    {
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("water-heater", "turn_on_with_timer", new HomeActionRequest { Minutes = minutes }, out _));
    }

    [Fact]
    public void The_timer_calls_the_switcher_service_with_the_catalog_entity()
    {
        var call = Catalog().Plan("water-heater", "turn_on_with_timer", new HomeActionRequest { Minutes = 15 }, out var device);
        Assert.Equal("switcher_kis", call.Domain);
        Assert.Equal("turn_on_with_timer", call.Service);
        Assert.Equal("switch.water_heater", call.Data["entity_id"]);
        Assert.Equal(15, call.Data["timer_minutes"]);
        Assert.Equal("water-heater", device.Id);
        Assert.Equal(150, HomeCatalog.MaxTimerMinutes);
        Assert.Equal(150, Catalog().Plan("water-heater", "turn_on_with_timer", new HomeActionRequest { Minutes = 150 }, out _).Data["timer_minutes"]);
    }

    [Fact]
    public void Turn_on_and_off_use_the_entity_domain()
    {
        var call = Catalog().Plan("tv", "turn_off", null, out _);
        Assert.Equal(("media_player", "turn_off"), (call.Domain, call.Service));
        Assert.Equal("media_player.tv", call.Data["entity_id"]);
    }

    [Theory]
    [InlineData(-0.1)]
    [InlineData(1.01)]
    [InlineData(double.NaN)]
    [InlineData(null)]
    public void The_volume_must_be_0_to_1(double? volume)
    {
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("tv", "volume_set", new HomeActionRequest { Volume = volume }, out _));
    }

    [Fact]
    public void A_volume_in_range_is_passed_on()
    {
        Assert.Equal(0.4, Catalog().Plan("tv", "volume_set", new HomeActionRequest { Volume = 0.4 }, out _).Data["volume_level"]);
        Assert.Equal(0.0, Catalog().Plan("tv", "volume_set", new HomeActionRequest { Volume = 0 }, out _).Data["volume_level"]);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("HDMI\n1")]
    public void The_source_must_be_plain_text(string? source)
    {
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("tv", "select_source", new HomeActionRequest { Source = source }, out _));
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("tv", "select_source", new HomeActionRequest { Source = new string('x', 101) }, out _));
        Assert.Equal("HDMI 1", Catalog().Plan("tv", "select_source", new HomeActionRequest { Source = " HDMI 1 " }, out _).Data["source"]);
    }

    [Theory]
    [InlineData(15.9)]
    [InlineData(30.1)]
    [InlineData(null)]
    public void The_temperature_must_be_16_to_30(double? temperature)
    {
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("ac", "set_temperature", new HomeActionRequest { Temperature = temperature }, out _));
    }

    [Theory]
    [InlineData(16)]
    [InlineData(23.5)]
    [InlineData(30)]
    public void A_temperature_in_range_is_passed_on(double temperature)
    {
        Assert.Equal(temperature, Catalog().Plan("ac", "set_temperature", new HomeActionRequest { Temperature = temperature }, out _).Data["temperature"]);
    }

    [Theory]
    [InlineData("turbo")]
    [InlineData("")]
    [InlineData(null)]
    public void The_hvac_mode_must_be_a_known_mode(string? mode)
    {
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("ac", "set_hvac_mode", new HomeActionRequest { Mode = mode }, out _));
        Assert.Equal("cool", Catalog().Plan("ac", "set_hvac_mode", new HomeActionRequest { Mode = "cool" }, out _).Data["hvac_mode"]);
    }

    [Fact]
    public void A_malformed_entry_is_left_out_of_the_catalog()
    {
        var catalog = new HomeCatalog(new[]
        {
            new HomeDeviceConfig { Id = "ok", EntityId = "switch.ok", Kind = "switch" },
            new HomeDeviceConfig { Id = "ok", EntityId = "switch.dup", Kind = "switch" },
            new HomeDeviceConfig { Id = "bad-kind", EntityId = "switch.x", Kind = "lock" },
            new HomeDeviceConfig { Id = "bad-entity", EntityId = "switch.x/../../config", Kind = "switch" },
            new HomeDeviceConfig { Id = "Bad Slug", EntityId = "switch.y", Kind = "switch" },
            new HomeDeviceConfig { Id = "bad-minutes", EntityId = "switch.z", Kind = "switch", AutoOffMinutes = 0 }
        }, NullLogger.Instance);
        var only = Assert.Single(catalog.Devices);
        Assert.Equal("switch.ok", only.EntityId);
    }
}

public class HomeRulesTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 6, 10, 0, 0, TimeSpan.Zero);
    private static readonly IReadOnlyDictionary<string, JsonElement> None = new Dictionary<string, JsonElement>();

    private static IReadOnlyDictionary<string, JsonElement> Attr(string name, object value) =>
        new Dictionary<string, JsonElement> { [name] = JsonSerializer.SerializeToElement(value) };

    [Fact]
    public void Auto_off_is_the_last_change_plus_the_rule()
    {
        var off = HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, None);
        Assert.NotNull(off);
        Assert.Equal(Now.AddMinutes(70), off!.At);
        Assert.Equal(4200, off.SecondsLeft);
    }

    [Fact]
    public void Auto_off_never_goes_below_zero()
    {
        var off = HomeRules.AutoOff(Now, "on", Now.AddMinutes(-200), 90, None);
        Assert.Equal(0, off!.SecondsLeft);
    }

    [Theory]
    [InlineData("off")]
    [InlineData("unavailable")]
    public void Auto_off_is_only_for_a_device_that_is_on(string state)
    {
        Assert.Null(HomeRules.AutoOff(Now, state, Now.AddMinutes(-20), 90, None));
    }

    [Fact]
    public void Auto_off_is_only_for_a_device_with_a_rule()
    {
        Assert.Null(HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), null, None));
    }

    [Fact]
    public void A_shorter_time_reported_by_the_device_wins()
    {
        var off = HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, Attr("remaining_time", "00:10:00"));
        Assert.Equal(600, off!.SecondsLeft);
    }

    [Fact]
    public void A_longer_or_unreadable_time_reported_by_the_device_is_ignored()
    {
        Assert.Equal(4200, HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, Attr("remaining_time", "05:00:00"))!.SecondsLeft);
        Assert.Equal(4200, HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, Attr("remaining_time", "soon"))!.SecondsLeft);
        Assert.Equal(300, HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, Attr("auto_off_time", 300))!.SecondsLeft);
    }

    [Fact]
    public void Only_allow_listed_attributes_leave_the_backend()
    {
        var all = new Dictionary<string, JsonElement>
        {
            ["volume_level"] = JsonSerializer.SerializeToElement(0.3),
            ["entity_picture"] = JsonSerializer.SerializeToElement("/api/media_player_proxy/x?token=abc"),
            ["source"] = JsonSerializer.SerializeToElement("HDMI 1")
        };
        var shown = HomeRules.Attributes("media_player", "playing", all);
        Assert.Equal(new[] { "source", "volume_level" }, shown.Keys.OrderBy(k => k));
        Assert.Contains("hvac_mode", HomeRules.Attributes("climate", "cool", None).Keys);
        Assert.Empty(HomeRules.Attributes("switch", "on", all));
    }

    [Fact]
    public void The_actor_comes_from_the_context_user()
    {
        var users = new HomeUsers { Owner = "owner-id", AiAssistant = "ai-id", Echo = "echo-id" };
        HaLogbookEntry Entry(string? user, string? eventType = null, string? domain = null, string? name = null) =>
            new(Now, "switch.x", "on", null, user, eventType, domain, name);

        Assert.Equal("owner", HomeRules.Actor(Entry("owner-id"), users).Kind);
        Assert.Equal("ai", HomeRules.Actor(Entry("AI-ID"), users).Kind);
        var echo = HomeRules.Actor(Entry("echo-id"), users);
        Assert.Equal(("echo", "Echo"), (echo.Kind, echo.Name));
        Assert.Equal("unknown", HomeRules.Actor(Entry("someone-else"), users).Kind);
        var automation = HomeRules.Actor(Entry(null, "automation_triggered", null, "Boiler off at night"), users);
        Assert.Equal(("automation", "Boiler off at night"), (automation.Kind, automation.Name));
        Assert.Equal("automation", HomeRules.Actor(Entry(null, null, "automation"), users).Kind);
        Assert.Equal("device", HomeRules.Actor(Entry(null), users).Kind);
        Assert.Equal("device", HomeRules.Actor(Entry(null), new HomeUsers()).Kind);
        Assert.Equal("unknown", HomeRules.Actor(Entry("x"), new HomeUsers()).Kind);
    }

    [Fact]
    public void The_message_falls_back_to_the_state()
    {
        Assert.Equal("turned on", HomeRules.Message(new HaLogbookEntry(Now, null, "on", null, null, null, null, null)));
        Assert.Equal("turned off", HomeRules.Message(new HaLogbookEntry(Now, null, "off", " ", null, null, null, null)));
        Assert.Equal("changed to playing", HomeRules.Message(new HaLogbookEntry(Now, null, "playing", null, null, null, null, null)));
        Assert.Equal("was triggered", HomeRules.Message(new HaLogbookEntry(Now, null, null, "was triggered", null, null, null, null)));
    }
}

public class HomeAssistantClientTests
{
    private static (HomeAssistantClient Client, FakeHomeAssistant Ha, CapturingLoggerProvider Logs) Make(string? token = FakeHomeAssistant.Token)
    {
        var ha = new FakeHomeAssistant();
        var logs = new CapturingLoggerProvider();
        var factory = new Microsoft.Extensions.Logging.LoggerFactory(new[] { logs });
        var http = new HttpClient(ha) { BaseAddress = new Uri("http://ha.test:8123/") };
        return (new HomeAssistantClient(http, new HomeOptions { Enabled = true, AccessToken = token }, Microsoft.Extensions.Logging.LoggerFactoryExtensions.CreateLogger<HomeAssistantClient>(factory)), ha, logs);
    }

    [Fact]
    public async Task A_state_read_sends_the_bearer_token_and_never_logs_it()
    {
        var (client, ha, logs) = Make();
        ha.States["switch.water_heater"] = FakeHomeAssistant.State("switch.water_heater", "on", "2026-12-06T09:40:00+00:00");
        var state = await client.GetStateAsync("switch.water_heater");
        Assert.Equal("on", state!.State);
        Assert.Equal(new DateTimeOffset(2026, 12, 6, 9, 40, 0, TimeSpan.Zero), state.LastChanged);
        var request = Assert.Single(ha.Requests);
        Assert.Equal("/api/states/switch.water_heater", request.PathAndQuery);
        Assert.Equal("Bearer " + FakeHomeAssistant.Token, request.Authorization);

        ha.FailWith = HttpStatusCode.InternalServerError;
        await Assert.ThrowsAsync<HomeUpstreamException>(() => client.GetStateAsync("switch.water_heater"));
        Assert.DoesNotContain(logs.Events, e => e.Contains(FakeHomeAssistant.Token, StringComparison.Ordinal));
    }

    [Fact]
    public async Task An_unknown_entity_reads_as_null()
    {
        var (client, _, _) = Make();
        Assert.Null(await client.GetStateAsync("switch.nothing"));
    }

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError, 500)]
    [InlineData(HttpStatusCode.Unauthorized, 401)]
    [InlineData(HttpStatusCode.BadRequest, 400)]
    public async Task A_Home_Assistant_error_status_is_an_upstream_error(HttpStatusCode status, int code)
    {
        var (client, ha, _) = Make();
        ha.FailWith = status;
        var ex = await Assert.ThrowsAsync<HomeUpstreamException>(() => client.GetVersionAsync());
        Assert.Equal(code, ex.StatusCode);
    }

    [Fact]
    public async Task No_connection_is_unavailable()
    {
        var (client, ha, logs) = Make();
        ha.Throw = new HttpRequestException("connection refused");
        await Assert.ThrowsAsync<HomeUnavailableException>(() => client.GetVersionAsync());
        Assert.DoesNotContain(logs.Events, e => e.Contains(FakeHomeAssistant.Token, StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_timeout_is_unavailable()
    {
        var (client, ha, _) = Make();
        ha.Throw = new TaskCanceledException("timed out", new TimeoutException());
        await Assert.ThrowsAsync<HomeUnavailableException>(() => client.CallServiceAsync(new HomeServiceCall("switch", "turn_on", new Dictionary<string, object> { ["entity_id"] = "switch.x" })));
    }

    [Fact]
    public async Task A_caller_who_cancels_is_not_reported_as_unavailable()
    {
        var (client, ha, _) = Make();
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        ha.Throw = new TaskCanceledException();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => client.GetVersionAsync(cts.Token));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ")]
    public async Task A_missing_token_is_unavailable_and_nothing_is_sent(string? token)
    {
        var (client, ha, logs) = Make(token);
        await Assert.ThrowsAsync<HomeUnavailableException>(() => client.GetVersionAsync());
        Assert.Empty(ha.Requests);
        Assert.Contains(logs.Events, e => e.Contains("Home__AccessToken is not set", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_service_call_posts_the_data_and_the_logbook_asks_for_the_entities()
    {
        var (client, ha, _) = Make();
        await client.CallServiceAsync(new HomeServiceCall("switcher_kis", "turn_on_with_timer",
            new Dictionary<string, object> { ["entity_id"] = "switch.water_heater", ["timer_minutes"] = 15 }));
        var call = ha.Requests[0];
        Assert.Equal(HttpMethod.Post, call.Method);
        Assert.Equal("/api/services/switcher_kis/turn_on_with_timer", call.PathAndQuery);
        using var body = JsonDocument.Parse(call.Body);
        Assert.Equal("switch.water_heater", body.RootElement.GetProperty("entity_id").GetString());
        Assert.Equal(15, body.RootElement.GetProperty("timer_minutes").GetInt32());

        await client.GetLogbookAsync(new DateTimeOffset(2026, 12, 5, 10, 0, 0, TimeSpan.Zero), new DateTimeOffset(2026, 12, 6, 10, 0, 0, TimeSpan.Zero), new[] { "switch.a", "media_player.b" });
        Assert.Contains("entity=switch.a%2Cmedia_player.b", ha.Requests[1].PathAndQuery, StringComparison.Ordinal);
        Assert.Contains("end_time=", ha.Requests[1].PathAndQuery, StringComparison.Ordinal);
    }
}

/// <summary>The endpoints on the real pipeline: session, CSRF, admin gate, with a fake Home Assistant</summary>
public class HomeEndpointTests
{
    private const string Admin = "admin@example.com";
    private const string Family = "family@example.com";
    private const string OwnerUser = "ha-owner-id";
    private const string AiUser = "ha-ai-id";
    private const string EchoUser = "ha-echo-id";

    private static async Task<SecurityTestHost> StartAsync(FakeHomeAssistant ha, bool enabled = true, bool signInAdmin = true, bool signIn = true)
    {
        var config = new Dictionary<string, string?>
        {
            ["Echo:AdminEmails"] = Admin,
            ["Home:Enabled"] = enabled ? "true" : "false",
            ["Home:AccessToken"] = FakeHomeAssistant.Token,
            ["Home:Users:Owner"] = OwnerUser,
            ["Home:Users:AiAssistant"] = AiUser,
            ["Home:Users:Echo"] = EchoUser,
            ["Home:Devices:0:Id"] = "water-heater",
            ["Home:Devices:0:EntityId"] = "switch.water_heater",
            ["Home:Devices:0:Room"] = "Bathroom",
            ["Home:Devices:0:Label"] = "Water heater",
            ["Home:Devices:0:Kind"] = "switch",
            ["Home:Devices:0:AutoOffMinutes"] = "90",
            ["Home:Devices:1:Id"] = "tv",
            ["Home:Devices:1:EntityId"] = "media_player.tv",
            ["Home:Devices:1:Room"] = "Living room",
            ["Home:Devices:1:Label"] = "TV",
            ["Home:Devices:1:Kind"] = "media_player"
        };
        var host = await SecurityTestHost.StartAsync($"{Admin}; {Family}", config: config, services: s =>
            s.AddHttpClient<HomeAssistantClient>().ConfigurePrimaryHttpMessageHandler(() => ha));
        if (signIn)
        {
            var email = signInAdmin ? Admin : Family;
            Assert.Equal(HttpStatusCode.Redirect, (await host.SignInAsync(subject: "sub-" + email, email: email)).StatusCode);
        }

        return host;
    }

    private static FakeHomeAssistant Ha()
    {
        var ha = new FakeHomeAssistant();
        ha.States["switch.water_heater"] = FakeHomeAssistant.State("switch.water_heater", "on", DateTimeOffset.UtcNow.AddMinutes(-30).ToString("o"));
        ha.States["media_player.tv"] = FakeHomeAssistant.State("media_player.tv", "playing", "2026-12-06T09:00:00+00:00",
            "{\"volume_level\":0.4,\"source\":\"HDMI 1\",\"source_list\":[\"HDMI 1\",\"HDMI 2\"],\"entity_picture\":\"/secret\"}");
        return ha;
    }

    private static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    private static async Task<JsonElement> DataAsync(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return doc.RootElement.GetProperty("data").Clone();
    }

    private static async Task<string> ErrorCodeAsync(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.False(doc.RootElement.GetProperty("success").GetBoolean());
        return doc.RootElement.GetProperty("error").GetProperty("code").GetString()!;
    }

    [Fact]
    public async Task State_lists_the_devices_in_the_contract_shape()
    {
        var ha = Ha();
        await using var host = await StartAsync(ha);
        var response = await host.GetAsync("/api/home/state");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var data = await DataAsync(response);
        Assert.True(data.TryGetProperty("fetchedAt", out _));
        var devices = data.GetProperty("devices").EnumerateArray().ToList();
        Assert.Equal(2, devices.Count);

        var heater = devices.Single(d => d.GetProperty("id").GetString() == "water-heater");
        Assert.Equal("switch", heater.GetProperty("kind").GetString());
        Assert.Equal("on", heater.GetProperty("state").GetString());
        Assert.True(heater.GetProperty("available").GetBoolean());
        Assert.Equal("Bathroom", heater.GetProperty("room").GetString());
        Assert.Equal(new[] { "turn_on", "turn_off", "turn_on_with_timer" }, heater.GetProperty("actions").EnumerateArray().Select(a => a.GetString()));
        var secondsLeft = heater.GetProperty("autoOff").GetProperty("secondsLeft").GetInt64();
        Assert.InRange(secondsLeft, 59 * 60 - 30, 60 * 60);
        Assert.True(heater.GetProperty("autoOff").TryGetProperty("at", out _));

        var tv = devices.Single(d => d.GetProperty("id").GetString() == "tv");
        Assert.Equal(JsonValueKind.Null, tv.GetProperty("autoOff").ValueKind);
        var attributes = tv.GetProperty("attributes");
        Assert.Equal(0.4, attributes.GetProperty("volume_level").GetDouble());
        Assert.False(attributes.TryGetProperty("entity_picture", out _));
    }

    [Fact]
    public async Task An_unavailable_device_is_reported_as_not_available()
    {
        var ha = Ha();
        ha.States["media_player.tv"] = FakeHomeAssistant.State("media_player.tv", "unavailable", "2026-12-06T09:00:00+00:00");
        await using var host = await StartAsync(ha);
        var data = await DataAsync(await host.GetAsync("/api/home/state"));
        var tv = data.GetProperty("devices").EnumerateArray().Single(d => d.GetProperty("id").GetString() == "tv");
        Assert.False(tv.GetProperty("available").GetBoolean());
    }

    [Fact]
    public async Task An_action_calls_the_service_with_the_catalog_entity_and_returns_the_device()
    {
        var ha = Ha();
        await using var host = await StartAsync(ha);
        var response = await host.SendAsync(HttpMethod.Post, "/api/home/devices/water-heater/actions/turn_on_with_timer", content: Body("{\"minutes\":15}"));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("water-heater", (await DataAsync(response)).GetProperty("id").GetString());

        var call = ha.Requests.Single(r => r.Method == HttpMethod.Post);
        Assert.Equal("/api/services/switcher_kis/turn_on_with_timer", call.PathAndQuery);
        Assert.Contains("\"entity_id\":\"switch.water_heater\"", call.Body, StringComparison.Ordinal);
        Assert.Contains("\"timer_minutes\":15", call.Body, StringComparison.Ordinal);
        Assert.Equal("Bearer " + FakeHomeAssistant.Token, call.Authorization);
        Assert.Contains(host.Logs.Events, e => e.Contains("Home action turn_on_with_timer on device water-heater by Owner", StringComparison.Ordinal));
        Assert.DoesNotContain(host.Logs.Events, e => e.Contains(FakeHomeAssistant.Token, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("/api/home/devices/garage/actions/turn_on", "{}")]
    [InlineData("/api/home/devices/switch.water_heater/actions/turn_on", "{}")]
    [InlineData("/api/home/devices/water-heater/actions/volume_set", "{\"volume\":0.2}")]
    [InlineData("/api/home/devices/water-heater/actions/turn_on_with_timer", "{\"minutes\":999}")]
    [InlineData("/api/home/devices/water-heater/actions/turn_on_with_timer", "not json")]
    [InlineData("/api/home/devices/tv/actions/volume_set", "{\"volume\":3}")]
    public async Task A_device_or_action_outside_the_catalog_is_400_and_never_reaches_Home_Assistant(string url, string body)
    {
        var ha = Ha();
        await using var host = await StartAsync(ha);
        var response = await host.SendAsync(HttpMethod.Post, url, content: Body(body));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(response));
        Assert.Empty(ha.Requests);
    }

    [Fact]
    public async Task Home_Assistant_failing_is_502_and_down_is_503_HOME_UNAVAILABLE()
    {
        var ha = Ha();
        await using var host = await StartAsync(ha);
        ha.FailWith = HttpStatusCode.InternalServerError;
        var failed = await host.GetAsync("/api/home/state");
        Assert.Equal(HttpStatusCode.BadGateway, failed.StatusCode);

        ha.FailWith = null;
        ha.Throw = new HttpRequestException("refused");
        var down = await host.GetAsync("/api/home/state");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, down.StatusCode);
        Assert.Equal("HOME_UNAVAILABLE", await ErrorCodeAsync(down));

        ha.Throw = new TaskCanceledException("timeout", new TimeoutException());
        var action = await host.SendAsync(HttpMethod.Post, "/api/home/devices/tv/actions/turn_off");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, action.StatusCode);
    }

    [Fact]
    public async Task Activity_maps_the_actor_and_lists_newest_first()
    {
        var ha = Ha();
        ha.Logbook = "[" +
            "{\"when\":\"2026-12-06T08:00:00+00:00\",\"entity_id\":\"switch.water_heater\",\"state\":\"off\",\"context_event_type\":\"automation_triggered\",\"context_name\":\"Night boiler off\"}," +
            "{\"when\":\"2026-12-06T09:40:00+00:00\",\"entity_id\":\"switch.water_heater\",\"state\":\"on\",\"context_user_id\":\"" + OwnerUser + "\"}," +
            "{\"when\":\"2026-12-06T09:00:00+00:00\",\"entity_id\":\"media_player.tv\",\"state\":\"playing\",\"context_user_id\":\"" + AiUser + "\"}," +
            "{\"when\":\"2026-12-06T07:00:00+00:00\",\"entity_id\":\"media_player.tv\",\"state\":\"off\",\"context_user_id\":\"" + EchoUser + "\"}," +
            "{\"when\":\"2026-12-06T06:00:00+00:00\",\"entity_id\":\"media_player.tv\",\"state\":\"on\"}," +
            "{\"when\":\"2026-12-06T09:50:00+00:00\",\"entity_id\":\"light.other\",\"state\":\"on\"}]";
        await using var host = await StartAsync(ha);
        var response = await host.GetAsync("/api/home/activity?hours=48");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var entries = (await DataAsync(response)).GetProperty("entries").EnumerateArray().ToList();

        Assert.Equal(5, entries.Count);
        Assert.Equal(new[] { "owner", "ai", "automation", "echo", "device" },
            entries.Select(e => e.GetProperty("actor").GetProperty("kind").GetString()));
        Assert.Equal("turned on", entries[0].GetProperty("message").GetString());
        Assert.Equal("water-heater", entries[0].GetProperty("deviceId").GetString());
        Assert.Equal("Night boiler off", entries[2].GetProperty("actor").GetProperty("name").GetString());
        Assert.Contains("entity=", ha.Requests.Single().PathAndQuery, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("0")]
    [InlineData("169")]
    [InlineData("-3")]
    public async Task Activity_hours_must_be_1_to_168(string hours)
    {
        await using var host = await StartAsync(Ha());
        var response = await host.GetAsync("/api/home/activity?hours=" + hours);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(response));
    }

    [Fact]
    public async Task Health_reports_reachability_the_version_and_no_backup()
    {
        var ha = Ha();
        await using var host = await StartAsync(ha);
        var data = await DataAsync(await host.GetAsync("/api/home/health"));
        Assert.True(data.GetProperty("reachable").GetBoolean());
        Assert.Equal("2026.12.0", data.GetProperty("version").GetString());
        Assert.Equal(JsonValueKind.Null, data.GetProperty("lastBackupAt").ValueKind);

        ha.Throw = new HttpRequestException("refused");
        var down = await host.GetAsync("/api/home/health");
        Assert.Equal(HttpStatusCode.OK, down.StatusCode);
        Assert.False((await DataAsync(down)).GetProperty("reachable").GetBoolean());
    }

    public static IEnumerable<object[]> HomeCalls() => new[]
    {
        new object[] { "GET", "/api/home/state" },
        new object[] { "GET", "/api/home/activity?hours=24" },
        new object[] { "GET", "/api/home/activity?hours=9999" },
        new object[] { "GET", "/api/home/health" },
        new object[] { "POST", "/api/home/devices/water-heater/actions/turn_on" },
        new object[] { "POST", "/api/home/devices/water-heater/actions/nonsense" },
        new object[] { "POST", "/api/home/devices/nobody/actions/turn_on" }
    };

    [Theory]
    [MemberData(nameof(HomeCalls))]
    public async Task An_invited_user_who_is_not_an_admin_gets_404_on_every_home_endpoint(string method, string url)
    {
        var ha = Ha();
        await using var host = await StartAsync(ha, signInAdmin: false);
        var response = await host.SendAsync(new HttpMethod(method), url, appHeaders: method == "POST",
            content: method == "POST" ? Body("{ malformed") : null);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("NOT_FOUND", await ErrorCodeAsync(response));
        Assert.Empty(ha.Requests);
    }

    [Theory]
    [MemberData(nameof(HomeCalls))]
    public async Task Every_home_endpoint_is_404_while_the_module_is_off(string method, string url)
    {
        var ha = Ha();
        await using var host = await StartAsync(ha, enabled: false);
        var response = await host.SendAsync(new HttpMethod(method), url, appHeaders: method == "POST");
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Empty(ha.Requests);
    }

    [Fact]
    public async Task Without_a_session_home_is_401()
    {
        await using var host = await StartAsync(Ha(), signIn: false);
        Assert.Equal(HttpStatusCode.Unauthorized, (await host.GetAsync("/api/home/state")).StatusCode);
    }

    [Theory]
    [InlineData(true, true, true)]
    [InlineData(true, false, false)]
    [InlineData(false, true, false)]
    [InlineData(false, false, false)]
    public async Task The_auth_status_says_home_is_enabled_only_for_an_admin_when_the_module_is_on(bool enabled, bool admin, bool expected)
    {
        await using var host = await StartAsync(Ha(), enabled: enabled, signInAdmin: admin);
        var data = await DataAsync(await host.GetAsync("/api/auth/status"));
        Assert.Equal(expected, data.GetProperty("homeEnabled").GetBoolean());
        Assert.Equal(admin, data.GetProperty("isAdmin").GetBoolean());
    }
}
