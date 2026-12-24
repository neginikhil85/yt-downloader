const { BrowserWindow } = require('electron');
const path = require('path');
const { resolvePageShortcut } = require('../browserShortcuts');
const IPC = require('../../shared/ipcChannels.json');

function sendToRenderer(getMainWindow, channel, payload) {
    const win = getMainWindow();
    if (win && !win.isDestroyed() && win.webContents) {
        win.webContents.send(channel, payload);
    }
}

function attachGuestWebviewPreferences(webPreferences, params) {
    if (params && params.partition === 'bruno-devtools') {
        delete webPreferences.preload;
        webPreferences.contextIsolation = true;
        webPreferences.nodeIntegration = false;
        webPreferences.sandbox = true;
        return;
    }
    if (params && params.partition && params.partition !== 'persist:main') {
        try {
            const { configureBrowserSession } = require('../sessions/browserSessionFactory');
            configureBrowserSession(params.partition, { isPrimary: false }).catch(() => {});
        } catch {}
    }
    webPreferences.preload = path.join(__dirname, '..', 'preload', 'browserGuestPreload.js');
    webPreferences.contextIsolation = false;
    webPreferences.nodeIntegration = false;
    webPreferences.sandbox = false;
}

const AUTH_POPUP_URL_RE = /accounts\.google\.com|accounts\.youtube\.com|oauth2\.googleapis\.com|studio\.youtube\.com\/reauth|myaccount\.google\.com\/(?:signinoptions|verification|interstitials)|[?&]rapt=|\/reauth(?:[/?#]|$)|login\.microsoftonline\.com|appleid\.apple\.com|\/oauth|\/authorize|\/signin|\/otp|digilocker|epfindia/i;

function isAuthOrScriptPopup(url, disposition, features) {
    if (!url || url === 'about:blank' || url.startsWith('javascript:')) return true;
    if (typeof features === 'string' && /\b(width|height|left|top|popup|menubar|toolbar|location|resizable)\b/i.test(features)) {
        return true;
    }
    // Keep window.opener alive for reauth / security-verification / OAuth flows even
    // when opened via window.open(url, '_blank') without popup features.
    if (disposition !== 'background-tab' && AUTH_POPUP_URL_RE.test(url)) {
        return true;
    }
    return false;
}

function parsePopupDimension(features, name, fallback, min, max) {
    if (typeof features !== 'string') return fallback;
    const match = features.match(new RegExp(`\\b${name}\\s*=\\s*(\\d+)`, 'i'));
    if (!match) return fallback;
    const parsed = parseInt(match[1], 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function registerWebContentsContainment(app, getMainWindow) {
    const routeToTab = (url, disposition) => {
        if (url && /^https?:/i.test(url)) {
            sendToRenderer(getMainWindow, IPC.browser.OPEN_TAB_EVENT, {
                url,
                activate: disposition !== 'background-tab'
            });
        }
        return { action: 'deny' };
    };

    const handleGuestWindowOpen = ({ url, disposition, features }) => {
        // Preserve real popups (OTP, OAuth, DigiLocker, payment gateways) so window.opener stays intact
        if (isAuthOrScriptPopup(url, disposition, features)) {
            const mainWin = getMainWindow();
            return {
                action: 'allow',
                overrideBrowserWindowOptions: {
                    width: parsePopupDimension(features, 'width', 980, 360, 1440),
                    height: parsePopupDimension(features, 'height', 720, 320, 1000),
                    autoHideMenuBar: true,
                    parent: mainWin && !mainWin.isDestroyed() ? mainWin : undefined,
                    webPreferences: {
                        contextIsolation: true,
                        nodeIntegration: false,
                        sandbox: true
                    }
                }
            };
        }
        return routeToTab(url, disposition);
    };

    app.on('web-contents-created', (event, contents) => {
        let type = '';
        try { type = contents.getType(); } catch (e) {}

        if (type === 'webview') {
            contents.setWindowOpenHandler(handleGuestWindowOpen);
            contents.on('before-input-event', (e, input) => {
                const hit = resolvePageShortcut(input);
                if (!hit) return;
                e.preventDefault();
                sendToRenderer(getMainWindow, IPC.browser.SHORTCUT_EVENT, hit);
            });
            return;
        }

        if (type === 'window') {
            const mainWin = getMainWindow();
            const isMainWindow = Boolean(mainWin && !mainWin.isDestroyed() && mainWin.webContents.id === contents.id);

            if (isMainWindow) {
                contents.on('will-attach-webview', (evt, webPreferences, params) => {
                    attachGuestWebviewPreferences(webPreferences, params);
                });
                contents.setWindowOpenHandler(({ url, disposition }) => routeToTab(url, disposition));
                contents.on('will-navigate', (e, url) => {
                    if (!url.startsWith('file://')) {
                        e.preventDefault();
                        routeToTab(url, 'foreground-tab');
                    }
                });
            } else {
                // Guest popup BrowserWindow: allow normal navigation and nested popups
                contents.setWindowOpenHandler(handleGuestWindowOpen);
            }
        }
    });
}

module.exports = {
    attachGuestWebviewPreferences,
    registerWebContentsContainment
};
