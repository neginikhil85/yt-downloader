import { escapeHtml } from '../utils.js';
import { state } from '../state.js';

export function updateDownloadsSummaryAndBadge() {
    const downloadsBadge = document.getElementById('downloads-badge');
    const summaryPill = document.getElementById('downloads-summary-pill');

    let activeCount = 0;
    let completedCount = 0;
    state.activeDownloadsMap.forEach((dl) => {
        if (dl.status === 'downloading' || dl.status === 'starting') activeCount++;
        else if (dl.status === 'completed') completedCount++;
    });

    if (downloadsBadge) {
        downloadsBadge.style.display = activeCount > 0 ? 'block' : 'none';
        if (activeCount > 0) downloadsBadge.textContent = activeCount;
    }

    if (summaryPill) {
        const parts = [];
        if (activeCount > 0) parts.push(`${activeCount} downloading`);
        if (completedCount > 0) parts.push(`${completedCount} completed`);
        summaryPill.textContent = parts.join(' • ');
        summaryPill.style.display = parts.length > 0 ? 'inline-flex' : 'none';
    }
}

export function updateClearButtonVisibility() {
    const btnClearCompleted = document.getElementById('btn-clear-completed');
    if (!btnClearCompleted) return;

    let hasFinishedItems = false;
    state.activeDownloadsMap.forEach((dl) => {
        if (dl.status === 'completed' || dl.status === 'cancelled' || dl.status === 'error') {
            hasFinishedItems = true;
        }
    });

    btnClearCompleted.style.display = hasFinishedItems ? 'inline-flex' : 'none';
}

function syncPlaylistCardMetadata(dl) {
    const card = document.getElementById(`card-${dl.id}`);
    const typePill = document.getElementById(`type-${dl.id}`);
    const titleEl = document.getElementById(`title-${dl.id}`);
    const subRow = document.getElementById(`playlist-sub-${dl.id}`);
    const itemNameEl = document.getElementById(`playlist-item-${dl.id}`);
    const remEl = document.getElementById(`playlist-rem-${dl.id}`);

    if (titleEl && dl.title) {
        titleEl.textContent = dl.title;
        titleEl.title = dl.title;
    }

    if (!dl.isPlaylist) {
        if (card) card.classList.remove('is-playlist');
        if (typePill) typePill.style.display = 'none';
        if (subRow) subRow.style.display = 'none';
        return;
    }

    if (card) card.classList.add('is-playlist');
    if (typePill) typePill.style.display = 'inline-flex';
    if (subRow) subRow.style.display = 'flex';

    const idx = dl.playlistIndex || 0;
    const total = dl.playlistTotal || 0;
    const remaining = total > 0 ? Math.max(0, total - idx) : 0;

    if (itemNameEl) {
        if (dl.status === 'completed') {
            itemNameEl.textContent = total > 0
                ? `All ${total} videos downloaded`
                : 'Playlist download complete';
        } else if (dl.currentItemTitle) {
            itemNameEl.textContent = idx > 0 && total > 0
                ? `Video ${idx}/${total}: ${dl.currentItemTitle}`
                : dl.currentItemTitle;
            itemNameEl.title = dl.currentItemTitle;
        } else {
            itemNameEl.textContent = total > 0
                ? `Preparing video ${Math.max(1, idx)} of ${total}...`
                : 'Fetching playlist items...';
        }
    }

    if (remEl) {
        if (dl.status === 'completed') {
            remEl.textContent = total > 0 ? `${total} / ${total} done` : 'Done';
        } else if (total > 0) {
            const itemPct = Math.round(dl.percent || 0);
            remEl.textContent = `${itemPct}% • ${remaining} left`;
        } else {
            remEl.textContent = `${Math.round(dl.percent || 0)}%`;
        }
    }
}

