const { ipcMain, dialog, webContents } = require('electron');
const IPC = require('../../shared/ipcChannels.json');
const {
    getInstalledExtensions,
    getCuratedAddons,
    installExtensionFromWebStore,
    installUnpackedExtension,
    toggleExtension,
    removeExtension,
    openExtensionFolder
} = require('../services/extensionService');

function notifyExtensionsChanged(payload = {}) {
    try {
        for (const wc of webContents.getAllWebContents()) {
            if (!wc.isDestroyed()) {
                wc.send(IPC.extensions.CHANGED_EVENT, payload);
            }
        }
    } catch (e) {
        console.warn('[IPC] notifyExtensionsChanged error:', e);
    }
}

function registerExtensionsIpc(getMainWindow) {
    ipcMain.handle(IPC.extensions.GET_INSTALLED, () => getInstalledExtensions());
    ipcMain.handle(IPC.extensions.GET_CURATED, () => getCuratedAddons());

    ipcMain.handle(IPC.extensions.INSTALL, async (event, idOrUrl) => {
        const res = await installExtensionFromWebStore(idOrUrl);
        if (res && res.success) {
            notifyExtensionsChanged({ action: 'install', id: res.extension?.id });
        }
        return res;
    });

    ipcMain.handle(IPC.extensions.INSTALL_UNPACKED, async () => {
        const result = await dialog.showOpenDialog(getMainWindow(), {
            title: 'Select Unpacked Extension Folder',
            properties: ['openDirectory']
        });
        if (result.canceled || !result.filePaths.length) {
            return { success: false, cancelled: true };
        }
        const res = await installUnpackedExtension(result.filePaths[0]);
        if (res && res.success) {
            notifyExtensionsChanged({ action: 'install-unpacked', id: res.extension?.id });
        }
        return res;
    });

    ipcMain.handle(IPC.extensions.TOGGLE, async (event, { id, enabled }) => {
        const res = await toggleExtension(id, enabled);
        if (res && res.success) {
            notifyExtensionsChanged({ action: 'toggle', id, enabled });
        }
        return res;
    });

    ipcMain.handle(IPC.extensions.REMOVE, (event, id) => {
        const res = removeExtension(id);
        if (res && res.success) {
            notifyExtensionsChanged({ action: 'remove', id });
        }
        return res;
    });

    ipcMain.handle(IPC.extensions.OPEN_FOLDER, (event, id) => openExtensionFolder(id));
}

module.exports = { registerExtensionsIpc };
