/**
 * @fileoverview The in-memory copy of every entity's state that the live feed keeps (Epic 23 story
 * 23.17, AD-59 rule 6). Home Assistant's <c>subscribe_entities</c> sends compressed messages: an
 * initial <c>a</c> (added: entity id to <c>{s, a, c, lc, lu}</c>) and later <c>c</c> (changed:
 * <c>{"+": {s, a, lc, lu, c}, "-": {a: [keys]}}</c>) and <c>r</c> (removed: entity ids). This class
 * applies those diffs and nothing else; it never leaves the process.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Text.Json;

namespace ContactsApi.Infrastructure.Home;

/// <summary>One entity's current state as the live feed knows it</summary>
/// <param name="State">The state text (<c>on</c>, <c>unavailable</c> ...)</param>
/// <param name="Attributes">Every attribute Home Assistant sent (filtered before anything reaches a browser)</param>
/// <param name="LastChanged">When the state last changed, when Home Assistant said</param>
public sealed record HomeLiveEntity(string State, IReadOnlyDictionary<string, JsonElement> Attributes, DateTimeOffset? LastChanged);

/// <summary>What one message changed</summary>
/// <param name="Changed">The entity ids that were added or changed</param>
/// <param name="DirectoryMayHaveChanged">An entity appeared that was not known, or one was removed; the registries may have changed</param>
public sealed record HomeLiveChange(IReadOnlyList<string> Changed, bool DirectoryMayHaveChanged);

/// <summary>The state map: apply Home Assistant's compressed messages, read the result</summary>
public sealed class HomeLiveStateMap
{
    private readonly object _gate = new();
    private readonly Dictionary<string, HomeLiveEntity> _entities = new(StringComparer.Ordinal);

    /// <summary>How many entities are known</summary>
    public int Count
    {
        get
        {
            lock (_gate)
            {
                return _entities.Count;
            }
        }
    }

    /// <summary>Forgets everything (a new connection starts with a full <c>a</c> message)</summary>
    public void Reset()
    {
        lock (_gate)
        {
            _entities.Clear();
        }
    }

    /// <summary>The known state of an entity</summary>
    public bool TryGet(string entityId, [System.Diagnostics.CodeAnalysis.MaybeNullWhen(false)] out HomeLiveEntity entity)
    {
        lock (_gate)
        {
            return _entities.TryGetValue(entityId, out entity);
        }
    }

    /// <summary>A copy of every known state</summary>
    public IReadOnlyDictionary<string, HomeLiveEntity> Snapshot()
    {
        lock (_gate)
        {
            return new Dictionary<string, HomeLiveEntity>(_entities, StringComparer.Ordinal);
        }
    }

    /// <summary>
    /// Applies one <c>subscribe_entities</c> event payload. Unknown or malformed parts are skipped, so a
    /// surprise from Home Assistant cannot break the feed.
    /// </summary>
    /// <param name="payload">The <c>event</c> value of the message</param>
    /// <returns>The entities that changed, and whether the registries may have changed</returns>
    public HomeLiveChange Apply(JsonElement payload)
    {
        var changed = new List<string>();
        var directory = false;
        if (payload.ValueKind != JsonValueKind.Object)
        {
            return new HomeLiveChange(changed, false);
        }

        lock (_gate)
        {
            var hadEntities = _entities.Count > 0;
            if (payload.TryGetProperty("a", out var added) && added.ValueKind == JsonValueKind.Object)
            {
                foreach (var p in added.EnumerateObject())
                {
                    if (p.Value.ValueKind != JsonValueKind.Object)
                    {
                        continue;
                    }

                    directory |= hadEntities && !_entities.ContainsKey(p.Name);
                    _entities[p.Name] = Full(p.Value);
                    changed.Add(p.Name);
                }
            }

            if (payload.TryGetProperty("c", out var diffs) && diffs.ValueKind == JsonValueKind.Object)
            {
                foreach (var p in diffs.EnumerateObject())
                {
                    if (p.Value.ValueKind != JsonValueKind.Object)
                    {
                        continue;
                    }

                    if (!_entities.TryGetValue(p.Name, out var current))
                    {
                        directory = true;
                        current = new HomeLiveEntity("unknown", new Dictionary<string, JsonElement>(), null);
                    }

                    _entities[p.Name] = Diff(current, p.Value);
                    changed.Add(p.Name);
                }
            }

            if (payload.TryGetProperty("r", out var removed) && removed.ValueKind == JsonValueKind.Array)
            {
                foreach (var id in removed.EnumerateArray())
                {
                    if (id.ValueKind == JsonValueKind.String && _entities.Remove(id.GetString()!))
                    {
                        directory = true;
                    }
                }
            }
        }

        return new HomeLiveChange(changed, directory);
    }

    private static HomeLiveEntity Full(JsonElement e)
    {
        var attributes = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        if (e.TryGetProperty("a", out var a) && a.ValueKind == JsonValueKind.Object)
        {
            foreach (var p in a.EnumerateObject())
            {
                attributes[p.Name] = p.Value;
            }
        }

        // Home Assistant leaves lu out when it equals lc
        var changed = Time(e, "lc") ?? Time(e, "lu");
        return new HomeLiveEntity(StateOf(e) ?? "unknown", attributes, changed);
    }

    private static HomeLiveEntity Diff(HomeLiveEntity current, JsonElement diff)
    {
        var state = current.State;
        var changed = current.LastChanged;
        var attributes = new Dictionary<string, JsonElement>(current.Attributes, StringComparer.Ordinal);
        if (diff.TryGetProperty("+", out var plus) && plus.ValueKind == JsonValueKind.Object)
        {
            state = StateOf(plus) ?? state;
            changed = Time(plus, "lc") ?? changed;
            if (plus.TryGetProperty("a", out var a) && a.ValueKind == JsonValueKind.Object)
            {
                foreach (var p in a.EnumerateObject())
                {
                    attributes[p.Name] = p.Value;
                }
            }
        }

        if (diff.TryGetProperty("-", out var minus) && minus.ValueKind == JsonValueKind.Object
            && minus.TryGetProperty("a", out var keys) && keys.ValueKind == JsonValueKind.Array)
        {
            foreach (var key in keys.EnumerateArray())
            {
                if (key.ValueKind == JsonValueKind.String)
                {
                    attributes.Remove(key.GetString()!);
                }
            }
        }

        return new HomeLiveEntity(state, attributes, changed);
    }

    private static string? StateOf(JsonElement e) =>
        e.TryGetProperty("s", out var s) && s.ValueKind == JsonValueKind.String ? s.GetString() : null;

    /// <summary>A Unix time in seconds (with a fraction) as a moment; null when absent or out of range</summary>
    private static DateTimeOffset? Time(JsonElement e, string name)
    {
        if (!e.TryGetProperty(name, out var v) || v.ValueKind != JsonValueKind.Number || !v.TryGetDouble(out var seconds)
            || !double.IsFinite(seconds) || seconds < 0 || seconds > 253402300799)
        {
            return null;
        }

        return DateTimeOffset.FromUnixTimeMilliseconds((long)(seconds * 1000));
    }
}
