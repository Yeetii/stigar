using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Routing;
using Stigar.Api.Http;
using Stigar.Core.Services.Postgres;

namespace Stigar.Api.Endpoints;

public class PostLogout(ISessionRepository sessionsRepository)
{
    public static RouteHandlerBuilder Map(IEndpointRouteBuilder app) =>
        app.MapPost("/api/logout", (HttpContext context, [FromServices] PostLogout endpoint) => endpoint.Handle(context, context.RequestAborted));

    public async Task<IResult> Handle(HttpContext context, CancellationToken cancellationToken = default)
    {
        var sessionId = context.SessionId();
        if (!string.IsNullOrWhiteSpace(sessionId))
        {
            await sessionsRepository.Delete(sessionId, cancellationToken);
        }

        context.Response.Cookies.Delete("session", new CookieOptions
        {
            Secure = true,
            HttpOnly = false,
            SameSite = SameSiteMode.None,
            Path = "/",
        });
        return TypedResults.NoContent();
    }
}
