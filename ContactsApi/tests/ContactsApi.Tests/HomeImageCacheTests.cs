using ContactsApi.Infrastructure.Home;

namespace ContactsApi.Tests;

public class HomeImageCacheTests
{
    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 12, 12, 10, 0, 0, TimeSpan.Zero);

        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static readonly HaImage Picture = new("image/png", new byte[] { 1, 2, 3 });

    [Fact]
    public async Task A_picture_is_reused_for_15_seconds_and_fetched_again_after()
    {
        var clock = new Clock();
        var cache = new HomeImageCache(clock);
        var fetches = 0;
        Task<HaImage?> Fetch() { Interlocked.Increment(ref fetches); return Task.FromResult<HaImage?>(Picture); }

        await cache.GetOrFetchAsync("camera.a", Fetch, default);
        clock.Now = clock.Now.AddSeconds(14);
        Assert.Same(Picture, await cache.GetOrFetchAsync("camera.a", Fetch, default));
        Assert.Equal(1, fetches);

        clock.Now = clock.Now.AddSeconds(1);
        await cache.GetOrFetchAsync("camera.a", Fetch, default);
        Assert.Equal(2, fetches);
    }

    [Fact]
    public async Task Each_entity_has_its_own_entry_and_concurrent_readers_share_one_fetch()
    {
        var cache = new HomeImageCache(new Clock());
        var fetches = 0;
        var gate = new TaskCompletionSource();
        async Task<HaImage?> Slow() { Interlocked.Increment(ref fetches); await gate.Task; return Picture; }

        var first = cache.GetOrFetchAsync("camera.a", Slow, default);
        var second = cache.GetOrFetchAsync("camera.a", Slow, default);
        var other = cache.GetOrFetchAsync("camera.b", Slow, default);
        gate.SetResult();
        await Task.WhenAll(first, second, other);
        Assert.Equal(2, fetches);
    }

    [Fact]
    public async Task A_missing_picture_and_a_failed_fetch_are_not_kept()
    {
        var cache = new HomeImageCache(new Clock());
        var fetches = 0;
        Assert.Null(await cache.GetOrFetchAsync("camera.a", () => { fetches++; return Task.FromResult<HaImage?>(null); }, default));
        Assert.Null(await cache.GetOrFetchAsync("camera.a", () => { fetches++; return Task.FromResult<HaImage?>(null); }, default));
        Assert.Equal(2, fetches);

        await Assert.ThrowsAsync<HomeUnavailableException>(() => cache.GetOrFetchAsync("camera.a", () => throw new HomeUnavailableException("down"), default));
        Assert.Same(Picture, await cache.GetOrFetchAsync("camera.a", () => Task.FromResult<HaImage?>(Picture), default));
    }

    [Fact]
    public async Task The_cap_is_hard_the_oldest_entry_goes_when_all_are_fresh()
    {
        var clock = new Clock();
        var cache = new HomeImageCache(clock);
        var fetches = 0;
        Task<HaImage?> Fetch() { Interlocked.Increment(ref fetches); return Task.FromResult<HaImage?>(Picture); }

        for (var i = 0; i < 17; i++)
        {
            await cache.GetOrFetchAsync("camera." + i, Fetch, default);
            clock.Now = clock.Now.AddMilliseconds(10);
        }

        Assert.Equal(17, fetches);
        await cache.GetOrFetchAsync("camera.16", Fetch, default);
        Assert.Equal(17, fetches);
        await cache.GetOrFetchAsync("camera.0", Fetch, default);
        Assert.Equal(18, fetches);
    }

    [Fact]
    public async Task A_cancelled_caller_does_not_cancel_the_shared_fetch()
    {
        var cache = new HomeImageCache(new Clock());
        var gate = new TaskCompletionSource();
        using var cts = new CancellationTokenSource();
        async Task<HaImage?> Slow() { await gate.Task; return Picture; }

        var impatient = cache.GetOrFetchAsync("camera.a", Slow, cts.Token);
        cts.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => impatient);
        gate.SetResult();
        Assert.Same(Picture, await cache.GetOrFetchAsync("camera.a", Slow, default));
    }
}
