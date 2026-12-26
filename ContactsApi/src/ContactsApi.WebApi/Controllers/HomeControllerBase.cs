/**
 * @fileoverview What every Home endpoint shares (Epic 23, AD-59 rule 2): the admin gate that runs
 * before anything is parsed, and the mapping of the module's errors to the API's envelope.
 * @module ContactsApi.WebApi.Controllers
 */
using System.Text.Json;
using ContactsApi.Infrastructure.Home;
using ContactsApi.WebApi.Models.Responses;
using ContactsApi.WebApi.Services;
using Microsoft.AspNetCore.Mvc;

namespace ContactsApi.WebApi.Controllers;

/// <summary>
/// The gate and the error mapping of the Home controllers: 401 without a session, 404 when the
/// module is off or the caller is not an admin (checked before the query, route values or body are
/// parsed), then 400 INVALID_INPUT, 404 NOT_FOUND, 429 RATE_LIMITED, 502 HOME_UPSTREAM_ERROR and
/// 503 HOME_UNAVAILABLE.
/// </summary>
public abstract class HomeControllerBase : ControllerBase
{
    private readonly HomeOptions _options;
    private readonly AdminEmails _admin;
    private readonly ILogger _logger;

    /// <summary>Creates the base</summary>
    protected HomeControllerBase(HomeOptions options, AdminEmails admin, ILogger logger)
    {
        _options = options;
        _admin = admin;
        _logger = logger;
    }

    /// <summary>Checks the caller, runs the operation and wraps its value as <c>{success, data}</c></summary>
    protected Task<IActionResult> Run<T>(Func<string, Task<T>> operation) =>
        RunResult(async owner => Ok(ApiResponse<T>.SuccessResponse(await operation(owner))));

    /// <summary>Checks the caller, runs the operation and maps the module's errors; the operation builds its own result</summary>
    protected async Task<IActionResult> RunResult(Func<string, Task<IActionResult>> operation)
    {
        var gate = Gate(out var owner);
        if (gate != null)
        {
            return gate;
        }

        try
        {
            return await operation(owner);
        }
        catch (HomeInvalidInputException ex)
        {
            return Fail(StatusCodes.Status400BadRequest, "INVALID_INPUT", ex.Message);
        }
        catch (BadHttpRequestException)
        {
            // Kestrel refuses a body over [RequestSizeLimit] (when Content-Length says so) with this, not with our own check
            return Fail(StatusCodes.Status400BadRequest, "INVALID_INPUT", "The request body is too large or malformed.");
        }
        catch (HomeNotFoundException)
        {
            return Fail(StatusCodes.Status404NotFound, "NOT_FOUND", "Not found.");
        }
        catch (HomeRateLimitedException ex)
        {
            Response.Headers.RetryAfter = "2";
            return Fail(StatusCodes.Status429TooManyRequests, "RATE_LIMITED", ex.Message);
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
    protected IActionResult? Gate(out string owner)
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

    /// <summary>
    /// The optional JSON body (at most <paramref name="max"/> bytes, depth 8), read here and not by model
    /// binding so that a caller who is not an admin gets 404 even with a malformed body
    /// </summary>
    protected async Task<JsonElement?> ReadJsonAsync(int max)
    {
        using var buffer = new MemoryStream();
        var chunk = new byte[4096];
        int read;
        while ((read = await Request.Body.ReadAsync(chunk, HttpContext.RequestAborted)) > 0)
        {
            if (buffer.Length + read > max)
            {
                throw new HomeInvalidInputException("The body is too large.");
            }

            buffer.Write(chunk, 0, read);
        }

        if (buffer.Length == 0)
        {
            return null;
        }

        if (!Request.HasJsonContentType())
        {
            throw new HomeInvalidInputException("The body must be JSON (Content-Type: application/json).");
        }

        try
        {
            using var doc = JsonDocument.Parse(buffer.ToArray(), new JsonDocumentOptions { MaxDepth = 8 });
            return doc.RootElement.Clone();
        }
        catch (JsonException)
        {
            throw new HomeInvalidInputException("The body is not valid JSON.");
        }
    }

    /// <summary>An error in the API's envelope</summary>
    protected ObjectResult Fail(int status, string code, string message) =>
        StatusCode(status, ApiResponse<object>.ErrorResponse(code, message));
}
