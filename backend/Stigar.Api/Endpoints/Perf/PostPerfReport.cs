using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Logging;
using Stigar.Core.Services.Postgres.Admin;

namespace Stigar.Api.Endpoints.Perf;

public record PostPerfReportResponse(long Id);

/// <summary>
/// Ingests one flushed mobile performance report. The endpoint is intentionally
/// unauthenticated so the app can upload even when the user is not logged in; it is
/// write-only and only validated, bounded JSON payloads are accepted.
/// </summary>
public class PostPerfReport(
    IPerfReportRepository reports,
    ILogger<PostPerfReport> logger)
{
    private const int MaxBodyBytes = 512 * 1024;
    private const int MaxBucketsPerReport = 500;
    private const int MaxSessionIdLength = 128;
    private const int MaxAppVersionLength = 120;

    public static RouteHandlerBuilder Map(IEndpointRouteBuilder app) =>
        app.MapPost("/api/perf/reports",
            (HttpContext context, [FromServices] PostPerfReport endpoint) =>
                endpoint.Handle(context, context.RequestAborted));

    public async Task<IResult> Handle(HttpContext context, CancellationToken cancellationToken)
    {
        if (context.Request.ContentLength is > MaxBodyBytes)
            return TypedResults.StatusCode(StatusCodes.Status413PayloadTooLarge);

        var body = await ReadBodyAsync(context.Request, MaxBodyBytes, cancellationToken);
        if (body is null)
            return TypedResults.StatusCode(StatusCodes.Status413PayloadTooLarge);
        if (body.Length == 0)
            return TypedResults.BadRequest("Request body is required.");

        JsonDocument document;
        try
        {
            document = JsonDocument.Parse(body);
        }
        catch (JsonException)
        {
            return TypedResults.BadRequest("Invalid JSON body.");
        }

        using (document)
        {
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
                return TypedResults.BadRequest("JSON body must be an object.");

            var sessionId = ReadString(root, "sessionId")?.Trim();
            if (string.IsNullOrEmpty(sessionId))
                return TypedResults.BadRequest("Missing required field: sessionId.");
            if (sessionId.Length > MaxSessionIdLength)
                return TypedResults.BadRequest($"sessionId must be at most {MaxSessionIdLength} characters.");

            if (!root.TryGetProperty("buckets", out var buckets)
                || buckets.ValueKind != JsonValueKind.Array)
                return TypedResults.BadRequest("Missing required field: buckets.");

            var bucketCount = buckets.GetArrayLength();
            if (bucketCount == 0)
                return TypedResults.BadRequest("buckets must contain at least one bucket.");
            if (bucketCount > MaxBucketsPerReport)
                return TypedResults.BadRequest($"buckets must contain at most {MaxBucketsPerReport} entries.");

            var appVersion = ReadString(root, "appVersion")?.Trim();
            if (appVersion is { Length: > MaxAppVersionLength })
                appVersion = appVersion[..MaxAppVersionLength];

            var insert = new PerfReportInsert(
                sessionId,
                appVersion,
                ReadTimestamp(root, "startedAt"),
                ReadTimestamp(root, "endedAt"),
                root.GetRawText());

            var id = await reports.InsertAsync(insert, cancellationToken);
            logger.LogInformation(
                "Stored mobile perf report {ReportId} for session {SessionId} ({BucketCount} buckets, {Bytes} bytes)",
                id,
                sessionId,
                bucketCount,
                body.Length);

            return TypedResults.Ok(new PostPerfReportResponse(id));
        }
    }

    private static async Task<byte[]?> ReadBodyAsync(
        HttpRequest request,
        int maxBytes,
        CancellationToken cancellationToken)
    {
        using var buffer = new MemoryStream();
        var chunk = new byte[16 * 1024];
        while (true)
        {
            var read = await request.Body.ReadAsync(chunk, cancellationToken);
            if (read == 0)
                break;
            if (buffer.Length + read > maxBytes)
                return null;
            buffer.Write(chunk, 0, read);
        }

        return buffer.ToArray();
    }

    private static string? ReadString(JsonElement root, string name) =>
        root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;

    private static DateTime? ReadTimestamp(JsonElement root, string name)
    {
        var raw = ReadString(root, name);
        if (string.IsNullOrWhiteSpace(raw))
            return null;

        return DateTimeOffset.TryParse(
            raw,
            CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal,
            out var parsed)
            ? parsed.UtcDateTime
            : null;
    }
}
