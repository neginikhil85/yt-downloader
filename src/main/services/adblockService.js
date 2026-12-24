// ==========================================================================
// Research Browser — Session-level Adblocker (EasyList / uBlock filter engine)
//
// Uses @ghostery/adblocker-electron with its pre-compiled EasyList +
// EasyPrivacy + uBlock Origin filter bundle (`assets/adblock-engine.bin`).
// ==========================================================================

const { app, ipcMain, webContents } = require('electron');
const fs = require('fs');
const path = require('path');
const {
    BOT_PROTECTION_HOSTS,
    BOT_PROTECTION_PATH_FRAGMENTS,
    TRUSTED_PORTAL_DOMAINS
} = require('../config/adblockBypass');
const { UBO_YOUTUBE_QUICKFIX_2026 } = require('./adblock/youtubeQuickfix');
const { addLog } = require('./diagnostics/errorLogStore');

let ElectronBlocker = null;
let fullLists = [];
let parseDomain = null;
try {
    ({ ElectronBlocker, fullLists } = require('@ghostery/adblocker-electron'));
    ({ parse: parseDomain } = require('tldts-experimental'));
} catch (err) {
    console.warn('[Adblock] Module unavailable, running without filter engine:', err.message);
}

let blocker = null;
const managedSessions = new Set();
const insertedCssKeys = new Map(); // webContentsId -> Set<cssKey>
let enabled = true;
let youtubeHeadersHook = null;
let ready = false;
let initPromise = null;

function getAdblockConfigPath() {
    try {
        return path.join(app.getPath('userData'), 'adblock-config.json');
    } catch (_) {
        return path.join(require('os').homedir(), '.yt_downloader', 'adblock-config.json');
    }
}

function loadPersistedEnabledState() {
    try {
        const cfgPath = getAdblockConfigPath();
        if (fs.existsSync(cfgPath)) {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
            if (typeof parsed.enabled === 'boolean') return parsed.enabled;
        }
    } catch (_) {}
    return true;
}

function persistEnabledState(nextEnabled) {
    try {
        const cfgPath = getAdblockConfigPath();
        fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
        fs.writeFileSync(cfgPath, JSON.stringify({ enabled: Boolean(nextEnabled) }), 'utf8');
    } catch (_) {}
}

function trackInsertedCssKey(sender, key) {
    if (!sender || !key || sender.isDestroyed()) return;
    const id = sender.id;
    let keys = insertedCssKeys.get(id);
    if (!keys) {
        keys = new Set();
        insertedCssKeys.set(id, keys);
        sender.once('destroyed', () => insertedCssKeys.delete(id));
    }
    keys.add(key);
}

function clearAllInsertedCss() {
    for (const [wcId, keys] of insertedCssKeys.entries()) {
        try {
            const wc = webContents?.fromId ? webContents.fromId(wcId) : null;
            if (wc && !wc.isDestroyed()) {
                for (const key of keys) {
                    wc.removeInsertedCSS(key).catch(() => {});
                }
            }
        } catch (_) {}
    }
    insertedCssKeys.clear();
}

enabled = loadPersistedEnabledState();

function getCachePath() {
    try {
        return path.join(app.getPath('userData'), 'adblock-engine-v3.bin');
    } catch (_) {
        return path.join(require('os').homedir(), '.yt_downloader', 'adblock-engine-v3.bin');
    }
}

function getBundledEnginePath() {
    return path.join(__dirname, '..', '..', '..', 'assets', 'adblock-engine.bin');
}

// Load the pre-bundled EasyList + uBlock engine synchronously so `blocker` is
// ready at 0ms before any window or <webview> is created.
if (ElectronBlocker) {
    try {
        const bundledPath = getBundledEnginePath();
        if (fs.existsSync(bundledPath)) {
            blocker = ElectronBlocker.deserialize(fs.readFileSync(bundledPath));
            ready = true;
        }
    } catch (e) {
        console.warn('[Adblock] Bundled engine load notice:', e.message);
    }
}

function matchesHost(host, domain) {
    return host === domain || host.endsWith('.' + domain);
}

/**
 * Bot-protection, CAPTCHA, and verification endpoints must never be filtered.
 */
function isBotProtectionRequest(url) {
    if (!url) return false;
    const lower = url.toLowerCase();

    if (BOT_PROTECTION_PATH_FRAGMENTS.some((fragment) => lower.includes(fragment))) {
        return true;
    }

    try {
        const host = new URL(url).hostname.toLowerCase();
        return BOT_PROTECTION_HOSTS.some((d) => matchesHost(host, d));
    } catch (_) {}

    return false;
}

