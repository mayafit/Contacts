/**
 * @fileoverview A small client for Home Assistant's WebSocket API (Epic 23, AD-59 rules 3 and 4):
 * connect, authenticate with the access token, send commands and await their results, and hand out
 * the event messages of a subscription. The directory uses it for the registries; story 23.17's live
 * feed reuses it for a long-lived <c>subscribe_entities</c> stream. The token and the messages are
 * never logged (a message may carry state and the auth message carries the token).
 * @module ContactsApi.Infrastructure.Home
 */
using System.Buffers;
using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.Extensions.Logging;

namespace ContactsApi.Infrastructure.Home;

/// <summary>The events of one subscription; dispose it to stop receiving them</summary>
public sealed class HomeSocketSubscription : IDisposable
{
    private readonly Action _onDispose;

    /// <summary>Creates the subscription handle</summary>
    public HomeSocketSubscription(int id, ChannelReader<JsonElement> events, Action onDispose)
    {
        Id = id;
        Events = events;
        _onDispose = onDispose;
    }

    /// <summary>The command id Home Assistant tags the events with</summary>
    public int Id { get; }

    /// <summary>
    /// The <c>event</c> payloads in arrival order. The channel is bounded (oldest dropped when a
    /// consumer falls behind, so the receive loop never blocks) and completes when the connection ends.
    /// </summary>
    public ChannelReader<JsonElement> Events { get; }

    /// <summary>Stops delivering events (the connection stays open)</summary>
    public void Dispose() => _onDispose();
}

/// <summary>One authenticated connection to Home Assistant's WebSocket API</summary>
public interface IHomeAssistantSocket : IAsyncDisposable
{
    /// <summary>Completes when the connection has ended, for any reason</summary>
    Task Closed { get; }

    /// <summary>
    /// Sends a command and awaits its <c>result</c>.
    /// </summary>
    /// <param name="type">The command type, e.g. <c>get_states</c></param>
    /// <param name="fields">Further fields of the command (never <c>id</c> or <c>type</c>)</param>
    /// <param name="ct">Cancellation</param>
    /// <returns>The <c>result</c> value of the answer (cloned, safe to keep)</returns>
    /// <exception cref="HomeUnavailableException">The connection ended or the command timed out</exception>
    /// <exception cref="HomeUpstreamException">Home Assistant answered <c>success: false</c></exception>
    Task<JsonElement> SendCommandAsync(string type, IReadOnlyDictionary<string, object?>? fields, CancellationToken ct);

    /// <summary>Sends a subscribing command, awaits its result, and returns the handle for its events</summary>
    Task<HomeSocketSubscription> SubscribeAsync(string type, IReadOnlyDictionary<string, object?>? fields, CancellationToken ct);
}

/// <summary>Opens authenticated connections; replaced in tests</summary>
public interface IHomeAssistantSocketFactory
{
    /// <summary>Connects and authenticates</summary>
    /// <exception cref="HomeUnavailableException">No token, no connection, a timeout or the token was refused</exception>
    Task<IHomeAssistantSocket> ConnectAsync(CancellationToken ct);
}

/// <summary>The production factory: <c>ws(s)://</c> the configured base URL, <c>/api/websocket</c></summary>
public sealed class HomeAssistantSocketFactory : IHomeAssistantSocketFactory
{
    private readonly Func<HomeOptions> _options;
    private readonly ILoggerFactory _loggers;
    private readonly HomeAuthState? _auth;

    /// <summary>Creates the factory over fixed options</summary>
    public HomeAssistantSocketFactory(HomeOptions options, ILoggerFactory loggers)
        : this(() => options, loggers, null)
    {
    }

    /// <summary>
    /// Creates the factory over options read on every connect, so a token or address that the configuration
    /// provider reloads is used by the next connection without a restart
    /// </summary>
    /// <param name="options">Returns the current options</param>
    /// <param name="loggers">Logger source</param>
    /// <param name="auth">Receives whether the token was refused (shown on the health endpoint)</param>
    public HomeAssistantSocketFactory(Func<HomeOptions> options, ILoggerFactory loggers, HomeAuthState? auth)
    {
        _options = options;
        _loggers = loggers;
        _auth = auth;
    }

