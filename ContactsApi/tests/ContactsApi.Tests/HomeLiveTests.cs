using System.Net;
using System.Text;
using System.Text.Json;
using ContactsApi.Infrastructure.Home;
using ContactsApi.WebApi.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace ContactsApi.Tests;

/// <summary>Home Assistant's compressed <c>subscribe_entities</c> messages: added, changed (with attribute removal) and removed</summary>
public class HomeLiveStateMapTests
{
    private static JsonElement Json(string text)
    {
        using var doc = JsonDocument.Parse(text);
        return doc.RootElement.Clone();
    }

    private static string Text(HomeLiveEntity e, string attribute) => e.Attributes[attribute].GetString()!;

    [Fact]
    public void An_added_message_fills_the_map_and_reads_the_last_changed_time()
    {
        var map = new HomeLiveStateMap();
        var change = map.Apply(Json("{\"a\":{\"light.hall\":{\"s\":\"on\",\"a\":{\"brightness\":120,\"friendly_name\":\"Hall\"},\"c\":\"x\",\"lc\":1765000000.5,\"lu\":1765000001},"
            + "\"sensor.t\":{\"s\":\"21\",\"a\":{},\"lu\":1765000002}}}"));
        Assert.Equal(new[] { "light.hall", "sensor.t" }, change.Changed);
        Assert.False(change.DirectoryMayHaveChanged);
        Assert.Equal(2, map.Count);
        Assert.True(map.TryGet("light.hall", out var light));
        Assert.Equal("on", light.State);
        Assert.Equal(120, light.Attributes["brightness"].GetInt32());
        Assert.Equal(DateTimeOffset.FromUnixTimeMilliseconds(1765000000500), light.LastChanged);
        Assert.True(map.TryGet("sensor.t", out var sensor));
        Assert.Equal(DateTimeOffset.FromUnixTimeSeconds(1765000002), sensor.LastChanged);
    }

    [Fact]
    public void A_changed_message_replaces_the_state_and_merges_attributes_and_keeps_the_rest()
    {
        var map = new HomeLiveStateMap();
        map.Apply(Json("{\"a\":{\"media_player.tv\":{\"s\":\"playing\",\"a\":{\"media_title\":\"News\",\"source\":\"HDMI 1\"},\"lc\":1765000000}}}"));
        var change = map.Apply(Json("{\"c\":{\"media_player.tv\":{\"+\":{\"s\":\"paused\",\"a\":{\"media_title\":\"Weather\"},\"lc\":1765000100}}}}"));
        Assert.Equal(new[] { "media_player.tv" }, change.Changed);
        Assert.False(change.DirectoryMayHaveChanged);
        Assert.True(map.TryGet("media_player.tv", out var tv));
        Assert.Equal("paused", tv.State);
        Assert.Equal("Weather", Text(tv, "media_title"));
        Assert.Equal("HDMI 1", Text(tv, "source"));
        Assert.Equal(DateTimeOffset.FromUnixTimeSeconds(1765000100), tv.LastChanged);
    }

    [Fact]
    public void A_changed_message_that_only_touches_attributes_keeps_state_and_last_changed()
    {
        var map = new HomeLiveStateMap();
        map.Apply(Json("{\"a\":{\"light.hall\":{\"s\":\"on\",\"a\":{\"brightness\":10},\"lc\":1765000000}}}"));
        map.Apply(Json("{\"c\":{\"light.hall\":{\"+\":{\"a\":{\"brightness\":200},\"lu\":1765000050}}}}"));
        Assert.True(map.TryGet("light.hall", out var light));
        Assert.Equal("on", light.State);
        Assert.Equal(200, light.Attributes["brightness"].GetInt32());
        Assert.Equal(DateTimeOffset.FromUnixTimeSeconds(1765000000), light.LastChanged);
    }

    [Fact]
    public void A_changed_message_removes_the_attributes_it_lists()
    {
        var map = new HomeLiveStateMap();
        map.Apply(Json("{\"a\":{\"media_player.tv\":{\"s\":\"playing\",\"a\":{\"media_title\":\"News\",\"media_artist\":\"A\",\"source\":\"TV\"}}}}"));
        map.Apply(Json("{\"c\":{\"media_player.tv\":{\"-\":{\"a\":[\"media_title\",\"media_artist\",\"never_there\"]}}}}"));
        Assert.True(map.TryGet("media_player.tv", out var tv));
        Assert.Equal(new[] { "source" }, tv.Attributes.Keys.ToArray());
        Assert.Equal("playing", tv.State);
    }

    [Fact]
    public void A_removed_message_drops_entities_and_flags_the_directory()
    {
        var map = new HomeLiveStateMap();
        map.Apply(Json("{\"a\":{\"light.a\":{\"s\":\"on\"},\"light.b\":{\"s\":\"off\"}}}"));
        var change = map.Apply(Json("{\"r\":[\"light.a\",\"light.missing\",5]}"));
        Assert.True(change.DirectoryMayHaveChanged);
        Assert.False(map.TryGet("light.a", out _));
        Assert.True(map.TryGet("light.b", out _));
        Assert.False(map.Apply(Json("{\"r\":[\"light.missing\"]}")).DirectoryMayHaveChanged);
    }

    [Fact]
    public void A_new_entity_after_the_first_message_flags_the_directory_but_the_first_message_does_not()
    {
        var map = new HomeLiveStateMap();
        Assert.False(map.Apply(Json("{\"a\":{\"light.a\":{\"s\":\"on\"}}}")).DirectoryMayHaveChanged);
        Assert.True(map.Apply(Json("{\"a\":{\"light.new\":{\"s\":\"on\"}}}")).DirectoryMayHaveChanged);
        Assert.True(map.Apply(Json("{\"c\":{\"light.unheard_of\":{\"+\":{\"s\":\"on\"}}}}")).DirectoryMayHaveChanged);
        Assert.True(map.TryGet("light.unheard_of", out var made));
        Assert.Equal("on", made.State);
    }

