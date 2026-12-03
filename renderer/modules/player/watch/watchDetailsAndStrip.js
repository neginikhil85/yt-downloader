import { byId } from '../../../core/domUtils.js';
import { escapeHtml, formatTime, MEMBERS_STAR_SVG } from '../../utils.js';
import { state } from '../../state.js';

let currentDetailsIsLocal = false;
let currentDetailsItem = null;
let isDetailsExpanded = false;

function matchesItem(a, b) {
    if (!a || !b) return false;
    if (a.fullPath && b.fullPath) return a.fullPath === b.fullPath;
    if (a.id && b.id) return a.id === b.id;
    return a.url && b.url && a.url === b.url;
}

function buildChipList(videoEl = null) {
    const chips = [];
    if (currentDetailsIsLocal) {
        if (currentDetailsItem?.ext) chips.push(String(currentDetailsItem.ext).toUpperCase());
        if (currentDetailsItem?.size) chips.push(currentDetailsItem.size);
        if (currentDetailsItem?.date) chips.push(currentDetailsItem.date);
    } else {
        const topRes = state.cachedResolutions?.find((r) => r.height > 0);
        if (currentDetailsItem?.views && currentDetailsItem.views !== 'N/A') chips.push(currentDetailsItem.views);
        if (currentDetailsItem?.durationStr) chips.push(currentDetailsItem.durationStr);
        if (topRes?.quality) chips.push(`Up to ${topRes.quality}`);
        if (state.selectedAudioTrack?.label) chips.push(state.selectedAudioTrack.label);
        if (currentDetailsItem?.isMembersOnly) chips.push('Members only');
    }

    if (videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
        const resChip = `${videoEl.videoHeight}p (${videoEl.videoWidth}×${videoEl.videoHeight})`;
        if (!chips.some((c) => c.includes(`${videoEl.videoHeight}p`))) {
            chips.unshift(resChip);
        }
    }
    if (videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
        const durLabel = formatTime(videoEl.duration);
        if (!chips.includes(durLabel)) chips.push(durLabel);
    }
    return chips;
}

function renderDetailsCard(videoEl = null) {
    const card = byId('watch-details-card');
    const chipsEl = byId('watch-details-chips');
    const summaryEl = byId('watch-details-summary');
    const toggleBtn = byId('btn-watch-details-toggle');
    if (!card || !chipsEl || !summaryEl) return;

    if (!currentDetailsItem) {
        card.style.display = 'none';
        return;
    }

    card.style.display = 'flex';
    card.classList.toggle('expanded', isDetailsExpanded);

    const chips = buildChipList(videoEl);
    chipsEl.innerHTML = chips
        .map((label) => {
            const isMember = label === 'Members only';
            return `<span class="watch-detail-chip${isMember ? ' members' : ''}">${isMember ? `${MEMBERS_STAR_SVG} ` : ''}${escapeHtml(label)}</span>`;
        })
        .join('');

    if (currentDetailsIsLocal) {
        const pathText = currentDetailsItem.fullPath || state.userSettings?.savePath || 'Local Folder';
        summaryEl.textContent = isDetailsExpanded
            ? `Saved file location: ${pathText} • Hardware accelerated local playback with keyboard shortcuts (Space play/pause, J/L skip 10s, F fullscreen).`
            : `Local path: ${pathText}`;
    } else {
        const urlText = currentDetailsItem.url || '';
        const channel = currentDetailsItem.uploader || 'YouTube';
        summaryEl.textContent = isDetailsExpanded
            ? `Uploaded by ${channel}. Stream source: ${urlText} • Click Download above to choose MP4 resolution or MP3 audio, or switch Audio language inside Settings (⚙).`
            : `${channel}${urlText ? ` • ${urlText}` : ''}`;
    }

    if (toggleBtn) {
        toggleBtn.textContent = isDetailsExpanded ? 'Show less' : '...more';
        toggleBtn.onclick = () => {
            isDetailsExpanded = !isDetailsExpanded;
            renderDetailsCard(byId('cinema-video'));
        };
    }
}

function buildMiniStripCardMarkup(item, isLocal) {
    const title = escapeHtml(item.title || item.name || 'Media Item');
    const uploader = escapeHtml(item.uploader || item.size || 'Local Media');
    const duration = escapeHtml(item.durationStr || item.ext || (isLocal ? 'FILE' : 'LIVE'));
    const thumbUrl = !isLocal
        ? escapeHtml(item.thumbnail || (item.id ? `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg` : ''))
        : '';

    const mediaBox = thumbUrl
        ? `<img src="${thumbUrl}" alt="${title}" loading="lazy" />`
        : '<div class="watch-strip-local-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg></div>';

    return `
        <div class="watch-strip-thumb${thumbUrl ? '' : ' is-local'}">
            ${mediaBox}
            <span class="watch-mini-duration">${duration}</span>
        </div>
        <div class="watch-strip-title" title="${title}">${title}</div>
        <div class="watch-strip-sub">${uploader}</div>
    `;
}

function renderBottomStrip({ watchContext, isLocal, onSelectVideo }) {
    const wrap = byId('watch-bottom-strip');
    const titleEl = byId('watch-bottom-strip-title');
    const gridEl = byId('watch-bottom-strip-grid');
    if (!wrap || !gridEl) return;

    const pool = isLocal
        ? (watchContext?.playlistItems || [])
        : ((watchContext?.feedItems?.length > 0 ? watchContext.feedItems : watchContext?.playlistItems) || []);

    const candidates = pool.filter((item) => item && item.type !== 'playlist' && !matchesItem(item, currentDetailsItem));
    const slice = isLocal ? candidates.slice(0, 6) : candidates.slice(-6).slice(0, 6);

    if (slice.length === 0) {
        wrap.style.display = 'none';
        gridEl.innerHTML = '';
        return;
    }

    wrap.style.display = 'flex';
    if (titleEl) {
        titleEl.textContent = isLocal ? 'More Saved Videos' : 'More from this Feed';
    }

    gridEl.innerHTML = '';
    slice.forEach((item) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'watch-strip-card';
        card.innerHTML = buildMiniStripCardMarkup(item, isLocal);
        card.addEventListener('click', () => {
            onSelectVideo?.({ ...item, watchContext });
        });
        gridEl.appendChild(card);
    });
}

/**
 * Populates the borderless Watch Details card and Bottom Feed/Saved Strip.
 */
export function updateWatchDetailsAndStrip({ video, watchContext, isLocal = false, onSelectVideo }) {
    currentDetailsItem = video || null;
    currentDetailsIsLocal = isLocal;
    isDetailsExpanded = false;
    renderDetailsCard(null);
    renderBottomStrip({ watchContext, isLocal, onSelectVideo });
}

/**
 * Refreshes resolution, duration, and audio track chips once media metadata or formats arrive.
 */
export function refreshVideoMetadataChips(videoEl = null) {
    renderDetailsCard(videoEl || byId('cinema-video'));
}