    /// <summary>The WebSocket address for a base URL (http to ws, https to wss)</summary>
    public static Uri ToWebSocketUri(string baseUrl)
    {
        var b = new UriBuilder(new Uri(baseUrl.TrimEnd('/') + "/"));
        b.Scheme = b.Scheme == Uri.UriSchemeHttps ? "wss" : "ws";
        b.Path = b.Path.TrimEnd('/') + "/api/websocket";
        b.Query = string.Empty;
        return b.Uri;
    }

    /// <inheritdoc />
    public async Task<IHomeAssistantSocket> ConnectAsync(CancellationToken ct)
    {
        var logger = _loggers.CreateLogger<HomeAssistantSocket>();
        var options = _options();
        if (string.IsNullOrWhiteSpace(options.AccessToken))
        {
            logger.LogWarning("Home is enabled but Home__AccessToken is not set (Vault secret/data/contacts); the WebSocket is not opened");
            throw new HomeUnavailableException("Home Assistant is not configured.");
        }

        var ws = new ClientWebSocket();
        ws.Options.Proxy = null;
        ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(30);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(HomeAssistantSocket.ConnectTimeout);
        try
        {
            await ws.ConnectAsync(ToWebSocketUri(options.BaseUrl), timeout.Token);
            await HomeAssistantSocket.AuthenticateAsync(ws, options.AccessToken, logger, timeout.Token);
            _auth?.Set(false);
        }
        catch (HomeAuthRefusedException)
        {
            ws.Dispose();
            _auth?.Set(true);
            throw;
        }
        catch (Exception ex) when (ex is WebSocketException or HttpRequestException or OperationCanceledException && !ct.IsCancellationRequested)
        {
            ws.Dispose();
            logger.LogWarning("Home Assistant's WebSocket could not be opened ({Kind})", ex.GetType().Name);
            throw new HomeUnavailableException("Home Assistant is unreachable.", ex);
        }
        catch
        {
            ws.Dispose();
            throw;
        }

        return new HomeAssistantSocket(ws, TimeSpan.FromSeconds(Math.Clamp(options.SocketCommandTimeoutSeconds, 1, 120)), logger);
    }
}

/// <summary>The WebSocket protocol: id-tagged commands, <c>result</c> answers and <c>event</c> messages</summary>
public sealed class HomeAssistantSocket : IHomeAssistantSocket
{
    /// <summary>How long connecting and authenticating may take</summary>
    public static readonly TimeSpan ConnectTimeout = TimeSpan.FromSeconds(5);

    /// <summary>The largest message accepted (a full <c>get_states</c> of a big home is a few MB)</summary>
    public const int MaxMessageBytes = 8 * 1024 * 1024;

    private const int SubscriptionQueue = 1024;

    private readonly WebSocket _ws;
    private readonly TimeSpan _commandTimeout;
    private readonly ILogger _logger;
    private readonly SemaphoreSlim _sendLock = new(1, 1);
    private readonly ConcurrentDictionary<int, TaskCompletionSource<JsonElement>> _pending = new();
    private readonly ConcurrentDictionary<int, Channel<JsonElement>> _subscriptions = new();
    private readonly CancellationTokenSource _stop = new();
    private readonly TaskCompletionSource _closed = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Task _loop;
    private int _nextId;

    /// <summary>Starts the receive loop on an already authenticated socket</summary>
    public HomeAssistantSocket(WebSocket authenticated, TimeSpan commandTimeout, ILogger logger)
    {
        _ws = authenticated;
        _commandTimeout = commandTimeout;
        _logger = logger;
        _loop = Task.Run(ReceiveLoopAsync);
    }

    /// <inheritdoc />
    public Task Closed => _closed.Task;

