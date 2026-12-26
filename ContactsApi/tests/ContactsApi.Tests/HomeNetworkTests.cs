using System.Net;
using System.Text;
using System.Text.Json;
using ContactsApi.Infrastructure.Home;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace ContactsApi.Tests;

/// <summary>A collector the test drives</summary>
public sealed class FakeCollector : HttpMessageHandler
{
    public string Body { get; set; } = "{}";

    /// <summary>Answers by path (without the query); others get <see cref="Body"/></summary>
    public Dictionary<string, string> Bodies { get; } = new();
    public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;
    public Exception? Throw { get; set; }
    public TaskCompletionSource? Gate { get; set; }
    public List<string> Requests { get; } = new();

    public const string Live =
        "{\"generatedAt\":\"2026-12-25T10:00:00Z\",\"internet\":{\"up\":true,\"rttMs\":{\"gateway\":2.5,\"isp\":null},\"lossPct\":0,\"jitterMs\":1}," +
        "\"wan\":{\"rxBps\":1000000,\"txBps\":5,\"linkUp\":true},\"devicesOnline\":7,\"alertsOpen\":1,\"lastEvent\":null,\"secret\":\"x\"}";

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Requests.Add(request.RequestUri!.PathAndQuery);
        if (Throw != null)
        {
            throw Throw;
        }

        if (Gate != null)
        {
            await Gate.Task;
        }

        return new HttpResponseMessage(Status) { Content = new StringContent(Bodies.GetValueOrDefault(request.RequestUri.AbsolutePath) ?? Body, Encoding.UTF8, "application/json") };
    }
}

/// <summary>The Owner's network choices, in memory and through the stored form</summary>
public sealed class FakeNetworkPrefsStore : IHomeNetworkPrefsStore
{
    private readonly Dictionary<string, string> _stored = new();

    /// <summary>When set, reading and saving throw it (the database is down)</summary>
    public Exception? Fail { get; set; }

    public Task<HomeNetworkPrefs> GetAsync(string owner, CancellationToken ct)
    {
        if (Fail != null)
        {
            throw Fail;
        }

        using var doc = JsonDocument.Parse(_stored.GetValueOrDefault(owner) ?? "{}");
        return Task.FromResult(HomeNetworkPrefs.Parse(doc.RootElement));
    }

    public Task SaveAsync(string owner, HomeNetworkPrefs prefs, CancellationToken ct)
    {
        _stored[owner] = prefs.ToJson().GetRawText();
        return Task.CompletedTask;
    }
}

public class HomeNetworkPrefsTests
{
    private const string Mac = "aa:bb:cc:dd:ee:ff";
    private static readonly DateTimeOffset Noon = new(2026, 12, 25, 12, 0, 0, TimeSpan.Zero);

    private static JsonElement Json(string text) => JsonDocument.Parse(text).RootElement.Clone();

    private static NetEvent Event(long id, DateTimeOffset at) => new(id, at.ToString("O"), "critical", "decoy_touch", null, null, null);

    [Fact]
    public void A_choice_is_trimmed_cleaned_and_survives_storage()
    {
        var choice = HomeNetworkPrefs.ParseChoice(Json("{\"name\":\"  \u05e1\u05dc\u05d5\u05df\\u200b \",\"kind\":\"tv\",\"tags\":[\"Kids\",\"kids\",\"up\"]}"));
        Assert.Equal(("\u05e1\u05dc\u05d5\u05df", "tv"), (choice.Name, choice.Kind));
        Assert.Equal(new[] { "Kids", "up" }, choice.Tags);
        var again = HomeNetworkPrefs.Parse(HomeNetworkPrefs.Empty.WithDevice(Mac, choice).ToJson()).Device(Mac)!;
        Assert.Equal((choice.Name, choice.Kind), (again.Name, again.Kind));
        Assert.Equal(choice.Tags, again.Tags);
    }

