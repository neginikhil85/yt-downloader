const { ipcMain } = require('electron');
const IPC = require('../../shared/ipcChannels.json');
const {
    initP2PService,
    startSendingFile,
    cancelSendingFile,
    receiveByCodeOrPeer,
    inspectToken,
    cancelReceiving,
    sendClipboardToPeer,
    setProgressCallback,
    getLocalInfo,
    getPortalInfo,
    getDiagnostics,
    openSettings
} = require('../services/p2pShareService');
const { getDiscoveredPeers } = require('../services/p2p/p2pDiscovery');
const { compressToken, decompressToken } = require('../services/p2p/p2pTokenCodec');

function registerP2PIpc(getMainWindow) {
    initP2PService();

    setProgressCallback((eventName, payload) => {
        const win = getMainWindow();
        if (win && !win.isDestroyed() && win.webContents) {
            win.webContents.send(eventName, payload);
        }
    });

    ipcMain.handle(IPC.p2p.GET_LOCAL_INFO, () => getLocalInfo());
    ipcMain.handle(IPC.p2p.GET_PORTAL_INFO, (event, pin) => getPortalInfo(pin));
    ipcMain.handle(IPC.p2p.GET_PEERS, () => getDiscoveredPeers());
    ipcMain.handle(IPC.p2p.START_SEND, (event, filePath) => startSendingFile(filePath));
    ipcMain.handle(IPC.p2p.CANCEL_SEND, () => cancelSendingFile());
    ipcMain.handle(IPC.p2p.INSPECT_TOKEN, (event, tokenStr) => inspectToken(tokenStr));

    ipcMain.handle(IPC.p2p.RECEIVE_TOKEN, (event, { token, targetDir }) =>
        receiveByCodeOrPeer({ token, targetDir })
    );
    ipcMain.handle(IPC.p2p.RECEIVE_CODE, (event, params) =>
        receiveByCodeOrPeer(typeof params === 'string' ? { code: params } : params)
    );
    ipcMain.handle(IPC.p2p.RECEIVE_PEER, (event, { ip, port, code, targetDir }) =>
        receiveByCodeOrPeer({ ip, port, code, targetDir })
    );
    ipcMain.handle(IPC.p2p.CANCEL_RECEIVE, () => cancelReceiving());

    ipcMain.handle(IPC.p2p.SEND_CLIPBOARD, (event, { ip, port, text }) =>
        sendClipboardToPeer(ip, port, text)
    );
    ipcMain.handle(IPC.p2p.COMPRESS_TOKEN, (event, obj) => compressToken(obj));
    ipcMain.handle(IPC.p2p.DECOMPRESS_TOKEN, (event, tokenStr) => decompressToken(tokenStr));
    ipcMain.handle(IPC.p2p.GET_DIAGNOSTICS, () => getDiagnostics());
    ipcMain.handle(IPC.p2p.OPEN_NETWORK_SETTINGS, (event, actionId) => openSettings(actionId));
}

module.exports = { registerP2PIpc };
