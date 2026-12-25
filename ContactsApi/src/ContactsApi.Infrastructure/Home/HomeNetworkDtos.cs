/**
 * @fileoverview What the network endpoints answer. The collector's JSON is deserialized into
 * these records only, so unknown fields never reach the browser; strings are cut to a sane
 * length by the client's converter and lists by <c>Trimmed()</c>.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Text.Json.Serialization;

namespace ContactsApi.Infrastructure.Home;

/// <summary>Who measured, and since when</summary>
public record NetSensor(string? Node, string? StartedAt, string? LastSweepAt, bool Learning);

/// <summary>One latency probe target</summary>
public record NetProbe(string? Target, string? Label, double? RttMs, double? LossPct, double? BaselineMs);

/// <summary>The router's WAN counters (bits per second, totals in bytes)</summary>
public record NetWanCounters(double? RxBps, double? TxBps, double? RxTotal, double? TxTotal, string? Source);

/// <summary>The last speed test</summary>
public record NetSpeedtest(double? DownMbps, string? At);

/// <summary>The internet part of the summary</summary>
public record NetInternet(bool? Up, string? PublicIp, IReadOnlyList<NetProbe>? Probes, double? DnsMs, NetWanCounters? Wan, NetSpeedtest? Speedtest);

/// <summary>The sensor's own Wi-Fi link</summary>
public record NetWifi(string? Iface, double? SignalDbm, double? Quality, string? Bssid);

/// <summary>Device counts</summary>
public record NetDeviceCounts(int Online, int Known, int Total, int New24h);

/// <summary>One event of the collector</summary>
public record NetEvent(long Id, string? At, string? Severity, string? Type, string? Mac, string? Ip, string? Message);

/// <summary>Alerts of the last day</summary>
public record NetAlerts(int Open, int Critical, IReadOnlyList<NetEvent>? Latest);

/// <summary>GET /api/home/network/summary</summary>
public record NetSummary(string? GeneratedAt, NetSensor? Sensor, NetInternet? Internet, IReadOnlyList<NetWifi>? Wifi,
    NetDeviceCounts? Devices, NetAlerts? Alerts);

/// <summary>Round trip times of the four targets, in milliseconds</summary>
public record NetRtt(double? Gateway, double? Isp, double? Cloudflare, double? Google);

/// <summary>The internet part of the live payload</summary>
public record NetLiveInternet(bool? Up, NetRtt? RttMs, double? LossPct, double? JitterMs);

/// <summary>The WAN part of the live payload (bits per second)</summary>
public record NetLiveWan(double? RxBps, double? TxBps, bool? LinkUp, double? LinkMaxDownBps, double? LinkMaxUpBps, double? ConnectionUptimeS);

/// <summary>GET /api/home/network/live</summary>
public record NetLive(string? GeneratedAt, NetLiveInternet? Internet, NetLiveWan? Wan, int DevicesOnline, int AlertsOpen, NetEvent? LastEvent);

/// <summary>One internet outage</summary>
public record NetOutage(string? From, string? To, double? Seconds);

/// <summary>GET /api/home/network/stability</summary>
public record NetStability(int Hours, double? UptimePct, IReadOnlyList<NetOutage>? Outages, double? LossPct, double? JitterMs,
    double? RttP50Ms, double? RttP95Ms, int WanReconnects);

/// <summary>One device on the network</summary>
public record NetDevice(string? Mac, string? Ip, string? Vendor, string? Name, string? Kind, bool RandomizedMac, bool Online,
    string? FirstSeen, string? LastSeen, IReadOnlyList<int>? OpenPorts, string? Status);

/// <summary>One stretch of presence; <c>To</c> is null while still online</summary>
public record NetSegment(string? From, string? To);

/// <summary>GET /api/home/network/devices/{mac}/history</summary>
public record NetHistory(string? Mac, IReadOnlyList<NetSegment>? Segments);

/// <summary>One 5-minute bucket; only the chosen metric's values are written</summary>
public record NetPoint(
    string? T,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Gateway,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Isp,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Cloudflare,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Google,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? RxBps,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? TxBps,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Online);

/// <summary>GET /api/home/network/timeseries</summary>
public record NetTimeseries(string? Metric, IReadOnlyList<NetPoint>? Points);