    [Theory]
    [InlineData("[]")]
    [InlineData("{\"name\":5}")]
    [InlineData("{\"name\":\"a\",\"name\":\"b\"}")]
    [InlineData("{\"kind\":\"fridge\"}")]
    [InlineData("{\"kind\":\"\"}")]
    [InlineData("{\"tags\":\"x\"}")]
    [InlineData("{\"tags\":[\" \"]}")]
    [InlineData("{\"tags\":[\"1\",\"2\",\"3\",\"4\",\"5\",\"6\"]}")]
    [InlineData("{\"tags\":[\"123456789012345678901\"]}")]
    [InlineData("{\"owner\":\"x\"}")]
    public void A_choice_outside_the_schema_is_refused(string json) =>
        Assert.Throws<HomeInvalidInputException>(() => HomeNetworkPrefs.ParseChoice(Json(json)));

    [Fact]
    public void An_empty_choice_forgets_the_device_and_the_number_of_devices_is_limited()
    {
        var name = HomeNetworkPrefs.ParseChoice(Json("{\"name\":\"x\"}"));
        var prefs = Enumerable.Range(0, HomeNetworkPrefs.MaxDevices).Aggregate(HomeNetworkPrefs.Empty, (p, i) => p.WithDevice($"00:00:00:00:00:{i:x2}", name));
        Assert.Throws<HomeInvalidInputException>(() => prefs.WithDevice(Mac, name));
        prefs = prefs.WithDevice("00:00:00:00:00:00", HomeNetworkPrefs.ParseChoice(Json("{\"name\":\" \",\"tags\":[]}")));
        Assert.Null(prefs.Device("00:00:00:00:00:00"));
        Assert.NotNull(prefs.WithDevice(Mac, name).Device(Mac));
    }

    [Fact]
    public void Clearing_through_an_event_never_hides_a_later_one_even_when_numbers_restart()
    {
        var prefs = HomeNetworkPrefs.Empty.WithClearedThrough(new NetEventKey(50, Noon));
        Assert.True(prefs.IsCleared(Event(50, Noon)));
        Assert.True(prefs.IsCleared(Event(90, Noon.AddSeconds(-1))));
        Assert.False(prefs.IsCleared(Event(51, Noon)));
        Assert.False(prefs.IsCleared(Event(1, Noon.AddSeconds(1))));
        Assert.False(prefs.IsCleared(new NetEvent(1, "junk", null, null, null, null, null)));
        Assert.Equal(50, prefs.WithClearedThrough(new NetEventKey(3, Noon.AddDays(-1))).ClearedThrough!.Id);
    }

    [Fact]
    public void Single_clears_are_kept_bounded_and_can_be_undone()
    {
        var prefs = Enumerable.Range(1, HomeNetworkPrefs.MaxCleared + 1)
            .Aggregate(HomeNetworkPrefs.Empty, (p, i) => p.WithCleared(new NetEventKey(i, Noon.AddMinutes(i))));
        prefs = HomeNetworkPrefs.Parse(prefs.ToJson());
        Assert.False(prefs.IsCleared(Event(1, Noon.AddMinutes(1))));
        Assert.True(prefs.IsCleared(Event(2, Noon.AddMinutes(2))));
        Assert.False(prefs.IsCleared(Event(2, Noon.AddMinutes(3))));
        Assert.False(prefs.WithNothingCleared().AnyCleared);
    }

    [Fact]
    public void A_full_document_fits_the_settings_limit()
    {
        var choice = new NetDeviceChoice(new string('\u05d0', 30), "raspberry-pi", new[] { new string('\u05d1', 12), new string('\u05d2', 12) });
        var prefs = Enumerable.Range(0, HomeNetworkPrefs.MaxDevices).Aggregate(HomeNetworkPrefs.Empty, (p, i) => p.WithDevice($"00:00:00:00:00:{i:x2}", choice));
        prefs = Enumerable.Range(1, HomeNetworkPrefs.MaxCleared).Aggregate(prefs, (p, i) => p.WithCleared(new NetEventKey(100000 + i, Noon.AddMilliseconds(i))));
        Assert.True(Encoding.UTF8.GetByteCount(prefs.ToJson().GetRawText()) < ContactsApi.Infrastructure.Atlas.OwnerSettingsService.MaxBytes);
    }
}

public class HomeNetworkClientTests
{
    private static HomeNetworkClient Client(FakeCollector collector)
    {
        var http = new HttpClient(collector);
        HomeNetworkClient.Configure(http, new HomeNetworkOptions { BaseUrl = "http://collector.test:9310" });
        return new HomeNetworkClient(http, new HomeNetworkCache(), NullLogger<HomeNetworkClient>.Instance);
    }

