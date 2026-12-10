import { state } from '../../state.js';
import {
    ACTIVE_STATUS,
    RETRYABLE_STATUSES,
    buildPlaylistItems,
    countActiveItems,
    findNextQueuedItem,
    issueAttemptId,
    releaseAttemptId,
    resolveAttempt
} from './playlistStore.js';

const MAX_PARALLEL_ITEMS = 1;
const STOPPABLE_STATUSES = new Set([ACTIVE_STATUS, 'queued', 'paused']);

let notifyChange = () => {};

export function setPlaylistChangeListener(listener) {
    notifyChange = typeof listener === 'function' ? listener : () => {};
}

function markItemFailed(item, message) {
    item.status = 'error';
    item.error = message || 'Download failed';
    item.speed = '';
}

function startItemAttempt(dl, item) {
    const attemptId = issueAttemptId(dl, item);
    item.status = ACTIVE_STATUS;
    item.speed = 'Connecting...';
    item.eta = '';
    item.error = '';
    item.errorCode = '';

    window.electronAPI.startDownload({
        downloadId: attemptId,
        url: item.url,
        savePath: state.userSettings?.savePath || dl.saveDir,
        formatPreset: dl.format
    }).then((res) => {
        if (res?.targetDir) dl.saveDir = res.targetDir;
    }).catch((err) => {
        if (item.attemptId !== attemptId) return;
        releaseAttemptId(attemptId);
        markItemFailed(item, err?.message);
        pumpPlaylistQueue(dl);
        notifyChange(dl, item);
    });
}

function stopItemProcess(item, action) {
    if (item.status !== ACTIVE_STATUS || !item.attemptId) return;
    if (action === 'pause') {
        window.electronAPI.pauseDownload(item.attemptId);
    } else {
        window.electronAPI.cancelDownload(item.attemptId);
    }
}

export function pumpPlaylistQueue(dl) {
    if (!dl.itemsLoaded || dl.playlistPaused || dl.playlistCancelled) return;
    while (countActiveItems(dl) < MAX_PARALLEL_ITEMS) {
        const next = findNextQueuedItem(dl);
        if (!next) break;
        startItemAttempt(dl, next);
    }
}

// Item-level resume/retry starts right away if a slot is free, even when the playlist queue is paused.
function runOrQueueItem(dl, item) {
    item.status = 'queued';
    if (countActiveItems(dl) < MAX_PARALLEL_ITEMS) {
        startItemAttempt(dl, item);
    }
}

export function loadPlaylistItems(dl, entries) {
    dl.items = buildPlaylistItems(entries);
    dl.itemsLoaded = true;
    if (dl.playlistCancelled) {
        dl.items.forEach((item) => { item.status = 'cancelled'; });
    }
    pumpPlaylistQueue(dl);
}

export function pauseItem(dl, item) {
    if (item.status !== ACTIVE_STATUS) return;
    stopItemProcess(item, 'pause');
    item.status = 'paused';
    item.speed = '';
    pumpPlaylistQueue(dl);
}

export function resumeItem(dl, item) {
    if (item.status !== 'paused') return;
    dl.playlistCancelled = false;
    runOrQueueItem(dl, item);
}

export function cancelItem(dl, item) {
    if (!STOPPABLE_STATUSES.has(item.status)) return;
    stopItemProcess(item, 'cancel');
    item.status = 'cancelled';
    item.speed = '';
    pumpPlaylistQueue(dl);
}

export function retryItem(dl, item) {
    if (!RETRYABLE_STATUSES.has(item.status)) return;
    dl.playlistCancelled = false;
    item.percent = 0;
    runOrQueueItem(dl, item);
}

export function pausePlaylist(dl) {
    dl.playlistPaused = true;
    dl.items.forEach((item) => {
        if (item.status !== ACTIVE_STATUS) return;
        stopItemProcess(item, 'pause');
        item.status = 'paused';
        item.speed = '';
    });
}

export function resumePlaylist(dl) {
    dl.playlistPaused = false;
    dl.playlistCancelled = false;
    dl.items.forEach((item) => {
        if (item.status === 'paused') item.status = 'queued';
    });
    pumpPlaylistQueue(dl);
}

export function cancelPlaylist(dl) {
    dl.playlistCancelled = true;
    dl.playlistPaused = false;
    dl.items.forEach((item) => {
        if (!STOPPABLE_STATUSES.has(item.status)) return;
        stopItemProcess(item, 'cancel');
        item.status = 'cancelled';
        item.speed = '';
    });
}

export function retryPlaylist(dl) {
    dl.playlistCancelled = false;
    dl.playlistPaused = false;
    dl.items.forEach((item) => {
        if (!RETRYABLE_STATUSES.has(item.status)) return;
        item.status = 'queued';
        item.percent = 0;
        item.error = '';
        item.errorCode = '';
    });
    pumpPlaylistQueue(dl);
}

export function stopAllPlaylistItems(dl) {
    dl.items.forEach((item) => stopItemProcess(item, 'cancel'));
}

function applyLiveStats(item, data) {
    if (data.percent !== undefined) item.percent = data.percent;
    if (data.speed) item.speed = data.speed;
    if (data.eta) item.eta = data.eta;
    if (data.totalSize) item.totalSize = data.totalSize;
}

function applyTerminalStatus(dl, item, data) {
    releaseAttemptId(data.downloadId);
    if (data.status === 'completed') {
        item.status = 'completed';
        item.percent = 100;
        item.speed = '';
        item.filePath = data.filePath || item.filePath;
        if (data.saveDir) dl.saveDir = data.saveDir;
        return true;
    }
    if (data.status === 'error' && item.status === ACTIVE_STATUS) {
        markItemFailed(item, data.error);
        item.errorCode = data.errorCode || '';
        item.errorDetail = data.errorDetail || '';
        return true;
    }
    // 'paused' / 'cancelled' just acknowledge a stop the user already applied.
    return false;
}

/**
 * Routes a main-process progress event to its playlist item.
 * Returns true when the event belonged to a managed playlist (handled or stale).
 */
export function applyPlaylistItemProgress(data) {
    const route = resolveAttempt(data?.downloadId);
    if (!route) return false;
    if (route.stale) return true;

    const { dl, item } = route;
    if (data.status === ACTIVE_STATUS) {
        if (item.status !== ACTIVE_STATUS) return true;
        applyLiveStats(item, data);
    } else if (applyTerminalStatus(dl, item, data)) {
        pumpPlaylistQueue(dl);
    } else {
        return true;
    }
    notifyChange(dl, item);
    return true;
}
