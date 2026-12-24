const { contextBridge, ipcRenderer, webUtils } = require('electron');

function onIpc(channel, callback) {
    const handler = (event, data) => callback(data);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
}

function onDualIpc(primary, alias, callback) {
    const handler = (event, data) => callback(data);
    ipcRenderer.on(primary, handler);
    ipcRenderer.on(alias, handler);
    return () => {
        ipcRenderer.removeListener(primary, handler);
        ipcRenderer.removeListener(alias, handler);
    };
}

const mediaApi = {
    searchYouTube: (query, page = 1) => ipcRenderer.invoke('search-youtube', query, page),
    getVideoFormats: (url) => ipcRenderer.invoke('get-video-formats', url),
    getStreamUrl: (url, quality = 'auto') => ipcRenderer.invoke('get-stream-url', url, quality),
    getYouTubeAuth: () => ipcRenderer.invoke('media:get-youtube-auth'),
    setYouTubeAuth: (source) => ipcRenderer.invoke('media:set-youtube-auth', source),
    addYouTubeAccount: () => ipcRenderer.invoke('media:add-youtube-account'),
    removeYouTubeAccount: (accountId) => ipcRenderer.invoke('media:remove-youtube-account', accountId),
    setYouTubeFeedPersonalization: (enabled) => ipcRenderer.invoke('media:set-youtube-feed-personalization', enabled),
    onYouTubeAuthChanged: (cb) => onIpc('media:youtube-auth-changed', cb)
};

const downloadsApi = {
    startDownload: (options) => ipcRenderer.invoke('start-download', options),
    pauseDownload: (downloadId) => ipcRenderer.invoke('pause-download', downloadId),
    cancelDownload: (downloadId) => ipcRenderer.invoke('cancel-download', downloadId),
    deleteDownloadFile: (filePath) => ipcRenderer.invoke('delete-download-file', filePath),
    listPlaylistEntries: (url) => ipcRenderer.invoke('list-playlist-entries', url),
    onDownloadProgress: (cb) => onIpc('download-progress', cb)
};

const libraryApi = {
    selectFolder: (defaultPath) => ipcRenderer.invoke('select-folder', defaultPath),
    selectFileToSend: () => ipcRenderer.invoke('select-file-to-send'),
    getFilePath: (file) => {
        try {
            if (webUtils && typeof webUtils.getPathForFile === 'function') {
                return webUtils.getPathForFile(file);
            }
        } catch (e) {}
        return file?.path || '';
    },
    openInFinder: (filePath) => ipcRenderer.invoke('open-in-finder', filePath),
    openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),
    getDefaultSavePath: () => ipcRenderer.invoke('get-default-save-path'),
    getLibraryFiles: (dirPath) => ipcRenderer.invoke('get-library-files', dirPath)
};

const browserDownloads = {
    list: () => ipcRenderer.invoke('browser-download:list'),
    pause: (id) => ipcRenderer.invoke('browser-download:pause', id),
    resume: (id) => ipcRenderer.invoke('browser-download:resume', id),
    cancel: (id) => ipcRenderer.invoke('browser-download:cancel', id),
    retry: (id) => ipcRenderer.invoke('browser-download:retry', id),
    remove: (id) => ipcRenderer.invoke('browser-download:remove', id),
    clear: () => ipcRenderer.invoke('browser-download:clear'),
    open: (id) => ipcRenderer.invoke('browser-download:open', id),
    show: (id) => ipcRenderer.invoke('browser-download:show', id),
    openFolder: () => ipcRenderer.invoke('browser-download:open-folder'),
    onUpdated: (cb) => onIpc('browser-download:updated', cb),
    onRemoved: (cb) => onIpc('browser-download:removed', cb)
};

const browserSessions = {
    ensurePartition: (partition) => ipcRenderer.invoke('browser-session:ensure', partition),
    clearPartition: (partition) => ipcRenderer.invoke('browser-session:clear', partition),
    clearOrigins: (partition, origins) => ipcRenderer.invoke('browser-session:clear-origins', { partition, origins }),
    syncFireState: (payload) => ipcRenderer.invoke('browser-fire:sync-state', payload),
    onAppClosingFireCleanup: (cb) => onIpc('browser-fire:app-closing', cb),
    notifyAppCloseReady: () => ipcRenderer.invoke('browser-fire:app-close-ready')
};

const browserApi = {
    onBrowserOpenTab: (cb) => onIpc('browser-open-tab', cb),
    onBrowserShortcut: (cb) => onIpc('browser-shortcut', cb),
    adblockGetState: () => ipcRenderer.invoke('adblock:get-state'),
    adblockSetEnabled: (enabled) => ipcRenderer.invoke('adblock:set-enabled', enabled),
    onScreenSharePick: (cb) => onIpc('screen-share:pick', cb),
    respondScreenSharePick: (payload) => ipcRenderer.invoke('screen-share:respond', payload),
    attachDevTools: (targetId, devToolsId) => ipcRenderer.invoke('browser-devtools:attach', { targetId, devToolsId }),
    closeDevTools: (targetId) => ipcRenderer.invoke('browser-devtools:close', targetId),
    detachDevTools: (targetId) => ipcRenderer.invoke('browser-devtools:detach', targetId),
    browserDownloads,
    browserSessions
};

