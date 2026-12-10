import { appEvents } from '../../core/eventBus.js';
import { state } from '../state.js';
import { switchView } from '../navigation.js';
import {
    renderDownloadCard,
    updateCardState,
    updateClearButtonVisibility,
    updateDownloadsSummaryAndBadge
} from './downloadCardView.js';

function removeDownloadCard(downloadId) {
    const card = document.getElementById(`card-${downloadId}`);
    if (card) card.remove();
    state.activeDownloadsMap.delete(downloadId);
    updateDownloadsSummaryAndBadge();
    updateClearButtonVisibility();

    const downloadsList = document.getElementById('downloads-list');
    const downloadsEmpty = document.getElementById('downloads-empty');
    if (downloadsList && downloadsEmpty && downloadsList.querySelectorAll('.download-card').length === 0) {
        downloadsEmpty.style.display = 'flex';
    }
}

function clearCompletedDownloads() {
    const toRemove = [];
    state.activeDownloadsMap.forEach((dl, id) => {
        if (dl.status === 'completed' || dl.status === 'cancelled' || dl.status === 'error') {
            toRemove.push(id);
        }
    });
    toRemove.forEach((id) => removeDownloadCard(id));
}

function buildCompletedDownloadsQueue() {
    const queue = [];
    state.activeDownloadsMap.forEach((item) => {
        if (item.status === 'completed' && item.filePath) {
            const fallbackName = item.filePath.split(/[\/\\]/).pop();
            queue.push({
                id: item.filePath,
                fullPath: item.filePath,
                name: fallbackName,
                title: item.title || fallbackName,
                size: item.totalSize || 'Downloaded Media',
                ext: item.format || '',
                uploader: item.totalSize || 'Downloaded File'
            });
        }
    });
    return queue;
}

function attachCardListeners(dl) {
    const pauseBtn = document.getElementById(`btn-pause-${dl.id}`);
    const resumeBtn = document.getElementById(`btn-resume-${dl.id}`);
    const cancelBtn = document.getElementById(`btn-cancel-${dl.id}`);
    const retryBtn = document.getElementById(`btn-retry-${dl.id}`);
    const authBtn = document.getElementById(`btn-auth-${dl.id}`);
    const playBtn = document.getElementById(`btn-play-${dl.id}`);
    const finderBtn = document.getElementById(`btn-finder-${dl.id}`);
    const deleteBtn = document.getElementById(`btn-delete-${dl.id}`);

    pauseBtn?.addEventListener('click', async () => {
        await window.electronAPI.pauseDownload(dl.id);
        dl.status = 'paused';
        updateCardState(dl);
        updateDownloadsSummaryAndBadge();
    });

    resumeBtn?.addEventListener('click', async () => {
        dl.status = 'downloading';
        updateCardState(dl);
        updateDownloadsSummaryAndBadge();
        await window.electronAPI.startDownload({
            downloadId: dl.id,
            url: dl.url,
            savePath: state.userSettings?.savePath || dl.saveDir,
            formatPreset: dl.format
        });
    });

    cancelBtn?.addEventListener('click', async () => {
        await window.electronAPI.cancelDownload(dl.id);
        dl.status = 'cancelled';
        updateCardState(dl);
        updateDownloadsSummaryAndBadge();
    });

    retryBtn?.addEventListener('click', async () => {
        dl.status = 'downloading';
        dl.percent = 0;
        updateCardState(dl);
        updateDownloadsSummaryAndBadge();
        await window.electronAPI.startDownload({
            downloadId: dl.id,
            url: dl.url,
            savePath: state.userSettings?.savePath || dl.saveDir,
            formatPreset: dl.format
        });
    });

    authBtn?.addEventListener('click', () => {
        appEvents.emit('youtube-auth:open-switcher', { autoPromptSignIn: true });
    });

    playBtn?.addEventListener('click', () => {
        const resolvedPath = dl.filePath || '';
        const fileName = resolvedPath ? resolvedPath.split(/[\/\\]/).pop() : dl.title;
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
    });

    finderBtn?.addEventListener('click', () => {
        window.electronAPI.openInFinder(dl.filePath || dl.saveDir);
    });

    deleteBtn?.addEventListener('click', async () => {
        if (dl.filePath && confirm(`Delete "${dl.title}" file from your hard drive too?`)) {
            await window.electronAPI.deleteDownloadFile(dl.filePath);
        }
        removeDownloadCard(dl.id);
    });
}

function isPlaylistLink(url) {
    if (!url || typeof url !== 'string') return false;
    try {
        const parsed = new URL(url.trim());
        const host = parsed.hostname.toLowerCase();
        if (!host.includes('youtube.com') && !host.includes('youtu.be')) return false;
        const listId = parsed.searchParams.get('list');
        if (!listId) return false;
        return parsed.pathname.includes('/playlist') || !parsed.searchParams.get('v');
    } catch (_) {
        return false;
    }
}