function isTrustedPortalUrl(url) {
    if (!url) return false;
    try {
        const host = new URL(url).hostname.toLowerCase();
        return TRUSTED_PORTAL_DOMAINS.some((d) => matchesHost(host, d));
    } catch (_) {
        return false;
    }
}

function shouldBypassAdblock(url, initiatorUrl = '') {
    return isBotProtectionRequest(url) || isTrustedPortalUrl(url) || isTrustedPortalUrl(initiatorUrl);
}

function isYouTubeUrl(url) {
    if (!url) return false;
    try {
        const host = new URL(url).hostname.toLowerCase();
        // Never inject YouTube player quickfix proxies into Studio, upload, or auth origins
        if (
            host === 'studio.youtube.com' ||
            host === 'upload.youtube.com' ||
            host === 'accounts.youtube.com'
        ) {
            return false;
        }
        return (
            host === 'youtube.com' ||
            host.endsWith('.youtube.com') ||
            host === 'youtu.be' ||
            host === 'youtube-nocookie.com' ||
            host.endsWith('.youtube-nocookie.com')
        );
    } catch (_) {
        return false;
    }
}

function registerSyncCosmeticsListener() {
    try {
        ipcMain.removeAllListeners('adblock:get-sync-cosmetics');
        ipcMain.on('adblock:get-sync-cosmetics', (event, url) => {
            if (!enabled || !url || shouldBypassAdblock(url)) {
                event.returnValue = { scripts: [], styles: '', disabled: true };
                return;
            }
            try {
                let scripts = [];
                let styles = '';

                if (blocker) {
                    const parsed = parseDomain ? parseDomain(url) : {};
                    const hostname = parsed.hostname || '';
                    const domain = parsed.domain || '';
                    const res = blocker.getCosmeticsFilters({
                        domain,
                        hostname,
                        url,
                        getBaseRules: true,
                        getInjectionRules: true,
                        getExtendedRules: false,
                        getRulesFromHostname: true,
                        getRulesFromDOM: false
                    });
                    if (res && res.active !== false) {
                        scripts = Array.isArray(res.scripts) ? [...res.scripts] : [];
                        styles = res.styles || '';
                    }
                }

                if (isYouTubeUrl(url)) {
                    // Replace Ghostery's 2024 XHR-only serverContract scripts (8-12)
                    // with uBlock Origin's current 2026 fetch/JSON.stringify version.
                    scripts = scripts.filter(
                        (s) => !s.includes('serverContract') && !s.includes('jsonEditXhrRequestFn')
                    );
                    scripts.push(UBO_YOUTUBE_QUICKFIX_2026);
                }

                if (styles && event.sender && !event.sender.isDestroyed()) {
                    const sender = event.sender;
                    sender.insertCSS(styles, { cssOrigin: 'user' })
                        .then((key) => {
                            if (enabled) trackInsertedCssKey(sender, key);
                            else if (key && !sender.isDestroyed()) sender.removeInsertedCSS(key).catch(() => {});
                        })
                        .catch(() => {});
                }

                event.returnValue = { scripts, styles };
            } catch (e) {
                addLog({
                    level: 'error',
                    source: 'adblock',
                    category: 'cosmetics.sync',
                    message: `Sync cosmetics error: ${e.message}`,
                    detail: e.stack || '',
                    url
                });
                event.returnValue = { scripts: [], styles: '' };
            }
        });
    } catch (e) {
        console.warn('[Adblock] Sync listener registration notice:', e.message);
    }
}

registerSyncCosmeticsListener();

function attachNetworkHandlersToSession(sess) {
    if (!sess || !blocker) return;

    sess.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
        const initiatorUrl = details.initiator || details.referrer || '';
        if (!enabled || shouldBypassAdblock(details.url, initiatorUrl)) {
            callback({});
            return;
        }
        try {
            blocker.onBeforeRequest(details, (response) => {
                if (response && response.redirectURL) {
                    callback({ cancel: true });
                    return;
                }
                callback(response);
            });
        } catch (err) {
            addLog({
                level: 'error',
                source: 'adblock',
                category: 'webRequest.onBeforeRequest',
                message: `Adblock request error: ${err.message}`,
                detail: err.stack || '',
                url: details.url || ''
            });
            callback({});
        }
    });

    sess.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
        try {
            if (typeof youtubeHeadersHook === 'function') {
                youtubeHeadersHook(details);
            }
        } catch (err) {
            addLog({
                level: 'error',
                source: 'network',
                category: 'headers.received',
                message: `Header hook error: ${err.message}`,
                detail: err.stack || '',
                url: details.url || ''
            });
        }
        callback({ responseHeaders: details.responseHeaders });
    });
}

