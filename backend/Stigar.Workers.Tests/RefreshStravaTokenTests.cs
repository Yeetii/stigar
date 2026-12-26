using System.Net;
using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Stigar.Api.Endpoints.Backend;
using Stigar.Core.Models;
using Stigar.Core.Services.Postgres;
using Stigar.Core.Services.StravaClient;

namespace Stigar.Workers.Tests;

public class RefreshStravaTokenTests
{
    [Fact]
    public async Task Handle_PersistsRotatedRefreshToken()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["StravaClientSecret"] = "test-secret" })
            .Build();
        var authApi = new AuthenticationApi(
            new HttpClient(new StubHandler("""
                {"token_type":"Bearer","expires_at":1893456000,"expires_in":21600,"refresh_token":"new-refresh","access_token":"new-access","scope":"read"}
                """)),
            configuration);
        var users = new Mock<IUserRepository>();
        var user = new User
        {
            Id = "user-1",
            RefreshToken = "old-refresh",
            AccessToken = "old-access",
            TokenExpiresAt = 1,
            SyncStatus = new StravaSyncStatus { ProcessedActivities = new StravaProcessedActivityCounts() },
        };
        users
            .Setup(r => r.GetById("user-1", It.IsAny<CancellationToken>()))
            .ReturnsAsync(user);
        var endpoint = new RefreshStravaToken(authApi, users.Object, NullLogger<RefreshStravaToken>.Instance);

        var result = await endpoint.Handle(new DefaultHttpContext(), "user-1", CancellationToken.None);

        Assert.NotNull(result);
        Assert.Equal("new-refresh", user.RefreshToken);
        Assert.Equal("new-access", user.AccessToken);
        Assert.Equal(1893456000, user.TokenExpiresAt);
        users.Verify(r => r.Upsert(user, It.IsAny<CancellationToken>()), Times.Once);
    }

    private sealed class StubHandler(string body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json")
            });
    }
}
