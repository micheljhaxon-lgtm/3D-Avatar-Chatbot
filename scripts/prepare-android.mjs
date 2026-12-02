import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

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

const bundle = spawnSync('npx', [
    'esbuild',
    'src/native/LusySecureStorage.js',
    '--bundle',
    '--format=iife',
    '--target=es2020',
    '--outfile=www/js/lusy-secure-storage.js',
], { cwd: root, stdio: 'inherit' });
if (bundle.status !== 0) {
    throw new Error('Could not bundle the Android secure-storage bridge.');
}


const ttsBundle = spawnSync('npx', [
    'esbuild',
    'src/native/LusyNativeTTS.js',
    '--bundle',
    '--format=iife',
    '--target=es2020',
    '--outfile=www/js/lusy-native-tts.js',
], { cwd: root, stdio: 'inherit' });
if (ttsBundle.status !== 0) {
    throw new Error('Could not bundle the Android native TTS bridge.');
}

// Create the Capacitor Android platform on first preparation. The generated
// android/ directory is intentionally not copied into www/.
const androidDir = join(root, 'android');
if (!existsSync(androidDir)) {
    const addPlatform = spawnSync('npx', ['cap', 'add', 'android'], {
        cwd: root,
        stdio: 'inherit',
    });
    if (addPlatform.status !== 0) {
        throw new Error('Could not create the Capacitor Android platform.');
    }
}

console.log('Android platform and web, secure-storage and native TTS assets prepared.');