    /// <summary>
    /// Runs the handshake: Home Assistant says <c>auth_required</c>, we send the token, it says
    /// <c>auth_ok</c> or <c>auth_invalid</c>. The token goes nowhere else and is never logged.
    /// </summary>
    /// <exception cref="HomeUnavailableException">The token was refused or the server did not follow the protocol</exception>
    public static async Task AuthenticateAsync(WebSocket ws, string token, ILogger logger, CancellationToken ct)
    {
        using var first = await ReceiveMessageAsync(ws, ct) ?? throw new HomeUnavailableException("Home Assistant closed the connection.");
        if (TypeOf(first) != "auth_required")
        {
            throw new HomeUnavailableException("Home Assistant did not ask for authentication.");
        }

        var auth = JsonSerializer.SerializeToUtf8Bytes(new Dictionary<string, string> { ["type"] = "auth", ["access_token"] = token });
        await ws.SendAsync(auth, WebSocketMessageType.Text, true, ct);
        using var answer = await ReceiveMessageAsync(ws, ct) ?? throw new HomeUnavailableException("Home Assistant closed the connection.");
        switch (TypeOf(answer))
        {
            case "auth_ok":
                return;
            case "auth_invalid":
                logger.LogError("Home Assistant refused the access token (Home__AccessToken); Home is unavailable until it is replaced");
                throw new HomeAuthRefusedException();
            default:
                throw new HomeUnavailableException("Home Assistant answered the authentication unexpectedly.");
        }
    }

    /// <inheritdoc />
    public async Task<JsonElement> SendCommandAsync(string type, IReadOnlyDictionary<string, object?>? fields, CancellationToken ct)
    {
        var (_, result) = await SendAsync(type, fields, ct, null);
        return result;
    }

