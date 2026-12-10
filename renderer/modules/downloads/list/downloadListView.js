import { state } from '../../state.js';
import { FINISHED_STATUSES, presentDownload } from './downloadRowPresenter.js';
import {
    buildActionButtons,
    buildRowShell,
    extractYouTubeVideoId,
    youtubeThumbUrl
} from './downloadRowMarkup.js';

const SECTION_BODY_IDS = { active: 'dm-rows-active', finished: 'dm-rows-finished' };

const byId = (id) => document.getElementById(id);
const rowFor = (downloadId) => byId(`card-${downloadId}`);

function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
}

function setVisible(el, visible) {
    if (el) el.hidden = !visible;
}

function syncThumbnail(row, dl) {
    const img = row.querySelector('.dm-thumb-img');
    const videoId = dl.thumbnailVideoId || extractYouTubeVideoId(dl.url);
    if (!img || img.dataset.videoId === videoId) return;
    img.dataset.videoId = videoId;
    img.hidden = true;
    if (!videoId) return;
    img.onload = () => { img.hidden = false; };
    img.onerror = () => { img.hidden = true; };
    img.src = youtubeThumbUrl(videoId);
}

// Actions are rebuilt only when the set changes so buttons are not swapped mid-click.
function syncActions(row, actions) {
    const container = row.querySelector('.dm-row-actions');
    const key = actions.map((action) => action.id).join(',');
    if (!container || container.dataset.key === key) return;
    container.dataset.key = key;
    container.innerHTML = buildActionButtons(actions);
}

function syncTextLines(row, dl, view) {
    const titleEl = row.querySelector('.dm-title');
    setText(titleEl, dl.title || '');
    if (titleEl) titleEl.title = dl.title || '';

    const subtitleEl = row.querySelector('.dm-subtitle');
    setText(subtitleEl, view.subtitle);
    setVisible(subtitleEl, Boolean(view.subtitle));
    if (subtitleEl) subtitleEl.title = view.subtitle;

    const metaEl = row.querySelector('.dm-meta');
    setText(metaEl, view.meta);
    if (metaEl) metaEl.title = dl.status === 'error' ? (dl.errorDetail || dl.error || '') : '';

    setText(row.querySelector('.dm-thumb-badge'), view.thumbBadge);
}

function syncProgress(row, percent) {
    const track = row.querySelector('.dm-progress');
    setVisible(track, percent !== null);
    if (track && percent !== null) track.firstElementChild.style.width = `${percent}%`;
}

function placeRow(row, section) {
    const body = byId(SECTION_BODY_IDS[section]);
    if (body && row.parentElement !== body) body.prepend(row);
}

function countDownloads() {
    const counts = { downloading: 0, paused: 0, finished: 0 };
    state.activeDownloadsMap.forEach((dl) => {
        if (FINISHED_STATUSES.has(dl.status)) counts.finished++;
        else if (dl.status === 'paused') counts.paused++;
        else counts.downloading++;
    });
    counts.active = counts.downloading + counts.paused;
    return counts;
}

function syncSidebarBadge(downloadingCount) {
    const badge = byId('downloads-badge');
    if (!badge) return;
    badge.style.display = downloadingCount > 0 ? 'block' : 'none';
    if (downloadingCount > 0) badge.textContent = downloadingCount;
}

export function refreshDownloadListChrome() {
    const counts = countDownloads();
    setVisible(byId('dm-section-active'), counts.active > 0);
    setVisible(byId('dm-section-finished'), counts.finished > 0);
    setText(byId('dm-count-active'), String(counts.active));
    setText(byId('dm-count-finished'), String(counts.finished));
    setVisible(byId('btn-pause-all'), counts.downloading > 0);
    setVisible(byId('btn-resume-all'), counts.paused > 0);

    const empty = byId('downloads-empty');
    if (empty) empty.style.display = counts.active + counts.finished === 0 ? '' : 'none';
    syncSidebarBadge(counts.downloading);
}

export function updateDownloadRow(dl) {
    const row = rowFor(dl.id);
    if (!row) return;
    const view = presentDownload(dl);
    row.className = `dm-row is-${dl.status}${dl.isPlaylist ? ' is-playlist' : ''}`;
    syncTextLines(row, dl, view);
    syncProgress(row, view.progress);
    syncThumbnail(row, dl);
    syncActions(row, view.actions);
    placeRow(row, view.section);
    refreshDownloadListChrome();
}

export function renderDownloadRow(dl) {
    rowFor(dl.id)?.remove();
    const row = document.createElement('article');
    row.id = `card-${dl.id}`;
    row.dataset.id = dl.id;
    row.innerHTML = buildRowShell(dl);
    byId(SECTION_BODY_IDS.active)?.prepend(row);
    updateDownloadRow(dl);
}

export function removeDownloadRow(downloadId) {
    rowFor(downloadId)?.remove();
    refreshDownloadListChrome();
}

export function initDownloadListEvents(onAction) {
    byId('downloads-list')?.addEventListener('click', (event) => {
        const button = event.target.closest('[data-dl-action]');
        const row = button?.closest('.dm-row');
        if (button && row) onAction(row.dataset.id, button.dataset.dlAction);
    });
}
