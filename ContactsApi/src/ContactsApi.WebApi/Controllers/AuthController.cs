using ContactsApi.Infrastructure.Home;
using ContactsApi.WebApi.Configuration;
using ContactsApi.WebApi.Models.Responses;
using ContactsApi.WebApi.Services;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using System.Security.Cryptography;
using System.Text;

namespace ContactsApi.WebApi.Controllers;

/// <summary>
/// Authentication controller for Google OAuth flow
/// Handles login, callback, logout, and session management
/// </summary>
[ApiController]
[Route("api/[controller]")]
public class AuthController : ControllerBase
{
    /// <summary>Read/write Google Contacts scope; required for the app to work</summary>
    private const string ContactsScope = "https://www.googleapis.com/auth/contacts";

    /// <summary>Session key: where to go after the callback (set by an opt-in flow)</summary>
    private const string AfterLoginKey = "AfterLogin";

    /// <summary>The pages an opt-in returns to (the Drive opt-in and email content from a flight return to Atlas)</summary>
    private static readonly HashSet<string> OptInReturns = new(StringComparer.Ordinal)
    {
        "/contacts?connected=activity", "/contacts?connected=signatures", "/atlas?connected=takeout", "/atlas?connected=mail",
        "/contacts?connected=other"
    };

    private readonly ILogger<AuthController> _logger;
    private readonly IConfiguration _configuration;
    private readonly GoogleOAuthOptions _oauthOptions;
    private readonly GoogleTokenService _tokens;
    private readonly ScopePreferences _prefs;
    private readonly IGoogleSignIn _google;
    private readonly AllowedEmails _allowed;
    private readonly AdminEmails _admin;
    private readonly HomeOptions _home;
    private readonly RedisTicketStore _tickets;

    /// <summary>Pre-sign-in session: the ticket of the user who started this flow signed in (deleted at the new sign-in)</summary>
    private const string PriorTicketKey = "PriorTicket";

    /// <summary>Session: opt-ins this sign-in asks for (JSON)</summary>
    private const string RequestedKey = "RequestedOptIns";

    /// <summary>Session: the scopes the next sign-in step must ask for</summary>
    private const string DesiredScopesKey = "DesiredScopes";

    public AuthController(
        ILogger<AuthController> logger,
        IConfiguration configuration,
        IOptions<GoogleOAuthOptions> oauthOptions,
        GoogleTokenService tokens,
        ScopePreferences prefs,
        IGoogleSignIn google,
        AllowedEmails allowed,
        AdminEmails admin,
        HomeOptions home,
        RedisTicketStore tickets)
    {
        _prefs = prefs;
        _google = google;
        _allowed = allowed;
        _admin = admin;
        _home = home;
        _tickets = tickets;
        _logger = logger;
        _configuration = configuration;
        _oauthOptions = oauthOptions.Value;
        _tokens = tokens;
    }

