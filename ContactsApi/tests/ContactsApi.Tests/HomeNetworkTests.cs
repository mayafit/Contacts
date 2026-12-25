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

        return new HttpResponseMessage(Status) { Content = new StringContent(Body, Encoding.UTF8, "application/json") };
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

    private static async Task<SecurityTestHost> StartAsync(FakeCollector collector, bool home = true, bool network = true, string email = Admin)
    {
        var config = new Dictionary<string, string?>
        {
            ["Echo:AdminEmails"] = Admin,
            ["Home:Enabled"] = home ? "true" : "false",
            ["Home:Network:Enabled"] = network ? "true" : "false"
        };
        var host = await SecurityTestHost.StartAsync($"{Admin}; {Family}", config: config, services: s =>
            s.AddHttpClient<HomeNetworkClient>().ConfigurePrimaryHttpMessageHandler(() => collector));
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
        foreach (var path in new[] { "live", "summary", "devices", "events?since=junk", "devices/junk/history", "timeseries" })
        {
            Assert.Equal(HttpStatusCode.NotFound, (await host.GetAsync("/api/home/network/" + path)).StatusCode);
        }

        Assert.Empty(collector.Requests);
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
