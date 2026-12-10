const { ipcMain } = require('electron');
const IPC = require('../../shared/ipcChannels.json');
const { searchYouTube, getStreamUrl, getVideoFormats } = require('../services/youtubeService');
const { clearContinuationCache } = require('../services/youtube/innerTubeClient');
const {
    getEnrichedYouTubeAuthStatus,
    setCookieSource,
    setUseAccountForFeed,
    openAccountLoginWindow,
    logoutYouTubeAccount
} = require('../services/youtubeCookies');

function registerMediaIpc(getMainWindow) {
    const broadcastAuthStatus = (status) => {
        const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (win && !win.isDestroyed() && win.webContents) {
            win.webContents.send(IPC.media.YOUTUBE_AUTH_CHANGED_EVENT, status);
        }
    };

    ipcMain.handle(IPC.media.SEARCH_YOUTUBE, (event, query, page = 1) => searchYouTube(query, page));
    ipcMain.handle(IPC.media.GET_VIDEO_FORMATS, (event, url) => getVideoFormats(url));
    ipcMain.handle(IPC.media.GET_STREAM_URL, (event, url, quality = 'auto') => getStreamUrl(url, quality));
    ipcMain.handle(IPC.media.GET_YOUTUBE_AUTH, () => getEnrichedYouTubeAuthStatus());

    ipcMain.handle(IPC.media.SET_YOUTUBE_AUTH, async (event, source) => {
        setCookieSource(source);
        clearContinuationCache();
        const status = await getEnrichedYouTubeAuthStatus();
        broadcastAuthStatus(status);
        return status;
    });

    ipcMain.handle(IPC.media.ADD_YOUTUBE_ACCOUNT, () => (
        openAccountLoginWindow(getMainWindow, broadcastAuthStatus)
    ));

    ipcMain.handle(IPC.media.REMOVE_YOUTUBE_ACCOUNT, (event, accountId) => (
        logoutYouTubeAccount(accountId, broadcastAuthStatus)
    ));

    ipcMain.handle(IPC.media.SET_YOUTUBE_FEED_PERSONALIZATION, async (event, enabled) => {
        setUseAccountForFeed(enabled);
        clearContinuationCache();
        const status = await getEnrichedYouTubeAuthStatus();
        broadcastAuthStatus(status);
        return status;
    });
}

module.exports = { registerMediaIpc };
