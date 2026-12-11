using System.Text.Json;
using System.Threading.Channels;
using ContactsApi.Infrastructure.Home;

namespace ContactsApi.Tests;

/// <summary>
/// Home Assistant's WebSocket API for the live feed, replaced: registry commands answer from canned
/// results, and every connection that subscribes becomes a <see cref="FakeLiveSocket"/> the test pushes
/// compressed messages into or drops.
/// </summary>
public sealed class FakeLiveSocketFactory : IHomeAssistantSocketFactory
{
    private readonly object _gate = new();
    private readonly List<FakeLiveSocket> _feeds = new();

    public Dictionary<string, JsonElement> Results { get; } = new();
    public int Connections;
    public Exception? FailWith { get; set; }

    public IReadOnlyList<FakeLiveSocket> Feeds
    {
        get
        {
            lock (_gate)
            {
                return _feeds.ToList();
            }
        }
    }

    public static FakeLiveSocketFactory From(HomeFixture fixture)
    {
        var factory = new FakeLiveSocketFactory();
        factory.Load(fixture);
        return factory;
    }

    /// <summary>Replaces the registries and states the directory reads</summary>
    public void Load(HomeFixture fixture)
    {
        Results["config/area_registry/list"] = fixture.AreasJson();
        Results["config/device_registry/list"] = fixture.DevicesJson();
        Results["config/entity_registry/list"] = fixture.EntitiesJson();
        Results["get_states"] = fixture.StatesJson();
    }

    public Task<IHomeAssistantSocket> ConnectAsync(CancellationToken ct)
    {
        Interlocked.Increment(ref Connections);
        if (FailWith != null)
        {
            throw FailWith;
        }

        return Task.FromResult<IHomeAssistantSocket>(new FakeLiveSocket(this));
    }

    internal void Register(FakeLiveSocket feed)
    {
        lock (_gate)
        {
            _feeds.Add(feed);
        }
    }

    /// <summary>The nth (1-based) connection that subscribed, once it exists</summary>
    public async Task<FakeLiveSocket> WaitForFeedAsync(int number, int milliseconds = 5000)
    {
        await LiveWait.UntilAsync(() => Feeds.Count >= number, milliseconds, $"feed connection {number}");
        return Feeds[number - 1];
    }
}

/// <summary>One fake connection: a queue of events the test controls</summary>
public sealed class FakeLiveSocket : IHomeAssistantSocket
{
    private readonly FakeLiveSocketFactory _owner;
    private readonly Channel<JsonElement> _events = Channel.CreateUnbounded<JsonElement>();
    private readonly TaskCompletionSource _closed = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public FakeLiveSocket(FakeLiveSocketFactory owner) => _owner = owner;

    public bool Disposed { get; private set; }

    public Task Closed => _closed.Task;

    /// <summary>Delivers one <c>event</c> payload (<c>{"a":...}</c>, <c>{"c":...}</c>, <c>{"r":[...]}</c>)</summary>
    public void Push(string json)
    {
        using var doc = JsonDocument.Parse(json);
        _events.Writer.TryWrite(doc.RootElement.Clone());
    }

    /// <summary>The connection ends, as when Home Assistant restarts</summary>
    public void Drop()
    {
        _events.Writer.TryComplete();
        _closed.TrySetResult();
    }

    public Task<JsonElement> SendCommandAsync(string type, IReadOnlyDictionary<string, object?>? fields, CancellationToken ct) =>
        Task.FromResult(_owner.Results[type]);

    public Task<HomeSocketSubscription> SubscribeAsync(string type, IReadOnlyDictionary<string, object?>? fields, CancellationToken ct)
    {
        Assert.Equal("subscribe_entities", type);
        _owner.Register(this);
        return Task.FromResult(new HomeSocketSubscription(1, _events.Reader, () => { }));
    }

    public ValueTask DisposeAsync()
    {
        Disposed = true;
        Drop();
        return ValueTask.CompletedTask;
    }

