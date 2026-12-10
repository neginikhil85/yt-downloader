export const FINISHED_STATUSES = new Set(['completed', 'cancelled', 'error']);
const AUTH_ERROR_CODES = ['MEMBERS_ONLY', 'AGE_RESTRICTED', 'BOT_CHECK'];
const TRANSIENT_SPEEDS = new Set(['Connecting...', 'Processing...', 'Already downloaded', 'Fetching playlist...']);

const ACTION = {
    pause: { id: 'pause', label: 'Pause' },
    resume: { id: 'resume', label: 'Resume' },
    cancel: { id: 'cancel', label: 'Cancel' },
    retry: { id: 'retry', label: 'Retry' },
    play: { id: 'play', label: 'Play', primary: true },
    folder: { id: 'folder', label: 'Show in folder' },
    remove: { id: 'remove', label: 'Remove from list' },
    auth: { id: 'auth', label: 'Switch YouTube account' }
};

const round = (n) => Math.round(Number(n) || 0);

function progressPercent(dl) {
    if (dl.isPlaylist && dl.playlistTotal > 0) return dl.overallPercent ?? dl.percent ?? 0;
    return dl.percent || 0;
}

function hasPlaylistItems(dl) {
    return Boolean(dl.isPlaylist && dl.playlistTotal > 0);
}

function describeLiveSpeed(dl) {
    if (dl.speed === 'Processing...') return 'Processing...';
    if (!dl.speed || TRANSIENT_SPEEDS.has(dl.speed)) return '';
    return dl.speed;
}

function describeDownloading(dl) {
    if (dl.isPlaylist && !dl.playlistTotal) return 'Fetching playlist...';
    if (dl.speed === 'Connecting...' && !dl.percent) return 'Connecting...';
    const eta = dl.eta && !['--:--', '00:00'].includes(dl.eta) ? `${dl.eta} left` : '';
    const size = dl.isPlaylist ? '' : dl.totalSize;
    return [`${round(progressPercent(dl))}%`, size, describeLiveSpeed(dl), eta].filter(Boolean).join(' · ');
}

function describePlaylistDone(dl) {
    const total = dl.playlistTotal || 0;
    const done = dl.completedCount ?? total;
    return done < total ? `${done} of ${total} videos downloaded` : `${total} videos downloaded`;
}

function describeMeta(dl) {
    switch (dl.status) {
        case 'downloading':
            return describeDownloading(dl);
        case 'paused':
            return `Paused · ${round(progressPercent(dl))}%`;
        case 'completed':
            if (hasPlaylistItems(dl)) return describePlaylistDone(dl);
            return ['Completed', dl.totalSize].filter(Boolean).join(' · ');
        case 'cancelled':
            return dl.completedCount > 0 ? `Cancelled · ${describePlaylistDone(dl)}` : 'Cancelled';
        case 'error':
            return dl.error || 'Download failed';
        default:
            return '';
    }
}

function describeSubtitle(dl) {
    if (!hasPlaylistItems(dl) || FINISHED_STATUSES.has(dl.status) || !dl.currentItemTitle) return '';
    return `Video ${dl.playlistIndex || 1} of ${dl.playlistTotal}: ${dl.currentItemTitle}`;
}

function finishedActions(dl) {
    const actions = [];
    if (dl.status === 'completed') actions.push(ACTION.play, ACTION.folder);
    if (dl.status === 'error' && AUTH_ERROR_CODES.includes(dl.errorCode)) actions.push(ACTION.auth);
    if (dl.status !== 'completed') {
        actions.push(ACTION.retry);
        if (dl.completedCount > 0) actions.push(ACTION.folder);
    }
    actions.push(ACTION.remove);
    return actions;
}

function listActions(dl) {
    if (dl.status === 'downloading') return [ACTION.pause, ACTION.cancel];
    if (dl.status === 'paused') return [ACTION.resume, ACTION.cancel];
    return finishedActions(dl);
}

function describeThumbBadge(dl) {
    if (!dl.isPlaylist) return dl.format || '';
    return dl.playlistTotal ? `${dl.playlistTotal} videos` : 'Playlist';
}

/**
 * Pure mapping from a download record to what its row should show.
 */
export function presentDownload(dl) {
    const showProgress = dl.status === 'downloading' || dl.status === 'paused';
    return {
        section: FINISHED_STATUSES.has(dl.status) ? 'finished' : 'active',
        subtitle: describeSubtitle(dl),
        meta: describeMeta(dl),
        progress: showProgress ? Math.min(100, Math.max(0, progressPercent(dl))) : null,
        actions: listActions(dl),
        thumbBadge: describeThumbBadge(dl)
    };
}
