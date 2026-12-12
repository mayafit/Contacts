/**
 * @fileoverview The live feed behind <c>GET /api/home/v2/live</c> (Epic 23 story 23.17, AD-59 rules 3 and
 * 6): one WebSocket from the backend to Home Assistant running <c>subscribe_entities</c>, shared by every
 * open browser. It starts when the first stream opens and closes a while after the last one leaves, so
 * nothing runs while no tab is open. It keeps the state map up to date from the compressed messages and
 * publishes a change only to the streams of an Owner who may see that entity (a visible device, not a
 * system or hidden entity), with the attributes passed through the allow-list. State and tokens are never
 * logged.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace ContactsApi.Infrastructure.Home;

/// <summary>The shared Home Assistant live connection and the streams fed from it</summary>
public sealed class HomeLiveFeed : IAsyncDisposable
{
    private static readonly TimeSpan RegistryMaxAge = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan DirtyDebounce = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan StopWait = TimeSpan.FromSeconds(5);

    private readonly IHomeAssistantSocketFactory _sockets;
    private readonly HomeDirectory _directory;
    private readonly IServiceScopeFactory _scopes;
    private readonly HomeOptions _options;
    private readonly TimeProvider _time;
    private readonly ILogger<HomeLiveFeed> _logger;
    private readonly object _gate = new();
    private readonly List<HomeLiveSubscription> _subscriptions = new();
    private readonly Dictionary<string, OwnerView> _views = new(StringComparer.Ordinal);
    private readonly HomeLiveStateMap _state = new();
    private readonly SemaphoreSlim _buildLock = new(1, 1);
    private readonly SemaphoreSlim _kick = new(0, 1);
    private CancellationTokenSource? _runCts;
    private CancellationTokenSource? _idleCts;
    private Task? _run;
    private int _generation;
    private int _dirty;
    private bool _connected;
    private bool _everConnected;
    private HomeRawData? _raw;
    private DateTimeOffset _rawAt;

    /// <summary>Creates the feed (a singleton)</summary>
    public HomeLiveFeed(IHomeAssistantSocketFactory sockets, HomeDirectory directory, IServiceScopeFactory scopes,
        HomeOptions options, TimeProvider time, ILogger<HomeLiveFeed> logger)
    {
        _sockets = sockets;
        _directory = directory;
        _scopes = scopes;
        _options = options;
        _time = time;
        _logger = logger;
    }

    /// <summary>The most streams open at once</summary>
    public int MaxClients => Math.Clamp(_options.LiveMaxClients, 1, 20);

    /// <summary>The most streams one session may have open</summary>
    public int MaxPerSession => Math.Clamp(_options.LiveMaxPerSession, 1, 20);

    /// <summary>The wait between heartbeats on an idle stream</summary>
    public TimeSpan Heartbeat => TimeSpan.FromSeconds(Math.Clamp(_options.LiveHeartbeatSeconds, 1, 55));

    /// <summary>How many streams are open</summary>
    public int ClientCount
    {
        get
        {
            lock (_gate)
            {
                return _subscriptions.Count;
            }
        }
    }

    /// <summary>Whether the Home Assistant link is up</summary>
    public bool Connected
    {
        get
        {
            lock (_gate)
            {
                return _connected;
            }
        }
    }

    /// <summary>Whether the connection loop is running (false while no stream is open and the idle wait is over)</summary>
    public bool IsRunning
    {
        get
        {
            lock (_gate)
            {
                return _run != null;
            }
        }
    }

    /// <summary>
    /// The wait before reconnect attempt number <paramref name="attempt"/>: exponential from
    /// <paramref name="baseMs"/>, capped at <paramref name="maxMs"/>, then jittered to between half and all of it
    /// so that reconnects do not arrive together.
    /// </summary>
    /// <param name="attempt">1 for the first retry</param>
    /// <param name="baseMs">The first wait, in milliseconds</param>
    /// <param name="maxMs">The cap, in milliseconds</param>
    /// <param name="random">A value from 0 to 1</param>
    public static TimeSpan BackoffDelay(int attempt, int baseMs, int maxMs, double random)
    {
        var exponent = Math.Clamp(attempt - 1, 0, 20);
        var capped = Math.Min((double)Math.Max(1, maxMs), Math.Max(1, baseMs) * Math.Pow(2, exponent));
        return TimeSpan.FromMilliseconds(capped * (0.5 + 0.5 * Math.Clamp(random, 0, 1)));
    }

    /// <summary>
    /// Opens a stream for the owner and starts the Home Assistant connection if this is the first one.
    /// </summary>
    /// <param name="owner">The signed-in admin</param>
    /// <param name="sessionKey">The session's ticket key, so that one session cannot take every slot</param>
    /// <param name="ct">Cancellation</param>
    /// <returns>The subscription, or null when <c>Home:LiveMaxClients</c> streams are open, or the session already has <c>Home:LiveMaxPerSession</c></returns>
    public async Task<HomeLiveSubscription?> AttachAsync(string owner, string sessionKey, CancellationToken ct)
    {
        HomeLiveSubscription subscription;
        lock (_gate)
        {
            if (_subscriptions.Count >= MaxClients || _subscriptions.Count(s => s.SessionKey == sessionKey) >= MaxPerSession)
            {
                return null;
            }

            subscription = new HomeLiveSubscription(owner, sessionKey, Math.Clamp(_options.LiveClientQueue, 4, 1024), Detach) { Connected = _connected };
            _subscriptions.Add(subscription);
            CancelIdleLocked();
            if (_run == null)
            {
                StartLocked();
            }
        }

        _logger.LogInformation("A Home live stream opened ({Clients} open)", ClientCount);
        try
        {
            await EnsureViewAsync(owner, ct);
        }
        catch (OperationCanceledException)
        {
            subscription.Dispose();
            throw;
        }
        catch (Exception ex)
        {
            // Home Assistant being unreachable is expected; anything else (the prefs store failing) must not
            // leak the slot either. The stream still opens and asks the page to refresh once the home can be read.
            if (ex is HomeUnavailableException or HomeUpstreamException)
            {
                _logger.LogWarning("A Home live stream opened before the home could be read ({Kind})", ex.GetType().Name);
            }
            else
            {
                _logger.LogError(ex, "A Home live stream opened before the home could be read");
            }

            lock (_gate)
            {
                subscription.AwaitingView = !_views.ContainsKey(owner);
            }
        }

        return subscription;
    }

    /// <summary>
    /// Has the visible-device views rebuilt soon (after the Owner saved their choices), so a hide or a rename takes
    /// effect on open streams at once and not at the next periodic refresh
    /// </summary>
    public void MarkViewsDirty() => ScheduleDirty();

    /// <summary>Closes every stream's source and the Home Assistant connection (host shutdown)</summary>
    /// <param name="cancellationToken">Gives up waiting for the connection to wind down</param>
    public async Task StopAsync(CancellationToken cancellationToken)
    {
        Task? run;
        lock (_gate)
        {
            CancelIdleLocked();
            run = _run;
            StopLocked();
        }

        if (run != null)
        {
            try
            {
                await run.WaitAsync(StopWait, cancellationToken);
            }
            catch (Exception ex) when (ex is TimeoutException or OperationCanceledException)
            {
                _logger.LogWarning("The Home live connection did not stop in time");
            }
        }
    }

    /// <inheritdoc />
    public async ValueTask DisposeAsync() => await StopAsync(CancellationToken.None);

    private void Detach(HomeLiveSubscription subscription)
    {
        lock (_gate)
        {
            _subscriptions.Remove(subscription);
            if (!_subscriptions.Any(s => s.Owner == subscription.Owner))
            {
                _views.Remove(subscription.Owner);
            }

            if (_subscriptions.Count == 0)
            {
                StartIdleLocked();
            }
        }

        _logger.LogInformation("A Home live stream closed");
    }

    private void StartLocked()
    {
        var cts = new CancellationTokenSource();
        var generation = ++_generation;
        _runCts = cts;
        _run = Task.Run(() => RunAsync(generation, cts.Token));
    }

    private void StopLocked()
    {
        _generation++;
        _runCts?.Cancel();
        _runCts = null;
        _run = null;
        _connected = false;
        _everConnected = false;
        _state.Reset();
    }

    private void StartIdleLocked()
    {
        var cts = new CancellationTokenSource();
        _idleCts = cts;
        _ = IdleAsync(cts);
    }

    private void CancelIdleLocked()
    {
        _idleCts?.Cancel();
        _idleCts = null;
    }

    /// <summary>Closes the Home Assistant connection when no stream came back within <c>Home:LiveIdleSeconds</c></summary>
    private async Task IdleAsync(CancellationTokenSource cts)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(Math.Clamp(_options.LiveIdleSeconds, 1, 600)), cts.Token);
        }
        catch (OperationCanceledException)
        {
            return;
        }

        lock (_gate)
        {
            if (ReferenceEquals(_idleCts, cts) && _subscriptions.Count == 0)
            {
                _idleCts = null;
                StopLocked();
                _logger.LogInformation("No Home live stream is open; the Home Assistant connection was closed");
            }
        }
    }

    private async Task RunAsync(int generation, CancellationToken ct)
    {
        var views = Task.Run(() => ViewLoopAsync(ct), CancellationToken.None);
        var attempt = 0;
        try
        {
            while (!ct.IsCancellationRequested)
            {
                var established = false;
                try
                {
                    await using var socket = await _sockets.ConnectAsync(ct);
                    using var subscription = await socket.SubscribeAsync("subscribe_entities", null, ct);
                    if (generation != Volatile.Read(ref _generation))
                    {
                        return;
                    }

                    _state.Reset();
                    await foreach (var message in subscription.Events.ReadAllAsync(ct))
                    {
                        if (generation != Volatile.Read(ref _generation))
                        {
                            return;
                        }

                        var change = _state.Apply(message);
                        if (!established)
                        {
                            established = true;
                            attempt = 0;
                            OnEstablished(generation);
                            continue;
                        }

                        Publish(change, generation);
                    }

                    _logger.LogWarning("The Home Assistant live connection ended");
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    return;
                }
                catch (HomeAuthRefusedException)
                {
                    // Retrying with the same token cannot work; the next stream that opens tries again
                    _logger.LogError("Home Assistant refused the access token; the live feed stopped until a stream opens again");
                    return;
                }
                catch (Exception ex) when (ex is HomeUnavailableException or HomeUpstreamException)
                {
                    _logger.LogWarning("The Home Assistant live connection failed ({Kind})", ex.GetType().Name);
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "The Home Assistant live connection failed unexpectedly");
                }

                OnLost(generation);
                attempt++;
                var delay = BackoffDelay(attempt, _options.LiveReconnectBaseMilliseconds, _options.LiveReconnectMaxMilliseconds, Random.Shared.NextDouble());
                _logger.LogInformation("Reconnecting to Home Assistant in {Delay} ms (attempt {Attempt})", (int)delay.TotalMilliseconds, attempt);
                await Task.Delay(delay, ct);
            }
        }
        catch (OperationCanceledException)
        {
            // Stopped: no stream is open
        }
        finally
        {
            OnLost(generation);
            lock (_gate)
            {
                if (generation == _generation)
                {
                    _run = null;
                    _runCts?.Cancel();
                    _runCts = null;
                }
            }

            try
            {
                await views;
            }
            catch (OperationCanceledException)
            {
                // The view loop was cancelled with the run
            }
        }
    }

    /// <summary>The link is up and the full state arrived: tell the streams; after a reconnect they re-read everything</summary>
    private void OnEstablished(int generation)
    {
        bool reconnect;
        lock (_gate)
        {
            if (generation != _generation)
            {
                return;
            }

            reconnect = _everConnected;
            _everConnected = true;
            _connected = true;
            PublishAllLocked(StatusEvent(true));
            if (reconnect)
            {
                PublishAllLocked(HomeLiveEvent.Refresh);
            }
        }

        _logger.LogInformation("The Home Assistant live connection is up ({Entities} entities{Again})", _state.Count, reconnect ? ", again" : string.Empty);
        if (reconnect)
        {
            ScheduleDirty();
        }
    }

    private void OnLost(int generation)
    {
        lock (_gate)
        {
            if (generation != _generation || !_connected)
            {
                return;
            }

            _connected = false;
            PublishAllLocked(StatusEvent(false));
        }
    }

    private static HomeLiveEvent StatusEvent(bool connected) => new("status", connected ? "{\"connected\":true}" : "{\"connected\":false}");

    private void PublishAllLocked(HomeLiveEvent e)
    {
        foreach (var s in _subscriptions)
        {
            s.TryPublish(e);
        }
    }

    /// <summary>Sends each changed entity to the streams that may see it</summary>
    private void Publish(HomeLiveChange change, int generation)
    {
        if (change.DirectoryMayHaveChanged)
        {
            ScheduleDirty();
        }

        if (change.Changed.Count == 0)
        {
            return;
        }

        List<(string Owner, OwnerView View)> owners;
        lock (_gate)
        {
            owners = _views.Where(v => _subscriptions.Any(s => s.Owner == v.Key)).Select(v => (v.Key, v.Value)).ToList();
        }

        foreach (var (owner, view) in owners)
        {
            foreach (var entityId in change.Changed)
            {
                if (BuildPatch(view, entityId) is not { } json || view.LastSent.TryGetValue(entityId, out var last) && last == json)
                {
                    continue;
                }

                view.LastSent[entityId] = json;
                var e = new HomeLiveEvent("entity", json);
                lock (_gate)
                {
                    // A loop that was stopped and replaced (idle close, then a quick re-attach) must not publish
                    if (generation != _generation)
                    {
                        return;
                    }

                    foreach (var s in _subscriptions)
                    {
                        if (s.Owner == owner)
                        {
                            s.TryPublish(e);
                        }
                    }
                }
            }
        }
    }

    /// <summary>
    /// The JSON patch for one entity, or null when the owner may not see it. The attributes pass through
    /// 23.16's allow-list and the picture is Echo's own image path; for a Switcher heater's switch and shutdown
    /// sensor the device's <c>autoOff</c> is included (null when it is off).
    /// </summary>
    private string? BuildPatch(OwnerView view, string entityId)
    {
        if (!view.Entities.TryGetValue(entityId, out var visible) || !_state.TryGet(entityId, out var live))
        {
            return null;
        }

        var (device, entity) = visible;
        var attributes = HomeAttributes.Filter(entity.Domain, live.State, live.Attributes);
        var picture = (entity.Domain != "camera" || (entity.Platform == HomeFence.DreamePlatform && entity.TranslationKey == HomeDreame.MapKey))
            && live.Attributes.TryGetValue("entity_picture", out var p) && p.ValueKind == JsonValueKind.String
            && HomeImagePath.For(entityId, p.GetString()) != null
            ? $"/api/home/v2/entities/{entityId}/image"
            : null;
        var heater = HeaterOf(device, entityId);
        HomeAutoOff? autoOff = null;
        if (heater != null)
        {
            _state.TryGet(heater.Value.Switch, out var heaterState);
            var sensor = heater.Value.Sensor != null && _state.TryGet(heater.Value.Sensor, out var sensorState) ? sensorState.State : null;
            autoOff = heaterState == null ? null
                : HomeRules.AutoOff(_time.GetUtcNow(), heaterState.State, heaterState.LastChanged, HomeFence.MaxTimerMinutes, sensor);
        }

        using var stream = new MemoryStream();
        using (var w = new Utf8JsonWriter(stream))
        {
            w.WriteStartObject();
            w.WriteString("deviceId", device.Id);
            w.WriteString("entityId", entityId);
            w.WriteString("state", live.State);
            w.WriteBoolean("available", live.State is not ("unavailable" or "unknown"));
            if (live.LastChanged is { } changed)
            {
                w.WriteString("lastChanged", changed);
            }
            else
            {
                w.WriteNull("lastChanged");
            }

            w.WritePropertyName("attributes");
            JsonSerializer.Serialize(w, attributes);
            if (picture != null)
            {
                w.WriteString("picture", picture);
            }

            if (heater != null)
            {
                if (autoOff == null)
                {
                    w.WriteNull("autoOff");
                }
                else
                {
                    w.WriteStartObject("autoOff");
                    w.WriteString("at", autoOff.At);
                    w.WriteNumber("secondsLeft", autoOff.SecondsLeft);
                    w.WriteEndObject();
                }
            }

            w.WriteEndObject();
        }

        return Encoding.UTF8.GetString(stream.ToArray());
    }

    /// <summary>The Switcher heater of a device when the entity is its switch or its shutdown sensor (as the snapshot finds them)</summary>
    private static (string Switch, string? Sensor)? HeaterOf(HomeDeviceView device, string entityId)
    {
        var heater = device.Entities.FirstOrDefault(e => e.Domain == "switch" && e.Platform == HomeFence.SwitcherPlatform && !e.IsDetail);
        if (heater == null)
        {
            return null;
        }

        var sensor = device.Entities.FirstOrDefault(e => e.Domain == "sensor" && e.SourceDeviceId == heater.SourceDeviceId
            && e.EntityId.EndsWith("_shutdown_time", StringComparison.Ordinal))?.EntityId;
        return entityId == heater.EntityId || entityId == sensor ? (heater.EntityId, sensor) : null;
    }

    private void ScheduleDirty()
    {
        if (Interlocked.Exchange(ref _dirty, 1) == 0)
        {
            try
            {
                _kick.Release();
            }
            catch (SemaphoreFullException)
            {
                // Already kicked
            }
        }
    }

    /// <summary>
    /// Re-reads the Owner's choices and the visible devices every <c>Home:LiveViewRefreshSeconds</c>, and soon
    /// after the registries may have changed, so a device hidden or added mid-stream is noticed
    /// </summary>
    private async Task ViewLoopAsync(CancellationToken ct)
    {
        var period = TimeSpan.FromSeconds(Math.Clamp(_options.LiveViewRefreshSeconds, 1, 300));
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var kicked = await _kick.WaitAsync(period, ct);
                if (kicked)
                {
                    await Task.Delay(DirtyDebounce, ct);
                    Interlocked.Exchange(ref _dirty, 0);
                }

                await RebuildAsync(null, kicked, ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex) when (ex is HomeUnavailableException or HomeUpstreamException)
            {
                _logger.LogDebug("The Home live view could not be refreshed ({Kind})", ex.GetType().Name);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "The Home live view refresh failed unexpectedly");
            }
        }
    }

    private async Task EnsureViewAsync(string owner, CancellationToken ct)
    {
        lock (_gate)
        {
            if (_views.ContainsKey(owner))
            {
                return;
            }
        }

        await RebuildAsync(new[] { owner }, false, ct);
    }

    /// <summary>
    /// Builds the visible-entity view of the given owners (all with open streams when null) from the
    /// registries and the live states. A changed view, or a first view for a stream that opened without one,
    /// sends that owner's streams a <c>refresh</c>.
    /// </summary>
    private async Task RebuildAsync(IReadOnlyCollection<string>? only, bool forceRegistries, CancellationToken ct)
    {
        await _buildLock.WaitAsync(ct);
        try
        {
            string[] owners;
            lock (_gate)
            {
                owners = only?.ToArray() ?? _subscriptions.Select(s => s.Owner).Distinct().ToArray();
            }

            if (owners.Length == 0)
            {
                return;
            }

            var raw = await RegistriesAsync(forceRegistries, ct);
            var now = _time.GetUtcNow();
            var states = new Dictionary<string, HaState>(raw.States, StringComparer.Ordinal);
            foreach (var (id, live) in _state.Snapshot())
            {
                states[id] = new HaState(id, live.State, live.LastChanged, live.Attributes);
            }

            var merged = new HomeRawData(now, raw.Areas, raw.Devices, raw.Entities, states);
            var legacy = _options.Devices.Select(d => (d.EntityId ?? string.Empty).Trim()).ToHashSet(StringComparer.Ordinal);
            foreach (var owner in owners)
            {
                HomePrefs prefs;
                using (var scope = _scopes.CreateScope())
                {
                    prefs = await scope.ServiceProvider.GetRequiredService<IHomePrefsStore>().GetAsync(owner, ct);
                }

                Install(owner, OwnerView.From(HomeSnapshot.Build(merged, prefs, legacy, now)));
            }
        }
        finally
        {
            _buildLock.Release();
        }
    }

    private async Task<HomeRawData> RegistriesAsync(bool force, CancellationToken ct)
    {
        var now = _time.GetUtcNow();
        if (!force && _raw != null && now - _rawAt < RegistryMaxAge)
        {
            return _raw;
        }

        _raw = await _directory.GetAsync(force, ct);
        _rawAt = now;
        return _raw;
    }

    private void Install(string owner, OwnerView view)
    {
        lock (_gate)
        {
            if (!_subscriptions.Any(s => s.Owner == owner))
            {
                return;
            }

            var changed = false;
            if (_views.TryGetValue(owner, out var old))
            {
                view.LastSent = old.LastSent;
                changed = old.Signature != view.Signature;
            }

            _views[owner] = view;
            foreach (var s in _subscriptions.Where(s => s.Owner == owner))
            {
                if (changed || s.AwaitingView)
                {
                    s.AwaitingView = false;
                    s.TryPublish(HomeLiveEvent.Refresh);
                }
            }
        }
    }

    /// <summary>What one Owner may see: the visible entities with their device, and a signature of the layout</summary>
    private sealed class OwnerView
    {
        private OwnerView(Dictionary<string, (HomeDeviceView, HomeEntityView)> entities, string signature)
        {
            Entities = entities;
            Signature = signature;
        }

        public Dictionary<string, (HomeDeviceView Device, HomeEntityView Entity)> Entities { get; }

        /// <summary>Device ids, names, rooms, order, control and entity ids; a different signature means the page must re-read the state</summary>
        public string Signature { get; }

        /// <summary>The last patch sent per entity, so an unchanged one (attribute noise) is not sent again</summary>
        public System.Collections.Concurrent.ConcurrentDictionary<string, string> LastSent { get; set; } = new(StringComparer.Ordinal);

        public static OwnerView From(HomeSnapshot snapshot)
        {
            var entities = new Dictionary<string, (HomeDeviceView, HomeEntityView)>(StringComparer.Ordinal);
            var signature = new StringBuilder();
            foreach (var d in snapshot.Devices)
            {
                signature.Append(d.Id).Append('~').Append(d.Name).Append('~').Append(d.Room).Append('~').Append(d.Order).Append('~').Append(d.ControlEnabled).Append('~');
                foreach (var e in d.Entities)
                {
                    entities[e.EntityId] = (d, e);
                    signature.Append(e.EntityId).Append(e.ControlEnabled ? '+' : '-').Append(',');
                }

                signature.Append('|');
            }

            return new OwnerView(entities, signature.ToString());
        }
    }
}