    /// <summary>
    /// Initiate Google OAuth flow
    /// </summary>
    /// <returns>Redirect to Google OAuth consent screen</returns>
    [HttpGet("login")]
    /// <param name="consent">Show Google's consent screen (to get a new refresh token)</param>
    /// <param name="activity">Also ask for Gmail metadata and Calendar access (opt-in)</param>
    /// <param name="takeout">Also ask to read Takeout exports in Google Drive (opt-in, AD-40)</param>
    /// <param name="back">Where an email-content opt-in returns: atlas (from a flight) or Contacts</param>
    /// <param name="again">Second step: ask for the scopes the callback found missing</param>
    /// <param name="hint">Account to sign in (second step)</param>
    /// <param name="other">Also ask to read Other contacts (opt-in, AD-48)</param>
    public async Task<IActionResult> Login(
        [FromQuery] bool consent = false, [FromQuery] bool activity = false, [FromQuery] bool signatures = false,
        [FromQuery] bool again = false, [FromQuery] string? hint = null, [FromQuery] bool takeout = false, [FromQuery] string? back = null,
        [FromQuery] bool other = false)
    {
        try
        {
            _logger.LogInformation("Initiating Google OAuth flow");

            var clientId = _oauthOptions.ClientId;
            var redirectUri = _oauthOptions.RedirectUri;
            // Exactly the scopes this user opted into (not include_granted_scopes:
            // Gmail refuses content reads when gmail.metadata is also on the token)
            var baseScopes = _oauthOptions.Scopes ?? Array.Empty<string>();
            var userId = HttpContext.OwnerId();
            var optIns = userId == null ? new OptIns() : await _prefs.GetAsync(userId);
            var desired = HttpContext.Session.GetString(DesiredScopesKey);
            if (!again && desired == null)
            {
                HttpContext.Session.Remove(AfterLoginKey);
            }

            // The ticket of a signed-in user starting an opt-in: the callback deletes it when it
            // signs in with a new key (the callback itself never reads the old ticket)
            if (userId != null && !again && desired == null)
            {
                var current = await HttpContext.AuthenticateAsync(EchoSessionDefaults.Scheme);
                if (current.Properties?.Items.TryGetValue(EchoSessionDefaults.TicketKeyItem, out var ticketKey) == true && ticketKey != null)
                {
                    HttpContext.Session.SetString(PriorTicketKey, ticketKey);
                }
            }
            else if (userId == null && !again && desired == null)
            {
                HttpContext.Session.Remove(PriorTicketKey);
            }

            if (activity)
            {
                optIns.Activity = true;
                consent = true;
                HttpContext.Session.SetString(AfterLoginKey, "/contacts?connected=activity");
            }

            if (signatures)
            {
                optIns.Signatures = true;
                consent = true;
                // From a flight (AD-42 rule 4): back to Atlas; any other value is ignored
                HttpContext.Session.SetString(AfterLoginKey, back == "atlas" ? "/atlas?connected=mail" : "/contacts?connected=signatures");
            }

            // Drive and Other contacts are asked on top of a known account's opt-ins; signed out,
            // they are not known and a consent for one of them alone would drop them
            if ((takeout || other) && userId == null)
            {
                return RedirectToFrontend("/login?error=session");
            }

            if (takeout)
            {
                optIns.Takeout = true;
                consent = true;
                HttpContext.Session.SetString(AfterLoginKey, "/atlas?connected=takeout");
            }

            if (other)
            {
                optIns.OtherContacts = true;
                consent = true;
                HttpContext.Session.SetString(AfterLoginKey, "/contacts?connected=other");
            }

            HttpContext.Session.SetString(RequestedKey, System.Text.Json.JsonSerializer.Serialize(optIns));
            var scopes = desired != null && !activity && !signatures && !takeout && !other
                ? desired.Split(' ', StringSplitOptions.RemoveEmptyEntries).ToList()
                : ScopePreferences.ScopesFor(baseScopes, optIns);
            HttpContext.Session.Remove(DesiredScopesKey);
            // A second step only follows a plain sign-in that did not know the account
            // (never a consent screen: unticked boxes must not bring it back)
            HttpContext.Session.SetString("AgainStep", again || consent || desired != null ? "1" : "0");

            if (string.IsNullOrEmpty(clientId) || string.IsNullOrEmpty(redirectUri))
            {
                _logger.LogError("OAuth configuration missing");
                return BadRequest(ApiResponse<object>.ErrorResponse(
                    "OAUTH_CONFIG_ERROR",
                    "OAuth configuration is not properly set up"));
            }

            // Generate state parameter for CSRF protection
            var state = GenerateStateToken();
            HttpContext.Session.SetString("OAuthState", state);

            // CRITICAL: Explicitly commit session to Redis before redirecting
            // This ensures the state is persisted and can be validated on callback
            await HttpContext.Session.CommitAsync();

            // Build Google OAuth URL
            var authUrl = new StringBuilder("https://accounts.google.com/o/oauth2/v2/auth");
            authUrl.Append($"?client_id={Uri.EscapeDataString(clientId)}");
            authUrl.Append($"&redirect_uri={Uri.EscapeDataString(redirectUri)}");
            authUrl.Append($"&response_type=code");
            authUrl.Append($"&scope={Uri.EscapeDataString(string.Join(" ", scopes))}");
            authUrl.Append($"&state={Uri.EscapeDataString(state)}");
            authUrl.Append($"&access_type=offline"); // Request refresh token
            if (!string.IsNullOrEmpty(hint))
            {
                authUrl.Append($"&login_hint={Uri.EscapeDataString(hint)}");
            }
            // The consent screen is shown only when we need a new refresh token
            // (first sign-in, or the remembered one stopped working). Otherwise
            // Google signs the user straight in.
            if (consent)
            {
                authUrl.Append($"&prompt=consent");
            }

            _logger.LogInformation("Redirecting to Google OAuth consent screen");
            return Redirect(authUrl.ToString());
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error initiating OAuth flow");
            throw;
        }
    }

