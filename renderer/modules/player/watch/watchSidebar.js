import { byId, qs } from '../../../core/domUtils.js';
import { escapeHtml, MEMBERS_STAR_SVG } from '../../utils.js';

let activeWatchContext = null;
let currentVideoRef = null;
let upNextFilter = 'all';
let isQueueCollapsed = false;

function matchesVideo(a, b) {
    if (!a || !b) return false;
    if (a.fullPath && b.fullPath) return a.fullPath === b.fullPath;
    if (a.id && b.id) return a.id === b.id;
    return a.url && b.url && a.url === b.url;
}

function resolveThumbUrl(item) {
    if (item.thumbnail) return item.thumbnail;
    return item.id && !item.fullPath ? `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg` : '';
}

function buildCompactRowMarkup({ item, isActive, indexLabel, variant }) {
    const thumbUrl = escapeHtml(resolveThumbUrl(item));
    const title = escapeHtml(item.title || item.name || 'YouTube Video');
    const uploader = escapeHtml(item.uploader || item.size || 'Local Media');
    const duration = escapeHtml(item.durationStr || item.ext || (item.fullPath ? 'FILE' : 'LIVE'));
    const membersChip = item.isMembersOnly
        ? `<span class="watch-members-tag">${MEMBERS_STAR_SVG} Members only</span>`
        : '';

    const indexCol = variant === 'playlist'
        ? `<span class="watch-queue-idx">${isActive ? '▶' : escapeHtml(indexLabel)}</span>`
        : '';
    const thumbBox = thumbUrl
        ? `<img src="${thumbUrl}" alt="${title}" loading="lazy" />`
        : '<div class="watch-local-tile-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg></div>';
    const subMeta = variant === 'playlist'
        ? `${uploader}${membersChip ? ` • ${membersChip}` : ''}`
        : `${uploader}${item.views && item.views !== 'N/A' ? ` • ${escapeHtml(item.views)}` : ''}${membersChip ? ` • ${membersChip}` : ''}`;

    return `
        ${indexCol}
        <div class="watch-mini-thumb${thumbUrl ? '' : ' is-local-tile'}">
            ${thumbBox}
            <span class="watch-mini-duration">${duration}</span>
        </div>
        <div class="watch-mini-meta">
            <div class="watch-mini-title" title="${title}">${title}</div>
            <div class="watch-mini-sub">${subMeta}</div>
        </div>
    `;
}

function renderPlaylistPanel(onSelectVideo) {
    const panel = byId('watch-playlist-panel');
    const listEl = byId('watch-playlist-items');
    const titleEl = byId('watch-playlist-title');
    const metaEl = byId('watch-playlist-meta');
    const toggleBtn = byId('btn-watch-playlist-toggle');
    if (!panel || !listEl) return;

    const playlistItems = activeWatchContext?.playlistItems || [];
    if (playlistItems.length === 0) {
        panel.style.display = 'none';
        listEl.innerHTML = '';
        return;
    }

    panel.style.display = 'flex';
    const currentIdx = playlistItems.findIndex((item) => matchesVideo(item, currentVideoRef));
    const displayPos = currentIdx >= 0 ? currentIdx + 1 : 1;
    const channelLabel = activeWatchContext?.playlistChannel || currentVideoRef?.uploader || '';

    if (titleEl) titleEl.textContent = activeWatchContext?.playlistTitle || 'Playlist Queue';
    if (metaEl) metaEl.textContent = `${channelLabel ? `${channelLabel} • ` : ''}${displayPos}/${playlistItems.length}`;

    panel.classList.toggle('collapsed', isQueueCollapsed);
    if (toggleBtn) {
        toggleBtn.setAttribute('aria-expanded', String(!isQueueCollapsed));
        toggleBtn.title = isQueueCollapsed ? 'Expand playlist queue' : 'Collapse playlist queue';
        toggleBtn.onclick = () => {
            isQueueCollapsed = !isQueueCollapsed;
            renderPlaylistPanel(onSelectVideo);
        };
    }

    listEl.style.display = isQueueCollapsed ? 'none' : 'flex';
    if (isQueueCollapsed) return;

    listEl.innerHTML = '';
    playlistItems.forEach((item, idx) => {
        const isActive = matchesVideo(item, currentVideoRef);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `watch-queue-item${isActive ? ' active' : ''}`;
        btn.innerHTML = buildCompactRowMarkup({
            item,
            isActive,
            indexLabel: String(idx + 1),
            variant: 'playlist'
        });
        btn.addEventListener('click', () => {
            if (isActive) return;
            onSelectVideo({ ...item, watchContext: activeWatchContext });
        });
        listEl.appendChild(btn);
    });

    const activeRow = listEl.querySelector('.watch-queue-item.active');
    if (activeRow) activeRow.scrollIntoView({ block: 'nearest' });
}

