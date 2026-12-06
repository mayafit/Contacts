/**
 * @fileoverview The Home Assistant REST client (Epic 23, AD-59 rules 1 and 2). It talks to the
 * address in configuration with the bearer token of the non-admin HA user <c>echo</c>. The
 * token and the Authorization header are never logged.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Globalization;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Logging;

namespace ContactsApi.Infrastructure.Home;

/// <summary>
/// Reads states, calls services, reads the logbook and the version. A non-2xx answer becomes
/// <see cref="HomeUpstreamException"/>; no connection, a timeout or a missing token becomes
/// <see cref="HomeUnavailableException"/>.
/// </summary>
public class HomeAssistantClient
{
    /// <summary>Named HttpClient</summary>
    public const string HttpClientName = "home-assistant";

    /// <summary>How long one Home Assistant call may take</summary>
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(5);

    private readonly HttpClient _http;
    private readonly HomeOptions _options;
    private readonly ILogger<HomeAssistantClient> _logger;

    /// <summary>Creates the client; the HttpClient's base address is the configured Home Assistant URL</summary>
    public HomeAssistantClient(HttpClient http, HomeOptions options, ILogger<HomeAssistantClient> logger)
    {
        _http = http;
        _options = options;
        _logger = logger;
    }

    /// <summary>One entity's state; null when Home Assistant does not know the entity</summary>
    public async Task<HaState?> GetStateAsync(string entityId, CancellationToken ct = default)
    {
        using var res = await SendAsync(HttpMethod.Get, "api/states/" + Uri.EscapeDataString(entityId), null, ct, allowNotFound: true);
        if (res == null)
        {
            return null;
        }

        using var doc = await ReadJsonAsync(res, ct);
        var root = doc.RootElement;
        var attributes = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        if (root.TryGetProperty("attributes", out var attrs) && attrs.ValueKind == JsonValueKind.Object)
        {
            foreach (var p in attrs.EnumerateObject())
            {
                attributes[p.Name] = p.Value.Clone();
            }
        }

        return new HaState(entityId, Str(root, "state") ?? "unknown", Time(root, "last_changed"), attributes);
    }

    /// <summary>Calls a service on one entity (the data already holds <c>entity_id</c>)</summary>
    public async Task CallServiceAsync(HomeServiceCall call, CancellationToken ct = default)
    {
        var path = $"api/services/{Uri.EscapeDataString(call.Domain)}/{Uri.EscapeDataString(call.Service)}";
        using var res = await SendAsync(HttpMethod.Post, path, JsonContent.Create(call.Data), ct);
    }

    /// <summary>The logbook of some entities between two moments</summary>
    public async Task<IReadOnlyList<HaLogbookEntry>> GetLogbookAsync(
        DateTimeOffset start, DateTimeOffset end, IEnumerable<string> entityIds, CancellationToken ct = default)
    {
        var path = "api/logbook/" + Uri.EscapeDataString(Iso(start))
            + "?end_time=" + Uri.EscapeDataString(Iso(end))
            + "&entity=" + Uri.EscapeDataString(string.Join(',', entityIds));
        using var res = await SendAsync(HttpMethod.Get, path, null, ct);
        using var doc = await ReadJsonAsync(res!, ct);
        var entries = new List<HaLogbookEntry>();
        if (doc.RootElement.ValueKind != JsonValueKind.Array)
        {
            return entries;
        }

        foreach (var e in doc.RootElement.EnumerateArray())
        {
            if (e.ValueKind != JsonValueKind.Object || Time(e, "when") is not { } when)
            {
                continue;
            }

            entries.Add(new HaLogbookEntry(when, Str(e, "entity_id"), Str(e, "state"), Str(e, "message"),
                Str(e, "context_user_id"), Str(e, "context_event_type"), Str(e, "context_domain"), Str(e, "context_name")));
        }

        return entries;
    }

    /// <summary>Home Assistant's version, from its configuration</summary>
    public async Task<string?> GetVersionAsync(CancellationToken ct = default)
    {
        using var res = await SendAsync(HttpMethod.Get, "api/config", null, ct);
        using var doc = await ReadJsonAsync(res!, ct);
        return Str(doc.RootElement, "version");
    }

    /// <summary>
    /// One entity's recorded states between two moments (the minimal history form: state and time),
    /// oldest first, thinned to at most <paramref name="maxPoints"/> points
    /// </summary>
    public async Task<IReadOnlyList<HaHistoryPoint>> GetHistoryAsync(
        string entityId, DateTimeOffset start, DateTimeOffset end, int maxPoints, CancellationToken ct = default)
    {
        var path = "api/history/period/" + Uri.EscapeDataString(Iso(start))
            + "?filter_entity_id=" + Uri.EscapeDataString(entityId)
            + "&end_time=" + Uri.EscapeDataString(Iso(end))
            + "&minimal_response&no_attributes";
        using var res = await SendAsync(HttpMethod.Get, path, null, ct);
        using var doc = await ReadJsonAsync(res!, ct);
        var points = new List<HaHistoryPoint>();
        if (doc.RootElement.ValueKind == JsonValueKind.Array && doc.RootElement.GetArrayLength() > 0
            && doc.RootElement[0].ValueKind == JsonValueKind.Array)
        {
            foreach (var e in doc.RootElement[0].EnumerateArray())
            {
                if (Time(e, "last_changed") is { } at && Str(e, "state") is { } state)
                {
                    points.Add(new HaHistoryPoint(at, state));
                }
            }
        }

        if (points.Count <= maxPoints)
        {
            return points;
        }

        var step = (double)(points.Count - 1) / (maxPoints - 1);
        return Enumerable.Range(0, maxPoints).Select(i => points[(int)Math.Round(i * step)]).ToList();
    }

    /// <summary>
    /// A picture from Home Assistant: JPEG, PNG or WebP only, at most <paramref name="maxBytes"/>.
    /// The path must already have passed <see cref="HomeImagePath"/>; it is checked again here and
    /// the request goes to the configured base address only (no redirects). Null when the answer is
    /// not an acceptable picture.
    /// </summary>
    public async Task<HaImage?> GetImageAsync(string path, int maxBytes, CancellationToken ct = default)
    {
        if (!HomeImagePath.IsAllowed(path))
        {
            return null;
        }

        using var res = await SendAsync(HttpMethod.Get, path.TrimStart('/'), null, ct, allowNotFound: true, HttpCompletionOption.ResponseHeadersRead);
        if (res == null)
        {
            return null;
        }

        var type = res.Content.Headers.ContentType?.MediaType?.ToLowerInvariant();
        if (type is not ("image/jpeg" or "image/png" or "image/webp") || res.Content.Headers.ContentLength > maxBytes)
        {
            return null;
        }

        await using var stream = await res.Content.ReadAsStreamAsync(ct);
        using var bytes = new MemoryStream();
        var buffer = new byte[16 * 1024];
        int read;
        while ((read = await stream.ReadAsync(buffer, ct)) > 0)
        {
            if (bytes.Length + read > maxBytes)
            {
                return null;
            }

            bytes.Write(buffer, 0, read);
        }

        return new HaImage(type, bytes.ToArray());
    }

    private async Task<HttpResponseMessage?> SendAsync(HttpMethod method, string path, HttpContent? content, CancellationToken ct, bool allowNotFound = false,
        HttpCompletionOption completion = HttpCompletionOption.ResponseContentRead)
    {
        if (string.IsNullOrWhiteSpace(_options.AccessToken))
        {
            _logger.LogWarning("Home is enabled but Home__AccessToken is not set (Vault secret/data/contacts); Home Assistant calls are refused");
            throw new HomeUnavailableException("Home Assistant is not configured.");
        }

        var request = new HttpRequestMessage(method, path) { Content = content };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.AccessToken);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        HttpResponseMessage response;
        try
        {
            using (request)
            {
                response = await _http.SendAsync(request, completion, ct);
            }
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or OperationCanceledException && !ct.IsCancellationRequested)
        {
            _logger.LogWarning(ex, "Home Assistant is unreachable ({Kind})", ex is HttpRequestException ? "connection" : "timeout");
            throw new HomeUnavailableException("Home Assistant is unreachable.", ex);
        }

        if (allowNotFound && (int)response.StatusCode == 404)
        {
            response.Dispose();
            return null;
        }

        if (!response.IsSuccessStatusCode)
        {
            var status = (int)response.StatusCode;
            response.Dispose();
            _logger.LogWarning("Home Assistant answered HTTP {Status} for {Method}", status, method.Method);
            throw new HomeUpstreamException(status);
        }

        return response;
    }

    private static async Task<JsonDocument> ReadJsonAsync(HttpResponseMessage res, CancellationToken ct)
    {
        try
        {
            return await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        }
        catch (JsonException)
        {
            throw new HomeUpstreamException((int)res.StatusCode);
        }
    }

    private static string Iso(DateTimeOffset t) => t.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'+00:00'", CultureInfo.InvariantCulture);

    private static string? Str(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static DateTimeOffset? Time(JsonElement e, string name) =>
        Str(e, name) is { } s && DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var t) ? t : null;
}
