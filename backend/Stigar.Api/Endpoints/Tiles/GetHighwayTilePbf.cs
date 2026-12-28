using Microsoft.AspNetCore.Mvc;
using Stigar.Api.Http;
using Stigar.Api.Utils;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Builder;
using System.Globalization;
using System.Diagnostics;
using Stigar.Core.Services;
using Stigar.Core.Services.Shards;

namespace Stigar.Api.Endpoints.Tiles;

public class GetHighwayTilePbf(
    BlobTileService blobTileService,
    UserAuthenticationService userAuthService,
    HighwayRefreshRateLimiter refreshRateLimiter,
    ILogger<GetHighwayTilePbf> logger)
{
    public static RouteHandlerBuilder Map(IEndpointRouteBuilder app) =>
        app.MapGet("/api/tiles/highways/{z}/{x}/{y}.pbf",
            (HttpContext context, [FromServices] GetHighwayTilePbf endpoint) => endpoint.Handle(context, context.RequestAborted));

    public async Task<IResult> Handle(HttpContext context, CancellationToken cancellationToken)
    {
        var start = Stopwatch.StartNew();
        var invocationId = context.TraceIdentifier;
        int z = default;
        int x = default;
        int y = default;
        var forceRefresh = false;
        string? userId = null;

        try
        {
            if (!TryParseTileCoordinates(context, out z, out x, out y) ||
                !HighwayRefreshPolicy.IsWithinTileBounds(z, x, y))
                return TypedResults.BadRequest();

            forceRefresh = string.Equals(context.Request.Query["forceRefresh"], "true", StringComparison.OrdinalIgnoreCase);
            if (forceRefresh)
            {
                // Public force refresh is limited to zooms 14+ so a single tile maps to
                // one canonical z12 parent shard instead of fanning out across thousands.
                if (!HighwayRefreshPolicy.IsAllowedRefreshTile(z, x, y))
                    return TypedResults.BadRequest();

                // Refresh is a regular-user action now, but still requires a signed-in user
                // and is heavily rate limited per user and per client IP.
                var user = await userAuthService.GetUserFromSessionId(context.SessionId());
                if (user is null)
                    return TypedResults.Unauthorized();
                userId = user.Id;

                var clientIp = HighwayRefreshClientIp.Resolve(context);
                var limitDecision = refreshRateLimiter.TryAcquire(user.Id, clientIp, out var retryAfter);
                if (!limitDecision.Allowed)
                {
                    context.Response.Headers["Retry-After"] = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
                    logger.LogInformation(
                        "Highway refresh rate limited for user {UserId} from {ClientIp} for z{Z}/{X}/{Y} (retryAfterSeconds={RetryAfterSeconds})",
                        user.Id,
                        clientIp ?? "unknown",
                        z,
                        x,
                        y,
                        Math.Ceiling(retryAfter.TotalSeconds));
                    return TypedResults.StatusCode(StatusCodes.Status429TooManyRequests);
                }
            }

            var tile = forceRefresh
                ? await blobTileService.RefreshTileAsync(z, x, y, cancellationToken)
                : await blobTileService.BuildTileAsync(z, x, y, cancellationToken);

            logger.LogInformation(
                "GetHighwayTilePbf succeeded for z{Z}/{X}/{Y} (forceRefresh={ForceRefresh}, userId={UserId}, invocationId={InvocationId}) in {ElapsedMs}ms",
                z,
                x,
                y,
                forceRefresh,
                userId,
                invocationId,
                start.ElapsedMilliseconds);

            context.Response.Headers["Content-Type"] = "application/x-protobuf";
            context.Response.Headers["Content-Encoding"] = "gzip";
            if (tile.SourceWrittenAt is not null)
                context.Response.Headers["X-Tile-Source-Written-At"] = tile.SourceWrittenAt.Value.ToString("O");
            context.Response.Headers["Cache-Control"] = forceRefresh || !tile.IsComplete ? "no-store" : "public,max-age=60";
            if (!tile.IsComplete)
                context.Response.Headers["X-Tile-Incomplete"] = "true";
            await context.Response.Body.WriteAsync(tile.Payload, cancellationToken);
            return TypedResults.Empty;
        }
        catch (Exception ex) when (RequestCancellation.IsCancellation(ex, cancellationToken))
        {
            logger.LogWarning(
                ex,
                "GetHighwayTilePbf cancelled for z{Z}/{X}/{Y} (forceRefresh={ForceRefresh}, userId={UserId}, invocationId={InvocationId}, elapsedMs={ElapsedMs}, cancellationRequested={CancellationRequested})",
                z,
                x,
                y,
                forceRefresh,
                userId,
                invocationId,
                start.ElapsedMilliseconds,
                cancellationToken.IsCancellationRequested);
            return TypedResults.NoContent();
        }
    }

    private static bool TryParseTileCoordinates(HttpContext req, out int z, out int x, out int y)
    {
        z = default;
        x = default;
        y = default;

        var segments = req.Request.Path.Value!.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (segments.Length < 3)
            return false;

        var ySegment = segments[^1];
        if (!ySegment.EndsWith(".pbf", StringComparison.OrdinalIgnoreCase))
            return false;

        return int.TryParse(segments[^3], NumberStyles.None, CultureInfo.InvariantCulture, out z)
            && int.TryParse(segments[^2], NumberStyles.None, CultureInfo.InvariantCulture, out x)
            && int.TryParse(ySegment[..^4], NumberStyles.None, CultureInfo.InvariantCulture, out y);
    }
}
