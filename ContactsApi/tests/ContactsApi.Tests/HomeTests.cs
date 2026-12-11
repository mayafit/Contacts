using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using ContactsApi.Infrastructure.Home;
using ContactsApi.WebApi.Services;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace ContactsApi.Tests;

/// <summary>Home Assistant, replaced: canned states, logbook and answers, and a record of what was asked</summary>
public sealed class FakeHomeAssistant : HttpMessageHandler
{
    public const string Token = "secret-ha-token-value";

    public Dictionary<string, string> States { get; } = new();
    public string Logbook { get; set; } = "[]";
    public string History { get; set; } = "[[]]";
    public Dictionary<string, (string ContentType, byte[] Body)> Binary { get; } = new();
    public HttpStatusCode? FailWith { get; set; }
    public Exception? Throw { get; set; }
    public HashSet<string> FailEntities { get; } = new();
    public string? RedirectTo { get; set; }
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

        if (RedirectTo != null)
        {
            var redirect = new HttpResponseMessage(HttpStatusCode.Found);
            redirect.Headers.Location = new Uri(RedirectTo);
            return redirect;
        }

        var path = request.RequestUri.AbsolutePath;
        if (Binary.TryGetValue(path, out var binary))
        {
            var image = new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(binary.Body) };
            image.Content.Headers.ContentType = new MediaTypeHeaderValue(binary.ContentType);
            return image;
        }

        if (path.StartsWith("/api/history/period/", StringComparison.Ordinal))
        {
            return Json(History);
        }

        if (path.StartsWith("/api/states/", StringComparison.Ordinal))
        {
            var entity = Uri.UnescapeDataString(path["/api/states/".Length..]);
            if (FailEntities.Contains(entity))
            {
                return new HttpResponseMessage(HttpStatusCode.InternalServerError);
            }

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

    private static IReadOnlyDictionary<string, JsonElement> Attrs(string json)
    {
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.EnumerateObject().ToDictionary(p => p.Name, p => p.Value.Clone());
    }

    private static readonly IReadOnlyDictionary<string, JsonElement> TvAttrs = Attrs("{\"source_list\":[\"HDMI 1\",\"HDMI 2\"]}");

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("HDMI\n1")]
    public void The_source_must_be_plain_text(string? source)
    {
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("tv", "select_source", new HomeActionRequest { Source = source }, out _, TvAttrs));
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("tv", "select_source", new HomeActionRequest { Source = new string('x', 101) }, out _, TvAttrs));
        Assert.Equal("HDMI 1", Catalog().Plan("tv", "select_source", new HomeActionRequest { Source = " HDMI 1 " }, out _, TvAttrs).Data["source"]);
    }

    [Fact]
    public void The_source_must_be_in_the_devices_source_list()
    {
        var request = new HomeActionRequest { Source = "HDMI 3" };
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("tv", "select_source", request, out _, TvAttrs));
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("tv", "select_source", new HomeActionRequest { Source = "hdmi 1" }, out _, TvAttrs));
        // no list reported (or no state read at all): nothing can be checked, so nothing is allowed
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("tv", "select_source", request, out _, Attrs("{}")));
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("tv", "select_source", request, out _));
        Assert.Equal("HDMI 2", Catalog().Plan("tv", "select_source", new HomeActionRequest { Source = "HDMI 2" }, out _, TvAttrs).Data["source"]);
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
    [InlineData(17.9, false)]
    [InlineData(18, true)]
    [InlineData(26, true)]
    [InlineData(26.5, false)]
    [InlineData(16, false)]
    public void The_temperature_also_respects_the_devices_own_range(double temperature, bool allowed)
    {
        var attrs = Attrs("{\"min_temp\":18,\"max_temp\":26}");
        var request = new HomeActionRequest { Temperature = temperature };
        if (allowed)
        {
            Assert.Equal(temperature, Catalog().Plan("ac", "set_temperature", request, out _, attrs).Data["temperature"]);
        }
        else
        {
            Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("ac", "set_temperature", request, out _, attrs));
        }
    }

    [Fact]
    public void A_device_range_wider_than_16_to_30_does_not_widen_it()
    {
        var attrs = Attrs("{\"min_temp\":7,\"max_temp\":35}");
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("ac", "set_temperature", new HomeActionRequest { Temperature = 10 }, out _, attrs));
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("ac", "set_temperature", new HomeActionRequest { Temperature = 31 }, out _, attrs));
        Assert.Equal(20.0, Catalog().Plan("ac", "set_temperature", new HomeActionRequest { Temperature = 20 }, out _, attrs).Data["temperature"]);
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
    public void The_hvac_mode_must_be_one_the_device_reports()
    {
        var attrs = Attrs("{\"hvac_modes\":[\"off\",\"cool\"]}");
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("ac", "set_hvac_mode", new HomeActionRequest { Mode = "heat" }, out _, attrs));
        Assert.Equal("cool", Catalog().Plan("ac", "set_hvac_mode", new HomeActionRequest { Mode = "cool" }, out _, attrs).Data["hvac_mode"]);
        // a mode outside the fixed list stays refused even if reported
        Assert.Throws<HomeInvalidInputException>(() => Catalog().Plan("ac", "set_hvac_mode", new HomeActionRequest { Mode = "turbo" }, out _, Attrs("{\"hvac_modes\":[\"turbo\"]}")));
    }

    [Fact]
    public void A_duplicate_entity_id_is_left_out_of_the_catalog()
    {
        var catalog = new HomeCatalog(new[]
        {
            new HomeDeviceConfig { Id = "first", EntityId = "switch.same", Kind = "switch" },
            new HomeDeviceConfig { Id = "second", EntityId = "switch.same", Kind = "switch" }
        }, NullLogger.Instance);
        Assert.Equal("first", Assert.Single(catalog.Devices).Id);
    }

    [Fact]
    public void The_shutdown_sensor_is_validated_like_an_entity_id()
    {
        var catalog = new HomeCatalog(new[]
        {
            new HomeDeviceConfig { Id = "ok", EntityId = "switch.ok", Kind = "switch", ShutdownSensorEntityId = " sensor.ok_shutdown_time " },
            new HomeDeviceConfig { Id = "none", EntityId = "switch.none", Kind = "switch", ShutdownSensorEntityId = "  " },
            new HomeDeviceConfig { Id = "bad", EntityId = "switch.bad", Kind = "switch", ShutdownSensorEntityId = "sensor.x/../../config" }
        }, NullLogger.Instance);
        Assert.Equal(new[] { "none", "ok" }, catalog.Devices.Select(d => d.Id));
        Assert.Equal("sensor.ok_shutdown_time", catalog.Devices.Single(d => d.Id == "ok").ShutdownSensorEntityId);
        Assert.Null(catalog.Devices.Single(d => d.Id == "none").ShutdownSensorEntityId);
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

    private static string Iso(DateTimeOffset t) => t.ToString("o");

    [Fact]
    public void Auto_off_is_the_last_change_plus_the_rule()
    {
        var off = HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, null);
        Assert.NotNull(off);
        Assert.Equal(Now.AddMinutes(70), off!.At);
        Assert.Equal(4200, off.SecondsLeft);
    }

    [Fact]
    public void Auto_off_never_goes_below_zero()
    {
        var off = HomeRules.AutoOff(Now, "on", Now.AddMinutes(-200), 90, null);
        Assert.Equal(0, off!.SecondsLeft);
    }

    [Theory]
    [InlineData("off")]
    [InlineData("unavailable")]
    public void Auto_off_is_only_for_a_device_that_is_on(string state)
    {
        Assert.Null(HomeRules.AutoOff(Now, state, Now.AddMinutes(-20), 90, null));
    }

    [Fact]
    public void Auto_off_is_only_for_a_device_with_a_rule()
    {
        Assert.Null(HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), null, null));
    }

    [Fact]
    public void An_earlier_time_from_the_shutdown_sensor_wins()
    {
        var off = HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, Iso(Now.AddMinutes(10)));
        Assert.Equal(Now.AddMinutes(10), off!.At);
        Assert.Equal(600, off.SecondsLeft);
    }

    [Fact]
    public void An_earlier_catalog_rule_wins_over_the_sensor()
    {
        var off = HomeRules.AutoOff(Now, "on", Now.AddMinutes(-80), 90, Iso(Now.AddHours(5)));
        Assert.Equal(600, off!.SecondsLeft);
    }

    [Fact]
    public void The_sensor_alone_gives_the_time_when_there_is_no_rule()
    {
        Assert.Equal(300, HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), null, Iso(Now.AddMinutes(5)))!.SecondsLeft);
        Assert.Null(HomeRules.AutoOff(Now, "off", Now.AddMinutes(-20), null, Iso(Now.AddMinutes(5))));
    }

    [Theory]
    [InlineData("unknown")]
    [InlineData("unavailable")]
    [InlineData("soon")]
    [InlineData("5400")]
    [InlineData("")]
    [InlineData(null)]
    public void A_sensor_without_a_time_is_ignored(string? sensor)
    {
        Assert.Equal(4200, HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, sensor)!.SecondsLeft);
        Assert.Null(HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), null, sensor));
    }

    [Fact]
    public void A_sensor_time_in_the_past_or_far_ahead_is_ignored()
    {
        Assert.Equal(4200, HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, Iso(Now.AddMinutes(-2)))!.SecondsLeft);
        Assert.Equal(4200, HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, Iso(Now.AddDays(1).AddMinutes(1)))!.SecondsLeft);
        Assert.Null(HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), null, Iso(Now.AddDays(3))));
        // just inside the tolerance: kept, and never negative
        Assert.Equal(0, HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, Iso(Now.AddSeconds(-30)))!.SecondsLeft);
    }

    [Fact]
    public void A_sensor_time_without_an_offset_is_read_as_utc()
    {
        var off = HomeRules.AutoOff(Now, "on", Now.AddMinutes(-20), 90, "2026-12-06T10:10:00");
        Assert.Equal(Now.AddMinutes(10), off!.At);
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
        Assert.Contains(logs.Events, e => e.Contains("connection refused", StringComparison.Ordinal));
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

    private const string ShutdownSensor = "sensor.second_floor_switcher_touch_cdde_shutdown_time";

    private static async Task<SecurityTestHost> StartAsync(FakeHomeAssistant ha, bool enabled = true, bool signInAdmin = true, bool signIn = true,
        bool withSensor = false)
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
        if (withSensor)
        {
            config["Home:Devices:0:ShutdownSensorEntityId"] = ShutdownSensor;
        }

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
        ha.States[ShutdownSensor] = FakeHomeAssistant.State(ShutdownSensor, "unknown", DateTimeOffset.UtcNow.AddMinutes(-30).ToString("o"));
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

    [Fact]
    public async Task Health_says_when_home_assistant_refuses_the_websocket_token()
    {
        await using var host = await StartAsync(Ha());
        Assert.Equal(JsonValueKind.Null, (await DataAsync(await host.GetAsync("/api/home/health"))).GetProperty("homeAssistantAuth").ValueKind);

        host.Services.GetRequiredService<HomeAuthState>().Set(true);
        Assert.Equal("refused", (await DataAsync(await host.GetAsync("/api/home/health"))).GetProperty("homeAssistantAuth").GetString());

        host.Services.GetRequiredService<HomeAuthState>().Set(false);
        Assert.Equal(JsonValueKind.Null, (await DataAsync(await host.GetAsync("/api/home/health"))).GetProperty("homeAssistantAuth").ValueKind);
    }

    public static IEnumerable<object[]> HomeCalls() => new[]
    {
        new object[] { "GET", "/api/home/state" },
        new object[] { "GET", "/api/home/activity?hours=24" },
        new object[] { "GET", "/api/home/activity?hours=9999" },
        new object[] { "GET", "/api/home/activity?hours=abc" },
        new object[] { "GET", "/api/home/activity?hours=" },
        new object[] { "GET", "/api/home/health" },
        new object[] { "POST", "/api/home/devices/water-heater/actions/turn_on" },
        new object[] { "POST", "/api/home/devices/water-heater/actions/nonsense" },
        new object[] { "POST", "/api/home/devices/nobody/actions/turn_on" },
        new object[] { "POST", "/api/home/devices/tv/actions/select_source" }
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

    [Theory]
    [MemberData(nameof(HomeCalls))]
    public async Task Without_a_session_every_home_endpoint_is_401_even_with_a_bad_query(string method, string url)
    {
        var ha = Ha();
        await using var host = await StartAsync(ha, signIn: false);
        var response = await host.SendAsync(new HttpMethod(method), url, appHeaders: method == "POST",
            content: method == "POST" ? Body("{ malformed") : null);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("SESSION_EXPIRED", await ErrorCodeAsync(response));
        Assert.Empty(ha.Requests);
    }

    [Theory]
    [MemberData(nameof(HomeCalls))]
    public async Task Signed_out_is_401_even_while_the_module_is_off(string method, string url)
    {
        var ha = Ha();
        await using var host = await StartAsync(ha, enabled: false, signIn: false);
        var response = await host.SendAsync(new HttpMethod(method), url, appHeaders: method == "POST");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("SESSION_EXPIRED", await ErrorCodeAsync(response));
        Assert.Empty(ha.Requests);
    }

    [Theory]
    [InlineData("abc")]
    [InlineData("1.5")]
    [InlineData("99999999999")]
    public async Task A_bad_hours_value_is_400_for_an_admin_and_a_missing_one_means_24(string hours)
    {
        var ha = Ha();
        await using var host = await StartAsync(ha);
        var response = await host.GetAsync("/api/home/activity?hours=" + hours);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(response));
        Assert.Empty(ha.Requests);

        // absent, or present but empty (model binding reads it as absent): the default of 24
        Assert.Equal(HttpStatusCode.OK, (await host.GetAsync("/api/home/activity")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await host.GetAsync("/api/home/activity?hours=")).StatusCode);
        Assert.Equal(2, ha.Requests.Count(r => r.PathAndQuery.StartsWith("/api/logbook/", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task A_body_that_is_not_JSON_is_400_and_an_empty_body_is_still_allowed()
    {
        var ha = Ha();
        await using var host = await StartAsync(ha);
        var text = await host.SendAsync(HttpMethod.Post, "/api/home/devices/water-heater/actions/turn_on_with_timer",
            content: new StringContent("{\"minutes\":15}", Encoding.UTF8, "text/plain"));
        Assert.Equal(HttpStatusCode.BadRequest, text.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(text));

        var form = await host.SendAsync(HttpMethod.Post, "/api/home/devices/water-heater/actions/turn_on_with_timer",
            content: new FormUrlEncodedContent(new[] { new KeyValuePair<string, string>("minutes", "15") }));
        Assert.Equal(HttpStatusCode.BadRequest, form.StatusCode);
        Assert.Empty(ha.Requests);

        var empty = await host.SendAsync(HttpMethod.Post, "/api/home/devices/water-heater/actions/turn_on");
        Assert.Equal(HttpStatusCode.OK, empty.StatusCode);
        var emptyText = await host.SendAsync(HttpMethod.Post, "/api/home/devices/water-heater/actions/turn_off",
            content: new StringContent(string.Empty, Encoding.UTF8, "text/plain"));
        Assert.Equal(HttpStatusCode.OK, emptyText.StatusCode);
    }

    [Fact]
    public async Task A_source_outside_the_devices_source_list_is_400_with_no_service_call()
    {
        var ha = Ha();
        await using var host = await StartAsync(ha);
        var bad = await host.SendAsync(HttpMethod.Post, "/api/home/devices/tv/actions/select_source", content: Body("{\"source\":\"Netflix\"}"));
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Equal("INVALID_INPUT", await ErrorCodeAsync(bad));
        Assert.DoesNotContain(ha.Requests, r => r.Method == HttpMethod.Post);

        var good = await host.SendAsync(HttpMethod.Post, "/api/home/devices/tv/actions/select_source", content: Body("{\"source\":\"HDMI 2\"}"));
        Assert.Equal(HttpStatusCode.OK, good.StatusCode);
        var call = ha.Requests.Single(r => r.Method == HttpMethod.Post);
        Assert.Equal("/api/services/media_player/select_source", call.PathAndQuery);
        Assert.Contains("\"source\":\"HDMI 2\"", call.Body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task An_hvac_mode_or_temperature_the_climate_device_does_not_allow_is_400_with_no_service_call()
    {
        var ha = Ha();
        ha.States["climate.ac"] = FakeHomeAssistant.State("climate.ac", "cool", "2026-12-06T09:00:00+00:00",
            "{\"hvac_modes\":[\"off\",\"cool\"],\"min_temp\":18,\"max_temp\":26}");
        var config = new Dictionary<string, string?>
        {
            ["Echo:AdminEmails"] = Admin,
            ["Home:Enabled"] = "true",
            ["Home:AccessToken"] = FakeHomeAssistant.Token,
            ["Home:Devices:0:Id"] = "ac",
            ["Home:Devices:0:EntityId"] = "climate.ac",
            ["Home:Devices:0:Room"] = "Living room",
            ["Home:Devices:0:Label"] = "AC",
            ["Home:Devices:0:Kind"] = "climate"
        };
        await using var host = await SecurityTestHost.StartAsync(Admin, config: config, services: s =>
            s.AddHttpClient<HomeAssistantClient>().ConfigurePrimaryHttpMessageHandler(() => ha));
        Assert.Equal(HttpStatusCode.Redirect, (await host.SignInAsync(subject: "sub-a", email: Admin)).StatusCode);

        var heat = await host.SendAsync(HttpMethod.Post, "/api/home/devices/ac/actions/set_hvac_mode", content: Body("{\"mode\":\"heat\"}"));
        var hot = await host.SendAsync(HttpMethod.Post, "/api/home/devices/ac/actions/set_temperature", content: Body("{\"temperature\":28}"));
        Assert.Equal(HttpStatusCode.BadRequest, heat.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, hot.StatusCode);
        Assert.DoesNotContain(ha.Requests, r => r.Method == HttpMethod.Post);

        var ok = await host.SendAsync(HttpMethod.Post, "/api/home/devices/ac/actions/set_temperature", content: Body("{\"temperature\":24}"));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.Single(ha.Requests, r => r.Method == HttpMethod.Post);
    }

    private static async Task<JsonElement> HeaterAutoOffAsync(SecurityTestHost host)
    {
        var data = await DataAsync(await host.GetAsync("/api/home/state"));
        return data.GetProperty("devices").EnumerateArray().Single(d => d.GetProperty("id").GetString() == "water-heater").GetProperty("autoOff");
    }

    [Fact]
    public async Task An_earlier_shutdown_sensor_time_wins_over_the_catalog_rule()
    {
        var ha = Ha();
        ha.States[ShutdownSensor] = FakeHomeAssistant.State(ShutdownSensor, DateTimeOffset.UtcNow.AddMinutes(10).ToString("o"), DateTimeOffset.UtcNow.ToString("o"));
        await using var host = await StartAsync(ha, withSensor: true);
        var autoOff = await HeaterAutoOffAsync(host);
        Assert.InRange(autoOff.GetProperty("secondsLeft").GetInt64(), 9 * 60, 10 * 60);
        Assert.Contains(ha.Requests, r => r.PathAndQuery == "/api/states/" + ShutdownSensor);
    }

    [Fact]
    public async Task An_earlier_catalog_rule_wins_over_the_shutdown_sensor()
    {
        var ha = Ha();
        ha.States["switch.water_heater"] = FakeHomeAssistant.State("switch.water_heater", "on", DateTimeOffset.UtcNow.AddMinutes(-80).ToString("o"));
        ha.States[ShutdownSensor] = FakeHomeAssistant.State(ShutdownSensor, DateTimeOffset.UtcNow.AddHours(5).ToString("o"), DateTimeOffset.UtcNow.ToString("o"));
        await using var host = await StartAsync(ha, withSensor: true);
        Assert.InRange((await HeaterAutoOffAsync(host)).GetProperty("secondsLeft").GetInt64(), 9 * 60, 10 * 60);
    }

    [Theory]
    [InlineData("unknown")]
    [InlineData("unavailable")]
    [InlineData("-120")]
    [InlineData("+120")]
    [InlineData("+3000")]
    public async Task A_shutdown_sensor_that_is_unknown_in_the_past_or_far_ahead_is_ignored(string state)
    {
        var ha = Ha();
        var value = state.StartsWith('+') || state.StartsWith('-')
            ? DateTimeOffset.UtcNow.AddMinutes(double.Parse(state, System.Globalization.CultureInfo.InvariantCulture)).ToString("o")
            : state;
        ha.States[ShutdownSensor] = FakeHomeAssistant.State(ShutdownSensor, value, DateTimeOffset.UtcNow.ToString("o"));
        await using var host = await StartAsync(ha, withSensor: true);
        // the catalog rule (30 minutes in, 90 minute rule) is what is left
        Assert.InRange((await HeaterAutoOffAsync(host)).GetProperty("secondsLeft").GetInt64(), 59 * 60 - 30, 60 * 60);
    }

    [Fact]
    public async Task A_shutdown_sensor_that_cannot_be_read_never_fails_state()
    {
        var ha = Ha();
        await using var host = await StartAsync(ha, withSensor: true);
        ha.States.Remove(ShutdownSensor);
        Assert.InRange((await HeaterAutoOffAsync(host)).GetProperty("secondsLeft").GetInt64(), 59 * 60 - 30, 60 * 60);

        ha.FailEntities.Add(ShutdownSensor);
        var response = await host.GetAsync("/api/home/state");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.InRange((await HeaterAutoOffAsync(host)).GetProperty("secondsLeft").GetInt64(), 59 * 60 - 30, 60 * 60);
        Assert.DoesNotContain(host.Logs.Events, e => e.Contains(FakeHomeAssistant.Token, StringComparison.Ordinal));
    }

    [Fact]
    public async Task The_shutdown_sensor_is_not_read_when_the_device_is_off()
    {
        var ha = Ha();
        ha.States["switch.water_heater"] = FakeHomeAssistant.State("switch.water_heater", "off", DateTimeOffset.UtcNow.AddMinutes(-30).ToString("o"));
        await using var host = await StartAsync(ha, withSensor: true);
        Assert.Equal(JsonValueKind.Null, (await HeaterAutoOffAsync(host)).ValueKind);
        Assert.DoesNotContain(ha.Requests, r => r.PathAndQuery.Contains("shutdown_time", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_redirect_from_Home_Assistant_is_not_followed_and_is_502()
    {
        var ha = Ha();
        ha.RedirectTo = "http://elsewhere.example/steal";
        await using var host = await StartAsync(ha);
        var response = await host.GetAsync("/api/home/health");
        var activity = await host.GetAsync("/api/home/activity");
        Assert.Equal(HttpStatusCode.BadGateway, activity.StatusCode);
        Assert.Equal("HOME_UPSTREAM_ERROR", await ErrorCodeAsync(activity));
        Assert.Single(ha.Requests, r => r.PathAndQuery.StartsWith("/api/logbook/", StringComparison.Ordinal));
        Assert.DoesNotContain(ha.Requests, r => r.PathAndQuery.Contains("steal", StringComparison.Ordinal));
        // health never throws: an upstream error reads as "not reachable"
        Assert.False((await DataAsync(response)).GetProperty("reachable").GetBoolean());
        Assert.Equal(2, ha.Requests.Count);
    }

    [Fact]
    public void The_production_handler_does_not_follow_redirects()
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddHomeModule(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Home:Enabled"] = "true" }).Build());
        using var provider = services.BuildServiceProvider();

        HttpMessageHandler handler = provider.GetRequiredService<IHttpMessageHandlerFactory>().CreateHandler(typeof(HomeAssistantClient).Name);
        while (handler is DelegatingHandler delegating)
        {
            handler = delegating.InnerHandler!;
        }

        var primary = Assert.IsType<SocketsHttpHandler>(handler);
        Assert.False(primary.AllowAutoRedirect);
        Assert.Equal(HomeAssistantClient.Timeout, provider.GetRequiredService<IHttpClientFactory>().CreateClient(typeof(HomeAssistantClient).Name).Timeout);
    }

    [Theory]
    [InlineData("/api/home/devices/water-heater/actions/turn_on")]
    [InlineData("/api/home/devices/tv/actions/turn_off")]
    public async Task A_post_without_the_apps_headers_is_403_and_never_reaches_Home_Assistant(string url)
    {
        var ha = Ha();
        await using var host = await StartAsync(ha);
        var response = await host.SendAsync(HttpMethod.Post, url, appHeaders: false);
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal("REQUEST_REJECTED", await ErrorCodeAsync(response));
        Assert.Empty(ha.Requests);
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
