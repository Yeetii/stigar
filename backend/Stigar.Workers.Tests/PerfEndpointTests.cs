using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Stigar.Api.Endpoints.Perf;
using Stigar.Core.Services.Postgres.Admin;

namespace Stigar.Workers.Tests;

public class PerfEndpointTests
{
    private const string AdminKey = "test-admin-key";

    [Theory]
    [InlineData("")]
    [InlineData("{not-json")]
    [InlineData("[]")]
    [InlineData("{}")]
    [InlineData("""{"sessionId":"s"}""")]
    [InlineData("""{"sessionId":"s","buckets":[]}""")]
    [InlineData("""{"sessionId":"   ","buckets":[{}]}""")]
    public async Task PostPerfReport_RejectsInvalidPayloads(string body)
    {
        var repository = new Mock<IPerfReportRepository>();
        var result = await CreatePostEndpoint(repository).Handle(CreateContext(body), CancellationToken.None);

        Assert.Equal(StatusCodes.Status400BadRequest, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
        repository.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task PostPerfReport_RejectsTooLongSessionId()
    {
        var repository = new Mock<IPerfReportRepository>();
        var body = $$"""{"sessionId":"{{new string('a', 129)}}","buckets":[{}]}""";

        var result = await CreatePostEndpoint(repository).Handle(CreateContext(body), CancellationToken.None);

        Assert.Equal(StatusCodes.Status400BadRequest, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
        repository.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task PostPerfReport_RejectsTooManyBuckets()
    {
        var repository = new Mock<IPerfReportRepository>();
        var buckets = string.Join(",", Enumerable.Repeat("{}", 501));
        var body = $$"""{"sessionId":"s","buckets":[{{buckets}}]}""";

        var result = await CreatePostEndpoint(repository).Handle(CreateContext(body), CancellationToken.None);

        Assert.Equal(StatusCodes.Status400BadRequest, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
        repository.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task PostPerfReport_RejectsBodiesOverBodyLimit()
    {
        var repository = new Mock<IPerfReportRepository>();
        var endpoint = CreatePostEndpoint(repository);

        const int maxBodyBytes = 512 * 1024;
        var declaredTooLarge = new DefaultHttpContext();
        declaredTooLarge.Request.ContentLength = maxBodyBytes + 1;
        declaredTooLarge.Request.Body = new MemoryStream();
        var declaredResult = await endpoint.Handle(declaredTooLarge, CancellationToken.None);
        Assert.Equal(StatusCodes.Status413PayloadTooLarge, Assert.IsAssignableFrom<IStatusCodeHttpResult>(declaredResult).StatusCode);

        var streamedTooLarge = new DefaultHttpContext();
        streamedTooLarge.Request.Body = new MemoryStream(Encoding.UTF8.GetBytes(new string('x', maxBodyBytes + 1)));
        var streamedResult = await endpoint.Handle(streamedTooLarge, CancellationToken.None);
        Assert.Equal(StatusCodes.Status413PayloadTooLarge, Assert.IsAssignableFrom<IStatusCodeHttpResult>(streamedResult).StatusCode);
        repository.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task PostPerfReport_ValidReport_InsertsAndReturnsId()
    {
        var repository = new Mock<IPerfReportRepository>();
        repository
            .Setup(r => r.InsertAsync(It.IsAny<PerfReportInsert>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(42);
        var body = """
            {
              "schemaVersion": 1,
              "sessionId": "session-1",
              "appVersion": "1.2.3",
              "startedAt": "2026-12-28T10:00:00Z",
              "endedAt": "2026-12-28T10:00:05Z",
              "buckets": [{"start":"2026-12-28T10:00:00Z","durationMs":5000}]
            }
            """;

        var result = await CreatePostEndpoint(repository).Handle(CreateContext(body), CancellationToken.None);

        var ok = Assert.IsType<Ok<PostPerfReportResponse>>(result);
        Assert.Equal(42, ok.Value?.Id);
        repository.Verify(
            r => r.InsertAsync(
                It.Is<PerfReportInsert>(insert =>
                    insert.SessionId == "session-1"
                    && insert.AppVersion == "1.2.3"
                    && insert.StartedAtUtc == new DateTime(2026, 12, 28, 10, 0, 0, DateTimeKind.Utc)
                    && insert.EndedAtUtc == new DateTime(2026, 12, 28, 10, 0, 5, DateTimeKind.Utc)
                    && insert.PayloadJson.Contains("session-1")),
                It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Fact]
    public async Task GetPerfReports_WithAdminKey_ReturnsRepositoryRows()
    {
        var repository = new Mock<IPerfReportRepository>();
        repository
            .Setup(r => r.GetRecentAsync(5, "session-1", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new[]
            {
                new PerfReportRecord(
                    7,
                    "session-1",
                    "1.2.3",
                    null,
                    null,
                    new DateTime(2026, 12, 28, 10, 0, 0, DateTimeKind.Utc),
                    """{"sessionId":"session-1","buckets":[]}"""),
            });
        var endpoint = new GetPerfReports(repository.Object, CreateConfiguration());
        var context = new DefaultHttpContext();
        context.Request.Headers["x-admin-key"] = AdminKey;
        context.Request.QueryString = new QueryString("?limit=5&sessionId=session-1");

        var result = await endpoint.Handle(context);

        var ok = Assert.IsType<Ok<PerfReportsResponse>>(result);
        var report = Assert.Single(ok.Value!.Reports);
        Assert.Equal(7, report.Id);
        Assert.Equal("session-1", report.SessionId);
        Assert.Equal("session-1", report.Payload.GetProperty("sessionId").GetString());
    }

    [Fact]
    public async Task DeletePerfReports_WithAdminKey_DeletesAll()
    {
        var repository = new Mock<IPerfReportRepository>();
        repository.Setup(r => r.DeleteAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync(3);
        var endpoint = new DeletePerfReports(repository.Object, CreateConfiguration());
        var context = new DefaultHttpContext();
        context.Request.Headers["x-admin-key"] = AdminKey;

        var result = await endpoint.Handle(context);

        var ok = Assert.IsType<Ok<DeletePerfReportsResponse>>(result);
        Assert.Equal(3, ok.Value?.Deleted);
        repository.Verify(r => r.DeleteAllAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    private static PostPerfReport CreatePostEndpoint(Mock<IPerfReportRepository> repository) =>
        new(repository.Object, NullLogger<PostPerfReport>.Instance);

    private static DefaultHttpContext CreateContext(string body)
    {
        var context = new DefaultHttpContext();
        context.Request.Body = new MemoryStream(Encoding.UTF8.GetBytes(body));
        return context;
    }

    private static IConfiguration CreateConfiguration() =>
        new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["AdminApiKey"] = AdminKey,
            })
            .Build();
}
