'use strict';

const fs = require('fs');
const path = require('path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

describe('serverless search and image endpoint hardening', () => {
    test('serverless API routes use the shared Redis rate limiter', () => {
        const limiter = read('api/_rate-limit.js');
        expect(limiter).toContain("from 'node:crypto'");
        expect(limiter).toContain("from 'node:net'");
        expect(limiter).toContain('UPSTASH_REDIS_REST_URL');
        expect(limiter).toContain('UPSTASH_REDIS_REST_TOKEN');
        expect(limiter).toContain("req.headers['x-real-ip']");
        expect(limiter).toContain("redis.call('INCR', KEYS[1])");
        expect(limiter).toContain("redis.call('PEXPIRE', KEYS[1], ARGV[1])");
        expect(limiter).toContain('Request protection is temporarily unavailable.');
        expect(read('api/proxy.js')).toContain("bucket: 'proxy'");
        expect(read('api/research/search.js')).toContain("bucket: 'web-search'");
        expect(read('api/images/search.js')).toContain("bucket: 'image-generation'");
        expect(read('api/yt-search.js')).toContain("bucket: 'youtube-search'");
    });

    test('YouTube search bounds user input and keeps timeout active through JSON parsing', () => {
        const source = read('api/yt-search.js');
        expect(source).toContain('const MAX_QUERY = 240;');
        expect(source).toContain('rawQuery.length > MAX_QUERY');
        expect(source).toContain('const UPSTREAM_TIMEOUT_MS = 15000;');
        expect(source).toContain('readLimitedJson(upstream)');
        expect(source).toContain("redirect: 'error'");
        expect(source).toContain('clearTimeout(timer)');
        expect(source).toContain('YouTube search timed out.');
    });

    test('web search bounds queries and upstream JSON bytes', () => {
        const source = read('api/research/search.js');
        expect(source).toContain('const MAX_QUERY = 240;');
        expect(source).toContain('q.length > MAX_QUERY');
        expect(source).toContain('const MAX_UPSTREAM_BYTES = 1024 * 1024;');
        expect(source).toContain('const UPSTREAM_TIMEOUT_MS = 15000;');
        expect(source).toContain('readLimitedJson(response)');
        expect(source).toContain("redirect: 'error'");
        expect(source).toContain('Search timed out.');
    });

    test('web search normalizes actual whitespace in provider text', () => {
        const source = read('api/research/search.js');
        expect(source).toContain(".replace(/\\s+/g, ' ')");
    });

    test('image generation enforces a streaming byte cap and keeps timeout through body read', () => {
        const source = read('api/images/search.js');
        expect(source).toContain('const MAX_IMAGE_BYTES = 12 * 1024 * 1024;');
        expect(source).toContain('const MAX_PEXELS_RESPONSE_BYTES = 2 * 1024 * 1024;');
        expect(source).toContain('async function readLimitedBytes(response, maxBytes)');
        expect(source).toContain('await readLimitedBytes(response, MAX_IMAGE_BYTES)');
        expect(source).toContain('await readLimitedBytes(response, MAX_PEXELS_RESPONSE_BYTES)');
        expect(source).toContain('signal: controller.signal');
        expect(source).toContain('finally {');
        expect(source).toContain('clearTimeout(timer)');
    });
});