    [Fact]
    public void Reset_forgets_everything_and_malformed_parts_are_skipped()
    {
        var map = new HomeLiveStateMap();
        map.Apply(Json("{\"a\":{\"light.a\":{\"s\":\"on\"}}}"));
        map.Reset();
        Assert.Equal(0, map.Count);
        Assert.Empty(map.Apply(Json("[]")).Changed);
        Assert.Empty(map.Apply(Json("{\"a\":[1],\"c\":\"x\",\"r\":{}}")).Changed);
        var odd = map.Apply(Json("{\"a\":{\"light.x\":5,\"light.y\":{\"s\":7,\"lc\":\"soon\",\"a\":3}}}"));
        Assert.Equal(new[] { "light.y" }, odd.Changed);
        Assert.True(map.TryGet("light.y", out var y));
        Assert.Equal("unknown", y.State);
        Assert.Null(y.LastChanged);
        Assert.Empty(y.Attributes);
    }

    [Fact]
    public void Snapshot_is_a_copy()
    {
        var map = new HomeLiveStateMap();
        map.Apply(Json("{\"a\":{\"light.a\":{\"s\":\"on\"}}}"));
        var snapshot = map.Snapshot();
        map.Apply(Json("{\"r\":[\"light.a\"]}"));
        Assert.Single(snapshot);
        Assert.Equal(0, map.Count);
    }
}

/// <summary>The reconnect wait: exponential, capped, jittered</summary>
public class HomeLiveBackoffTests
{
    [Theory]
    [InlineData(1, 1000, 60000, 1.0, 1000)]
    [InlineData(2, 1000, 60000, 1.0, 2000)]
    [InlineData(4, 1000, 60000, 1.0, 8000)]
    [InlineData(10, 1000, 60000, 1.0, 60000)]
    [InlineData(500, 1000, 60000, 1.0, 60000)]
    [InlineData(3, 1000, 60000, 0.0, 2000)]
    [InlineData(10, 1000, 60000, 0.0, 30000)]
    public void The_wait_doubles_up_to_the_cap_and_jitter_takes_up_to_half_off(int attempt, int baseMs, int maxMs, double random, double expectedMs) =>
        Assert.Equal(expectedMs, HomeLiveFeed.BackoffDelay(attempt, baseMs, maxMs, random).TotalMilliseconds, 0.5);

    [Fact]
    public void The_wait_never_exceeds_the_cap_whatever_the_jitter()
    {
        for (var attempt = 1; attempt < 40; attempt++)
        {
            foreach (var random in new[] { 0.0, 0.3, 0.999, 1.0, 5.0, -1.0 })
            {
                var ms = HomeLiveFeed.BackoffDelay(attempt, 1000, 60000, random).TotalMilliseconds;
                Assert.InRange(ms, 500, 60000);
            }
        }
    }
}

/// <summary>The feed: lazy start, visibility, the allow-list, reconnect and slow clients</summary>
public class HomeLiveFeedTests
{
    private const string Owner = "owner-1";

    private sealed class Rig : IAsyncDisposable
    {
        public HomeFixture Fixture { get; } = new(DateTimeOffset.UtcNow);
        public FakeLiveSocketFactory Sockets { get; }
        public FakePrefsStore Prefs { get; } = new();
        public HomeLiveFeed Feed { get; }
        public HomeOptions Options { get; }

        public Rig(Action<HomeOptions>? tweak = null)
        {
            Sockets = FakeLiveSocketFactory.From(Fixture);
            Options = new HomeOptions
            {
                Enabled = true,
                AccessToken = "unused",
                LiveIdleSeconds = 1,
                LiveReconnectBaseMilliseconds = 20,
                LiveReconnectMaxMilliseconds = 100,
                LiveViewRefreshSeconds = 300,
                LiveClientQueue = 8,
                LiveMaxClients = 5
            };
            tweak?.Invoke(Options);
            var services = new ServiceCollection().AddSingleton<IHomePrefsStore>(Prefs).BuildServiceProvider();
            var directory = new HomeDirectory(Sockets, Options, TimeProvider.System, NullLogger<HomeDirectory>.Instance);
            Feed = new HomeLiveFeed(Sockets, directory, services.GetRequiredService<IServiceScopeFactory>(), Options, TimeProvider.System, NullLogger<HomeLiveFeed>.Instance);
        }

        public async Task<HomeLiveSubscription> AttachAsync(string owner = Owner, string? session = null) =>
            await Feed.AttachAsync(owner, session ?? Guid.NewGuid().ToString("N"), CancellationToken.None) ?? throw new InvalidOperationException("A cap was reached");

        public ValueTask DisposeAsync() => Feed.DisposeAsync();
    }

    private static JsonElement Data(HomeLiveEvent e)
    {
        using var doc = JsonDocument.Parse(e.Data!);
        return doc.RootElement.Clone();
    }

    private static async Task<FakeLiveSocket> ConnectedAsync(Rig rig, int number, params (string Id, string State, object? Attributes)[] entities)
    {
        var feed = await rig.Sockets.WaitForFeedAsync(number);
        feed.Push(FakeLiveSocket.Added(entities));
        await LiveWait.UntilAsync(() => rig.Feed.Connected, what: "the feed to connect");
        return feed;
    }

    [Fact]
    public async Task Nothing_runs_until_a_stream_opens_and_the_connection_closes_after_the_last_one_leaves()
    {
        await using var rig = new Rig();
        Assert.False(rig.Feed.IsRunning);
        Assert.Empty(rig.Sockets.Feeds);

        var first = await rig.AttachAsync();
        var feed1 = await ConnectedAsync(rig, 1, ("light.hall", "on", null));
        Assert.True(rig.Feed.IsRunning);
        var second = await rig.AttachAsync();
        first.Dispose();
        await Task.Delay(1300);
        Assert.True(rig.Feed.IsRunning);
        Assert.False(feed1.Disposed);

        second.Dispose();
        await LiveWait.UntilAsync(() => !rig.Feed.IsRunning, what: "the idle close");
        await LiveWait.UntilAsync(() => feed1.Disposed, what: "the socket to close");
        Assert.False(rig.Feed.Connected);
        Assert.Equal(0, rig.Feed.ClientCount);

        var third = await rig.AttachAsync();
        await rig.Sockets.WaitForFeedAsync(2);
        third.Dispose();
    }

