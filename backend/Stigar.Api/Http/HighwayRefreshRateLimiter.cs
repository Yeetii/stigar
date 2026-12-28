using System.Globalization;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;

namespace Stigar.Api.Http;

public readonly record struct HighwayRefreshRateLimitDecision(bool Allowed, TimeSpan RetryAfter);

/// <summary>
/// Per-user and per-IP fixed-window limiter for the public highway refresh action.
/// Highway refresh rebuilds canonical shards from Overpass, so each request can take
/// seconds; the limits are intentionally tight. State is process-local: the API runs
/// as a single container, so the in-memory windows are the shared gate.
/// </summary>
public sealed class HighwayRefreshRateLimiter
{
    public const string UserLimitKey = "HighwayRefresh:UserLimit";
    public const string UserWindowSecondsKey = "HighwayRefresh:UserWindowSeconds";
    public const string IpLimitKey = "HighwayRefresh:IpLimit";
    public const string IpWindowSecondsKey = "HighwayRefresh:IpWindowSeconds";

    public const int DefaultUserLimit = 3;
    public const int DefaultUserWindowSeconds = 300;
    public const int DefaultIpLimit = 6;
    public const int DefaultIpWindowSeconds = 300;

    private const int MaxTrackedWindows = 20_000;

    private readonly int _userLimit;
    private readonly TimeSpan _userWindow;
    private readonly int _ipLimit;
    private readonly TimeSpan _ipWindow;
    private readonly TimeProvider _timeProvider;
    private readonly object _gate = new();
    private readonly Dictionary<string, WindowState> _windows = new(StringComparer.Ordinal);
    private DateTimeOffset _lastCleanup = DateTimeOffset.MinValue;

    public HighwayRefreshRateLimiter(
        IConfiguration configuration,
        TimeProvider? timeProvider = null)
    {
        _userLimit = ReadPositive(configuration, UserLimitKey, DefaultUserLimit);
        _userWindow = TimeSpan.FromSeconds(ReadPositive(configuration, UserWindowSecondsKey, DefaultUserWindowSeconds));
        _ipLimit = ReadPositive(configuration, IpLimitKey, DefaultIpLimit);
        _ipWindow = TimeSpan.FromSeconds(ReadPositive(configuration, IpWindowSecondsKey, DefaultIpWindowSeconds));
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public HighwayRefreshRateLimitDecision TryAcquire(string userId, string? clientIp, out TimeSpan retryAfter)
    {
        var now = _timeProvider.GetUtcNow();
        var userKey = $"user:{userId}";
        var ipKey = clientIp is { Length: > 0 } ? $"ip:{clientIp}" : null;

        lock (_gate)
        {
            CleanupExpiredIfNeeded(now);

            var userRetry = GetRetryAfter(userKey, _userLimit, _userWindow, now);
            var ipRetry = ipKey is null ? TimeSpan.Zero : GetRetryAfter(ipKey, _ipLimit, _ipWindow, now);
            if (userRetry > TimeSpan.Zero || ipRetry > TimeSpan.Zero)
            {
                retryAfter = userRetry > ipRetry ? userRetry : ipRetry;
                return new HighwayRefreshRateLimitDecision(false, retryAfter);
            }

            Increment(userKey, _userWindow, now);
            if (ipKey is not null)
                Increment(ipKey, _ipWindow, now);

            retryAfter = TimeSpan.Zero;
            return new HighwayRefreshRateLimitDecision(true, retryAfter);
        }
    }

    private TimeSpan GetRetryAfter(string key, int limit, TimeSpan window, DateTimeOffset now)
    {
        if (!_windows.TryGetValue(key, out var state))
            return TimeSpan.Zero;

        var elapsed = now - state.WindowStart;
        if (elapsed >= window)
            return TimeSpan.Zero;

        if (state.Count < limit)
            return TimeSpan.Zero;

        var remaining = window - elapsed;
        return remaining > TimeSpan.Zero ? remaining : TimeSpan.Zero;
    }

    private void Increment(string key, TimeSpan window, DateTimeOffset now)
    {
        if (_windows.TryGetValue(key, out var state) && now - state.WindowStart < window)
        {
            state.Count++;
            _windows[key] = state;
            return;
        }

        _windows[key] = new WindowState(now, 1);
    }

    private void CleanupExpiredIfNeeded(DateTimeOffset now)
    {
        if (_windows.Count < MaxTrackedWindows || now - _lastCleanup < TimeSpan.FromMinutes(1))
            return;

        _lastCleanup = now;
        var expiredKeys = _windows
            .Where(entry => now - entry.Value.WindowStart >= _ipWindow && now - entry.Value.WindowStart >= _userWindow)
            .Select(entry => entry.Key)
            .ToList();
        foreach (var key in expiredKeys)
            _windows.Remove(key);
    }

    private static int ReadPositive(IConfiguration configuration, string key, int defaultValue)
    {
        var configured = configuration.GetValue<int?>(key);
        return configured is > 0 ? configured.Value : defaultValue;
    }

    private struct WindowState(DateTimeOffset windowStart, int count)
    {
        public DateTimeOffset WindowStart { get; } = windowStart;
        public int Count { get; set; } = count;
    }
}

public static class HighwayRefreshClientIp
{
    public const string ForwardedForHeader = "X-Forwarded-For";

    /// <summary>
    /// Resolves the end-user IP for rate limiting. Tailscale Funnel injects the visitor IP in
    /// <c>X-Forwarded-For</c> and strips spoofed copies. The proxy reaches the API from
    /// loopback, or from the Docker bridge gateway when the API is port-published on the
    /// host loopback interface, so loopback and private-network peers are trusted. A header
    /// from any other peer is ignored so a direct client cannot rotate its key.
    /// </summary>
    public static string? Resolve(HttpContext context)
    {
        var remote = context.Connection.RemoteIpAddress;
        var trustedProxy = IsTrustedProxy(remote);
        var forwarded = context.Request.Headers[ForwardedForHeader].ToString();

        if (trustedProxy && !string.IsNullOrWhiteSpace(forwarded))
        {
            var first = forwarded.Split(',', 2, StringSplitOptions.TrimEntries)[0];
            if (!string.IsNullOrWhiteSpace(first))
                return first;
        }

        return remote?.ToString();
    }

    private static bool IsTrustedProxy(System.Net.IPAddress? remote)
    {
        if (remote is null)
            return true;

        var address = remote.IsIPv4MappedToIPv6 ? remote.MapToIPv4() : remote;
        if (System.Net.IPAddress.IsLoopback(address))
            return true;

        var bytes = address.GetAddressBytes();
        if (address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork)
        {
            return bytes[0] == 10
                || (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31)
                || (bytes[0] == 192 && bytes[1] == 168)
                || (bytes[0] == 100 && bytes[1] >= 64 && bytes[1] <= 127)
                || (bytes[0] == 169 && bytes[1] == 254);
        }

        if (address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6)
        {
            return address.IsIPv6LinkLocal || (bytes[0] & 0xFE) == 0xFC;
        }

        return false;
    }
}