    /// <summary>The opt-ins the current sign-in asked for</summary>
    private OptIns RequestedOptIns()
    {
        var json = HttpContext.Session.GetString(RequestedKey);
        return json == null ? new OptIns() : System.Text.Json.JsonSerializer.Deserialize<OptIns>(json) ?? new OptIns();
    }

    /// <summary>
    /// Handle OAuth callback from Google. Order (AD-50 rules 4 and 6): the state check,
    /// the code exchange, the ID-token check and the allowlist come first, and nothing is
    /// stored before the allowlist admits the account. A second consent round still runs in
    /// the pre-sign-in session. On the final step the pre-sign-in session is read, cleared
    /// and its cookie deleted, and <c>SignInAsync</c> issues a new ticket under a new key.
    /// This request is never authenticated with the old ticket (see <see cref="EchoSessionMiddleware"/>).
    /// </summary>
    /// <param name="code">Authorization code</param>
    /// <param name="state">State parameter for CSRF validation</param>
    /// <param name="error">Error from OAuth provider</param>
    /// <returns>Redirect to frontend with session established</returns>
    [HttpGet("callback")]
    public async Task<IActionResult> Callback(
        [FromQuery] string? code,
        [FromQuery] string? state,
        [FromQuery] string? error)
    {
        try
        {
            // Handle OAuth errors
            if (!string.IsNullOrEmpty(error))
            {
                _logger.LogWarning("OAuth error: {Error}", error);
                // Declining an opt-in (Gmail & Calendar, or email content) leaves the
                // existing sign-in as it was
                var optIn = HttpContext.Session.GetString(AfterLoginKey);
                if (optIn != null && OptInReturns.Contains(optIn)
                    && HttpContext.Session.GetString(PriorTicketKey) != null)
                {
                    HttpContext.Session.Remove(AfterLoginKey);
                    HttpContext.Session.Remove(PriorTicketKey);
                    return RedirectToFrontend($"{optIn}&declined=1");
                }

                return RedirectToFrontend($"/login?error={Uri.EscapeDataString(error)}");
            }

            // Validate state parameter (CSRF protection)
            var expectedState = HttpContext.Session.GetString("OAuthState");
            if (string.IsNullOrEmpty(expectedState) || !string.Equals(expectedState, state, StringComparison.Ordinal))
            {
                _logger.LogWarning("Invalid state parameter");
                return RedirectToFrontend("/login?error=invalid_state");
            }

            // Clear state from session
            HttpContext.Session.Remove("OAuthState");

            if (string.IsNullOrEmpty(code))
            {
                _logger.LogWarning("No authorization code received");
                return RedirectToFrontend("/login?error=no_code");
            }

            if (string.IsNullOrEmpty(_oauthOptions.ClientSecret))
            {
                _logger.LogError("Client secret not configured or not loaded from Vault");
                return RedirectToFrontend("/login?error=config_error");
            }

            _logger.LogInformation("Exchanging authorization code for tokens");
            var tokenResponse = await _google.ExchangeCodeAsync(code, HttpContext.RequestAborted);

            // Who signed in, from the verified ID token; then the allowlist, before anything is stored
            var payload = await _google.ValidateIdTokenAsync(tokenResponse.IdToken);
            if (!_allowed.IsAllowed(payload.Email, payload.EmailVerified))
            {
                // An empty or missing list is a configuration fault, not a refusal: the grant is
                // kept, or a missing Echo__AllowedEmails would revoke the Owner's and the family's
                // Google grants (the background work's refresh tokens) at their next sign-in
                if (!_allowed.IsConfigured)
                {
                    _logger.LogError("Sign-in refused: the allowlist ({Key}) is empty or missing; the grant is kept", "Echo__AllowedEmails");
                    HttpContext.Session.Clear();
                    return NotInvited(revoked: false);
                }

                _logger.LogWarning("Sign-in refused: the account is not invited (verified: {Verified})", payload.EmailVerified);
                // The grant just issued is revoked; a refresh token revokes the whole grant
                await _google.RevokeAsync(
                    string.IsNullOrEmpty(tokenResponse.RefreshToken) ? tokenResponse.AccessToken : tokenResponse.RefreshToken,
                    HttpContext.RequestAborted);
                HttpContext.Session.Clear();
                return NotInvited(revoked: true);
            }

            // Google's consent screen lets the user untick individual permissions.
            // Without contacts access every later call fails with 403, so stop here
            // with an explanation instead of logging in to an app that cannot work.
            var grantedScopes = (tokenResponse.Scope ?? string.Empty)
                .Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (!grantedScopes.Contains(ContactsScope))
            {
                _logger.LogWarning(
                    "Login completed without the contacts scope (granted: {Scopes})",
                    tokenResponse.Scope);
                return RedirectToFrontend("/login?error=missing_scope");
            }

            // A refresh token is only issued on the consent screen. Without one,
            // use the one remembered from an earlier sign-in; if that is missing
            // or no longer accepted, go through consent once to get a new one.
            var refreshToken = tokenResponse.RefreshToken;
            if (!string.IsNullOrEmpty(refreshToken))
            {
                await _tokens.StoreRefreshTokenAsync(payload.Subject, refreshToken);
            }
            else
            {
                refreshToken = await _tokens.GetStoredRefreshTokenAsync(payload.Subject);
                if (refreshToken == null || await _tokens.RefreshAsync(refreshToken) == null)
                {
                    await _tokens.ForgetRefreshTokenAsync(payload.Subject);
                    _logger.LogInformation("No usable refresh token; asking for consent once");
                    // The new refresh token must cover the user's opt-ins, not just the base scopes
                    var stored = await _prefs.GetAsync(payload.Subject);
                    HttpContext.Session.SetString(DesiredScopesKey, string.Join(" ",
                        ScopePreferences.ScopesFor(_oauthOptions.Scopes ?? Array.Empty<string>(), stored.With(RequestedOptIns()))));
                    await HttpContext.Session.CommitAsync();
                    return Redirect($"/api/auth/login?consent=true&hint={Uri.EscapeDataString(payload.Email ?? string.Empty)}");
                }
            }

            // A first step that did not know the account asked for the base scopes only:
            // ask once more, silently, for what this account opted into
            var savedOptIns = await _prefs.FindAsync(payload.Subject);
            if (savedOptIns == null)
            {
                // Accounts from before opt-ins were saved: take them from what the
                // remembered refresh token was granted
                var granted = await _tokens.StoredGrantScopesAsync(payload.Subject);
                savedOptIns = granted == null ? new OptIns() : ScopePreferences.FromScopes(granted);
                if (granted != null)
                {
                    await _prefs.SaveAsync(payload.Subject, savedOptIns);
                }
            }

            var wanted = ScopePreferences.ScopesFor(_oauthOptions.Scopes ?? Array.Empty<string>(), savedOptIns.With(RequestedOptIns()));
            if (HttpContext.Session.GetString("AgainStep") != "1" && wanted.Except(grantedScopes).Any())
            {
                HttpContext.Session.SetString(DesiredScopesKey, string.Join(" ", wanted));
                await HttpContext.Session.CommitAsync();
                return Redirect($"/api/auth/login?again=true&hint={Uri.EscapeDataString(payload.Email ?? string.Empty)}");
            }

            // What the user ended up granting is their opt-in (they can untick boxes)
            var requested = RequestedOptIns();
            if (requested.Activity || requested.Signatures || requested.Takeout || requested.OtherContacts
                || savedOptIns.Activity || savedOptIns.Signatures || savedOptIns.Takeout || savedOptIns.OtherContacts)
            {
                await _prefs.SaveAsync(payload.Subject, new OptIns
                {
                    Signatures = grantedScopes.Contains(ActivityScopes.GmailRead),
                    Takeout = grantedScopes.Contains(TakeoutScopes.Drive),
                    OtherContacts = grantedScopes.Contains(OtherContactsScopes.Read),
                    Activity = grantedScopes.Contains(ActivityScopes.Gmail) || grantedScopes.Contains(ActivityScopes.Calendar)
                        || (grantedScopes.Contains(ActivityScopes.GmailRead) && (requested.Activity || savedOptIns.Activity))
                });
            }

            // Final step: read what is needed from the pre-sign-in session, then clear it and
            // delete its cookie. Nothing the browser presented before sign-in survives it.
            var afterLogin = HttpContext.Session.GetString(AfterLoginKey);
            var priorTicket = HttpContext.Session.GetString(PriorTicketKey);
            HttpContext.Session.Clear();
            await HttpContext.Session.CommitAsync();
            Response.Cookies.Delete(EchoSessionDefaults.SessionCookie, new CookieOptions
            {
                Path = "/", Secure = true, HttpOnly = true, SameSite = SameSiteMode.Lax
            });

            var identity = new ClaimsIdentity(new[]
            {
                new Claim(EchoSessionDefaults.SubClaim, payload.Subject),
                new Claim(EchoSessionDefaults.EmailClaim, payload.Email ?? string.Empty),
                new Claim(EchoSessionDefaults.NameClaim, payload.Name ?? payload.Email ?? string.Empty),
                new Claim(EchoSessionDefaults.PictureClaim, payload.Picture ?? string.Empty),
                // The scopes of this sign-in (the user's opt-ins)
                new Claim(EchoSessionDefaults.ScopesClaim, tokenResponse.Scope ?? string.Empty)
            }, EchoSessionDefaults.Scheme, EchoSessionDefaults.NameClaim, null);
            var properties = new AuthenticationProperties { IsPersistent = true, AllowRefresh = true };
            var now = (HttpContext.RequestServices.GetService<TimeProvider>() ?? TimeProvider.System).GetUtcNow();
            properties.Items[EchoSessionDefaults.SignedInItem] = now.ToString("o");
            _tokens.SetAccessToken(properties, tokenResponse.AccessToken,
                DateTime.UtcNow.AddSeconds(tokenResponse.ExpiresInSeconds ?? 3600));
            EchoSessionDefaults.BeginNewSession(HttpContext);
            await HttpContext.SignInAsync(EchoSessionDefaults.Scheme, new ClaimsPrincipal(identity), properties);

            // The ticket the browser had before this sign-in (an opt-in started signed in) ends
            if (priorTicket != null)
            {
                await _tickets.RemoveAsync(priorTicket);
            }

            _logger.LogInformation("OAuth flow completed successfully");

            // Redirect to frontend (back to the opt-in's page when there was one)
            return RedirectToFrontend(afterLogin != null && OptInReturns.Contains(afterLogin) ? afterLogin : "/");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error in OAuth callback");
            return RedirectToFrontend("/login?error=auth_failed");
        }
    }

