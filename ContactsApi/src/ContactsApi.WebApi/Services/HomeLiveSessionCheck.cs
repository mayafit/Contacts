/**
 * @fileoverview Re-checks, while a Home live stream is open, that the session that opened it still counts
 * (Epic 23 story 23.17, security review B1). A stream outlives the request that authorised it, so without
 * this it would keep delivering the home after sign-out, after the session ended, and after the account
 * left the admin list.
 * @module ContactsApi.WebApi.Services
 */
using ContactsApi.Infrastructure.Home;

namespace ContactsApi.WebApi.Services;

/// <summary>Whether the session behind an open stream is still a signed-in admin's</summary>
public sealed class HomeLiveSessionCheck
{
    private readonly RedisTicketStore _tickets;
    private readonly AllowedEmails _allowed;
    private readonly AdminEmails _admin;
    private readonly HomeOptions _options;
    private readonly TimeProvider _time;
    private readonly ILogger<HomeLiveSessionCheck> _logger;

    /// <summary>Creates the check</summary>
    public HomeLiveSessionCheck(RedisTicketStore tickets, AllowedEmails allowed, AdminEmails admin, HomeOptions options,
        TimeProvider time, ILogger<HomeLiveSessionCheck> logger)
    {
        _tickets = tickets;
        _allowed = allowed;
        _admin = admin;
        _options = options;
        _time = time;
        _logger = logger;
    }

    /// <summary>
    /// Re-reads the ticket from the session store and repeats what the gate checked at connect: the ticket
    /// exists (sign-out and expiry remove it), is inside its 30-day lifetime, its account is still allowed
    /// and still an admin, and the module is still on. A session store that cannot be reached does not end
    /// the stream (the next check tries again).
    /// </summary>
    /// <param name="ticketKey">The session's ticket key, captured when the stream opened</param>
    /// <returns>False when the stream must end</returns>
    public async Task<bool> IsStillAdminAsync(string ticketKey)
    {
        if (!_options.Enabled)
        {
            return false;
        }

        try
        {
            var ticket = await _tickets.RetrieveAsync(ticketKey);
            if (ticket == null || !EchoSessionDefaults.IsWithinAbsoluteLifetime(ticket.Properties, _time.GetUtcNow()))
            {
                return false;
            }

            var email = ticket.Principal.FindFirst(EchoSessionDefaults.EmailClaim)?.Value;
            return _allowed.IsAllowed(email, emailVerified: true) && _admin.IsAdmin(email);
        }
        catch (SessionStoreUnavailableException)
        {
            _logger.LogWarning("The session store could not be reached to re-check a Home live stream; it stays open until the next check");
            return true;
        }
    }
}
