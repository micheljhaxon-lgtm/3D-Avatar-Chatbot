/**
 * Vercel Serverless Proxy (Production)
 *
 * Endpoint:
 *   POST /api/proxy
 * Body:
 *   { url, method, headers, body }
 *
 * Security:
 * - HTTPS only
 * - Allowlist upstream domains (prevents open relay)
 * - Supports PROXY_ALLOWLIST env var for additional domains
 *
 * Notes:
 * - Returns upstream status + upstream response body as text (passthrough)
 * - Copies only safe response headers (content-type)
 */

import { isAllowedUrl } from './_allowlist.js';

// Upstream request budget, in milliseconds.
//
// This MUST stay below the function's `maxDuration` in vercel.json (60s), so
// that a slow upstream produces our own JSON 504 — which the client can
// explain to the user — rather than Vercel killing the invocation and
// returning an opaque FUNCTION_INVOCATION_TIMEOUT page.
//
// 60s is also the Hobby-plan ceiling. OllaBridge Cloud relays chat
// completions to the user's own PC and waits up to 120s for it, so a very
// slow local model can still exceed this; the error body says so explicitly
// instead of failing silently.
const configuredTimeout = Number(process.env.PROXY_TIMEOUT_MS || 55000);
const UPSTREAM_TIMEOUT_MS = Number.isFinite(configuredTimeout)
    ? Math.min(55000, Math.max(1000, configuredTimeout))
    : 55000;
const MAX_REQUEST_BODY_BYTES = 10 * 1024 * 1024;
const MAX_UPSTREAM_RESPONSE_BYTES = 10 * 1024 * 1024;

function httpsOnly(url) {
    try {
        const parsed = new URL(String(url || ''));
        return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
    } catch (_) {
        return false;
    }
}

function isAllowedProxyMethod(method) {
    return ['GET', 'POST'].includes(String(method || 'POST').toUpperCase());
}

async function readLimitedText(response, maxBytes = MAX_UPSTREAM_RESPONSE_BYTES) {
    const declaredLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        throw new Error('Upstream response exceeds the proxy size limit.');
    }
    if (!response.body || typeof response.body.getReader !== 'function') return '';
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error('Upstream response exceeds the proxy size limit.');
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return new TextDecoder().decode(bytes);
}

function copySafeHeaders(upstreamHeaders) {
    const out = {};
    const ct = upstreamHeaders.get('content-type');
    if (ct) out['content-type'] = ct;
    return out;
}

// Remove hop-by-hop + unsafe headers from client to upstream
function sanitizeRequestHeaders(headersObj) {
    const unsafe = new Set([
        'host',
        'connection',
        'content-length',
        'transfer-encoding',
        'keep-alive',
        'proxy-authenticate',
        'proxy-authorization',
        'te',
        'trailer',
        'upgrade',
        'origin', // let upstream decide; don't forward browser origin
        'referer',
    ]);

    const out = {};
    const h = headersObj && typeof headersObj === 'object' ? headersObj : {};
    for (const [k, v] of Object.entries(h)) {
        const key = String(k || '').toLowerCase();
        if (!key || unsafe.has(key)) continue;
        out[k] = v;
    }
    return out;
}

export default async function handler(req, res) {
    // Keep legacy deployments working, but allow production owners to restrict
    // browser origins without changing code. Native Capacitor requests may omit Origin.
    const allowedOrigins = (process.env.PROXY_ALLOWED_ORIGINS || '')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);
    const requestOrigin = req.headers?.origin;
    if (allowedOrigins.length) {
        if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
            res.setHeader('Access-Control-Allow-Origin', requestOrigin);
            res.setHeader('Vary', 'Origin');
        }
    } else {
        res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
    res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type,Authorization,X-Requested-With,anthropic-version,x-api-key,Accept'
    );

    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

    try {
        const { url, method, headers, body } = req.body || {};

        if (!url || typeof url !== 'string') {
            return res.status(400).json({ error: 'Missing "url" in request body.' });
        }
        if (!httpsOnly(url)) {
            return res.status(400).json({ error: 'Only https:// URLs are allowed.' });
        }
        if (!isAllowedUrl(url)) {
            return res.status(403).json({ error: 'Target URL not in allowlist.' });
        }

        const m = String(method || 'POST').toUpperCase();
        if (!isAllowedProxyMethod(m)) {
            return res.status(405).json({ error: 'Proxy method not allowed.' });
        }

        // Build upstream request headers
        const upstreamHeadersObj = sanitizeRequestHeaders(headers);
        const upstreamHeaders = new Headers(upstreamHeadersObj);

        const hasBody = body !== undefined && body !== null;

        // If body exists and CT missing, set JSON by default
        if (hasBody && !upstreamHeaders.has('content-type')) {
            upstreamHeaders.set('content-type', 'application/json');
        }

        const upstreamBody = !hasBody ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
        if (upstreamBody && new TextEncoder().encode(upstreamBody).byteLength > MAX_REQUEST_BODY_BYTES) {
            return res.status(413).json({ error: 'Proxy request body exceeds the 10 MB limit.' });
        }
        if (m === 'GET' && hasBody) {
            return res.status(400).json({ error: 'GET proxy requests cannot include a body.' });
        }

        const ac = new AbortController();
        const started = Date.now();
        const timer = setTimeout(() => ac.abort(), UPSTREAM_TIMEOUT_MS);

        let upstream;
        try {
            upstream = await fetch(url, {
                method: m,
                headers: upstreamHeaders,
                body: upstreamBody,
                signal: ac.signal,
                // Do not follow redirects: the destination has not been checked
                // against the upstream allowlist and may receive sensitive headers.
                redirect: 'manual',
            });
        } catch (err) {
            clearTimeout(timer);
            if (err && err.name === 'AbortError') {
                const secs = Math.round((Date.now() - started) / 1000);
                console.error(`[api/proxy] upstream timeout after ${secs}s (${new URL(url).origin})`);
                return res.status(504).json({
                    error:
                        `Upstream did not respond within ${secs}s. If this is OllaBridge ` +
                        `Cloud with Device Pairing, your PC may be offline or the model is ` +
                        `still loading — check the connector and try a smaller model.`,
                    code: 'UPSTREAM_TIMEOUT',
                    url: new URL(url).origin,
                });
            }
            throw err;
        }
        if (upstream.status >= 300 && upstream.status < 400) {
            clearTimeout(timer);
            return res.status(502).json({
                error: 'Upstream redirect blocked because redirect targets are not allowlisted.',
                code: 'UPSTREAM_REDIRECT_BLOCKED',
            });
        }

        let text;
        try {
            text = await readLimitedText(upstream);
        } catch (readError) {
            clearTimeout(timer);
            if (readError && readError.name === 'AbortError') {
                const secs = Math.round((Date.now() - started) / 1000);
                return res.status(504).json({
                    error: `Upstream response body did not finish within ${secs}s.`,
                    code: 'UPSTREAM_TIMEOUT',
                    url: new URL(url).origin,
                });
            }
            return res.status(502).json({
                error: readError.message,
                code: 'UPSTREAM_RESPONSE_TOO_LARGE',
            });
        }
        clearTimeout(timer);

        res.status(upstream.status);

        // Copy safe response headers
        const safe = copySafeHeaders(upstream.headers);
        for (const [k, v] of Object.entries(safe)) res.setHeader(k, v);

        return res.send(text);
    } catch (err) {
        console.error('[api/proxy] error:', err);
        return res.status(500).json({ error: err?.message || String(err) });
    }
}

export { httpsOnly, isAllowedProxyMethod, readLimitedText };
