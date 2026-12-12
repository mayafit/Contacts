/**
 * @fileoverview The attributes of an entity that may reach the browser (Epic 23, AD-59 rule 6).
 * Home Assistant puts tokens and links in attributes (<c>access_token</c>, <c>entity_picture</c>),
 * so the list is a per-domain allow-list, never a deny-list, and artwork goes through Echo's own
 * image endpoint instead of the link.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Text.Json;

namespace ContactsApi.Infrastructure.Home;

/// <summary>The per-domain attribute allow-list</summary>
public static class HomeAttributes
{
    /// <summary>Allowed on every domain: how to read the state</summary>
    private static readonly string[] Common = { "device_class", "unit_of_measurement" };

    private static readonly IReadOnlyDictionary<string, string[]> ByDomain = new Dictionary<string, string[]>(StringComparer.Ordinal)
    {
        ["light"] = new[] { "brightness", "color_mode", "supported_color_modes", "rgb_color" },
        ["fan"] = new[] { "percentage", "percentage_step", "preset_mode" },
        ["media_player"] = new[]
        {
            "volume_level", "is_volume_muted", "source", "source_list", "media_title", "media_artist", "app_name", "supported_features"
        },
        ["climate"] = new[]
        {
            "hvac_modes", "hvac_action", "temperature", "current_temperature", "min_temp", "max_temp", "target_temp_step"
        },
        ["vacuum"] = new[]
        {
            "battery_level", "status", "error", "has_error", "current_segment", "segment_cleaning", "zone_cleaning", "washing", "drying",
            "returning_to_wash", "low_water_warning", "cleaning_mode", "suction_level", "mop_pad", "mop_pad_humidity", "cleaning_time",
            "cleaned_area", "cleaning_sequence", "selected_map"
        },
        ["weather"] = new[] { "temperature", "temperature_unit", "humidity", "pressure", "pressure_unit", "wind_speed", "wind_speed_unit" }
    };

    /// <summary>The longest string value passed on (a source name, a title)</summary>
    public const int MaxStringLength = 200;

    /// <summary>
    /// The allow-listed attributes of an entity. Only scalars, and arrays of scalars, are passed, and
    /// strings are cut; a climate entity's mode comes from its state.
    /// </summary>
    /// <param name="domain">The entity's domain</param>
    /// <param name="state">The entity's state (the mode of a climate entity)</param>
    /// <param name="all">Everything Home Assistant reported</param>
    public static IReadOnlyDictionary<string, JsonElement> Filter(string domain, string state, IReadOnlyDictionary<string, JsonElement> all)
    {
        var result = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var name in Common.Concat(ByDomain.TryGetValue(domain, out var names) ? names : Array.Empty<string>()))
        {
            if (all.TryGetValue(name, out var v) && Safe(v) is { } safe)
            {
                result[name] = safe;
            }
        }

        if (domain == "climate")
        {
            result["hvac_mode"] = JsonSerializer.SerializeToElement(state);
        }

        if (domain == "vacuum" && HomeDreame.Rooms(all) is { Count: > 0 } rooms)
        {
            // The vacuum's rooms are nested objects (floor to list), which the scalar filter drops: pass the selected map's rooms flat
            result["rooms"] = JsonSerializer.SerializeToElement(rooms.Select(r => new Dictionary<string, object?> { ["id"] = r.Id, ["name"] = r.Name, ["icon"] = r.Icon }));
        }

        return result;
    }

    private static JsonElement? Safe(JsonElement v) => v.ValueKind switch
    {
        JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False or JsonValueKind.Null => v,
        JsonValueKind.String => JsonSerializer.SerializeToElement(Cut(v.GetString()!)),
        JsonValueKind.Array when v.GetArrayLength() <= 100 && v.EnumerateArray().All(e => e.ValueKind is not (JsonValueKind.Object or JsonValueKind.Array)) =>
            JsonSerializer.SerializeToElement(v.EnumerateArray().Select(e => e.ValueKind == JsonValueKind.String ? (object?)Cut(e.GetString()!) : e).ToList()),
        _ => null
    };

    private static string Cut(string s) => s.Length <= MaxStringLength ? s : s[..MaxStringLength];
}
