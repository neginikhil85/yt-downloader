const { ipcMain, webContents } = require('electron');
const IPC = require('../../shared/ipcChannels.json');
const { isAdblockEnabled, isAdblockReady, setAdblockEnabled } = require('../services/adblockService');
const { configureBrowserSession } = require('../sessions/browserSessionFactory');
const { clearPartitionData, clearOriginsData } = require('../sessions/sessionCleaner');
const { syncFireTabState, notifyFireCloseComplete } = require('../sessions/fireShutdownCoordinator');
const { initDisplayMediaPicker, resolveDisplayMediaPick } = require('../sessions/displayMedia/displayMediaPicker');

function resolveGuestWebContents(id) {
    const numId = Number(id);
    if (!Number.isInteger(numId) || numId <= 0) return null;
    const wc = webContents.fromId(numId);
    if (!wc || wc.isDestroyed() || wc.getType() !== 'webview') return null;
    return wc;
}

function registerDevToolsIpc() {
    ipcMain.handle(IPC.browser.DEVTOOLS_ATTACH, (event, { targetId, devToolsId } = {}) => {
        const target = resolveGuestWebContents(targetId);
        const dt = resolveGuestWebContents(devToolsId);
        if (!target || !dt) return { success: false, error: 'Invalid webContents ID' };
        try {
            if (target.isDevToolsOpened()) target.closeDevTools();
            target.setDevToolsWebContents(dt);
            target.openDevTools();
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle(IPC.browser.DEVTOOLS_CLOSE, (event, targetId) => {
        const target = resolveGuestWebContents(targetId);
        if (!target) return { success: false };
        try {
            if (target.isDevToolsOpened()) target.closeDevTools();
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle(IPC.browser.DEVTOOLS_DETACH, (event, targetId) => {
        const target = resolveGuestWebContents(targetId);
        if (!target) return { success: false };
        try {
            if (target.isDevToolsOpened()) target.closeDevTools();
            target.openDevTools({ mode: 'detach' });
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });
}

function registerBrowserIpc(getMainWindow) {
    initDisplayMediaPicker(getMainWindow);
    registerDevToolsIpc();

    ipcMain.handle(IPC.screenShare.RESPOND, (event, payload) => resolveDisplayMediaPick(event.sender, payload));

    ipcMain.handle(IPC.adblock.GET_STATE, () => ({
        enabled: isAdblockEnabled(),
        ready: isAdblockReady()
    }));

    ipcMain.handle(IPC.adblock.SET_ENABLED, (event, enabled) => setAdblockEnabled(!!enabled));

    ipcMain.handle(IPC.browser.ENSURE_PARTITION, async (event, partition) => {
        await configureBrowserSession(partition, { getMainWindow, isPrimary: false });
        return { success: true, partition };
    });

    ipcMain.handle(IPC.browser.CLEAR_PARTITION, (event, partition) => clearPartitionData(partition));

    ipcMain.handle(IPC.browser.CLEAR_ORIGINS, (event, { partition, origins } = {}) =>
        clearOriginsData(partition, origins)
    );

    ipcMain.handle(IPC.browser.FIRE_SYNC_STATE, (event, payload) => syncFireTabState(payload));

    ipcMain.handle(IPC.browser.FIRE_APP_CLOSE_READY, () => {
        notifyFireCloseComplete();
        return { success: true };
    });
}

module.exports = { registerBrowserIpc };
