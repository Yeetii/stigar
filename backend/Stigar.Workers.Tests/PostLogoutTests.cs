using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Moq;
using Stigar.Api.Endpoints;
using Stigar.Core.Services.Postgres;

namespace Stigar.Workers.Tests;

public class PostLogoutTests
{
    [Fact]
    public async Task Handle_WithBearerToken_DeletesSessionAndClearsCookie()
    {
        var sessions = new Mock<ISessionRepository>();
        var endpoint = new PostLogout(sessions.Object);
        var context = new DefaultHttpContext();
        context.Request.Headers.Authorization = "Bearer session-123";

        var result = await endpoint.Handle(context, CancellationToken.None);

        Assert.Equal(StatusCodes.Status204NoContent, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
        sessions.Verify(s => s.Delete("session-123", It.IsAny<CancellationToken>()), Times.Once);
        Assert.Contains("session=", context.Response.Headers["Set-Cookie"].ToString());
    }

    [Fact]
    public async Task Handle_WithCookieSession_DeletesSessionRow()
    {
        var sessions = new Mock<ISessionRepository>();
        var endpoint = new PostLogout(sessions.Object);
        var context = new DefaultHttpContext();
        context.Request.Headers["Cookie"] = "session=cookie-session";

        var result = await endpoint.Handle(context, CancellationToken.None);

        Assert.Equal(StatusCodes.Status204NoContent, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
        sessions.Verify(s => s.Delete("cookie-session", It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_WithoutSession_DoesNotDeleteAndStillClearsCookie()
    {
        var sessions = new Mock<ISessionRepository>();
        var endpoint = new PostLogout(sessions.Object);
        var context = new DefaultHttpContext();

        var result = await endpoint.Handle(context, CancellationToken.None);

        Assert.Equal(StatusCodes.Status204NoContent, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
        sessions.Verify(s => s.Delete(It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
        Assert.Contains("session=", context.Response.Headers["Set-Cookie"].ToString());
    }
}