export function updateCardState(dl) {
    const badge = document.getElementById(`badge-${dl.id}`);
    const fill = document.getElementById(`fill-${dl.id}`);
    const speedEl = document.getElementById(`speed-${dl.id}`);
    const etaEl = document.getElementById(`eta-${dl.id}`);
    const pauseBtn = document.getElementById(`btn-pause-${dl.id}`);
    const resumeBtn = document.getElementById(`btn-resume-${dl.id}`);
    const cancelBtn = document.getElementById(`btn-cancel-${dl.id}`);
    const retryBtn = document.getElementById(`btn-retry-${dl.id}`);
    const authBtn = document.getElementById(`btn-auth-${dl.id}`);
    const playBtn = document.getElementById(`btn-play-${dl.id}`);
    const finderBtn = document.getElementById(`btn-finder-${dl.id}`);
    const deleteBtn = document.getElementById(`btn-delete-${dl.id}`);

    if (!badge) return;

    syncPlaylistCardMetadata(dl);

    const show = (el, visible) => {
        if (el) el.style.display = visible ? 'inline-flex' : 'none';
    };

    const progressPct = dl.isPlaylist && dl.playlistTotal > 0
        ? (dl.overallPercent ?? dl.percent ?? 0)
        : (dl.percent || 0);

    if (dl.status === 'downloading') {
        if (dl.isPlaylist && dl.playlistTotal > 0) {
            badge.textContent = `${dl.playlistIndex || 1}/${dl.playlistTotal} • ${Math.round(progressPct)}%`;
        } else if (dl.isPlaylist) {
            badge.textContent = `Playlist • ${Math.round(progressPct)}%`;
        } else {
            badge.textContent = `${Math.round(progressPct)}%`;
        }
        badge.className = 'dl-card-badge';
        if (fill) {
            fill.className = 'progress-fill';
            fill.style.width = `${progressPct}%`;
        }
        show(pauseBtn, true);
        show(resumeBtn, false);
        show(cancelBtn, true);
        show(retryBtn, false);
        show(authBtn, false);
        show(playBtn, false);
        show(finderBtn, false);
        show(deleteBtn, false);
    } else if (dl.status === 'paused') {
        badge.textContent = dl.isPlaylist && dl.playlistTotal > 0
            ? `Paused (${dl.playlistIndex || 1}/${dl.playlistTotal})`
            : 'Paused';
        badge.className = 'dl-card-badge paused';
        if (fill) fill.className = 'progress-fill paused';
        if (speedEl) speedEl.textContent = 'Paused';
        if (etaEl) etaEl.textContent = 'Waiting to resume';
        show(pauseBtn, false);
        show(resumeBtn, true);
        show(cancelBtn, true);
        show(retryBtn, false);
        show(authBtn, false);
        show(playBtn, false);
        show(finderBtn, false);
        show(deleteBtn, true);
    } else if (dl.status === 'completed') {
        badge.textContent = dl.isPlaylist && dl.playlistTotal > 0
            ? `Completed (${dl.playlistTotal} videos)`
            : 'Completed';
        badge.className = 'dl-card-badge completed';
        if (fill) {
            fill.className = 'progress-fill';
            fill.style.width = '100%';
        }
        if (speedEl) speedEl.textContent = 'Finished';
        if (etaEl) etaEl.textContent = 'Saved to Disk';
        show(pauseBtn, false);
        show(resumeBtn, false);
        show(cancelBtn, false);
        show(retryBtn, false);
        show(authBtn, false);
        show(playBtn, true);
        show(finderBtn, true);
        show(deleteBtn, true);
    } else if (dl.status === 'cancelled') {
        badge.textContent = 'Cancelled';
        badge.className = 'dl-card-badge cancelled';
        if (speedEl) speedEl.textContent = 'Cancelled';
        if (etaEl) etaEl.textContent = '--';
        show(pauseBtn, false);
        show(resumeBtn, false);
        show(cancelBtn, false);
        show(retryBtn, true);
        show(authBtn, false);
        show(playBtn, false);
        show(finderBtn, false);
        show(deleteBtn, true);
    } else if (dl.status === 'error') {
        badge.textContent = 'Failed';
        badge.className = 'dl-card-badge error';
        const needsAuth = ['MEMBERS_ONLY', 'AGE_RESTRICTED', 'BOT_CHECK'].includes(dl.errorCode);
        if (speedEl) {
            speedEl.textContent = dl.error || 'Error occurred';
            speedEl.title = dl.errorDetail || dl.error || 'Error occurred';
        }
        if (etaEl) {
            etaEl.textContent = dl.errorCode === 'MEMBERS_ONLY' ? 'Members-only (Account needed)' : (dl.errorCode || 'Failed');
        }
        show(pauseBtn, false);
        show(resumeBtn, false);
        show(cancelBtn, false);
        show(retryBtn, true);
        show(authBtn, needsAuth);
        show(playBtn, false);
        show(finderBtn, false);
        show(deleteBtn, true);
    }

    updateClearButtonVisibility();
}

