/**
 * @fileoverview Keeps the Home module's choices as the Owner settings document of kind
 * <c>home</c> (AD-59 rule 1). The document is validated by <see cref="HomePrefs"/> before it
 * reaches this class; the generic settings endpoint cannot reach the kind.
 * @module ContactsApi.WebApi.Services
 */
using ContactsApi.Infrastructure.Atlas;
using ContactsApi.Infrastructure.Home;

namespace ContactsApi.WebApi.Services;

/// <summary>The production <see cref="IHomePrefsStore"/>, over <see cref="OwnerSettingsService"/></summary>
public class OwnerHomePrefsStore : IHomePrefsStore
{
    private readonly AtlasReadiness _readiness;
    private readonly OwnerSettingsService _settings;
    private readonly ILogger<OwnerHomePrefsStore> _logger;

    /// <summary>Creates the store</summary>
    public OwnerHomePrefsStore(AtlasReadiness readiness, OwnerSettingsService settings, ILogger<OwnerHomePrefsStore> logger)
    {
        _readiness = readiness;
        _settings = settings;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<HomePrefs> GetAsync(string owner, CancellationToken ct)
    {
        EnsureReady();
        var doc = await _settings.GetAsync(owner, HomePrefs.Kind, ct);
        try
        {
            return HomePrefs.Parse(doc.Json);
        }
        catch (HomeInvalidInputException)
        {
            // A document that fails today's schema is ignored (devices fall back to read-only), never trusted
            _logger.LogWarning("The stored Home choices of Owner {OwnerId} do not pass validation and are ignored", owner);
            return HomePrefs.Empty;
        }
    }

    /// <inheritdoc />
    public async Task SaveAsync(string owner, HomePrefs prefs, CancellationToken ct)
    {
        EnsureReady();
        try
        {
            await _settings.SaveAsync(owner, HomePrefs.Kind, prefs.ToJson(), ct);
        }
        catch (ArgumentException ex)
        {
            throw new HomeInvalidInputException(ex.Message);
        }
    }

    private void EnsureReady()
    {
        if (!_readiness.Ready)
        {
            throw new HomeUnavailableException("The database is starting.");
        }
    }
}
