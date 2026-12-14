import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const manifestPath = join(process.cwd(), 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!existsSync(manifestPath)) {
    throw new Error('AndroidManifest.xml was not found. Run "npx cap add android" first.');
}

let manifest = readFileSync(manifestPath, 'utf8');
const requiredPermissions = [
    'android.permission.CAMERA',
    'android.permission.RECORD_AUDIO',
    'android.permission.MODIFY_AUDIO_SETTINGS',
];
const missing = requiredPermissions.filter(
    (permission) => !new RegExp('android:name=["\\']' + permission + '["\\']').test(manifest)
);

if (missing.length) {
    const declarations = missing
        .map((permission) => '    <uses-permission android:name="' + permission + '" />')
        .join('\n');
    const applicationTag = manifest.match(/^([ \t]*)<application\\b/m);
    if (!applicationTag) {
        throw new Error('Could not find the application element in AndroidManifest.xml.');
    }
    const insertion = declarations + '\n';
    const index = applicationTag.index;
    manifest = manifest.slice(0, index) + insertion + manifest.slice(index);
}

if (!manifest.includes('android.hardware.camera.any')) {
    const applicationTag = manifest.match(/^([ \t]*)<application\\b/m);
    if (applicationTag) {
        const feature = '    <uses-feature android:name="android.hardware.camera.any" android:required="false" />\n';
        manifest = manifest.slice(0, applicationTag.index) + feature + manifest.slice(applicationTag.index);
    }
}

if (missing.length || !readFileSync(manifestPath, 'utf8').includes('android.hardware.camera.any')) {
    writeFileSync(manifestPath, manifest, 'utf8');
}

console.log('Android camera and microphone permissions are declared.');
