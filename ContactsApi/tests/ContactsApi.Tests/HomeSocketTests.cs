using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using ContactsApi.Infrastructure.Home;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace ContactsApi.Tests;

/// <summary>A Home Assistant WebSocket server on a loopback port, speaking just enough of the protocol</summary>
public sealed class FakeHaWebSocketServer : IAsyncDisposable
{
    public const string Token = "ws-secret-token-value";

    private readonly WebApplication _app;

    public string BaseUrl { get; }
    public List<string> Received { get; } = new();

    private FakeHaWebSocketServer(WebApplication app, string baseUrl)
    {
        _app = app;
        BaseUrl = baseUrl;
    }

    public static async Task<FakeHaWebSocketServer> StartAsync()
    {
        var builder = WebApplication.CreateBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        var app = builder.Build();
        FakeHaWebSocketServer? server = null;
        app.UseWebSockets();
        app.Map("/api/websocket", async ctx =>
        {
            if (!ctx.WebSockets.IsWebSocketRequest)
            {
                ctx.Response.StatusCode = 400;
                return;
            }

            using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
            await server!.ServeAsync(ws);
        });
        await app.StartAsync();
        var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
        server = new FakeHaWebSocketServer(app, address);
        return server;
    }

    private static Task Send(WebSocket ws, string json) =>
        ws.SendAsync(Encoding.UTF8.GetBytes(json), WebSocketMessageType.Text, true, CancellationToken.None);

    private static async Task<string?> Receive(WebSocket ws)
    {
        var buffer = new byte[64 * 1024];
        var result = await ws.ReceiveAsync(buffer, CancellationToken.None);
        return result.MessageType == WebSocketMessageType.Close ? null : Encoding.UTF8.GetString(buffer, 0, result.Count);
    }

    private async Task ServeAsync(WebSocket ws)
    {
        await Send(ws, "{\"type\":\"auth_required\",\"ha_version\":\"2026.12.0\"}");
        var auth = await Receive(ws);
        if (auth == null || !auth.Contains($"\"access_token\":\"{Token}\"", StringComparison.Ordinal))
        {
            await Send(ws, "{\"type\":\"auth_invalid\",\"message\":\"Invalid access token\"}");
            return;
        }

        await Send(ws, "{\"type\":\"auth_ok\"}");
        while (ws.State == WebSocketState.Open)
        {
            var message = await Receive(ws);
            if (message == null)
            {
                return;
            }

            lock (Received)
            {
                Received.Add(message);
            }

            using var doc = JsonDocument.Parse(message);
            var id = doc.RootElement.GetProperty("id").GetInt32();
            switch (doc.RootElement.GetProperty("type").GetString())
            {
                case "get_states":
                    await Send(ws, $"{{\"id\":{id},\"type\":\"result\",\"success\":true,\"result\":[{{\"entity_id\":\"light.x\",\"state\":\"on\"}}]}}");
                    break;
                case "boom":
                    await Send(ws, $"{{\"id\":{id},\"type\":\"result\",\"success\":false,\"error\":{{\"code\":\"unauthorized\",\"message\":\"secret detail\"}}}}");
                    break;
                case "subscribe_entities":
                    await Send(ws, $"{{\"id\":{id},\"type\":\"result\",\"success\":true,\"result\":null}}");
                    await Send(ws, $"{{\"id\":{id},\"type\":\"event\",\"event\":{{\"a\":{{\"light.x\":{{\"s\":\"on\"}}}}}}}}");
                    await Send(ws, $"{{\"id\":{id},\"type\":\"event\",\"event\":{{\"c\":{{\"light.x\":{{\"+\":{{\"s\":\"off\"}}}}}}}}}}");
                    break;
                case "silent":
                    break;
                case "hangup":
                    await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None);
                    return;
            }
        }
    }

    public async ValueTask DisposeAsync()
    {
        await _app.StopAsync();
        await _app.DisposeAsync();
    }
}

/// <summary>The WebSocket client against a real socket</summary>
public class HomeSocketTests
{
    private static HomeAssistantSocketFactory Factory(string baseUrl, string? token, ILoggerFactory? loggers = null, int timeoutSeconds = 5) =>
        new(new HomeOptions { BaseUrl = baseUrl, AccessToken = token, SocketCommandTimeoutSeconds = timeoutSeconds },
            loggers ?? Microsoft.Extensions.Logging.Abstractions.NullLoggerFactory.Instance);

