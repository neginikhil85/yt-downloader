const { app, BrowserWindow, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { DESKTOP_UA } = require('./config/userAgents');
const { createMainWindow, getMainWindow } = require('./windowManager');
const { registerIpcHandlers } = require('./ipc');
const { registerMediaSchemePrivileges, registerMediaProtocolHandler } = require('./protocols/mediaProtocol');
const { setupSessionSecurity } = require('./sessions/sessionSecurityHeaders');
const { configureBrowserSession } = require('./sessions/browserSessionFactory');
const { attachDisplayMediaHandler } = require('./sessions/displayMedia/displayMediaHandler');
const { markAppQuitting } = require('./sessions/fireShutdownCoordinator');
const { registerWebContentsContainment } = require('./window/webContentsGuard');

const beforeQuitHooks = [];

function registerBeforeQuitHook(fn) {
    if (typeof fn === 'function') beforeQuitHooks.push(fn);
}

function configureAppIdentity() {
    app.name = 'bruno';
    if (typeof app.setName === 'function') app.setName('bruno');
    if (process.platform === 'win32') app.setAppUserModelId('com.bruno.bruno');
    app.userAgentFallback = DESKTOP_UA;
}

function configureSystemPath() {
    if (process.platform === 'win32') return;
    const extraPaths = [
        path.join(os.homedir(), 'homebrew', 'bin'),
        path.join(os.homedir(), 'homebrew', 'sbin'),
        '/opt/homebrew/bin',
        '/opt/homebrew/sbin',
        '/usr/local/bin',
        '/usr/local/sbin',
        path.join(os.homedir(), '.local/bin'),
        '/usr/bin',
        '/bin'
    ];
    const currentPaths = (process.env.PATH || '').split(':');
    const merged = Array.from(new Set([...extraPaths, ...currentPaths].filter((p) => p && fs.existsSync(p))));
    process.env.PATH = merged.join(':');
}

function configureCommandLineSwitches() {
    app.commandLine.appendSwitch('log-level', '3');
    app.commandLine.appendSwitch('disable-logging');
    app.commandLine.appendSwitch('ignore-certificate-errors');
    app.commandLine.appendSwitch('allow-insecure-localhost');
}

function configureHostDnsResolver() {
    if (typeof app.configureHostResolver !== 'function') return;
    try {
        app.configureHostResolver({
            enableBuiltInResolver: true,
            secureDnsMode: 'automatic',
            enableAdditionalDnsQueryTypes: true
        });
    } catch (err) {
        console.warn('[Network] Host resolver config notice:', err.message);
    }
}

async function onAppReady() {
    configureHostDnsResolver();
    setupSessionSecurity(session.defaultSession);
    attachDisplayMediaHandler(session.defaultSession);
    registerMediaProtocolHandler();

    // Register IPC handlers first so local HTTP/proxy services are up before session proxy checks
    registerIpcHandlers(getMainWindow);

    await configureBrowserSession('persist:main', {
        getMainWindow,
        isPrimary: true
    });

    const { initExtensionService } = require('./services/extensionService');
    try {
        await initExtensionService();
    } catch (err) {
        console.warn('[Extensions] Startup init notice:', err.message);
    }

    createMainWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
}

function bootstrapApplication() {
    configureAppIdentity();
    configureSystemPath();
    configureCommandLineSwitches();
    registerMediaSchemePrivileges();

    app.whenReady().then(onAppReady);

    app.on('certificate-error', (event, webContents, url, error, certificate, callback) => {
        event.preventDefault();
        callback(true);
    });

    registerWebContentsContainment(app, getMainWindow);

    let isQuittingCleanupDone = false;
    app.on('before-quit', async (event) => {
        markAppQuitting();
        if (isQuittingCleanupDone || beforeQuitHooks.length === 0) return;
        event.preventDefault();
        isQuittingCleanupDone = true;
        for (const hook of beforeQuitHooks) {
            try { await hook(); } catch (err) { console.warn('[Shutdown] Hook warning:', err.message); }
        }
        app.quit();
    });

    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') app.quit();
    });
}

module.exports = {
    bootstrapApplication,
    registerBeforeQuitHook
};
