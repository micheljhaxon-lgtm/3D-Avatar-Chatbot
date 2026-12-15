'use strict';

/**
 * An empty completion is a failed turn, not a line she said (P19).
 *
 * All five providers used to write it off the same way:
 *
 *     return data.choices?.[0]?.message?.content || 'No response';
 *
 * `'No response'` then travelled down the pipe a reply travels down. It was drawn as a chat
 * bubble, written into the history the next request reads, and **spoken out loud**. Inside a
 * Private session it arrived under a `HER` label, which is how it was reported: a transcript
 * reading
 *
 *     HER   I would like this to feel unhurried and a little charged…
 *     YOU   This is good.
 *     HER   No response
 *
 * The cause underneath it was the token cap — 96 for that turn plus 48 for the `<choices>` block,
 * against a reasoning model that spends its thinking from the same allowance and had not reached
 * a visible token yet. Two separate faults, and the first one hid the second: without
 * `finish_reason` nothing distinguished "cut off at the cap" from "the model had nothing to say",
 * so there was no way to tell a configuration problem from a provider problem.
 *
 * These pin the half that belongs to `LLMManager`. `PrivateTurnDirector` owns the cap, and
 * `private-turn-director.test.js` pins the floor that stops it happening again.
 */

/* global describe, test, expect, beforeAll, afterEach, jest */

let mgr;
let warned;

beforeAll(() => {
    global.window = global.window || {};
    window.localStorage = window.localStorage || {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
    };
    jest.isolateModules(() => {
        require('../src/LLMManager.js');
    });
    const LLMManager = window.LLMManager || global.LLMManager;
    mgr = new LLMManager();
});

afterEach(() => {
    if (warned) warned.mockRestore();
    warned = null;
    delete global.fetch;
});

/**
 * Answer one request with this JSON, the way a provider would.
 *
 * `_hasProxy()` is false with no settings, so the providers take the direct `fetch` branch.
 */
function answerWith(payload) {
    global.fetch = jest.fn(() =>
        Promise.resolve({
            ok: true,
            json: () => Promise.resolve(payload),
            text: () => Promise.resolve(JSON.stringify(payload)),
        })
    );
}

/** The five chat paths, each with the shape its own provider returns. */
const PROVIDERS = [
    {
        name: 'OpenAI',
        call: () => mgr._chatOpenAI('hi', 'rules'),
        empty: { choices: [{ message: { content: '' }, finish_reason: 'length' }] },
        blank: { choices: [{ message: { content: '  \n\n ' }, finish_reason: 'stop' }] },
        good: { choices: [{ message: { content: 'a real answer' }, finish_reason: 'stop' }] },
        cut: { choices: [{ message: { content: 'half a sen' }, finish_reason: 'length' }] },
        settings: {
            openai: { api_key: 'sk-test0000000000000000', model: 'm', base_url: 'https://example.invalid/v1' },
        },
    },
    {
        name: 'Claude',
        call: () => mgr._chatClaude('hi', 'rules'),
        empty: { content: [{ text: '' }], stop_reason: 'max_tokens' },
        blank: { content: [{ text: '   ' }], stop_reason: 'end_turn' },
        good: { content: [{ text: 'a real answer' }], stop_reason: 'end_turn' },
        cut: { content: [{ text: 'half a sen' }], stop_reason: 'max_tokens' },
        settings: { claude: { api_key: 'sk-ant-test0000000000000', model: 'm', base_url: 'https://example.invalid' } },
    },
    {
        name: 'OllaBridge',
        call: () => mgr._chatOllaBridge('hi', 'rules'),
        empty: { choices: [{ message: { content: '' }, finish_reason: 'length' }] },
        blank: { choices: [{ message: { content: '\n' }, finish_reason: 'stop' }] },
        good: { choices: [{ message: { content: 'a real answer' }, finish_reason: 'stop' }] },
        cut: { choices: [{ message: { content: 'half a sen' }, finish_reason: 'length' }] },
        settings: { ollabridge: { api_key: 'obk-test', model: 'free-best', base_url: 'https://example.invalid' } },
    },
    {
        name: 'NVIDIA Nemotron',
        call: () => mgr._chatCompatible('nvidia', 'hi', 'rules'),
        empty: { choices: [{ message: { content: '' }, finish_reason: 'length' }] },
        blank: { choices: [{ message: { content: '  ' }, finish_reason: 'stop' }] },
        good: { choices: [{ message: { content: 'a real answer' }, finish_reason: 'stop' }] },
        cut: { choices: [{ message: { content: 'half a sen' }, finish_reason: 'length' }] },
        settings: {
            nvidia: {
                api_key: 'nvapi-test000000000000000000',
                model: 'nvidia/nemotron-3-nano-30b-a3b',
                base_url: 'https://integrate.api.nvidia.com/v1',
            },
        },
    },
];

