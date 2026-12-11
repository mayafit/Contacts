/**
 * @fileoverview Stops the Home live feed with the application (Epic 23 story 23.17). The feed starts
 * itself when the first stream opens, so there is nothing to do at startup.
 * @module ContactsApi.WebApi.Services
 */
using ContactsApi.Infrastructure.Home;

namespace ContactsApi.WebApi.Services;

/// <summary>Closes the Home Assistant live connection when the host shuts down</summary>
public sealed class HomeLiveFeedHost : IHostedService
{
    private readonly HomeLiveFeed _feed;

    /// <summary>Creates the host service</summary>
    public HomeLiveFeedHost(HomeLiveFeed feed) => _feed = feed;

    /// <inheritdoc />
    public Task StartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    /// <inheritdoc />
    public Task StopAsync(CancellationToken cancellationToken) => _feed.StopAsync(cancellationToken);
}