export function renderDownloadCard(dl, onAttachListeners) {
    const downloadsList = document.getElementById('downloads-list');
    const downloadsEmpty = document.getElementById('downloads-empty');
    if (downloadsEmpty) downloadsEmpty.style.display = 'none';
    if (!downloadsList) return;

    const existing = document.getElementById(`card-${dl.id}`);
    if (existing) existing.remove();

    const card = document.createElement('div');
    card.className = `download-card${dl.isPlaylist ? ' is-playlist' : ''}`;
    card.id = `card-${dl.id}`;

    card.innerHTML = `
        <div class="dl-card-top">
            <div class="dl-card-title-group">
                <span class="dl-type-pill playlist" id="type-${dl.id}" style="display: ${dl.isPlaylist ? 'inline-flex' : 'none'};">PLAYLIST</span>
                <span class="dl-card-title" id="title-${dl.id}" title="${escapeHtml(dl.title)}">${escapeHtml(dl.title)}</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
                <span class="dl-card-badge" id="badge-${dl.id}">${dl.isPlaylist ? 'Playlist...' : 'Starting...'}</span>
            </div>
        </div>
        <div class="dl-playlist-subrow" id="playlist-sub-${dl.id}" style="display: ${dl.isPlaylist ? 'flex' : 'none'};">
            <span class="dl-playlist-item-name" id="playlist-item-${dl.id}">Fetching playlist items...</span>
            <span class="dl-playlist-remaining" id="playlist-rem-${dl.id}">0%</span>
        </div>
        <div class="progress-track">
            <div class="progress-fill" id="fill-${dl.id}" style="width: ${dl.percent || 0}%;"></div>
        </div>
        <div class="dl-stats-row">
            <span id="speed-${dl.id}">${escapeHtml(dl.speed || 'Connecting...')}</span>
            <span id="size-${dl.id}">Format: ${escapeHtml(dl.format)}</span>
            <span id="eta-${dl.id}">ETA: ${escapeHtml(dl.eta || '--:--')}</span>
        </div>
        <div class="dl-actions" id="actions-${dl.id}">
            <button class="btn-card-action" id="btn-pause-${dl.id}" title="Pause download">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>
                Pause
            </button>
            <button class="btn-card-action" id="btn-resume-${dl.id}" style="display: none;" title="Resume download">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>
                Resume
            </button>
            <button class="btn-card-action ghost" id="btn-cancel-${dl.id}" title="Cancel download">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                Cancel
            </button>
            <button class="btn-card-action" id="btn-retry-${dl.id}" style="display: none;" title="Retry download">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>
                Retry
            </button>
            <button class="btn-card-action primary" id="btn-auth-${dl.id}" style="display: none;" title="Sign in or switch YouTube account">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                YouTube Account
            </button>
            <button class="btn-card-action primary" id="btn-play-${dl.id}" style="display: none;" title="Play video">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>
                Play Video
            </button>
            <button class="btn-card-action" id="btn-finder-${dl.id}" style="display: none;" title="Show in folder">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                ${navigator.userAgent.includes('Mac') ? 'Reveal in Finder' : 'Show in Folder'}
            </button>
            <button class="btn-card-action ghost" id="btn-delete-${dl.id}" style="display: none;" title="Delete item">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                Delete
            </button>
        </div>
    `;

    downloadsList.prepend(card);
    onAttachListeners?.(dl);
}
