/**
 * @fileoverview A short memory cache for the live map picture of a vacuum (Epic 23, story 23.22).
 * Home Assistant renders the map on every request and the Pi it runs on is tight, so open panels
 * share one render per entity for a few seconds. Memory only; failed reads are never kept.
 * @module ContactsApi.Infrastructure.Home
 */
namespace ContactsApi.Infrastructure.Home;

/// <summary>Keeps one picture per entity for <see cref="Ttl"/>; concurrent readers share one fetch</summary>
public sealed class HomeImageCache
{
    /// <summary>How long a picture is reused</summary>
    public static readonly TimeSpan Ttl = TimeSpan.FromSeconds(15);

    private const int MaxEntries = 16;

    private readonly TimeProvider _time;
    private readonly object _gate = new();
    private readonly Dictionary<string, (DateTimeOffset At, Task<HaImage?> Task)> _entries = new(StringComparer.Ordinal);

    /// <summary>Creates the cache</summary>
    public HomeImageCache(TimeProvider time) => _time = time;

    /// <summary>
    /// The cached picture of an entity, or the result of <paramref name="fetch"/> (kept when it is not null)
    /// </summary>
    /// <param name="entityId">The entity the picture belongs to</param>
    /// <param name="fetch">Reads the picture from Home Assistant; null when there is none</param>
    /// <param name="ct">Cancels this caller's wait, not the shared fetch</param>
    public async Task<HaImage?> GetOrFetchAsync(string entityId, Func<Task<HaImage?>> fetch, CancellationToken ct)
    {
        Task<HaImage?> task;
        lock (_gate)
        {
            var now = _time.GetUtcNow();
            if (!_entries.TryGetValue(entityId, out var entry) || now - entry.At >= Ttl || entry.Task.IsFaulted || entry.Task.IsCanceled)
            {
                if (_entries.Count >= MaxEntries)
                {
                    foreach (var stale in _entries.Where(kv => now - kv.Value.At >= Ttl).Select(kv => kv.Key).ToList())
                    {
                        _entries.Remove(stale);
                    }

                    // Still full of fresh entries: the cap is hard, so the oldest goes
                    while (_entries.Count >= MaxEntries)
                    {
                        _entries.Remove(_entries.MinBy(kv => kv.Value.At).Key);
                    }
                }

                entry = (now, Task.Run(fetch));
                _entries[entityId] = entry;
            }

            task = entry.Task;
        }

        HaImage? image;
        try
        {
            image = await task.WaitAsync(ct);
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            Forget(entityId, task);
            throw;
        }

        if (image == null)
        {
            Forget(entityId, task);
        }

        return image;
    }

    private void Forget(string entityId, Task<HaImage?> task)
    {
        lock (_gate)
        {
            if (_entries.TryGetValue(entityId, out var entry) && entry.Task == task)
            {
                _entries.Remove(entityId);
            }
        }
    }
}
