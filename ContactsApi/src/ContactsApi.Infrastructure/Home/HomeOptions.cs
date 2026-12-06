/**
 * @fileoverview Configuration of the Home module (Epic 23, AD-59): the Home Assistant
 * address, the access token (Vault only) and the device catalog
 * @module ContactsApi.Infrastructure.Home
 */
namespace ContactsApi.Infrastructure.Home;

/// <summary>The Home Assistant user ids that tell the activity feed who acted (not secrets)</summary>
public class HomeUsers
{
    /// <summary>The Owner's own Home Assistant user</summary>
    public string? Owner { get; set; }

    /// <summary>The user the AI assistant (voice, Claude) acts as</summary>
    public string? AiAssistant { get; set; }

    /// <summary>The non-admin user Echo itself acts as</summary>
    public string? Echo { get; set; }
}

/// <summary>One device as configured: the catalog is the only place an entity id comes from</summary>
public class HomeDeviceConfig
{
    /// <summary>The slug the API and the app use (never the entity id)</summary>
    public string Id { get; set; } = string.Empty;

    /// <summary>The Home Assistant entity id, e.g. <c>switch.water_heater</c></summary>
    public string EntityId { get; set; } = string.Empty;

    /// <summary>The room it is in</summary>
    public string Room { get; set; } = string.Empty;

    /// <summary>What the app shows</summary>
    public string Label { get; set; } = string.Empty;

    /// <summary>switch, media_player, climate or appliance (AD-59 rule 4)</summary>
    public string Kind { get; set; } = string.Empty;

    /// <summary>The auto-off rule in minutes (AD-58 rule 2), when the device has one</summary>
    public int? AutoOffMinutes { get; set; }

    /// <summary>
    /// The entity id of a timestamp sensor holding the moment the device switches itself off
    /// (the Switcher's <c>sensor.&lt;name&gt;_shutdown_time</c>), when the device has one
    /// </summary>
    public string? ShutdownSensorEntityId { get; set; }
}

/// <summary>
/// The Home module's settings (<c>Home:*</c>, in the cluster <c>Home__*</c>). The base URL comes
/// from configuration only, never from a request. The token is read from Vault
/// (<c>Home__AccessToken</c>) and must never be logged.
/// </summary>
public class HomeOptions
{
    /// <summary>The configuration section</summary>
    public const string Section = "Home";

    /// <summary>The in-cluster Home Assistant service</summary>
    public const string DefaultBaseUrl = "http://home-assistant.home-assistant.svc.cluster.local:8123";

    /// <summary>Off by default: every endpoint answers 404 and the app hides Home</summary>
    public bool Enabled { get; set; }

    /// <summary>Home Assistant's address</summary>
    public string BaseUrl { get; set; } = DefaultBaseUrl;

    /// <summary>The long-lived access token of the non-admin Home Assistant user <c>echo</c></summary>
    public string? AccessToken { get; set; }

    /// <summary>Home Assistant user ids for the activity feed</summary>
    public HomeUsers Users { get; set; } = new();

    /// <summary>How long the registries and states read over the WebSocket are reused (seconds, 1 to 300)</summary>
    public int DirectoryCacheSeconds { get; set; } = 10;

    /// <summary>How long one WebSocket command may take (seconds)</summary>
    public int SocketCommandTimeoutSeconds { get; set; } = 10;

    /// <summary>How many live streams (<c>GET /api/home/v2/live</c>) may be open at once, across all sessions (1 to 20)</summary>
    public int LiveMaxClients { get; set; } = 4;

    /// <summary>How many live streams one session (one sign-in) may have open (1 to 20)</summary>
    public int LiveMaxPerSession { get; set; } = 2;

    /// <summary>Seconds between heartbeat comments on an idle live stream (1 to 55; Cloudflare closes idle streams after about 100)</summary>
    public int LiveHeartbeatSeconds { get; set; } = 25;

    /// <summary>Seconds the Home Assistant connection stays open after the last live stream closed (1 to 600)</summary>
    public int LiveIdleSeconds { get; set; } = 60;

    /// <summary>Events queued per live stream before a slow client is told to refresh and its queue is reset (4 to 1024)</summary>
    public int LiveClientQueue { get; set; } = 64;

    /// <summary>First wait, in milliseconds, before reconnecting to Home Assistant; it doubles up to the maximum, with jitter</summary>
    public int LiveReconnectBaseMilliseconds { get; set; } = 1000;

    /// <summary>Longest wait, in milliseconds, between reconnect attempts</summary>
    public int LiveReconnectMaxMilliseconds { get; set; } = 60000;

    /// <summary>Seconds between re-reads of the Owner's choices and the visible devices while a stream is open (1 to 300)</summary>
    public int LiveViewRefreshSeconds { get; set; } = 10;

    /// <summary>
    /// The device catalog of the first Home release. It is retired as a source of devices (the
    /// directory discovers them); a device listed here that the directory finds counts as
    /// control-enabled until the Owner's choices say otherwise, so today's water heater keeps working.
    /// </summary>
    public List<HomeDeviceConfig> Devices { get; set; } = new();
}
