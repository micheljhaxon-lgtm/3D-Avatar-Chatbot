'use strict';

const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.resolve(__dirname, '../nexus-proxy/server.js'), 'utf8');

describe('local Nexus proxy security contract', () => {
    test('denies browser CORS by default while allowing native requests without Origin', () => {
        expect(source).toContain('if (!origin) return cb(null, true);');
        expect(source).toContain('if (!allowedOrigins) return cb(null, false);');
        expect(source).not.toContain("req.get('host')");
    });

    test('accepts only valid private IPv4 literals and binds to loopback by default', () => {
        expect(source).toContain("const HOST = process.env.HOST || '127.0.0.1';");
        expect(source).toContain('app.listen(port, HOST, () =>');
        expect(source).toContain("if (host === 'localhost') return true;");
        expect(source).toContain('octets.length !== 4');
        expect(source).toContain('a === 127');
        expect(source).not.toContain("host.startsWith('10.')");
        expect(source).not.toContain("host.startsWith('192.168.')");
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

    test('avatar proxy rejects redirects, limits downloads, and times out', () => {
        expect(source).toContain("redirect: 'manual'");
        expect(source).toContain('const MAX_AVATAR_BYTES = 50 * 1024 * 1024;');
        expect(source).toContain('const AVATAR_TIMEOUT_MS = 30000;');
        expect(source).toContain('AVATAR_REDIRECT_BLOCKED');
        expect(source).toContain('const MAX_AVATAR_REDIRECTS = 3;');
        expect(source).toContain('if (!isAllowedAvatarHost(nextUrl))');
        expect(source).toContain('AVATAR_TOO_LARGE');
        expect(source).toContain('AVATAR_TIMEOUT');
        expect(source).toContain('!u.username');
        expect(source).toContain('new URL(targetUrl).origin');
        expect(source).not.toContain('console.log(`[Avatar Proxy] GET -> ${targetUrl}`)');
    });
});
