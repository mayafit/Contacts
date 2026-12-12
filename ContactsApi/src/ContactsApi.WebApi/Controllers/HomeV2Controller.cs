/**
 * @fileoverview Home REST API v2 (Epic 23 story 23.16, AD-59 rule 6): the discovered home, fenced
 * actions, history, the Owner's choices and artwork. Admin only: anyone else, and every caller
 * while the module is off, gets 404, before any input is parsed. It lives beside the v1 catalog
 * endpoints until story 23.18 moves the web app over.
 * @module ContactsApi.WebApi.Controllers
 */
using System.Globalization;
using System.Text.Json;
using ContactsApi.Infrastructure.Home;
using ContactsApi.WebApi.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc;

namespace ContactsApi.WebApi.Controllers;

/// <summary>The Home module's v2 endpoints under <c>/api/home/v2</c></summary>
[ApiController]
[Route("api/home/v2")]
public class HomeV2Controller : HomeControllerBase
{
    private const int DefaultHistoryHours = 24;
    private const int MaxActionBody = 4096;
    private const int MaxPrefsBody = 64 * 1024;

    private static readonly TimeSpan LiveWriteTimeout = TimeSpan.FromSeconds(15);

    private readonly HomeV2Service _home;
    private readonly HomeLiveFeed _live;
    private readonly HomeLiveSessionCheck _session;

    /// <summary>Creates the controller</summary>
    public HomeV2Controller(HomeV2Service home, HomeLiveFeed live, HomeLiveSessionCheck session, HomeOptions options, AdminEmails admin,
        ILogger<HomeV2Controller> logger)
        : base(options, admin, logger)
    {
        _home = home;
        _live = live;
        _session = session;
    }

    /// <summary>
    /// Allow-listed changes to the visible devices as Server-Sent Events (<c>text/event-stream</c>), admin only.
    /// Events: <c>hello</c> and <c>status</c> (<c>{connected}</c>), <c>entity</c> (a patch of one entity),
    /// <c>refresh</c> (re-read <c>/state</c>), and a comment line every <c>Home:LiveHeartbeatSeconds</c>.
    /// The gate runs first: 401 without a session, 404 for anyone else; 429 when too many streams are open.
    /// </summary>
    [HttpGet("live")]
    public async Task<IActionResult> Live()
    {
        var denied = Gate(out var owner);
        if (denied != null)
        {
            return denied;
        }

        var ct = HttpContext.RequestAborted;
        var authenticated = await HttpContext.AuthenticateAsync(EchoSessionDefaults.Scheme);
        if (authenticated.Properties == null || !authenticated.Properties.Items.TryGetValue(EchoSessionDefaults.TicketKeyItem, out var sessionKey) || sessionKey == null)
        {
            return Fail(StatusCodes.Status401Unauthorized, "SESSION_EXPIRED", "Your Google session expired. Please sign in again.");
        }

        HomeLiveSubscription? subscription;
        try
        {
            subscription = await _live.AttachAsync(owner, sessionKey, ct);
        }
        catch (OperationCanceledException)
        {
            return new EmptyResult();
        }

        if (subscription == null)
        {
            Response.Headers.RetryAfter = "30";
            return Fail(StatusCodes.Status429TooManyRequests, "RATE_LIMITED", "Too many live streams are open.");
        }

        // The stream outlives the request that authorised it: re-check the session every heartbeat, also while events flow
        using var ended = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var watch = WatchSessionAsync(sessionKey, _live.Heartbeat, ended);
        using (subscription)
        {
            Response.StatusCode = StatusCodes.Status200OK;
            Response.ContentType = "text/event-stream; charset=utf-8";
            Response.Headers.CacheControl = "no-cache";
            Response.Headers["X-Accel-Buffering"] = "no";
            Response.Headers.XContentTypeOptions = "nosniff";
            try
            {
                var heartbeat = _live.Heartbeat;
                var connected = subscription.Connected ? "true" : "false";
                var seconds = ((int)heartbeat.TotalSeconds).ToString(CultureInfo.InvariantCulture);
                await WriteLiveAsync($"retry: 5000\n\nevent: hello\ndata: {{\"connected\":{connected},\"heartbeatSeconds\":{seconds}}}\n\n", ct);
                await foreach (var e in subscription.ReadAllAsync(heartbeat, ended.Token))
                {
                    await WriteLiveAsync(e.IsHeartbeat ? ": keepalive\n\n" : $"event: {e.Name}\ndata: {e.Data}\n\n", ended.Token);
                }
            }
            catch (Exception ex) when (ex is OperationCanceledException or IOException or ObjectDisposedException)
            {
                // The client left, stopped reading for too long, or the session ended
            }
            finally
            {
                ended.Cancel();
                await watch;
            }
        }

        return new EmptyResult();
    }