function attachHeadersOnlyToSession(sess) {
    if (!sess) return;
    sess.webRequest.onBeforeRequest(null);
    sess.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
        if (typeof youtubeHeadersHook === 'function') {
            youtubeHeadersHook(details);
        }
        callback({ responseHeaders: details.responseHeaders });
    });
}

function attachNetworkHandlers() {
    for (const sess of managedSessions) attachNetworkHandlersToSession(sess);
}

function attachHeadersOnly() {
    for (const sess of managedSessions) attachHeadersOnlyToSession(sess);
}

function attachAdblockToSession(sess) {
    if (!sess) return;
    if (typeof sess.registerPreloadScript !== 'function') {
        sess.registerPreloadScript = () => 'bruno-preload-shim';
        sess.unregisterPreloadScript = () => {};
    }
    managedSessions.add(sess);
    if (ready && blocker && enabled) {
        attachNetworkHandlersToSession(sess);
    } else {
        attachHeadersOnlyToSession(sess);
    }
}

function detachAdblockFromSession(sess) {
    if (!sess) return;
    managedSessions.delete(sess);
    try {
        sess.webRequest.onBeforeRequest(null);
        sess.webRequest.onHeadersReceived(null);
    } catch {}
}

function guardCosmeticIpc() {
    if (!blocker) return;
    try {
        ipcMain.removeHandler('@ghostery/adblocker/is-mutation-observer-enabled');
        ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', async (event) => {
            if (!enabled || !blocker) return false;
            return blocker.onIsMutationObserverEnabled(event);
        });

        ipcMain.removeHandler('@ghostery/adblocker/inject-cosmetic-filters');
        ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', async (event, url, msg) => {
            if (!enabled || shouldBypassAdblock(url)) return;
            if (msg === undefined) return;
            return blocker.onInjectCosmeticFilters(event, url, msg);
        });

        registerSyncCosmeticsListener();
    } catch (e) {
        console.warn('[Adblock] Cosmetic guard skipped:', e.message);
    }
}

async function initAdblockService(session, options = {}) {
    if (options.applyYoutubeHeaders) {
        youtubeHeadersHook = options.applyYoutubeHeaders;
    }
    if (session) {
        attachAdblockToSession(session);
    }
    if (initPromise) return initPromise;

    if (!ElectronBlocker) {
        attachHeadersOnly();
        return false;
    }

    initPromise = (async () => {
        if (!blocker) {
            const cachePath = getCachePath();
            const caching = {
                path: cachePath,
                read: async (p) => fs.promises.readFile(p),
                write: async (p, data) => {
                    await fs.promises.mkdir(path.dirname(p), { recursive: true });
                    await fs.promises.writeFile(p, data);
                }
            };

            try {
                blocker = await ElectronBlocker.fromLists(fetch, fullLists, {
                    enableCompression: true,
                    loadCosmeticFilters: true,
                    loadNetworkFilters: true
                }, caching);
            } catch (err) {
                console.warn('[Adblock] fullLists failed, using ads+tracking prebuilt:', err.message);
                blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, caching);
            }
        }

        guardCosmeticIpc();
        attachNetworkHandlers();

        ready = true;
        console.log(`[Adblock] Engine ready (enabled=${enabled})`);
        return true;
    })().catch((err) => {
        console.error('[Adblock] Init failed:', err);
        ready = false;
        attachHeadersOnly();
        throw err;
    });

    return initPromise;
}

function isAdblockEnabled() {
    return enabled;
}

function isAdblockReady() {
    return ready;
}

function setAdblockEnabled(next) {
    enabled = !!next;
    persistEnabledState(enabled);

    if (!enabled) {
        clearAllInsertedCss();
        attachHeadersOnly();
        return { success: true, enabled, ready };
    }

    if (!ready || managedSessions.size === 0 || !blocker) {
        return { success: true, enabled, ready: false };
    }

    guardCosmeticIpc();
    attachNetworkHandlers();

    return { success: true, enabled, ready: true };
}

module.exports = {
    initAdblockService,
    attachAdblockToSession,
    detachAdblockFromSession,
    isAdblockEnabled,
    isAdblockReady,
    setAdblockEnabled
};
