'use strict';

/**
 * MobileChatOverlay — Fullscreen avatar + floating chat overlay for mobile.
 *
 * Industry-standard pattern: the 3D avatar fills the viewport and the chat
 * panel floats on top as a resizable overlay with three snap states:
 *   - collapsed  (64-72 px, input bar only)
 *   - default    (50 vh,    balanced view)
 *   - expanded   (85 vh,    reading mode)
 *
 * Interaction:
 *   - Tap the chevron button to cycle through states
 *   - Drag the handle to resize; snaps on release
 *   - Auto-collapses when the virtual keyboard opens
 *
 * Purely additive — does not modify any existing module.
 * Only activates when html.is-mobile is present (phones in portrait).
 */
(function () {
    /* ── Guard: only run on mobile phones ── */
    var html = document.documentElement;
    if (!html.classList.contains('is-mobile')) return;

    /* ── Constants ── */
    var STATE_COLLAPSED = 'collapsed';
    var STATE_DEFAULT = 'default';
    var STATE_EXPANDED = 'expanded';

    var HEIGHT_COLLAPSED = 88; // px — handle + input bar
    var HEIGHT_DEFAULT = window.innerHeight * 0.38; // compact reading overlay
    var HEIGHT_EXPANDED = window.innerHeight * 0.6; // expanded, avatar still partly visible

    var SNAP_THRESHOLD = 60; // px — minimum drag distance before snapping to next state
    var CSS_COLLAPSED = 'chat-overlay--collapsed';
    var CSS_EXPANDED = 'chat-overlay--expanded';
    var CSS_DRAGGING = 'chat-overlay--dragging';

    /* ── State ── */
    var currentState = STATE_COLLAPSED; // Start collapsed so avatar fills the screen
    var dragStartY = 0;
    var dragStartH = 0;
    var isDragging = false;
    var panel; // .chat-panel element
    var handle; // #chat-overlay-handle
    var toggle; // #chat-overlay-toggle

    /* ── Helpers ── */
    function recalcHeights() {
        HEIGHT_DEFAULT = window.innerHeight * 0.38;
        HEIGHT_EXPANDED = window.innerHeight * 0.6;
    }

    function applyState(state) {
        currentState = state;
        panel.classList.remove(CSS_COLLAPSED, CSS_EXPANDED);
        panel.style.height = ''; // clear inline height from drag

        if (state === STATE_COLLAPSED) {
            panel.classList.add(CSS_COLLAPSED);
        } else if (state === STATE_EXPANDED) {
            panel.classList.add(CSS_EXPANDED);
        }
        // STATE_DEFAULT uses the CSS default (50vh) — no class needed
    }

    /* ── Tap toggle: collapsed → default → expanded → default → … ── */
    function cycleState() {
        switch (currentState) {
            case STATE_DEFAULT:
                applyState(STATE_EXPANDED);
                break;
            case STATE_EXPANDED:
                applyState(STATE_COLLAPSED);
                break;
            case STATE_COLLAPSED:
                applyState(STATE_DEFAULT);
                break;
            default:
                applyState(STATE_DEFAULT);
        }
    }

    /* ── Touch drag handlers ── */
    // Material Design bottom-sheet pattern:
    //   - Lock current height on touch start (no visual jump)
    //   - Swipe direction + velocity determines snap target
    //   - Tap on handle cycles state (only if no drag occurred)
    var hasDragged = false;
    var dragStartTime = 0;

    var DRAG_THRESHOLD = 10; // px — minimum movement to count as a drag
    var VELOCITY_THRESHOLD = 0.4; // px/ms — fast swipe overrides nearest-snap

    function onTouchStart(e) {
        if (!e.touches || e.touches.length !== 1) return;
        isDragging = true;
        hasDragged = false;
        dragStartY = e.touches[0].clientY;
        dragStartTime = Date.now();

        // Capture the current rendered height BEFORE removing any CSS classes.
        // This prevents the panel from jumping to 50vh when collapsed (88px).
        dragStartH = panel.getBoundingClientRect().height;
        panel.style.height = dragStartH + 'px'; // lock it with inline style
        panel.classList.add(CSS_DRAGGING);
        panel.classList.remove(CSS_COLLAPSED, CSS_EXPANDED);
    }

    function onTouchMove(e) {
        if (!isDragging) return;
        var deltaY = dragStartY - e.touches[0].clientY;
        if (Math.abs(deltaY) > DRAG_THRESHOLD) hasDragged = true;
        e.preventDefault(); // prevent page scroll while dragging
        var newH = Math.max(HEIGHT_COLLAPSED, Math.min(dragStartH + deltaY, HEIGHT_EXPANDED));
        panel.style.height = newH + 'px';
    }

    function onTouchEnd(e) {
        if (!isDragging) return;
        isDragging = false;
        panel.classList.remove(CSS_DRAGGING);

        if (!hasDragged) {
            // Simple tap on handle — cycle state
            cycleState();
            panel.style.height = '';
            return;
        }

        // Compute swipe velocity and direction (positive = swiped up = expand)
        var endY = e.changedTouches ? e.changedTouches[0].clientY : dragStartY;
        var totalDelta = dragStartY - endY; // positive = up, negative = down
        var elapsed = Math.max(1, Date.now() - dragStartTime);
        var velocity = totalDelta / elapsed; // px/ms

        var h = panel.getBoundingClientRect().height;

        // Fast swipe: honour direction regardless of current position
        if (Math.abs(velocity) > VELOCITY_THRESHOLD) {
            if (velocity > 0) {
                // Swiped up — go to next higher state
                if (currentState === STATE_COLLAPSED) {
                    applyState(STATE_DEFAULT);
                } else {
                    applyState(STATE_EXPANDED);
                }
            } else {
                // Swiped down — go to next lower state
                if (currentState === STATE_EXPANDED) {
                    applyState(STATE_DEFAULT);
                } else {
                    applyState(STATE_COLLAPSED);
                }
            }
            return;
        }

        // Slow drag: snap to nearest state
        var distCollapsed = Math.abs(h - HEIGHT_COLLAPSED);
        var distDefault = Math.abs(h - HEIGHT_DEFAULT);
        var distExpanded = Math.abs(h - HEIGHT_EXPANDED);

        if (distCollapsed <= distDefault && distCollapsed <= distExpanded) {
            applyState(STATE_COLLAPSED);
        } else if (distExpanded <= distDefault) {
            applyState(STATE_EXPANDED);
        } else {
            applyState(STATE_DEFAULT);
        }
    }

    /* ── Keyboard awareness via visualViewport ── */
    var stateBeforeKeyboard = null;
    var keyboardShell = null;
    var stableAppHeight = 0;

    // Keep the avatar stage at its pre-keyboard height. Android WebView may resize
    // the layout viewport when the soft keyboard opens; without this lock the
    // canvas parent changes size and the same camera pose appears to jump/zoom.
    function updateKeyboardLayout() {
        if (!keyboardShell || !stableAppHeight) return;
        var vv = window.visualViewport;
        var visibleBottom = vv ? vv.height + (vv.offsetTop || 0) : window.innerHeight;
        var keyboardInset = Math.max(0, Math.round(stableAppHeight - visibleBottom));
        keyboardShell.style.setProperty('--nexus-stable-app-height', stableAppHeight + 'px');
        keyboardShell.style.setProperty('--nexus-keyboard-inset', keyboardInset + 'px');
        panel.style.bottom = keyboardInset + 'px';
    }

    function lockKeyboardLayout() {
        keyboardShell = document.querySelector('.app-shell');
        if (!keyboardShell) return;
        var rect = keyboardShell.getBoundingClientRect();
        stableAppHeight = Math.round(rect.height || keyboardShell.clientHeight || window.innerHeight);
        if (!stableAppHeight) return;
        keyboardShell.classList.add('nexus-keyboard-locked');
        updateKeyboardLayout();
    }

    function unlockKeyboardLayout() {
        if (keyboardShell) {
            keyboardShell.classList.remove('nexus-keyboard-locked');
            keyboardShell.style.removeProperty('--nexus-stable-app-height');
            keyboardShell.style.removeProperty('--nexus-keyboard-inset');
        }
        if (panel) panel.style.bottom = '';
        keyboardShell = null;
        stableAppHeight = 0;
    }

    function onViewportResize() {
        updateKeyboardLayout();
        if (!window.visualViewport) return;
        var ratio = window.visualViewport.height / window.innerHeight;

        // Keyboard likely open when viewport shrinks below 70% of full height
        if (ratio < 0.7) {
            if (stateBeforeKeyboard === null) {
                stateBeforeKeyboard = currentState;
            }
            // Keep only the input row visible while typing so the avatar
            // remains visible above the Android keyboard.
            if (currentState !== STATE_COLLAPSED) applyState(STATE_COLLAPSED);
        } else {
            // Keyboard closed — restore
            if (stateBeforeKeyboard !== null) {
                applyState(stateBeforeKeyboard);
                stateBeforeKeyboard = null;
            }
        }
    }

    /* ── Orientation change: recalc heights ── */
    function onOrientationChange() {
        recalcHeights();
        // In landscape the CSS overlay rules don't apply, so just reset inline styles
        panel.style.height = '';
        panel.classList.remove(CSS_COLLAPSED, CSS_EXPANDED, CSS_DRAGGING);
        currentState = STATE_DEFAULT;
    }

    /* ── Init ── */
    function init() {
        panel = document.querySelector('.chat-panel');
        handle = document.getElementById('chat-overlay-handle');
        toggle = document.getElementById('chat-overlay-toggle');

        if (!panel || !handle || !toggle) {
            console.warn('[MobileChatOverlay] Required elements not found — skipping init.');
            return;
        }

        recalcHeights();

        // Start collapsed to preserve the full avatar view. Once a reply arrives,
        // expand automatically so the written answer is not hidden behind the collapsed sheet.
        applyState(STATE_COLLAPSED);

        window.NEXUS_MOBILE_CHAT_OVERLAY = {
            expandForReading: function () {
                // Show the latest reply in a compact panel; do not cover the avatar.
                if (currentState !== STATE_DEFAULT) applyState(STATE_DEFAULT);
                var history = document.getElementById('chat-history');
                if (history) history.scrollTop = history.scrollHeight;
                stateBeforeKeyboard = null;
                return true;
            },
            expand: function () {
                applyState(STATE_EXPANDED);
                return true;
            },
            collapse: function () {
                applyState(STATE_COLLAPSED);
                return true;
            },
            getState: function () {
                return currentState;
            },
        };

        // Chevron tap
        toggle.addEventListener('click', function (e) {
            e.stopPropagation();
            cycleState();
        });

        // Tap on input shell to expand from collapsed state
        var inputShell = panel.querySelector('.chat-input-shell');
        if (inputShell) {
            inputShell.addEventListener('click', function (e) {
                if (currentState === STATE_COLLAPSED) {
                    // Only expand if user tapped the shell itself or the handle area,
                    // not an interactive element (input, button)
                    var tag = e.target.tagName.toLowerCase();
                    if (
                        tag === 'input' ||
                        tag === 'button' ||
                        tag === 'svg' ||
                        tag === 'path' ||
                        tag === 'line' ||
                        tag === 'polygon'
                    )
                        return;
                    applyState(STATE_DEFAULT);
                }
            });
        }

        // Handle drag
        handle.addEventListener('touchstart', onTouchStart, { passive: true });
        handle.addEventListener('touchmove', onTouchMove, { passive: false });
        handle.addEventListener('touchend', onTouchEnd, { passive: true });
        handle.addEventListener('touchcancel', onTouchEnd, { passive: true });

        // Keyboard awareness
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', onViewportResize);
        }

        // DX2. "The keyboard is open" as a fact, not a guess from the viewport's shape. The CSS
        // used to hide her whenever the page was under 450 px tall — which is also every phone
        // held sideways (an iPhone 13 in landscape is 750 x 342), so turning the phone made her
        // disappear with no keyboard in sight. A focused text field on a touch phone is the
        // signal the major chat apps use; styles/main.css reads html.nexus-keyboard-open.
        var isTextField = function (el) {
            if (!el || !el.tagName) return false;
            var tag = el.tagName.toLowerCase();
            if (tag === 'textarea' || el.isContentEditable) return true;
            if (tag !== 'input') return false;
            var type = (el.getAttribute('type') || 'text').toLowerCase();
            return ['text', 'search', 'email', 'url', 'tel', 'number', 'password'].indexOf(type) !== -1;
        };
        document.addEventListener('focusin', function (e) {
            var textFieldFocused = isTextField(e.target);
            html.classList.toggle('nexus-keyboard-open', textFieldFocused);
            if (textFieldFocused) {
                if (stateBeforeKeyboard === null) stateBeforeKeyboard = currentState;
                lockKeyboardLayout();
                applyState(STATE_COLLAPSED);
            }
        });
        document.addEventListener('focusout', function () {
            // The next focusin (if focus moves to another field) sets it again.
            html.classList.remove('nexus-keyboard-open');
            unlockKeyboardLayout();
        });

        // Orientation / resize
        window.addEventListener('orientationchange', function () {
            unlockKeyboardLayout();
            onOrientationChange();
        });
        window.addEventListener('resize', function () {
            recalcHeights();
            updateKeyboardLayout();
        });

        console.log('[MobileChatOverlay] Overlay chat active — fullscreen avatar mode.');
    }

    /* ── Boot ── */
    if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
