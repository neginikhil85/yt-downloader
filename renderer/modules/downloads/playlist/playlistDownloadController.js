import { appEvents } from '../../../core/eventBus.js';
import { updateDownloadRow } from '../list/downloadListView.js';
import {
    AUTH_ERROR_CODES,
    derivePlaylistStatus,
    findActiveItem,
    findItem,
    isManagedPlaylist,
    listCompletedItems,
    registerPlaylist,
    summarizePlaylist,
    unregisterPlaylist
} from './playlistStore.js';
import {
    applyPlaylistItemProgress,
    cancelItem,
    cancelPlaylist,
    loadPlaylistItems,
    pauseItem,
    pausePlaylist,
    resumeItem,
    resumePlaylist,
    retryItem,
    retryPlaylist,
    setPlaylistChangeListener,
    stopAllPlaylistItems
} from './playlistQueue.js';
import {
    mountPlaylistPanel,
    renderPlaylistItems,
    unmountPlaylistPanel,
    updatePlaylistItemRow,
    updatePlaylistToggleCount
} from './playlistItemsView.js';

export { isPlaylistLink, isManagedPlaylist } from './playlistStore.js';

const ITEM_ACTIONS = { pause: pauseItem, resume: resumeItem, cancel: cancelItem, retry: retryItem };
const PLAYLIST_ACTIONS = { pause: pausePlaylist, resume: resumePlaylist, cancel: cancelPlaylist, retry: retryPlaylist };

function findFocusItem(dl) {
    return findActiveItem(dl) || dl.items.find((item) => item.status === 'paused') || null;
}

function syncFailureFields(dl, summary) {
    const failedItem = dl.items.find((item) => item.status === 'error');
    dl.error = summary.failed ? `${summary.failed} of ${summary.total} videos failed` : '';
    dl.errorDetail = failedItem?.errorDetail || failedItem?.error || '';
    dl.errorCode = failedItem && AUTH_ERROR_CODES.includes(failedItem.errorCode) ? failedItem.errorCode : '';
}

function syncAggregateFields(dl, summary) {
    const focus = findFocusItem(dl);
    const focusFraction = focus ? (focus.percent || 0) / 100 : 0;

    dl.status = derivePlaylistStatus(dl, summary);
    dl.isPlaylist = true;
    dl.playlistTotal = summary.total;
    dl.completedCount = summary.completed;
    dl.remainingCount = summary.total - summary.processed;
    dl.playlistIndex = focus ? focus.position : Math.min(summary.total, summary.processed + 1);
    dl.currentItemTitle = focus ? focus.title : '';
    dl.percent = focus ? focus.percent || 0 : 0;
    dl.overallPercent = summary.total
        ? Math.min(100, Number((((summary.processed + focusFraction) / summary.total) * 100).toFixed(1)))
        : 0;
    syncFailureFields(dl, summary);
}

function syncLiveStats(dl) {
    const active = findActiveItem(dl);
    dl.speed = active ? active.speed : '';
    dl.eta = active ? active.eta : '';
    dl.totalSize = active ? active.totalSize : '';
}

export function refreshPlaylistCard(dl, changedItem = null) {
    if (!isManagedPlaylist(dl)) return;
    const summary = summarizePlaylist(dl);
    syncAggregateFields(dl, summary);
    syncLiveStats(dl);
    updateDownloadRow(dl);
    if (changedItem) {
        updatePlaylistItemRow(dl, changedItem);
    } else {
        dl.items.forEach((item) => updatePlaylistItemRow(dl, item));
    }
    updatePlaylistToggleCount(dl, summary);
}

function toPlayerQueueEntry(dl, item) {
    const name = item.filePath.split(/[\/\\]/).pop();
    return {
        id: item.filePath,
        fullPath: item.filePath,
        name,
        title: item.title || name,
        size: item.totalSize || 'Downloaded Media',
        ext: dl.format || '',
        uploader: dl.title || 'Playlist'
    };
}