function configure(provider) {
    Object.assign(mgr._settings, provider.settings);
}

describe('the string "No response" is gone from every provider', () => {
    test('it is not in the source any more', () => {
        // Blunt on purpose. The defect was one fallback repeated five times, and a sixth provider
        // added later would reach for the same idiom.
        // eslint-disable-next-line global-require
        const fs = require('fs');
        // eslint-disable-next-line global-require
        const path = require('path');
        const source = fs.readFileSync(path.join(__dirname, '../src/LLMManager.js'), 'utf8');
        const returns = source
            .split('\n')
            // Code only. The header of `EmptyCompletionError` quotes the old line to say what it
            // replaced, and a test that forbade the explanation would be the wrong lesson.
            .filter((line) => !/^\s*(?:\*|\/\/)/.test(line))
            .filter((line) => /return\b.*'No response'/.test(line));
        expect(returns).toEqual([]);
    });
});

describe.each(PROVIDERS)('$name', (provider) => {
    test('an empty completion throws instead of becoming dialogue', async () => {
        configure(provider);
        answerWith(provider.empty);
        await expect(provider.call()).rejects.toMatchObject({ name: 'EmptyCompletionError' });
    });

    test('and whitespace counts as empty, because a blank bubble reads as a crash', async () => {
        configure(provider);
        answerWith(provider.blank);
        await expect(provider.call()).rejects.toMatchObject({ name: 'EmptyCompletionError' });
    });

    test('the error says it was the token cap, which is the actionable case', async () => {
        configure(provider);
        answerWith(provider.empty);
        let caught = null;
        try {
            await provider.call();
        } catch (error) {
            caught = error;
        }
        expect(caught).not.toBeNull();
        expect(caught.cutOff).toBe(true);
        expect(caught.message).toMatch(/token limit/i);
        // The number is in the message, because "raise the cap" is useless advice without it.
        expect(caught.budget).toBeGreaterThan(0);
        expect(caught.message).toContain(String(caught.budget));
    });

    test('a real answer comes back untouched', async () => {
        configure(provider);
        answerWith(provider.good);
        await expect(provider.call()).resolves.toBe('a real answer');
    });

    test('an answer cut off mid-sentence is kept, and warned about', async () => {
        // Keeping it is right — half a sentence beats none — but silence about it is not. The same
        // misconfiguration one token later is invisible otherwise.
        configure(provider);
        warned = jest.spyOn(console, 'warn').mockImplementation(() => {});
        answerWith(provider.cut);
        await expect(provider.call()).resolves.toBe('half a sen');
        expect(warned).toHaveBeenCalled();
        expect(String(warned.mock.calls[0][0])).toMatch(/token limit/i);
    });
});

describe('NVIDIA Nemotron compatibility', () => {
    test('uses the NVIDIA OpenAI-compatible endpoint and bearer authentication', async () => {
        configure(PROVIDERS[PROVIDERS.length - 1]);
        answerWith({ choices: [{ message: { content: 'Nemotron is ready.' }, finish_reason: 'stop' }] });
        await expect(mgr._sendToProvider('nvidia', 'hi', 'rules')).resolves.toBe('Nemotron is ready.');
        expect(global.fetch).toHaveBeenCalledWith(
            'https://integrate.api.nvidia.com/v1/chat/completions',
            expect.objectContaining({
                method: 'POST',
                headers: expect.objectContaining({
                    Authorization: 'Bearer nvapi-test000000000000000000',
                }),
            })
        );
    });
});

