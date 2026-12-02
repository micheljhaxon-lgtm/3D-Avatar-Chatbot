/**
 * AppLanguage.js — One language for the whole conversation.
 *
 * Industry pattern (ChatGPT / Google Assistant): a single GENERAL ▸ Language
 * setting that cascades to every layer, applied LIVE (no reload):
 *
 *   EARS   — STT recognition language (main mic + companion 🎤 + live call +
 *            wake pass, via SpeechService.sttConfig and SpeechSettings.lang)
 *   VOICE  — TTS voice re-selection for the language (keeps gender pref;
 *            clears an exact voice pick that no longer matches)
 *   BRAIN  — an LLM directive appended to every system prompt so replies are
 *            reliably in the chosen language (models only *usually* mirror)
 *   UI     — companion status strings (Listening…, standby pill, toasts)
 *            localized via AppLanguage.t()
 *
 * The per-layer dropdowns (SPEECH ▸ LANGUAGE, STT LANGUAGE) remain as expert
 * overrides: changing one diverges that layer until the master is changed
 * again, which re-syncs everything. Divergence is surfaced under the master.
 *
 * Additive module: no existing function is modified; the LLM directive is
 * attached by wrapping _nexusLLM.sendMessage(+Structured) once at boot.
 */
(function () {
    'use strict';

    /* ------------------------------------------------------------------ */
    /* Language table: name, LLM directive, localized companion strings.  */
    /* ------------------------------------------------------------------ */
    const LANGS = {
        'en-US': {
            name: 'English (US)',
            directive: 'Always respond in English unless the user explicitly asks for another language.',
            t: {
                listening: '🎙️ Listening…',
                thinking: '💭 Thinking…',
                speaking: '🗣️ Speaking…',
                standby: '💤 Say the wake word',
                imListening: '👋 I’m listening',
                standingBy: '💤 Standing by — say the wake word to talk',
                langChanged: 'Language set to English',
            },
        },
        'en-GB': {
            name: 'English (UK)',
            directive: 'Always respond in English unless the user explicitly asks for another language.',
            t: null, // same as en-US
        },
        'es-ES': {
            name: 'Español',
            directive:
                'Responde siempre en español, sin importar el idioma en que escriba el usuario, salvo que pida explícitamente otro idioma.',
            t: {
                listening: '🎙️ Escuchando…',
                thinking: '💭 Pensando…',
                speaking: '🗣️ Hablando…',
                standby: '💤 Di la palabra de activación',
                imListening: '👋 Te escucho',
                standingBy: '💤 En espera — di la palabra de activación para hablar',
                langChanged: 'Idioma cambiado a Español',
            },
        },
        'it-IT': {
            name: 'Italiano',
            directive:
                'Rispondi sempre in italiano, indipendentemente dalla lingua dell’utente, salvo richiesta esplicita.',
            t: {
                listening: '🎙️ In ascolto…',
                thinking: '💭 Sto pensando…',
                speaking: '🗣️ Sto parlando…',
                standby: '💤 Di’ la parola di attivazione',
                imListening: '👋 Ti ascolto',
                standingBy: '💤 In attesa — di’ la parola di attivazione per parlare',
                langChanged: 'Lingua impostata su Italiano',
            },
        },
        'fr-FR': {
            name: 'Français',
            directive:
                'Réponds toujours en français, quelle que soit la langue de l’utilisateur, sauf demande explicite.',
            t: {
                listening: '🎙️ À l’écoute…',
                thinking: '💭 Réflexion…',
                speaking: '🗣️ Je parle…',
                standby: '💤 Dites le mot d’activation',
                imListening: '👋 Je vous écoute',
                standingBy: '💤 En veille — dites le mot d’activation pour parler',
                langChanged: 'Langue définie sur Français',
            },
        },
        'de-DE': {
            name: 'Deutsch',
            directive:
                'Antworte immer auf Deutsch, unabhängig von der Sprache des Nutzers, außer er bittet ausdrücklich um eine andere.',
            t: {
                listening: '🎙️ Ich höre zu…',
                thinking: '💭 Denke nach…',
                speaking: '🗣️ Ich spreche…',
                standby: '💤 Sag das Aktivierungswort',
                imListening: '👋 Ich höre',
                standingBy: '💤 Bereitschaft — sag das Aktivierungswort zum Sprechen',
                langChanged: 'Sprache auf Deutsch eingestellt',
            },
        },
        'pt-BR': {
            name: 'Português (BR)',
            directive: 'Responda sempre em português, independentemente do idioma do usuário, salvo pedido explícito.',
            t: {
                listening: '🎙️ Ouvindo…',
                thinking: '💭 Pensando…',
                speaking: '🗣️ Falando…',
                standby: '💤 Diga a palavra de ativação',
                imListening: '👋 Estou ouvindo',
                standingBy: '💤 Em espera — diga a palavra de ativação para falar',
                langChanged: 'Idioma definido para Português',
            },
        },
        'ja-JP': {
            name: '日本語',
            directive: 'ユーザーの言語に関わらず、明示的に他言語を求められない限り、常に日本語で応答してください。',
            t: {
                listening: '🎙️ 聞いています…',
                thinking: '💭 考え中…',
                speaking: '🗣️ 話しています…',
                standby: '💤 ウェイクワードを言ってください',
                imListening: '👋 聞いています',
                standingBy: '💤 待機中 — ウェイクワードで話しかけてください',
                langChanged: '言語を日本語に設定しました',
            },
        },
        'ko-KR': {
            name: '한국어',
            directive: '사용자의 언어와 관계없이, 명시적으로 다른 언어를 요청하지 않는 한 항상 한국어로 응답하세요.',
            t: {
                listening: '🎙️ 듣는 중…',
                thinking: '💭 생각 중…',
                speaking: '🗣️ 말하는 중…',
                standby: '💤 호출어를 말하세요',
                imListening: '👋 듣고 있어요',
                standingBy: '💤 대기 중 — 호출어로 말을 걸어주세요',
                langChanged: '언어가 한국어로 설정되었습니다',
            },
        },
        'zh-CN': {
            name: '中文',
            directive: '无论用户使用什么语言，除非明确要求，始终用中文回答。',
            t: {
                listening: '🎙️ 正在聆听…',
                thinking: '💭 思考中…',
                speaking: '🗣️ 正在说话…',
                standby: '💤 说出唤醒词',
                imListening: '👋 我在听',
                standingBy: '💤 待机中 — 说唤醒词即可对话',
                langChanged: '语言已设置为中文',
            },
        },
    };

    const AppLanguage = {
        get code() {
            return (
                localStorage.getItem('app_lang') || 'es-ES'
            );
        },

        /** Localized companion string; falls back to English. */
        t(key) {
            const pack = LANGS[this.code]?.t || LANGS['en-US'].t;
            return pack[key] || LANGS['en-US'].t[key] || '';
        },

        /** LLM directive for the chosen language. */
        directive() {
            return LANGS[this.code]?.directive || LANGS['en-US'].directive;
        },

        /**
         * The cascade: apply the master language to every layer, live.
         * Called on user change and once at boot (to heal divergence drift).
         */
        apply(code, { announce = false } = {}) {
            if (!LANGS[code]) return;
            const previous = this.code;
            try {
                localStorage.setItem('app_lang', code);
            } catch (_) {}

            // EARS — STT config (main mic) + SpeechSettings (companion resolver).
            try {
                window.SpeechService?.saveSTTConfig?.({ language: code });
                window.SpeechService?.setRecognitionOptions?.({ lang: code });
            } catch (_) {}
            try {
                localStorage.setItem('speech_lang', code);
                if (window.SpeechSettings) window.SpeechSettings.lang = code;
                // An exact voice pinned for another language wins over every
                // language rule in pickBestVoice(), so it must go unless we can
                // POSITIVELY confirm it speaks the new language. Requiring the
                // voice object to be found first was wrong twice over: the list
                // is populated asynchronously (empty on an early switch), and a
                // pin can outlive the voice it names — in both cases the stale
                // pin survived and kept reading Spanish with an English voice.
                const uri = localStorage.getItem('speech_voice_uri') || '';
                if (uri) {
                    const base = code.slice(0, 2).toLowerCase();
                    const v = window.speechSynthesis?.getVoices?.().find((x) => x.voiceURI === uri);
                    const confirmedMatch = !!v && String(v.lang).toLowerCase().startsWith(base);
                    if (!confirmedMatch) {
                        localStorage.removeItem('speech_voice_uri');
                        if (window.SpeechSettings) window.SpeechSettings.voiceURI = '';
                    }
                }
            } catch (_) {}

            // VOICE (Piper) — the engine keeps whatever voiceId was saved, so
            // it must follow the language too: pick the best catalog voice for
            // the new language honoring the female/male preference (the
            // catalog lists female voices first per language).
            try {
                const cat = window.PiperWasmTTSProvider?.getVoices?.() || [];
                if (cat.length) {
                    const base = code.slice(0, 2).toLowerCase();
                    // Read the LIVE object main.js uses (now published on window)
                    // so the cascade can't disagree with pickBestVoice(); its
                    // initialization default is 'female'.
                    const pref = String(
                        window.SpeechSettings?.voicePref || localStorage.getItem('speech_voice_pref') || 'female'
                    ).toLowerCase();
                    let pool = cat.filter((v) => v.lang.toLowerCase() === code.toLowerCase());
                    const haveExact = pool.length > 0;
                    if (!pool.length) pool = cat.filter((v) => v.lang.toLowerCase().startsWith(base));
                    if (pool.length) {
                        // Preference order, best to last resort:
                        //   1. requested gender, single-speaker (verifiable —
                        //      multi-speaker models can only play speaker 0)
                        //   2. requested gender, multi-speaker
                        //   3. the OTHER gender, single-speaker — e.g. pt-BR has
                        //      no female model at all, so "Prefer Female" takes
                        //      the male voice rather than leaving Piper silent
                        //   4. anything for the language
                        const other = pref === 'female' ? 'male' : pref === 'male' ? 'female' : null;
                        const byPref = pool.filter((v) => v.gender === pref);
                        const byOther = other ? pool.filter((v) => v.gender === other) : [];
                        const solo = (l) => l.filter((v) => !v.multi);
                        const ranked = solo(byPref)[0]
                            ? solo(byPref)
                            : byPref.length
                              ? byPref
                              : solo(byOther)[0]
                                ? solo(byOther)
                                : byOther.length
                                  ? byOther
                                  : pool;
                        const pick = ranked[0];
                        const current = localStorage.getItem('piper_voice') || '';
                        const cur = cat.find((v) => v.id === current);
                        // Override when the saved voice doesn't fit the new
                        // language (a deliberate same-language pick stays), or
                        // when it contradicts an explicit gender preference and
                        // a voice honoring that preference exists — otherwise
                        // "Prefer Female + Español" keeps replaying a male voice
                        // saved before this catalog was corrected.
                        // Region counts: an en-US voice is NOT a valid pick for
                        // "English (UK)" when en-GB models exist, or the user
                        // switches to British English and keeps a US accent.
                        const wrongLang =
                            !cur ||
                            !cur.lang.toLowerCase().startsWith(base) ||
                            (haveExact && cur.lang.toLowerCase() !== code.toLowerCase());
                        const wrongGender =
                            !!cur && (pref === 'female' || pref === 'male') && cur.gender !== pref && !!byPref.length;
                        if (wrongLang || wrongGender) {
                            localStorage.setItem('piper_voice', pick.id);
                            window.PiperWasmTTSProvider.setSelectedVoice?.(pick.id);
                            const pv = document.getElementById('piper-voice');
                            if (pv) {
                                if (![...pv.options].some((o) => o.value === pick.id)) {
                                    const o = document.createElement('option');
                                    o.value = pick.id;
                                    o.textContent = pick.name + ' — ' + pick.lang;
                                    pv.appendChild(o);
                                }
                                pv.value = pick.id;
                            }
                        }
                        // Piper's official catalog has no female voice at all for
                        // some languages (es, de, pt) and no male for others (it,
                        // zh). Say so once, with the way out, instead of letting
                        // the user wonder why "Prefer Female" sounds male.
                        if (
                            (pref === 'female' || pref === 'male') &&
                            !byPref.length &&
                            (localStorage.getItem('tts_engine') || '') === 'piper-wasm'
                        ) {
                            this._toast(
                                '⚠ Piper has no ' +
                                    pref +
                                    ' ' +
                                    (LANGS[code]?.name || code) +
                                    ' voice — using ' +
                                    pick.name +
                                    '. The built-in engine has ' +
                                    pref +
                                    ' voices for this language.'
                            );
                        }
                    }
                    // No Piper voice exists for this language (ja-JP, ko-KR):
                    // say so instead of silently reading it with a foreign
                    // voice. The engine key is 'tts_engine' (see TTSProvider.js).
                    else if ((localStorage.getItem('tts_engine') || '') === 'piper-wasm') {
                        this._toast(
                            '⚠ Piper has no ' +
                                (LANGS[code]?.name || code) +
                                ' voice — switch Settings ▸ Voice engine to the built-in engine for this language.'
                        );
                    }
                }
            } catch (_) {}

            // UI — reflect into both expert dropdowns (marks them "in sync").
            this._syncing = true;
            const speechSel = document.getElementById('speech-lang');
            const sttSel = document.getElementById('stt-language');
            if (speechSel && [...speechSel.options].some((o) => o.value === code)) speechSel.value = code;
            if (sttSel && [...sttSel.options].some((o) => o.value === code)) sttSel.value = code;
            this._syncing = false;
            this._updateStatus();

            // A single language-change event lets authored Private story plans and
            // other opt-in experiences discard old-locale content without a reload.
            // Never carry a private utterance or session details in this event.
            if (previous !== code && typeof window.dispatchEvent === 'function') {
                try {
                    const LangEvent = window.CustomEvent || CustomEvent;
                    window.dispatchEvent(
                        new LangEvent('nexus:language-changed', {
                            detail: { previous, code },
                        })
                    );
                } catch (_) {}
            }
            if (announce) this._toast(this.t('langChanged'));
        },

        /** Show per-layer divergence under the master (expert overrides). */
        _updateStatus() {
            const el = document.getElementById('app-lang-status');
            if (!el) return;
            const master = this.code;
            // NOTE: SpeechSettings is a top-level `const` in main.js (classic
            // script) so it is NOT on window — read the persisted values.
            let stt = master;
            let tts = master;
            try {
                stt = window.SpeechService?.getSTTConfig?.().language || localStorage.getItem('stt_lang') || master;
            } catch (_) {}
            try {
                tts = localStorage.getItem('speech_lang') || master;
            } catch (_) {}
            if (stt === master && tts === master) {
                el.textContent = '';
                el.style.display = 'none';
            } else {
                el.style.display = 'block';
                el.textContent =
                    '⚠ Custom overrides — STT: ' +
                    (LANGS[stt]?.name || stt) +
                    ' · Voice: ' +
                    (LANGS[tts]?.name || tts);
            }
        },

        _toast(msg) {
            if (window.companionMode?._toast) return window.companionMode._toast(msg);
            const d = document.createElement('div');
            d.textContent = msg;
            d.style.cssText =
                'position:fixed;left:50%;bottom:80px;transform:translateX(-50%);z-index:2147483200;' +
                'background:rgba(10,16,30,.92);color:#eef1f8;padding:10px 16px;border-radius:12px;' +
                'font:13px system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.4)';
            document.body.appendChild(d);
            setTimeout(() => d.remove(), 3200);
        },

        /**
         * BRAIN — wrap the LLM entry once so every reply carries the directive.
         *
         * All three entry points, and `sendMessageStream` is the one that was missing. It is
         * the path `main.js` takes for OpenAI, Claude and Ollama — so those three providers
         * received no language instruction at all, and only OllaBridge and watsonx spoke the
         * chosen language, because those two are excluded from streaming. Half the providers
         * were silently English.
         *
         * Rest args rather than a fixed `(msg, sys, hist)`: `sendMessageStream` takes a fourth
         * argument, the token callback, and a wrapper that drops it turns every streaming reply
         * into a silent one.
         */
        _patchLLM() {
            const mgr = window._nexusLLM;
            if (!mgr || mgr.__langPatched) return !!mgr;
            const wrap = (fnName) => {
                const orig = mgr[fnName]?.bind(mgr);
                if (!orig) return;
                mgr[fnName] = (msg, sys, ...rest) =>
                    orig(msg, ((sys || '') + '\n\n' + AppLanguage.directive()).trim(), ...rest);
            };
            wrap('sendMessage');
            wrap('sendMessageStructured');
            wrap('sendMessageStream');
            mgr.__langPatched = true;
            return true;
        },

        init() {
            // One-time migration: older builds could persist the browser's English locale as the
            // default. This Lusy release starts in Spanish; after this migration, later user
            // selections are preserved on subsequent launches.
            try {
                if (localStorage.getItem('lusy_spanish_default_v1') !== '1') {
                    localStorage.setItem('app_lang', 'es-ES');
                    localStorage.setItem('speech_lang', 'es-ES');
                    localStorage.setItem('lusy_spanish_default_v1', '1');
                }
            } catch (_) {}

            // Populate the GENERAL dropdown.
            const sel = document.getElementById('app-language');
            if (sel && !sel.options.length) {
                for (const [code, def] of Object.entries(LANGS)) {
                    const o = document.createElement('option');
                    o.value = code;
                    o.textContent = def.name;
                    sel.appendChild(o);
                }
                sel.value = this.code;
                sel.addEventListener('change', () => this.apply(sel.value, { announce: true }));
            }
            // Expert overrides: manual change diverges that layer (until the
            // master is changed again); just refresh the divergence status.
            for (const id of ['speech-lang', 'stt-language']) {
                document.getElementById(id)?.addEventListener('change', () => {
                    if (!this._syncing) setTimeout(() => this._updateStatus(), 50);
                });
            }
            // Heal at boot: master is the source of truth unless diverged.
            this.apply(this.code);
            if (this.code.startsWith('es')) watchSpanishUI();
            window.addEventListener('nexus:language-changed', () => {
                if (this.code.startsWith('es')) watchSpanishUI();
            });
            // LLM directive: the manager may initialize after us — retry briefly.
            if (!this._patchLLM()) {
                let tries = 0;
                const iv = setInterval(() => {
                    if (this._patchLLM() || ++tries > 40) clearInterval(iv);
                }, 250);
            }
        },
    };

    // Spanish UI layer. Translates static and dynamically-created interface text
    // without touching chat messages, user input, code, or model-generated replies.
    const SPANISH_UI = {
        'HomePilot Avatar': 'Lusy',
        'BOOTING...': 'INICIANDO...',
        'Cargando avatares...': 'Cargando avatares...',
        '3D Not Available': '3D no disponible',
        'Your browser does not support WebGL. The chat is still fully functional below.': 'Tu navegador no es compatible con WebGL. El chat sigue funcionando.',
        'READY': 'LISTA',
        'CONVERSATION': 'CONVERSACIÓN',
        'No transmissions recorded': 'Todavía no hay mensajes',
        'System voice standby': 'Sistema de voz en espera',
        'ACTIVATE VOICE': 'ACTIVAR VOZ',
        'HomePilot v2.0': 'Lusy v1.0',
        'Avatar Manager': 'Gestor de avatares',
        'Upload Custom Avatar': 'Subir avatar personalizado',
        'CONFIGURATION': 'CONFIGURACIÓN',
        'Voice & Speech': 'Voz y habla',
        'HELP': 'AYUDA',
        'About': 'Acerca de',
        'System Online': 'Sistema conectado',
        'SYSTEM CONFIGURATION': 'CONFIGURACIÓN DEL SISTEMA',
        'AI PROVIDER': 'PROVEEDOR DE IA',
        'AUTHENTICATION MODE': 'MODO DE AUTENTICACIÓN',
        'Device Pairing': 'Vinculación del dispositivo',
        'API Key': 'Clave API',
        'Local Trust': 'Confianza local',
        'Paired — no code needed': 'Vinculado: no se necesita código',
        'Unpair': 'Desvincular',
        'Pair': 'Vincular',
        'WATSONX PROJECT ID': 'ID DEL PROYECTO WATSONX',
        'BASE API URL': 'URL BASE DE LA API',
        'MODEL': 'MODELO',
        'Select a model...': 'Selecciona un modelo...',
        'Fetch Models': 'Buscar modelos',
        'Backup order (highest priority first)': 'Orden de respaldo (primero el de mayor prioridad)',
        'Provider that answered: not yet available': 'Proveedor que respondió: todavía no disponible',
        'TEST CONNECTION': 'PROBAR CONEXIÓN',
        'SPEECH': 'VOZ',
        'LANGUAGE': 'IDIOMA',
        'English (US)': 'Inglés (EE. UU.)',
        'English (UK)': 'Inglés (Reino Unido)',
        'PREFERENCIA DE VOZ': 'PREFERENCIA DE VOZ',
        'Any': 'Cualquiera',
        'Prefer Male': 'Preferir voz masculina',
        'Auto (best match)': 'Automático (mejor coincidencia)',
        'PIPER VOICE': 'VOZ DE PIPER',
        'VOICE': 'VOZ',
        'RATE': 'VELOCIDAD',
        'PITCH': 'TONO',
        'TEST VOICE': 'PROBAR VOZ',
        'OPENAI WHISPER MODEL': 'MODELO WHISPER DE OPENAI',
        'OPENAI API KEY (Optional)': 'CLAVE API DE OPENAI (OPCIONAL)',
        'Leave empty to use the main OpenAI API key above': 'Déjalo vacío para usar la clave principal de OpenAI indicada arriba',
        'GOOGLE CLOUD API KEY': 'CLAVE API DE GOOGLE CLOUD',
        'Latest Long (Best Quality)': 'Último modelo largo (mejor calidad)',
        'Latest Short (Low Latency)': 'Último modelo corto (menor latencia)',
        'Show interim results (real-time)': 'Mostrar resultados parciales (en tiempo real)',
        'Show confidence notifications': 'Mostrar avisos de confianza',
        'Display transcription confidence messages after each voice input': 'Mostrar la confianza de la transcripción después de cada entrada de voz',
        'TEST SPEECH RECOGNITION': 'PROBAR RECONOCIMIENTO DE VOZ',
        'Together — watch, listen and focus with her': 'Juntos: mira, escucha y concéntrate con Lusy',
        'Calm mode — dim the interface while something is playing': 'Modo tranquilo: atenúa la interfaz mientras se reproduce contenido',
        'Scene ambience — let her change where you both are': 'Ambiente de escena: cambia el entorno de los dos',
        'HOMEPILOT SESSION URL': 'URL DE SESIÓN DE HOMEPILOT',
        'Use microphone with HomePilot': 'Usar el micrófono con HomePilot',
        'Cinematic FX (legacy)': 'Efectos cinematográficos (antiguo)',
        'Keep the ground under her feet': 'Mantener el suelo bajo sus pies',
        'No scenes are installed. The fallback colour below is what you will see.': 'No hay escenas instaladas. Se mostrará el color alternativo de abajo.',
        'Black': 'Negro',
        'Dark Blue': 'Azul oscuro',
        'Gray': 'Gris',
        'Light': 'Claro',
        'White': 'Blanco',
        'SHADOWS': 'SOMBRAS',
        'PMREM probe reflections (adds subtle material reflections)': 'Reflejos PMREM (añade reflejos sutiles a los materiales)',
        'Bloom Emissive glow on bright areas': 'Bloom: resplandor en las zonas brillantes',
        'SSAO Screen-space ambient occlusion (depth shading in creases)': 'SSAO: sombras de profundidad en pliegues y esquinas',
        'ACES Tone Mapping Cinematic contrast curve (off = flat Linear for VRoid-style)': 'Mapeo de tonos ACES: contraste cinematográfico',
        'Movement': 'Movimiento',
        'Lets her walk toward or away from you. Walking is still rough on desktop — VR only is recommended.': 'Permite que Lusy camine hacia ti o se aleje. En escritorio puede ser inestable; se recomienda usarlo en VR.',
        'Off — gestures only': 'Desactivado: solo gestos',
        'VR only (recommended)': 'Solo VR (recomendado)',
        'Everywhere': 'En todas partes',
        'Show live telemetry overlay': 'Mostrar datos del sistema en tiempo real',
        'Show a mic + text bar in the companion window so you can talk to the avatar': 'Mostrar micrófono y campo de texto en la ventana auxiliar para hablar con el avatar',
        'Conversation window': 'Ventana de conversación',
        'Show the full conversation transcript inside the companion window (default off)': 'Mostrar toda la conversación en la ventana auxiliar (desactivado por defecto)',
        'Reply subtitles': 'Subtítulos de respuesta',
        'Caption the avatar\'s latest reply over the floating window': 'Mostrar la última respuesta del avatar como subtítulo',
        'Transparent background': 'Fondo transparente',
        'Float the avatar with no window background (shows what\'s behind it)': 'Mostrar el avatar sin fondo de ventana',
        'Reset to defaults': 'Restablecer valores predeterminados',
        'FACE TRACKING': 'SEGUIMIENTO FACIAL',
        'Choose how the avatar reacts to your webcam feed.': 'Elige cómo reacciona el avatar a la cámara.',
        'TRACKING MODE': 'MODO DE SEGUIMIENTO',
        'Imitate': 'Imitar',
        'Avatar mirrors your expressions': 'El avatar imita tus expresiones',
        'Follow': 'Seguir',
        'Avatar watches & follows you': 'El avatar te observa y te sigue',
        'Independent Eye Blink': 'Parpadeo independiente de los ojos',
        'Track left/right eyes separately (winking). Off = synced blink like VRoid Hub.': 'Controla cada ojo por separado (guiños). Desactivado: parpadeo sincronizado.',
        'Per-Bone Intensity Overrides': 'Ajustes de intensidad por hueso',
        'APPLY LIVE': 'APLICAR',
        'RESET DEFAULTS': 'RESTABLECER',
        'CANCEL': 'CANCELAR',
        'SAVE': 'GUARDAR',
        'ABOUT': 'ACERCA DE',
        'HOMEPILOT ENTERPRISE 3D AVATAR PLATFORM v2.0.0': 'LUSY · ASISTENTE VIRTUAL 3D',
        'AVATARS': 'AVATARES',
        'AI PROVIDERS': 'PROVEEDORES DE IA',
        'WEBXR READY': 'WEBXR LISTO',
        'VOICE ENGINE': 'MOTOR DE VOZ',
        'Tracking in progress...': 'Seguimiento en curso...',
        'EXIT AR': 'SALIR DE AR',
        'Point at a surface': 'Apunta a una superficie',
        'TAP TO PLACE': 'TOCA PARA COLOCAR',
        'RESIZE': 'CAMBIAR TAMAÑO',
        'SEND': 'ENVIAR',
        'Open menu': 'Abrir menú',
        'Close menu': 'Cerrar menú',
        'Close settings': 'Cerrar ajustes',
        'Reset Camera': 'Restablecer cámara',
        'Pose Studio & Emotions': 'Estudio de poses y emociones',
        'Switch Avatar': 'Cambiar avatar',
        'Change chat size': 'Cambiar tamaño del chat',
        'Conversation': 'Conversación',
        'Voice input': 'Entrada por voz',
        'Write your message...': 'Escribe tu mensaje...',
        'Write a message': 'Escribe un mensaje',
        'Send message': 'Enviar mensaje',
        'Enter your API key...': 'Introduce tu clave API...',
        'Enter pairing code...': 'Introduce el código de vinculación...',
        'Project ID...': 'ID del proyecto...',
        'Fetch latest available models from the API': 'Buscar los modelos disponibles en la API',
        'Send one short prompt to the selected provider and show the reply': 'Enviar una consulta breve al proveedor seleccionado y mostrar la respuesta',
        'Uses main API key if empty': 'Si está vacío, se usa la clave API principal',
        'Your Google Cloud API key': 'Tu clave API de Google Cloud',
        'Ask something...': 'Pregúntame algo...',
        'JavaScript is required to run Nexus Avatar.': 'Se necesita JavaScript para ejecutar el avatar de Lusy.',
        'EXPERIENCE': 'EXPERIENCIA',
        'Companion': 'Compañera',
        'Pose Studio': 'Estudio de posturas',
        'Face Tracking': 'Seguimiento facial',
        'Custom API': 'API personalizada',
        'VR / AR Mode': 'Modo VR / RA',
        'Reset View': 'Restablecer vista',
        'Trace Recording': 'Grabación de seguimiento',
        'Fullscreen': 'Pantalla completa',
        'None': 'Ninguno',
        'TTS ENGINE': 'MOTOR TTS',
        'Web Speech API (built-in)': 'API de voz web (integrada)',
        'Piper (offline, no API key)': 'Piper (sin conexión, sin clave API)',
        'Web Speech API (Browser Native)': 'API de voz web (nativa del navegador)',
        'On-device Whisper (private · works on Meta Quest)': 'Whisper en el dispositivo (privado · compatible con Meta Quest)',
        'OpenAI Whisper API (Server-side)': 'API Whisper de OpenAI (servidor)',
        'Google Cloud STT (Server-side)': 'STT de Google Cloud (servidor)',
        'WASM MODEL SIZE': 'TAMAÑO DEL MODELO WASM',
        'Tiny — fastest (~41 MB download)': 'Tiny — más rápido (~41 MB de descarga)',
        'Base — more accurate, best for Italian (~77 MB)': 'Base — más preciso, recomendado para italiano (~77 MB)',
        'Small — desktop only (~250 MB)': 'Pequeño — solo escritorio (~250 MB)',
        'Default (System Default)': 'Predeterminado (del sistema)',
        'Auto-send when confidence &gt; 80%': 'Enviar automáticamente con confianza &gt; 80 %',
        'OFF': 'DESACTIVADO',
        'Enable Spicy Mode': 'Activar modo atrevido',
        'Enable Behavior Director': 'Activar el director de comportamiento',
        'What she should lean towards': 'Ambiente que debería priorizar',
        'Auto — read it from what I ask for': 'Automático — según lo que le pida',
        'Outdoors and natural': 'Exterior y naturaleza',
        'Water and coast': 'Agua y costa',
        'Woodland': 'Bosque',
        'Quiet and focused': 'Silencioso y concentrado',
        'Warm and enclosed': 'Cálido e íntimo',
        'After dark': 'De noche',
        'Somewhere unreal': 'Un lugar fantástico',
        'Connect HomePilot session': 'Conectar sesión de HomePilot',
        'RENDER MODE': 'MODO DE RENDERIZADO',
        'Anime (VRM-accurate)': 'Anime (fiel al VRM)',
        'SCENES': 'ESCENAS',
        'FALLBACK BACKGROUND': 'FONDO ALTERNATIVO',
        'VISUAL EFFECTS': 'EFECTOS VISUALES',
        'Environment Map': 'Mapa de entorno',
        'Bloom': 'Resplandor',
        'ACES Tone Mapping': 'Mapeo de tonos ACES',
        'EXPERIMENTAL': 'EXPERIMENTAL',
        'BVH animations': 'Animaciones BVH',
        'Verbose motion logs': 'Registros detallados de movimiento',
        'OVERLAY / COMPANION': 'SUPERPOSICIÓN / COMPAÑERA',
        'Voice & text chat': 'Chat de voz y texto',
        'Follow me in AR (mobile)': 'Seguirme en RA (móvil)',
        'AVATAR POSE & ANIMATION': 'POSTURA Y ANIMACIÓN DEL AVATAR',
        'POSE PRESET': 'PREAJUSTE DE POSTURA',
        'Relaxed Standing': 'De pie (relajada)',
        'Natural Idle': 'Reposo natural',
        'Portrait / Thumbnail': 'Retrato / miniatura',
        'Standing (Relaxed)': 'De pie (relajada)',
        'Standing (Friendly)': 'De pie (amigable)',
        'Standing (Hands Clasped)': 'De pie (manos juntas)',
        'Sitting': 'Sentada',
        'Sitting (Crossed)': 'Sentada (piernas cruzadas)',
        'Sitting (Desk)': 'Sentada (en el escritorio)',
        'Sitting (Lounging)': 'Sentada (descansando)',
        'Kneeling (Up)': 'De rodillas (erguida)',
        'Lying (Relaxed)': 'Acostada (relajada)',
        'Lying (Back)': 'Acostada (boca arriba)',
        'Lying (Side)': 'Acostada (de lado)',
        'Lying (Front)': 'Acostada (boca abajo)',
        'Kneeling': 'De rodillas',
        'Lying (Open)': 'Acostada (abierta)',
        'Lying (Arched)': 'Acostada (arqueada)',
        'Kneeling (Present)': 'De rodillas (presentación)',
        'All Fours (Arched)': 'A cuatro apoyos (arqueada)',
        'Doggy Style': 'A cuatro apoyos',
        'Standing (Bent Over)': 'De pie (inclinada)',
        'Lying (Side Pose)': 'Acostada (pose lateral)',
        'Lying (Kiss Me)': 'Acostada (bésame)',
        'Standing (Rest / T-Pose)': 'De pie (reposo / pose T)',
        'DISCOVERY & MEDIA': 'DESCUBRIMIENTO Y CONTENIDO',
        '🔎 VIDEO SEARCH — YOUR OWN YOUTUBE KEY (OPTIONAL)': '🔎 BÚSQUEDA DE VÍDEOS — TU CLAVE DE YOUTUBE (OPCIONAL)',
        '🌐 WEB SEARCH — NEWS, TODAY, WEATHER': '🌐 BÚSQUEDA WEB — NOTICIAS, ACTUALIDAD Y CLIMA',
        'Use this site\'s setup (default)': 'Usar la configuración de este sitio (predeterminado)',
        'Brave Search — my own key': 'Brave Search — mi propia clave',
        'Serper (Google) — my own key': 'Serper (Google) — mi propia clave',
        'DEVELOPER': 'DESARROLLADOR',
        'SYSTEM PROMPT': 'INSTRUCCIONES DEL SISTEMA',
        'Toggle Trace Recording': 'Alternar grabación de seguimiento',
        'Forget this device token and pair again with a new code': 'Olvida el token de este dispositivo y vuelve a vincularlo con un código nuevo',
        'Exchange pairing code for a persistent token': 'Canjear el código de vinculación por un token persistente',
        'Your search API key': 'Tu clave API de búsqueda',
        'Define the avatar': 'Definir el avatar',
        'Close info': 'Cerrar información',
        'One language for everything: voice recognition, the assistant\'s spoken voice, and its replies. The dropdowns in SPEECH and SPEECH-TO-TEXT below become expert overrides — changing this re-syncs them.': 'Un solo idioma para todo: reconocimiento de voz, voz hablada de la asistente y respuestas. Los selectores de VOZ y VOZ A TEXTO de abajo quedan como ajustes avanzados; al cambiar este idioma, se sincronizan de nuevo.',
        'Unpaired on this browser. Enter a new code to pair again.': 'Este navegador no está vinculado. Introduce un código nuevo para volver a vincularlo.',
        'Enter the OllaBridge pairing code and click Pair.': 'Introduce el código de vinculación de OllaBridge y pulsa Vincular.',
        'No credentials needed — requests from localhost are trusted.': 'No se necesitan credenciales: las solicitudes desde localhost son de confianza.',
        'Please enter a valid OllaBridge pairing code.': 'Introduce un código de vinculación de OllaBridge válido.',
        'Pairing...': 'Vinculando...',
        'Exchanging code...': 'Canjeando código...',
        'Paired successfully! Device: ': '¡Vinculación completada! Dispositivo: ',
        '. Saved — you will not need to pair again on this browser.': '. Guardado: no tendrás que volver a vincularlo en este navegador.',
        'Pairing failed': 'No se pudo vincular',
        'LLMManager script not loaded. Refresh the page.': 'No se cargó el script de LLMManager. Recarga la página.',
        'unknown reason': 'motivo desconocido',
        '⚠ SonicAgent could not start: ': '⚠ SonicAgent no pudo iniciarse: ',
        '⚠ Piper could not start (it downloads its voice from a CDN) — using the built-in voice for now.': '⚠ Piper no pudo iniciarse (descarga su voz desde una CDN); se usará la voz integrada por ahora.',
        '⚠ That engine could not start (': '⚠ Ese motor no pudo iniciarse (',
        ') — using the built-in voice for now.': ') — se usará la voz integrada por ahora.',
        'Provider that answered: ': 'Proveedor que respondió: ',
        'Speech recognition is taking longer than expected…': 'El reconocimiento de voz está tardando más de lo esperado…',
        'STILL TRANSCRIBING...': 'AÚN TRANSCRIBIENDO...',
        'LISTENING...': 'ESCUCHANDO...',
        'Listening...': 'Escuchando...',
        'Tap to place — then just talk': 'Toca para colocar y luego habla',
        'Paired!': '¡Vinculado!',
        'Failed': 'Falló',
        'VRM Avatar Manager': 'Administrador de avatares VRM',
        'Info': 'Información',
        '3D Avatar Viewport': 'Vista 3D del avatar',
        'Define the avatar\'s personality and behavior...': 'Define la personalidad y el comportamiento del avatar...',
        'Show conversation': 'Mostrar conversación',
        'Français': 'Francés',
        'Deutsch': 'Alemán',
        'Português (BR)': 'Portugués (Brasil)',
        'Small — solo escritorio (~250 MB)': 'Pequeño — solo escritorio (~250 MB)',
        'Built-in voices come from your ': 'Las voces integradas provienen de tu ',
        'not from this app — ': 'y no de esta aplicación: ',
        ' voice': ' voz',
        ' available (': ' disponible (',
        'Want better ones?': '¿Quieres voces mejores?',
        'Open device voice settings': 'Abrir ajustes de voz del dispositivo',
        'Your device has no ': 'Tu dispositivo no tiene ',
        ' voice installed.': ' instalada.',
        ' operating system — this app can’t download them. ': ' del sistema operativo; esta aplicación no puede descargarlas. ',
        'Install the voice pack, then re-scan.': 'Instala el paquete de voz y vuelve a buscar.',
        '↻ Re-scan voices': '↻ Volver a buscar voces',
        'How?': '¿Cómo?',
        'Prefer not to install anything? Switch ': '¿Prefieres no instalar nada? Cambia el ',
        ' — it downloads its own voice and sounds the same on every device.': ' — descarga su propia voz y suena igual en todos los dispositivos.',
        'Your Quest has no ': 'Tu visor Quest no tiene ',
        ' system voice.': ' del sistema.',
        'Meta Quest Browser can’t add system voices. Turn on ': 'El navegador de Meta Quest no puede añadir voces del sistema. Activa ',
        'Natural voice on Meta Quest': 'Voz natural en Meta Quest',
        'below to use Piper, which brings its own voice.': 'abajo para usar Piper, que incluye su propia voz.',
        'Couldn’t open the system screen on this device — use the steps above.': 'No se pudo abrir la pantalla del sistema en este dispositivo; sigue los pasos de arriba.',
        'Meta Quest Browser only has the headset’s one or two system voices, and there is no way to add more.': 'El navegador de Meta Quest solo ofrece una o dos voces del sistema del visor y no permite instalar más.',
        'Open ': 'Abre ',
        'Settings → System → Languages &amp; input → Text-to-speech output': 'Ajustes → Sistema → Idiomas e introducción de texto → Salida de texto a voz',
        'Set the engine to ': 'Selecciona como motor ',
        'Speech Recognition &amp; Synthesis from Google': 'Servicios de voz de Google',
        'If your phone defaults to a vendor engine (e.g. Samsung TTS) that lacks the language, switch to Google’s here.': 'Si tu teléfono usa un motor del fabricante (por ejemplo, Samsung TTS) que no incluye ese idioma, cámbialo aquí por el de Google.',
        'Tap the ⚙ next to the engine → ': 'Toca el ⚙ junto al motor → ',
        'Install voice data': 'Instalar datos de voz',
        'Choose your language and download a voice.': 'Elige tu idioma y descarga una voz.',
        'Come back and tap ': 'Vuelve y toca ',
        ' (reload the page if it still isn’t listed).': ' (recarga la página si todavía no aparece).',
        'Settings → Accessibility → Spoken Content → Voices': 'Ajustes → Accesibilidad → Contenido leído → Voces',
        'Pick your language, then download a voice.': 'Elige tu idioma y descarga una voz.',
        'Relaunch Safari — new voices only appear to web pages after a relaunch.': 'Reinicia Safari: las voces nuevas solo aparecen en las páginas web después de reiniciarlo.',
        'Settings → Time &amp; Language → Speech': 'Configuración → Hora e idioma → Voz',
        'Add voices': 'Agregar voces',
        'Install the language you want, then restart the browser.': 'Instala el idioma que quieras y reinicia el navegador.',
        'For the best quality use ': 'Para obtener la mejor calidad, usa ',
        ', which also exposes the ': ', que también ofrece las ',
        '“Microsoft … Online (Natural)” neural voices.': 'voces neuronales “Microsoft … Online (Natural)”.',
        'System Settings → Accessibility → Spoken Content → System Voice → Manage Voices': 'Configuración del sistema → Accesibilidad → Contenido leído → Voz del sistema → Gestionar voces',
        'Download a voice for your language.': 'Descarga una voz para tu idioma.',
        'Restart the browser, then tap ': 'Reinicia el navegador y toca ',
        'Built-in voices are installed in your operating system, not in this app.': 'Las voces integradas se instalan en tu sistema operativo, no en esta aplicación.',
        'Install a speech/TTS voice for your language in your system settings ': 'Instala una voz de texto a voz para tu idioma desde la configuración del sistema ',
        '(on Linux this is usually the ': '(en Linux suele ser el paquete ',
        ' package).': ' ).',
        'iOS doesn’t let a web page open Settings — ': 'iOS no permite que una página web abra Ajustes: ',
        'use the steps below.': 'sigue los pasos de abajo.',
        '⚠ Piper has no ': '⚠ Piper no tiene voz de ',
        ' voice — using ': ' — se usará ',
        '. The built-in engine has ': '. El motor integrado tiene voces ',
        ' voices for this language.': ' para este idioma.',
        ' voice — switch Settings ▸ Voice engine to the built-in engine for this language.': ' — cambia Ajustes ▸ Motor de voz al motor integrado para este idioma.',
        'Custom overrides — STT: ': 'Ajustes personalizados — STT: ',
        ' · Voice: ': ' · Voz: ',
        'Expand / restore': 'Expandir / restaurar',
        'Bring the avatar back': 'Volver a mostrar el avatar',
        'Resize': 'Cambiar tamaño',
        'Restore widget': 'Restaurar widget',
        'Live conversation — just talk, hands-free': 'Conversación en vivo: habla sin usar las manos',
        'Push to talk (during a call: mute / unmute)': 'Pulsa para hablar (durante una llamada: silenciar / activar sonido)',
        'Talk or type…': 'Habla o escribe…',
        'Send': 'Enviar',
        'End live conversation': 'Finalizar conversación en vivo',
        'Listening…': 'Escuchando…',
        'Call your companion — talk hands-free': 'Llama a tu compañera y habla sin usar las manos',
        'Face tracking not available in VR': 'El seguimiento facial no está disponible en VR',
        'A moment to keep': 'Un momento para guardar',
        'Project name': 'Nombre del proyecto',
        'Task': 'Tarea',
        'Life': 'Vida',
        'Connect with your companion.': 'Conecta con tu compañera.',
        'Copilot': 'Copiloto',
        'Achieve things with your companion.': 'Logra tus objetivos con tu compañera.',
        'Experiences': 'Experiencias',
        'Explore immersive worlds with your companion.': 'Explora mundos inmersivos con tu compañera.',
        'Life Evening': 'Tarde juntos',
        'Talk': 'Conversar',
        'Relax': 'Relajarse',
        'Shared moments': 'Momentos compartidos',
        'Memories': 'Recuerdos',
        'Watch or listen': 'Ver o escuchar',
        'Preferences': 'Preferencias',
        'Copilot Hour': 'Hora de Copiloto',
        'Tasks': 'Tareas',
        'Projects': 'Proyectos',
        'Planning': 'Planificación',
        'Focus': 'Concentración',
        'Learn': 'Aprender',
        'Research and help': 'Investigar y recibir ayuda',
        'Screen help': 'Ayuda con la pantalla',
        'Seaside Evening': 'Atardecer junto al mar',
        'Scene Tale': 'Historia de escena',
        'Character studio': 'Estudio del personaje',
        'Saved experiences': 'Experiencias guardadas',
        'Not available yet': 'Aún no disponible',
        'not built': 'no está implementado',
        'Focus session: ': 'Sesión de enfoque: ',
        'running': 'en curso',
        'Life memories stay in Life.': 'Los recuerdos de Vida permanecen en Vida.',
        'Nothing saved yet. Saving is always your choice.': 'Todavía no hay nada guardado. Tú decides qué guardar.',
        'Delete': 'Eliminar',
        'Remember this': 'Guardar este recuerdo',
        'Save preferences': 'Guardar preferencias',
        'Romance stays off until adult mode is on, and never in Copilot.': 'El romance permanece desactivado hasta que se active el modo adulto, y nunca está disponible en Copilot.',
        'Saved.': 'Guardado.',
        'Style': 'Estilo',
        'Romance': 'Romance',
        'What to call you': 'Cómo quieres que te llame',
        'Environment volume': 'Volumen del ambiente',
        'Reduced motion': 'Movimiento reducido',
        'Let Copilot read Life memories': 'Permitir que Copilot lea recuerdos de Vida',
        'Copilot may read Life memories until you revoke it.': 'Copilot podrá leer los recuerdos de Vida hasta que revoques el permiso.',
        'Revoke that': 'Revocar permiso',
        'Revoked.': 'Permiso revocado.',
        'Stored on this device. No calendar or mail is connected.': 'Guardado en este dispositivo. No hay ningún calendario ni correo conectado.',
        'Add project': 'Añadir proyecto',
        'Done: ': 'Completada: ',
        'Add step': 'Añadir paso',
        'Next step': 'Siguiente paso',
        ' steps': ' pasos',
        'Add task': 'Añadir tarea',
        'No experience progress yet.': 'Todavía no hay progreso en las experiencias.',
        'Close': 'Cerrar',
        'Back': 'Atrás',
        'Video search': 'Búsqueda de vídeos',
        'Music search': 'Búsqueda de música',
        'Web search': 'Búsqueda web',
        'Image search': 'Búsqueda de imágenes',
        'Image generation': 'Generación de imágenes',
        'Search the live web, news and current information.': 'Busca en la web en tiempo real, noticias e información actual.',
        'Find existing images for image and media requests.': 'Encuentra imágenes existentes para solicitudes de imágenes y contenido.',
        'Find videos when video results are requested.': 'Encuentra vídeos cuando se soliciten resultados de vídeo.',
        'Find music and related media.': 'Encuentra música y contenido relacionado.',
        'Create new images when the assistant is asked to generate, draw or illustrate something.': 'Crea imágenes nuevas cuando se le pida a la asistente generar, dibujar o ilustrar algo.',
        'Ready': 'Listo',
        'Ready · provided by this site': 'Listo · proporcionado por este sitio',
        'Ready · using your key': 'Listo · usando tu clave',
        'Checking…': 'Comprobando…',
        'API key required': 'Se requiere una clave API',
        'Not available on this page': 'No disponible en esta página',
        'Setup required': 'Se requiere configuración',
        'Not responding': 'No responde',
        'Disabled': 'Desactivado',
        'Unavailable': 'No disponible',
        'YouTube API key': 'Clave API de YouTube',
        'Stored only in this browser. Uses your own YouTube API quota instead of the site’s.': 'Se guarda solo en este navegador. Usa tu propia cuota de YouTube en lugar de la del sitio.',
        'Pexels API key': 'Clave API de Pexels',
        'Stored only in this browser. Uses your own Pexels quota instead of the site’s.': 'Se guarda solo en este navegador. Usa tu propia cuota de Pexels en lugar de la del sitio.',
        'Pollinations API key': 'Clave API de Pollinations',
        'Stored only in this browser and sent only to this site’s image-generation gateway.': 'Se guarda solo en este navegador y se envía únicamente a la pasarela de generación de imágenes de este sitio.',
        'Setup required · add your ': 'Se requiere configuración · añade tu ',
        ' key below': ' clave abajo',
        ' · provided by this site': ' · proporcionado por este sitio',
        ' · using your key': ' · usando tu clave',
        '✓ Key saved in this browser': '✓ Clave guardada en este navegador',
        'SEARCH & DISCOVERY': 'BÚSQUEDA Y DESCUBRIMIENTO',
        'Auto — recommended': 'Automático — recomendado',
        'Show or hide ': 'Mostrar u ocultar ',
        'Show': 'Mostrar',
        'Hide': 'Ocultar',
        'Loading discovery & media settings…': 'Cargando ajustes de descubrimiento y contenido…',
        'Wikipedia is still used first and needs no key.': 'Wikipedia se consulta primero y no necesita clave.',
        'Get a key at brave.com/search/api — the free tier covers ordinary use.': 'Obtén una clave en brave.com/search/api; el plan gratuito cubre el uso habitual.',
        'Get a key at serper.dev.': 'Obtén una clave en serper.dev.',
        'Key saved in this browser': 'Clave guardada en este navegador',
        'CREATION': 'CREACIÓN',
    };

    function applySpanishUI() {
        if (!/^es(?:-|$)/i.test(AppLanguage.code)) return;
        const entries = Object.entries(SPANISH_UI).sort((a, b) => b[0].length - a[0].length);
        const skip = 'script,style,textarea,input,option, .chat-history, .chat-message, .chat-input, [contenteditable="true"]';
        const replace = (value) => {
            let out = value;
            for (const [from, to] of entries) {
                out = out.split(from).join(to);
            }
            return out;
        };
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
                const parent = node.parentElement;
                if (!parent || parent.closest(skip)) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        for (const node of nodes) {
            const translated = replace(node.nodeValue);
            if (translated !== node.nodeValue) node.nodeValue = translated;
        }
        document.querySelectorAll('[placeholder],[title],[aria-label]').forEach((el) => {
            if (el.closest(skip)) return;
            for (const attr of ['placeholder', 'title', 'aria-label']) {
                const value = el.getAttribute(attr);
                if (!value) continue;
                const translated = replace(value);
                if (translated !== value) el.setAttribute(attr, translated);
            }
        });
    }

    let spanishObserver = null;
    function watchSpanishUI() {
        applySpanishUI();
        if (spanishObserver || !document.body) return;
        spanishObserver = new MutationObserver(() => applySpanishUI());
        spanishObserver.observe(document.body, {
            subtree: true, childList: true, characterData: true,
            attributes: true, attributeFilter: ['placeholder', 'title', 'aria-label']
        });
    }

    // en-GB shares the en-US string pack.
    LANGS['en-GB'].t = LANGS['en-US'].t;

    window.AppLanguage = AppLanguage;
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => AppLanguage.init());
    } else {
        AppLanguage.init();
    }
})();
