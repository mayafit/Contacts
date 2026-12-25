/**
 * @fileoverview The short in-memory cache of the collector's answers, and the throttle of its
 * "unreachable" warning (a polling page would otherwise log one every few seconds).
 * @module ContactsApi.Infrastructure.Home
 */
using System.Collections.Concurrent;
using Microsoft.Extensions.Caching.Memory;

namespace ContactsApi.Infrastructure.Home;

/// <summary>Shared by every request; bounded in size</summary>
public sealed class HomeNetworkCache : IDisposable
{
    private static readonly TimeSpan WarnEvery = TimeSpan.FromMinutes(1);

    private readonly MemoryCache _cache = new(new MemoryCacheOptions { SizeLimit = 128 });
    private readonly ConcurrentDictionary<string, Lazy<Task<object>>> _inFlight = new();
    private readonly TimeProvider _time;
    private readonly object _gate = new();
    private DateTimeOffset _lastWarning = DateTimeOffset.MinValue;

    /// <summary>Creates the cache</summary>
    public HomeNetworkCache(TimeProvider? time = null) => _time = time ?? TimeProvider.System;

    /// <summary>
    /// A value still fresh, else the one <paramref name="load"/> returns, kept for <paramref name="ttl"/>.
    /// Concurrent misses of a key share one load; a failure is not kept. The load is not cancelled
    /// by any one caller (the HttpClient's timeout bounds it); <paramref name="ct"/> ends this caller's wait.
    /// </summary>
    public async Task<T> GetOrLoadAsync<T>(string key, TimeSpan ttl, Func<Task<T>> load, CancellationToken ct) where T : class
    {
        if (_cache.TryGetValue(key, out T? value) && value != null)
        {
            return value;
        }

        var shared = _inFlight.GetOrAdd(key, _ => new Lazy<Task<object>>(() => LoadAsync(key, ttl, load)));
        return (T)await shared.Value.WaitAsync(ct);
    }

    private async Task<object> LoadAsync<T>(string key, TimeSpan ttl, Func<Task<T>> load) where T : class
    {
        // Leave the caller's stack first, so the entry is in place before the finally can remove it
        await Task.Yield();
        try
        {
            var value = await load();
            _cache.Set(key, value, new MemoryCacheEntryOptions { AbsoluteExpirationRelativeToNow = ttl, Size = 1 });
            return value;
        }
        finally
        {
            _inFlight.TryRemove(key, out _);
        }
    }

    /// <summary>True at most once a minute</summary>
    public bool ShouldWarn()
    {
        lock (_gate)
        {
            var now = _time.GetUtcNow();
            if (now - _lastWarning < WarnEvery)
            {
                return false;
            }

            _lastWarning = now;
            return true;
        }
    }

    /// <inheritdoc />
    public void Dispose() => _cache.Dispose();
}
