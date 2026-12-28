using System.Text.Json;
using Stigar.Core.Services.Postgres.Admin;
using Xunit;

namespace Stigar.Core.Tests.Postgres;

[Collection(PostgisCollection.Name)]
public sealed class PerfReportRepositoryTests(PostgisFixture fixture)
{
    [SkippableFact]
    public async Task InsertAndReadRecent_RoundTripsPayload()
    {
        await fixture.ResetAsync();
        var repository = new PerfReportRepository(fixture.DataSource);
        var startedAt = new DateTime(2026, 12, 28, 10, 0, 0, DateTimeKind.Utc);
        var endedAt = startedAt.AddSeconds(30);

        var id = await repository.InsertAsync(new PerfReportInsert(
            "session-1",
            "1.2.3",
            startedAt,
            endedAt,
            """{"sessionId":"session-1","buckets":[{"mapRenders":10}]}"""));

        Assert.True(id > 0);

        var reports = await repository.GetRecentAsync(10, "session-1");
        var report = Assert.Single(reports);
        Assert.Equal(id, report.Id);
        Assert.Equal("session-1", report.SessionId);
        Assert.Equal("1.2.3", report.AppVersion);
        Assert.Equal(startedAt, report.StartedAtUtc);
        Assert.Equal(endedAt, report.EndedAtUtc);
        using var payload = JsonDocument.Parse(report.PayloadJson);
        Assert.Equal("session-1", payload.RootElement.GetProperty("sessionId").GetString());
        Assert.Equal(
            10,
            payload.RootElement.GetProperty("buckets")[0].GetProperty("mapRenders").GetInt32());

        var deleted = await repository.DeleteAllAsync();
        Assert.Equal(1, deleted);
        Assert.Empty(await repository.GetRecentAsync(10, null));
    }

    [SkippableFact]
    public async Task GetRecent_AppliesSessionFilterAndLimit()
    {
        await fixture.ResetAsync();
        var repository = new PerfReportRepository(fixture.DataSource);
        await repository.InsertAsync(new PerfReportInsert("session-a", null, null, null, "{}"));
        await repository.InsertAsync(new PerfReportInsert("session-b", null, null, null, "{}"));

        Assert.Equal(2, (await repository.GetRecentAsync(10, null)).Count);
        Assert.Equal("session-b", Assert.Single(await repository.GetRecentAsync(10, "session-b")).SessionId);
        Assert.Single(await repository.GetRecentAsync(1, null));
    }
}
