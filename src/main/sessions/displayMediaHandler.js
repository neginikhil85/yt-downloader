const crypto = require('crypto');
const { desktopCapturer } = require('electron');
const IPC = require('../../shared/ipcChannels.json');

// Without a display-media handler Electron rejects getDisplayMedia() with "NotSupportedError: Not supported".
const PICK_TIMEOUT_MS = 120000;
const THUMBNAIL_SIZE = { width: 320, height: 180 };

const pendingPicks = new Map();
let getMainWindowRef = () => null;

function toPickerSource(source) {
    const thumb = source.thumbnail && !source.thumbnail.isEmpty() ? source.thumbnail.toDataURL() : '';
    const icon = source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : '';
    return {
        id: source.id,
        name: source.name,
        type: source.id.startsWith('screen:') ? 'screen' : 'window',
        thumbnail: thumb,
        appIcon: icon
    };
}

function settlePick(requestId, choice) {
    const pending = pendingPicks.get(requestId);
    if (!pending) return;
    pendingPicks.delete(requestId);
    clearTimeout(pending.timer);
    pending.resolve(choice);
}

function askRendererToPick(win, payload, allowedSourceIds) {
    // Only one picker can be on screen; a newer request supersedes the older one.
    for (const requestId of [...pendingPicks.keys()]) settlePick(requestId, null);

    return new Promise((resolve) => {
        const requestId = crypto.randomUUID();
        const timer = setTimeout(() => settlePick(requestId, null), PICK_TIMEOUT_MS);
        pendingPicks.set(requestId, { resolve, timer, allowedSourceIds });

        if (win.isMinimized()) win.restore();
        win.focus();
        win.webContents.send(IPC.screenShare.PICK_EVENT, { requestId, ...payload });
    });
}

async function handleDisplayMediaRequest(request, callback) {
    const win = getMainWindowRef();
    if (!win || win.isDestroyed()) {
        callback(null);
        return;
    }

    try {
        const sources = await desktopCapturer.getSources({
            types: ['screen', 'window'],
            thumbnailSize: THUMBNAIL_SIZE,
            fetchWindowIcons: true
        });
        // System audio loopback capture is only supported by Electron on Windows.
        const audio = { requested: Boolean(request.audioRequested), supported: process.platform === 'win32' };
        const choice = await askRendererToPick(win, {
            origin: request.securityOrigin || '',
            audio,
            sources: sources.map(toPickerSource)
        }, new Set(sources.map((s) => s.id)));

        const source = choice ? sources.find((s) => s.id === choice.sourceId) : null;
        if (!source) {
            callback(null);
            return;
        }
        const shareAudio = audio.requested && audio.supported && choice.shareAudio;
        callback(shareAudio ? { video: source, audio: 'loopback' } : { video: source });
    } catch (err) {
        console.warn('[ScreenShare] Display media request failed:', err.message);
        callback(null);
    }
}

function initDisplayMediaPicker(getMainWindow) {
    if (typeof getMainWindow === 'function') getMainWindowRef = getMainWindow;
}

function attachDisplayMediaHandler(sess) {
    if (!sess || typeof sess.setDisplayMediaRequestHandler !== 'function') return;
    sess.setDisplayMediaRequestHandler(handleDisplayMediaRequest);
}

/**
 * Resolves a pending picker request. Only the main app window may answer, and only
 * with a source id that was actually offered for that request.
 */
function resolveDisplayMediaPick(sender, { requestId, sourceId, shareAudio } = {}) {
    const win = getMainWindowRef();
    if (!win || win.isDestroyed() || sender !== win.webContents) return false;
    const pending = pendingPicks.get(requestId);
    if (!pending) return false;
    const isAllowed = typeof sourceId === 'string' && pending.allowedSourceIds.has(sourceId);
    settlePick(requestId, isAllowed ? { sourceId, shareAudio: Boolean(shareAudio) } : null);
    return true;
}

module.exports = {
    initDisplayMediaPicker,
    attachDisplayMediaHandler,
    resolveDisplayMediaPick
};
