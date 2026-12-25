/**
 * @fileoverview The client of the home network collector (netmon). Its JSON is untrusted: it is
 * size-capped, deserialized into explicit records, and every string and list is bounded.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Globalization;
using System.Net;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Logging;

namespace ContactsApi.Infrastructure.Home;

/// <summary>The collector cannot be reached, timed out, or answered something unusable (503 NETWORK_UNAVAILABLE)</summary>
public class HomeNetworkUnavailableException : Exception
{
    /// <summary>Creates the error</summary>
    public HomeNetworkUnavailableException(string message, Exception? inner = null) : base(message, inner)
    {
    }
}

/// <summary>Read-only calls to the collector, each with a short cache</summary>
public class HomeNetworkClient
{
    /// <summary>How long one call may take</summary>
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(3);

    /// <summary>The largest answer accepted</summary>
    public const long MaxResponseBytes = 1024 * 1024;

    /// <summary>The longest string passed on</summary>
    public const int MaxStringLength = 256;

    /// <summary>The longest device name passed on (any host on the LAN chooses its own)</summary>
    public const int MaxNameLength = 60;

    /// <summary>The longest event message passed on</summary>
    public const int MaxMessageLength = 200;

    private static readonly TimeSpan LiveTtl = TimeSpan.FromSeconds(2);
    private static readonly TimeSpan ShortTtl = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan LongTtl = TimeSpan.FromSeconds(60);

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new BoundedStringConverter() }
    };

    private readonly HttpClient _http;
    private readonly HomeNetworkCache _cache;
    private readonly ILogger<HomeNetworkClient> _logger;

    /// <summary>Creates the client; the HttpClient is set up by <see cref="Configure"/></summary>
    public HomeNetworkClient(HttpClient http, HomeNetworkCache cache, ILogger<HomeNetworkClient> logger)
    {
        _http = http;
        _cache = cache;
        _logger = logger;
    }

    /// <summary>Base address, timeout and response size cap</summary>
    public static void Configure(HttpClient http, HomeNetworkOptions options)
    {
        http.BaseAddress = options.BaseUri();
        http.Timeout = Timeout;
        http.MaxResponseContentBufferSize = MaxResponseBytes;
    }

    /// <summary>The overview</summary>
    public Task<NetSummary> GetSummaryAsync(CancellationToken ct = default) =>
        GetAsync<NetSummary>("api/v1/summary", ShortTtl, s =>
            s.Internet == null || s.Devices == null || s.Alerts == null
                ? null
                : s with
                {
                    Internet = s.Internet with { Probes = Take(s.Internet.Probes, 8) },
                    Wifi = Take(s.Wifi, 8),
                    Alerts = s.Alerts with { Latest = Take(s.Alerts.Latest, 20).Select(Event).ToList() }
                }, ct);

    /// <summary>The fast payload</summary>
    public Task<NetLive> GetLiveAsync(CancellationToken ct = default) =>
        GetAsync<NetLive>("api/v1/live", LiveTtl,
            l => l.Internet == null || l.Wan == null ? null : l with { LastEvent = l.LastEvent == null ? null : Event(l.LastEvent) }, ct);

    /// <summary>Uptime, outages and round trip percentiles</summary>
    public Task<NetStability> GetStabilityAsync(int hours, CancellationToken ct = default) =>
        GetAsync<NetStability>($"api/v1/stability?hours={hours}", LongTtl,
            s => s with { Outages = Take(s.Outages, 200) }, ct);

    /// <summary>Every known device</summary>
    public async Task<IReadOnlyList<NetDevice>> GetDevicesAsync(CancellationToken ct = default) =>
        await GetAsync<List<NetDevice>>("api/v1/devices", ShortTtl,
            list => Take(list, 1000).Select(d => d with { Name = Cut(d.Name, MaxNameLength), OpenPorts = Ports(d.OpenPorts) }).ToList(), ct);

    /// <summary>When one device was present</summary>
    /// <exception cref="HomeNotFoundException">The collector does not know the MAC</exception>
    public Task<NetHistory> GetHistoryAsync(string mac, int days, CancellationToken ct = default) =>
        GetAsync<NetHistory>($"api/v1/devices/{mac}/history?days={days}", ShortTtl,
            h => h with { Segments = Take(h.Segments, 2000) }, ct, notFound: true);

    /// <summary>Recent events, newest first</summary>
    public async Task<IReadOnlyList<NetEvent>> GetEventsAsync(int limit, DateTimeOffset? since, CancellationToken ct = default)
    {
        var path = $"api/v1/events?limit={limit}";
        if (since is { } s)
        {
            path += "&since=" + Uri.EscapeDataString(s.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture));
        }

        return await GetAsync<List<NetEvent>>(path, ShortTtl, list => Take(list, limit).Select(Event).ToList(), ct);
    }

    /// <summary>5-minute buckets of one metric</summary>
    public Task<NetTimeseries> GetTimeseriesAsync(string metric, int hours, CancellationToken ct = default) =>
        GetAsync<NetTimeseries>($"api/v1/timeseries?metric={Uri.EscapeDataString(metric)}&hours={hours}", LongTtl,
            t => t with { Points = Take(t.Points, 2100) }, ct);

    private static NetEvent Event(NetEvent e) => e with { Message = Cut(e.Message, MaxMessageLength) };

    private static string? Cut(string? text, int max) => text != null && text.Length > max ? text[..max] : text;

    private static List<T> Take<T>(IEnumerable<T>? items, int max) =>
        items == null ? new List<T>() : items.Where(i => i != null).Take(max).ToList();

    private static List<int> Ports(IReadOnlyList<int>? ports) =>
        ports == null ? new List<int>() : ports.Where(p => p is > 0 and < 65536).Take(64).ToList();

    private async Task<T> GetAsync<T>(string path, TimeSpan ttl, Func<T, T?> trim, CancellationToken ct, bool notFound = false)
        where T : class
    {
        if (_cache.Get<T>(path) is { } cached)
        {
            return cached;
        }

        try
        {
            using var response = await _http.GetAsync(path, ct);
            if (notFound && response.StatusCode == HttpStatusCode.NotFound)
            {
                throw new HomeNotFoundException();
            }

            if (!response.IsSuccessStatusCode)
            {
                throw Unavailable($"HTTP {(int)response.StatusCode}");
            }

            await using var body = await response.Content.ReadAsStreamAsync(ct);
            var parsed = await JsonSerializer.DeserializeAsync<T>(body, Json, ct);
            var value = (parsed == null ? null : trim(parsed)) ?? throw Unavailable("incomplete answer");
            _cache.Set(path, value, ttl);
            return value;
        }
        catch (OperationCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw Unavailable("timeout", ex);
        }
        catch (HttpRequestException ex)
        {
            throw Unavailable(ex.HttpRequestError.ToString(), ex);
        }
        catch (JsonException ex)
        {
            throw Unavailable("malformed answer", ex);
        }
    }

    private HomeNetworkUnavailableException Unavailable(string reason, Exception? inner = null)
    {
        if (_cache.ShouldWarn())
        {
            _logger.LogWarning("The network collector is unavailable: {Reason}", reason);
        }

        return new HomeNetworkUnavailableException(reason, inner);
    }

    /// <summary>Control characters and the bidirectional overrides that can disguise a name</summary>
    private static bool Unwanted(char c) => char.IsControl(c) || c is (>= '\u202A' and <= '\u202E') or (>= '\u2066' and <= '\u2069');

    /// <summary>Cuts every string read from the collector and drops unwanted characters</summary>
    private sealed class BoundedStringConverter : JsonConverter<string>
    {
        public override string? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        {
            var text = reader.GetString();
            if (text == null)
            {
                return null;
            }

            if (text.Length > MaxStringLength)
            {
                text = text[..MaxStringLength];
            }

            return text.Any(Unwanted) ? new string(text.Where(c => !Unwanted(c)).ToArray()) : text;
        }

        public override void Write(Utf8JsonWriter writer, string value, JsonSerializerOptions options) => writer.WriteStringValue(value);
    }
}
