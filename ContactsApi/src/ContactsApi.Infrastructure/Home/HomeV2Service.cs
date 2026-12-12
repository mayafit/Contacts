/**
 * @fileoverview The Home module's v2 operations (Epic 23, AD-59 rule 6): the discovered state, a
 * fenced action, a history series, the Owner's choices and the artwork proxy. Nothing is stored
 * except the Owner's choices; Home Assistant is the only source of devices and state.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Text.Json;
using Microsoft.Extensions.Logging;

namespace ContactsApi.Infrastructure.Home;

/// <summary>An entity as the browser gets it</summary>
/// <param name="EntityId">Home Assistant's entity id (the id the action and history endpoints take)</param>
/// <param name="Name">Display name, without the device's name in front</param>
/// <param name="Domain">switch, light, media_player, sensor ...</param>
/// <param name="State">Home Assistant's state text</param>
/// <param name="Available">False when the state is unavailable or unknown</param>
/// <param name="LastChanged">When the state last changed</param>
/// <param name="Category">config, diagnostic or null; those are read-only details</param>
/// <param name="ReadOnly">True when no action is allowed</param>
/// <param name="Actions">The action names the action endpoint accepts for this entity right now</param>
/// <param name="Attributes">The allow-listed attributes of its domain</param>
/// <param name="Picture">The v2 image endpoint path when the entity has artwork; never a Home Assistant link</param>
/// <param name="Key">A Dreame vacuum's sensors and map camera: the integration's key for the entity (<c>cleaning_progress</c>, <c>map</c>); null elsewhere</param>
public record HomeV2Entity(
    string EntityId, string Name, string Domain, string State, bool Available, DateTimeOffset? LastChanged,
    string? Category, bool ReadOnly, IReadOnlyList<string> Actions, IReadOnlyDictionary<string, JsonElement> Attributes, string? Picture,
    string? Key = null);

/// <summary>A device as the browser gets it</summary>
/// <param name="Id">The Home Assistant device id (of the first of the merged devices)</param>
/// <param name="Name">Owner's name, else Home Assistant's</param>
/// <param name="Room">Owner's room, else the area, else Other</param>
/// <param name="Kind">The domain that leads: climate, vacuum, media_player, light, fan, switch, remote, sensor ...</param>
/// <param name="Order">The Owner's order (1000 when not set)</param>
/// <param name="Hidden">True only in the hidden list</param>
/// <param name="ControlEnabled">True when control is on for at least one merged device; each entity's actions say what is allowed</param>
/// <param name="Available">Whether the primary entity is available</param>
/// <param name="Manufacturer">Home Assistant's manufacturer text</param>
/// <param name="Model">Home Assistant's model text</param>
/// <param name="PrimaryEntityId">The entity a tile's tap acts on; null when the device has only details</param>
/// <param name="AutoOff">A Switcher device's time left (the lower of its sensor and 90 minutes minus time on)</param>
/// <param name="SourceDeviceIds">The Home Assistant devices merged into this one (the ids the Owner's choices are keyed by)</param>
/// <param name="Entities">Its entities, primary first, details last</param>
public record HomeV2Device(
    string Id, string Name, string Room, string Kind, int Order, bool Hidden, bool ControlEnabled, bool Available,
    string? Manufacturer, string? Model, string? PrimaryEntityId, HomeAutoOff? AutoOff,
    IReadOnlyList<string> SourceDeviceIds, IReadOnlyList<HomeV2Entity> Entities);

/// <summary>A room and its devices' ids in display order</summary>
public record HomeV2Room(string Name, IReadOnlyList<string> DeviceIds);

/// <summary>The whole home: rooms, devices, the hidden devices, and what belongs to no device</summary>
public record HomeV2State(
    DateTimeOffset FetchedAt, IReadOnlyList<HomeV2Room> Rooms, IReadOnlyList<HomeV2Device> Devices,
    IReadOnlyList<HomeV2Device> HiddenDevices, HomeWhole Home);

/// <summary>One point of a history series</summary>
public record HomeV2HistoryPoint(DateTimeOffset At, string State);

/// <summary>A history series of one entity</summary>
public record HomeV2History(string EntityId, IReadOnlyList<HomeV2HistoryPoint> Points);

/// <summary>The v2 operations, called by the controller</summary>
public class HomeV2Service
{
    /// <summary>The most hours of history asked for</summary>
    public const int MaxHistoryHours = 48;

    /// <summary>The most points of a series returned</summary>
    public const int MaxHistoryPoints = 300;

    private readonly HomeDirectory _directory;
    private readonly HomeLiveFeed _live;
    private readonly HomeFence _fence;
    private readonly HomeAssistantClient _client;
    private readonly HomeImageCache _images;
    private readonly IHomePrefsStore _prefs;
    private readonly HomeOptions _options;
    private readonly TimeProvider _time;
    private readonly ILogger<HomeV2Service> _logger;

    /// <summary>Creates the service</summary>
    public HomeV2Service(HomeDirectory directory, HomeLiveFeed live, HomeFence fence, HomeAssistantClient client, IHomePrefsStore prefs,
        HomeOptions options, TimeProvider time, ILogger<HomeV2Service> logger, HomeImageCache images)
    {
        _directory = directory;
        _live = live;
        _fence = fence;
        _client = client;
        _images = images;
        _prefs = prefs;
        _options = options;
        _time = time;
        _logger = logger;
    }

    /// <summary>Rooms, devices, whole-home data and the hidden devices</summary>
    /// <param name="owner">The signed-in admin (their choices apply)</param>
    /// <param name="includeHidden">Also list the devices the Owner hid, so they can be shown again</param>
    /// <param name="ct">Cancellation</param>
    public async Task<HomeV2State> GetStateAsync(string owner, bool includeHidden, CancellationToken ct)
    {
        var snapshot = await BuildAsync(owner, fresh: false, ct);
        return new HomeV2State(snapshot.FetchedAt,
            snapshot.Rooms.Select(r => new HomeV2Room(r.Name, r.DeviceIds)).ToList(),
            snapshot.Devices.Select(d => ToDto(d, readOnly: false)).ToList(),
            includeHidden ? snapshot.HiddenDevices.Select(d => ToDto(d, readOnly: true)).ToList() : Array.Empty<HomeV2Device>(),
            snapshot.Whole);
    }

    /// <summary>
    /// Runs one action through the fence and returns the device re-read.
    /// </summary>
    /// <param name="owner">Who asked (logged with the entity and action, never the token)</param>
    /// <param name="entityId">The entity id from the URL</param>
    /// <param name="action">The action from the URL</param>
    /// <param name="body">The optional body, typed per action by the fence</param>
    /// <param name="ct">Cancellation</param>
    /// <exception cref="HomeInvalidInputException">The fence refused; Home Assistant was not called</exception>
    /// <exception cref="HomeRateLimitedException">Another action on this entity ran less than two seconds ago</exception>
    public async Task<HomeV2Device> ActAsync(string owner, string entityId, string action, JsonElement? body, CancellationToken ct)
    {
        var snapshot = await BuildAsync(owner, fresh: false, ct);
        var plan = _fence.Plan(snapshot, entityId, action, body);
        _fence.TakeSlot(plan.Entity.EntityId);
        _logger.LogInformation("Home action {Action} on {EntityId} by Owner {OwnerId}", action, plan.Entity.EntityId, owner);
        await _client.CallServiceAsync(plan.Call, ct);
        try
        {
            var after = await BuildAsync(owner, fresh: true, ct);
            return ToDto(after.FindDevice(plan.Device.Id) ?? plan.Device, readOnly: false);
        }
        catch (Exception ex) when (ex is HomeUnavailableException or HomeUpstreamException)
        {
            // The action already happened; a failed re-read must not look like a failed action
            _logger.LogWarning(ex, "Home action {Action} on {EntityId} ran but the device could not be re-read", action, plan.Entity.EntityId);
            return ToDto(plan.Device, readOnly: false);
        }
    }

    /// <summary>A downsampled series for one visible entity</summary>
    /// <exception cref="HomeInvalidInputException">The entity is not one the tab shows, or hours is out of range</exception>
    public async Task<HomeV2History> GetHistoryAsync(string owner, string entityId, int hours, CancellationToken ct)
    {
        if (hours is < 1 or > MaxHistoryHours)
        {
            throw new HomeInvalidInputException($"hours must be 1 to {MaxHistoryHours}.");
        }

        var snapshot = await BuildAsync(owner, fresh: false, ct);
        if (!HomeFence.IsValidEntityId(entityId) || !snapshot.TryFindEntity(entityId, out _, out _))
        {
            throw new HomeInvalidInputException("Unknown entity.");
        }

        var now = _time.GetUtcNow();
        var points = await _client.GetHistoryAsync(entityId, now.AddHours(-hours), now, MaxHistoryPoints, ct);
        return new HomeV2History(entityId, points.Select(p => new HomeV2HistoryPoint(p.At, p.State)).ToList());
    }

    /// <summary>The Owner's choices as stored (empty when none)</summary>
    public async Task<JsonElement> GetPrefsAsync(string owner, CancellationToken ct) => (await _prefs.GetAsync(owner, ct)).ToJson();

    /// <summary>
    /// Validates and stores the Owner's choices, and returns them as stored. Device ids must be in Home Assistant's
    /// device registry (or already in the stored choices, so a device removed from Home Assistant does not make
    /// every later save fail).
    /// </summary>
    /// <exception cref="HomeInvalidInputException">The document is outside the schema, or names a device that does not exist</exception>
    public async Task<JsonElement> SavePrefsAsync(string owner, JsonElement document, CancellationToken ct)
    {
        var prefs = HomePrefs.Parse(document);
        var stored = await _prefs.GetAsync(owner, ct);
        var registry = await _directory.GetAsync(false, ct);
        var known = registry.Devices.Select(d => d.Id).ToHashSet(StringComparer.Ordinal);
        if (prefs.Devices.Keys.Any(id => !known.Contains(id) && !stored.Devices.ContainsKey(id)))
        {
            throw new HomeInvalidInputException("Unknown device.");
        }

        await _prefs.SaveAsync(owner, prefs, ct);
        _live.MarkViewsDirty();
        _logger.LogInformation("Home choices saved by Owner {OwnerId}: {Devices} devices", owner, prefs.Devices.Count);
        return prefs.ToJson();
    }

    /// <summary>
    /// The picture of one visible entity, fetched from Home Assistant's own proxy path read from the
    /// entity's current state. The request names only an entity id, never a URL.
    /// A camera is served only when it is a Dreame vacuum's live map (never a saved map or any other camera),
    /// and that picture is reused for <see cref="HomeImageCache.Ttl"/> so open panels do not make Home Assistant re-render it.
    /// </summary>
    /// <exception cref="HomeNotFoundException">Unknown or hidden entity, a camera that is not a live map, no picture, a path outside the allowed proxies, or not a picture</exception>
    public async Task<HaImage> GetImageAsync(string owner, string entityId, CancellationToken ct)
    {
        var snapshot = await BuildAsync(owner, fresh: false, ct);
        if (!HomeFence.IsValidEntityId(entityId) || !snapshot.TryFindEntity(entityId, out var device, out var entity))
        {
            throw new HomeNotFoundException();
        }

        if (entity.Domain == "camera")
        {
            if (!HomeDreame.IsLiveMapCamera(device, entity))
            {
                throw new HomeNotFoundException();
            }

            var map = await _images.GetOrFetchAsync(entityId, () => FetchImageAsync(entityId, ct: default), ct) ?? throw new HomeNotFoundException();
            return map with { MaxAgeSeconds = (int)HomeImageCache.Ttl.TotalSeconds };
        }

        return await FetchImageAsync(entityId, ct) ?? throw new HomeNotFoundException();
    }

    private async Task<HaImage?> FetchImageAsync(string entityId, CancellationToken ct)
    {
        var state = await _client.GetStateAsync(entityId, ct);
        var picture = state != null && state.Attributes.TryGetValue("entity_picture", out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;
        var path = HomeImagePath.For(entityId, picture);
        return path == null ? null : await _client.GetImageAsync(path, HomeImagePath.MaxBytes, ct);
    }

    private async Task<HomeSnapshot> BuildAsync(string owner, bool fresh, CancellationToken ct)
    {
        var raw = await _directory.GetAsync(fresh, ct);
        var prefs = await _prefs.GetAsync(owner, ct);
        var legacy = _options.Devices.Select(d => (d.EntityId ?? string.Empty).Trim()).ToHashSet(StringComparer.Ordinal);
        return HomeSnapshot.Build(raw, prefs, legacy, _time.GetUtcNow());
    }

    private static HomeV2Device ToDto(HomeDeviceView d, bool readOnly)
    {
        var entities = d.Entities.Select(e => ToDto(e, readOnly)).ToList();
        var primary = entities.FirstOrDefault(e => e.Category == null);
        return new HomeV2Device(d.Id, d.Name, d.Room, d.Kind, d.Order, d.Hidden, d.ControlEnabled, primary?.Available ?? entities.Any(e => e.Available),
            d.Manufacturer, d.Model, primary?.EntityId, d.AutoOff, d.SourceDeviceIds, entities);
    }

    private static HomeV2Entity ToDto(HomeEntityView e, bool readOnly)
    {
        // A hidden device is listed only so it can be shown again: never controllable
        IReadOnlyList<string> actions = readOnly ? Array.Empty<string>() : HomeFence.AllowedActions(e);
        // A camera is served only as a Dreame live map (anything else is a 404), so no other camera gets a picture link
        var picture = (e.Domain != "camera" || (e.Platform == HomeFence.DreamePlatform && e.TranslationKey == HomeDreame.MapKey))
            && e.State.Attributes.TryGetValue("entity_picture", out var p) && p.ValueKind == JsonValueKind.String
            && HomeImagePath.For(e.EntityId, p.GetString()) != null
            ? $"/api/home/v2/entities/{e.EntityId}/image"
            : null;
        return new HomeV2Entity(e.EntityId, e.Name, e.Domain, e.State.State, e.State.State is not ("unavailable" or "unknown"), e.State.LastChanged,
            e.Category, actions.Count == 0, actions, HomeAttributes.Filter(e.Domain, e.State.State, e.State.Attributes), picture, e.TranslationKey);
    }
}
