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
    (permission) =>
        !manifest.includes('android:name="' + permission + '"') &&
        !manifest.includes("android:name='" + permission + "'")
);
const applicationTag = manifest.match(/^([ \t]*)<application\b/m);
if (!applicationTag) {
    throw new Error('Could not find the application element in AndroidManifest.xml.');
}

if (missing.length) {
    const declarations = missing
        .map((permission) => '    <uses-permission android:name="' + permission + '" />')
        .join('\n');
    manifest = manifest.slice(0, applicationTag.index) + declarations + '\n' + manifest.slice(applicationTag.index);
}

if (!manifest.includes('android.hardware.camera.any')) {
    const updatedApplicationTag = manifest.match(/^([ \t]*)<application\b/m);
    const feature = '    <uses-feature android:name="android.hardware.camera.any" android:required="false" />\n';
    manifest =
        manifest.slice(0, updatedApplicationTag.index) + feature + manifest.slice(updatedApplicationTag.index);
}

writeFileSync(manifestPath, manifest, 'utf8');
console.log('Android camera and microphone permissions are declared.');
