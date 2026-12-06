/**
 * @fileoverview Home REST API for the web app (Epic 23, AD-59): the state of the home's
 * devices, what happened to them, Home Assistant's health, and a few checked actions.
 * Admin only: anyone else, and every caller while the module is off, gets 404.
 * @module ContactsApi.WebApi.Controllers
 */
using ContactsApi.Infrastructure.Home;
using ContactsApi.WebApi.Models.Responses;
using ContactsApi.WebApi.Services;
using Microsoft.AspNetCore.Mvc;

namespace ContactsApi.WebApi.Controllers;

/// <summary>
/// The Home module. It stores nothing and keeps no Home Assistant credential of the user's:
/// Echo calls Home Assistant as its own non-admin user (AD-59).
/// </summary>
[ApiController]
[Route("api/home")]
public class HomeController : ControllerBase
{
    private const int DefaultActivityHours = 24;

    private readonly HomeService _home;
    private readonly HomeOptions _options;
    private readonly AdminEmails _admin;
    private readonly ILogger<HomeController> _logger;

    /// <summary>Creates the controller</summary>
    public HomeController(HomeService home, HomeOptions options, AdminEmails admin, ILogger<HomeController> logger)
    {
        _home = home;
        _options = options;
        _admin = admin;
        _logger = logger;
    }

    /// <summary>The state of every device in the catalog</summary>
    [HttpGet("state")]
    public Task<IActionResult> State() => Run(_ => _home.GetStateAsync(HttpContext.RequestAborted));

    /// <summary>What happened to the devices in the last hours (1 to 168, default 24), newest first</summary>
    [HttpGet("activity")]
    public Task<IActionResult> Activity([FromQuery] string? hours = null) =>
        Run(_ => _home.GetActivityAsync(ParseHours(hours), HttpContext.RequestAborted));

    /// <summary>Whether Home Assistant answers, its version and the last backup</summary>
    [HttpGet("health")]
    public Task<IActionResult> Health() => Run(_ => _home.GetHealthAsync(HttpContext.RequestAborted));

    /// <summary>Runs one action the catalog allows for the device</summary>
    [HttpPost("devices/{id}/actions/{actionName}")]
    [RequestSizeLimit(4096)]
    public Task<IActionResult> Act(string id, string actionName) =>
        Run(async owner => await _home.ActAsync(owner, id, actionName, await ReadBodyAsync(), HttpContext.RequestAborted));

    /// <summary>
    /// The hours query value, parsed here and not by model binding so that the admin gate runs
    /// first: a bad value is a 400 only for an admin. Absent means 24.
    /// </summary>
    private static int ParseHours(string? hours)
    {
        if (hours == null)
        {
            return DefaultActivityHours;
        }

        return int.TryParse(hours, System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out var value)
            && value is >= 1 and <= 168
            ? value
            : throw new HomeInvalidInputException("hours must be 1 to 168.");
    }

    /// <summary>
    /// The optional JSON body, read here and not by model binding so that a caller who is not
    /// an admin gets 404 even with a malformed body (the gate runs first)
    /// </summary>
    private async Task<HomeActionRequest?> ReadBodyAsync()
    {
        if (Request.ContentLength is null or 0)
        {
            return null;
        }

        if (!Request.HasJsonContentType())
        {
            throw new HomeInvalidInputException("The body must be JSON (Content-Type: application/json).");
        }

        try
        {
            return await Request.ReadFromJsonAsync<HomeActionRequest>(HttpContext.RequestAborted);
        }
        catch (System.Text.Json.JsonException)
        {
            throw new HomeInvalidInputException("The body is not valid JSON.");
        }
    }

    /// <summary>
    /// Checks the caller, runs the operation and maps its errors: unknown device or action or a
    /// value out of range to 400, Home Assistant down to 503, Home Assistant's own error to 502.
    /// </summary>
    private async Task<IActionResult> Run<T>(Func<string, Task<T>> operation)
    {
        var gate = Gate(out var owner);
        if (gate != null)
        {
            return gate;
        }

        try
        {
            return Ok(ApiResponse<T>.SuccessResponse(await operation(owner)));
        }
        catch (HomeInvalidInputException ex)
        {
            return Fail(StatusCodes.Status400BadRequest, "INVALID_INPUT", ex.Message);
        }
        catch (HomeUnavailableException)
        {
            return Fail(StatusCodes.Status503ServiceUnavailable, "HOME_UNAVAILABLE", "Home Assistant is not reachable right now.");
        }
        catch (HomeUpstreamException ex)
        {
            _logger.LogWarning("Home Assistant failed a request with HTTP {Status}", ex.StatusCode);
            return Fail(StatusCodes.Status502BadGateway, "HOME_UPSTREAM_ERROR", "Home Assistant refused the request.");
        }
    }

    /// <summary>401 without a session; 404 when the module is off or the caller is not an admin</summary>
    private IActionResult? Gate(out string owner)
    {
        owner = HttpContext.OwnerId() ?? string.Empty;
        if (owner.Length == 0)
        {
            return Fail(StatusCodes.Status401Unauthorized, "SESSION_EXPIRED", "Your Google session expired. Please sign in again.");
        }

        return _options.Enabled && _admin.IsAdmin(HttpContext.UserEmail())
            ? null
            : Fail(StatusCodes.Status404NotFound, "NOT_FOUND", "Not found.");
    }

    private ObjectResult Fail(int status, string code, string message) =>
        StatusCode(status, ApiResponse<object>.ErrorResponse(code, message));
}
