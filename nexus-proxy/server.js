/**
 * Nexus Proxy Server (Production-ready)
 *
 * What it does:
 * - Serves the static frontend (repo root) on the same origin
 * - Provides POST /proxy and POST /api/proxy to relay requests to AI providers (fixes browser CORS)
 *
 * Run:
 *   node nexus-proxy/server.js
 *
 * Env:
 *   PORT=8080                      (default: 8080; auto-fallback to next ports if busy)
 *   NEXUS_ALLOWED_ORIGINS=...       (optional comma list; if unset allows same-origin/no-origin)
 *
 * Security:
 * - HTTPS-only upstream + allowlist to avoid becoming an open proxy.
 */

import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { isAllowedUrl as isAllowedRemoteUrl, sanitizeProxyHeaders } from '../api/_allowlist.js';
// YouTube helpers (additive). NON-DESTRUCTIVE: delete this import, the mountYouTubeRoutes
// call below, and nexus-proxy/youtube-routes.js to remove.
import { mountYouTubeRoutes } from './youtube-routes.cjs';

const app = express();

// -----------------------------
// Paths (ESM-safe __dirname)
// -----------------------------
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Repo root = one level above nexus-proxy/
const REPO_ROOT = path.resolve(__dirname, '..');

// -----------------------------
// Config
// -----------------------------
const BASE_PORT = Number(process.env.PORT || 8080);
// Keep this development proxy private by default; override only deliberately.
const HOST = process.env.HOST || '127.0.0.1';

// Optional strict frontend origins
const allowedOriginsEnv = (process.env.NEXUS_ALLOWED_ORIGINS || '').trim();
const allowedOrigins = allowedOriginsEnv
    ? allowedOriginsEnv
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
    : null;

// Upstream allowlist (prevents open relay).
// Shared with the Vercel function in api/proxy.js so the two can't drift.
// Imported at the top of the file — plain ESM, same as everything else here.

// Upstream request budget. OllaBridge Cloud relays chat completions to the
// user's own PC and waits up to RELAY_TIMEOUT_SECONDS (120s) for it, so a
// shorter budget here would abort a request the gateway is still serving.
const configuredUpstreamTimeout = Number(process.env.PROXY_TIMEOUT_MS || 120000);
const UPSTREAM_TIMEOUT_MS = Number.isFinite(configuredUpstreamTimeout)
    ? Math.min(120000, Math.max(1000, configuredUpstreamTimeout))
    : 120000;

// -----------------------------
// Middleware
// -----------------------------
app.use(express.json({ limit: '10mb' }));

app.use(
    cors({
        origin: (origin, cb) => {
            // Same-origin requests often have no Origin header
            if (!origin) return cb(null, true);

            // Without an explicit allowlist, deny browser CORS requests.
            // Same-origin browser requests do not need CORS, and Capacitor/native
            // requests commonly omit Origin (handled above).
            if (!allowedOrigins) return cb(null, false);

            return allowedOrigins.includes(origin)
                ? cb(null, true)
                : cb(new Error(`CORS blocked by proxy: origin not allowed: ${origin}`), false);
        },
        methods: ['GET', 'POST', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'anthropic-version', 'anthropic-beta'],
        maxAge: 600,
    })
);

// Preflight: always succeed quickly
app.options('*', (req, res) => res.sendStatus(204));

// Serve static frontend (repo root)
app.use(express.static(REPO_ROOT, { extensions: ['html'] }));

// -----------------------------
// Helpers
// -----------------------------
function isAllowedUrl(url) {
    // Remote hosts go through the shared policy; LAN hosts are an extra
    // allowance that exists only in local dev (reach OllaBridge, HomePilot or
    // Ollama on your own network) and must never leak into production.
    if (isAllowedRemoteUrl(url)) return true;
    if (isLocalNetworkUrl(String(url || ''))) return true;
    return false;
}

function isLocalNetworkUrl(url) {
    try {
        const host = new URL(url).hostname.toLowerCase();
        if (host === 'localhost') return true;

        // Accept only valid IPv4 literals in private/loopback ranges.
        // Prefix checks also match attacker-controlled DNS names such as
        // 10.attacker.example, which must never be treated as LAN targets.
        const octets = host.split('.');
        if (octets.length !== 4 || octets.some((part) => !/^\\d{1,3}$/.test(part))) return false;
        const numbers = octets.map(Number);
        if (numbers.some((part) => part < 0 || part > 255)) return false;

        const [a, b] = numbers;
        return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
    } catch {
        return false;
    }
}

