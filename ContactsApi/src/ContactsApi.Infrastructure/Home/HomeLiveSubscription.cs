/**
 * @fileoverview One browser's live stream as the feed sees it (Epic 23 story 23.17, AD-59 rule 6): a
 * bounded queue of server-sent events. A client that cannot keep up never holds memory or the feed:
 * its queue is dropped and replaced by one <c>refresh</c>, which tells the page to re-read the state.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Runtime.CompilerServices;
using System.Threading.Channels;

namespace ContactsApi.Infrastructure.Home;

/// <summary>One server-sent event: a name and its JSON data, or a heartbeat when both are null</summary>
/// <param name="Name">The SSE event name: <c>entity</c>, <c>refresh</c> or <c>status</c></param>
/// <param name="Data">One line of JSON</param>
public sealed record HomeLiveEvent(string? Name, string? Data)
{
    /// <summary>A comment line that keeps the connection from looking idle to proxies</summary>
    public static HomeLiveEvent Heartbeat { get; } = new(null, null);

    /// <summary>Tells the page to re-read <c>/api/home/v2/state</c></summary>
    public static HomeLiveEvent Refresh { get; } = new("refresh", "{}");

    /// <summary>Whether this is a heartbeat</summary>
    public bool IsHeartbeat => Name == null;
}

/// <summary>A live stream's queue; dispose it when the client goes away</summary>
public sealed class HomeLiveSubscription : IDisposable
{
    private readonly Channel<HomeLiveEvent> _channel;
    private readonly Action<HomeLiveSubscription> _onDispose;
    private int _overflowed;
    private int _disposed;
    private int _resets;

    /// <summary>Creates the subscription (the feed does; tests may too)</summary>
    /// <param name="owner">The signed-in admin; only what this owner may see is delivered</param>
    /// <param name="sessionKey">The session's ticket key (the per-session limit counts by it)</param>
    /// <param name="capacity">How many events may wait before the queue is reset</param>
    /// <param name="onDispose">Called once on dispose, to unregister</param>
    public HomeLiveSubscription(string owner, string sessionKey, int capacity, Action<HomeLiveSubscription> onDispose)
    {
        Owner = owner;
        SessionKey = sessionKey;
        _onDispose = onDispose;
        _channel = Channel.CreateBounded<HomeLiveEvent>(new BoundedChannelOptions(Math.Max(1, capacity))
        {
            FullMode = BoundedChannelFullMode.Wait,
            SingleReader = true,
            SingleWriter = false
        });
    }

    /// <summary>The signed-in admin this stream belongs to</summary>
    public string Owner { get; }

    /// <summary>The session this stream belongs to</summary>
    public string SessionKey { get; }

    /// <summary>Whether the Home Assistant link was up when the stream opened</summary>
    public bool Connected { get; internal set; }

    /// <summary>True while the stream has no view of the home yet (Home Assistant was unreachable when it opened)</summary>
    internal bool AwaitingView { get; set; }

    /// <summary>How many times a slow client's queue was dropped</summary>
    public int Resets => Volatile.Read(ref _resets);

    /// <summary>
    /// Queues an event without ever waiting. When the queue is full the client is marked as behind: this
    /// and later events are dropped until it reads, and its next read yields a single <c>refresh</c>.
    /// </summary>
    /// <param name="liveEvent">The event</param>
    /// <returns>False when the event was not queued</returns>
    public bool TryPublish(HomeLiveEvent liveEvent)
    {
        if (Volatile.Read(ref _overflowed) == 1)
        {
            return false;
        }

        if (_channel.Writer.TryWrite(liveEvent))
        {
            return true;
        }

        Volatile.Write(ref _overflowed, 1);
        return false;
    }

    /// <summary>
    /// The events in order, with a heartbeat whenever nothing came for <paramref name="heartbeat"/>. A client
    /// that fell behind gets a <c>refresh</c> in place of the events it missed. Ends when the subscription is
    /// disposed.
    /// </summary>
    /// <param name="heartbeat">How long to wait for an event before yielding a heartbeat</param>
    /// <param name="ct">Cancels the read (the client left)</param>
    /// <exception cref="OperationCanceledException"><paramref name="ct"/> was cancelled</exception>
    public async IAsyncEnumerable<HomeLiveEvent> ReadAllAsync(TimeSpan heartbeat, [EnumeratorCancellation] CancellationToken ct)
    {
        while (true)
        {
            using var wait = CancellationTokenSource.CreateLinkedTokenSource(ct);
            wait.CancelAfter(heartbeat);
            var timedOut = false;
            var more = false;
            try
            {
                more = await _channel.Reader.WaitToReadAsync(wait.Token);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                timedOut = true;
            }

            if (timedOut)
            {
                yield return HomeLiveEvent.Heartbeat;
                continue;
            }

            if (!more)
            {
                yield break;
            }

            if (Interlocked.Exchange(ref _overflowed, 0) == 1)
            {
                while (_channel.Reader.TryRead(out _))
                {
                }

                Interlocked.Increment(ref _resets);
                yield return HomeLiveEvent.Refresh;
                continue;
            }

            while (_channel.Reader.TryRead(out var next))
            {
                yield return next;
            }
        }
    }

    /// <summary>Unregisters the stream and ends its reader (the events already queued are still read)</summary>
    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) == 1)
        {
            return;
        }

        _channel.Writer.TryComplete();
        _onDispose(this);
    }
}
