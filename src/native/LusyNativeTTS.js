import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';

const isAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

let speechSession = 0;
let rangeListenerPromise = null;
let activeCallbacks = {};

async function getVoices() {
    if (!isAndroid()) return [];
    try {
        const result = await TextToSpeech.getSupportedVoices();
        return Array.isArray(result?.voices) ? result.voices : [];
    } catch (error) {
        console.warn('[LusyNativeTTS] Could not read Android TTS voices:', error);
        return [];
    }
}

async function ensureRangeListener() {
    if (!isAndroid() || typeof TextToSpeech.addListener !== 'function') return;
    if (!rangeListenerPromise) {
        rangeListenerPromise = TextToSpeech.addListener('onRangeStart', (event) => {
            const word = String(event?.spokenWord || '').trim();
            if (!word) return;
            try {
                activeCallbacks.onWord?.(word, event);
            } catch (error) {
                console.warn('[LusyNativeTTS] Word callback failed:', error);
            }
        }).catch((error) => {
            rangeListenerPromise = null;
            console.warn('[LusyNativeTTS] Word-boundary events are unavailable:', error);
            return null;
        });
    }
    return rangeListenerPromise;
}

async function speak(text, options = {}) {
    if (!isAndroid()) throw new Error('Native Android TTS is not available.');
    const cleanText = String(text || '').trim();
    if (!cleanText) return;

    // Claim the new session before awaiting native work. If two replies arrive close
    // together, the older request must never win merely because its stop() resolves later.
    const session = ++speechSession;
    activeCallbacks = {};
    try {
        await TextToSpeech.stop();
    } catch (error) {
        console.warn('[LusyNativeTTS] Could not interrupt previous speech:', error);
    }
    if (session !== speechSession) return;

    activeCallbacks = options;
    await ensureRangeListener();
    if (session !== speechSession) return;

    const voices = await getVoices();
    if (session !== speechSession) return;
    const lang = options.lang || 'es-ES';
    const preferredURI = options.voiceURI || '';
    let voiceIndex = preferredURI
        ? voices.findIndex((voice) => voice.voiceURI === preferredURI || voice.name === preferredURI)
        : -1;
    if (voiceIndex < 0) {
        const base = lang.toLowerCase().split('-')[0];
        voiceIndex = voices.findIndex(
            (voice) => String(voice.lang || '').toLowerCase() === lang.toLowerCase() && voice.localService
        );
        if (voiceIndex < 0) {
            voiceIndex = voices.findIndex(
                (voice) =>
                    String(voice.lang || '')
                        .toLowerCase()
                        .startsWith(base) && voice.localService
            );
        }
        if (voiceIndex < 0) {
            voiceIndex = voices.findIndex((voice) =>
                String(voice.lang || '')
                    .toLowerCase()
                    .startsWith(base)
            );
        }
    }

    try {
        await TextToSpeech.speak({
            text: cleanText,
            lang,
            rate: Number.isFinite(options.rate) ? options.rate : 1,
            pitch: Number.isFinite(options.pitch) ? options.pitch : 1,
            volume: 1,
            ...(voiceIndex >= 0 ? { voice: voiceIndex } : {}),
            queueStrategy: 0,
        });
        if (session === speechSession) options.onEnd?.();
    } catch (error) {
        // A newer turn intentionally interrupted this utterance. Do not rethrow it:
        // the caller would mistake cancellation for a TTS failure and speak stale text
        // again through the Web Speech fallback.
        if (session !== speechSession) return;
        options.onError?.(error);
        throw error;
    } finally {
        if (session === speechSession) activeCallbacks = {};
    }
}

async function stop() {
    speechSession += 1;
    activeCallbacks = {};
    if (!isAndroid()) return;
    try {
        await TextToSpeech.stop();
    } catch (error) {
        // A stop failure must not break message handling or the next speech attempt.
        console.warn('[LusyNativeTTS] Could not stop native speech:', error);
    }
}

window.LusyNativeTTS = { isAvailable: isAndroid, getVoices, speak, stop };