function httpsOnly(url) {
    try {
        const parsed = new URL(String(url || ''));
        if (parsed.username || parsed.password) return false;
        // Allow HTTP only for local network services (OllaBridge, Ollama, HomePilot).
        if (isLocalNetworkUrl(parsed.href)) return true;
        return parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

function isAllowedProxyMethod(method) {
    return ['GET', 'POST'].includes(String(method || 'POST').toUpperCase());
}

const MAX_UPSTREAM_RESPONSE_BYTES = 10 * 1024 * 1024;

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

// Pass through only safe headers (but keep content-type)
function copySafeHeaders(upstreamHeaders) {
    const out = {};
    const ct = upstreamHeaders.get('content-type');
    if (ct) out['content-type'] = ct;

    // Optional: pass through rate-limit headers if you want them on the frontend.
    const rl = upstreamHeaders.get('x-ratelimit-remaining');
    if (rl) out['x-ratelimit-remaining'] = rl;

    return out;
}

// -----------------------------
// Health
// -----------------------------
app.get('/health', (req, res) => {
    res.json({ ok: true, service: 'nexus-proxy', port: app.get('port') });
});

// -----------------------------
// Avatar Proxy (binary passthrough for CORS-blocked avatar CDNs)
// GET /api/avatar-proxy?url=https://models.readyplayer.me/...
// -----------------------------
const AVATAR_PROXY_HOSTS = [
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
    'vrm-avatar-catalog.cloud-data.workers.dev',
    'homepilotai.github.io',
    's3.amazonaws.com',
    'amazonaws.com',
];

function isAllowedAvatarHost(urlStr) {
    try {
        const u = new URL(urlStr);
        return (
            u.protocol === 'https:' &&
            !u.username &&
            !u.password &&
            AVATAR_PROXY_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))
        );
    } catch {
        return false;
    }
}

const MAX_AVATAR_BYTES = 50 * 1024 * 1024;
const AVATAR_TIMEOUT_MS = 30000;
const MAX_AVATAR_REDIRECTS = 3;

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
        if (!isAllowedAvatarHost(nextUrl)) {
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

async function readLimitedAvatarBuffer(response, maxBytes = MAX_AVATAR_BYTES) {
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
        const error = new Error('Avatar response exceeds the 50 MB limit.');
        error.code = 'AVATAR_TOO_LARGE';
        throw error;
    }
    if (!response.body || typeof response.body.getReader !== 'function') {
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length > maxBytes) {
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
        chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, total);
}

app.get('/api/avatar-proxy', async (req, res) => {
    const targetUrl = req.query.url;
    if (typeof targetUrl !== 'string' || !targetUrl) {
        return res.status(400).json({ error: 'Missing "url" query parameter.' });
    }
    if (!isAllowedAvatarHost(targetUrl)) {
        return res.status(403).json({ error: 'Host not in avatar proxy allowlist.' });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AVATAR_TIMEOUT_MS);
    try {
        console.log(`[Avatar Proxy] GET -> ${new URL(targetUrl).origin}`);
        const upstream = await fetchAllowedAvatar(targetUrl, controller.signal);
        if (!upstream.ok) {
            clearTimeout(timer);
            return res.status(upstream.status).json({ error: `Avatar upstream returned ${upstream.status}.` });
        }

        const buf = await readLimitedAvatarBuffer(upstream);
        clearTimeout(timer);
        const ct = upstream.headers.get('content-type') || 'application/octet-stream';
        res.setHeader('Content-Type', ct);
        res.setHeader('Content-Length', String(buf.length));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.status(200).send(buf);
    } catch (err) {
        clearTimeout(timer);
        if (err && err.code === 'AVATAR_REDIRECT_BLOCKED') {
            return res.status(502).json({ error: err.message, code: err.code });
        }
        if (err && err.code === 'AVATAR_TOO_LARGE') {
            return res.status(413).json({ error: err.message, code: err.code });
        }
        if (err && err.name === 'AbortError') {
            return res.status(504).json({ error: 'Avatar download timed out.', code: 'AVATAR_TIMEOUT' });
        }
        console.error('[Avatar Proxy Error]', err);
        return res.status(502).json({ error: 'Avatar download failed.' });
    }
});