    [Fact]
    public async Task Live_is_read_and_cached_and_unknown_fields_are_dropped()
    {
        var collector = new FakeCollector { Body = FakeCollector.Live };
        var client = Client(collector);
        var live = await client.GetLiveAsync();
        await client.GetLiveAsync();
        Assert.Equal((1000000d, 7), (live.Wan!.RxBps, live.DevicesOnline));
        Assert.Equal(2.5, live.Internet!.RttMs!.Gateway);
        Assert.DoesNotContain("secret", JsonSerializer.Serialize(live));
        Assert.Single(collector.Requests);
    }

    [Fact]
    public async Task Strings_and_lists_are_bounded()
    {
        var ports = string.Join(',', Enumerable.Range(0, 200));
        var collector = new FakeCollector { Body = $"[{{\"mac\":\"aa\",\"name\":\"a\\u0007{new string('x', 1000)}\",\"openPorts\":[{ports}]}},null]" };
        var device = Assert.Single(await Client(collector).GetDevicesAsync());
        Assert.Equal(HomeNetworkClient.MaxNameLength, device.Name!.Length);
        Assert.DoesNotContain('\u0007', device.Name);
        Assert.Equal(64, device.OpenPorts!.Count);
    }

    [Fact]
    public async Task A_cut_never_splits_a_surrogate_pair_and_invisible_characters_go()
    {
        // The pair straddles the 60th character; U+200B, U+2028 and the tag U+E0041 are invisible
        var name = new string('x', HomeNetworkClient.MaxNameLength - 1) + "\U0001F600tail";
        var collector = new FakeCollector
        {
            Body = JsonSerializer.Serialize(new[] { new { mac = "a\u200Bb\u2028c\U000E0041d", name } })
        };
        var device = Assert.Single(await Client(collector).GetDevicesAsync());
        Assert.Equal("abcd", device.Mac);
        Assert.Equal(new string('x', HomeNetworkClient.MaxNameLength - 1), device.Name);
    }

    [Fact]
    public async Task Concurrent_misses_share_one_call()
    {
        var collector = new FakeCollector { Body = FakeCollector.Live, Gate = new TaskCompletionSource() };
        var client = Client(collector);
        var first = client.GetLiveAsync();
        var second = client.GetLiveAsync();
        collector.Gate.SetResult();
        Assert.Same(await first, await second);
        Assert.Single(collector.Requests);
    }

    [Fact]
    public async Task Event_messages_are_cut()
    {
        var collector = new FakeCollector { Body = $"[{{\"id\":1,\"message\":\"\u202E{new string('m', 500)}\"}}]" };
        var message = Assert.Single(await Client(collector).GetEventsAsync(10, null)).Message!;
        Assert.Equal(HomeNetworkClient.MaxMessageLength, message.Length);
        Assert.StartsWith("m", message);
    }

    [Theory]
    [InlineData("not json")]
    [InlineData("[]")]
    [InlineData("null")]
    [InlineData("{}")]
    [InlineData("{\"internet\":{},\"wan\":\"x\"}")]
    public async Task A_malformed_answer_is_unavailable(string body) =>
        await Assert.ThrowsAsync<HomeNetworkUnavailableException>(() => Client(new FakeCollector { Body = body }).GetLiveAsync());

    [Fact]
    public async Task A_timeout_a_refused_connection_and_an_error_status_are_unavailable()
    {
        await Assert.ThrowsAsync<HomeNetworkUnavailableException>(() => Client(new FakeCollector { Throw = new TaskCanceledException() }).GetLiveAsync());
        await Assert.ThrowsAsync<HomeNetworkUnavailableException>(() => Client(new FakeCollector { Throw = new HttpRequestException("refused") }).GetLiveAsync());
        await Assert.ThrowsAsync<HomeNetworkUnavailableException>(() => Client(new FakeCollector { Status = HttpStatusCode.InternalServerError }).GetLiveAsync());
    }

    [Fact]
    public async Task An_answer_over_the_cap_is_unavailable()
    {
        var collector = new FakeCollector { Body = "[\"" + new string('x', (int)HomeNetworkClient.MaxResponseBytes) + "\"]" };
        await Assert.ThrowsAsync<HomeNetworkUnavailableException>(() => Client(collector).GetDevicesAsync());
    }