describe('Android secure storage and Gemini authentication', () => {
    afterEach(() => {
        delete global.LusyIsNative;
        delete global.LusySecureStorage;
        mgr._storageReady = Promise.resolve();
        mgr._savePromise = Promise.resolve();
        mgr._secureStorageError = null;
    });

    test('does not send provider requests when Android secure storage initialization fails', async () => {
        global.LusyIsNative = true;
        global.LusySecureStorage = {};
        mgr._settings.provider = 'gemini';
        mgr._settings.fallback = { enabled: false };
        mgr._storageReady = Promise.reject(new Error('Keystore unavailable'));
        mgr._storageReady.catch(() => {});
        global.fetch = jest.fn();

        await expect(mgr.sendMessage('hello', 'rules')).rejects.toThrow(/Keystore unavailable/i);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test('does not send provider requests when secure credential saving fails', async () => {
        global.LusyIsNative = true;
        global.LusySecureStorage = {};
        mgr._settings.provider = 'gemini';
        mgr._settings.fallback = { enabled: false };
        mgr._storageReady = Promise.resolve();
        mgr._savePromise = Promise.reject(new Error('Secure write failed'));
        mgr._savePromise.catch(() => {});
        global.fetch = jest.fn();

        await expect(mgr.sendMessage('hello', 'rules')).rejects.toThrow(/Secure write failed/i);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test('migrates legacy Android credentials into secure storage and strips local copies', async () => {
        global.LusyIsNative = true;
        const secureSet = jest.fn().mockResolvedValue(undefined);
        global.LusySecureStorage = {
            get: jest.fn().mockResolvedValue(null),
            set: secureSet,
        };
        mgr._settings.openai = {
            api_key: 'legacy-openai-secret',
            model: 'gpt-test',
            base_url: 'https://api.openai.com',
        };
        localStorage.clear();

        await mgr._hydrateSecureSettings();

        expect(secureSet).toHaveBeenCalledWith(
            'llm_settings',
            expect.objectContaining({
                openai: expect.objectContaining({ api_key: 'legacy-openai-secret' }),
            })
        );
        const persisted = JSON.parse(localStorage.getItem('nexus_llm_settings'));
        expect(persisted.openai.api_key).toBe('');
        expect(persisted.openai.model).toBe('gpt-test');
    });

    test('uses secure credentials instead of stale localStorage secrets on Android', async () => {
        global.LusyIsNative = true;
        const secureSettings = {
            provider: 'openai',
            openai: { api_key: 'keystore-secret', model: 'gpt-secure', base_url: 'https://api.openai.com' },
        };
        global.LusySecureStorage = {
            get: jest.fn().mockResolvedValue(secureSettings),
            set: jest.fn().mockResolvedValue(undefined),
        };
        mgr._settings.openai = {
            api_key: 'stale-local-secret',
            model: 'gpt-stale',
            base_url: 'https://api.openai.com',
        };
        localStorage.setItem(
            'nexus_llm_settings',
            JSON.stringify({ openai: { api_key: 'stale-local-secret', model: 'gpt-stale' } })
        );

        await mgr._hydrateSecureSettings();

        expect(mgr._settings.openai.api_key).toBe('keystore-secret');
        const persisted = JSON.parse(localStorage.getItem('nexus_llm_settings'));
        expect(persisted.openai.api_key).toBe('');
    });

    test('sends the Gemini API key in x-goog-api-key, never in the URL', async () => {
        mgr._settings.gemini = {
            api_key: 'gemini-test-key',
            model: 'gemini-test-model',
            base_url: 'https://generativelanguage.googleapis.com',
        };
        answerWith({
            candidates: [{ content: { parts: [{ text: 'Gemini is ready.' }] }, finishReason: 'STOP' }],
        });

        await expect(mgr._chatGemini('hello', 'rules')).resolves.toBe('Gemini is ready.');
        const [url, options] = global.fetch.mock.calls[0];
        expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-test-model:generateContent');
        expect(url).not.toContain('key=');
        expect(options.headers['x-goog-api-key']).toBe('gemini-test-key');
    });
});

describe('OllaBridge reasoning models', () => {
    const read = (message) => window.LLMManager.visibleMessageText(message);

    test('empty final content cannot surface provider reasoning', () => {
        expect(read({ content: null, reasoning: 'PRIVATE HIDDEN REASONING' })).toBe('');
        expect(read({ content: '', reasoning_content: 'PRIVATE HIDDEN REASONING' })).toBe('');
        expect(read({ content: null, reasoning_details: [{ summary: 'PRIVATE HIDDEN REASONING' }] })).toBe('');
    });

    test('content wins when both channels have text, so the thought is not spoken', () => {
        expect(read({ content: 'OK', reasoning: 'The user wants the word OK.' })).toBe('OK');
    });

    test('a parts array is text, not an object string and not a throw', () => {
        expect(
            read({
                content: [
                    { type: 'reasoning', text: 'draft' },
                    { type: 'text', text: 'Hello.' },
                ],
            })
        ).toBe('Hello.');
    });

    test('a think block is not the reply, and the sentence after it is', () => {
        expect(read({ content: '<think>planning the greeting</think>\n\nHello.' })).toBe('Hello.');
    });

    test('a harmony final channel is the reply', () => {
        expect(
            read({
                content: '<|channel|>analysis<|message|>draft<|end|><|channel|>final<|message|>Hello.<|return|>',
            })
        ).toBe('Hello.');
    });

    test('a reasoning-only provider response is an empty completion error', async () => {
        configure(PROVIDERS[2]);
        answerWith({
            choices: [{ message: { content: '', reasoning: 'HIDDEN REASONING' }, finish_reason: 'stop' }],
        });
        await expect(mgr._chatOllaBridge('hi', 'rules')).rejects.toMatchObject({ name: 'EmptyCompletionError' });
    });

    test('the structured path also refuses to convert reasoning into a visible answer', async () => {
        configure(PROVIDERS[2]);
        answerWith({
            choices: [{ message: { content: null, reasoning_content: 'HIDDEN REASONING' }, finish_reason: 'stop' }],
        });
        await expect(mgr._chatOllaBridgeStructured('hi', 'rules', [])).rejects.toMatchObject({
            name: 'EmptyCompletionError',
        });
    });

    test('still empty when the only text was a thought', async () => {
        configure(PROVIDERS[2]);
        answerWith({
            choices: [{ message: { content: '<think>nothing else</think>', reasoning: '' }, finish_reason: 'length' }],
        });
        await expect(mgr._chatOllaBridge('hi', 'rules')).rejects.toMatchObject({
            name: 'EmptyCompletionError',
            cutOff: true,
        });
    });

    test('BridgeResponseAdapter does not use reasoning as dialogue', () => {
        require('../src/BridgeResponseAdapter.js');
        const hidden = window.BridgeResponseAdapter.normalizeResponse({
            choices: [{ message: { content: '', reasoning: 'HIDDEN REASONING' } }],
        });
        expect(hidden.text).toBe('');
        const final = window.BridgeResponseAdapter.normalizeResponse({
            choices: [{ message: { content: 'A real final answer.', reasoning: 'HIDDEN REASONING' } }],
        });
        expect(final.text).toBe('A real final answer.');
    });
});

describe('NVIDIA Nemotron NIM request contract', () => {
    test('uses the official OpenAI-compatible endpoint and bearer authentication', async () => {
        mgr._settings.nvidia = {
            api_key: 'nvapi-test-key',
            model: 'nvidia/nemotron-3.5-bolt-e4b',
            base_url: 'https://integrate.api.nvidia.com/v1',
        };
        mgr._settings.proxy = { enable_proxy: true, proxy_url: '/api/proxy' };
        answerWith({
            choices: [{ message: { content: 'Nemotron is ready.' }, finish_reason: 'stop' }],
        });

        await expect(mgr._chatCompatible('nvidia', 'hello', 'You are Lusy.')).resolves.toBe('Nemotron is ready.');

        const [url, options] = global.fetch.mock.calls[0];
        const forwarded = JSON.parse(options.body);
        expect(url).toBe('/api/proxy');
        expect(forwarded.url).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
        expect(forwarded.method).toBe('POST');
        expect(forwarded.headers.Authorization).toBe('Bearer nvapi-test-key');
        expect(forwarded.body.model).toBe('nvidia/nemotron-3.5-bolt-e4b');
    });

    test('loads the NVIDIA model catalogue through the configured proxy', async () => {
        mgr._settings.nvidia = {
            api_key: 'nvapi-test-key',
            model: 'nvidia/nemotron-3.5-bolt-e4b',
            base_url: 'https://integrate.api.nvidia.com/v1',
        };
        mgr._settings.proxy = { enable_proxy: true, proxy_url: '/api/proxy' };
        answerWith({ data: [{ id: 'nvidia/nemotron-3.5-bolt-e4b' }] });

        await expect(mgr._fetchCompatibleModels('nvidia')).resolves.toMatchObject({
            models: ['nvidia/nemotron-3.5-bolt-e4b'],
            error: null,
        });

        const [url, options] = global.fetch.mock.calls[0];
        const forwarded = JSON.parse(options.body);
        expect(url).toBe('/api/proxy');
        expect(forwarded.url).toBe('https://integrate.api.nvidia.com/v1/models');
        expect(forwarded.method).toBe('GET');
        expect(forwarded.headers.Authorization).toBe('Bearer nvapi-test-key');
    });
});
