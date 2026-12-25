/**
 * @fileoverview The short in-memory cache of the collector's answers, and the throttle of its
 * "unreachable" warning (a polling page would otherwise log one every few seconds).
 * @module ContactsApi.Infrastructure.Home
 */
using Microsoft.Extensions.Caching.Memory;

namespace ContactsApi.Infrastructure.Home;

/// <summary>Shared by every request; bounded in size</summary>
public sealed class HomeNetworkCache : IDisposable
{
    private static readonly TimeSpan WarnEvery = TimeSpan.FromMinutes(1);

    private readonly MemoryCache _cache = new(new MemoryCacheOptions { SizeLimit = 128 });
    private readonly TimeProvider _time;
    private readonly object _gate = new();
    private DateTimeOffset _lastWarning = DateTimeOffset.MinValue;

    /// <summary>Creates the cache</summary>
    public HomeNetworkCache(TimeProvider? time = null) => _time = time ?? TimeProvider.System;

    /// <summary>A value still fresh, or null</summary>
    public T? Get<T>(string key) where T : class => _cache.TryGetValue(key, out T? value) ? value : null;

    /// <summary>Keeps a value for <paramref name="ttl"/></summary>
    public void Set<T>(string key, T value, TimeSpan ttl) where T : class =>
        _cache.Set(key, value, new MemoryCacheEntryOptions { AbsoluteExpirationRelativeToNow = ttl, Size = 1 });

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
