/**
 * Regression guard for the Android chat/keyboard avatar jump.
 *
 * ViewerEngine is an ES module with many imports and no Jest transform for it, so
 * follow the repository's source-contract test pattern. The assertions pin the
 * camera-preservation contract and the keyboard layout lock as one interaction.
 */
const fs = require('fs');
const path = require('path');

const viewer = fs.readFileSync(path.resolve(__dirname, '../src/gltf-viewer/ViewerEngine.js'), 'utf8');
const overlay = fs.readFileSync(path.resolve(__dirname, '../src/MobileChatOverlay.js'), 'utf8');
const css = fs.readFileSync(path.resolve(__dirname, '../styles/main.css'), 'utf8');

function methodBody(source, name) {
    // Match class methods and nested function declarations without relying on indentation.
    const declaration = new RegExp('\\n\\s*(?:function\\s+)?' + name + '\\s*\\(');
    const match = declaration.exec(source);
    if (!match) throw new Error(`Missing method: ${name}`);
    const start = match.index;
    const open = source.indexOf('{', start + match[0].length);
    if (open === -1) throw new Error(`Missing method body: ${name}`);
    let depth = 1;
    let quote = null;
    let escaped = false;
    let lineComment = false;
    let blockComment = false;
    for (let i = open + 1; i < source.length; i += 1) {
        const ch = source[i];
        const next = source[i + 1];

        if (lineComment) {
            if (ch === '\n') lineComment = false;
            continue;
        }
        if (blockComment) {
            if (ch === '*' && next === '/') {
                blockComment = false;
                i += 1;
            }
            continue;
        }
        if (quote) {
            if (escaped) escaped = false;
            else if (ch === '\\\\') escaped = true;
            else if (ch === quote) quote = null;
            continue;
        }
        if (ch === '/' && next === '/') {
            lineComment = true;
            i += 1;
            continue;
        }
        if (ch === '/' && next === '*') {
            blockComment = true;
            i += 1;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
            quote = ch;
            continue;
        }
        if (ch === '{') depth += 1;
        else if (ch === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(start, i + 1);
        }
    }
    throw new Error(`Unclosed method body: ${name}`);
}
describe('Android keyboard and viewport changes preserve avatar framing', () => {
    const resize = methodBody(viewer, 'resize');

    test('resize updates projection and renderer dimensions', () => {
        expect(resize).toContain('this.camera.aspect =');
        expect(resize).toContain('this.camera.updateProjectionMatrix();');
        expect(resize).toContain('this.renderer.setSize(w, h, false);');
    });

    test('resize never resets camera position or orbit target', () => {
        expect(resize).not.toMatch(/camera\.position\.(set|copy)/);
        expect(resize).not.toMatch(/controls\.target\.(set|copy)/);
        expect(resize).not.toMatch(/frameObject|resetCamera|_reframeAvatarPreserveAppearance/);
    });

    test('resize retains the current manual zoom and rotation', () => {
        expect(resize).toContain('Preserve the exact camera pose across every viewport resize.');
        expect(resize).toContain('resize only updates projection');
    });

    test('the engine listens to both layout and visual viewport changes', () => {
        expect(viewer).toContain("window.addEventListener('resize', this._onResize)");
        expect(viewer).toContain("window.visualViewport.addEventListener('resize', this._onVisualViewportResize)");
        expect(viewer).toContain("window.visualViewport.addEventListener('scroll', this._onVisualViewportResize)");
    });

    test('container dimensions take precedence when the app shell is locked', () => {
        const viewport = methodBody(viewer, '_getViewportSize');
        expect(viewport).toContain('this.containerEl.clientWidth');
        expect(viewport).toContain('this.containerEl.clientHeight');
    });
});

describe('mobile chat keeps the avatar stage at its pre-keyboard height', () => {
    test('captures the shell height before applying the keyboard lock', () => {
        const lock = methodBody(overlay, 'lockKeyboardLayout');
        expect(lock.indexOf('getBoundingClientRect')).toBeLessThan(lock.indexOf('classList.add'));
        expect(lock).toContain("classList.add('nexus-keyboard-locked')");
    });

    test('uses the visual viewport to measure the keyboard inset', () => {
        const update = methodBody(overlay, 'updateKeyboardLayout');
        expect(update).toContain('vv.height + (vv.offsetTop || 0)');
        expect(update).toContain('--nexus-keyboard-inset');
    });

    test('locks the shell height with a strong mobile CSS rule', () => {
        const shellLockRule = new RegExp(
            'html\\.is-mobile \\.app-shell\\.nexus-keyboard-locked\\s*' +
                '\\{[^}]*height:\\s*var\\(--nexus-stable-app-height\\)\\s*!important'
        );
        expect(css).toMatch(shellLockRule);
    });

    test('locks layout and collapses chat when a text field receives focus', () => {
        const focus = overlay.slice(overlay.indexOf("document.addEventListener('focusin'"));
        expect(focus).toContain('lockKeyboardLayout();');
        expect(focus).toContain('applyState(STATE_COLLAPSED);');
    });

    test('removes the layout lock after focus leaves the input', () => {
        const focusOut = overlay.slice(overlay.indexOf("document.addEventListener('focusout'"));
        expect(focusOut).toContain('unlockKeyboardLayout();');
    });
});