    /// <summary>An initial <c>a</c> message</summary>
    public static string Added(params (string Id, string State, object? Attributes)[] entities) =>
        JsonSerializer.Serialize(new Dictionary<string, object>
        {
            ["a"] = entities.ToDictionary(e => e.Id, e => (object)new Dictionary<string, object?>
            {
                ["s"] = e.State, ["a"] = e.Attributes ?? new { }, ["c"] = "ctx", ["lc"] = Epoch(DateTimeOffset.UtcNow.AddHours(-1))
            })
        });

    /// <summary>A <c>c</c> message for one entity: the new state (when given), changed attributes and removed attribute keys</summary>
    public static string Changed(string id, string? state, object? changedAttributes = null, string[]? removedAttributes = null, DateTimeOffset? lastChanged = null)
    {
        var plus = new Dictionary<string, object?>();
        if (state != null)
        {
            plus["s"] = state;
        }

        if (changedAttributes != null)
        {
            plus["a"] = changedAttributes;
        }

        if (lastChanged != null)
        {
            plus["lc"] = Epoch(lastChanged.Value);
        }

        var diff = new Dictionary<string, object?> { ["+"] = plus };
        if (removedAttributes != null)
        {
            diff["-"] = new Dictionary<string, object?> { ["a"] = removedAttributes };
        }

        return JsonSerializer.Serialize(new Dictionary<string, object> { ["c"] = new Dictionary<string, object?> { [id] = diff } });
    }

    public static double Epoch(DateTimeOffset at) => at.ToUnixTimeMilliseconds() / 1000.0;
}

/// <summary>Waiting for something that happens on another thread</summary>
public static class LiveWait
{
    public static async Task UntilAsync(Func<bool> condition, int milliseconds = 5000, string? what = null)
    {
        var until = DateTime.UtcNow.AddMilliseconds(milliseconds);
        while (!condition())
        {
            if (DateTime.UtcNow > until)
            {
                throw new TimeoutException("Timed out waiting for " + (what ?? "a condition"));
            }

            await Task.Delay(10);
        }
    }
}

/// <summary>Reads a subscription's events one at a time with a timeout, keeping the pending read between calls</summary>
public sealed class LiveEventReader : IAsyncDisposable
{
    private readonly CancellationTokenSource _cts = new();
    private readonly IAsyncEnumerator<HomeLiveEvent> _events;
    private Task<bool>? _pending;

    public LiveEventReader(HomeLiveSubscription subscription, TimeSpan? heartbeat = null)
    {
        _events = subscription.ReadAllAsync(heartbeat ?? TimeSpan.FromSeconds(30), _cts.Token).GetAsyncEnumerator(_cts.Token);
    }

    /// <summary>The next event, or null when nothing came (or the stream ended) within the time</summary>
    public async Task<HomeLiveEvent?> NextAsync(int milliseconds = 5000)
    {
        _pending ??= _events.MoveNextAsync().AsTask();
        if (await Task.WhenAny(_pending, Task.Delay(milliseconds)) != _pending)
        {
            return null;
        }

        var more = await _pending;
        _pending = null;
        return more ? _events.Current : null;
    }

    /// <summary>Everything that arrives until nothing has for <paramref name="quietMilliseconds"/></summary>
    public async Task<List<HomeLiveEvent>> DrainAsync(int quietMilliseconds = 400)
    {
        var all = new List<HomeLiveEvent>();
        while (await NextAsync(quietMilliseconds) is { } e)
        {
            all.Add(e);
        }

        return all;
    }

    /// <summary>The next event named <paramref name="name"/>; others are skipped</summary>
    public async Task<HomeLiveEvent> NextNamedAsync(string name, int milliseconds = 5000)
    {
        var until = DateTime.UtcNow.AddMilliseconds(milliseconds);
        while (DateTime.UtcNow < until)
        {
            if (await NextAsync(Math.Max(1, (int)(until - DateTime.UtcNow).TotalMilliseconds)) is { } e && e.Name == name)
            {
                return e;
            }
        }

        throw new TimeoutException("No " + name + " event arrived");
    }

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel();
        try
        {
            if (_pending != null)
            {
                await _pending;
            }
        }
        catch (OperationCanceledException)
        {
            // The read was cancelled with the reader
        }

        await _events.DisposeAsync();
        _cts.Dispose();
    }
}
