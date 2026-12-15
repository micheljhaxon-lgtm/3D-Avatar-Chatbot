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
        expect(speakBody.indexOf('activeCallbacks = options;')).toBeGreaterThan(stopAwait);
    });

    test('checks session freshness after each asynchronous setup step', () => {
        const listenerAwait = speakBody.indexOf('await ensureRangeListener();');
        const checkAfterListener = speakBody.indexOf('if (session !== speechSession) return;', listenerAwait);
        const voiceAwait = speakBody.indexOf('const voices = await getVoices();');
        const checkAfterVoices = speakBody.indexOf('if (session !== speechSession) return;', voiceAwait);
        expect(checkAfterListener).toBeGreaterThan(listenerAwait);
        expect(checkAfterListener).toBeLessThan(voiceAwait);
        expect(checkAfterVoices).toBeGreaterThan(voiceAwait);
    });

    test('suppresses errors from stale interrupted speech so fallback cannot replay old text', () => {
        const catchBlock = speakBody.slice(speakBody.lastIndexOf('} catch (error) {'));
        expect(catchBlock).toContain('if (session !== speechSession) return;');
        expect(catchBlock.indexOf('if (session !== speechSession) return;')).toBeLessThan(
            catchBlock.indexOf('options.onError?.(error)')
        );
        expect(catchBlock.indexOf('if (session !== speechSession) return;')).toBeLessThan(
            catchBlock.indexOf('throw error;')
        );
    });

    test('native stop failures are contained instead of breaking chat', () => {
        const stopBody = source.slice(source.indexOf('async function stop()'), source.indexOf('window.LusyNativeTTS'));
        expect(stopBody).toContain('try {');
        expect(stopBody).toContain('catch (error)');
        expect(stopBody).toContain('Could not stop native speech');
    });
});
