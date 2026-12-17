/**
 * Shared, atomic rate limiting for Vercel serverless endpoints.
 *
 * Production deployments require UPSTASH_REDIS_REST_URL and
 * UPSTASH_REDIS_REST_TOKEN. Local development can run without Redis unless
 * RATE_LIMIT_REQUIRED=true is explicitly set.
 */
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';

const SCRIPT = [
    "local count = redis.call('INCR', KEYS[1])",
    "if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end",
    "local ttl = redis.call('PTTL', KEYS[1])",
    'return {count, ttl}',
].join('\n');

function getClientIp(req) {
    const value = req && req.headers && req.headers['x-real-ip'];
    const ip = Array.isArray(value) ? value[0] : value;
    const normalized = String(ip || '').trim();
    return isIP(normalized) ? normalized : '';
}

function makeKey(bucket, ip) {
    const digest = createHash('sha256').update(ip).digest('hex');
    return 'lusy:rate:' + String(bucket)
        .replace(/[^a-z0-9:_-]/gi, '')
        .slice(0, 48) + ':' + digest;
}

function isRateLimitRequired(env = process.env) {
    return (
        String(env.RATE_LIMIT_REQUIRED || '').toLowerCase() === 'true' ||
        String(env.VERCEL_ENV || '').toLowerCase() === 'production' ||
        String(env.NODE_ENV || '').toLowerCase() === 'production'
    );
}

async function applyRateLimit(req, res, options = {}) {
    const url = String(process.env.UPSTASH_REDIS_REST_URL || '')
        .trim()
        .replace(/\/$/, '');
    const token = String(process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
    const required = isRateLimitRequired();

    // Never run a production endpoint without its shared atomic limiter.
    if (!url && !token) {
        if (!required) return true;
        res.setHeader('Cache-Control', 'no-store');
        res.status(503).json({ error: 'Rate limiting is not configured.' });
        return false;
    }
    if (!url || !token || !/^https:\/\//i.test(url)) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(503).json({ error: 'Rate limiting is unavailable.' });
        return false;
    }

    const ip = getClientIp(req);
    if (!ip) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(503).json({ error: 'A trusted client address is unavailable.' });
        return false;
    }

    const limit = Math.max(1, Math.floor(Number(options.limit) || 30));
    const windowMs = Math.max(1000, Math.floor(Number(options.windowMs) || 60000));
    const key = makeKey(options.bucket || 'api', ip);

    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                Authorization: 'Bearer ' + token,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(['EVAL', SCRIPT, '1', key, String(windowMs)]),
            signal: AbortSignal.timeout(3000),
            redirect: 'error',
        });
        if (!response.ok) throw new Error('rate limit store request failed');
        const payload = await response.json();
        const result = payload && payload.result;
        if (!Array.isArray(result) || !Number.isFinite(Number(result[0]))) {
            throw new Error('invalid rate limit store response');
        }

        const count = Number(result[0]);
        const ttl = Math.max(1, Number(result[1]) || windowMs);
        res.setHeader('RateLimit-Limit', String(limit));
        res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - count)));
        res.setHeader('RateLimit-Reset', String(Math.ceil(Date.now() / 1000 + ttl / 1000)));
        if (count > limit) {
            res.setHeader('Retry-After', String(Math.ceil(ttl / 1000)));
            res.setHeader('Cache-Control', 'no-store');
            res.status(429).json({ error: 'Too many requests. Please try again later.' });
            return false;
        }
        return true;
    } catch (_) {
        // Never silently disable an enabled limiter: Redis outages fail closed.
        res.setHeader('Cache-Control', 'no-store');
        res.status(503).json({ error: 'Request protection is temporarily unavailable.' });
        return false;
    }
}

export { SCRIPT, getClientIp, makeKey, isRateLimitRequired, applyRateLimit };
