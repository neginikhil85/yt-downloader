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

    app.on('web-contents-created', (event, contents) => {
        let type = '';
        try { type = contents.getType(); } catch (e) {}

        if (type === 'webview') {
            contents.setWindowOpenHandler(({ url, disposition }) => routeToTab(url, disposition));
            contents.on('before-input-event', (e, input) => {
                const hit = resolvePageShortcut(input);
                if (!hit) return;
                e.preventDefault();
                sendToRenderer(getMainWindow, IPC.browser.SHORTCUT_EVENT, hit);
            });
            return;
        }

        if (type === 'window') {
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
        }
    });
}

module.exports = {
    attachGuestWebviewPreferences,
    registerWebContentsContainment
};
