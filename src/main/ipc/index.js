const { registerMediaIpc } = require('./mediaIpc');
const { registerDownloadsIpc } = require('./downloadsIpc');
const { registerBrowserIpc } = require('./browserIpc');
const { registerExtensionsIpc } = require('./extensionsIpc');
const { registerP2PIpc } = require('./p2pIpc');

function registerIpcHandlers(getMainWindow) {
    registerMediaIpc(getMainWindow);
    registerDownloadsIpc(getMainWindow);
    registerBrowserIpc(getMainWindow);
    registerExtensionsIpc(getMainWindow);
    registerP2PIpc(getMainWindow);
}

module.exports = { registerIpcHandlers };
