/**
 * Spanish-language emotion detection for Lusy's conversational responses.
 */

/* global describe, test, expect */

const fs = require('fs');
const path = require('path');

const presets = fs.readFileSync(path.resolve(__dirname, '../src/AnimationPresets.js'), 'utf8');
const emotionEngine = fs.readFileSync(path.resolve(__dirname, '../src/EmotionEngine.js'), 'utf8');

eval(presets);
eval(emotionEngine);

describe('EmotionEngine Spanish keyword detection', () => {
    test.each([
        ['¡Me alegra muchísimo, qué genial!', 'happy'],
        ['Esto es increíble y emocionante', 'excited'],
        ['Lo siento mucho, sé que es difícil', 'sad'],
        ['Quizás depende, déjame pensarlo', 'thinking'],
        ['En serio, qué sorpresa tan inesperada', 'surprised'],
        ['Esto es inaceptable y frustrante', 'angry'],
    ])('detects %s as %s', (text, expected) => {
        const result = window.NEXUS_EMOTION_ENGINE.analyze(text);
        expect(result.detected).toBe(expected);
        expect(result.source).toBe('keyword');
    });
});
