const { session } = require('electron');
const net = require('net');
const path = require('path');
const { setupSessionSecurity, applyYoutubeEmbedHeaders } = require('./sessionSecurityHeaders');
const { attachDisplayMediaHandler } = require('./displayMedia/displayMediaHandler');
const { initAdblockService, attachAdblockToSession, detachAdblockFromSession } = require('../services/adblockService');
const { initBrowserDownloads, attachDownloadsToSession } = require('../services/browserDownloadService');

const configuredPartitions = new Set();

function registerWebstorePreload(sess) {
    try {
        const webstorePreload = path.join(__dirname, '..', 'preload', 'webstoreCompat.js');
        if (typeof sess.registerPreloadScript === 'function') {
            sess.registerPreloadScript({
                id: 'bruno-webstore-compat',
                type: 'frame',
                filePath: webstorePreload
            });
        } else if (typeof sess.setPreloads === 'function') {
            const current = sess.getPreloads();
            if (!current.includes(webstorePreload)) {
                sess.setPreloads([...current, webstorePreload]);
            }
        }
    } catch (err) {
        console.warn('[BrowserPreloads] Registration skipped:', err.message);
    }
}

function waitForLoopbackPort(port, attempts = 20) {
    return new Promise((resolve) => {
        const tryOnce = (left) => {
            const sock = net.connect(port, '127.0.0.1');
            sock.once('connect', () => { sock.destroy(); resolve(true); });
            sock.once('error', () => {
                sock.destroy();
                if (left <= 0) return resolve(false);
                setTimeout(() => tryOnce(left - 1), 150);
            });
        };
        tryOnce(attempts);
    });
}

async function applyWindowsNetskopeProxy(sess) {
    if (process.platform !== 'win32') return;
    const { getLocalProxyPort } = require('../network/localStreamProxy');
    const proxyPort = getLocalProxyPort() || 9876;
    const ready = await waitForLoopbackPort(proxyPort);
    if (!ready) {
        console.warn(`[Netskope Bypass] Local proxy not reachable on 127.0.0.1:${proxyPort}; leaving direct.`);
        return;
    }
    try {
        await sess.setProxy({
            proxyRules: `http://127.0.0.1:${proxyPort}`,
            proxyBypassRules: 'localhost;127.0.0.1;[::1];<local>'
        });
    } catch (err) {
        console.warn('[Netskope Bypass] setProxy failed:', err.message);
    }
}

async function configureBrowserSession(partition = 'persist:main', { getMainWindow, isPrimary = false } = {}) {
    const sess = session.fromPartition(partition);
    if (configuredPartitions.has(partition)) return sess;
    configuredPartitions.add(partition);

    setupSessionSecurity(sess, { ownHeadersReceived: false });
    attachDisplayMediaHandler(sess);
    registerWebstorePreload(sess);

    if (isPrimary && getMainWindow) {
        initBrowserDownloads(sess, getMainWindow);
    } else {
        attachDownloadsToSession(sess);
    }

    try {
        if (isPrimary) {
            await initAdblockService(sess, { applyYoutubeHeaders: applyYoutubeEmbedHeaders });
        } else {
            attachAdblockToSession(sess);
        }
    } catch (err) {
        console.warn(`[Adblock] Partition ${partition} fallback:`, err.message);
        sess.webRequest.onHeadersReceived((details, callback) => {
            applyYoutubeEmbedHeaders(details);
            callback({ responseHeaders: details.responseHeaders });
        });
    }

    await applyWindowsNetskopeProxy(sess);
    return sess;
}

function releaseBrowserSession(partition) {
    if (!partition || partition === 'persist:main') return;
    configuredPartitions.delete(partition);
    try {
        const sess = session.fromPartition(partition);
        detachAdblockFromSession(sess);
    } catch {}
}

module.exports = {
    configureBrowserSession,
    releaseBrowserSession
};
