/**
 * @fileoverview Keeps the network view's names and cleared alerts as the Owner settings
 * document of kind <c>home-network</c> (AD-59 rule 1). The document is validated by <see cref="HomeNetworkPrefs"/> before it
 * reaches this class; the generic settings endpoint cannot reach the kind.
 * @module ContactsApi.WebApi.Services
 */
using ContactsApi.Infrastructure.Atlas;
using ContactsApi.Infrastructure.Home;

namespace ContactsApi.WebApi.Services;

/// <summary>The production <see cref="IHomeNetworkPrefsStore"/>, over <see cref="OwnerSettingsService"/></summary>
public class OwnerHomeNetworkPrefsStore : IHomeNetworkPrefsStore
{
    private readonly AtlasReadiness _readiness;
    private readonly OwnerSettingsService _settings;
    private readonly ILogger<OwnerHomeNetworkPrefsStore> _logger;

    /// <summary>Creates the store</summary>
    public OwnerHomeNetworkPrefsStore(AtlasReadiness readiness, OwnerSettingsService settings, ILogger<OwnerHomeNetworkPrefsStore> logger)
    {
        _readiness = readiness;
        _settings = settings;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<HomeNetworkPrefs> GetAsync(string owner, CancellationToken ct)
    {
        EnsureReady();
        var doc = await _settings.GetAsync(owner, HomeNetworkPrefs.Kind, ct);
        try
        {
            return HomeNetworkPrefs.Parse(doc.Json);
        }
        catch (HomeInvalidInputException)
        {
            // A document that fails today's schema is ignored (detected names show, no alert is hidden), never trusted
            _logger.LogWarning("The stored network choices of Owner {OwnerId} do not pass validation and are ignored", owner);
            return HomeNetworkPrefs.Empty;
        }
    }

    /// <inheritdoc />
    public async Task SaveAsync(string owner, HomeNetworkPrefs prefs, CancellationToken ct)
    {
        EnsureReady();
        try
        {
            await _settings.SaveAsync(owner, HomeNetworkPrefs.Kind, prefs.ToJson(), ct);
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
