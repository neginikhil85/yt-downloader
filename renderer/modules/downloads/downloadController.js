import { appEvents } from '../../core/eventBus.js';
import { state } from '../state.js';
import { switchView } from '../navigation.js';
import { initDownloadLocationControls } from './downloadLocationControls.js';
import { initDirectDownloadModal } from './directDownloadModal.js';
import {
    initDownloadListEvents,
    refreshDownloadListChrome,
    renderDownloadRow,
    updateDownloadRow
} from './list/downloadListView.js';
import {
    clearFinishedDownloads,
    pauseAllDownloads,
    resumeAllDownloads,
    runDownloadAction
} from './downloadActions.js';
import {
    handlePlaylistItemProgress,
    isManagedPlaylist,
    isPlaylistLink,
    startPlaylistDownload
} from './playlist/playlistDownloadController.js';

const PLACEHOLDER_TITLES = new Set(['YouTube Video', 'YouTube Playlist']);
const COPYABLE_PROGRESS_FIELDS = [
    'currentItemTitle', 'totalSize', 'speed', 'eta', 'filePath', 'saveDir', 'error', 'errorDetail', 'errorCode'
];
const NUMERIC_PROGRESS_FIELDS = ['playlistIndex', 'playlistTotal', 'percent', 'overallPercent'];

function isStaleProgressForStoppedDownload(dl, status) {
    return Boolean(dl) && status === 'downloading' && (dl.status === 'cancelled' || dl.status === 'paused');
}

function createDownloadFromEvent(data) {
    return {
        id: data.downloadId,
        title: data.isPlaylist ? (data.playlistTitle || 'YouTube Playlist') : 'YouTube Video',
        format: '1080p',
        percent: 0,
        overallPercent: 0,
        isPlaylist: Boolean(data.isPlaylist),
        playlistTitle: data.playlistTitle || '',
        playlistIndex: data.playlistIndex || 0,
        playlistTotal: data.playlistTotal || 0,
        currentItemTitle: data.currentItemTitle || '',
        status: 'downloading'
    };
}

function applyProgressFields(dl, data) {
    dl.status = data.status;
    if (typeof data.isPlaylist === 'boolean') dl.isPlaylist = data.isPlaylist;
    if (data.playlistTitle) {
        dl.playlistTitle = data.playlistTitle;
        if (PLACEHOLDER_TITLES.has(dl.title)) dl.title = data.playlistTitle;
    }
    NUMERIC_PROGRESS_FIELDS.forEach((field) => {
        if (data[field] !== undefined) dl[field] = data[field];
    });
    COPYABLE_PROGRESS_FIELDS.forEach((field) => {
        if (data[field]) dl[field] = data[field];
    });
}

function handleDownloadProgress(data) {
    if (handlePlaylistItemProgress(data)) return;

    let dl = state.activeDownloadsMap.get(data.downloadId);
    if (isStaleProgressForStoppedDownload(dl, data.status) || isManagedPlaylist(dl)) return;
    if (!dl) {
        dl = createDownloadFromEvent(data);
        state.activeDownloadsMap.set(dl.id, dl);
        renderDownloadRow(dl);
    }

    applyProgressFields(dl, data);
    updateDownloadRow(dl);
}

function createDownloadRecord(url, title, formatPreset) {
    const playlist = isPlaylistLink(url);
    const hasRealTitle = Boolean(title) && title !== 'YouTube Video';
    return {
        id: 'dl_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        url,
        title: hasRealTitle ? title : (playlist ? 'YouTube Playlist' : 'YouTube Video'),
        format: formatPreset,
        isPlaylist: playlist,
        playlistTitle: playlist && hasRealTitle ? title : '',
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
}

export function startDownloadTask(url, title, formatPreset = '1080p') {
    const dl = createDownloadRecord(url, title, formatPreset);
    state.activeDownloadsMap.set(dl.id, dl);
    renderDownloadRow(dl);
    switchView('downloads');

    const startSingleProcessDownload = () => window.electronAPI.startDownload({
        downloadId: dl.id,
        url,
        savePath: state.userSettings?.savePath,
        formatPreset
    });

    if (dl.isPlaylist) {
        startPlaylistDownload(dl, startSingleProcessDownload);
    } else {
        startSingleProcessDownload();
    }
}

function bindBulkActions() {
    document.getElementById('btn-pause-all')?.addEventListener('click', pauseAllDownloads);
    document.getElementById('btn-resume-all')?.addEventListener('click', resumeAllDownloads);
    document.getElementById('btn-clear-completed')?.addEventListener('click', clearFinishedDownloads);
}

export function initDownloadManager() {
    initDirectDownloadModal();
    initDownloadLocationControls();
    initDownloadListEvents((downloadId, action) => {
        runDownloadAction(state.activeDownloadsMap.get(downloadId), action);
    });
    bindBulkActions();

    appEvents.on('download:start', ({ url, title, formatPreset }) => {
        startDownloadTask(url, title, formatPreset);
    });

    refreshDownloadListChrome();
    window.electronAPI.onDownloadProgress(handleDownloadProgress);
}
