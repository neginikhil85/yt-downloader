const { ipcMain } = require('electron');
const IPC = require('../../shared/ipcChannels.json');
const { isAdblockEnabled, isAdblockReady, setAdblockEnabled } = require('../services/adblockService');
const { configureBrowserSession } = require('../sessions/browserSessionFactory');
const { clearPartitionData, clearOriginsData } = require('../sessions/sessionCleaner');
const { syncFireTabState, notifyFireCloseComplete } = require('../sessions/fireShutdownCoordinator');
const { initDisplayMediaPicker, resolveDisplayMediaPick } = require('../sessions/displayMedia/displayMediaPicker');

function registerBrowserIpc(getMainWindow) {
    initDisplayMediaPicker(getMainWindow);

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
