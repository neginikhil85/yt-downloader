const { ipcMain } = require('electron');
const IPC = require('../../shared/ipcChannels.json');
const {
    startDownload,
    pauseDownload,
    cancelDownload,
    deleteDownloadFile
} = require('../services/downloadService');
const { listPlaylistEntries } = require('../services/youtube/playlistEntries');
const {
    selectFolder,
    selectFileToSend,
    openInFinder,
    openFile,
    getDefaultSavePath,
    getLibraryFiles
} = require('../services/libraryService');
const browserDownloads = require('../services/browserDownloadService');

function registerDownloadsIpc(getMainWindow) {
    ipcMain.handle(IPC.downloads.START, (event, options) => startDownload(event, options));
    ipcMain.handle(IPC.downloads.PAUSE, (event, id) => pauseDownload(id));
    ipcMain.handle(IPC.downloads.CANCEL, (event, id) => cancelDownload(id));
    ipcMain.handle(IPC.downloads.DELETE_FILE, (event, filePath) => deleteDownloadFile(filePath));
    ipcMain.handle(IPC.downloads.LIST_PLAYLIST, (event, url) => listPlaylistEntries(url));

    ipcMain.handle(IPC.library.SELECT_FOLDER, (event, defaultPath) => selectFolder(getMainWindow(), defaultPath));
    ipcMain.handle(IPC.library.SELECT_FILE_TO_SEND, () => selectFileToSend(getMainWindow()));
    ipcMain.handle(IPC.library.OPEN_IN_FINDER, (event, targetPath) => openInFinder(targetPath));
    ipcMain.handle(IPC.library.OPEN_FILE, (event, targetPath) => openFile(targetPath));
    ipcMain.handle(IPC.library.GET_DEFAULT_SAVE_PATH, () => getDefaultSavePath());
    ipcMain.handle(IPC.library.GET_FILES, (event, dirPath) => getLibraryFiles(dirPath));

    ipcMain.handle(IPC.browserDownloads.LIST, () => browserDownloads.listDownloads());
    ipcMain.handle(IPC.browserDownloads.PAUSE, (event, id) => browserDownloads.pauseDownload(id));
    ipcMain.handle(IPC.browserDownloads.RESUME, (event, id) => browserDownloads.resumeDownload(id));
    ipcMain.handle(IPC.browserDownloads.CANCEL, (event, id) => browserDownloads.cancelDownload(id));
    ipcMain.handle(IPC.browserDownloads.RETRY, (event, id) => browserDownloads.retryDownload(id));
    ipcMain.handle(IPC.browserDownloads.REMOVE, (event, id) => browserDownloads.removeDownload(id));
    ipcMain.handle(IPC.browserDownloads.CLEAR, () => browserDownloads.clearFinishedDownloads());
    ipcMain.handle(IPC.browserDownloads.OPEN, (event, id) => browserDownloads.openDownload(id));
    ipcMain.handle(IPC.browserDownloads.SHOW, (event, id) => browserDownloads.showDownloadInFolder(id));
    ipcMain.handle(IPC.browserDownloads.OPEN_FOLDER, () => browserDownloads.openDownloadsFolder());
}

module.exports = { registerDownloadsIpc };