function playPlaylistItem(dl, item) {
    if (!item?.filePath) return;
    const completed = listCompletedItems(dl);
    appEvents.emit('player:play-local', {
        ...toPlayerQueueEntry(dl, item),
        watchContext: {
            sourceView: 'downloads',
            playlistTitle: dl.title || 'Playlist',
            playlistChannel: `${completed.length} downloaded`,
            playlistItems: completed.map((entry) => toPlayerQueueEntry(dl, entry))
        }
    });
}

function handleItemAction(dl, action, key) {
    const item = findItem(dl, key);
    if (!item) return;
    if (action === 'folder') {
        window.electronAPI.openInFinder(item.filePath || dl.saveDir);
        return;
    }
    if (action === 'play') {
        playPlaylistItem(dl, item);
        return;
    }
    const run = ITEM_ACTIONS[action];
    if (!run) return;
    run(dl, item);
    refreshPlaylistCard(dl);
}

/**
 * Handles the card's top-level buttons for a managed playlist so one click
 * applies to every video. Returns false when the card is not a managed playlist.
 */
export function handlePlaylistCardAction(dl, action) {
    if (!isManagedPlaylist(dl)) return false;
    if (action === 'play') {
        playPlaylistItem(dl, listCompletedItems(dl)[0]);
        return true;
    }
    const run = PLAYLIST_ACTIONS[action];
    if (!run) return false;
    run(dl);
    refreshPlaylistCard(dl);
    return true;
}

export async function deletePlaylistFiles(dl) {
    const completed = listCompletedItems(dl);
    if (!completed.length) return;
    if (!confirm(`Delete ${completed.length} downloaded video file(s) of "${dl.title}" from your hard drive too?`)) return;
    for (const item of completed) {
        await window.electronAPI.deleteDownloadFile(item.filePath);
    }
}

export function disposePlaylist(dl) {
    if (!isManagedPlaylist(dl)) return;
    stopAllPlaylistItems(dl);
    unregisterPlaylist(dl.id);
}

function applyPlaylistTitle(dl, title) {
    if (!title || dl.title !== 'YouTube Playlist') return;
    dl.title = title;
    dl.playlistTitle = title;
}

function fallBackToSingleProcess(dl, startSingleProcessDownload) {
    const { playlistCancelled, playlistPaused } = dl;
    unregisterPlaylist(dl.id);
    unmountPlaylistPanel(dl);
    if (playlistCancelled) {
        dl.status = 'cancelled';
    } else if (playlistPaused) {
        dl.status = 'paused';
    } else {
        dl.status = 'downloading';
        startSingleProcessDownload();
    }
    updateDownloadRow(dl);
}

/**
 * Lists the playlist's videos and downloads them one by one so each video can be
 * paused/cancelled/retried individually. Falls back to a single yt-dlp run when
 * the playlist cannot be listed.
 */
export async function startPlaylistDownload(dl, startSingleProcessDownload) {
    registerPlaylist(dl);
    mountPlaylistPanel(dl, (action, key) => handleItemAction(dl, action, key));
    updateDownloadRow(dl);

    let result = null;
    try {
        result = await window.electronAPI.listPlaylistEntries(dl.url);
    } catch (err) {
        console.error('Playlist listing failed:', err);
    }
    if (!isManagedPlaylist(dl)) return;

    if (!result?.success || !result.entries?.length) {
        fallBackToSingleProcess(dl, startSingleProcessDownload);
        return;
    }

    applyPlaylistTitle(dl, result.title);
    dl.thumbnailVideoId = result.entries[0].videoId || '';
    loadPlaylistItems(dl, result.entries);
    renderPlaylistItems(dl);
    refreshPlaylistCard(dl);
}

export function handlePlaylistItemProgress(data) {
    return applyPlaylistItemProgress(data);
}

setPlaylistChangeListener((dl, item) => refreshPlaylistCard(dl, item));
