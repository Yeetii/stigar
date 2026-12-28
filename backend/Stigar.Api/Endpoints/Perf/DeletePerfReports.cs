using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Stigar.Api.Http;
using Stigar.Core.Services.Postgres.Admin;

namespace Stigar.Api.Endpoints.Perf;

public record DeletePerfReportsResponse(int Deleted);

public class DeletePerfReports(
    IPerfReportRepository reports,
    IConfiguration configuration)
{
    public static RouteHandlerBuilder Map(IEndpointRouteBuilder app) =>
        app.MapDelete("/api/manage/perf/reports",
            (HttpContext context, [FromServices] DeletePerfReports endpoint) => endpoint.Handle(context));

    public async Task<IResult> Handle(HttpContext context)
    {
        if (!context.IsAdminAuthorized(configuration))
            return TypedResults.Unauthorized();

        var deleted = await reports.DeleteAllAsync(context.RequestAborted);
        return TypedResults.Ok(new DeletePerfReportsResponse(deleted));
    }
}
