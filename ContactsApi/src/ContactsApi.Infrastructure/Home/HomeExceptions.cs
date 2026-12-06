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

/// <summary>Home Assistant answered with an error status (502)</summary>
public class HomeUpstreamException : Exception
{
    /// <summary>Creates the error</summary>
    /// <param name="statusCode">The status Home Assistant answered with</param>
    public HomeUpstreamException(int statusCode) : base($"Home Assistant answered HTTP {statusCode}") => StatusCode = statusCode;

    /// <summary>The status Home Assistant answered with</summary>
    public int StatusCode { get; }
}

/// <summary>The device or action is not in the catalog, or the body is out of range (400 INVALID_INPUT)</summary>
public class HomeInvalidInputException : Exception
{
    /// <summary>Creates the error</summary>
    public HomeInvalidInputException(string message) : base(message)
    {
    }
}
