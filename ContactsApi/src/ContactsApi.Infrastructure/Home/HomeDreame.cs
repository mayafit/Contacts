/**
 * @fileoverview What Echo shows of a Dreame robot vacuum (Epic 23, story 23.22). The Dreame
 * integration puts about 260 entities on one device; the tab keeps the vacuum, a fixed list of
 * read-only readings and the live map camera, and drops the rest (child lock, volume, DND and every
 * other switch, select, number and button), so a payload stays small and nothing else is controllable.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Text.Json;

namespace ContactsApi.Infrastructure.Home;

/// <summary>A room a vacuum reports</summary>
/// <param name="Id">The segment id <c>clean_segment</c> takes</param>
/// <param name="Name">The room's name as the vacuum reports it</param>
/// <param name="Icon">A <c>mdi:</c> icon name, or null</param>
public sealed record HomeVacuumRoom(int Id, string Name, string? Icon);

/// <summary>Which entities of a Dreame device the tab keeps, and how the vacuum's rooms are read</summary>
public static class HomeDreame
{
    /// <summary>The translation key of the live map camera (the saved maps are <c>map_1</c> to <c>map_4</c> and are never served)</summary>
    public const string MapKey = "map";

    /// <summary>The most rooms passed on</summary>
    public const int MaxRooms = 30;

    private const int MaxNameLength = 60;

    /// <summary>The read-only sensors kept, by translation key (the entity id's suffix after the device's name)</summary>
    public static readonly IReadOnlySet<string> ReadingKeys = new HashSet<string>(StringComparer.Ordinal)
    {
        "status", "task_status", "error", "battery_level", "charging_status", "current_room", "cleaning_progress", "cleaning_time",
        "cleaned_area", "drying_progress", "drying_left", "clean_water_tank_status", "dirty_water_tank_status", "detergent_status",
        "dust_bag_status", "auto_empty_status", "mop_pad", "self_wash_base_status", "drainage_status", "station_drainage_status",
        "hot_water_status", "charging_state"
    };

    /// <summary>
    /// The Dreame vacuum entity of a device's entities (the first by id), or null when the device has none
    /// </summary>
    /// <param name="entities">The device's registry entities</param>
    public static HaRawEntity? VacuumOf(IEnumerable<HaRawEntity> entities) =>
        entities.Where(e => e.Platform == HomeFence.DreamePlatform && HomeSnapshot.Domain(e.EntityId) == "vacuum")
            .OrderBy(e => e.EntityId, StringComparer.Ordinal).FirstOrDefault();

    /// <summary>
    /// The entity's translation key: the registry's, else the entity id's object id without the
    /// vacuum's object id in front (<c>sensor.mayafit_status</c> of <c>vacuum.mayafit</c> is <c>status</c>)
    /// </summary>
    /// <param name="e">The entity</param>
    /// <param name="vacuum">The device's vacuum</param>
    public static string? KeyOf(HaRawEntity e, HaRawEntity vacuum)
    {
        if (!string.IsNullOrEmpty(e.TranslationKey))
        {
            return e.TranslationKey;
        }

        var name = e.EntityId[(e.EntityId.IndexOf('.') + 1)..];
        var prefix = vacuum.EntityId[(vacuum.EntityId.IndexOf('.') + 1)..] + "_";
        return name.StartsWith(prefix, StringComparison.Ordinal) && name.Length > prefix.Length ? name[prefix.Length..] : null;
    }

    /// <summary>
    /// The entities of a Dreame device the tab keeps: the vacuum, the listed sensors and the live map
    /// camera. Switches, selects, numbers, buttons and the saved-map cameras are dropped.
    /// </summary>
    /// <param name="entities">The device's registry entities (with a Dreame vacuum among them)</param>
    /// <param name="vacuum">The device's vacuum</param>
    public static List<HaRawEntity> Curate(IEnumerable<HaRawEntity> entities, HaRawEntity vacuum) =>
        entities.Where(e => e.EntityId == vacuum.EntityId || IsKept(e, vacuum)).ToList();

    /// <summary>Whether the entity is the live map camera of a Dreame device (the only camera Echo serves a picture of)</summary>
    /// <param name="device">The device the entity is shown under</param>
    /// <param name="entity">The entity</param>
    public static bool IsLiveMapCamera(HomeDeviceView device, HomeEntityView entity) =>
        entity.Domain == "camera" && entity.Platform == HomeFence.DreamePlatform && entity.TranslationKey == MapKey
        && device.Entities.Any(e => e.Domain == "vacuum" && e.Platform == HomeFence.DreamePlatform && e.SourceDeviceId == entity.SourceDeviceId);

    /// <summary>
    /// The rooms of the selected map. <c>rooms</c> is a map of floor name to a list of
    /// <c>{ "id": n, "name": ... }</c> (or a plain list of them); <c>segments</c> is read the same way.
    /// With several floors only the one <c>selected_map</c> names counts (a segment id of another
    /// floor is not one the vacuum can clean now) and an unknown or missing selection gives no rooms; a single floor is used as is.
    /// </summary>
    /// <param name="attrs">The vacuum's attributes as Home Assistant reports them</param>
    public static IReadOnlyList<HomeVacuumRoom> Rooms(IReadOnlyDictionary<string, JsonElement> attrs)
    {
        var selected = attrs.TryGetValue("selected_map", out var s) && s.ValueKind == JsonValueKind.String ? s.GetString() : null;
        var rooms = new List<HomeVacuumRoom>();
        var seen = new HashSet<int>();
        foreach (var key in new[] { "rooms", "segments" })
        {
            if (!attrs.TryGetValue(key, out var v))
            {
                continue;
            }

            IEnumerable<JsonElement> lists;
            if (v.ValueKind == JsonValueKind.Object)
            {
                // Segment ids repeat across maps: with several floors, only the selected one counts, and none when it is unknown
                var floors = v.EnumerateObject().Where(p => p.Value.ValueKind == JsonValueKind.Array).ToList();
                if (floors.Count > 1 && (selected == null || !HasFloor(v, selected)))
                {
                    continue;
                }

                lists = floors.Where(p => floors.Count == 1 || p.Name == selected).Select(p => p.Value);
            }
            else
            {
                lists = new[] { v };
            }

            foreach (var list in lists.Where(l => l.ValueKind == JsonValueKind.Array))
            {
                foreach (var item in list.EnumerateArray())
                {
                    if (item.ValueKind == JsonValueKind.Object && item.TryGetProperty("id", out var id) && id.ValueKind == JsonValueKind.Number
                        && id.TryGetInt32(out var n) && seen.Add(n) && rooms.Count < MaxRooms)
                    {
                        rooms.Add(new HomeVacuumRoom(n, Text(item, "name") ?? "#" + n, Text(item, "icon")));
                    }
                }
            }
        }

        return rooms;
    }

    private static bool HasFloor(JsonElement map, string floor) => map.TryGetProperty(floor, out var l) && l.ValueKind == JsonValueKind.Array;

    private static string? Text(JsonElement item, string name)
    {
        if (!item.TryGetProperty(name, out var v) || v.ValueKind != JsonValueKind.String)
        {
            return null;
        }

        var t = v.GetString()!.Trim();
        return t.Length == 0 || t.Any(c => char.IsControl(c) || char.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.Format) ? null : t.Length > MaxNameLength ? t[..MaxNameLength] : t;
    }

    private static bool IsKept(HaRawEntity e, HaRawEntity vacuum)
    {
        var domain = HomeSnapshot.Domain(e.EntityId);
        var key = KeyOf(e, vacuum);
        return key != null && e.Platform == HomeFence.DreamePlatform
            && ((domain is "sensor" or "binary_sensor" && ReadingKeys.Contains(key)) || (domain == "camera" && key == MapKey));
    }
}