    [Fact]
    public async Task A_stream_that_comes_back_within_the_idle_time_keeps_the_same_connection()
    {
        await using var rig = new Rig(o => o.LiveIdleSeconds = 2);
        var first = await rig.AttachAsync();
        var feed1 = await ConnectedAsync(rig, 1, ("light.hall", "on", null));
        first.Dispose();
        await Task.Delay(500);
        var again = await rig.AttachAsync();
        await Task.Delay(2200);
        Assert.True(rig.Feed.IsRunning);
        Assert.False(feed1.Disposed);
        Assert.Single(rig.Sockets.Feeds);
        again.Dispose();
    }

    [Fact]
    public async Task Only_entities_the_owner_can_see_are_published()
    {
        await using var rig = new Rig();
        using var sub = await rig.AttachAsync();
        await using var reader = new LiveEventReader(sub);
        var feed = await ConnectedAsync(rig, 1,
            ("light.hall", "on", null),
            ("sensor.living_room_m9plus_download_speed", "5", null),
            ("sun.sun", "above_horizon", null),
            ("sensor.hp_color_laserjet_marker_hidden", "1", null),
            ("sensor.hp_color_laserjet_uptime", "2026-12-01T00:00:00+00:00", null),
            ("camera.porch", "idle", null),
            ("sensor.sun_next_rising", "x", null),
            ("sensor.backup_backup_manager_state", "idle", null),
            ("sensor.switcher_touch_cdde_auto_off", "unknown", null),
            ("light.not_in_any_registry", "on", null));
        feed.Push(FakeLiveSocket.Changed("light.hall", "off"));
        feed.Push(FakeLiveSocket.Changed("sensor.living_room_m9plus_download_speed", "6"));
        feed.Push(FakeLiveSocket.Changed("sun.sun", "below_horizon"));
        feed.Push(FakeLiveSocket.Changed("sensor.hp_color_laserjet_marker_hidden", "2"));
        feed.Push(FakeLiveSocket.Changed("camera.porch", "recording"));
        feed.Push(FakeLiveSocket.Changed("sensor.sun_next_rising", "y"));
        feed.Push(FakeLiveSocket.Changed("sensor.backup_backup_manager_state", "create_backup"));
        feed.Push(FakeLiveSocket.Changed("sensor.switcher_touch_cdde_auto_off", "5"));
        feed.Push(FakeLiveSocket.Changed("light.not_in_any_registry", "off"));

        var events = await reader.DrainAsync(700);
        var published = events.Where(e => e.Name == "entity").Select(e => Data(e).GetProperty("entityId").GetString()).OrderBy(x => x).ToList();
        Assert.Equal(new[] { "light.hall", "sensor.living_room_m9plus_download_speed" }, published);
        var hall = Data(events.First(e => e.Name == "entity" && Data(e).GetProperty("entityId").GetString() == "light.hall"));
        Assert.Equal("off", hall.GetProperty("state").GetString());
        Assert.True(hall.GetProperty("available").GetBoolean());
        Assert.Equal(HomeFixture.Light, hall.GetProperty("deviceId").GetString());
    }

    [Fact]
    public async Task A_device_the_owner_hid_is_not_published()
    {
        await using var rig = new Rig();
        rig.Prefs.Stored[Owner] = HomeFixture.PrefsJson(new Dictionary<string, string> { [HomeFixture.Light] = "\"hidden\":true" });
        using var sub = await rig.AttachAsync();
        await using var reader = new LiveEventReader(sub);
        var feed = await ConnectedAsync(rig, 1, ("light.hall", "on", null), ("climate.ac", "cool", null));
        feed.Push(FakeLiveSocket.Changed("light.hall", "off"));
        feed.Push(FakeLiveSocket.Changed("climate.ac", "heat"));

        var events = await reader.DrainAsync(600);
        var published = events.Where(e => e.Name == "entity").Select(e => Data(e).GetProperty("entityId").GetString()).ToList();
        Assert.Equal(new[] { "climate.ac" }, published);
    }

    [Fact]
    public async Task Every_stream_gets_only_what_its_own_owner_may_see()
    {
        await using var rig = new Rig();
        rig.Prefs.Stored["owner-b"] = HomeFixture.PrefsJson(new Dictionary<string, string> { [HomeFixture.Ac] = "\"hidden\":true" });
        using var a = await rig.AttachAsync("owner-a");
        using var b = await rig.AttachAsync("owner-b");
        await using var readerA = new LiveEventReader(a);
        await using var readerB = new LiveEventReader(b);
        var feed = await ConnectedAsync(rig, 1, ("climate.ac", "cool", null));
        feed.Push(FakeLiveSocket.Changed("climate.ac", "heat"));

        Assert.Contains(await readerA.DrainAsync(500), e => e.Name == "entity");
        Assert.DoesNotContain(await readerB.DrainAsync(500), e => e.Name == "entity");
    }

    [Fact]
    public async Task Tokens_and_pictures_never_reach_the_stream_only_allow_listed_attributes_and_the_image_path()
    {
        await using var rig = new Rig();
        using var sub = await rig.AttachAsync();
        await using var reader = new LiveEventReader(sub);
        var media = HomeFixture.SamsungMedia;
        var feed = await ConnectedAsync(rig, 1,
            (media, "playing", new { access_token = "SECRETTOKEN", volume_level = 0.3 }),
            ("lock.front_door", "locked", new { access_token = "LOCKSECRET" }));
        feed.Push(FakeLiveSocket.Changed(media, "paused", new
        {
            entity_picture = "/api/media_player_proxy/" + media + "?token=NEWSECRET&cache=9",
            access_token = "NEWSECRET",
            media_title = "News",
            volume_level = 0.5,
            nested = new { access_token = "DEEP" },
            source_list = new object[] { "TV", new { token = "DEEP" } }
        }));
        feed.Push(FakeLiveSocket.Changed("lock.front_door", "unlocked", new { entity_picture = "http://evil.example/x.png?access_token=EVIL", access_token = "LOCKSECRET2" }));

        var raw = (await reader.DrainAsync(600)).Where(e => e.Name == "entity").ToList();
        Assert.Equal(2, raw.Count);
        foreach (var e in raw)
        {
            foreach (var secret in new[] { "SECRETTOKEN", "NEWSECRET", "LOCKSECRET", "EVIL", "DEEP", "access_token", "entity_picture", "evil.example" })
            {
                Assert.DoesNotContain(secret, e.Data!, StringComparison.Ordinal);
            }
        }

        var tv = Data(raw.Single(e => Data(e).GetProperty("entityId").GetString() == media));
        Assert.Equal($"/api/home/v2/entities/{media}/image", tv.GetProperty("picture").GetString());
        Assert.Equal("News", tv.GetProperty("attributes").GetProperty("media_title").GetString());
        Assert.Equal(0.5, tv.GetProperty("attributes").GetProperty("volume_level").GetDouble());
        Assert.False(tv.GetProperty("attributes").TryGetProperty("nested", out _));
        var door = Data(raw.Single(e => Data(e).GetProperty("entityId").GetString() == "lock.front_door"));
        Assert.False(door.TryGetProperty("picture", out _));
        Assert.Empty(door.GetProperty("attributes").EnumerateObject());
    }

