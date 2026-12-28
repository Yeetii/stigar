using System.Globalization;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Stigar.Api.Http;
using Stigar.Api.Utils;
using Stigar.Core.Services;
using Stigar.Core.Services.Shards;

namespace Stigar.Api.Endpoints.Tiles;

/// <summary>
/// Public, right-click "refresh highways here" action. Refreshes the canonical z12 shards
/// behind the visible highway tiles (any zoom) in one batch. Requires a signed-in user and
/// is heavily rate limited per user and per client IP (one refresh action costs one slot).
/// </summary>
public class RefreshHighwayTiles(
    BlobTileService blobTileService,
    UserAuthenticationService userAuthService,
    HighwayRefreshRateLimiter refreshRateLimiter,
    ILogger<RefreshHighwayTiles> logger)
{
    public const int MaxTilesPerRequest = 64;
    public const int MaxZoom = 22;

    public static RouteHandlerBuilder Map(IEndpointRouteBuilder app) =>
        app.MapPost("/api/tiles/highways/refresh",
            (HttpContext context, [FromServices] RefreshHighwayTiles endpoint) => endpoint.Handle(context, context.RequestAborted));

    public async Task<IResult> Handle(HttpContext context, CancellationToken cancellationToken)
    {
        var user = await userAuthService.GetUserFromSessionId(context.SessionId());
        if (user is null)
            return TypedResults.Unauthorized();

        var clientIp = HighwayRefreshClientIp.Resolve(context);
        var limitDecision = refreshRateLimiter.TryAcquire(user.Id, clientIp, out var retryAfter);
        if (!limitDecision.Allowed)
        {
            context.Response.Headers["Retry-After"] =
                Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
            logger.LogInformation(
                "Highway refresh batch rate limited for user {UserId} from {ClientIp} (retryAfterSeconds={RetryAfterSeconds})",
                user.Id,
                clientIp ?? "unknown",
                Math.Ceiling(retryAfter.TotalSeconds));
            return TypedResults.StatusCode(StatusCodes.Status429TooManyRequests);
        }

        RefreshHighwayTilesRequest? request;
        try
        {
            request = await context.Request.ReadFromJsonAsync<RefreshHighwayTilesRequest>(cancellationToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return TypedResults.BadRequest();
        }

        if (request?.Tiles is null || request.Tiles.Count == 0)
            return TypedResults.BadRequest();
        if (request.Tiles.Count > MaxTilesPerRequest)
            return TypedResults.BadRequest();

        var tiles = new List<(int z, int x, int y)>(request.Tiles.Count);
        foreach (var tile in request.Tiles)
        {
            if (!IsValidTile(tile.Z, tile.X, tile.Y))
                return TypedResults.BadRequest();

            tiles.Add((tile.Z, tile.X, tile.Y));
        }

        HighwayBatchRefreshResult batch;
        try
        {
            batch = await blobTileService.RefreshTilesAsync(tiles, cancellationToken);
        }
        catch (Exception ex) when (RequestCancellation.IsCancellation(ex, cancellationToken))
        {
            return TypedResults.NoContent();
        }
        catch (Exception ex)
        {
            logger.LogError(
                ex,
                "Highway batch refresh failed for user {UserId} (tileCount={TileCount})",
                user.Id,
                tiles.Count);
            return TypedResults.StatusCode(StatusCodes.Status500InternalServerError);
        }

        logger.LogInformation(
            "Highway batch refresh completed for user {UserId} from {ClientIp} (requestedTiles={RequestedTileCount}, canonicalShards={ShardCount}, failedShards={FailedCount})",
            user.Id,
            clientIp ?? "unknown",
            tiles.Count,
            batch.Shards.Count,
            batch.Shards.Count(shard => !shard.Succeeded));

        var response = new RefreshHighwayTilesResponse(
            [.. batch.Shards.Select(shard => new RefreshHighwayTileResult(
                Z: 12,
                X: shard.X,
                Y: shard.Y,
                Refreshed: shard.Succeeded,
                Error: shard.Succeeded ? null : "Shard refresh failed"))]);
        return TypedResults.Ok(response);
    }

    private static bool IsValidTile(int z, int x, int y)
    {
        if (z < 0 || z > MaxZoom)
            return false;

        var maxIndex = (1 << z) - 1;
        return x >= 0 && x <= maxIndex && y >= 0 && y <= maxIndex;
    }

    public sealed class RefreshHighwayTilesRequest
    {
        [JsonPropertyName("tiles")]
        public List<RefreshHighwayTileCoordinate>? Tiles { get; set; }
    }

    public sealed class RefreshHighwayTileCoordinate
    {
        [JsonPropertyName("z")]
        public int Z { get; set; }

        [JsonPropertyName("x")]
        public int X { get; set; }

        [JsonPropertyName("y")]
        public int Y { get; set; }
    }

    public sealed record RefreshHighwayTilesResponse(
        [property: JsonPropertyName("tiles")] IReadOnlyList<RefreshHighwayTileResult> Tiles);

    public sealed record RefreshHighwayTileResult(
        [property: JsonPropertyName("z")] int Z,
        [property: JsonPropertyName("x")] int X,
        [property: JsonPropertyName("y")] int Y,
        [property: JsonPropertyName("refreshed")] bool Refreshed,
        [property: JsonPropertyName("error")] string? Error = null,
        [property: JsonPropertyName("sourceWrittenAt")] string? SourceWrittenAt = null);
}