    [Theory]
    [InlineData("http://home-assistant.home-assistant.svc.cluster.local:8123", "ws://home-assistant.home-assistant.svc.cluster.local:8123/api/websocket")]
    [InlineData("http://ha.local:8123/", "ws://ha.local:8123/api/websocket")]
    [InlineData("https://ha.example.com", "wss://ha.example.com/api/websocket")]
    [InlineData("http://ha.local:8123/prefix", "ws://ha.local:8123/prefix/api/websocket")]
    public void The_websocket_address_is_the_base_url_with_the_ws_scheme(string baseUrl, string expected) =>
        Assert.Equal(expected, HomeAssistantSocketFactory.ToWebSocketUri(baseUrl).ToString());

    [Fact]
    public async Task It_authenticates_and_awaits_the_result_of_a_command()
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        await using var socket = await Factory(server.BaseUrl, FakeHaWebSocketServer.Token).ConnectAsync(default);
        var result = await socket.SendCommandAsync("get_states", null, default);
        Assert.Equal("light.x", result[0].GetProperty("entity_id").GetString());
        await socket.SendCommandAsync("get_states", new Dictionary<string, object?> { ["x"] = 1 }, default);
        Assert.Equal(2, server.Received.Count);
        using var first = JsonDocument.Parse(server.Received[0]);
        using var second = JsonDocument.Parse(server.Received[1]);
        Assert.Equal((1, 2), (first.RootElement.GetProperty("id").GetInt32(), second.RootElement.GetProperty("id").GetInt32()));
        Assert.Equal(1, second.RootElement.GetProperty("x").GetInt32());
    }

    [Fact]
    public async Task Concurrent_commands_each_get_their_own_answer()
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        await using var socket = await Factory(server.BaseUrl, FakeHaWebSocketServer.Token).ConnectAsync(default);
        var results = await Task.WhenAll(Enumerable.Range(0, 20).Select(_ => socket.SendCommandAsync("get_states", null, default)));
        Assert.All(results, r => Assert.Equal("light.x", r[0].GetProperty("entity_id").GetString()));
    }

    [Fact]
    public async Task A_refused_token_is_unavailable_and_neither_the_token_nor_the_error_is_logged()
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        var logs = new CapturingLoggerProvider();
        using var loggers = LoggerFactory.Create(b => b.AddProvider(logs));
        var ex = await Assert.ThrowsAnyAsync<HomeUnavailableException>(() => Factory(server.BaseUrl, "a-wrong-token-value", loggers).ConnectAsync(default));
        Assert.DoesNotContain("a-wrong-token-value", ex.Message);
        Assert.DoesNotContain(logs.Events, e => e.Contains("a-wrong-token-value") || e.Contains(FakeHaWebSocketServer.Token));
        Assert.Contains(logs.Events, e => e.Contains("refused the access token"));
    }

    [Fact]
    public async Task A_command_Home_Assistant_refuses_is_an_upstream_error_without_its_message()
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        var logs = new CapturingLoggerProvider();
        using var loggers = LoggerFactory.Create(b => b.AddProvider(logs));
        await using var socket = await Factory(server.BaseUrl, FakeHaWebSocketServer.Token, loggers).ConnectAsync(default);
        var ex = await Assert.ThrowsAsync<HomeUpstreamException>(() => socket.SendCommandAsync("boom", null, default));
        Assert.DoesNotContain("secret detail", ex.Message);
        Assert.DoesNotContain(logs.Events, e => e.Contains("secret detail") || e.Contains(FakeHaWebSocketServer.Token));
        Assert.Equal("light.x", (await socket.SendCommandAsync("get_states", null, default))[0].GetProperty("entity_id").GetString());
    }

    [Fact]
    public async Task A_subscription_hands_out_its_events_in_order_for_the_live_feed_to_reuse()
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        await using var socket = await Factory(server.BaseUrl, FakeHaWebSocketServer.Token).ConnectAsync(default);
        using var sub = await socket.SubscribeAsync("subscribe_entities", null, default);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var first = await sub.Events.ReadAsync(cts.Token);
        var second = await sub.Events.ReadAsync(cts.Token);
        Assert.Equal("on", first.GetProperty("a").GetProperty("light.x").GetProperty("s").GetString());
        Assert.Equal("off", second.GetProperty("c").GetProperty("light.x").GetProperty("+").GetProperty("s").GetString());
        Assert.Equal(1, sub.Id);
    }

    [Fact]
    public async Task A_command_nobody_answers_times_out_as_unavailable_and_the_connection_still_works()
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        await using var socket = await Factory(server.BaseUrl, FakeHaWebSocketServer.Token, timeoutSeconds: 1).ConnectAsync(default);
        await Assert.ThrowsAsync<HomeUnavailableException>(() => socket.SendCommandAsync("silent", null, default));
        Assert.NotEqual(default, await socket.SendCommandAsync("get_states", null, default));
    }

    [Fact]
    public async Task A_caller_can_cancel_a_command()
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        await using var socket = await Factory(server.BaseUrl, FakeHaWebSocketServer.Token).ConnectAsync(default);
        using var cts = new CancellationTokenSource(TimeSpan.FromMilliseconds(100));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => socket.SendCommandAsync("silent", null, cts.Token));
    }

    [Fact]
    public async Task When_the_server_hangs_up_waiting_commands_fail_and_Closed_completes()
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        await using var socket = await Factory(server.BaseUrl, FakeHaWebSocketServer.Token).ConnectAsync(default);
        await Assert.ThrowsAsync<HomeUnavailableException>(() => socket.SendCommandAsync("hangup", null, default));
        await socket.Closed.WaitAsync(TimeSpan.FromSeconds(5));
        await Assert.ThrowsAsync<HomeUnavailableException>(() => socket.SendCommandAsync("get_states", null, default));
    }

    [Fact]
    public async Task A_command_sent_after_the_connection_ended_fails_at_once_not_after_its_timeout()
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        await using var socket = await Factory(server.BaseUrl, FakeHaWebSocketServer.Token, timeoutSeconds: 30).ConnectAsync(default);
        await Assert.ThrowsAsync<HomeUnavailableException>(() => socket.SendCommandAsync("hangup", null, default));
        await socket.Closed.WaitAsync(TimeSpan.FromSeconds(5));
        var started = DateTime.UtcNow;
        await Assert.ThrowsAsync<HomeUnavailableException>(() => socket.SendCommandAsync("get_states", null, default));
        await Assert.ThrowsAsync<HomeUnavailableException>(() => socket.SubscribeAsync("subscribe_entities", null, default));
        Assert.True(DateTime.UtcNow - started < TimeSpan.FromSeconds(2));
    }

    [Fact]
    public async Task The_token_is_read_on_every_connect_so_a_rotated_one_is_used_and_a_refusal_is_recorded()
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        var options = new HomeOptions { BaseUrl = server.BaseUrl, AccessToken = "a-wrong-token-value", SocketCommandTimeoutSeconds = 5 };
        var auth = new HomeAuthState();
        var factory = new HomeAssistantSocketFactory(() => options, Microsoft.Extensions.Logging.Abstractions.NullLoggerFactory.Instance, auth);
        Assert.Null(auth.Describe());

        await Assert.ThrowsAsync<HomeAuthRefusedException>(() => factory.ConnectAsync(default));
        Assert.True(auth.Refused);
        Assert.Equal("refused", auth.Describe());

        options.AccessToken = FakeHaWebSocketServer.Token;
        await using var socket = await factory.ConnectAsync(default);
        Assert.False(auth.Refused);
        Assert.Null(auth.Describe());
    }

    [Fact]
    public async Task The_registered_factory_follows_a_configuration_reload_without_a_restart()
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        var provider = new Microsoft.Extensions.Configuration.Memory.MemoryConfigurationProvider(new Microsoft.Extensions.Configuration.Memory.MemoryConfigurationSource())
        {
            { "Home:BaseUrl", server.BaseUrl },
            { "Home:AccessToken", "a-wrong-token-value" }
        };
        var root = new Microsoft.Extensions.Configuration.ConfigurationRoot(new List<Microsoft.Extensions.Configuration.IConfigurationProvider> { provider });
        var services = new ServiceCollection().AddLogging();
        ContactsApi.WebApi.Services.HomeRegistration.AddHomeModule(services, root);
        await using var sp = services.BuildServiceProvider();
        var factory = sp.GetRequiredService<IHomeAssistantSocketFactory>();

        await Assert.ThrowsAsync<HomeAuthRefusedException>(() => factory.ConnectAsync(default));
        Assert.True(sp.GetRequiredService<HomeAuthState>().Refused);

        provider.Set("Home:AccessToken", FakeHaWebSocketServer.Token);
        root.Reload();
        await using var socket = await factory.ConnectAsync(default);
        Assert.False(sp.GetRequiredService<HomeAuthState>().Refused);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ")]
    public async Task Without_a_token_nothing_is_opened(string? token)
    {
        await using var server = await FakeHaWebSocketServer.StartAsync();
        await Assert.ThrowsAsync<HomeUnavailableException>(() => Factory(server.BaseUrl, token).ConnectAsync(default));
        Assert.Empty(server.Received);
    }

    [Fact]
    public async Task Nothing_listening_is_unavailable()
    {
        var closed = await FakeHaWebSocketServer.StartAsync();
        var url = closed.BaseUrl;
        await closed.DisposeAsync();
        await Assert.ThrowsAsync<HomeUnavailableException>(() => Factory(url, FakeHaWebSocketServer.Token).ConnectAsync(default));
    }
}