    /// <summary>Ends the stream (cancels <paramref name="ended"/>) when the session no longer is a signed-in admin's</summary>
    private async Task WatchSessionAsync(string sessionKey, TimeSpan every, CancellationTokenSource ended)
    {
        try
        {
            using var timer = new PeriodicTimer(every);
            while (await timer.WaitForNextTickAsync(ended.Token))
            {
                if (!await _session.IsStillAdminAsync(sessionKey))
                {
                    ended.Cancel();
                    return;
                }
            }
        }
        catch (OperationCanceledException)
        {
            // The stream ended first
        }
    }

    private async Task WriteLiveAsync(string text, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(LiveWriteTimeout);
        await Response.WriteAsync(text, timeout.Token);
        await Response.Body.FlushAsync(timeout.Token);
    }

    /// <summary>Rooms, devices with their entities and allowed actions, and whole-home data; <c>?includeHidden=true</c> adds the hidden devices</summary>
    [HttpGet("state")]
    public Task<IActionResult> State([FromQuery] string? includeHidden = null) =>
        Run(owner => _home.GetStateAsync(owner, ParseFlag(includeHidden), HttpContext.RequestAborted));

    /// <summary>Runs one fenced action on one entity and returns the device re-read</summary>
    [HttpPost("entities/{entityId}/actions/{actionName}")]
    [RequestSizeLimit(MaxActionBody)]
    public Task<IActionResult> Act(string entityId, string actionName) =>
        Run(async owner => await _home.ActAsync(owner, entityId, actionName, await ReadJsonAsync(MaxActionBody), HttpContext.RequestAborted));

    /// <summary>A downsampled series for one entity; <c>?hours=</c> 1 to 48, default 24</summary>
    [HttpGet("history/{entityId}")]
    public Task<IActionResult> History(string entityId, [FromQuery] string? hours = null) =>
        Run(owner => _home.GetHistoryAsync(owner, entityId, ParseHours(hours), HttpContext.RequestAborted));

    /// <summary>The Owner's choices (names, rooms, hidden, order, control, merge groups)</summary>
    [HttpGet("prefs")]
    public Task<IActionResult> GetPrefs() => Run(owner => _home.GetPrefsAsync(owner, HttpContext.RequestAborted));

    /// <summary>Replaces the Owner's choices; the document is validated here (the generic settings endpoint refuses this kind)</summary>
    [HttpPut("prefs")]
    [RequestSizeLimit(MaxPrefsBody)]
    public Task<IActionResult> PutPrefs() =>
        Run(async owner => await _home.SavePrefsAsync(owner,
            await ReadJsonAsync(MaxPrefsBody) ?? throw new HomeInvalidInputException("A JSON body is required."), HttpContext.RequestAborted));

    /// <summary>The artwork of one entity, fetched from Home Assistant's own picture path for it</summary>
    [HttpGet("entities/{entityId}/image")]
    public Task<IActionResult> Image(string entityId) =>
        RunResult(async owner =>
        {
            var image = await _home.GetImageAsync(owner, entityId, HttpContext.RequestAborted);
            Response.Headers.CacheControl = $"private, max-age={image.MaxAgeSeconds}";
            Response.Headers.XContentTypeOptions = "nosniff";
            Response.Headers.ContentSecurityPolicy = "default-src 'none'; sandbox";
            return File(image.Bytes, image.ContentType);
        });

    /// <summary>The <c>includeHidden</c> value, parsed after the admin gate: absent or false, or true</summary>
    private static bool ParseFlag(string? value) => value switch
    {
        null or "false" => false,
        "true" => true,
        _ => throw new HomeInvalidInputException("includeHidden must be true or false.")
    };

    /// <summary>The hours value, parsed after the admin gate so a bad value is a 400 only for an admin</summary>
    private static int ParseHours(string? hours)
    {
        if (hours == null)
        {
            return DefaultHistoryHours;
        }

        return int.TryParse(hours, NumberStyles.Integer, CultureInfo.InvariantCulture, out var value) && value is >= 1 and <= HomeV2Service.MaxHistoryHours
            ? value
            : throw new HomeInvalidInputException($"hours must be 1 to {HomeV2Service.MaxHistoryHours}.");
    }

    /// <summary>
    /// The optional JSON body (at most <paramref name="max"/> bytes, depth 8), read here and not by model
    /// binding so that a caller who is not an admin gets 404 even with a malformed body
    /// </summary>
    private async Task<JsonElement?> ReadJsonAsync(int max)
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
}
