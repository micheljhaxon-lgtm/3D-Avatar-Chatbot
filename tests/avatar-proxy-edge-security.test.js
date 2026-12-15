'use strict';

const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'api', 'avatar-proxy.js'), 'utf8');

describe('production Edge avatar proxy security contract', () => {
    test('requires HTTPS allowlisted hosts and rejects embedded credentials', () => {
        expect(source).toContain("u.protocol === 'https:'");
        expect(source).toContain('!u.username');
        expect(source).toContain('!u.password');
        expect(source).toContain('ALLOWED_HOSTS.some');
    });

    test('validates every redirect destination and caps redirect hops', () => {
        expect(source).toContain("redirect: 'manual'");
        expect(source).toContain('const MAX_AVATAR_REDIRECTS = 3;');
        expect(source).toContain('if (!isAllowedHost(nextUrl))');
        expect(source).toContain('AVATAR_REDIRECT_BLOCKED');
    });

    test('bounds avatar downloads and applies a timeout through body reading', () => {
        expect(source).toContain('const MAX_AVATAR_BYTES = 50 * 1024 * 1024;');
        expect(source).toContain('const AVATAR_TIMEOUT_MS = 30000;');
        expect(source).toContain('readLimitedArrayBuffer(upstream)');
        expect(source).toContain('controller.abort()');
        expect(source).toContain('AVATAR_TOO_LARGE');
        expect(source).toContain('AVATAR_TIMEOUT');
    });
});