    [Fact]
    public async Task The_heaters_time_left_follows_its_switch_and_its_shutdown_sensor()
    {
        await using var rig = new Rig();
        using var sub = await rig.AttachAsync();
        await using var reader = new LiveEventReader(sub);
        var feed = await ConnectedAsync(rig, 1, (HomeFixture.Heater, "on", null), (HomeFixture.HeaterSensor, "unknown", new { device_class = "timestamp" }));

        feed.Push(FakeLiveSocket.Changed(HomeFixture.HeaterSensor, DateTimeOffset.UtcNow.AddMinutes(20).ToString("o")));
        var sensor = Data(await reader.NextNamedAsync("entity"));
        Assert.Equal(HomeFixture.HeaterSensor, sensor.GetProperty("entityId").GetString());
        var left = sensor.GetProperty("autoOff").GetProperty("secondsLeft").GetInt64();
        Assert.InRange(left, 1150, 1200);

        feed.Push(FakeLiveSocket.Changed(HomeFixture.Heater, "off", lastChanged: DateTimeOffset.UtcNow));
        var off = Data(await reader.NextNamedAsync("entity"));
        Assert.Equal(HomeFixture.Heater, off.GetProperty("entityId").GetString());
        Assert.Equal(JsonValueKind.Null, off.GetProperty("autoOff").ValueKind);

        feed.Push(FakeLiveSocket.Changed("light.hall", "off"));
        feed.Push(FakeLiveSocket.Changed("sensor.second_floor_switcher_touch_cdde_power", "0"));
        var others = (await reader.DrainAsync(500)).Where(e => e.Name == "entity").Select(Data).ToList();
        Assert.DoesNotContain(others, d => d.TryGetProperty("autoOff", out _) && d.GetProperty("entityId").GetString() != HomeFixture.HeaterSensor
            && d.GetProperty("entityId").GetString() != HomeFixture.Heater);
    }

    [Fact]
    public async Task An_unchanged_patch_is_not_sent_twice()
    {
        await using var rig = new Rig();
        using var sub = await rig.AttachAsync();
        await using var reader = new LiveEventReader(sub);
        var feed = await ConnectedAsync(rig, 1, ("light.hall", "on", new { brightness = 10 }));
        var at = DateTimeOffset.UtcNow.AddMinutes(-5);
        feed.Push(FakeLiveSocket.Changed("light.hall", "on", new { brightness = 99 }, lastChanged: at));
        feed.Push(FakeLiveSocket.Changed("light.hall", "on", new { last_reported = "noise", not_allowed = 1 }, lastChanged: at));
        feed.Push(FakeLiveSocket.Changed("light.hall", "on", new { brightness = 100 }, lastChanged: at));

        var entity = (await reader.DrainAsync(500)).Where(e => e.Name == "entity").Select(Data).ToList();
        Assert.Equal(new[] { 99, 100 }, entity.Select(d => d.GetProperty("attributes").GetProperty("brightness").GetInt32()).ToArray());
    }

    [Fact]
    public async Task After_the_link_drops_the_feed_reconnects_reports_status_and_asks_pages_to_refresh()
    {
        await using var rig = new Rig();
        using var sub = await rig.AttachAsync();
        await using var reader = new LiveEventReader(sub);
        var feed1 = await ConnectedAsync(rig, 1, ("light.hall", "on", null));

        feed1.Drop();
        var feed2 = await rig.Sockets.WaitForFeedAsync(2);
        feed2.Push(FakeLiveSocket.Added(("light.hall", "off", null)));
        await LiveWait.UntilAsync(() => rig.Feed.Connected);
        feed2.Push(FakeLiveSocket.Changed("light.hall", "on"));

        var events = await reader.DrainAsync(600);
        var status = events.Where(e => e.Name == "status").Select(e => Data(e).GetProperty("connected").GetBoolean()).ToList();
        Assert.Equal(new[] { true, false, true }, status);
        var names = events.Select(e => e.Name).ToList();
        Assert.Contains("refresh", names);
        Assert.Equal("on", Data(events.Last(e => e.Name == "entity")).GetProperty("state").GetString());
    }

    [Fact]
    public async Task While_home_assistant_is_down_the_feed_keeps_retrying_with_a_wait()
    {
        await using var rig = new Rig();
        rig.Sockets.FailWith = new HomeUnavailableException("down");
        using var sub = await rig.AttachAsync();
        Assert.False(sub.Connected);
        await Task.Delay(500);
        Assert.True(rig.Feed.IsRunning);
        Assert.True(rig.Sockets.Connections > 3);
        Assert.True(rig.Sockets.Connections < 60, "reconnects were not spaced out: " + rig.Sockets.Connections);

        rig.Sockets.FailWith = null;
        var feed = await rig.Sockets.WaitForFeedAsync(1);
        feed.Push(FakeLiveSocket.Added(("light.hall", "on", null)));
        await LiveWait.UntilAsync(() => rig.Feed.Connected);
    }

    [Fact]
    public async Task A_refused_token_stops_the_retries_until_a_stream_opens_again()
    {
        await using var rig = new Rig();
        rig.Sockets.FailWith = new HomeAuthRefusedException();
        using var first = await rig.AttachAsync();
        await LiveWait.UntilAsync(() => !rig.Feed.IsRunning, what: "the feed to stop");
        var seen = rig.Sockets.Connections;
        await Task.Delay(400);
        Assert.Equal(seen, rig.Sockets.Connections);

        rig.Sockets.FailWith = null;
        using var second = await rig.AttachAsync();
        var feed = await rig.Sockets.WaitForFeedAsync(1);
        feed.Push(FakeLiveSocket.Added(("light.hall", "on", null)));
        await LiveWait.UntilAsync(() => rig.Feed.Connected);
    }

