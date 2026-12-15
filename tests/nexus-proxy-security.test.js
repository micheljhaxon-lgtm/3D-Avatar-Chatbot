'use strict';

const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.resolve(__dirname, '../nexus-proxy/server.js'), 'utf8');

describe('local Nexus proxy security contract', () => {
    test('defaults browser CORS to same-origin while allowing native requests without Origin', () => {
        expect(source).toContain('if (!origin) return cb(null, true);');
        expect(source).toContain('if (!allowedOrigins)');
        expect(source).toContain('parsedOrigin.host === req.get(\'host\')');
        expect(source).toContain('parsedOrigin.protocol === `${req.protocol}:`');
        expect(source).toContain('return cb(null, sameOrigin);');
    });

    test('allows only GET and POST for upstream requests', () => {
        expect(source).toContain('function isAllowedProxyMethod(method)');
        expect(source).toContain("['GET', 'POST'].includes(String(method || 'POST').toUpperCase())");
        expect(source).toContain("return res.status(405).json({ error: 'Proxy method not allowed.' });");
    });

    test('validates URL parsing and rejects embedded credentials', () => {
        expect(source).toContain('const parsed = new URL(String(url ||');
        expect(source).toContain('if (parsed.username || parsed.password) return false;');
        expect(source).toContain("return parsed.protocol === 'https:';");
    });

    test('blocks unvalidated upstream redirects and caps response size', () => {
        expect(source).toContain("redirect: 'manual'");
        expect(source).toContain('UPSTREAM_REDIRECT_BLOCKED');
        expect(source).toContain('const MAX_UPSTREAM_RESPONSE_BYTES = 10 * 1024 * 1024;');
        expect(source).toContain('UPSTREAM_RESPONSE_TOO_LARGE');
    });

    test('keeps the timeout active until the response body has been read', () => {
        const fetchEnd = source.indexOf('upstream = await fetch');
        const bodyRead = source.indexOf('text = await readLimitedText(upstream)');
        const timeoutClear = source.indexOf('clearTimeout(timer);', bodyRead);
        expect(fetchEnd).toBeGreaterThanOrEqual(0);
        expect(bodyRead).toBeGreaterThan(fetchEnd);
        expect(timeoutClear).toBeGreaterThan(bodyRead);
        expect(source).toContain("readError.name === 'AbortError'");
    });

    test('does not log the full provider URL or its query parameters', () => {
        expect(source).toContain('new URL(url).origin');
        expect(source).not.toContain('[Proxy] ${m} -> ${url}');
    });
});
