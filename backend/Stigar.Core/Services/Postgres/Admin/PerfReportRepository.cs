using Npgsql;

namespace Stigar.Core.Services.Postgres.Admin;

public sealed class PerfReportRepository(NpgsqlDataSource dataSource) : IPerfReportRepository
{
    private const string InsertSql = """
        INSERT INTO perf_reports (session_id, app_version, started_at, ended_at, payload)
        VALUES (@session_id, @app_version, @started_at, @ended_at, @payload)
        RETURNING id
        """;

    private const string SelectSql = """
        SELECT id, session_id, app_version, started_at, ended_at, received_at, payload
        FROM perf_reports
        WHERE (@session_id IS NULL OR session_id = @session_id)
        ORDER BY received_at DESC, id DESC
        LIMIT @limit
        """;

    public async Task<long> InsertAsync(
        PerfReportInsert report,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(report);

        await using var command = dataSource.CreateCommand(InsertSql);
        command.Parameters.AddValue("session_id", report.SessionId);
        command.Parameters.AddValue("app_version", report.AppVersion);
        command.Parameters.AddValue(
            "started_at",
            report.StartedAtUtc is { } startedAt ? PostgresValueMapping.AsUtc(startedAt) : null);
        command.Parameters.AddValue(
            "ended_at",
            report.EndedAtUtc is { } endedAt ? PostgresValueMapping.AsUtc(endedAt) : null);
        command.Parameters.AddJsonb("payload", report.PayloadJson);
        return await command.ExecuteScalarAsync(cancellationToken) is long id ? id : 0L;
    }

    public async Task<IReadOnlyList<PerfReportRecord>> GetRecentAsync(
        int limit,
        string? sessionId,
        CancellationToken cancellationToken = default)
    {
        await using var command = dataSource.CreateCommand(SelectSql);
        command.Parameters.AddValue("session_id", string.IsNullOrWhiteSpace(sessionId) ? null : sessionId, NpgsqlTypes.NpgsqlDbType.Text);
        command.Parameters.AddValue("limit", Math.Clamp(limit, 1, 1000));
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var reports = new List<PerfReportRecord>();
        while (await reader.ReadAsync(cancellationToken))
        {
            reports.Add(new PerfReportRecord(
                reader.GetInt64(0),
                reader.GetString(1),
                reader.IsDBNull(2) ? null : reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetDateTime(3),
                reader.IsDBNull(4) ? null : reader.GetDateTime(4),
                reader.GetDateTime(5),
                reader.GetString(6)));
        }

        return reports;
    }

    public async Task<int> DeleteAllAsync(CancellationToken cancellationToken = default)
    {
        await using var command = dataSource.CreateCommand("DELETE FROM perf_reports");
        return await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
