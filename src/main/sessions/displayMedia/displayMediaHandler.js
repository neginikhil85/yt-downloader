const { webContents: webContentsApi } = require('electron');
const { pickShareSource } = require('./displayMediaPicker');

// The picker runs in the permission step: denying there rejects getDisplayMedia() with
// NotAllowedError (what Chrome returns on Cancel, which Meet ignores), whereas denying in the
// display-media handler yields AbortError and Meet shows "Can't share your screen".
const GRANT_TTL_MS = 15000;
const grantedChoices = new Map();

function isDisplayCaptureRequest(permission, details) {
    if (permission === 'display-capture') return true;
    // Electron 34 reports getDisplayMedia() as 'media' with no camera/microphone media types.
    return permission === 'media' && Array.isArray(details?.mediaTypes) && details.mediaTypes.length === 0;
}

function takeGrantedChoice(webContentsId) {
    const granted = grantedChoices.get(webContentsId);
    grantedChoices.delete(webContentsId);
    return granted && granted.expiresAt > Date.now() ? granted : null;
}

async function handlePermissionRequest(contents, permission, callback, details) {
    if (!isDisplayCaptureRequest(permission, details)) {
        // Same as Electron's default behaviour when no permission handler is installed.
        callback(true);
        return;
    }

    try {
        const choice = await pickShareSource(details?.securityOrigin || details?.requestingUrl || '');
        if (!choice || !contents || contents.isDestroyed()) {
            callback(false);
            return;
        }
        grantedChoices.set(contents.id, { ...choice, expiresAt: Date.now() + GRANT_TTL_MS });
        callback(true);
    } catch (err) {
        console.warn('[ScreenShare] Source picker failed:', err.message);
        callback(false);
    }
}

function handleDisplayMediaRequest(request, callback) {
    const contents = request.frame ? webContentsApi.fromFrame(request.frame) : null;
    const granted = contents ? takeGrantedChoice(contents.id) : null;
    if (!granted) {
        callback(null);
        return;
    }
    const shareAudio = granted.shareAudio && request.audioRequested && process.platform === 'win32';
    callback(shareAudio ? { video: granted.source, audio: 'loopback' } : { video: granted.source });
}

function attachDisplayMediaHandler(sess) {
    if (!sess || typeof sess.setDisplayMediaRequestHandler !== 'function') return;
    sess.setPermissionRequestHandler(handlePermissionRequest);
    sess.setDisplayMediaRequestHandler(handleDisplayMediaRequest);
}

module.exports = { attachDisplayMediaHandler };