    /// <summary>The static "invitation needed" page, 403 NOT_INVITED (AD-29, AD-9)</summary>
    /// <param name="revoked">Whether the grant was withdrawn (not when the allowlist is missing)</param>
    private ContentResult NotInvited(bool revoked)
    {
        var home = System.Net.WebUtility.HtmlEncode((_configuration["Frontend:BaseUrl"] ?? "http://localhost:3002").TrimEnd('/'));
        return new ContentResult
        {
            StatusCode = StatusCodes.Status403Forbidden,
            ContentType = "text/html; charset=utf-8",
            Content = "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\">"
                      + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Invitation needed</title></head>\n"
                      + "<body data-error-code=\"NOT_INVITED\" style=\"font-family: system-ui, sans-serif; max-width: 36rem; margin: 4rem auto; padding: 0 1rem; line-height: 1.5\">\n"
                      + "<h1>Invitation needed</h1>\n"
                      + "<p>Echo is invite-only, and this Google account is not on the list. Nothing was saved"
                      + (revoked ? ", and the access you just granted has been withdrawn" : string.Empty) + ".</p>\n"
                      + "<p>If you were invited with another address, sign in with that account.</p>\n"
                      + $"<p><a href=\"{home}/\">Back to the start page</a></p>\n</body></html>\n"
        };
    }

