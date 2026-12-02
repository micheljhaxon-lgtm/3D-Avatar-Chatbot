'use strict';

describe('Lusy voice-note recorder', () => {
    let getUserMedia;
    let stream;
    let recorderInstances;

    class FakeMediaRecorder {
        static isTypeSupported(type) {
            return type === 'audio/webm;codecs=opus';
        }

        constructor(_stream, options = {}) {
            this.mimeType = options.mimeType || 'audio/webm';
            this.state = 'inactive';
            recorderInstances.push(this);
        }

        start() {
            this.state = 'recording';
        }

        stop() {
            if (this.state === 'inactive') return;
            this.state = 'inactive';
            this.ondataavailable?.({
                data: new Blob(['sample voice note'], { type: this.mimeType }),
            });
            this.onstop?.();
        }
    }

    async function flushMicrotasks() {
        await Promise.resolve();
        await Promise.resolve();
    }

    async function recordShortNote() {
        document.getElementById('voice-note-record').click();
        await flushMicrotasks();
        expect(window.LusyVoiceNotes.isRecording()).toBe(true);
        document.getElementById('voice-note-record').click();
        expect(window.LusyVoiceNotes.isRecording()).toBe(false);
    }

    beforeEach(() => {
        jest.resetModules();
        recorderInstances = [];
        stream = { getTracks: () => [{ stop: jest.fn() }] };
        getUserMedia = jest.fn().mockResolvedValue(stream);

        Object.defineProperty(document, 'readyState', {
            configurable: true,
            value: 'complete',
        });
        document.body.innerHTML = `
            <button id="voice-note-record" type="button"></button>
            <div id="voice-note-preview" class="hidden">
                <span id="voice-note-label"></span>
                <span id="voice-note-duration"></span>
                <audio id="voice-note-audio"></audio>
                <button id="voice-note-send" type="button">Enviar a Lusy</button>
                <button id="voice-note-discard" type="button">Descartar</button>
            </div>
            <p id="recognition-status"></p>
        `;

        Object.defineProperty(navigator, 'mediaDevices', {
            configurable: true,
            value: { getUserMedia },
        });
        global.MediaRecorder = FakeMediaRecorder;
        window.URL.createObjectURL = jest.fn(() => 'blob:lusy-voice-note');
        window.URL.revokeObjectURL = jest.fn();
        window.HTMLMediaElement.prototype.pause = jest.fn();
        window.HTMLMediaElement.prototype.load = jest.fn();

        require('../../src/audio/VoiceNoteRecorder.js');
    });

    afterEach(() => {
        window.dispatchEvent(new Event('beforeunload'));
        jest.clearAllTimers();
        delete global.MediaRecorder;
    });

    test('starts with sending disabled until a recording is ready', () => {
        expect(document.getElementById('voice-note-send').disabled).toBe(true);
        expect(document.getElementById('voice-note-preview').classList.contains('hidden')).toBe(true);
        expect(window.LusyVoiceNotes.getPending()).toBeNull();
    });

    test('enables sending only after recording has produced a playable Blob', async () => {
        await recordShortNote();

        const send = document.getElementById('voice-note-send');
        const player = document.getElementById('voice-note-audio');
        expect(send.disabled).toBe(false);
        expect(window.LusyVoiceNotes.getPending()).toBeInstanceOf(Blob);
        expect(player.src).toContain('blob:lusy-voice-note');
        expect(document.getElementById('voice-note-preview').classList.contains('hidden')).toBe(false);
    });

    test('discarding a note clears the Blob and disables sending again', async () => {
        await recordShortNote();

        document.getElementById('voice-note-discard').click();

        expect(document.getElementById('voice-note-send').disabled).toBe(true);
        expect(window.LusyVoiceNotes.getPending()).toBeNull();
        expect(document.getElementById('voice-note-preview').classList.contains('hidden')).toBe(true);
        expect(window.URL.revokeObjectURL).toHaveBeenCalledWith('blob:lusy-voice-note');
    });

    test('starting a new recording clears and disables the previous preview', async () => {
        await recordShortNote();
        expect(document.getElementById('voice-note-send').disabled).toBe(false);

        document.getElementById('voice-note-record').click();
        expect(document.getElementById('voice-note-send').disabled).toBe(true);
        expect(window.LusyVoiceNotes.getPending()).toBeNull();

        await flushMicrotasks();
        document.getElementById('voice-note-record').click();
    });
});
