import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';

const isAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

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

async function speak(text, options = {}) {
    if (!isAndroid()) throw new Error('Native Android TTS is not available.');
    const cleanText = String(text || '').trim();
    if (!cleanText) return;
    const voices = await getVoices();
    const lang = options.lang || 'es-ES';
    const preferredURI = options.voiceURI || '';
    let voiceIndex = -1;
    if (preferredURI) {
        voiceIndex = voices.findIndex((voice) => voice.voiceURI === preferredURI || voice.name === preferredURI);
    }
    if (voiceIndex < 0) {
        const base = lang.toLowerCase().split('-')[0];
        voiceIndex = voices.findIndex(
            (voice) => String(voice.lang || '').toLowerCase() === lang.toLowerCase() && voice.localService
        );
        if (voiceIndex < 0)
            voiceIndex = voices.findIndex(
                (voice) =>
                    String(voice.lang || '')
                        .toLowerCase()
                        .startsWith(base) && voice.localService
            );
        if (voiceIndex < 0)
            voiceIndex = voices.findIndex((voice) =>
                String(voice.lang || '')
                    .toLowerCase()
                    .startsWith(base)
            );
    }
    await TextToSpeech.speak({
        text: cleanText,
        lang,
        rate: Number.isFinite(options.rate) ? options.rate : 1,
        pitch: Number.isFinite(options.pitch) ? options.pitch : 1,
        volume: 1,
        ...(voiceIndex >= 0 ? { voice: voiceIndex } : {}),
        queueStrategy: 0,
    });
}

async function stop() {
    if (isAndroid()) await TextToSpeech.stop();
}

window.LusyNativeTTS = { isAvailable: isAndroid, getVoices, speak, stop };