    /// <summary>
    /// Check authentication status. The session id is not logged (AD-50 rule 8).
    /// </summary>
    /// <returns>Authentication status and user info</returns>
    [HttpGet("status")]
    [ProducesResponseType(typeof(ApiResponse<AuthStatusResponse>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetAuthStatus()
    {
        var auth = HttpContext.OwnerId() == null ? null : await HttpContext.AuthenticateAsync(EchoSessionDefaults.Scheme);
        if (auth is not { Succeeded: true, Properties: not null } || _tokens.ReadAccessToken(auth.Properties) == null)
        {
            return Ok(ApiResponse<AuthStatusResponse>.SuccessResponse(new AuthStatusResponse
            {
                IsAuthenticated = false,
                User = null
            }));
        }

        var user = HttpContext.User;
        var picture = user.FindFirst(EchoSessionDefaults.PictureClaim)?.Value;
        return Ok(ApiResponse<AuthStatusResponse>.SuccessResponse(new AuthStatusResponse
        {
            IsAuthenticated = true,
            IsAdmin = _admin.IsAdmin(HttpContext.UserEmail()),
            HomeEnabled = _home.Enabled && _admin.IsAdmin(HttpContext.UserEmail()),
            User = new UserInfo
            {
                Id = HttpContext.OwnerId() ?? string.Empty,
                Email = HttpContext.UserEmail(),
                Name = user.FindFirst(EchoSessionDefaults.NameClaim)?.Value ?? string.Empty,
                Picture = string.IsNullOrEmpty(picture) ? null : picture
            }
        }));
    }

    /// <summary>
    /// Sign out: the ticket is deleted from the store (a replayed cookie is then dead), the
    /// cookie is deleted and the session cleared (AD-50 rule 4)
    /// </summary>
    /// <returns>Success response</returns>
    [HttpPost("logout")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    public async Task<IActionResult> Logout()
    {
        _logger.LogInformation("Logging out user");
        if (HttpContext.OwnerId() != null)
        {
            await HttpContext.SignOutAsync(EchoSessionDefaults.Scheme);
        }

        HttpContext.Session.Clear();
        return Ok(ApiResponse<object>.SuccessResponse(new { success = true }));
    }

    /// <summary>
    /// Refresh access token using refresh token
    /// </summary>
    /// <returns>Success response with new expiry time</returns>
    [HttpPost("refresh")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> RefreshToken()
    {
        // Same path every contacts call takes: refreshes only when needed, and
        // ends the session when Google no longer accepts the refresh token.
        var accessToken = await _tokens.GetAccessTokenAsync(HttpContext);
        if (string.IsNullOrEmpty(accessToken))
        {
            return Unauthorized(ApiResponse<object>.ErrorResponse(
                "SESSION_EXPIRED",
                "Your Google session expired. Please sign in again."));
        }

        var auth = await HttpContext.AuthenticateAsync(EchoSessionDefaults.Scheme);
        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            success = true,
            expiresAt = auth.Properties == null ? null : GoogleTokenService.AccessTokenExpiry(auth.Properties)?.ToString("o")
        }));
    }

    /// <summary>
    /// Redirect the browser to a path in the frontend app.
    /// The base URL comes from Frontend:BaseUrl so the same build works locally
    /// (http://localhost:3002) and behind the cluster's public hostname.
    /// </summary>
    /// <param name="pathAndQuery">Path starting with "/", optionally with a query string</param>
    /// <returns>Redirect result to the frontend</returns>
    private RedirectResult RedirectToFrontend(string pathAndQuery)
    {
        var baseUrl = (_configuration["Frontend:BaseUrl"] ?? "http://localhost:3002").TrimEnd('/');
        return Redirect(baseUrl + pathAndQuery);
    }

    /// <summary>
    /// Generate a cryptographically secure state token for CSRF protection
    /// </summary>
    private static string GenerateStateToken()
    {
        var randomBytes = new byte[32];
        using (var rng = RandomNumberGenerator.Create())
        {
            rng.GetBytes(randomBytes);
        }
        return Convert.ToBase64String(randomBytes);
    }
}
