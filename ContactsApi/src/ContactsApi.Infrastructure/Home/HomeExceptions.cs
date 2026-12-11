/**
 * @fileoverview Errors of the Home module, one per HTTP answer the controller gives
 * @module ContactsApi.Infrastructure.Home
 */
namespace ContactsApi.Infrastructure.Home;

/// <summary>Home Assistant cannot be reached, timed out, or Echo has no token (503 HOME_UNAVAILABLE)</summary>
public class HomeUnavailableException : Exception
{
    /// <summary>Creates the error</summary>
    public HomeUnavailableException(string message, Exception? inner = null) : base(message, inner)
    {
    }
}

/// <summary>Home Assistant refused the access token; retrying with the same token cannot succeed (503 HOME_UNAVAILABLE)</summary>
public class HomeAuthRefusedException : HomeUnavailableException
{
    /// <summary>Creates the error</summary>
    public HomeAuthRefusedException() : base("Home Assistant refused the access token.")
    {
    }
}

/// <summary>Home Assistant answered with an error status (502)</summary>
public class HomeUpstreamException : Exception
{
    /// <summary>Creates the error</summary>
    /// <param name="statusCode">The status Home Assistant answered with</param>
    public HomeUpstreamException(int statusCode) : base($"Home Assistant answered HTTP {statusCode}") => StatusCode = statusCode;

    /// <summary>The status Home Assistant answered with</summary>
    public int StatusCode { get; }

    /// <summary>Creates the error for a failure that has no HTTP status (a WebSocket command refused)</summary>
    public HomeUpstreamException(string message) : base(message) => StatusCode = 0;
}

/// <summary>The entity or picture is not there for this caller (404 NOT_FOUND)</summary>
public class HomeNotFoundException : Exception
{
    /// <summary>Creates the error</summary>
    public HomeNotFoundException() : base("Not found.")
    {
    }
}

/// <summary>One action per entity per 2 seconds was exceeded (429 RATE_LIMITED)</summary>
public class HomeRateLimitedException : Exception
{
    /// <summary>Creates the error</summary>
    public HomeRateLimitedException() : base("Wait a moment before acting on this device again.")
    {
    }
}

/// <summary>The device or action is not in the catalog, or the body is out of range (400 INVALID_INPUT)</summary>
public class HomeInvalidInputException : Exception
{
    /// <summary>Creates the error</summary>
    public HomeInvalidInputException(string message) : base(message)
    {
    }
}
