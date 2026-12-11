/**
 * @fileoverview Which <c>entity_picture</c> values Echo will fetch from Home Assistant (Epic 23,
 * AD-59 rule 6). Only a relative path of Home Assistant's own proxies for the same entity, with
 * a plain query; never an absolute URL, a scheme-relative one, dot segments, backslashes or
 * percent-encoding. This is the SSRF boundary of the artwork endpoint: the browser never names a URL.
 * @module ContactsApi.Infrastructure.Home
 */
using System.Text.RegularExpressions;

namespace ContactsApi.Infrastructure.Home;

/// <summary>The allowed shape of an entity's picture path</summary>
public static partial class HomeImagePath
{
    /// <summary>The largest picture served, in bytes</summary>
    public const int MaxBytes = 2 * 1024 * 1024;

    /// <summary>Whether a path is one of Home Assistant's picture proxies (any entity)</summary>
    public static bool IsAllowed(string? path) => path != null && path.Length <= 400 && PathPattern().IsMatch(path);

    /// <summary>
    /// The picture path of an entity, or null: the state's <c>entity_picture</c> must be an allowed
    /// path whose entity part is the entity itself
    /// </summary>
    /// <param name="entityId">The entity the browser asked for</param>
    /// <param name="picture">The <c>entity_picture</c> attribute</param>
    public static string? For(string entityId, string? picture)
    {
        if (!IsAllowed(picture))
        {
            return null;
        }

        var rest = picture!["/api/".Length..];
        var entity = rest[(rest.IndexOf('/') + 1)..];
        var query = entity.IndexOf('?');
        return string.Equals(query < 0 ? entity : entity[..query], entityId, StringComparison.Ordinal) ? picture : null;
    }

    [GeneratedRegex("^/api/(media_player_proxy|camera_proxy|image_proxy)/[a-z_]+\\.[a-z0-9_]+(\\?[A-Za-z0-9_=&.-]{0,300})?\\z")]
    private static partial Regex PathPattern();
}
