using BAMCIS.GeoJSON;
using Stigar.Core.Geo;

namespace Stigar.Core.Tests;

public class AdminBoundaryGeometrySimplifierTests
{
    [Fact]
    public void EpsilonForAdminLevel_CountriesUseCoarserToleranceThanRegions()
    {
        Assert.Equal(0.01, AdminBoundaryGeometrySimplifier.EpsilonForAdminLevel(2));
        Assert.Equal(0.005, AdminBoundaryGeometrySimplifier.EpsilonForAdminLevel(4));
        Assert.Equal(0.005, AdminBoundaryGeometrySimplifier.EpsilonForAdminLevel(6));
    }

    [Fact]
    public void Simplify_DropsCollinearDetailButKeepsPolygonShape()
    {
        // A square edge with four collinear intermediate vertices: RDP removes them
        // while the ring still covers the same area.
        var polygon = new Polygon(
        [
            new LinearRing(
            [
                new Position(0, 0),
                new Position(0.25, 0),
                new Position(0.5, 0),
                new Position(0.75, 0),
                new Position(1, 0),
                new Position(1, 1),
                new Position(0, 1),
                new Position(0, 0),
            ],
            null)
        ],
        null);

        var simplified = Assert.IsType<Polygon>(
            AdminBoundaryGeometrySimplifier.Simplify(polygon, adminLevel: 4));

        var ring = Assert.Single(simplified.Coordinates);
        Assert.Equal(5, ring.Coordinates.Count());
    }
}
