import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const webDir = join(root, 'www');
const excluded = new Set([
    '.git', '.github', '.husky', '.claude', 'node_modules', 'android', 'www',
    'coverage', 'dist', 'build', 'tests', 'docs', 'api', 'nexus-proxy',
    'mcp-server', 'desktop-shell', '.env', '.env.local', '.env.production',
]);

if (existsSync(webDir)) rmSync(webDir, { recursive: true, force: true });
mkdirSync(webDir, { recursive: true });

for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (excluded.has(entry.name) || entry.name.startsWith('.env')) continue;
    if (entry.name === 'package.json' || entry.name === 'package-lock.json') continue;
    if (entry.name === 'capacitor.config.json') continue;
    cpSync(join(root, entry.name), join(webDir, entry.name), {
        recursive: true,
        filter: (source) => {
            const name = source.split(/[\\/]/).pop() || '';
            return !name.startsWith('.env') && name !== '.DS_Store';
        },
    });
}

console.log('Android web assets prepared in ./www');
