import { appEvents } from '../../core/eventBus.js';
import { state } from '../state.js';
import { FINISHED_STATUSES } from './list/downloadRowPresenter.js';
import { removeDownloadRow, updateDownloadRow } from './list/downloadListView.js';
import {
    deletePlaylistFiles,
    disposePlaylist,
    handlePlaylistCardAction,
    isManagedPlaylist
} from './playlist/playlistDownloadController.js';

function fileNameOf(filePath) {
    return String(filePath || '').split(/[\/\\]/).pop();
}

function buildCompletedDownloadsQueue() {
    const queue = [];
    state.activeDownloadsMap.forEach((item) => {
        if (item.status !== 'completed' || !item.filePath) return;
        const name = fileNameOf(item.filePath);
        queue.push({
            id: item.filePath,
            fullPath: item.filePath,
            name,
            title: item.title || name,
            size: item.totalSize || 'Downloaded Media',
            ext: item.format || '',
            uploader: item.totalSize || 'Downloaded File'
        });
    });
    return queue;
}

function playDownloadedFile(dl) {
    const resolvedPath = dl.filePath || '';
    const fileName = resolvedPath ? fileNameOf(resolvedPath) : dl.title;
    const completedQueue = buildCompletedDownloadsQueue();
    appEvents.emit('player:play-local', {
        id: resolvedPath,
        name: fileName,
        title: dl.title || fileName,
        fullPath: resolvedPath,
        size: dl.totalSize || 'Media File',
        ext: dl.format || '',
        watchContext: {
            sourceView: 'downloads',
            playlistTitle: 'Downloaded Videos',
            playlistChannel: `${completedQueue.length} completed`,
            playlistItems: completedQueue
        }
    });
}

function restartDownload(dl, { resetProgress }) {
    dl.status = 'downloading';
    dl.speed = 'Connecting...';
    dl.eta = '';
    if (resetProgress) dl.percent = 0;
    updateDownloadRow(dl);
    return window.electronAPI.startDownload({
        downloadId: dl.id,
        url: dl.url,
        savePath: state.userSettings?.savePath || dl.saveDir,
        formatPreset: dl.format
    });
}

function stopDownload(dl, status) {
    dl.status = status;
    updateDownloadRow(dl);
    return status === 'paused'
        ? window.electronAPI.pauseDownload(dl.id)
        : window.electronAPI.cancelDownload(dl.id);
}

function forgetDownload(dl) {
    disposePlaylist(dl);
    state.activeDownloadsMap.delete(dl.id);
    removeDownloadRow(dl.id);
}

async function removeDownload(dl) {
    if (isManagedPlaylist(dl)) {
        await deletePlaylistFiles(dl);
    } else if (dl.filePath && confirm(`Delete "${dl.title}" file from your hard drive too?`)) {
        await window.electronAPI.deleteDownloadFile(dl.filePath);
    }
    forgetDownload(dl);
}

const SINGLE_DOWNLOAD_ACTIONS = {
    pause: (dl) => stopDownload(dl, 'paused'),
    cancel: (dl) => stopDownload(dl, 'cancelled'),
    resume: (dl) => restartDownload(dl, { resetProgress: false }),
    retry: (dl) => restartDownload(dl, { resetProgress: true }),
    play: playDownloadedFile
};

export async function runDownloadAction(dl, action) {
    if (!dl) return;
    if (action === 'remove') return removeDownload(dl);
    if (action === 'folder') return window.electronAPI.openInFinder(dl.filePath || dl.saveDir);
    if (action === 'auth') {
        appEvents.emit('youtube-auth:open-switcher', { autoPromptSignIn: true });
        return;
    }
    if (handlePlaylistCardAction(dl, action)) return;
    await SINGLE_DOWNLOAD_ACTIONS[action]?.(dl);
}

function runForStatus(status, action) {
    [...state.activeDownloadsMap.values()]
        .filter((dl) => dl.status === status)
        .forEach((dl) => runDownloadAction(dl, action));
}

export function pauseAllDownloads() {
    runForStatus('downloading', 'pause');
}

export function resumeAllDownloads() {
    runForStatus('paused', 'resume');
}

export function clearFinishedDownloads() {
    [...state.activeDownloadsMap.values()]
        .filter((dl) => FINISHED_STATUSES.has(dl.status))
        .forEach(forgetDownload);
}