// -----------------------------
// Proxy route
// Body: { url, method, headers, body }
// -----------------------------
async function handleProxy(req, res) {
    try {
        const { url, method, headers, body } = req.body || {};

        if (!url || typeof url !== 'string') {
            // This is useful for "supportsApiProxy()" probe — it should return 400 if route exists.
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
        const fetchHeaders = new Headers(sanitizeProxyHeaders(headers));

        const hasBody = body !== undefined && body !== null;
        if (hasBody && !fetchHeaders.has('content-type')) {
            fetchHeaders.set('content-type', 'application/json');
        }

        const upstreamBody = !hasBody ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
        if (m === 'GET' && hasBody) {
            return res.status(400).json({ error: 'GET proxy requests cannot include a body.' });
        }

        console.log(`[Proxy] ${m} -> ${new URL(url).origin}`);

        // Bound the upstream request so a stalled gateway surfaces as an
        // explicit 504 with a readable body instead of hanging the socket.
        const ac = new AbortController();
        const started = Date.now();
        const timer = setTimeout(() => ac.abort(), UPSTREAM_TIMEOUT_MS);

        let upstream;
        try {
            upstream = await fetch(url, {
                method: m,
                headers: fetchHeaders,
                body: upstreamBody,
                signal: ac.signal,
                redirect: 'manual',
            });
        } catch (err) {
            clearTimeout(timer);
            if (err && err.name === 'AbortError') {
                const secs = Math.round((Date.now() - started) / 1000);
                console.error(`[Proxy Timeout] ${m} -> ${new URL(url).origin} after ${secs}s`);
                return res.status(504).json({
                    error: `Upstream did not respond within ${secs}s.`,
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
                });
            }
            return res.status(502).json({
                error: readError.message,
                code: 'UPSTREAM_RESPONSE_TOO_LARGE',
            });
        }
        clearTimeout(timer);

        res.status(upstream.status);

        const safe = copySafeHeaders(upstream.headers);
        Object.entries(safe).forEach(([k, v]) => res.setHeader(k, v));

        return res.send(text);
    } catch (err) {
        console.error('[Proxy Error]', err?.name || 'Error');
        return res.status(502).json({ error: 'Proxy request failed.' });
    }
}

app.post('/proxy', handleProxy);
app.post('/api/proxy', handleProxy); // alias for old frontends

// -----------------------------
// VRoid Hub API Proxy (bypasses CORS for hub.vroid.com API)
// GET  /api/vroid-hub?action=list|search|account|...  (requires Authorization header)
// POST /api/vroid-hub  { action: 'token', params: {...} }
// -----------------------------
const VROID_API = 'https://hub.vroid.com';
const VROID_API_VERSION = '11';

app.get('/api/vroid-hub', async (req, res) => {
    const action = req.query.action;

    // env_config — tell client whether server has pre-configured credentials (no auth required)
    if (action === 'env_config') {
        const ENV_APP_ID = process.env.VROID_APP_ID || '';
        const ENV_APP_SECRET = process.env.VROID_APP_SECRET || '';
        return res.json({
            hasEnvCredentials: !!(ENV_APP_ID && ENV_APP_SECRET),
            appId: ENV_APP_ID || null,
        });
    }

    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');

    // V1. A model's details are public on VRoid Hub, so `detail` needs no sign-in: the Avatar
    // Library looks up a pasted model link before anyone has connected an account. Every
    // other action still needs the user's token. `detail` itself was missing here — only the
    // Vercel function (api/vroid-hub.js) had it — so `npm start` answered every direct lookup
    // with 400 "Unknown action".
    if (action === 'detail') {
        const modelId = String(req.query.character_model_id || '');
        if (!/^\d{1,25}$/.test(modelId)) return res.status(400).json({ error: 'Missing character_model_id' });
        try {
            const headers = { 'X-Api-Version': VROID_API_VERSION };
            if (token) headers.Authorization = `Bearer ${token}`;
            const upstream = await fetch(`${VROID_API}/api/character_models/${modelId}`, { headers });
            return res.status(upstream.status).json(await upstream.json().catch(() => ({})));
        } catch (err) {
            console.error('[vroid-hub] detail error:', err);
            return res.status(502).json({ error: err?.message || String(err) });
        }
    }

    if (!token) return res.status(401).json({ error: 'Missing Authorization header' });

    const vroidHeaders = {
        'X-Api-Version': VROID_API_VERSION,
        Authorization: `Bearer ${token}`,
    };

    try {
        let apiPath;
        if (action === 'account') {
            apiPath = '/api/account';
        } else if (action === 'staff_picks') {
            const count = req.query.count || '50';
            apiPath = `/api/staff_picks?count=${count}${req.query.max_id ? `&max_id=${req.query.max_id}` : ''}`;
        } else if (action === 'list') {
            const count = req.query.count || '50';
            apiPath = `/api/account/character_models?count=${count}${req.query.max_id ? `&max_id=${req.query.max_id}` : ''}`;
        } else if (action === 'hearts') {
            const count = req.query.count || '50';
            let p = `/api/hearts?count=${count}`;
            if (req.query.application_id) p += `&application_id=${req.query.application_id}`;
            if (req.query.max_id) p += `&max_id=${req.query.max_id}`;
            apiPath = p;
        } else if (action === 'search') {
            if (!req.query.keyword) return res.status(400).json({ error: 'Missing keyword' });
            let p = `/api/search/character_models?keyword=${encodeURIComponent(req.query.keyword)}&count=${req.query.count || '50'}`;
            // Pass through official VRoid Hub search filter params
            const searchFilters = ['is_downloadable', 'characterization_allowed_user', 'sort'];
            searchFilters.forEach((f) => {
                if (req.query[f]) p += `&${f}=${encodeURIComponent(req.query[f])}`;
            });
            // Cursor-based pagination: search_after[] from _links.next.href
            if (req.query['search_after[]']) {
                const sa = Array.isArray(req.query['search_after[]'])
                    ? req.query['search_after[]']
                    : [req.query['search_after[]']];
                sa.forEach((v) => {
                    p += `&search_after[]=${encodeURIComponent(v)}`;
                });
            }
            apiPath = p;
        } else if (action === 'heart') {
            if (!req.query.character_model_id) return res.status(400).json({ error: 'Missing character_model_id' });
            const heartRes = await fetch(`${VROID_API}/api/hearts`, {
                method: 'POST',
                headers: { ...vroidHeaders, 'Content-Type': 'application/json' },
                body: JSON.stringify({ character_model_id: req.query.character_model_id }),
            });
            // 200 = hearted, 409 = already hearted (both are fine)
            if (heartRes.ok || heartRes.status === 409) {
                return res.status(200).json({ success: true });
            }
            const heartData = await heartRes.json().catch(() => ({}));
            return res.status(heartRes.status).json(heartData);
        } else if (action === 'download_license') {
            if (!req.query.character_model_id) return res.status(400).json({ error: 'Missing character_model_id' });
            const dlRes = await fetch(`${VROID_API}/api/download_licenses`, {
                method: 'POST',
                headers: { ...vroidHeaders, 'Content-Type': 'application/json' },
                body: JSON.stringify({ character_model_id: req.query.character_model_id }),
            });
            return res.status(dlRes.status).json(await dlRes.json());
        } else if (action === 'download') {
            if (!req.query.license_id) return res.status(400).json({ error: 'Missing license_id' });
            const dlRes = await fetch(`${VROID_API}/api/download_licenses/${req.query.license_id}/download`, {
                headers: vroidHeaders,
                redirect: 'manual',
            });
            if (dlRes.status === 302 || dlRes.status === 301) {
                return res.json({ download_url: dlRes.headers.get('location') });
            }
            return res.status(dlRes.status).json(await dlRes.json().catch(() => ({})));
        } else {
            return res.status(400).json({ error: 'Unknown action' });
        }

        const upstream = await fetch(`${VROID_API}${apiPath}`, { headers: vroidHeaders });
        return res.status(upstream.status).json(await upstream.json());
    } catch (err) {
        console.error('[vroid-hub] error:', err);
        return res.status(500).json({ error: err?.message || String(err) });
    }
});

app.post('/api/vroid-hub', async (req, res) => {
    const { action, params } = req.body || {};
    if (action === 'token' && params) {
        try {
            const tokenRes = await fetch(`${VROID_API}/oauth/token`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Api-Version': VROID_API_VERSION },
                body: new URLSearchParams(params).toString(),
            });
            return res.status(tokenRes.status).json(await tokenRes.json());
        } catch (err) {
            return res.status(500).json({ error: err?.message || String(err) });
        }
    }
    return res.status(400).json({ error: 'Unknown POST action' });
});

