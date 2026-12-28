using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Stigar.Api.Http;
using Stigar.Core.Services.Postgres.Admin;

namespace Stigar.Api.Endpoints.Perf;

public record PerfReportResponse(
    long Id,
    string SessionId,
    string? AppVersion,
    DateTime? StartedAtUtc,
    DateTime? EndedAtUtc,
    DateTime ReceivedAtUtc,
    JsonElement Payload);

public record PerfReportsResponse(IReadOnlyList<PerfReportResponse> Reports);

public class GetPerfReports(
    IPerfReportRepository reports,
    IConfiguration configuration)
{
    public static RouteHandlerBuilder Map(IEndpointRouteBuilder app) =>
        app.MapGet("/api/manage/perf/reports",
            (HttpContext context, [FromServices] GetPerfReports endpoint) => endpoint.Handle(context));

    public async Task<IResult> Handle(HttpContext context)
    {
        if (!context.IsAdminAuthorized(configuration))
            return TypedResults.Unauthorized();

        var limitParam = context.Request.Query["limit"].ToString();
        var limit = int.TryParse(limitParam, out var parsedLimit) ? parsedLimit : 300;
        var sessionId = context.Request.Query["sessionId"].ToString();

        var rows = await reports.GetRecentAsync(limit, sessionId, context.RequestAborted);
        var result = rows
            .Select(row => new PerfReportResponse(
                row.Id,
                row.SessionId,
                row.AppVersion,
                row.StartedAtUtc,
                row.EndedAtUtc,
                row.ReceivedAtUtc,
                ParsePayload(row.PayloadJson)))
            .ToArray();

        return TypedResults.Ok(new PerfReportsResponse(result));
    }

    private static JsonElement ParsePayload(string payloadJson)
    {
        using var document = JsonDocument.Parse(payloadJson);
        return document.RootElement.Clone();
    }
}
