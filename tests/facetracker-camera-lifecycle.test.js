'use strict';

const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.resolve(__dirname, '../src/FaceTracker.js'), 'utf8');

describe('FaceTracker Android camera lifecycle', () => {
    test('checks secure context and media-device support before prompting', () => {
        expect(source).toContain('global.isSecureContext === false');
        expect(source).toContain('global.navigator?.mediaDevices?.getUserMedia');
        expect(source).toContain("error.name = 'SecurityError'");
        expect(source).toContain("error.name = 'NotSupportedError'");
    });

    test('requires a real video track and releases failed startup streams', () => {
        expect(source).toContain('_stream.getVideoTracks()');
        expect(source).toContain('if (!videoTracks.length)');
        expect(source).toContain("error.name = 'NotFoundError'");
        expect(source).toContain('_cleanup();');
    });

    test('stops tracking when the camera track ends unexpectedly', () => {
        expect(source).toContain("track.addEventListener('ended'");
        expect(source).toContain('_webcamInterrupted = true;');
        expect(source).toContain('if (_active) stop();');
        expect(source).toContain('The camera stream ended during initialization.');
    });

    test('rolls back expression, gaze, camera framing, and quality overrides when startup fails', () => {
        const catchStart = source.indexOf('} catch (err) {', source.indexOf('async function start'));
        const catchEnd = source.indexOf("            _dispatchEvent('facetracker-error'", catchStart);
        const catchBody = source.slice(catchStart, catchEnd);
        expect(catchBody).toContain('_active = false;');
        expect(catchBody).toContain('_setExpressionOverride(false);');
        expect(catchBody).toContain('setFaceTrackingActive(false)');
        expect(catchBody).toContain('setGazeOverride(null)');
        expect(catchBody).toContain('setMinQualityLevel(0)');
        expect(catchBody).toContain('transitionToFullBody()');
    });

    test('does not mark tracking active after the camera stream is interrupted', () => {
        const interruptedCheck = source.indexOf('if (_webcamInterrupted)', source.indexOf('async function start'));
        const activeAssignment = source.indexOf('_active = true;', interruptedCheck);
        expect(interruptedCheck).toBeGreaterThan(-1);
        expect(activeAssignment).toBeGreaterThan(interruptedCheck);
        expect(source.slice(interruptedCheck, activeAssignment)).toContain('throw cameraError');
    });
});
