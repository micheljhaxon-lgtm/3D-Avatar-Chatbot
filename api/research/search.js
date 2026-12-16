/**
 * Web search gateway using a deployment-owned provider key.
 */
import { applyRateLimit } from '../_rate-limit.js';

const MAX_RESULTS = 8;
const MAX_QUERY = 240;
const UPSTREAM_TIMEOUT_MS = 15000;
const MAX_UPSTREAM_BYTES = 1024 * 1024;

function text(value, max) {
    return String(value || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
}

function normalise(items) {
    return items
        .filter((it) => it && (it.title || it.description || it.snippet))
        .slice(0, MAX_RESULTS)
        .map((it, index) => ({
            title: text(it.title, 200),
            snippet: text(it.description || it.snippet, 600),
            url: text(it.url || it.link, 600),
            siteName: text(it.siteName || it.source || (it.profile && it.profile.long_name), 100),
            published: text(it.published || it.date || it.age || it.page_age, 80),
            rank: Number(it.position || it.rank || index + 1) || index + 1,
        }));
}

async function readLimitedJson(response) {
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > MAX_UPSTREAM_BYTES) throw new Error('upstream response too large');
    if (!response.body || !response.body.getReader) {
        const raw = await response.text();
        if (Buffer.byteLength(raw, 'utf8') > MAX_UPSTREAM_BYTES) throw new Error('upstream response too large');
        return JSON.parse(raw);
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > MAX_UPSTREAM_BYTES) {
                await reader.cancel().catch(() => {});
                throw new Error('upstream response too large');
            }
            chunks.push(Buffer.from(value));
        }
    } finally {
        reader.releaseLock?.();
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function requestJson(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    try {
        const response = await fetch(url, { ...options, signal: controller.signal, redirect: 'error' });
        if (!response.ok) return { error: response.status };
        return { body: await readLimitedJson(response) };
    } finally {
        clearTimeout(timer);
    }
}

async function brave(key, q, max) {
    const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=${max}`;
    const out = await requestJson(url, { headers: { Accept: 'application/json', 'X-Subscription-Token': key } });
    if (out.error) return out;
    return { results: normalise((out.body.web && out.body.web.results) || []) };
}

async function serper(key, q, max) {
    const out = await requestJson('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, num: max }),
    });
    if (out.error) return out;
    return { results: normalise(out.body.organic || []) };
}

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });

    const braveKey = (process.env.BRAVE_SEARCH_API_KEY || '').trim();
    const serperKey = (process.env.SERPER_API_KEY || '').trim();
    const key = braveKey || serperKey;
    const provider = braveKey ? 'brave' : serperKey ? 'serper' : '';
    const q = String((req.query && req.query.q) || '').trim();
    if (!q) {
        res.setHeader('Cache-Control', 'private, no-store');
        return res.status(200).json({ configured: Boolean(key), provider });
    }
    if (q.length > MAX_QUERY) return res.status(400).json({ error: 'Search query is too long.' });
    if (!key) return res.status(503).json({ error: 'This deployment has no web search key configured.' });
    if (!(await applyRateLimit(req, res, { bucket: 'web-search', limit: 30, windowMs: 60000 }))) return;

    const parsedMax = Number((req.query && req.query.max) || 4);
    const max = Number.isFinite(parsedMax) ? Math.max(1, Math.min(MAX_RESULTS, Math.floor(parsedMax))) : 4;
    try {
        const out = braveKey ? await brave(braveKey, q, max) : await serper(serperKey, q, max);
        if (out.error) {
            return res
                .status(out.error === 403 || out.error === 429 ? 429 : 502)
                .json({ error: `Upstream: ${out.error}` });
        }
        return res.status(200).json({ results: out.results });
    } catch (error) {
        if (error && error.name === 'AbortError') return res.status(504).json({ error: 'Search timed out.' });
        return res.status(502).json({ error: 'Search failed.' });
    }
}

export { normalise, readLimitedJson, requestJson };