    [Fact]
    public async Task An_unknown_device_is_not_found() =>
        await Assert.ThrowsAsync<HomeNotFoundException>(() =>
            Client(new FakeCollector { Status = HttpStatusCode.NotFound }).GetHistoryAsync("aa:bb:cc:dd:ee:ff", 7));
}

public class HomeNetworkEndpointTests
{
    private const string Admin = "admin@example.com";
    private const string Family = "family@example.com";
    private const string Mac = "aa:bb:cc:dd:ee:ff";

    private static async Task<SecurityTestHost> StartAsync(FakeCollector collector, bool home = true, bool network = true, string email = Admin, FakeNetworkPrefsStore? prefs = null)
    {
        var config = new Dictionary<string, string?>
        {
            ["Echo:AdminEmails"] = Admin,
            ["Home:Enabled"] = home ? "true" : "false",
            ["Home:Network:Enabled"] = network ? "true" : "false"
        };
        var host = await SecurityTestHost.StartAsync($"{Admin}; {Family}", config: config, services: s =>
        {
            s.AddHttpClient<HomeNetworkClient>().ConfigurePrimaryHttpMessageHandler(() => collector);
            s.AddSingleton<IHomeNetworkPrefsStore>(prefs ?? new FakeNetworkPrefsStore());
        });
        Assert.Equal(HttpStatusCode.Redirect, (await host.SignInAsync(subject: "sub-" + email, email: email)).StatusCode);
        return host;
    }

    [Theory]
    [InlineData(false, true, Admin)]
    [InlineData(true, false, Admin)]
    [InlineData(true, true, Family)]
    public async Task Off_or_not_an_admin_is_not_found(bool home, bool network, string email)
    {
        var collector = new FakeCollector { Body = FakeCollector.Live };
        await using var host = await StartAsync(collector, home, network, email);
        foreach (var path in new[] { "live", "summary", "devices", "events?since=junk", "devices/junk/history", "devices/junk/details", "speedtests", "timeseries" })
        {
            Assert.Equal(HttpStatusCode.NotFound, (await host.GetAsync("/api/home/network/" + path)).StatusCode);
        }

        foreach (var (method, path) in Changes)
        {
            Assert.Equal(HttpStatusCode.NotFound, (await host.SendAsync(method, "/api/home/network/" + path, content: Body("not json"))).StatusCode);
        }

        Assert.Empty(collector.Requests);
    }

    private static readonly (HttpMethod, string)[] Changes =
    {
        (HttpMethod.Put, "devices/" + Mac), (HttpMethod.Post, "alerts/clear"), (HttpMethod.Delete, "alerts/cleared")
    };

