using Microsoft.AspNetCore.Http;
using Stigar.Api.Http;

namespace Stigar.Workers.Tests;

public class EndpointSupportTests
{
    [Fact]
    public void SessionId_ReturnsCookieWhenPresent()
    {
        var context = new DefaultHttpContext();
        context.Request.Headers["Cookie"] = "session=cookie-session";

        Assert.Equal("cookie-session", context.SessionId());
    }

    [Fact]
    public void SessionId_ReturnsBearerTokenWhenCookieIsAbsent()
    {
        var context = new DefaultHttpContext();
        context.Request.Headers.Authorization = "Bearer bearer-session";

        Assert.Equal("bearer-session", context.SessionId());
    }

    [Fact]
    public void SessionId_PrefersBearerTokenOverCookie()
    {
        var context = new DefaultHttpContext();
        context.Request.Headers["Cookie"] = "session=cookie-session";
        context.Request.Headers.Authorization = "bearer bearer-session";

        Assert.Equal("bearer-session", context.SessionId());
    }

    [Fact]
    public void SessionId_ReturnsNullWhenNoCredentialIsProvided()
    {
        var context = new DefaultHttpContext();

        Assert.Null(context.SessionId());
    }

    [Fact]
    public void SessionId_TrimsBearerWhitespace()
    {
        var context = new DefaultHttpContext();
        context.Request.Headers.Authorization = "Bearer    session-123  ";

        Assert.Equal("session-123", context.SessionId());
    }

    [Fact]
    public void SessionId_EmptyBearerFallsBackToCookie()
    {
        var context = new DefaultHttpContext();
        context.Request.Headers.Authorization = "Bearer ";
        context.Request.Headers["Cookie"] = "session=cookie-session";

        Assert.Equal("cookie-session", context.SessionId());
    }

    [Fact]
    public void SessionId_NonBearerAuthorizationFallsBackToCookie()
    {
        var context = new DefaultHttpContext();
        context.Request.Headers.Authorization = "Basic abc";
        context.Request.Headers["Cookie"] = "session=cookie-session";

        Assert.Equal("cookie-session", context.SessionId());
    }
}
