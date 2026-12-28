namespace Stigar.Api.Http;

/// <summary>
/// Shared validation for the public highway refresh endpoints. Refresh is limited to
/// zooms 14 and above so each requested tile maps to exactly one canonical z12 shard
/// instead of expanding to thousands of shards for low-zoom requests.
/// </summary>
public static class HighwayRefreshPolicy
{
    public const int MinZoom = 14;
    public const int MaxZoom = 22;
    public const int MaxTilesPerRequest = 64;

    public static bool IsWithinTileBounds(int z, int x, int y)
    {
        if (z < 0 || z > MaxZoom)
            return false;

        var maxIndex = (1 << z) - 1;
        return x >= 0 && x <= maxIndex && y >= 0 && y <= maxIndex;
    }

    public static bool IsAllowedRefreshTile(int z, int x, int y)
        => z >= MinZoom && IsWithinTileBounds(z, x, y);
}
