using System.Net;
using System.Text;
using Hangfire;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Stigar.Api.Endpoints;
using Stigar.Core.Models;
using Stigar.Core.Services.Postgres;
using Stigar.Core.Services.StravaClient;

namespace Stigar.Workers.Tests;

public class PostLoginEndpointTests
{
    [Fact]
    public async Task Handle_ReturnsSessionTokenAndSetsCookie()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["StravaClientSecret"] = "test-secret" })
            .Build();
        var authApi = new AuthenticationApi(
            new HttpClient(new StubHandler(HttpStatusCode.OK, """
                {"token_type":"Bearer","expires_at":1893456000,"expires_in":21600,"refresh_token":"refresh-1","access_token":"access-1","scope":"read","athlete":{"id":12345,"username":"runner","firstname":"Run","lastname":"Er"}}
                """)),
            configuration);
        var users = new Mock<IUserRepository>();
        users
            .Setup(r => r.GetById(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);
        var sessions = new Mock<ISessionRepository>();
        Session? savedSession = null;
        sessions
            .Setup(s => s.Upsert(It.IsAny<Session>(), It.IsAny<CancellationToken>()))
            .Callback<Session, CancellationToken>((session, _) => savedSession = session)
            .Returns(Task.CompletedTask);
        var jobs = new Mock<IBackgroundJobClient>();
        var endpoint = new PostLogin(
            authApi,
            users.Object,
            sessions.Object,
            jobs.Object,
            NullLogger<PostLogin>.Instance);
        var context = new DefaultHttpContext();

        var result = await endpoint.Handle(context, "auth-code", CancellationToken.None);
        var response = Assert.IsType<Ok<PostLogin.PostLoginResponse>>(result).Value;
        var sessionToken = response?.SessionToken;

        Assert.False(string.IsNullOrWhiteSpace(sessionToken));
        Assert.Equal(savedSession?.Id, sessionToken);
        Assert.True(Guid.TryParse(sessionToken, out _));
        Assert.Contains($"session={sessionToken}", context.Response.Headers["Set-Cookie"].ToString());
        users.Verify(r => r.Upsert(It.Is<User>(u =>
            u.Id == "12345" && u.RefreshToken == "refresh-1" && u.AccessToken == "access-1"), It.IsAny<CancellationToken>()), Times.Once);
        sessions.Verify(s => s.Upsert(It.IsAny<Session>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    private sealed class StubHandler(HttpStatusCode status, string body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(status)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json")
            });
    }
}
