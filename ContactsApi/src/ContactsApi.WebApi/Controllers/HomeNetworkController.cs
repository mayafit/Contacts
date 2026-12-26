/**
 * @fileoverview REST API of the home network view: live counters, stability, devices, events,
 * speed tests and series from the collector, plus the Owner's device names and cleared alerts. Admin only; 404 unless both Home and Home:Network are on.
 * @module ContactsApi.WebApi.Controllers
 */
using System.Globalization;
using ContactsApi.Infrastructure.Home;
using ContactsApi.WebApi.Models.Responses;
using ContactsApi.WebApi.Services;
using Microsoft.AspNetCore.Mvc;

namespace ContactsApi.WebApi.Controllers;

/// <summary>
/// The network view. Query values are read as text and checked after the gate, so a caller who
/// may not see the view gets 404 whatever they send. Numbers out of range are clamped.
/// </summary>
[ApiController]
[Route("api/home/network")]
public class HomeNetworkController : HomeControllerBase
{
    private const int MaxBody = 4 * 1024;

    private readonly HomeNetworkClient _client;
    private readonly HomeNetworkService _service;
    private readonly HomeNetworkOptions _network;

    /// <summary>Creates the controller</summary>
    public HomeNetworkController(HomeNetworkClient client, HomeNetworkService service, HomeNetworkOptions network, HomeOptions options, AdminEmails admin,
        ILogger<HomeNetworkController> logger)
        : base(options, admin, logger)
    {
        _client = client;
        _service = service;
        _network = network;
    }

    /// <summary>The fast payload for polling</summary>
    [HttpGet("live")]
    public Task<IActionResult> Live() => RunNetwork(ct => _client.GetLiveAsync(ct));

    /// <summary>The overview</summary>
    [HttpGet("summary")]
    public Task<IActionResult> Summary() => RunNetwork((owner, ct) => _service.GetSummaryAsync(owner, ct));

    /// <summary>Uptime and outages of the last hours (1 to 168, default 24)</summary>
    [HttpGet("stability")]
    public Task<IActionResult> Stability([FromQuery] string? hours = null) =>
        RunNetwork(ct => _client.GetStabilityAsync(Number(hours, "hours", 24, 168), ct));

    /// <summary>Every known device</summary>
    [HttpGet("devices")]
    public Task<IActionResult> Devices() => RunNetwork((owner, ct) => _service.GetDevicesAsync(owner, ct));

    /// <summary>Ports, services and observed protocols of one device</summary>
    [HttpGet("devices/{mac}/details")]
    public Task<IActionResult> Details(string mac) => RunNetwork(ct => _client.GetDetailsAsync(Mac(mac), ct));

    /// <summary>Saves the Owner's name, type and tags for a device: <c>{ name, kind, tags }</c>; empty values forget them</summary>
    [HttpPut("devices/{mac}")]
    [RequestSizeLimit(MaxBody)]
    public Task<IActionResult> SaveDevice(string mac) =>
        RunNetwork(async (owner, ct) => await _service.SaveDeviceAsync(owner, Mac(mac), await BodyAsync(), ct));

    /// <summary>Clears alerts: <c>{ through: {id, at} }</c> for that one and everything older, or <c>{ event: {id, at} }</c></summary>
    [HttpPost("alerts/clear")]
    [RequestSizeLimit(MaxBody)]
    public Task<IActionResult> ClearAlerts() => RunNetwork(async (owner, ct) =>
    {
        await _service.ClearAlertsAsync(owner, await BodyAsync(), ct);
        return new { cleared = true };
    });

    /// <summary>Brings every cleared alert back</summary>
    [HttpDelete("alerts/cleared")]
    public Task<IActionResult> RestoreAlerts() => RunNetwork(async (owner, ct) =>
    {
        await _service.RestoreAlertsAsync(owner, ct);
        return new { cleared = false };
    });

    /// <summary>Speed tests of the last hours (1 to 720, default 24)</summary>
    [HttpGet("speedtests")]
    public Task<IActionResult> Speedtests([FromQuery] string? hours = null) =>
        RunNetwork(ct => _client.GetSpeedtestsAsync(Number(hours, "hours", 24, 720), ct));

    /// <summary>Presence of one device over the last days (1 to 30, default 7)</summary>
    [HttpGet("devices/{mac}/history")]
    public Task<IActionResult> History(string mac, [FromQuery] string? days = null) =>
        RunNetwork(ct => _client.GetHistoryAsync(Mac(mac), Number(days, "days", 7, 30), ct));

    /// <summary>Recent events (limit 1 to 200, default 50), optionally after a moment</summary>
    [HttpGet("events")]
    public Task<IActionResult> Events([FromQuery] string? limit = null, [FromQuery] string? since = null) =>
        RunNetwork((owner, ct) => _service.GetEventsAsync(owner, Number(limit, "limit", 50, 200), Since(since), ct));

    /// <summary>5-minute buckets of latency, wan or devices over the last hours</summary>
    [HttpGet("timeseries")]
    public Task<IActionResult> Timeseries([FromQuery] string? metric = null, [FromQuery] string? hours = null) =>
        RunNetwork(ct => _client.GetTimeseriesAsync(
            metric is "latency" or "wan" or "devices" ? metric : throw new HomeInvalidInputException("metric must be latency, wan or devices."),
            Number(hours, "hours", 24, 168), ct));

    private async Task<System.Text.Json.JsonElement> BodyAsync() =>
        await ReadJsonAsync(MaxBody) ?? throw new HomeInvalidInputException("A JSON body is required.");

    private Task<IActionResult> RunNetwork<T>(Func<CancellationToken, Task<T>> operation) => RunNetwork((_, ct) => operation(ct));

    private Task<IActionResult> RunNetwork<T>(Func<string, CancellationToken, Task<T>> operation) =>
        RunResult(async owner =>
        {
            if (!_network.Enabled)
            {
                return Fail(StatusCodes.Status404NotFound, "NOT_FOUND", "Not found.");
            }

            try
            {
                return Ok(ApiResponse<T>.SuccessResponse(await operation(owner, HttpContext.RequestAborted)));
            }
            catch (HomeNetworkUnavailableException)
            {
                return Fail(StatusCodes.Status503ServiceUnavailable, "NETWORK_UNAVAILABLE", "The network monitor is not reachable right now.");
            }
            catch (HomeUnavailableException)
            {
                return Fail(StatusCodes.Status503ServiceUnavailable, "STORE_UNAVAILABLE", "The choices cannot be saved right now.");
            }
        });

    private static int Number(string? text, string name, int fallback, int max)
    {
        if (text == null)
        {
            return fallback;
        }

        return long.TryParse(text, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var value)
            ? (int)Math.Clamp(value, 1, max)
            : throw new HomeInvalidInputException($"{name} must be a whole number.");
    }

    private static string Mac(string mac) =>
        HomeNetworkPrefs.IsMac(mac) ? mac : throw new HomeInvalidInputException("mac must look like aa:bb:cc:dd:ee:ff.");

    private static DateTimeOffset? Since(string? since)
    {
        if (string.IsNullOrEmpty(since))
        {
            return null;
        }

        return DateTimeOffset.TryParse(since, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var value)
            ? value
            : throw new HomeInvalidInputException("since must be an ISO-8601 time.");
    }
}