const windowApi = {
    setTitleBarTheme: (theme) => ipcRenderer.invoke('window:set-title-bar-theme', theme)
};

const diagnosticsApi = {
    diagnosticsGetLogs: () => ipcRenderer.invoke('diagnostics:get-logs'),
    diagnosticsClearLogs: () => ipcRenderer.invoke('diagnostics:clear-logs'),
    diagnosticsReport: (payload) => ipcRenderer.invoke('diagnostics:report', payload),
    diagnosticsOpenCrashLog: () => ipcRenderer.invoke('diagnostics:open-crash-log'),
    onDiagnosticsLogEntry: (cb) => onIpc('diagnostics:log-entry', cb)
};

const extensionsApi = {
    extensionGetInstalled: () => ipcRenderer.invoke('extension:get-installed'),
    extensionGetCurated: () => ipcRenderer.invoke('extension:get-curated'),
    extensionInstall: (idOrUrl) => ipcRenderer.invoke('extension:install', idOrUrl),
    extensionInstallUnpacked: () => ipcRenderer.invoke('extension:install-unpacked'),
    extensionToggle: (id, enabled) => ipcRenderer.invoke('extension:toggle', { id, enabled }),
    extensionRemove: (id) => ipcRenderer.invoke('extension:remove', id),
    extensionOpenFolder: (id) => ipcRenderer.invoke('extension:open-folder', id),
    onExtensionsChanged: (cb) => onIpc('extensions:changed', cb)
};

const p2pApi = {
    p2pGetLocalInfo: () => ipcRenderer.invoke('p2p-get-local-info'),
    p2pGetPortalInfo: (pin) => ipcRenderer.invoke('p2p-get-portal-info', pin),
    p2pGetPeers: () => ipcRenderer.invoke('p2p-get-peers'),
    p2pStartSend: (filePath) => ipcRenderer.invoke('p2p-start-send', filePath),
    p2pCancelSend: () => ipcRenderer.invoke('p2p-cancel-send'),
    p2pInspectToken: (tokenStr) => ipcRenderer.invoke('p2p-inspect-token', tokenStr),
    p2pReceiveToken: (options) => ipcRenderer.invoke('p2p-receive-token', options),
    p2pReceiveCode: (code) => ipcRenderer.invoke('p2p-receive-code', code),
    p2pReceivePeer: (options) => ipcRenderer.invoke('p2p-receive-peer', options),
    p2pCancelReceive: () => ipcRenderer.invoke('p2p-cancel-receive'),
    p2pSendClipboard: (options) => ipcRenderer.invoke('p2p-send-clipboard', options),
    p2pCompressToken: (obj) => ipcRenderer.invoke('p2p-compress-token', obj),
    p2pDecompressToken: (tokenStr) => ipcRenderer.invoke('p2p-decompress-token', tokenStr),
    p2pGetDiagnostics: () => ipcRenderer.invoke('p2p-get-diagnostics'),
    p2pOpenNetworkSettings: (actionId) => ipcRenderer.invoke('p2p-open-network-settings', actionId),
    onP2PPeersUpdated: (cb) => onDualIpc('p2p-peers-updated', 'p2p:peers-updated', cb),
    onP2PSendProgress: (cb) => onDualIpc('p2p-send-progress', 'p2p:send-progress', cb),
    onP2PSendComplete: (cb) => onDualIpc('p2p-send-complete', 'p2p:send-complete', cb),
    onP2PReceiveProgress: (cb) => onDualIpc('p2p-receive-progress', 'p2p:receive-progress', cb),
    onP2PReceiveComplete: (cb) => onDualIpc('p2p-receive-complete', 'p2p:receive-complete', cb),
    onP2PReceiveError: (cb) => onDualIpc('p2p-receive-error', 'p2p:receive-error', cb),
    onP2PClipboardReceived: (cb) => onDualIpc('p2p-clipboard-received', 'p2p:clipboard-received', cb)
};

contextBridge.exposeInMainWorld('electronAPI', {
    platform: process.platform,
    chromeVersion: process.versions.chrome,
    // Domain-segregated namespaces (ISP)
    domains: {
        media: mediaApi,
        downloads: downloadsApi,
        library: libraryApi,
        browser: browserApi,
        extensions: extensionsApi,
        p2p: p2pApi,
        window: windowApi,
        diagnostics: diagnosticsApi
    },
    // Full backward-compatible flat surface
    ...mediaApi,
    ...downloadsApi,
    ...libraryApi,
    ...browserApi,
    ...extensionsApi,
    ...p2pApi,
    ...windowApi,
    ...diagnosticsApi
});