function renderUpNextChips(channelName, onSelectVideo) {
    const chipsWrap = byId('watch-upnext-chips');
    if (!chipsWrap) return;

    chipsWrap.innerHTML = '';
    const chips = [{ key: 'all', label: 'All' }];
    if (channelName && channelName !== 'YouTube Creator' && channelName !== 'YouTube') {
        chips.push({ key: 'channel', label: `From ${channelName}` });
    }

    chips.forEach(({ key, label }) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `watch-upnext-chip${upNextFilter === key ? ' active' : ''}`;
        chip.textContent = label;
        chip.addEventListener('click', () => {
            if (upNextFilter === key) return;
            upNextFilter = key;
            renderUpNextPanel(onSelectVideo);
        });
        chipsWrap.appendChild(chip);
    });
}

function renderUpNextPanel(onSelectVideo) {
    const panel = byId('watch-upnext-panel');
    const listEl = byId('watch-upnext-items');
    if (!panel || !listEl) return;

    const rawFeed = activeWatchContext?.feedItems || [];
    const channelName = currentVideoRef?.uploader || '';
    const candidates = rawFeed.filter((item) => item && item.type !== 'playlist' && !matchesVideo(item, currentVideoRef));

    if (candidates.length === 0) {
        panel.style.display = 'none';
        listEl.innerHTML = '';
        return;
    }

    panel.style.display = 'flex';
    const filtered = upNextFilter === 'channel' && channelName
        ? candidates.filter((item) => item.uploader === channelName)
        : candidates;
    const displayList = filtered.length > 0 ? filtered : candidates;

    renderUpNextChips(channelName, onSelectVideo);
    listEl.innerHTML = '';

    displayList.forEach((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'watch-upnext-item';
        btn.innerHTML = buildCompactRowMarkup({ item, isActive: false, variant: 'upnext' });
        btn.addEventListener('click', () => {
            onSelectVideo({ ...item, watchContext: activeWatchContext });
        });
        listEl.appendChild(btn);
    });
}

/**
 * Updates the right-side Watch Queue and Up Next recommendations sidebar.
 */
export function updateWatchSidebar({ video, watchContext, isLocal = false, onSelectVideo }) {
    const sidebarEl = byId('watch-sidebar');
    const containerEl = qs('.player-container');
    if (!sidebarEl || !containerEl) return;

    if (watchContext !== undefined) {
        activeWatchContext = watchContext;
        upNextFilter = 'all';
        isQueueCollapsed = false;
    }
    currentVideoRef = video || null;

    const hasPlaylist = (activeWatchContext?.playlistItems?.length || 0) > 0;
    const hasFeed = !isLocal && (activeWatchContext?.feedItems || []).some(
        (item) => item && item.type !== 'playlist' && !matchesVideo(item, currentVideoRef)
    );

    if (!hasPlaylist && !hasFeed) {
        hideWatchSidebar();
        return;
    }

    containerEl.classList.remove('watch-no-sidebar');
    containerEl.classList.toggle('is-local-media', isLocal);
    sidebarEl.style.display = 'flex';
    renderPlaylistPanel(onSelectVideo);
    renderUpNextPanel(onSelectVideo);
}

/**
 * Hides the Watch Sidebar (e.g., when no queue/recommendations exist).
 */
export function hideWatchSidebar() {
    const sidebarEl = byId('watch-sidebar');
    const containerEl = qs('.player-container');
    if (sidebarEl) sidebarEl.style.display = 'none';
    if (containerEl) containerEl.classList.add('watch-no-sidebar');
}

/**
 * Returns the next playable item from active playlist context when the current video ends.
 */
export function getNextQueueItem(video) {
    const list = activeWatchContext?.playlistItems || [];
    if (list.length === 0) return null;
    const idx = list.findIndex((item) => matchesVideo(item, video));
    if (idx < 0 || idx + 1 >= list.length) return null;
    return { ...list[idx + 1], watchContext: activeWatchContext };
}
