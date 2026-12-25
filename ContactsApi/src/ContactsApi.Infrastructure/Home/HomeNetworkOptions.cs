/**
 * @fileoverview Configuration of the home network view: whether it is on and where the
 * collector (netmon) listens. The address comes from configuration only, never from a request.
 * @module ContactsApi.Infrastructure.Home
 */
namespace ContactsApi.Infrastructure.Home;

/// <summary>The network view's settings (<c>Home:Network:*</c>)</summary>
public class HomeNetworkOptions
{
    /// <summary>The configuration section</summary>
    public const string Section = "Home:Network";

    /// <summary>The collector on rasp01's host network</summary>
    public const string DefaultBaseUrl = "http://192.168.68.138:9310";

    /// <summary>Off by default: every network endpoint answers 404</summary>
    public bool Enabled { get; set; }

    /// <summary>The collector's address (config only)</summary>
    public string BaseUrl { get; set; } = DefaultBaseUrl;

    /// <summary>
    /// The configured address when it is an absolute http(s) URL, otherwise the default
    /// </summary>
    public Uri BaseUri() =>
        Uri.TryCreate((BaseUrl ?? string.Empty).TrimEnd('/') + "/", UriKind.Absolute, out var uri)
        && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
            ? uri
            : new Uri(DefaultBaseUrl + "/");
}