    [Fact]
    public async Task A_slow_client_is_reset_with_a_refresh_and_never_holds_up_the_others()
    {
        await using var rig = new Rig(o => o.LiveClientQueue = 4);
        using var slow = await rig.AttachAsync();
        using var fast = await rig.AttachAsync();
        await using var fastReader = new LiveEventReader(fast);
        var feed = await ConnectedAsync(rig, 1, ("light.hall", "on", null));
        await fastReader.NextNamedAsync("status");

        for (var i = 0; i < 25; i++)
        {
            feed.Push(FakeLiveSocket.Changed("light.hall", "v" + i));
            var e = await fastReader.NextNamedAsync("entity", 3000);
            Assert.Equal("v" + i, Data(e).GetProperty("state").GetString());
        }

        Assert.Equal(0, fast.Resets);
        await using var slowReader = new LiveEventReader(slow);
        var first = await slowReader.NextAsync();
        Assert.Equal("refresh", first?.Name);
        Assert.Equal(1, slow.Resets);

        feed.Push(FakeLiveSocket.Changed("light.hall", "after"));
        Assert.Equal("after", Data(await slowReader.NextNamedAsync("entity")).GetProperty("state").GetString());
        Assert.Equal("after", Data(await fastReader.NextNamedAsync("entity")).GetProperty("state").GetString());
    }

    [Fact]
    public async Task A_reader_that_waits_gets_a_heartbeat()
    {
        await using var rig = new Rig();
        using var sub = await rig.AttachAsync();
        await using var reader = new LiveEventReader(sub, TimeSpan.FromMilliseconds(100));
        var beat = await reader.NextAsync(2000);
        Assert.True(beat?.IsHeartbeat);
    }

    [Fact]
    public async Task Streams_beyond_the_cap_are_refused_until_one_closes()
    {
        await using var rig = new Rig(o => o.LiveMaxClients = 2);
        var a = await rig.AttachAsync();
        var b = await rig.AttachAsync();
        Assert.Null(await rig.Feed.AttachAsync(Owner, "another-session", CancellationToken.None));
        Assert.Equal(2, rig.Feed.ClientCount);
        a.Dispose();
        var c = await rig.Feed.AttachAsync(Owner, "another-session", CancellationToken.None);
        Assert.NotNull(c);
        b.Dispose();
        c!.Dispose();
    }

    [Fact]
    public async Task A_new_device_in_home_assistant_sends_a_refresh()
    {
        await using var rig = new Rig();
        using var sub = await rig.AttachAsync();
        await using var reader = new LiveEventReader(sub);
        var feed = await ConnectedAsync(rig, 1, ("light.hall", "on", null));
        Assert.DoesNotContain(await reader.DrainAsync(300), e => e.Name == "refresh");

        var more = new HomeFixture(DateTimeOffset.UtcNow);
        more.Device("dev-new-lamp", "New lamp", "bedroom");
        more.Entity("light.new_lamp", "hue", "dev-new-lamp", "on");
        rig.Sockets.Load(more);
        feed.Push(FakeLiveSocket.Added(("light.new_lamp", "on", null)));

        await reader.NextNamedAsync("refresh", 6000);
    }

    [Fact]
    public async Task An_added_entity_that_changes_nothing_visible_sends_no_refresh()
    {
        await using var rig = new Rig();
        using var sub = await rig.AttachAsync();
        await using var reader = new LiveEventReader(sub);
        var feed = await ConnectedAsync(rig, 1, ("light.hall", "on", null));
        feed.Push(FakeLiveSocket.Added(("sensor.ghost", "1", null)));
        Assert.DoesNotContain(await reader.DrainAsync(2500), e => e.Name == "refresh");
    }

    [Fact]
    public async Task One_session_may_hold_two_streams_and_all_sessions_four_and_a_closed_stream_frees_its_slot()
    {
        await using var rig = new Rig(o =>
        {
            o.LiveMaxClients = 4;
            o.LiveMaxPerSession = 2;
        });
        var a1 = await rig.AttachAsync(session: "a");
        var a2 = await rig.AttachAsync(session: "a");
        Assert.Null(await rig.Feed.AttachAsync(Owner, "a", CancellationToken.None));
        var b1 = await rig.AttachAsync(session: "b");
        var b2 = await rig.AttachAsync(session: "b");
        Assert.Null(await rig.Feed.AttachAsync(Owner, "c", CancellationToken.None));
        Assert.Equal(4, rig.Feed.ClientCount);

        a1.Dispose();
        a1.Dispose();
        Assert.Equal(3, rig.Feed.ClientCount);
        var a3 = await rig.Feed.AttachAsync(Owner, "a", CancellationToken.None);
        Assert.NotNull(a3);
        Assert.Null(await rig.Feed.AttachAsync(Owner, "a", CancellationToken.None));
        foreach (var s in new[] { a2, a3!, b1, b2 })
        {
            s.Dispose();
        }
    }

    [Fact]
    public void The_default_caps_are_four_streams_in_all_and_two_per_session()
    {
        var options = new HomeOptions();
        Assert.Equal(4, options.LiveMaxClients);
        Assert.Equal(2, options.LiveMaxPerSession);
    }

    [Fact]
    public async Task A_failure_while_reading_the_home_does_not_leak_the_slot_or_the_connection()
    {
        await using var rig = new Rig(o => o.LiveMaxClients = 1);
        rig.Prefs.Fail = new InvalidOperationException("the database is down");
        var sub = await rig.AttachAsync();
        Assert.Equal(1, rig.Feed.ClientCount);
        Assert.Null(await rig.Feed.AttachAsync(Owner, "other", CancellationToken.None));

        sub.Dispose();
        Assert.Equal(0, rig.Feed.ClientCount);
        await LiveWait.UntilAsync(() => !rig.Feed.IsRunning, what: "the idle close");
        rig.Prefs.Fail = null;
        var again = await rig.AttachAsync();
        again.Dispose();
    }