// -----------------------------
// VRoid Hub OAuth Callback (mirrors api/vroid-hub-callback.js for local dev)
// GET /api/vroid-hub-callback?code=...&state=...
// -----------------------------
app.get('/api/vroid-hub-callback', async (req, res) => {
    const { code, state, error } = req.query;

    const html = (body) => `<!DOCTYPE html>
<html><head>
<meta charset="utf-8">
<title>VRoid Hub — OAuth</title>
<style>
    body { font-family: system-ui, sans-serif; display: flex; justify-content: center;
           align-items: center; min-height: 100vh; margin: 0; background: #1a1a2e; color: #e0e0e0; }
    div { text-align: center; padding: 2rem; }
    h2 { color: #7c4dff; }
</style>
</head><body><div>${body}</div></body></html>`;

    const esc = (s) =>
        String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');

    if (error) {
        return res.type('html').send(
            html(`<h2>Authorization Failed</h2>
                <p>${esc(error)}: ${esc(req.query.error_description)}</p>
                <script>
                    window.opener && window.opener.postMessage({ type: 'vroid-oauth-error', error: ${JSON.stringify(error)} }, '*');
                    setTimeout(() => window.close(), 3000);
                </script>`)
        );
    }

    if (!code || !state) {
        return res.type('html').send(html('<h2>Missing Parameters</h2><p>Authorization code or state missing.</p>'));
    }

    try {
        const stateData = JSON.parse(Buffer.from(state, 'base64').toString());
        const { codeVerifier, clientId, clientSecret, redirectUri } = stateData;

        // Use server env vars as fallback
        const ENV_APP_ID = process.env.VROID_APP_ID || '';
        const ENV_APP_SECRET = process.env.VROID_APP_SECRET || '';
        const finalClientId = clientId || ENV_APP_ID;
        const finalClientSecret = clientSecret || ENV_APP_SECRET;

        const tokenRes = await fetch(`${VROID_API}/oauth/token`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'X-Api-Version': VROID_API_VERSION,
            },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                code,
                client_id: finalClientId,
                client_secret: finalClientSecret,
                redirect_uri: redirectUri,
                code_verifier: codeVerifier,
            }).toString(),
        });

        const tokenData = await tokenRes.json();

        if (!tokenData.access_token) {
            return res.type('html').send(
                html(`<h2>Token Exchange Failed</h2>
                    <p>${esc(tokenData.error || tokenData.error_description || 'Unknown error')}</p>
                    <script>
                        window.opener && window.opener.postMessage({
                            type: 'vroid-oauth-error',
                            error: ${JSON.stringify(tokenData.error || 'token_exchange_failed')}
                        }, '*');
                        setTimeout(() => window.close(), 3000);
                    </script>`)
            );
        }

        console.log('[vroid-hub-callback] OAuth token exchange successful');

        return res.type('html').send(
            html(`<h2>Connected!</h2>
                <p>VRoid Hub authorized successfully. This window will close automatically.</p>
                <script>
                    window.opener && window.opener.postMessage({
                        type: 'vroid-oauth-success',
                        accessToken: ${JSON.stringify(tokenData.access_token)},
                        refreshToken: ${JSON.stringify(tokenData.refresh_token || '')},
                        expiresIn: ${tokenData.expires_in || 3600}
                    }, '*');
                    setTimeout(() => window.close(), 1500);
                </script>`)
        );
    } catch (err) {
        console.error('[vroid-hub-callback] error:', err);
        return res.type('html').send(
            html(`<h2>Error</h2>
                <p>${esc(err.message)}</p>
                <script>
                    window.opener && window.opener.postMessage({ type: 'vroid-oauth-error', error: 'callback_error' }, '*');
                    setTimeout(() => window.close(), 3000);
                </script>`)
        );
    }
});

// YouTube helpers (additive — batch YT-5). See the import at the top of this file.
mountYouTubeRoutes(app);

// SPA fallback: serve index.html for unknown GET routes
app.get('*', (req, res) => {
    res.sendFile(path.join(REPO_ROOT, 'index.html'));
});

// -----------------------------
// Start server (auto-port fallback)
// -----------------------------
function listenWithFallback(startPort, tries = 20) {
    let port = startPort;

    const server = app.listen(port, HOST, () => {
        app.set('port', port);
        console.log(`🚀 Nexus (static + proxy) running: http://127.0.0.1:${port}`);
        console.log(`   Health:               http://127.0.0.1:${port}/health`);
        console.log(`   Proxy:                http://127.0.0.1:${port}/proxy`);
        console.log(`   Proxy (alias):        http://127.0.0.1:${port}/api/proxy`);
    });

    server.on('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && tries > 0) {
            console.warn(`⚠️ Port ${port} in use. Trying ${port + 1}...`);
            server.close(() => listenWithFallback(port + 1, tries - 1));
            return;
        }
        console.error('❌ Server error:', err);
        process.exit(1);
    });
}

listenWithFallback(BASE_PORT);
