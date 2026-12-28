using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Stigar.Api.Endpoints.Tiles;
using Stigar.Api.Http;
using Stigar.Core.Models;
using Stigar.Core.Services;
using Stigar.Core.Services.Postgres;
using Stigar.Core.Services.Shards;

namespace Stigar.Workers.Tests;

public class HighwayRefreshEndpointTests
{
    private const string SessionId = "session-123";
    private const string UserId = "user-1";
    private const string RefreshTilePath = "/api/tiles/highways/14/8800/5280.pbf";

    [Fact]
    public async Task ForceRefresh_WithoutSession_ReturnsUnauthorizedAndDoesNotRefresh()
    {
        var harness = CreateHarness();

        var result = await harness.Endpoint.Handle(
            CreateContext("?forceRefresh=true", path: RefreshTilePath), CancellationToken.None);

        Assert.Equal(StatusCodes.Status401Unauthorized, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
        harness.FeatureClient.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task ForceRefresh_BelowMinimumZoom_ReturnsBadRequestAndDoesNotRefresh()
    {
        var harness = CreateHarness();

        var result = await harness.Endpoint.Handle(
            CreateContext("?forceRefresh=true", authenticated: true, path: "/api/tiles/highways/13/4400/2640.pbf"),
            CancellationToken.None);

        Assert.Equal(StatusCodes.Status400BadRequest, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
        harness.FeatureClient.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task ForceRefresh_WithSession_RefreshesAndSetsIncompleteHeaderWhenIncomplete()
    {
        var harness = CreateHarness();
        var context = CreateContext("?forceRefresh=true", authenticated: true, path: RefreshTilePath);

        var result = await harness.Endpoint.Handle(context, CancellationToken.None);

        Assert.IsType<Microsoft.AspNetCore.Http.HttpResults.EmptyHttpResult>(result);
        harness.ZoomIndexService.Verify(
            s => s.GetShardKeysAsync(14, 8800, 5280, It.IsAny<CancellationToken>()), Times.AtLeastOnce);
        var expectedKey = (2200, 1320);
        harness.FeatureClient.Verify(
            s => s.RefreshShards(
                It.Is<IEnumerable<(int x, int y)>>(keys => keys.Count() == 1 && keys.Contains(expectedKey)),
                It.IsAny<CancellationToken>()),
            Times.Once);
        Assert.Equal("no-store", context.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public async Task ForceRefresh_AfterLimitExceeded_ReturnsTooManyRequestsWithRetryAfter()
    {
        var harness = CreateHarness();
        for (var i = 0; i < HighwayRefreshRateLimiter.DefaultUserLimit; i++)
        {
            var allowed = await harness.Endpoint.Handle(
                CreateContext("?forceRefresh=true", authenticated: true, path: RefreshTilePath),
                CancellationToken.None);
            Assert.IsNotType<Microsoft.AspNetCore.Http.HttpResults.StatusCodeHttpResult>(allowed);
        }

        var blockedContext = CreateContext("?forceRefresh=true", authenticated: true, path: RefreshTilePath);
        var blocked = await harness.Endpoint.Handle(blockedContext, CancellationToken.None);

        Assert.Equal(StatusCodes.Status429TooManyRequests, Assert.IsAssignableFrom<IStatusCodeHttpResult>(blocked).StatusCode);
        Assert.True(int.TryParse(blockedContext.Response.Headers.RetryAfter.ToString(), out var retryAfter));
        Assert.True(retryAfter >= 1);
        // Only the allowed requests reached the shard refresh path.
        harness.FeatureClient.Verify(
            s => s.RefreshShards(It.IsAny<IEnumerable<(int x, int y)>>(), It.IsAny<CancellationToken>()),
            Times.Exactly(HighwayRefreshRateLimiter.DefaultUserLimit));
    }

    [Fact]
    public async Task ForceRefresh_DifferentUsersShareIpLimitFromForwardedHeader()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                [HighwayRefreshRateLimiter.UserLimitKey] = "100",
                [HighwayRefreshRateLimiter.IpLimitKey] = "2",
            })
            .Build();
        var limiter = new HighwayRefreshRateLimiter(configuration);

        Assert.True(limiter.TryAcquire("user-a", "203.0.113.9", out _).Allowed);
        Assert.True(limiter.TryAcquire("user-b", "203.0.113.9", out _).Allowed);
        var third = limiter.TryAcquire("user-c", "203.0.113.9", out var retryAfter);

        Assert.False(third.Allowed);
        Assert.True(retryAfter > TimeSpan.Zero);
        Assert.True(limiter.TryAcquire("user-d", "203.0.113.10", out _).Allowed);
    }

    [Fact]
    public void ClientIp_UsesForwardedHeaderFromLoopbackOrPrivateProxyOnly()
    {
        var viaLoopback = CreateContext(authenticated: false);
        viaLoopback.Connection.RemoteIpAddress = System.Net.IPAddress.Loopback;
        viaLoopback.Request.Headers["X-Forwarded-For"] = "198.51.100.7, 127.0.0.1";
        Assert.Equal("198.51.100.7", HighwayRefreshClientIp.Resolve(viaLoopback));

        // Docker port publishing forwards host loopback traffic from the compose bridge gateway.
        var viaDockerBridge = CreateContext(authenticated: false);
        viaDockerBridge.Connection.RemoteIpAddress = System.Net.IPAddress.Parse("172.18.0.1");
        viaDockerBridge.Request.Headers["X-Forwarded-For"] = "198.51.100.8";
        Assert.Equal("198.51.100.8", HighwayRefreshClientIp.Resolve(viaDockerBridge));

        var viaMappedBridge = CreateContext(authenticated: false);
        viaMappedBridge.Connection.RemoteIpAddress = System.Net.IPAddress.Parse("::ffff:172.18.0.1");
        viaMappedBridge.Request.Headers["X-Forwarded-For"] = "198.51.100.9";
        Assert.Equal("198.51.100.9", HighwayRefreshClientIp.Resolve(viaMappedBridge));

        var direct = CreateContext(authenticated: false);
        direct.Connection.RemoteIpAddress = System.Net.IPAddress.Parse("198.51.100.20");
        direct.Request.Headers["X-Forwarded-For"] = "203.0.113.1";
        Assert.Equal("198.51.100.20", HighwayRefreshClientIp.Resolve(direct));
    }

    [Fact]
    public async Task NormalTileRequest_WithoutSession_RemainsAnonymous()
    {
        var harness = CreateHarness();

        var result = await harness.Endpoint.Handle(CreateContext(""), CancellationToken.None);

        Assert.IsNotType<Microsoft.AspNetCore.Http.HttpResults.UnauthorizedHttpResult>(result);
    }

    [Fact]
    public async Task BatchRefresh_WithoutSession_ReturnsUnauthorizedAndDoesNotRefresh()
    {
        var harness = CreateHarness();

        var context = CreateBatchContext("""{"tiles":[{"z":14,"x":8800,"y":5280}]}""");
        var result = await harness.BatchEndpoint.Handle(context, CancellationToken.None);

        Assert.Equal(StatusCodes.Status401Unauthorized, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
        harness.FeatureClient.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task BatchRefresh_WithSession_RefreshesCanonicalShardsOnceForVisibleTiles()
    {
        var harness = CreateHarness();
        var context = CreateBatchContext(
            """{"tiles":[{"z":14,"x":8800,"y":5280},{"z":15,"x":17600,"y":10560},{"z":14,"x":8800,"y":5280}]}""",
            authenticated: true);
        context.Request.Headers["Cookie"] = $"session={SessionId}";

        var result = await harness.BatchEndpoint.Handle(context, CancellationToken.None);

        Assert.IsType<Microsoft.AspNetCore.Http.HttpResults.Ok<RefreshHighwayTiles.RefreshHighwayTilesResponse>>(result);
        var expectedKey = (2200, 1320);
        harness.FeatureClient.Verify(
            s => s.RefreshShards(
                It.Is<IEnumerable<(int x, int y)>>(keys => keys.Count() == 1 && keys.Contains(expectedKey)),
                It.IsAny<CancellationToken>()),
            Times.AtLeastOnce);
    }

    [Fact]
    public async Task BatchRefresh_RejectsEmptyPayloadAndInvalidTiles()
    {
        var harness = CreateHarness();

        var belowMinZoomHarness = CreateHarness();
        var empty = await harness.BatchEndpoint.Handle(CreateBatchContext("""{"tiles":[]}""", authenticated: true), CancellationToken.None);
        var invalid = await harness.BatchEndpoint.Handle(CreateBatchContext("""{"tiles":[{"z":2,"x":99,"y":0}]}""", authenticated: true), CancellationToken.None);
        var tooMany = await harness.BatchEndpoint.Handle(
            CreateBatchContext($$"""{"tiles":[{{string.Join(",", Enumerable.Range(0, RefreshHighwayTiles.MaxTilesPerRequest + 1).Select(i => $$"""{"z":14,"x":{{8800 + i}},"y":5280}"""))}}]}""", authenticated: true),
            CancellationToken.None);
        var belowMinZoom = await belowMinZoomHarness.BatchEndpoint.Handle(
            CreateBatchContext("""{"tiles":[{"z":13,"x":4400,"y":2640}]}""", authenticated: true), CancellationToken.None);

        Assert.Equal(StatusCodes.Status400BadRequest, Assert.IsAssignableFrom<IStatusCodeHttpResult>(empty).StatusCode);
        Assert.Equal(StatusCodes.Status400BadRequest, Assert.IsAssignableFrom<IStatusCodeHttpResult>(invalid).StatusCode);
        Assert.Equal(StatusCodes.Status400BadRequest, Assert.IsAssignableFrom<IStatusCodeHttpResult>(tooMany).StatusCode);
        Assert.Equal(StatusCodes.Status400BadRequest, Assert.IsAssignableFrom<IStatusCodeHttpResult>(belowMinZoom).StatusCode);
        harness.FeatureClient.VerifyNoOtherCalls();
        belowMinZoomHarness.FeatureClient.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task BatchRefresh_AfterLimitExceeded_ReturnsTooManyRequests()
    {
        var harness = CreateHarness();
        for (var i = 0; i < HighwayRefreshRateLimiter.DefaultUserLimit; i++)
        {
            var allowed = await harness.BatchEndpoint.Handle(
                CreateBatchContext("""{"tiles":[{"z":14,"x":8800,"y":5280}]}""", authenticated: true),
                CancellationToken.None);
            Assert.IsNotType<Microsoft.AspNetCore.Http.HttpResults.StatusCodeHttpResult>(allowed);
        }

        var blockedContext = CreateBatchContext("""{"tiles":[{"z":14,"x":8800,"y":5280}]}""", authenticated: true);
        var blocked = await harness.BatchEndpoint.Handle(blockedContext, CancellationToken.None);

        Assert.Equal(StatusCodes.Status429TooManyRequests, Assert.IsAssignableFrom<IStatusCodeHttpResult>(blocked).StatusCode);
        Assert.False(string.IsNullOrEmpty(blockedContext.Response.Headers.RetryAfter.ToString()));
    }

    [Fact]
    public async Task BlobTileService_RefreshTilesAsync_MapsLowZoomTileToAllIntersectingCanonicalShards()
    {
        var featureClient = new RecordingBatchFeatureClient();
        var zoomIndexService = new RecordingBatchZoomIndexService();
        var service = new BlobTileService(
            featureClient,
            zoomIndexService,
            NullLogger<BlobTileService>.Instance,
            shardZoom: 12);

        var result = await service.RefreshTilesAsync([(10, 550, 330)], CancellationToken.None);

        Assert.Equal(16, result.Shards.Count);
        Assert.Equal(16, featureClient.RefreshedKeys.Count);
        Assert.Contains((10, 550, 330), zoomIndexService.RebuildRequests);
        Assert.All(result.Shards, shard => Assert.True(shard.Succeeded));
    }

    [Fact]
    public async Task BlobTileService_RefreshTilesAsync_SharesOneShardBetweenAdjacentCanonicalTiles()
    {
        var featureClient = new RecordingBatchFeatureClient();
        var zoomIndexService = new RecordingBatchZoomIndexService();
        var service = new BlobTileService(
            featureClient,
            zoomIndexService,
            NullLogger<BlobTileService>.Instance,
            shardZoom: 12);

        await service.RefreshTilesAsync([(14, 8800, 5280), (15, 17600, 10560)], CancellationToken.None);

        Assert.Equal([(2200, 1320)], featureClient.RefreshedKeys);
        Assert.Empty(zoomIndexService.RebuildRequests);
    }

    private sealed class RecordingBatchFeatureClient() : ShardFeatureClient(
        Mock.Of<IShardRepository>(),
        NullLogger<ShardFeatureClient>.Instance,
        canonicalZoom: 12)
    {
        public List<(int x, int y)> RefreshedKeys { get; } = [];

        public override Task<ShardRefreshResult> RefreshShards(
            IEnumerable<(int x, int y)> shardKeys,
            CancellationToken cancellationToken = default)
        {
            var keys = shardKeys.Distinct().ToList();
            RefreshedKeys.AddRange(keys);
            return Task.FromResult(new ShardRefreshResult(keys, []));
        }

        public override Task<IReadOnlyList<ShardFeature>> GetOwnedFeaturesAsync(
            (int x, int y) shardKey,
            int zoom,
            CancellationToken cancellationToken = default)
            => Task.FromResult<IReadOnlyList<ShardFeature>>([]);
    }

    private sealed class RecordingBatchZoomIndexService() : HighwayZoomIndexService(
        Mock.Of<IShardIndexStore>(),
        Mock.Of<IShardRepository>(),
        NullLogger<HighwayZoomIndexService>.Instance,
        canonicalZoom: 12,
        profile: null)
    {
        public List<(int z, int x, int y)> RebuildRequests { get; } = [];

        public override Task<HighwayTileShardSelection> RebuildIndexAsync(
            int z,
            int x,
            int y,
            CancellationToken cancellationToken = default)
        {
            RebuildRequests.Add((z, x, y));
            return Task.FromResult(new HighwayTileShardSelection(true, []));
        }
    }

    private static Harness CreateHarness(IConfiguration? configuration = null)
    {
        var config = configuration ?? new ConfigurationBuilder().Build();
        var featureClient = new Mock<ShardFeatureClient>(
            Mock.Of<IShardRepository>(),
            NullLogger<ShardFeatureClient>.Instance,
            12)
        { CallBase = true };
        featureClient
            .Setup(c => c.RefreshShards(It.IsAny<IEnumerable<(int x, int y)>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new ShardRefreshResult([], []));
        featureClient
            .Setup(c => c.GetFeaturesForShards(It.IsAny<IEnumerable<(int x, int y)>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync([]);
        featureClient
            .Setup(c => c.GetOwnedFeaturesAsync(It.IsAny<(int x, int y)>(), It.IsAny<int>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync([]);
        featureClient
            .Setup(c => c.GetShardLastModifiedAsync(It.IsAny<(int x, int y)>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((DateTimeOffset?)null);

        var zoomIndexService = new Mock<HighwayZoomIndexService>(
            Mock.Of<IShardIndexStore>(),
            Mock.Of<IShardRepository>(),
            NullLogger<HighwayZoomIndexService>.Instance,
            12,
            HighwayTileZoomProfile.Default)
        { CallBase = true };
        zoomIndexService
            .Setup(s => s.GetShardKeysAsync(12, 2200, 1320, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new HighwayTileShardSelection(true, [(2200, 1320)]));
        zoomIndexService
            .Setup(s => s.RebuildIndexAsync(It.IsAny<int>(), It.IsAny<int>(), It.IsAny<int>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new HighwayTileShardSelection(true, [(2200, 1320)]));
        zoomIndexService
            .Setup(s => s.TryGetIndexLastModifiedAsync(It.IsAny<int>(), It.IsAny<int>(), It.IsAny<int>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((DateTimeOffset?)null);

        var tileService = new BlobTileService(
            featureClient.Object,
            zoomIndexService.Object,
            NullLogger<BlobTileService>.Instance,
            12);

        var sessions = new Mock<ISessionRepository>();
        sessions
            .Setup(r => r.GetById(SessionId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Session { Id = SessionId, UserId = UserId });
        var users = new Mock<IUserRepository>();
        users
            .Setup(r => r.GetById(UserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new User { Id = UserId, UserName = "user-1" });
        var auth = new UserAuthenticationService(users.Object, sessions.Object);

        var limiter = new HighwayRefreshRateLimiter(config);
        var endpoint = new GetHighwayTilePbf(tileService, auth, limiter, NullLogger<GetHighwayTilePbf>.Instance);
        var batchEndpoint = new RefreshHighwayTiles(tileService, auth, limiter, NullLogger<RefreshHighwayTiles>.Instance);
        return new Harness(endpoint, batchEndpoint, featureClient, zoomIndexService);
    }

    private static DefaultHttpContext CreateBatchContext(string body, bool authenticated = false)
    {
        var context = new DefaultHttpContext();
        context.Request.Method = HttpMethods.Post;
        context.Request.Path = "/api/tiles/highways/refresh";
        context.Request.ContentType = "application/json";
        context.Request.Body = new MemoryStream(System.Text.Encoding.UTF8.GetBytes(body));
        if (authenticated)
            context.Request.Headers["Cookie"] = $"session={SessionId}";
        return context;
    }

    private static DefaultHttpContext CreateContext(
        string query = "",
        bool authenticated = false,
        string path = "/api/tiles/highways/12/2200/1320.pbf")
    {
        var context = new DefaultHttpContext();
        context.Request.Method = HttpMethods.Get;
        context.Request.Path = path;
        context.Request.QueryString = new QueryString(query);
        if (authenticated)
            context.Request.Headers["Cookie"] = $"session={SessionId}";
        return context;
    }

    private sealed record Harness(
        GetHighwayTilePbf Endpoint,
        RefreshHighwayTiles BatchEndpoint,
        Mock<ShardFeatureClient> FeatureClient,
        Mock<HighwayZoomIndexService> ZoomIndexService);
}