    [Fact]
    public async Task A_stream_that_opened_while_the_prefs_failed_is_told_to_refresh_once_the_home_can_be_read()
    {
        await using var rig = new Rig(o => o.LiveViewRefreshSeconds = 1);
        rig.Prefs.Fail = new InvalidOperationException("the database is down");
        using var sub = await rig.AttachAsync();
        await using var reader = new LiveEventReader(sub);
        await ConnectedAsync(rig, 1, ("light.hall", "on", null));
        rig.Prefs.Fail = null;
        await reader.NextNamedAsync("refresh", 6000);
    }

    [Fact]
    public async Task Saving_choices_has_the_views_rebuilt_at_once_so_a_hide_reaches_open_streams()
    {
        await using var rig = new Rig();
        using var sub = await rig.AttachAsync();
        await using var reader = new LiveEventReader(sub);
        var feed = await ConnectedAsync(rig, 1, ("light.hall", "on", null));
        Assert.DoesNotContain(await reader.DrainAsync(300), e => e.Name == "refresh");

        rig.Prefs.Stored[Owner] = HomeFixture.PrefsJson(new Dictionary<string, string> { [HomeFixture.Light] = "\"hidden\":true" });
        rig.Feed.MarkViewsDirty();
        await reader.NextNamedAsync("refresh", 6000);
        feed.Push(FakeLiveSocket.Changed("light.hall", "off"));
        Assert.DoesNotContain(await reader.DrainAsync(500), e => e.Name == "entity");
    }

    [Fact]
    public async Task After_an_idle_stop_and_a_quick_reattach_only_the_new_connection_publishes_each_change_once()
    {
        await using var rig = new Rig();
        var first = await rig.AttachAsync();
        var feed1 = await ConnectedAsync(rig, 1, ("light.hall", "on", null));
        await rig.Feed.StopAsync(CancellationToken.None);
        first.Dispose();
        await LiveWait.UntilAsync(() => feed1.Disposed);

        using var second = await rig.AttachAsync();
        await using var reader = new LiveEventReader(second);
        var feed2 = await rig.Sockets.WaitForFeedAsync(2);
        feed2.Push(FakeLiveSocket.Added(("light.hall", "on", null)));
        await LiveWait.UntilAsync(() => rig.Feed.Connected);
        feed2.Push(FakeLiveSocket.Changed("light.hall", "off"));
        feed1.Push(FakeLiveSocket.Changed("light.hall", "stale"));

        var entity = (await reader.DrainAsync(600)).Where(e => e.Name == "entity").Select(Data).ToList();
        Assert.Equal(new[] { "off" }, entity.Select(d => d.GetProperty("state").GetString()).ToArray());
    }

    [Fact]
    public async Task Stop_closes_the_connection()
    {
        await using var rig = new Rig();
        using var sub = await rig.AttachAsync();
        var feed = await ConnectedAsync(rig, 1, ("light.hall", "on", null));
        await rig.Feed.StopAsync(CancellationToken.None);
        Assert.False(rig.Feed.IsRunning);
        await LiveWait.UntilAsync(() => feed.Disposed, what: "the socket to close");
    }
}

/// <summary>GET /api/home/v2/live: the admin gate first, the event stream, the cap, and a clean end</summary>
public class HomeLiveEndpointTests
{
    private const string Admin = "admin@example.com";
    private const string Family = "family@example.com";
    private const string Url = "/api/home/v2/live";

    private sealed record Block(string? Name, string? Data, bool Comment);

    /// <summary>Reads server-sent events off an open response</summary>
    private sealed class SseClient : IAsyncDisposable
    {
        private readonly HttpResponseMessage _response;
        private readonly CancellationTokenSource _cts;
        private readonly StreamReader _reader;
        private Task<string?>? _line;
        private bool _disposed;

        private SseClient(HttpResponseMessage response, CancellationTokenSource cts, StreamReader reader)
        {
            _response = response;
            _cts = cts;
            _reader = reader;
        }

        public HttpResponseMessage Response => _response;

        public static async Task<SseClient> OpenAsync(SecurityTestHost host)
        {
            var cts = new CancellationTokenSource();
            var response = await host.OpenStreamAsync(Url, cts.Token);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return new SseClient(response, cts, new StreamReader(await response.Content.ReadAsStreamAsync(), Encoding.UTF8));
        }

        /// <summary>The next event or comment block, or null when nothing came in time</summary>
        public async Task<Block?> NextAsync(int milliseconds = 5000)
        {
            string? name = null;
            string? data = null;
            var comment = false;
            var sawAny = false;
            var until = DateTime.UtcNow.AddMilliseconds(milliseconds);
            while (true)
            {
                _line ??= _reader.ReadLineAsync(_cts.Token).AsTask();
                var left = (int)(until - DateTime.UtcNow).TotalMilliseconds;
                if (left <= 0 || await Task.WhenAny(_line, Task.Delay(left)) != _line)
                {
                    return null;
                }

                var line = await _line;
                _line = null;
                if (line == null)
                {
                    return null;
                }

                if (line.Length == 0)
                {
                    if (sawAny)
                    {
                        return new Block(name, data, comment);
                    }

                    continue;
                }

                if (line.StartsWith("retry:", StringComparison.Ordinal))
                {
                    continue;
                }

                sawAny = true;
                if (line.StartsWith(':'))
                {
                    comment = true;
                }
                else if (line.StartsWith("event: ", StringComparison.Ordinal))
                {
                    name = line[7..];
                }
                else if (line.StartsWith("data: ", StringComparison.Ordinal))
                {
                    data = line[6..];
                }
            }
        }

        public async Task<Block> NextNamedAsync(string name, int milliseconds = 5000)
        {
            var until = DateTime.UtcNow.AddMilliseconds(milliseconds);
            while (DateTime.UtcNow < until)
            {
                if (await NextAsync(Math.Max(1, (int)(until - DateTime.UtcNow).TotalMilliseconds)) is { } b && b.Name == name)
                {
                    return b;
                }
            }

            throw new TimeoutException("No " + name + " event arrived");
        }

