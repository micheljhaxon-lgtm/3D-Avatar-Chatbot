/* Lusy VoiceNoteRecorder — independent voice-note capture and preview.
 * Does not replace speech-to-text, TTS, or the existing microphone button.
 * Emits "lusy-voice-note-ready" with the Blob; main.js handles explicit sending to Gemini.
 */
(function (global) {
    'use strict';
    const MAX_DURATION_MS = 120000;
    const MAX_BYTES = 15 * 1024 * 1024;

    function init() {
        const button = document.getElementById('voice-note-record');
        const preview = document.getElementById('voice-note-preview');
        const player = document.getElementById('voice-note-audio');
        const discard = document.getElementById('voice-note-discard');
        const send = document.getElementById('voice-note-send');
        const label = document.getElementById('voice-note-label');
        const durationLabel = document.getElementById('voice-note-duration');
        const status = document.getElementById('recognition-status');
        if (!button || !preview || !player || !discard) return;

        let recorder = null, stream = null, chunks = [], startedAt = 0, limitTimer = null, objectUrl = null, pendingBlob = null;
        const setStatus = (message) => { if (status) status.textContent = message; };
        const formatTime = (ms) => {
            const seconds = Math.max(0, Math.floor(ms / 1000));
            return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
        };
        const releaseStream = () => { if (stream) stream.getTracks().forEach((track) => track.stop()); stream = null; };
        const clearPreview = () => {
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            objectUrl = null; pendingBlob = null; player.pause(); player.removeAttribute('src'); player.load();
            preview.classList.add('hidden'); durationLabel.textContent = '00:00';
            if (send) send.disabled = true;
        };
        clearPreview();

        function stopRecording() {
            if (limitTimer) global.clearTimeout(limitTimer);
            limitTimer = null;
            if (recorder && recorder.state !== 'inactive') recorder.stop();
        }
        async function startRecording() {
            if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
                setStatus('Este dispositivo no permite grabar audio desde la app.'); return;
            }
            clearPreview(); button.disabled = true; setStatus('Solicitando permiso del micrófono…');
            try {
                stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
                const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
                const mimeType = candidates.find((type) => MediaRecorder.isTypeSupported?.(type));
                recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
                chunks = [];
                recorder.ondataavailable = (event) => { if (event.data && event.data.size) chunks.push(event.data); };
                recorder.onerror = () => {
                    releaseStream(); button.disabled = false; button.classList.remove('is-recording');
                    setStatus('No se pudo completar la grabación.');
                };
                recorder.onstop = () => {
                    releaseStream(); button.disabled = false; button.classList.remove('is-recording');
                    button.setAttribute('aria-label', 'Grabar otra nota de voz');
                    const elapsed = global.performance.now() - startedAt;
                    const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || 'audio/webm' });
                    chunks = [];
                    if (!blob.size) { setStatus('La grabación quedó vacía. Inténtalo de nuevo.'); return; }
                    if (blob.size > MAX_BYTES) { setStatus('La nota supera el límite de 15 MB. Graba un audio más corto.'); return; }
                    pendingBlob = blob; objectUrl = URL.createObjectURL(blob); player.src = objectUrl;
                    preview.classList.remove('hidden');
                    if (send) send.disabled = false;
                    durationLabel.textContent = formatTime(elapsed);
                    label.textContent = 'Nota de voz lista para revisar';
                    setStatus('Escucha la nota y pulsa “Enviar a Lusy” cuando esté lista.');
                    global.dispatchEvent(new CustomEvent('lusy-voice-note-ready', { detail: { blob, mimeType: blob.type, size: blob.size, durationMs: elapsed } }));
                };
                startedAt = global.performance.now(); recorder.start(250); button.disabled = false;
                button.classList.add('is-recording'); button.setAttribute('aria-label', 'Detener grabación');
                setStatus('Grabando nota de voz… toca el botón rojo para terminar (máximo 2 minutos).');
                limitTimer = global.setTimeout(stopRecording, MAX_DURATION_MS);
            } catch (error) {
                releaseStream(); button.disabled = false;
                const denied = error?.name === 'NotAllowedError' || error?.name === 'SecurityError';
                setStatus(denied ? 'Permite el acceso al micrófono para grabar una nota.' : 'No se pudo abrir el micrófono. Comprueba que no esté ocupado.');
            }
        }
        button.addEventListener('click', () => {
            if (recorder && recorder.state === 'recording') stopRecording();
            else startRecording();
        });
        discard.addEventListener('click', () => {
            clearPreview();
            setStatus('Nota de voz descartada.');
        });
        global.addEventListener('beforeunload', () => {
            if (limitTimer) global.clearTimeout(limitTimer);
            if (recorder && recorder.state !== 'inactive') recorder.stop();
            releaseStream(); if (objectUrl) URL.revokeObjectURL(objectUrl);
        });
        global.LusyVoiceNotes = Object.freeze({
            getPending: () => pendingBlob,
            clearPreview,
            discard: clearPreview,
            setSendEnabled: (enabled) => { if (send) send.disabled = !enabled; },
            isRecording: () => Boolean(recorder && recorder.state === 'recording')
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
})(window);
