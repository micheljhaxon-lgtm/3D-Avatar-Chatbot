/**
 * Vercel Edge Avatar Proxy (bounded binary passthrough).
 *
 * Proxies avatar model downloads from approved CDN hosts while enforcing
 * redirect, timeout, and response-size limits.
 */
export const config = { runtime: 'edge' };

const ALLOWED_HOSTS = [
    'api.avaturn.me',
    'cdn.avaturn.me',
    'raw.githubusercontent.com',
    'github.com',
    'hub.vroid.com',
    'api.sketchfab.com',
    'media.sketchfab.com',
    'arweave.net',
    'gateway.irys.xyz',
    'cdn.discordapp.com',
    'pub-c8f0641365ad47e5b3e1c85c39874909.r2.dev',
    'r2.dev',
    'avatars.yourfriend.online',
    's3.amazonaws.com',
    'amazonaws.com',
    'cloudfront.net',
];

const MAX_AVATAR_BYTES = 50 * 1024 * 1024;
const AVATAR_TIMEOUT_MS = 30000;

function isAllowedHost(urlStr) {
    try {
        const u = new URL(urlStr);
        return (
            u.protocol === 'https:' &&
            !u.username &&
            !u.password &&
            ALLOWED_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))
        );
    } catch {
        return false;
    }
}

async function readLimitedArrayBuffer(response, maxBytes = MAX_AVATAR_BYTES) {
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
        const error = new Error('Avatar response exceeds the 50 MB limit.');
        error.code = 'AVATAR_TOO_LARGE';
        throw error;
    }
    if (!response.body || typeof response.body.getReader !== 'function') {
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength > maxBytes) {
            const error = new Error('Avatar response exceeds the 50 MB limit.');
            error.code = 'AVATAR_TOO_LARGE';
            throw error;
        }
        return bytes;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            const error = new Error('Avatar response exceeds the 50 MB limit.');
            error.code = 'AVATAR_TOO_LARGE';
            throw error;
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes.buffer;
}

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'X-Content-Type-Options': 'nosniff',
};

export default async function handler(req) {
    if (req.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (req.method !== 'GET') {
        return Response.json({ error: 'Method Not Allowed' }, { status: 405, headers: CORS_HEADERS });
    }

    const { searchParams } = new URL(req.url);
    const targetUrl = searchParams.get('url');

    if (!targetUrl) {
        return Response.json({ error: 'Missing "url" query parameter.' }, { status: 400, headers: CORS_HEADERS });
    }
    if (!isAllowedHost(targetUrl)) {
        return Response.json({ error: 'Host not in avatar proxy allowlist.' }, { status: 403, headers: CORS_HEADERS });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AVATAR_TIMEOUT_MS);
    try {
        const upstream = await fetch(targetUrl, {
            signal: controller.signal,
            redirect: 'manual',
        });
        if (upstream.status >= 300 && upstream.status < 400) {
            clearTimeout(timer);
            return Response.json(
                { error: 'Avatar redirect blocked because the destination was not revalidated.', code: 'AVATAR_REDIRECT_BLOCKED' },
                { status: 502, headers: CORS_HEADERS }
            );
        }
        if (!upstream.ok) {
            clearTimeout(timer);
            return Response.json(
                { error: `Avatar upstream returned ${upstream.status}.` },
                { status: upstream.status, headers: CORS_HEADERS }
            );
        }

        const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
        const bytes = await readLimitedArrayBuffer(upstream);
        clearTimeout(timer);
        return new Response(bytes, {
            status: 200,
            headers: {
                ...CORS_HEADERS,
                'Content-Type': contentType,
                'Content-Length': String(bytes.byteLength),
                'Cache-Control': 'public, max-age=86400',
            },
        });
    } catch (err) {
        clearTimeout(timer);
        if (err && err.code === 'AVATAR_TOO_LARGE') {
            return Response.json({ error: err.message, code: err.code }, { status: 413, headers: CORS_HEADERS });
        }
        if (err && err.name === 'AbortError') {
            return Response.json(
                { error: 'Avatar download timed out.', code: 'AVATAR_TIMEOUT' },
                { status: 504, headers: CORS_HEADERS }
            );
        }
        console.error('[api/avatar-proxy] error:', err);
        return Response.json({ error: 'Avatar download failed.' }, { status: 502, headers: CORS_HEADERS });
    }
}

export { isAllowedHost, readLimitedArrayBuffer, MAX_AVATAR_BYTES, AVATAR_TIMEOUT_MS };
