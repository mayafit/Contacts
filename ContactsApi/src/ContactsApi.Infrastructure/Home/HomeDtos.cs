/**
 * @fileoverview The Home API's response and request shapes (the contract shared with the web app)
 * @module ContactsApi.Infrastructure.Home
 */
using System.Text.Json;

namespace ContactsApi.Infrastructure.Home;

/// <summary>When a device switches itself off</summary>
/// <param name="At">The moment</param>
/// <param name="SecondsLeft">Seconds until then, never negative</param>
public record HomeAutoOff(DateTimeOffset At, long SecondsLeft);

/// <summary>A device with its live state</summary>
public record HomeDeviceDto(
    string Id,
    string Label,
    string Room,
    string Kind,
    string EntityId,
    string State,
    bool Available,
    DateTimeOffset? LastChanged,
    HomeAutoOff? AutoOff,
    IReadOnlyDictionary<string, JsonElement> Attributes,
    IReadOnlyList<string> Actions);

/// <summary>The state of every device in the catalog</summary>
public record HomeStateResponse(DateTimeOffset FetchedAt, IReadOnlyList<HomeDeviceDto> Devices);

/// <summary>Who did something: owner, ai, echo, automation, device or unknown</summary>
public record HomeActor(string Kind, string Name);

/// <summary>One line of the activity feed</summary>
public record HomeActivityEntry(DateTimeOffset When, string DeviceId, string Label, string? State, string Message, HomeActor Actor);

/// <summary>The activity feed, newest first</summary>
public record HomeActivityResponse(IReadOnlyList<HomeActivityEntry> Entries);

/// <summary>Whether Home Assistant answers, its version and the last backup (null when unknown)</summary>
/// <param name="Reachable">Whether the REST API answered</param>
/// <param name="Version">Home Assistant's version</param>
/// <param name="LastBackupAt">Always null today</param>
/// <param name="CheckedAt">When this was read</param>
/// <param name="HomeAssistantAuth"><c>refused</c> when Home Assistant refuses Echo's access token over the WebSocket (rotate Home__AccessToken); null otherwise</param>
public record HomeHealthResponse(bool Reachable, string? Version, DateTimeOffset? LastBackupAt, DateTimeOffset CheckedAt, string? HomeAssistantAuth = null);

/// <summary>The optional body of an action; each action reads only its own field</summary>
public class HomeActionRequest
{
    /// <summary>turn_on_with_timer: 1..150</summary>
    public int? Minutes { get; set; }

    /// <summary>volume_set: 0..1</summary>
    public double? Volume { get; set; }

    /// <summary>select_source</summary>
    public string? Source { get; set; }

    /// <summary>set_hvac_mode</summary>
    public string? Mode { get; set; }

    /// <summary>set_temperature: 16..30</summary>
    public double? Temperature { get; set; }
}

/// <summary>A device state as Home Assistant reports it (the parts Echo reads)</summary>
public record HaState(string EntityId, string State, DateTimeOffset? LastChanged, IReadOnlyDictionary<string, JsonElement> Attributes);

/// <summary>One recorded state of an entity</summary>
public record HaHistoryPoint(DateTimeOffset At, string State);

/// <summary>A picture fetched from Home Assistant</summary>
/// <param name="ContentType">image/jpeg, image/png or image/webp</param>
/// <param name="Bytes">The picture</param>
/// <param name="MaxAgeSeconds">How long a browser may reuse it (a live map is reused only briefly)</param>
public record HaImage(string ContentType, byte[] Bytes, int MaxAgeSeconds = 60);

/// <summary>A logbook line as Home Assistant reports it</summary>
public record HaLogbookEntry(
    DateTimeOffset When,
    string? EntityId,
    string? State,
    string? Message,
    string? ContextUserId,
    string? ContextEventType,
    string? ContextDomain,
    string? ContextName);