    /// <inheritdoc />
    public async Task<HomeSocketSubscription> SubscribeAsync(string type, IReadOnlyDictionary<string, object?>? fields, CancellationToken ct)
    {
        var channel = Channel.CreateBounded<JsonElement>(new BoundedChannelOptions(SubscriptionQueue)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true,
            SingleWriter = true
        });
        var (id, _) = await SendAsync(type, fields, ct, channel);
        return new HomeSocketSubscription(id, channel.Reader, () =>
        {
            if (_subscriptions.TryRemove(id, out var c))
            {
                c.Writer.TryComplete();
            }
        });
    }

    /// <inheritdoc />
    public async ValueTask DisposeAsync()
    {
        _stop.Cancel();
        try
        {
            if (_ws.State == WebSocketState.Open)
            {
                using var close = new CancellationTokenSource(TimeSpan.FromSeconds(1));
                await _ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, close.Token);
            }
        }
        catch (Exception ex) when (ex is WebSocketException or OperationCanceledException or ObjectDisposedException)
        {
            // Closing is best effort; the connection is being dropped anyway
        }

        await _loop;
        _ws.Dispose();
    }

    private async Task<(int Id, JsonElement Result)> SendAsync(string type, IReadOnlyDictionary<string, object?>? fields, CancellationToken ct, Channel<JsonElement>? events)
    {
        if (_closed.Task.IsCompleted)
        {
            throw new HomeUnavailableException("The Home Assistant connection is closed.");
        }

        var id = Interlocked.Increment(ref _nextId);
        var tcs = new TaskCompletionSource<JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
        _pending[id] = tcs;
        if (events != null)
        {
            _subscriptions[id] = events;
        }

        try
        {
            // The receive loop may have ended between the check above and the registration, and would never
            // fail this command: check again now that it is registered
            if (_closed.Task.IsCompleted)
            {
                throw new HomeUnavailableException("The Home Assistant connection is closed.");
            }

            await WriteCommandAsync(id, type, fields, ct);
            return (id, await tcs.Task.WaitAsync(_commandTimeout, ct));
        }
        catch (TimeoutException)
        {
            Forget(id, events != null);
            _logger.LogWarning("Home Assistant did not answer command {Type} (id {Id}) in time", type, id);
            throw new HomeUnavailableException("Home Assistant did not answer in time.");
        }
        catch
        {
            Forget(id, events != null);
            throw;
        }
        finally
        {
            _pending.TryRemove(id, out _);
        }
    }

    private void Forget(int id, bool subscription)
    {
        if (subscription && _subscriptions.TryRemove(id, out var c))
        {
            c.Writer.TryComplete();
        }
    }

    private async Task WriteCommandAsync(int id, string type, IReadOnlyDictionary<string, object?>? fields, CancellationToken ct)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using (var w = new Utf8JsonWriter(buffer))
        {
            w.WriteStartObject();
            w.WriteNumber("id", id);
            w.WriteString("type", type);
            foreach (var (name, value) in fields ?? new Dictionary<string, object?>())
            {
                w.WritePropertyName(name);
                JsonSerializer.Serialize(w, value);
            }

            w.WriteEndObject();
        }

        await _sendLock.WaitAsync(ct);
        try
        {
            await _ws.SendAsync(buffer.WrittenMemory, WebSocketMessageType.Text, true, ct);
        }
        catch (WebSocketException ex)
        {
            throw new HomeUnavailableException("The Home Assistant connection failed.", ex);
        }
        finally
        {
            _sendLock.Release();
        }
    }

    private async Task ReceiveLoopAsync()
    {
        try
        {
            while (!_stop.IsCancellationRequested)
            {
                var message = await ReceiveMessageAsync(_ws, _stop.Token);
                if (message == null)
                {
                    break;
                }

                Dispatch(message);
            }
        }
        catch (Exception ex) when (ex is WebSocketException or OperationCanceledException or HomeUpstreamException or ObjectDisposedException)
        {
            if (!_stop.IsCancellationRequested)
            {
                _logger.LogWarning("The Home Assistant connection ended ({Kind})", ex.GetType().Name);
            }
        }
        finally
        {
            // Closed first: a command registered after the loop below sees it and fails at once
            _closed.TrySetResult();
            var ended = new HomeUnavailableException("The Home Assistant connection ended.");
            foreach (var p in _pending.Values)
            {
                p.TrySetException(ended);
            }

            foreach (var c in _subscriptions.Values)
            {
                c.Writer.TryComplete();
            }
        }
    }

    private void Dispatch(JsonDocument message)
    {
        using (message)
        {
            var root = message.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("id", out var idElement) || !idElement.TryGetInt32(out var id))
            {
                return;
            }

            switch (TypeOf(message))
            {
                case "result" when _pending.TryGetValue(id, out var tcs):
                    if (root.TryGetProperty("success", out var ok) && ok.ValueKind == JsonValueKind.True)
                    {
                        tcs.TrySetResult(root.TryGetProperty("result", out var r) ? r.Clone() : default);
                    }
                    else
                    {
                        var code = root.TryGetProperty("error", out var e) && e.ValueKind == JsonValueKind.Object
                            && e.TryGetProperty("code", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString() : "unknown";
                        _logger.LogWarning("Home Assistant answered command {Id} with error code {Code}", id, code);
                        tcs.TrySetException(new HomeUpstreamException($"Home Assistant refused a command ({code})."));
                    }

                    break;
                case "event" when _subscriptions.TryGetValue(id, out var channel) && root.TryGetProperty("event", out var ev):
                    channel.Writer.TryWrite(ev.Clone());
                    break;
            }
        }
    }

    private static string? TypeOf(JsonDocument message) =>
        message.RootElement.ValueKind == JsonValueKind.Object && message.RootElement.TryGetProperty("type", out var t) && t.ValueKind == JsonValueKind.String
            ? t.GetString()
            : null;

    /// <summary>One text message, or null when the peer closed the connection</summary>
    private static async Task<JsonDocument?> ReceiveMessageAsync(WebSocket ws, CancellationToken ct)
    {
        var buffer = new ArrayBufferWriter<byte>();
        while (true)
        {
            var chunk = buffer.GetMemory(16 * 1024);
            var read = await ws.ReceiveAsync(chunk, ct);
            if (read.MessageType == WebSocketMessageType.Close)
            {
                return null;
            }

            buffer.Advance(read.Count);
            if (buffer.WrittenCount > MaxMessageBytes)
            {
                throw new HomeUpstreamException("Home Assistant sent a message that is too large.");
            }

            if (read.EndOfMessage)
            {
                break;
            }
        }

        try
        {
            return JsonDocument.Parse(buffer.WrittenMemory);
        }
        catch (JsonException)
        {
            throw new HomeUpstreamException("Home Assistant sent a message that is not JSON.");
        }
    }
}
