'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const security = (() => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'api', 'proxy.js'), 'utf8')
        .replace(/^import \{ isAllowedUrl \} from '\.\/\_allowlist\.js';\s*$/m, 'const isAllowedUrl = () => true;')
        .replace('export default async function handler(req, res)', 'async function handler(req, res)')
        .replace('export { httpsOnly, isAllowedProxyMethod, readLimitedText };',
            'exports = { httpsOnly, isAllowedProxyMethod, readLimitedText };');
    const sandbox = { process, URL, TextEncoder, Uint8Array, Response, exports: {} };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox);
    return sandbox.exports;
})();

describe('production proxy request hardening', () => {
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
        await expect(security.readLimitedText(new Response('safe'), 20)).resolves.toBe('safe');
        await expect(security.readLimitedText(new Response('too large'), 3))
            .rejects.toThrow('exceeds the proxy size limit');
    });

    test('rejects an upstream response whose declared length is too large', async () => {
        const response = {
            headers: { get: () => '1000' },
            body: null,
        };
        await expect(security.readLimitedText(response, 10))
            .rejects.toThrow('exceeds the proxy size limit');
    });
});
