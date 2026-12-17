'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { TextEncoder, TextDecoder } = require('util');

const source = fs.readFileSync(path.join(__dirname, '..', 'api', 'proxy.js'), 'utf8');
const allowlistSource = fs.readFileSync(path.join(__dirname, '..', 'api', '_allowlist.js'), 'utf8');

const security = (() => {
    const source = fs
        .readFileSync(path.join(__dirname, '..', 'api', 'proxy.js'), 'utf8')
        .replace(
            /^import \{ isAllowedUrl, sanitizeProxyHeaders \} from '\.\/\_allowlist\.js';\s*$/m,
            'const isAllowedUrl = () => true; const sanitizeProxyHeaders = (headers) => headers || {};'
        )
        // The handler is evaluated as a CommonJS-style script in this VM harness.
        // Stub the imported limiter here; its own behavior belongs in module-level tests.
        .replace(
            /^import \\{ applyRateLimit \\} from '\\.\\/\\_rate-limit\\.js';\\s*$/m,
            'const applyRateLimit = async () => true;'
        )
        .replace('export default async function handler(req, res)', 'async function handler(req, res)')
        .replace(
            'export { httpsOnly, isAllowedProxyMethod, readLimitedText };',
            'exports = { httpsOnly, isAllowedProxyMethod, readLimitedText };'
        );
    const sandbox = { process, URL, TextEncoder, TextDecoder, Uint8Array, exports: {} };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox);
    return sandbox.exports;
})();

function mockResponse(content, declaredLength = null) {
    const bytes = Uint8Array.from(Array.from(content, (char) => char.charCodeAt(0)));
    let read = false;
    return {
        headers: { get: () => declaredLength },
        body: {
            getReader: () => ({
                read: async () => {
                    if (read) return { done: true };
                    read = true;
                    return { done: false, value: bytes };
                },
                cancel: async () => {},
            }),
        },
    };
}

describe('production proxy request hardening', () => {
    test('shared header sanitizer rejects arbitrary and multiline headers', () => {
        expect(allowlistSource).toContain('const SAFE_PROXY_HEADERS = new Set([');
        expect(allowlistSource).toContain('if (!SAFE_PROXY_HEADERS.has(key)) continue;');
        expect(allowlistSource).toContain('text.length > 8192');
        expect(allowlistSource).not.toContain("'cookie',");
    });

    test('production proxy forwards only explicitly approved provider headers', () => {
        expect(source).toContain('sanitizeProxyHeaders(headers)');
        expect(source).not.toContain('const unsafe = new Set');
    });

    test('requires HTTPS and rejects embedded URL credentials', () => {
        expect(security.httpsOnly('https://api.openai.com/v1/chat/completions')).toBe(true);
        expect(security.httpsOnly('http://api.openai.com/v1/chat/completions')).toBe(false);
        expect(security.httpsOnly('https://user:secret@api.openai.com/v1')).toBe(false);
        expect(security.httpsOnly('not a URL')).toBe(false);
    });

    test('allows only GET and POST upstream methods', () => {
        expect(security.isAllowedProxyMethod('GET')).toBe(true);
        expect(security.isAllowedProxyMethod('post')).toBe(true);
        expect(security.isAllowedProxyMethod('DELETE')).toBe(false);
        expect(security.isAllowedProxyMethod('PUT')).toBe(false);
        expect(security.isAllowedProxyMethod('OPTIONS')).toBe(false);
    });

    test('reads a bounded upstream response', async () => {
        await expect(security.readLimitedText(mockResponse('safe'), 20)).resolves.toBe('safe');
        await expect(security.readLimitedText(mockResponse('too large'), 3)).rejects.toThrow(
            'exceeds the proxy size limit'
        );
    });

    test('keeps the upstream timeout active while reading the response body', () => {
        const fetchEnd = source.indexOf('upstream = await fetch');
        const bodyRead = source.indexOf('text = await readLimitedText(upstream)');
        const timeoutClear = source.indexOf('clearTimeout(timer);', bodyRead);
        expect(fetchEnd).toBeGreaterThanOrEqual(0);
        expect(bodyRead).toBeGreaterThan(fetchEnd);
        expect(timeoutClear).toBeGreaterThan(bodyRead);
        expect(source).toContain("readError.name === 'AbortError'");
    });

    test('rejects an upstream response whose declared length is too large', async () => {
        const response = {
            headers: { get: () => '1000' },
            body: null,
        };
        await expect(security.readLimitedText(response, 10)).rejects.toThrow('exceeds the proxy size limit');
    });
});
