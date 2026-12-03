const { ipcMain } = require('electron');
const IPC = require('../../shared/ipcChannels.json');
const { searchYouTube, getStreamUrl, getVideoFormats } = require('../services/youtubeService');
const { getYouTubeCookieStatus, setCookieSource } = require('../services/youtubeCookies');

function registerMediaIpc() {
    ipcMain.handle(IPC.media.SEARCH_YOUTUBE, (event, query, page = 1) => searchYouTube(query, page));
    ipcMain.handle(IPC.media.GET_VIDEO_FORMATS, (event, url) => getVideoFormats(url));
    ipcMain.handle(IPC.media.GET_STREAM_URL, (event, url, quality = 'auto') => getStreamUrl(url, quality));
    ipcMain.handle(IPC.media.GET_YOUTUBE_AUTH, () => getYouTubeCookieStatus());
    ipcMain.handle(IPC.media.SET_YOUTUBE_AUTH, (event, source) => {
        setCookieSource(source);
        return getYouTubeCookieStatus();
    });
}

module.exports = { registerMediaIpc };
