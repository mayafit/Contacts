/**
 * @fileoverview Whether Home Assistant is currently refusing Echo's access token (Epic 23, AD-59 rule 3).
 * The socket factory sets it on every authentication, the health endpoint reads it, so a rotated or
 * revoked token shows up as "refused" instead of as an unexplained outage.
 * @module ContactsApi.Infrastructure.Home
 */
namespace ContactsApi.Infrastructure.Home;

/// <summary>The last authentication result with Home Assistant's WebSocket API</summary>
public sealed class HomeAuthState
{
    private volatile bool _refused;

    /// <summary>True when the last authentication was refused (<c>auth_invalid</c>); cleared by the next one that succeeds</summary>
    public bool Refused => _refused;

    /// <summary>Records the outcome of an authentication</summary>
    /// <param name="refused">True when Home Assistant refused the token</param>
    public void Set(bool refused) => _refused = refused;

    /// <summary>The value of <c>homeAssistantAuth</c> on the health response: <c>refused</c>, or null while nothing is wrong</summary>
    public string? Describe() => _refused ? "refused" : null;
}
