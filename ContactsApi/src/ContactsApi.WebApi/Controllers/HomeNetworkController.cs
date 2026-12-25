/**
 * @fileoverview Read-only REST API of the home network view: live counters, stability, devices,
 * events and series from the collector. Admin only; 404 unless both Home and Home:Network are on.
 * @module ContactsApi.WebApi.Controllers
 */
using System.Globalization;
using System.Text.RegularExpressions;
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
public partial class HomeNetworkController : HomeControllerBase
{
    private readonly HomeNetworkClient _client;
    private readonly HomeNetworkOptions _network;

    /// <summary>Creates the controller</summary>
    public HomeNetworkController(HomeNetworkClient client, HomeNetworkOptions network, HomeOptions options, AdminEmails admin,
        ILogger<HomeNetworkController> logger)
        : base(options, admin, logger)
    {
        _client = client;
        _network = network;
    }

    /// <summary>The fast payload for polling</summary>
    [HttpGet("live")]
    public Task<IActionResult> Live() => RunNetwork(ct => _client.GetLiveAsync(ct));

    /// <summary>The overview</summary>
    [HttpGet("summary")]
    public Task<IActionResult> Summary() => RunNetwork(ct => _client.GetSummaryAsync(ct));

    /// <summary>Uptime and outages of the last hours (1 to 168, default 24)</summary>
    [HttpGet("stability")]
    public Task<IActionResult> Stability([FromQuery] string? hours = null) =>
        RunNetwork(ct => _client.GetStabilityAsync(Number(hours, "hours", 24, 168), ct));

    /// <summary>Every known device</summary>
    [HttpGet("devices")]
    public Task<IActionResult> Devices() => RunNetwork(ct => _client.GetDevicesAsync(ct));

    /// <summary>Presence of one device over the last days (1 to 30, default 7)</summary>
    [HttpGet("devices/{mac}/history")]
    public Task<IActionResult> History(string mac, [FromQuery] string? days = null) =>
        RunNetwork(ct => _client.GetHistoryAsync(Mac(mac), Number(days, "days", 7, 30), ct));

    /// <summary>Recent events (limit 1 to 200, default 50), optionally after a moment</summary>
    [HttpGet("events")]
    public Task<IActionResult> Events([FromQuery] string? limit = null, [FromQuery] string? since = null) =>
        RunNetwork(ct => _client.GetEventsAsync(Number(limit, "limit", 50, 200), Since(since), ct));

    /// <summary>5-minute buckets of latency, wan or devices over the last hours</summary>
    [HttpGet("timeseries")]
    public Task<IActionResult> Timeseries([FromQuery] string? metric = null, [FromQuery] string? hours = null) =>
        RunNetwork(ct => _client.GetTimeseriesAsync(
            metric is "latency" or "wan" or "devices" ? metric : throw new HomeInvalidInputException("metric must be latency, wan or devices."),
            Number(hours, "hours", 24, 168), ct));

    private Task<IActionResult> RunNetwork<T>(Func<CancellationToken, Task<T>> operation) =>
        RunResult(async _ =>
        {
            if (!_network.Enabled)
            {
                return Fail(StatusCodes.Status404NotFound, "NOT_FOUND", "Not found.");
            }

            try
            {
                return Ok(ApiResponse<T>.SuccessResponse(await operation(HttpContext.RequestAborted)));
            }
            catch (HomeNetworkUnavailableException)
            {
                return Fail(StatusCodes.Status503ServiceUnavailable, "NETWORK_UNAVAILABLE", "The network monitor is not reachable right now.");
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
        MacPattern().IsMatch(mac) ? mac : throw new HomeInvalidInputException("mac must look like aa:bb:cc:dd:ee:ff.");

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

    [GeneratedRegex(@"\A[0-9a-f]{2}(:[0-9a-f]{2}){5}\z")]
    private static partial Regex MacPattern();
}
