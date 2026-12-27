using BAMCIS.GeoJSON;

namespace Stigar.Core.Geo;

/// <summary>
/// Simplification rules for admin boundary geometries served to map tiles.
/// The full geometry stays available for containment, metrics enrichment and PMTiles export;
/// tile responses use <c>geom_simplified</c> when it is present.
/// </summary>
public static class AdminBoundaryGeometrySimplifier
{
    /// <summary>admin_level=2 (countries): 0.01° ≈ 1 km at zoom 6.</summary>
    public const double CountryEpsilon = 0.01;

    /// <summary>admin_level=4 (regions) and other levels: 0.005° ≈ 500 m at zoom 6.</summary>
    public const double RegionEpsilon = 0.005;

    public static double EpsilonForAdminLevel(int adminLevel)
        => adminLevel == 2 ? CountryEpsilon : RegionEpsilon;

    public static Geometry Simplify(Geometry geometry, int adminLevel)
        => GeometryDecimator.Simplify(geometry, EpsilonForAdminLevel(adminLevel));
}
