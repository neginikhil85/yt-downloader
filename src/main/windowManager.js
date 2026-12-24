const { BrowserWindow } = require('electron');
const path = require('path');
const { attachWindowCrashHandler } = require('./services/crashReporter');
const { addLog } = require('./services/diagnostics/errorLogStore');
const { attachGuestWebviewPreferences } = require('./window/webContentsGuard');
const { attachWindowFireCloseGuard } = require('./sessions/fireShutdownCoordinator');

let mainWindow = null;

function createMainWindow() {
    const isMac = process.platform === 'darwin';

    mainWindow = new BrowserWindow({
        width: 1240,
        height: 860,
        minWidth: 980,
        minHeight: 680,
        title: 'YT Studio Pro',
        titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
        titleBarOverlay: isMac ? false : {
            color: '#08090b',
            symbolColor: '#94a3b8',
            height: 38
        },
        trafficLightPosition: isMac ? { x: 14, y: 16 } : undefined,
        autoHideMenuBar: true,
        backgroundColor: '#0c0d0e',
        webPreferences: {
            preload: path.join(__dirname, '..', '..', 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            webviewTag: true
        }
    });

    attachWindowCrashHandler(mainWindow);
    attachWindowFireCloseGuard(mainWindow);

    // Guest webviews: adblock scriptlets + Web Store install shim
    // sandbox: false is required so browserGuestPreload can require() local files
    // and @ghostery/adblocker-electron-preload (DOMMonitor + cosmetic CSS).
    mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
        attachGuestWebviewPreferences(webPreferences, params);
    });

    mainWindow.loadFile(path.join(__dirname, '..', '..', 'renderer', 'index.html'));

    // Forward renderer console logs to stdout and warnings/errors to in-app Error Console
    mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
        const lvl = level === 3 ? 'ERROR' : (level === 2 ? 'WARN' : 'INFO');
        console.log(`[Renderer ${lvl} L${line}]: ${message}`);
        if (level >= 2 && !message.startsWith('[Window Error]:') && !message.startsWith('[Unhandled Rejection]:')) {
            addLog({
                level: level === 3 ? 'error' : 'warn',
                source: 'renderer',
                category: 'console',
                message,
                detail: sourceId ? `${sourceId}:${line}` : `line ${line}`,
                url: sourceId || ''
            });
        }
    });

    mainWindow.on('closed', () => {
        mainWindow = null;
    });

    return mainWindow;
}

function getMainWindow() {
    return mainWindow;
}

module.exports = {
    createMainWindow,
    getMainWindow
};
