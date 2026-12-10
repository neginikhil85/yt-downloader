const playlists = new Map();
const attemptRoutes = new Map();

export const ACTIVE_STATUS = 'downloading';
export const RETRYABLE_STATUSES = new Set(['cancelled', 'error']);
export const AUTH_ERROR_CODES = ['MEMBERS_ONLY', 'AGE_RESTRICTED', 'BOT_CHECK'];

export function isPlaylistLink(url) {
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

export function registerPlaylist(dl) {
    dl.playlistManaged = true;
    dl.items = [];
    dl.itemsLoaded = false;
    dl.playlistPaused = false;
    dl.playlistCancelled = false;
    playlists.set(dl.id, dl);
}

export function isManagedPlaylist(dl) {
    return Boolean(dl && dl.playlistManaged && playlists.get(dl.id) === dl);
}

export function unregisterPlaylist(downloadId) {
    const dl = playlists.get(downloadId);
    if (!dl) return null;
    dl.items.forEach((item) => attemptRoutes.delete(item.attemptId));
    playlists.delete(downloadId);
    dl.playlistManaged = false;
    return dl;
}

export function buildPlaylistItems(entries) {
    return entries.map((entry, idx) => ({
        key: String(idx + 1),
        position: idx + 1,
        videoId: entry.videoId,
        title: entry.title || `Video ${idx + 1}`,
        url: entry.url,
        status: 'queued',
        percent: 0,
        speed: '',
        eta: '',
        totalSize: '',
        filePath: '',
        error: '',
        errorCode: '',
        attempt: 0,
        attemptId: ''
    }));
}

export function findItem(dl, key) {
    return dl.items.find((item) => item.key === String(key)) || null;
}

export function issueAttemptId(dl, item) {
    attemptRoutes.delete(item.attemptId);
    item.attempt += 1;
    item.attemptId = `${dl.id}__v${item.position}_a${item.attempt}`;
    attemptRoutes.set(item.attemptId, { playlistId: dl.id, key: item.key });
    return item.attemptId;
}

export function releaseAttemptId(attemptId) {
    attemptRoutes.delete(attemptId);
}

/**
 * Resolves a progress event's downloadId to its playlist item.
 * Returns null for non-playlist ids, or { stale: true } for superseded attempts.
 */
export function resolveAttempt(attemptId) {
    const route = attemptRoutes.get(attemptId);
    if (!route) return String(attemptId || '').includes('__v') ? { stale: true } : null;
    const dl = playlists.get(route.playlistId);
    const item = dl ? findItem(dl, route.key) : null;
    if (!dl || !item || item.attemptId !== attemptId) return { stale: true };
    return { dl, item };
}

export function summarizePlaylist(dl) {
    const summary = { total: dl.items.length, completed: 0, failed: 0, cancelled: 0, active: 0, queued: 0, paused: 0 };
    dl.items.forEach((item) => {
        if (item.status === 'completed') summary.completed++;
        else if (item.status === 'error') summary.failed++;
        else if (item.status === 'cancelled') summary.cancelled++;
        else if (item.status === ACTIVE_STATUS) summary.active++;
        else if (item.status === 'queued') summary.queued++;
        else if (item.status === 'paused') summary.paused++;
    });
    summary.processed = summary.completed + summary.failed + summary.cancelled;
    return summary;
}

export function derivePlaylistStatus(dl, summary) {
    if (!dl.itemsLoaded) {
        if (dl.playlistCancelled) return 'cancelled';
        return dl.playlistPaused ? 'paused' : 'downloading';
    }
    if (summary.active > 0) return 'downloading';
    if (summary.queued > 0) return dl.playlistPaused ? 'paused' : 'downloading';
    if (summary.paused > 0) return 'paused';
    if (summary.total > 0 && summary.completed === summary.total) return 'completed';
    if (dl.playlistCancelled) return 'cancelled';
    if (summary.failed > 0) return 'error';
    return summary.completed > 0 ? 'completed' : 'cancelled';
}

export function findActiveItem(dl) {
    return dl.items.find((item) => item.status === ACTIVE_STATUS) || null;
}

export function countActiveItems(dl) {
    return dl.items.filter((item) => item.status === ACTIVE_STATUS).length;
}

export function findNextQueuedItem(dl) {
    return dl.items.find((item) => item.status === 'queued') || null;
}

export function listCompletedItems(dl) {
    return dl.items.filter((item) => item.status === 'completed' && item.filePath);
}