    private static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    private static async Task<JsonElement> DataAsync(HttpResponseMessage response)
    {
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.OK, text);
        return JsonDocument.Parse(text).RootElement.GetProperty("data").Clone();
    }

    [Fact]
    public async Task Changes_need_a_session_and_the_apps_own_header()
    {
        await using var host = await StartAsync(new FakeCollector());
        foreach (var (method, path) in Changes)
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await host.SendAsync(method, "/api/home/network/" + path, appHeaders: false, Body("{}"))).StatusCode);
        }

        await using var signedOut = await SecurityTestHost.StartAsync(Admin);
        foreach (var (method, path) in Changes)
        {
            Assert.Equal(HttpStatusCode.Unauthorized, (await signedOut.SendAsync(method, "/api/home/network/" + path, content: Body("{}"))).StatusCode);
        }
    }

    [Fact]
    public async Task A_device_keeps_its_name_type_and_tags_until_they_are_emptied()
    {
        var collector = new FakeCollector { Body = $"[{{\"mac\":\"{Mac}\",\"name\":\"ESP-1\",\"kind\":\"iot\",\"customName\":\"forged\"}}]" };
        await using var host = await StartAsync(collector);
        async Task<JsonElement> Device() => (await DataAsync(await host.GetAsync("/api/home/network/devices")))[0];
        Assert.Equal(JsonValueKind.Null, (await Device()).GetProperty("customName").ValueKind);

        await DataAsync(await host.SendAsync(HttpMethod.Put, "/api/home/network/devices/" + Mac, content: Body("{\"name\":\"Boiler\",\"kind\":\"appliance\",\"tags\":[\"roof\"]}")));
        var device = await Device();
        Assert.Equal(("Boiler", "ESP-1"), (device.GetProperty("customName").GetString(), device.GetProperty("name").GetString()));
        Assert.Equal(("appliance", "iot"), (device.GetProperty("kind").GetString(), device.GetProperty("detectedKind").GetString()));
        Assert.Equal("roof", device.GetProperty("tags")[0].GetString());

        await DataAsync(await host.SendAsync(HttpMethod.Put, "/api/home/network/devices/" + Mac, content: Body("{\"name\":\"\"}")));
        Assert.Equal("iot", (await Device()).GetProperty("kind").GetString());
    }

    [Theory]
    [InlineData("PUT", "devices/AA:BB:CC:DD:EE:FF", "{\"name\":\"x\"}")]
    [InlineData("PUT", "devices/" + Mac, "")]
    [InlineData("PUT", "devices/" + Mac, "{\"kind\":\"x\"}")]
    [InlineData("POST", "alerts/clear", "{}")]
    [InlineData("POST", "alerts/clear", "[]")]
    [InlineData("POST", "alerts/clear", "{\"through\":{\"id\":0,\"at\":\"2026-12-25T10:00:00Z\"}}")]
    [InlineData("POST", "alerts/clear", "{\"through\":{\"id\":1}}")]
    [InlineData("POST", "alerts/clear", "{\"through\":{\"id\":1,\"at\":\"2999-01-01T00:00:00Z\"}}")]
    [InlineData("POST", "alerts/clear", "{\"all\":{\"id\":1,\"at\":\"2026-12-25T10:00:00Z\"}}")]
    public async Task A_bad_change_is_refused(string method, string path, string body)
    {
        await using var host = await StartAsync(new FakeCollector());
        var response = await host.SendAsync(new HttpMethod(method), "/api/home/network/" + path, content: Body(body));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Cleared_alerts_are_marked_not_counted_and_can_come_back()
    {
        var at = DateTimeOffset.UtcNow.AddHours(-1).ToString("yyyy-MM-ddTHH:mm:ssZ");
        var collector = new FakeCollector();
        collector.Bodies["/api/v1/events"] = $"[{{\"id\":3,\"at\":\"{at}\",\"severity\":\"critical\"}},{{\"id\":2,\"at\":\"{at}\",\"severity\":\"warning\"}},{{\"id\":1,\"at\":\"{at}\",\"severity\":\"info\"}}]";
        collector.Bodies["/api/v1/summary"] = "{\"internet\":{\"up\":true},\"devices\":{\"online\":1},\"alerts\":{\"open\":2,\"critical\":1,\"latest\":[]}}";
        await using var host = await StartAsync(collector);
        async Task<(int, int)> Open()
        {
            var alerts = (await DataAsync(await host.GetAsync("/api/home/network/summary"))).GetProperty("alerts");
            return (alerts.GetProperty("open").GetInt32(), alerts.GetProperty("critical").GetInt32());
        }

        async Task<bool[]> Cleared() => (await DataAsync(await host.GetAsync("/api/home/network/events"))).EnumerateArray()
            .Select(e => e.GetProperty("cleared").GetBoolean()).ToArray();
        Task Clear(string what, int id) => host.SendAsync(HttpMethod.Post, "/api/home/network/alerts/clear", content: Body($"{{\"{what}\":{{\"id\":{id},\"at\":\"{at}\"}}}}"));

        Assert.Equal((2, 1), await Open());
        await Clear("event", 3);
        Assert.Equal((1, 0), await Open());
        Assert.Equal(new[] { true, false, false }, await Cleared());
        await Clear("through", 2);
        Assert.Equal(new[] { true, true, true }, await Cleared());
        Assert.Equal((0, 0), await Open());
        await DataAsync(await host.SendAsync(HttpMethod.Delete, "/api/home/network/alerts/cleared"));
        Assert.Equal((2, 1), await Open());
    }

    [Fact]
    public async Task Without_the_database_the_monitor_still_shows_and_saving_is_503()
    {
        var store = new FakeNetworkPrefsStore { Fail = new HomeUnavailableException("starting") };
        await using var host = await StartAsync(new FakeCollector { Body = $"[{{\"mac\":\"{Mac}\",\"kind\":\"iot\"}}]" }, prefs: store);
        Assert.Equal("iot", (await DataAsync(await host.GetAsync("/api/home/network/devices")))[0].GetProperty("kind").GetString());
        var response = await host.SendAsync(HttpMethod.Put, "/api/home/network/devices/" + Mac, content: Body("{\"name\":\"x\"}"));
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Contains("STORE_UNAVAILABLE", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Details_and_speed_tests_pass_through_bounded()
    {
        var collector = new FakeCollector();
        collector.Bodies[$"/api/v1/devices/{Mac}/details"] = $"{{\"mac\":\"{Mac}\",\"ports\":[{{\"port\":80,\"name\":\"HTTP\",\"open\":true}},{{\"port\":99999}}],"
            + $"\"traffic\":[{{\"proto\":\"mDNS\",\"port\":5353,\"direction\":\"asks\",\"details\":[{string.Join(',', Enumerable.Repeat("\"_x\"", 40))}],\"count\":7}}]}}";
        collector.Bodies["/api/v1/speedtests"] = "{\"hours\":24,\"tests\":[{\"at\":\"2026-12-25T10:00:00Z\",\"downMbps\":50.5,\"upMbps\":null}],\"linePeakRxBps\":9e8}";
        await using var host = await StartAsync(collector);
        var details = await DataAsync(await host.GetAsync($"/api/home/network/devices/{Mac}/details"));
        Assert.Equal(1, details.GetProperty("ports").GetArrayLength());
        Assert.Equal(12, details.GetProperty("traffic")[0].GetProperty("details").GetArrayLength());
        var speed = await DataAsync(await host.GetAsync("/api/home/network/speedtests"));
        Assert.Equal(50.5, speed.GetProperty("tests")[0].GetProperty("downMbps").GetDouble());
        Assert.Equal(9e8, speed.GetProperty("linePeakRxBps").GetDouble());
    }

    [Fact]
    public async Task Live_answers_in_the_envelope()
    {
        await using var host = await StartAsync(new FakeCollector { Body = FakeCollector.Live });
        var response = await host.GetAsync("/api/home/network/live");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(1000000, doc.RootElement.GetProperty("data").GetProperty("wan").GetProperty("rxBps").GetDouble());
    }

    [Theory]
    [InlineData("devices/AA:BB:CC:DD:EE:FF/history")]
    [InlineData("devices/aabbccddeeff/history")]
    [InlineData("timeseries?metric=cpu")]
    [InlineData("stability?hours=all")]
    [InlineData("events?since=yesterday")]
    public async Task A_bad_value_is_refused_without_calling_the_collector(string path)
    {
        var collector = new FakeCollector();
        await using var host = await StartAsync(collector);
        Assert.Equal(HttpStatusCode.BadRequest, (await host.GetAsync("/api/home/network/" + path)).StatusCode);
        Assert.Empty(collector.Requests);
    }

    [Theory]
    [InlineData("stability?hours=9999", "/api/v1/stability?hours=168")]
    [InlineData("devices/" + Mac + "/history?days=0", "/api/v1/devices/" + Mac + "/history?days=1")]
    [InlineData("events?limit=5000", "/api/v1/events?limit=200")]
    [InlineData("events?limit=5&since=2026-12-25T10:00:00%2B02:00", "/api/v1/events?limit=5&since=2026-12-25T08%3A00%3A00Z")]
    [InlineData("speedtests?hours=9999", "/api/v1/speedtests?hours=720")]
    [InlineData("devices/" + Mac + "/details", "/api/v1/devices/" + Mac + "/details")]
    [InlineData("timeseries?metric=wan", "/api/v1/timeseries?metric=wan&hours=24")]
    public async Task Numbers_are_clamped_before_the_collector_is_asked(string path, string expected)
    {
        var collector = new FakeCollector { Status = HttpStatusCode.InternalServerError };
        await using var host = await StartAsync(collector);
        await host.GetAsync("/api/home/network/" + path);
        Assert.Equal(expected, Assert.Single(collector.Requests));
    }

    [Fact]
    public async Task An_unreachable_collector_is_503_with_its_code()
    {
        await using var host = await StartAsync(new FakeCollector { Throw = new HttpRequestException("refused") });
        var response = await host.GetAsync("/api/home/network/summary");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Contains("NETWORK_UNAVAILABLE", await response.Content.ReadAsStringAsync());
    }
}
