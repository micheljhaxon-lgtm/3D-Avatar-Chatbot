const fs = require('fs');
const path = require('path');

describe('native Android speech interruption', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');

    test('new user messages stop native TTS before starting a new turn', () => {
        expect(source).toMatch(/async function handleUserMessage\(text\)\s*\{\s*__nexusStopNativeSpeech\(\);/);
    });

    test('opening the microphone stops native TTS before recognition starts', () => {
        expect(source).toMatch(/function startVoiceInput\(\)\s*\{\s*__nexusStopNativeSpeech\(\);/);
    });

    test('the interrupt helper stops native TTS and lip sync safely', () => {
        expect(source).toContain('window.LusyNativeTTS?.stop?.()');
        expect(source).toContain('window.NEXUS_LIP_SYNC?.stop?.()');
        expect(source).toContain('window.NEXUS_VIEWER?.avatarManager?.vrmLoader?.stopLipSync?.()');
    });
});
