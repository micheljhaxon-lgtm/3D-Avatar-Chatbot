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
const MAX_AVATAR_REDIRECTS = 3;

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

async function fetchAllowedAvatar(targetUrl, signal) {
    let currentUrl = targetUrl;
    for (let redirects = 0; redirects <= MAX_AVATAR_REDIRECTS; redirects += 1) {
        const response = await fetch(currentUrl, { signal, redirect: 'manual' });
        if (response.status < 300 || response.status >= 400) return response;
        const location = response.headers.get('location');
        if (!location || redirects === MAX_AVATAR_REDIRECTS) {
            const error = new Error('Avatar redirect is missing a safe destination or exceeds the redirect limit.');
            error.code = 'AVATAR_REDIRECT_BLOCKED';
            throw error;
        }
        let nextUrl;
        try {
            nextUrl = new URL(location, currentUrl).href;
        } catch {
            const error = new Error('Avatar redirect destination is invalid.');
            error.code = 'AVATAR_REDIRECT_BLOCKED';
            throw error;
        }
        if (!isAllowedHost(nextUrl)) {
            const error = new Error('Avatar redirect destination is not allowlisted.');
            error.code = 'AVATAR_REDIRECT_BLOCKED';
            throw error;
        }
        currentUrl = nextUrl;
    }
    const error = new Error('Avatar redirect limit exceeded.');
    error.code = 'AVATAR_REDIRECT_BLOCKED';
    throw error;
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
        const upstream = await fetchAllowedAvatar(targetUrl, controller.signal);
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
        if (err && err.code === 'AVATAR_REDIRECT_BLOCKED') {
            return Response.json({ error: err.message, code: err.code }, { status: 502, headers: CORS_HEADERS });
        }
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

export {
    isAllowedHost,
    fetchAllowedAvatar,
    readLimitedArrayBuffer,
    MAX_AVATAR_BYTES,
    AVATAR_TIMEOUT_MS,
    MAX_AVATAR_REDIRECTS,
};
