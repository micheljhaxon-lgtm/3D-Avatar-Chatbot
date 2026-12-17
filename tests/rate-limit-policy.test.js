'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'api', '_rate-limit.js'), 'utf8');

function loadPolicy() {
    const transformed = source
        .replace("import { createHash } from 'node:crypto';", 'const createHash = () => ({ update: () => ({ digest: () => "hash" }) });')
        .replace("import { isIP } from 'node:net';", 'const isIP = () => 4;')
        .replace('export { SCRIPT, getClientIp, makeKey, isRateLimitRequired, applyRateLimit };',
            'exports = { isRateLimitRequired };');
    const sandbox = { process, exports: {} };
    vm.createContext(sandbox);
    vm.runInContext(transformed, sandbox);
    return sandbox.exports;
}

describe('production rate-limit policy', () => {
    const { isRateLimitRequired } = loadPolicy();

    test('requires Redis on Vercel production even if the optional flag is false', () => {
        expect(isRateLimitRequired({ VERCEL: '1', VERCEL_ENV: 'production', RATE_LIMIT_REQUIRED: 'false' })).toBe(true);
    });

    test('requires Redis for any production Node deployment', () => {
        expect(isRateLimitRequired({ NODE_ENV: 'production' })).toBe(true);
    });

    test('allows local development without Redis by default', () => {
        expect(isRateLimitRequired({ NODE_ENV: 'development', VERCEL: '1', VERCEL_ENV: 'development' })).toBe(false);
    });

    test('allows explicitly requiring Redis during local development', () => {
        expect(isRateLimitRequired({ NODE_ENV: 'development', RATE_LIMIT_REQUIRED: 'true' })).toBe(true);
    });
});
