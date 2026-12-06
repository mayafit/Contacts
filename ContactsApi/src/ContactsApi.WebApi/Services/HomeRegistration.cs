/**
 * @fileoverview Registers the Home module (Epic 23, AD-59) in dependency injection
 * @module ContactsApi.WebApi.Services
 */
using ContactsApi.Infrastructure.Home;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace ContactsApi.WebApi.Services;

/// <summary>Wiring of the Home module</summary>
public static class HomeRegistration
{
    /// <summary>
    /// Reads <c>Home:*</c>, builds the device catalog and registers the Home Assistant client
    /// (its own HttpClient: base address from configuration only, 5 s timeout, no redirects, so
    /// the bearer token only ever goes to the configured address). The module is off unless
    /// <c>Home:Enabled</c> is true; the controller then answers 404.
    /// </summary>
    public static IServiceCollection AddHomeModule(this IServiceCollection services, IConfiguration configuration)
    {
        var options = configuration.GetSection(HomeOptions.Section).Get<HomeOptions>() ?? new HomeOptions();
        if (string.IsNullOrWhiteSpace(options.BaseUrl))
        {
            options.BaseUrl = HomeOptions.DefaultBaseUrl;
        }

        services.TryAddSingleton(TimeProvider.System);
        services.AddSingleton(options);
        services.AddSingleton(sp => new HomeCatalog(options.Devices, sp.GetRequiredService<ILoggerFactory>().CreateLogger<HomeCatalog>()));
        services.AddHttpClient<HomeAssistantClient>(c =>
            {
                c.BaseAddress = new Uri(options.BaseUrl.TrimEnd('/') + "/");
                c.Timeout = HomeAssistantClient.Timeout;
            })
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false });
        services.AddScoped<HomeService>();

        // v2 (story 23.16): the discovered directory, the fence, and the Owner's choices
        services.TryAddSingleton<IHomeAssistantSocketFactory, HomeAssistantSocketFactory>();
        services.AddSingleton<HomeDirectory>();
        services.AddSingleton<HomeFence>();
        services.TryAddScoped<IHomePrefsStore, OwnerHomePrefsStore>();
        services.AddScoped<HomeV2Service>();

        // Live updates (story 23.17): one shared WebSocket to Home Assistant, opened only while a stream is open
        services.AddSingleton<HomeLiveFeed>();
        services.AddHostedService<HomeLiveFeedHost>();
        return services;
    }
}
