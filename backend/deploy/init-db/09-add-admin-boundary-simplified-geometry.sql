-- Idempotent migration: backfill geom_simplified for admin boundaries stored before
-- tile reads started serving simplified geometry. migrate.sh applies this to existing
-- databases, and the docker-entrypoint-initdb.d mount applies it on fresh installs too.
-- Epsilons match AdminBoundaryGeometrySimplifier: national borders are simplified at
-- ~1 km (0.01°) and regions at ~500 m (0.005°). Full geom is untouched; invalid
-- geometries keep a NULL simplified column so tile reads fall back to the full geometry.
-- Backfill uses PostGIS ST_SimplifyPreserveTopology to stay valid on arbitrary stored
-- polygons; new writes use the in-process RDP simplifier, so shapes may differ slightly
-- between backfilled and re-ingested rows.
ALTER TABLE admin_boundaries ADD COLUMN IF NOT EXISTS geom_simplified GEOMETRY(Geometry, 4326);

UPDATE admin_boundaries
SET geom_simplified = ST_SimplifyPreserveTopology(
        geom,
        CASE WHEN admin_level = 2 THEN 0.01 ELSE 0.005 END)
WHERE geom_simplified IS NULL
  AND ST_IsValid(geom);