        public async ValueTask DisposeAsync()
        {
            if (_disposed)
            {
                return;
            }

            _disposed = true;
            _cts.Cancel();
            try
            {
                if (_line != null)
                {
                    await _line;
                }
            }
            catch (Exception ex) when (ex is OperationCanceledException or IOException)
            {
                // The read ended with the connection
            }

            _reader.Dispose();
            _response.Dispose();
            _cts.Dispose();
        }
    }

    private sealed record Rig(SecurityTestHost Host, FakeLiveSocketFactory Sockets) : IAsyncDisposable
    {
        public HomeLiveFeed Feed => Host.Services.GetRequiredService<HomeLiveFeed>();

        public ValueTask DisposeAsync() => Host.DisposeAsync();
    }

    private static async Task<Rig> StartAsync(bool enabled = true, bool signInAdmin = true, bool signIn = true, int maxClients = 5, bool extraControllers = false)
    {
        var sockets = FakeLiveSocketFactory.From(new HomeFixture(DateTimeOffset.UtcNow));
        var config = new Dictionary<string, string?>
        {
            ["Echo:AdminEmails"] = Admin,
            ["Home:Enabled"] = enabled ? "true" : "false",
            ["Home:AccessToken"] = "unused",
            ["Home:LiveHeartbeatSeconds"] = "1",
            ["Home:LiveIdleSeconds"] = "1",
            ["Home:LiveMaxClients"] = maxClients.ToString(),
            ["Home:LiveViewRefreshSeconds"] = "300"
        };
        var host = await SecurityTestHost.StartAsync($"{Admin}; {Family}", config: config, services: s =>
        {
            s.AddSingleton<IHomeAssistantSocketFactory>(sockets);
            s.AddSingleton<IHomePrefsStore>(new FakePrefsStore());
            s.AddSingleton(new AtlasReadiness { Configured = true, Ready = true });
            if (extraControllers)
            {
                s.AddControllers().AddApplicationPart(typeof(HomeProbeController).Assembly);
            }
        });
        if (signIn)
        {
            var email = signInAdmin ? Admin : Family;
            Assert.Equal(HttpStatusCode.Redirect, (await host.SignInAsync(subject: "sub-" + email, email: email)).StatusCode);
        }

        return new Rig(host, sockets);
    }

    [Fact]
    public async Task An_invited_user_who_is_not_an_admin_gets_404_and_nothing_opens()
    {
        await using var rig = await StartAsync(signInAdmin: false);
        var res = await rig.Host.SendAsync(HttpMethod.Get, Url, appHeaders: false);
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        Assert.Contains("NOT_FOUND", await res.Content.ReadAsStringAsync());
        Assert.NotEqual("text/event-stream", res.Content.Headers.ContentType?.MediaType);
        Assert.Equal(0, rig.Sockets.Connections);
        Assert.Equal(0, rig.Feed.ClientCount);
        Assert.False(rig.Feed.IsRunning);
    }

    [Fact]
    public async Task Without_a_session_the_stream_is_401()
    {
        await using var rig = await StartAsync(signIn: false);
        var res = await rig.Host.SendAsync(HttpMethod.Get, Url, appHeaders: false);
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        Assert.Equal(0, rig.Sockets.Connections);
        Assert.False(rig.Feed.IsRunning);
    }

    [Fact]
    public async Task While_the_module_is_off_the_stream_is_404()
    {
        await using var rig = await StartAsync(enabled: false);
        var res = await rig.Host.SendAsync(HttpMethod.Get, Url, appHeaders: false);
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        Assert.Equal(0, rig.Sockets.Connections);
    }

    [Fact]
    public async Task The_admin_gets_an_event_stream_with_hello_status_entity_patches_and_heartbeats_and_it_ends_when_the_client_leaves()
    {
        await using var rig = await StartAsync();
        await using (var client = await SseClient.OpenAsync(rig.Host))
        {
            var headers = client.Response;
            Assert.Equal("text/event-stream", headers.Content.Headers.ContentType?.MediaType);
            Assert.Equal("no-cache", headers.Headers.CacheControl?.ToString());
            Assert.Equal("no", headers.Headers.GetValues("X-Accel-Buffering").Single());

            var hello = await client.NextNamedAsync("hello");
            using (var doc = JsonDocument.Parse(hello.Data!))
            {
                Assert.False(doc.RootElement.GetProperty("connected").GetBoolean());
                Assert.Equal(1, doc.RootElement.GetProperty("heartbeatSeconds").GetInt32());
            }

            Assert.Equal(1, rig.Feed.ClientCount);
            var feed = await rig.Sockets.WaitForFeedAsync(1);
            feed.Push(FakeLiveSocket.Added(("light.hall", "on", new { brightness = 10 }), ("sun.sun", "above_horizon", null)));
            using (var status = JsonDocument.Parse((await client.NextNamedAsync("status")).Data!))
            {
                Assert.True(status.RootElement.GetProperty("connected").GetBoolean());
            }

            feed.Push(FakeLiveSocket.Changed("sun.sun", "below_horizon"));
            feed.Push(FakeLiveSocket.Changed("light.hall", "off", new { brightness = 0, access_token = "SECRET" }));
            var entity = await client.NextNamedAsync("entity");
            using (var patch = JsonDocument.Parse(entity.Data!))
            {
                Assert.Equal("light.hall", patch.RootElement.GetProperty("entityId").GetString());
                Assert.Equal("off", patch.RootElement.GetProperty("state").GetString());
                Assert.DoesNotContain("SECRET", entity.Data!);
            }

            var beat = await client.NextAsync(3000);
            while (beat is { Comment: false })
            {
                beat = await client.NextAsync(3000);
            }

            Assert.NotNull(beat);
            Assert.True(beat!.Comment);
        }

        await LiveWait.UntilAsync(() => rig.Feed.ClientCount == 0, what: "the stream to end");
        await LiveWait.UntilAsync(() => !rig.Feed.IsRunning, what: "the idle close");
    }

    private static async Task<string> TicketKeyOfAsync(Rig rig) =>
        (await Task.FromResult(rig.Host.TicketKeys())).Single();

