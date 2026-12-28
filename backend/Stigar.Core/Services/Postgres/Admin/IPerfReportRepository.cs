namespace Stigar.Core.Services.Postgres.Admin;

public sealed record PerfReportInsert(
    string SessionId,
    string? AppVersion,
    DateTime? StartedAtUtc,
    DateTime? EndedAtUtc,
    string PayloadJson);

public sealed record PerfReportRecord(
    long Id,
    string SessionId,
    string? AppVersion,
    DateTime? StartedAtUtc,
    DateTime? EndedAtUtc,
    DateTime ReceivedAtUtc,
    string PayloadJson);

/// <summary>Stores and reads mobile performance reports uploaded by the frontend.</summary>
public interface IPerfReportRepository
{
    Task<long> InsertAsync(PerfReportInsert report, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<PerfReportRecord>> GetRecentAsync(
        int limit,
        string? sessionId,
        CancellationToken cancellationToken = default);

    Task<int> DeleteAllAsync(CancellationToken cancellationToken = default);
}
