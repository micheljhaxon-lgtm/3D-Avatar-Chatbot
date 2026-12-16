/**
 * Vercel Serverless — YouTube search using the deployment's private key.
 */
import { applyRateLimit } from './_rate-limit.js';

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const MAX_QUERY = 240;
const UPSTREAM_TIMEOUT_MS = 15000;
const MAX_UPSTREAM_BYTES = 1024 * 1024;

async function readLimitedJson(response, maxBytes = MAX_UPSTREAM_BYTES) {
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > maxBytes) throw new Error('upstream response too large');
    if (!response.body || !response.body.getReader) {
        const text = await response.text();
        if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new Error('upstream response too large');
        return JSON.parse(text);
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) {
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

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });

    const key = (process.env.YOUTUBE_API_KEY || '').trim();
    const rawQuery = String((req.query && req.query.q) || '').trim();
    if (!rawQuery) {
        res.setHeader('Cache-Control', 'private, no-store');
        return res.status(200).json({ configured: Boolean(key) });
    }
    if (rawQuery.length > MAX_QUERY) return res.status(400).json({ error: 'Search query is too long.' });
    if (!key) return res.status(503).json({ error: 'This deployment has no YouTube key configured.' });
    if (!(await applyRateLimit(req, res, { bucket: 'youtube-search', limit: 20, windowMs: 60000 }))) return;

    const q = rawQuery;
    const parsedMax = Number((req.query && req.query.max) || 4);
    const max = Number.isFinite(parsedMax) ? Math.max(1, Math.min(10, Math.floor(parsedMax))) : 4;
    const params = new URLSearchParams({
        part: 'snippet',
        type: 'video',
        videoEmbeddable: 'true',
        safeSearch: 'moderate',
        maxResults: String(max),
        q,
        key,
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    try {
        const upstream = await fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`, {
            signal: controller.signal,
            redirect: 'error',
        });
        if (!upstream.ok) {
            return res
                .status(upstream.status === 403 || upstream.status === 429 ? 429 : 502)
                .json({ error: `Upstream: ${upstream.status}` });
        }
        const body = await readLimitedJson(upstream);
        const results = (Array.isArray(body.items) ? body.items : [])
            .filter((it) => it && it.id && ID_RE.test(it.id.videoId || ''))
            .map((it) => ({
                id: it.id.videoId,
                start: 0,
                name: String((it.snippet && it.snippet.title) || '').slice(0, 300),
                author: String((it.snippet && it.snippet.channelTitle) || '').slice(0, 200),
                description: String((it.snippet && it.snippet.description) || '').slice(0, 1000),
                publishedAt: String((it.snippet && it.snippet.publishedAt) || '').slice(0, 40),
            }));
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.status(200).json({ results });
    } catch (err) {
        if (controller.signal.aborted) return res.status(504).json({ error: 'YouTube search timed out.' });
        return res.status(502).json({ error: 'Search failed.' });
    } finally {
        clearTimeout(timer);
    }
}
