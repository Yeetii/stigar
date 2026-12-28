using System.IO.Compression;
using BAMCIS.GeoJSON;
using Microsoft.Extensions.Logging;
using System.Diagnostics;
using Stigar.Core.Geo;
using Stigar.Core.Models;

namespace Stigar.Core.Services.Shards;

public class BlobTileService(
    ShardFeatureClient featureClient,
    HighwayZoomIndexService zoomIndexService,
    ILogger<BlobTileService> logger,
    int shardZoom = 12,
    HighwayTileZoomProfile? profile = null)
{
    private readonly ShardFeatureClient _featureClient = featureClient;
    private readonly HighwayZoomIndexService _zoomIndexService = zoomIndexService;
    private readonly ILogger<BlobTileService> _logger = logger;
    private readonly int _shardZoom = shardZoom;
    private readonly HighwayTileZoomProfile _profile = profile ?? HighwayTileZoomProfile.Default;
    private const double ClipTolerance = 1e-10;
    private const int ShardSampleSize = 20;

    public async Task<HighwayTileBuildResult> BuildTileAsync(int z, int x, int y, CancellationToken cancellationToken = default)
    {
        var stopwatch = Stopwatch.StartNew();
        var selectionStopwatch = Stopwatch.StartNew();
        var selection = await _zoomIndexService.GetShardKeysAsync(z, x, y, cancellationToken);
        selectionStopwatch.Stop();
        var shardKeys = selection.Shards;

        try
        {
            var featureLoadStopwatch = Stopwatch.StartNew();
            var features = await _featureClient.GetFeaturesForShards(shardKeys, cancellationToken);
            featureLoadStopwatch.Stop();

            var transformStopwatch = Stopwatch.StartNew();
            var filtered = FilterByZoom(features, z, _profile);
            var clipped = ClipToTileBounds(filtered, z, x, y);
            var lengthFiltered = FilterByClippedLength(clipped, z, _profile);
            var simplified = SimplifyByZoom(lengthFiltered, z, _profile);
            var simplifiedList = simplified.ToList();
            transformStopwatch.Stop();

            var encodeStopwatch = Stopwatch.StartNew();
            var pbf = MvtTileEncoder.EncodeLayer("highways", simplifiedList, z, x, y);
            var gzipped = Gzip(pbf);
            encodeStopwatch.Stop();

            DateTimeOffset? sourceWrittenAt = null;
            var metadataStopwatch = Stopwatch.StartNew();
            metadataStopwatch.Stop();

            _logger.LogInformation(
                "Built highway tile z{Z}/{X}/{Y} (isComplete={IsComplete}, shardZoom={ShardZoom}, shardCount={ShardCount}, shardSample={ShardSample}, featureCount={FeatureCount}, selectionMs={SelectionMs}, featureLoadMs={FeatureLoadMs}, transformMs={TransformMs}, encodeMs={EncodeMs}, metadataMs={MetadataMs}, totalMs={TotalMs})",
                z,
                x,
                y,
                selection.IsComplete,
                _shardZoom,
                shardKeys.Count,
                FormatShardSample(shardKeys),
                simplifiedList.Count,
                selectionStopwatch.ElapsedMilliseconds,
                featureLoadStopwatch.ElapsedMilliseconds,
                transformStopwatch.ElapsedMilliseconds,
                encodeStopwatch.ElapsedMilliseconds,
                metadataStopwatch.ElapsedMilliseconds,
                stopwatch.ElapsedMilliseconds);

            return new HighwayTileBuildResult(gzipped, selection.IsComplete, sourceWrittenAt);
        }
        catch (Exception ex) when (cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning(
                ex,
                "Cancelled highway tile build for z{Z}/{X}/{Y} (shardZoom={ShardZoom}, shardCount={ShardCount}, shardSample={ShardSample}, elapsedMs={ElapsedMs})",
                z,
                x,
                y,
                _shardZoom,
                shardKeys.Count,
                FormatShardSample(shardKeys),
                stopwatch.ElapsedMilliseconds);
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(
                ex,
                "Failed highway tile build for z{Z}/{X}/{Y} (shardZoom={ShardZoom}, shardCount={ShardCount}, shardSample={ShardSample}, elapsedMs={ElapsedMs})",
                z,
                x,
                y,
                _shardZoom,
                shardKeys.Count,
                FormatShardSample(shardKeys),
                stopwatch.ElapsedMilliseconds);
            throw;
        }
    }

    public async Task<HighwayTileBuildResult> RefreshTileAsync(int z, int x, int y, CancellationToken cancellationToken = default)
    {
        var stopwatch = Stopwatch.StartNew();
        var selection = await _zoomIndexService.GetShardKeysAsync(z, x, y, cancellationToken);
        var shardKeys = selection.Shards;

        // Every zoom level refreshes the canonical shards that serve the tile:
        // z >= canonical maps to a single (parent) shard; z < canonical maps to the
        // intersecting shards. Previously only the index JSON was rebuilt below the
        // canonical zoom, so refreshing a low-zoom tile could not pick up OSM changes.
        var shardsToRefresh = z <= _shardZoom
            ? GetIntersectingShardKeys(z, x, y, _shardZoom)
            : shardKeys;

        try
        {
            if (shardsToRefresh.Count > 0)
            {
                await RefreshShardsWithSeamsAsync(shardsToRefresh, z, x, y, cancellationToken);
            }

            if (z < _shardZoom)
                await _zoomIndexService.RebuildIndexAsync(z, x, y, cancellationToken);

            var built = await BuildTileAsync(z, x, y, cancellationToken);
            var sourceWrittenAt = await GetTileSourceWrittenAtAsync(z, x, y, shardKeys, cancellationToken);
            return built with { SourceWrittenAt = sourceWrittenAt };
        }
        catch (Exception ex) when (cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning(
                ex,
                "Cancelled highway tile refresh for z{Z}/{X}/{Y} (shardZoom={ShardZoom}, shardCount={ShardCount}, shardSample={ShardSample}, elapsedMs={ElapsedMs})",
                z,
                x,
                y,
                _shardZoom,
                shardKeys.Count,
                FormatShardSample(shardKeys),
                stopwatch.ElapsedMilliseconds);
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(
                ex,
                "Failed highway tile refresh for z{Z}/{X}/{Y} (shardZoom={ShardZoom}, shardCount={ShardCount}, shardSample={ShardSample}, elapsedMs={ElapsedMs})",
                z,
                x,
                y,
                _shardZoom,
                shardKeys.Count,
                FormatShardSample(shardKeys),
                stopwatch.ElapsedMilliseconds);
            throw;
        }
    }

    private async Task<ShardRefreshResult> RefreshShardsWithSeamsAsync(
        IReadOnlyList<(int x, int y)> shardsToRefresh,
        int z,
        int x,
        int y,
        CancellationToken cancellationToken)
    {
        var refreshResult = await _featureClient.RefreshShards(shardsToRefresh, cancellationToken);
        LogPartialRefresh(z, x, y, "requested", refreshResult);

        // A way crossing a z12 tile edge is clipped into both shards. Rebuild
        // directly-adjacent shards whose features touch the shared edge so the
        // neighboring tile does not keep stale geometry after this refresh.
        var seamNeighbors = await FindSeamNeighborShardKeysAsync(
            shardsToRefresh,
            cancellationToken);
        if (seamNeighbors.Count == 0)
            return refreshResult;

        var seamResult = await _featureClient.RefreshShards(seamNeighbors, cancellationToken);
        LogPartialRefresh(z, x, y, "seam", seamResult);
        return new ShardRefreshResult(
            [.. refreshResult.Succeeded, .. seamResult.Succeeded],
            [.. refreshResult.Failed, .. seamResult.Failed]);
    }

    public async Task<HighwayBatchRefreshResult> RefreshTilesAsync(
        IReadOnlyList<(int z, int x, int y)> tiles,
        CancellationToken cancellationToken = default)
    {
        // Map each requested tile to the canonical z12 shards that serve it, then refresh
        // those shards once (a low-zoom tile can cover many canonical shards, and adjacent
        // requested tiles can share one).
        var canonicalKeys = new HashSet<(int x, int y)>();
        var lowZoomTiles = new HashSet<(int z, int x, int y)>();
        foreach (var (z, x, y) in tiles.Distinct())
        {
            if (z == _shardZoom)
            {
                var key = GetIntersectingShardKeys(z, x, y, _shardZoom)[0];
                canonicalKeys.Add(key);
                continue;
            }

            if (z < _shardZoom)
            {
                lowZoomTiles.Add((z, x, y));
                foreach (var key in GetIntersectingShardKeys(z, x, y, _shardZoom))
                    canonicalKeys.Add(key);
                continue;
            }

            // z > canonical: the tile is served by its parent z12 shard.
            canonicalKeys.Add(GetIntersectingShardKeys(z, x, y, _shardZoom)[0]);
        }

        var refreshResult = await RefreshShardsWithSeamsAsync(
            [.. canonicalKeys],
            tiles.Count > 0 ? tiles[0].z : _shardZoom,
            tiles.Count > 0 ? tiles[0].x : 0,
            tiles.Count > 0 ? tiles[0].y : 0,
            cancellationToken);

        foreach (var (z, x, y) in lowZoomTiles)
        {
            await _zoomIndexService.RebuildIndexAsync(z, x, y, cancellationToken);
        }

        var failed = refreshResult.Failed.ToHashSet();
        var shardResults = canonicalKeys
            .OrderBy(key => key.x)
            .ThenBy(key => key.y)
            .Select(key => new HighwayShardRefresh(key.x, key.y, !failed.Contains(key)))
            .ToList();

        return new HighwayBatchRefreshResult(shardResults);
    }

    private async Task<IReadOnlyList<(int x, int y)>> FindSeamNeighborShardKeysAsync(
        IReadOnlyList<(int x, int y)> refreshedShards,
        CancellationToken cancellationToken)
    {
        var neighbors = new HashSet<(int x, int y)>();
        var refreshed = refreshedShards.ToHashSet();

        foreach (var shardKey in refreshed)
        {
            var owned = await _featureClient.GetOwnedFeaturesAsync(shardKey, _shardZoom, cancellationToken);
            if (owned.Count == 0)
                continue;

            var (southWest, northEast) = SlippyTileCalculator.TileIndexToWGS84(shardKey.x, shardKey.y, _shardZoom);
            foreach (var feature in owned)
            {
                if (feature.Type != ShardFeatureType.LineString)
                    continue;

                var geometry = PackedGeometryCodec.Decode(feature.Type, feature.Geometry);
                if (geometry is not LineString line)
                    continue;

                const double edgeTolerance = 1e-6;
                foreach (var position in line.Coordinates)
                {
                    if (Math.Abs(position.Longitude - northEast.Lng) <= edgeTolerance)
                        TryAddNeighbor(shardKey.x + 1, shardKey.y);
                    if (Math.Abs(position.Longitude - southWest.Lng) <= edgeTolerance)
                        TryAddNeighbor(shardKey.x - 1, shardKey.y);
                    if (Math.Abs(position.Latitude - northEast.Lat) <= edgeTolerance)
                        TryAddNeighbor(shardKey.x, shardKey.y - 1);
                    if (Math.Abs(position.Latitude - southWest.Lat) <= edgeTolerance)
                        TryAddNeighbor(shardKey.x, shardKey.y + 1);
                }
            }
        }

        // Also consider a feature whose segment crosses the shared edge without a vertex on it.
        // Owned features are clipped to the tile bounds by ShardBuilder, so a crossing segment
        // ends exactly on the edge and is covered by the vertex check above.

        return [.. neighbors];

        void TryAddNeighbor(int neighborX, int neighborY)
        {
            var max = (1 << _shardZoom) - 1;
            if (neighborX < 0 || neighborX > max || neighborY < 0 || neighborY > max)
                return;

            var neighbor = (neighborX, neighborY);
            if (refreshed.Contains(neighbor))
                return;

            neighbors.Add(neighbor);
        }
    }

    private void LogPartialRefresh(int z, int x, int y, string batch, ShardRefreshResult result)
    {
        if (result.Failed.Count == 0)
            return;

        _logger.LogWarning(
            "Highway tile refresh z{Z}/{X}/{Y} completed {Batch} shards with partial failures (succeeded={SucceededCount}, failed={FailedCount}, failedSample={FailedSample}).",
            z,
            x,
            y,
            batch,
            result.Succeeded.Count,
            result.Failed.Count,
            string.Join(",", result.Failed.Take(10).Select(k => $"{k.x}/{k.y}")));
    }

    private static string FormatShardSample(IReadOnlyList<(int x, int y)> shardKeys)
    {
        if (shardKeys.Count == 0)
            return string.Empty;

        var sample = shardKeys
            .Take(ShardSampleSize)
            .Select(k => $"{k.x}/{k.y}");
        var formatted = string.Join(",", sample);
        return shardKeys.Count > ShardSampleSize
            ? $"{formatted}...(+{shardKeys.Count - ShardSampleSize} more)"
            : formatted;
    }

    private async Task<DateTimeOffset?> GetTileSourceWrittenAtAsync(
        int z,
        int x,
        int y,
        IReadOnlyList<(int x, int y)> shardKeys,
        CancellationToken cancellationToken)
    {
        if (z < _shardZoom)
            return await _zoomIndexService.TryGetIndexLastModifiedAsync(z, x, y, cancellationToken);

        if (shardKeys.Count == 0)
            return null;

        var lastModified = await _featureClient.GetShardLastModifiedAsync(shardKeys[0], cancellationToken);
        return lastModified;
    }

    internal static IReadOnlyList<(int x, int y)> GetIntersectingShardKeys(int z, int x, int y, int shardZoom)
        => Geo.SlippyTileCalculator.GetIntersectingTileKeys(z, x, y, shardZoom);

    internal static IEnumerable<Feature> FilterByZoom(IEnumerable<Feature> features, int zoom)
        => FilterByZoom(features, zoom, HighwayTileZoomProfile.Default);

    internal static IEnumerable<Feature> FilterByZoom(IEnumerable<Feature> features, int zoom, HighwayTileZoomProfile profile)
        => features.Where(feature => HighwayZoomRules.ShouldKeepFeature(feature, zoom, profile));

    internal static IEnumerable<Feature> SimplifyByZoom(IEnumerable<Feature> features, int zoom)
        => SimplifyByZoom(features, zoom, HighwayTileZoomProfile.Default);

    internal static IEnumerable<Feature> SimplifyByZoom(IEnumerable<Feature> features, int zoom, HighwayTileZoomProfile profile)
    {
        var epsilon = HighwayZoomRules.GetSimplificationEpsilon(zoom, profile);
        if (epsilon <= 0)
            return features;

        return features
            .Select(feature => SimplifyFeature(feature, epsilon))
            .OfType<Feature>();
    }

    internal static IEnumerable<Feature> FilterByClippedLength(IEnumerable<Feature> features, int zoom, HighwayTileZoomProfile profile)
    {
        var minLengthMeters = HighwayZoomRules.GetMinClippedLengthMeters(zoom, profile);
        if (minLengthMeters <= 0)
            return features;

        return features.Where(feature => !IsShortLine(feature, minLengthMeters));
    }

    private static bool IsShortLine(Feature feature, double minLengthMeters)
    {
        if (feature.Geometry is not LineString line)
            return false;

        return GetLineLengthMeters(line) < minLengthMeters;
    }

    private static double GetLineLengthMeters(LineString line)
    {
        using var enumerator = line.Coordinates.GetEnumerator();
        if (!enumerator.MoveNext())
            return 0;

        var previous = enumerator.Current;
        var totalMeters = 0d;

        while (enumerator.MoveNext())
        {
            totalMeters += HaversineMeters(previous, enumerator.Current);
            previous = enumerator.Current;
        }

        return totalMeters;
    }

    private static double HaversineMeters(Position a, Position b)
    {
        const double earthRadiusMeters = 6_371_000;
        var lat1 = DegreesToRadians(a.Latitude);
        var lat2 = DegreesToRadians(b.Latitude);
        var deltaLat = DegreesToRadians(b.Latitude - a.Latitude);
        var deltaLon = DegreesToRadians(b.Longitude - a.Longitude);
        var sinLat = Math.Sin(deltaLat / 2);
        var sinLon = Math.Sin(deltaLon / 2);
        var h = (sinLat * sinLat)
            + (Math.Cos(lat1) * Math.Cos(lat2) * sinLon * sinLon);
        var c = 2 * Math.Atan2(Math.Sqrt(h), Math.Sqrt(1 - h));
        return earthRadiusMeters * c;
    }

    private static double DegreesToRadians(double degrees) => degrees * (Math.PI / 180d);

    private static Feature? SimplifyFeature(Feature feature, double epsilon)
    {
        if (feature.Geometry is not LineString line)
            return feature;

        var coordinates = line.Coordinates
            .Select(position => new Coordinate(position.Longitude, position.Latitude))
            .ToList();

        var simplified = GeometryDecimator.SimplifyTrack(coordinates, epsilon);
        if (simplified.Count < 2)
            return null;

        var simplifiedLine = new LineString(
            simplified.Select(point => new Position(point.Lng, point.Lat)).ToList());

        return new Feature(simplifiedLine, feature.Properties, null, feature.Id);
    }

    internal static IEnumerable<Feature> ClipToTileBounds(IEnumerable<Feature> features, int z, int x, int y)
    {
        var (southWest, northEast) = Geo.SlippyTileCalculator.TileIndexToWGS84(x, y, z);
        foreach (var feature in features)
        {
            switch (feature.Geometry)
            {
                case Point point:
                    if (point.Coordinates.Longitude >= southWest.Lng
                        && point.Coordinates.Longitude <= northEast.Lng
                        && point.Coordinates.Latitude >= southWest.Lat
                        && point.Coordinates.Latitude <= northEast.Lat)
                        yield return feature;
                    break;

                case LineString line:
                    var clippedFragments = ClipLineToBounds(line, southWest.Lng, southWest.Lat, northEast.Lng, northEast.Lat);
                    if (clippedFragments.Count == 1)
                    {
                        var fragment = clippedFragments[0];
                        if (fragment.Count >= 2)
                            yield return new Feature(new LineString(fragment), feature.Properties, null, feature.Id);
                        break;
                    }

                    for (var fragmentIndex = 0; fragmentIndex < clippedFragments.Count; fragmentIndex++)
                    {
                        var fragment = clippedFragments[fragmentIndex];
                        if (fragment.Count < 2)
                            continue;

                        yield return new Feature(
                            new LineString(fragment),
                            feature.Properties,
                            null,
                            feature.Id);
                    }
                    break;
            }
        }
    }

    private static List<List<Position>> ClipLineToBounds(LineString line, double minX, double minY, double maxX, double maxY)
    {
        var fragments = new List<List<Position>>();
        List<Position>? currentFragment = null;
        Position? lastPoint = null;

        foreach (var segment in line.Coordinates.Zip(line.Coordinates.Skip(1)))
        {
            if (!TryClipSegment(segment.First, segment.Second, minX, minY, maxX, maxY, out var start, out var end))
            {
                currentFragment = null;
                lastPoint = null;
                continue;
            }

            if (currentFragment is null
                || lastPoint is null
                || lastPoint.Longitude != start.Longitude
                || lastPoint.Latitude != start.Latitude)
            {
                currentFragment = [start];
                fragments.Add(currentFragment);
            }

            currentFragment.Add(end);
            lastPoint = end;
        }

        return fragments;
    }

    private static bool TryClipSegment(Position p0, Position p1, double minX, double minY, double maxX, double maxY, out Position c0, out Position c1)
    {
        var x0 = p0.Longitude;
        var y0 = p0.Latitude;
        var x1 = p1.Longitude;
        var y1 = p1.Latitude;
        var code0 = ComputeCode(x0, y0, minX, minY, maxX, maxY);
        var code1 = ComputeCode(x1, y1, minX, minY, maxX, maxY);

        while (true)
        {
            if ((code0 | code1) == 0)
            {
                c0 = new Position(x0, y0);
                c1 = new Position(x1, y1);
                return true;
            }

            if ((code0 & code1) != 0)
            {
                c0 = default!;
                c1 = default!;
                return false;
            }

            var outCode = code0 != 0 ? code0 : code1;
            double x;
            double y;
            if ((outCode & 8) != 0)
            {
                if (Math.Abs(y1 - y0) < ClipTolerance)
                {
                    c0 = default!;
                    c1 = default!;
                    return false;
                }
                x = x0 + ((x1 - x0) * (maxY - y0) / (y1 - y0));
                y = maxY;
            }
            else if ((outCode & 4) != 0)
            {
                if (Math.Abs(y1 - y0) < ClipTolerance)
                {
                    c0 = default!;
                    c1 = default!;
                    return false;
                }
                x = x0 + ((x1 - x0) * (minY - y0) / (y1 - y0));
                y = minY;
            }
            else if ((outCode & 2) != 0)
            {
                if (Math.Abs(x1 - x0) < ClipTolerance)
                {
                    c0 = default!;
                    c1 = default!;
                    return false;
                }
                y = y0 + ((y1 - y0) * (maxX - x0) / (x1 - x0));
                x = maxX;
            }
            else
            {
                if (Math.Abs(x1 - x0) < ClipTolerance)
                {
                    c0 = default!;
                    c1 = default!;
                    return false;
                }
                y = y0 + ((y1 - y0) * (minX - x0) / (x1 - x0));
                x = minX;
            }

            if (outCode == code0)
            {
                x0 = x;
                y0 = y;
                code0 = ComputeCode(x0, y0, minX, minY, maxX, maxY);
            }
            else
            {
                x1 = x;
                y1 = y;
                code1 = ComputeCode(x1, y1, minX, minY, maxX, maxY);
            }
        }
    }

    private static int ComputeCode(double x, double y, double minX, double minY, double maxX, double maxY)
    {
        var code = 0;
        if (x < minX) code |= 1;
        else if (x > maxX) code |= 2;
        if (y < minY) code |= 4;
        else if (y > maxY) code |= 8;
        return code;
    }

    private static byte[] Gzip(byte[] payload)
    {
        using var output = new MemoryStream();
        using (var gzip = new GZipStream(output, CompressionLevel.Fastest, leaveOpen: true))
            gzip.Write(payload, 0, payload.Length);
        return output.ToArray();
    }
}

public sealed record HighwayTileBuildResult(byte[] Payload, bool IsComplete, DateTimeOffset? SourceWrittenAt);
public sealed record HighwayShardRefresh(int X, int Y, bool Succeeded);
public sealed record HighwayBatchRefreshResult(IReadOnlyList<HighwayShardRefresh> Shards);
