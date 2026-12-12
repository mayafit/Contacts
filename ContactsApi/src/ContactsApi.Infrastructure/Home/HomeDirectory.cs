/**
 * @fileoverview Reads Home Assistant's areas, devices, entities and states over the WebSocket API
 * (Epic 23, AD-59 rule 4) and keeps the answer for a few seconds. Registries and states are never
 * copied into Postgres; the cache is memory only, shared by every caller, and refreshed by one
 * request at a time.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Globalization;
using System.Text.Json;
using Microsoft.Extensions.Logging;

namespace ContactsApi.Infrastructure.Home;

/// <summary>The directory's source of raw registry and state data, with a short cache</summary>
public class HomeDirectory
{
    private readonly IHomeAssistantSocketFactory _sockets;
    private readonly HomeOptions _options;
    private readonly TimeProvider _time;
    private readonly ILogger<HomeDirectory> _logger;
    private readonly object _gate = new();
    private HomeRawData? _cached;
    private DateTimeOffset _cachedAt;
    private int _generation;
    private (Task<HomeRawData> Task, int Generation)? _inflight;

    /// <summary>Creates the directory</summary>
    public HomeDirectory(IHomeAssistantSocketFactory sockets, HomeOptions options, TimeProvider time, ILogger<HomeDirectory> logger)
    {
        _sockets = sockets;
        _options = options;
        _time = time;
        _logger = logger;
    }

    /// <summary>
    /// The registries and states, from the cache when younger than <c>Home:DirectoryCacheSeconds</c>;
    /// concurrent callers share one refresh.
    /// </summary>
    /// <param name="fresh">Ignore the cache: an answer read after this call began (after an action)</param>
    /// <param name="ct">Cancels this caller's wait, not the shared refresh</param>
    /// <exception cref="HomeUnavailableException">Home Assistant cannot be reached</exception>
    /// <exception cref="HomeUpstreamException">Home Assistant refused a registry command</exception>
    public Task<HomeRawData> GetAsync(bool fresh, CancellationToken ct)
    {
        Task<HomeRawData> task;
        lock (_gate)
        {
            var ttl = TimeSpan.FromSeconds(Math.Clamp(_options.DirectoryCacheSeconds, 1, 300));
            if (fresh)
            {
                _generation++;
                _cached = null;
            }
            else if (_cached != null && _time.GetUtcNow() - _cachedAt < ttl)
            {
                return Task.FromResult(_cached);
            }

            if (_inflight is not { } running || running.Generation != _generation)
            {
                var generation = _generation;
                _inflight = (Task.Run(() => RefreshAsync(generation)), generation);
            }

            task = _inflight.Value.Task;
        }

        return task.WaitAsync(ct);
    }

    private async Task<HomeRawData> RefreshAsync(int generation)
    {
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(Math.Clamp(_options.SocketCommandTimeoutSeconds, 1, 120) * 4));
            await using var socket = await _sockets.ConnectAsync(timeout.Token);
            var areas = socket.SendCommandAsync("config/area_registry/list", null, timeout.Token);
            var devices = socket.SendCommandAsync("config/device_registry/list", null, timeout.Token);
            var entities = socket.SendCommandAsync("config/entity_registry/list", null, timeout.Token);
            var states = socket.SendCommandAsync("get_states", null, timeout.Token);
            var raw = new HomeRawData(_time.GetUtcNow(), ParseAreas(await areas), ParseDevices(await devices),
                ParseEntities(await entities), ParseStates(await states));
            lock (_gate)
            {
                if (generation == _generation)
                {
                    _cached = raw;
                    _cachedAt = raw.FetchedAt;
                }
            }

            _logger.LogDebug("Home directory read: {Devices} devices, {Entities} entities, {States} states", raw.Devices.Count, raw.Entities.Count, raw.States.Count);
            return raw;
        }
        catch (OperationCanceledException)
        {
            throw new HomeUnavailableException("Home Assistant did not answer in time.");
        }
        finally
        {
            lock (_gate)
            {
                if (_inflight is { } running && running.Generation == generation)
                {
                    _inflight = null;
                }
            }
        }
    }

    /// <summary>The areas by id</summary>
    public static IReadOnlyDictionary<string, string> ParseAreas(JsonElement result)
    {
        var areas = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var a in Objects(result))
        {
            if (Str(a, "area_id") is { } id && Str(a, "name") is { } name)
            {
                areas[id] = name;
            }
        }

        return areas;
    }

    /// <summary>The devices of the device registry</summary>
    public static IReadOnlyList<HaRawDevice> ParseDevices(JsonElement result) =>
        Objects(result).Where(d => Str(d, "id") != null).Select(d => new HaRawDevice(
            Str(d, "id")!, Str(d, "name"), Str(d, "name_by_user"), Str(d, "area_id"), Str(d, "entry_type"),
            Str(d, "disabled_by") != null, Str(d, "manufacturer"), Str(d, "model"))).ToList();

    /// <summary>The entities of the entity registry</summary>
    public static IReadOnlyList<HaRawEntity> ParseEntities(JsonElement result) =>
        Objects(result).Where(e => Str(e, "entity_id") != null).Select(e => new HaRawEntity(
            Str(e, "entity_id")!, Str(e, "platform"), Str(e, "device_id"), Str(e, "area_id"), Str(e, "entity_category"),
            Str(e, "disabled_by") != null, Str(e, "hidden_by") != null, Str(e, "name"), Str(e, "original_name"), Str(e, "unique_id"), Str(e, "translation_key"))).ToList();

    /// <summary>The states by entity id</summary>
    public static IReadOnlyDictionary<string, HaState> ParseStates(JsonElement result)
    {
        var states = new Dictionary<string, HaState>(StringComparer.Ordinal);
        foreach (var s in Objects(result))
        {
            if (Str(s, "entity_id") is not { } id)
            {
                continue;
            }

            var attributes = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
            if (s.TryGetProperty("attributes", out var attrs) && attrs.ValueKind == JsonValueKind.Object)
            {
                foreach (var p in attrs.EnumerateObject())
                {
                    attributes[p.Name] = p.Value;
                }
            }

            var changed = Str(s, "last_changed") is { } text
                && DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var t) ? t : (DateTimeOffset?)null;
            states[id] = new HaState(id, Str(s, "state") ?? "unknown", changed, attributes);
        }

        return states;
    }

    private static IEnumerable<JsonElement> Objects(JsonElement result) =>
        result.ValueKind == JsonValueKind.Array ? result.EnumerateArray().Where(e => e.ValueKind == JsonValueKind.Object) : Enumerable.Empty<JsonElement>();

    private static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