function handleDownloadProgress(data) {
    const {
        downloadId,
        status,
        percent,
        overallPercent,
        isPlaylist,
        playlistTitle,
        playlistIndex,
        playlistTotal,
        currentItemTitle,
        totalSize,
        speed,
        eta,
        filePath,
        saveDir,
        error,
        errorDetail,
        errorCode
    } = data;

    let dl = state.activeDownloadsMap.get(downloadId);
    if (!dl) {
        dl = {
            id: downloadId,
            title: isPlaylist ? (playlistTitle || 'YouTube Playlist') : 'YouTube Video',
            format: '1080p',
            percent: 0,
            overallPercent: 0,
            isPlaylist: Boolean(isPlaylist),
            playlistTitle: playlistTitle || '',
            playlistIndex: playlistIndex || 0,
            playlistTotal: playlistTotal || 0,
            currentItemTitle: currentItemTitle || '',
            status: 'downloading'
        };
        state.activeDownloadsMap.set(downloadId, dl);
        renderDownloadCard(dl, attachCardListeners);
    }

    dl.status = status;
    if (typeof isPlaylist === 'boolean') dl.isPlaylist = isPlaylist;
    if (playlistTitle) {
        dl.playlistTitle = playlistTitle;
        if (dl.title === 'YouTube Video' || dl.title === 'YouTube Playlist') {
            dl.title = playlistTitle;
        }
    }
    if (playlistIndex !== undefined) dl.playlistIndex = playlistIndex;
    if (playlistTotal !== undefined) dl.playlistTotal = playlistTotal;
    if (currentItemTitle) dl.currentItemTitle = currentItemTitle;
    if (percent !== undefined) dl.percent = percent;
    if (overallPercent !== undefined) dl.overallPercent = overallPercent;
    if (totalSize) dl.totalSize = totalSize;
    if (speed) dl.speed = speed;
    if (eta) dl.eta = eta;
    if (filePath) dl.filePath = filePath;
    if (saveDir) dl.saveDir = saveDir;
    if (error) dl.error = error;
    if (errorDetail) dl.errorDetail = errorDetail;
    if (errorCode) dl.errorCode = errorCode;

    if (status === 'downloading') {
        const speedEl = document.getElementById(`speed-${downloadId}`);
        const sizeEl = document.getElementById(`size-${downloadId}`);
        const etaEl = document.getElementById(`eta-${downloadId}`);
        if (speedEl && speed) speedEl.textContent = `Speed: ${speed}`;
        if (sizeEl && totalSize) sizeEl.textContent = `Current: ${totalSize}`;
        if (etaEl && eta) etaEl.textContent = `ETA: ${eta}`;
    }

    updateCardState(dl);
    updateDownloadsSummaryAndBadge();
}

export function startDownloadTask(url, title, formatPreset = '1080p') {
    const downloadId = 'dl_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
    const playlist = isPlaylistLink(url);
    const resolvedTitle = title && title !== 'YouTube Video'
        ? title
        : (playlist ? 'YouTube Playlist' : 'YouTube Video');

    const downloadObj = {
        id: downloadId,
        url,
        title: resolvedTitle,
        format: formatPreset,
        isPlaylist: playlist,
        playlistTitle: playlist && title !== 'YouTube Video' ? title : '',
        playlistIndex: 0,
        playlistTotal: 0,
        currentItemTitle: '',
        percent: 0,
        overallPercent: 0,
        speed: 'Connecting...',
        eta: '--:--',
        totalSize: '',
        status: 'downloading',
        filePath: '',
        saveDir: state.userSettings?.savePath || ''
    };

    state.activeDownloadsMap.set(downloadId, downloadObj);
    updateDownloadsSummaryAndBadge();
    renderDownloadCard(downloadObj, attachCardListeners);
    switchView('downloads');

    window.electronAPI.startDownload({
        downloadId,
        url,
        savePath: state.userSettings?.savePath,
        formatPreset
    });
}

export function initDownloadManager() {
    const btnQuickDownload = document.getElementById('btn-quick-download');
    const btnEmptyQuickDl = document.getElementById('btn-empty-quick-dl');
    const btnDownloadsNew = document.getElementById('btn-downloads-new');
    const btnOpenFolder = document.getElementById('btn-downloads-open-folder');
    const quickDlModal = document.getElementById('quick-dl-modal');
    const quickUrlInput = document.getElementById('quick-url-input');
    const quickFormatSelect = document.getElementById('quick-format-select');
    const btnCloseModal = document.getElementById('btn-close-modal');
    const btnModalCancel = document.getElementById('btn-modal-cancel');
    const btnModalStart = document.getElementById('btn-modal-start');
    const btnClearCompleted = document.getElementById('btn-clear-completed');

    const openQuickModal = () => {
        if (!quickDlModal) return;
        quickDlModal.style.display = 'flex';
        quickUrlInput?.focus();
    };

    btnQuickDownload?.addEventListener('click', openQuickModal);
    btnEmptyQuickDl?.addEventListener('click', openQuickModal);
    btnDownloadsNew?.addEventListener('click', openQuickModal);

    btnOpenFolder?.addEventListener('click', () => {
        if (state.userSettings?.savePath) {
            window.electronAPI.openInFinder(state.userSettings.savePath);
        }
    });

    btnCloseModal?.addEventListener('click', () => { if (quickDlModal) quickDlModal.style.display = 'none'; });
    btnModalCancel?.addEventListener('click', () => { if (quickDlModal) quickDlModal.style.display = 'none'; });

    btnModalStart?.addEventListener('click', () => {
        const url = quickUrlInput?.value.trim();
        const fmt = quickFormatSelect?.value || '1080p';
        if (!url || !quickDlModal) return;
        quickDlModal.style.display = 'none';
        quickUrlInput.value = '';
        startDownloadTask(url, 'YouTube Video', fmt);
    });

    btnClearCompleted?.addEventListener('click', clearCompletedDownloads);
    appEvents.on('download:start', ({ url, title, formatPreset }) => {
        startDownloadTask(url, title, formatPreset);
    });

    updateDownloadsSummaryAndBadge();
    window.electronAPI.onDownloadProgress(handleDownloadProgress);
}
