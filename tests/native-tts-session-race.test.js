'use strict';

const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.resolve(__dirname, '../src/native/LusyNativeTTS.js'), 'utf8');
const speakBody = source.slice(source.indexOf('async function speak('), source.indexOf('async function stop()'));

describe('native TTS session ordering', () => {
    test('claims a speech session before awaiting native stop', () => {
        const sessionClaim = speakBody.indexOf('const session = ++speechSession;');
        const stopAwait = speakBody.indexOf('await TextToSpeech.stop();');
        expect(sessionClaim).toBeGreaterThan(-1);
        expect(stopAwait).toBeGreaterThan(sessionClaim);
        expect(speakBody).not.toContain('await stop();');
    });

    test('checks session freshness after each asynchronous setup step', () => {
        expect(speakBody).toContain('if (session !== speechSession) return;');
        expect(speakBody.indexOf('if (session !== speechSession) return;')).toBeLessThan(speakBody.indexOf('await ensureRangeListener();'));
        expect(speakBody.lastIndexOf('if (session !== speechSession) return;')).toBeLessThan(speakBody.indexOf('const voices = await getVoices();'));
    });

    test('native stop failures are contained instead of breaking chat', () => {
        const stopBody = source.slice(source.indexOf('async function stop()'), source.indexOf('window.LusyNativeTTS'));
        expect(stopBody).toContain('try {');
        expect(stopBody).toContain('catch (error)');
        expect(stopBody).toContain('Could not stop native speech');
    });
});
