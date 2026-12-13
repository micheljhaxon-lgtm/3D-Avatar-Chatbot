'use strict';

/* global describe, test, expect, beforeEach */

describe('LipSyncEngine Spanish text normalization', () => {
    beforeEach(() => {
        jest.resetModules();
        delete window.NEXUS_LIP_SYNC;
        require('../src/LipSyncEngine.js');
    });

    test('keeps accented vowels and ñ in the phoneme sequence', () => {
        const build = window.NEXUS_LIP_SYNC.buildPhonemeSequence;
        const spanish = build('¡Hola, niña! ¿Cómo estás?');
        const normalized = build('hola nina como estas');

        expect(spanish.length).toBeGreaterThan(0);
        expect(spanish.map((part) => part.viseme)).toEqual(normalized.map((part) => part.viseme));
    });

    test('maps Spanish y as a front-vowel sound', () => {
        const sequence = window.NEXUS_LIP_SYNC.buildPhonemeSequence('hoy', 1);
        expect(sequence[2].viseme).toBe('ee');
    });
});