    [Fact]
    public async Task The_session_check_accepts_a_live_admin_session_and_refuses_a_signed_out_one_a_non_admin_one_and_a_missing_one()
    {
        await using var admin = await StartAsync();
        var check = admin.Host.Services.GetRequiredService<HomeLiveSessionCheck>();
        var key = await TicketKeyOfAsync(admin);
        Assert.True(await check.IsStillAdminAsync(key));
        Assert.False(await check.IsStillAdminAsync(key + "-other"));

        var logout = await admin.Host.SendAsync(HttpMethod.Post, "/api/auth/logout");
        Assert.True(logout.IsSuccessStatusCode, logout.StatusCode.ToString());
        Assert.False(await check.IsStillAdminAsync(key));

        await using var family = await StartAsync(signInAdmin: false);
        var familyKey = await TicketKeyOfAsync(family);
        Assert.False(await family.Host.Services.GetRequiredService<HomeLiveSessionCheck>().IsStillAdminAsync(familyKey));
    }

    [Fact]
    public async Task The_session_check_refuses_when_the_module_is_turned_off()
    {
        await using var rig = await StartAsync();
        var key = await TicketKeyOfAsync(rig);
        var options = rig.Host.Services.GetRequiredService<HomeOptions>();
        var check = rig.Host.Services.GetRequiredService<HomeLiveSessionCheck>();
        Assert.True(await check.IsStillAdminAsync(key));
        options.Enabled = false;
        Assert.False(await check.IsStillAdminAsync(key));
    }

    [Fact]
    public async Task Signing_out_mid_stream_ends_the_stream_even_while_events_keep_flowing()
    {
        await using var rig = await StartAsync();
        await using var client = await SseClient.OpenAsync(rig.Host);
        await client.NextNamedAsync("hello");
        var feed = await rig.Sockets.WaitForFeedAsync(1);
        feed.Push(FakeLiveSocket.Added(("light.hall", "on", null)));
        await client.NextNamedAsync("status");

        using var pump = new CancellationTokenSource();
        var pumping = Task.Run(async () =>
        {
            for (var i = 0; !pump.IsCancellationRequested; i++)
            {
                feed.Push(FakeLiveSocket.Changed("light.hall", "v" + i));
                await Task.Delay(50);
            }
        });
        Assert.NotNull(await client.NextNamedAsync("entity"));
        var logout = await rig.Host.SendAsync(HttpMethod.Post, "/api/auth/logout");
        Assert.True(logout.IsSuccessStatusCode);

        await LiveWait.UntilAsync(() => rig.Feed.ClientCount == 0, 6000, "the stream to end after sign-out");
        pump.Cancel();
        await pumping;
    }

    [Fact]
    public async Task A_third_stream_from_one_session_gets_429_while_another_session_still_fits()
    {
        await using var rig = await StartAsync(maxClients: 4);
        await using var one = await SseClient.OpenAsync(rig.Host);
        await using var two = await SseClient.OpenAsync(rig.Host);
        await one.NextNamedAsync("hello");
        await two.NextNamedAsync("hello");
        var third = await rig.Host.SendAsync(HttpMethod.Get, Url, appHeaders: false);
        Assert.Equal(HttpStatusCode.TooManyRequests, third.StatusCode);
        Assert.Contains("RATE_LIMITED", await third.Content.ReadAsStringAsync());
        Assert.Equal(2, rig.Feed.ClientCount);
    }

    [Fact]
    public async Task Saving_the_choices_over_the_api_sends_open_streams_a_refresh_at_once()
    {
        await using var rig = await StartAsync();
        await using var client = await SseClient.OpenAsync(rig.Host);
        await client.NextNamedAsync("hello");
        var feed = await rig.Sockets.WaitForFeedAsync(1);
        feed.Push(FakeLiveSocket.Added(("light.hall", "on", null)));
        await client.NextNamedAsync("status");

        var doc = $"{{\"version\":1,\"devices\":{{\"{HomeFixture.Light}\":{{\"hidden\":true}}}}}}";
        var put = await rig.Host.SendAsync(HttpMethod.Put, "/api/home/v2/prefs", content: new StringContent(doc, Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        await client.NextNamedAsync("refresh", 6000);
    }

    [Fact]
    public async Task A_request_body_that_kestrel_refuses_is_400_invalid_input_not_a_500()
    {
        await using var rig = await StartAsync(extraControllers: true);
        var res = await rig.Host.SendAsync(HttpMethod.Get, "/api/home/probe/too-large", appHeaders: false);
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Contains("INVALID_INPUT", await res.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Streams_beyond_the_cap_get_429_in_the_envelope_and_a_slot_frees_when_one_ends()
    {
        await using var rig = await StartAsync(maxClients: 2);
        await using var one = await SseClient.OpenAsync(rig.Host);
        await using var two = await SseClient.OpenAsync(rig.Host);
        await one.NextNamedAsync("hello");
        await two.NextNamedAsync("hello");

        var third = await rig.Host.SendAsync(HttpMethod.Get, Url, appHeaders: false);
        Assert.Equal(HttpStatusCode.TooManyRequests, third.StatusCode);
        Assert.Contains("RATE_LIMITED", await third.Content.ReadAsStringAsync());
        Assert.True(third.Headers.Contains("Retry-After"));
        Assert.Equal(2, rig.Feed.ClientCount);

        await one.DisposeAsync();
        await LiveWait.UntilAsync(() => rig.Feed.ClientCount == 1, what: "a slot to free");
        await using var again = await SseClient.OpenAsync(rig.Host);
        await again.NextNamedAsync("hello");
    }
}

/// <summary>A Home endpoint whose operation fails the way Kestrel does when a body exceeds the request size limit</summary>
[Microsoft.AspNetCore.Mvc.ApiController]
[Microsoft.AspNetCore.Mvc.Route("api/home/probe")]
public class HomeProbeController : ContactsApi.WebApi.Controllers.HomeControllerBase
{
    public HomeProbeController(HomeOptions options, AdminEmails admin, Microsoft.Extensions.Logging.ILogger<HomeProbeController> logger)
        : base(options, admin, logger)
    {
    }

    [Microsoft.AspNetCore.Mvc.HttpGet("too-large")]
    public Task<Microsoft.AspNetCore.Mvc.IActionResult> TooLarge() =>
        Run<object>(_ => throw new Microsoft.AspNetCore.Http.BadHttpRequestException("Request body too large.", 413));
}
