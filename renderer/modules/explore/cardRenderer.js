import { escapeHtml, buildChannelAvatarMeta, MEMBERS_STAR_SVG } from '../utils.js';

const VERIFIED_ICON_SVG = '<svg class="yt-verified-icon" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm-1.4 14.3l-3.7-3.7 1.4-1.4 2.3 2.3 5.1-5.1 1.4 1.4-6.5 6.5z"/></svg>';
const PLAYLIST_BADGE_ICON_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>';
const PLAY_PILL_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>';
const DOWNLOAD_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>';
const COPY_ICON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
const CHECK_ICON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';

/**
 * Renders animated shimmer skeleton cards while fetching results.
 */
export function renderSkeletons(count = 8) {
    const videoGrid = document.getElementById('video-grid');
    if (!videoGrid) return;
    videoGrid.innerHTML = '';
    for (let i = 0; i < count; i++) {
        const skeleton = document.createElement('div');
        skeleton.className = 'skeleton-card';
        skeleton.innerHTML = `
            <div class="skeleton-thumb"></div>
            <div class="skeleton-details">
                <div class="skeleton-row">
                    <div class="skeleton-avatar"></div>
                    <div style="flex: 1; display: flex; flex-direction: column; gap: 7px; padding-top: 2px;">
                        <div class="skeleton-line w-full"></div>
                        <div class="skeleton-line w-80"></div>
                        <div class="skeleton-line w-40" style="margin-top: 2px;"></div>
                    </div>
                </div>
            </div>
        `;
        videoGrid.appendChild(skeleton);
    }
}

function bindPrimaryCardTrigger(card, onPrimaryClick) {
    ['.thumb-box', '.yt-channel-avatar', '.yt-card-meta-col'].forEach((selector) => {
        const el = card.querySelector(selector);
        if (el) el.addEventListener('click', onPrimaryClick);
    });
}

function buildThumbnailMarkup({ video, isPlaylist, safeTitle, thumbUrl, badgeText }) {
    if (isPlaylist) {
        return `
            <div class="playlist-thumb-shell">
                <div class="playlist-stack-top" aria-hidden="true"></div>
                <div class="playlist-stack-mid" aria-hidden="true"></div>
                <div class="thumb-box">
                    <img class="thumb-img" src="${escapeHtml(thumbUrl)}" alt="${safeTitle}" loading="lazy" />
                    <span class="duration-badge">${PLAYLIST_BADGE_ICON_SVG} ${badgeText}</span>
                </div>
            </div>
        `;
    }

    const membersBadgeHtml = video.isMembersOnly
        ? `<span class="members-badge">${MEMBERS_STAR_SVG} Members only</span>`
        : '';

    return `
        <div class="thumb-box">
            <img class="thumb-img" src="${escapeHtml(thumbUrl)}" alt="${safeTitle}" loading="lazy" />
            ${membersBadgeHtml}
            <div class="thumb-play-overlay" aria-hidden="true">
                <div class="thumb-play-pill">${PLAY_PILL_SVG}</div>
            </div>
            <span class="duration-badge">${badgeText}</span>
        </div>
    `;
}

function buildSublineMarkup(video, isPlaylist) {
    if (isPlaylist) return '<div class="playlist-view-link">View full playlist</div>';
    if (video.isMembersOnly) {
        const extra = (video.views && video.views !== 'N/A' && video.views !== 'Members only')
            ? ` • ${escapeHtml(video.views)}`
            : '';
        return `<div class="yt-card-subline"><span class="yt-members-pill">${MEMBERS_STAR_SVG} Members only</span>${extra}</div>`;
    }
    if (video.views && video.views !== 'N/A') {
        return `<div class="yt-card-subline">${escapeHtml(video.views)}</div>`;
    }
    return '';
}

function bindCopyButton(card, url) {
    const copyBtn = card.querySelector('.btn-card-copy');
    if (!copyBtn) return;
    copyBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
            await navigator.clipboard.writeText(url);
            copyBtn.innerHTML = CHECK_ICON_SVG;
            copyBtn.classList.add('copied');
            setTimeout(() => {
                copyBtn.innerHTML = COPY_ICON_SVG;
                copyBtn.classList.remove('copied');
            }, 1500);
        } catch (_) {}
    });
}

/**
 * Renders YouTube Premium borderless video and playlist cards into `#video-grid`.
 */
export function renderVideoCards(videos, append = false, handlers = {}) {
    const videoGrid = document.getElementById('video-grid');
    if (!videoGrid) return;
    if (!append) videoGrid.innerHTML = '';

    const { onOpenPlaylist, onStreamVideo, onDownloadVideo } = handlers;

    videos.forEach((video) => {
        const isPlaylist = video.type === 'playlist';
        const card = document.createElement('div');
        card.className = `video-card${isPlaylist ? ' playlist-card' : ''}`;

        const thumbUrl = video.thumbnail || (video.id && !isPlaylist ? `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg` : '');
        const badgeText = escapeHtml(isPlaylist ? (video.videoCountText || video.durationStr || 'Playlist') : (video.durationStr || 'LIVE'));
        const safeTitle = escapeHtml(video.title);
        const safeUploader = escapeHtml(video.uploader || 'YouTube');
        const safeUrl = escapeHtml(video.url);
        const avatar = buildChannelAvatarMeta(video.uploader);

        const thumbHtml = buildThumbnailMarkup({ video, isPlaylist, safeTitle, thumbUrl, badgeText });
        const sublineHtml = buildSublineMarkup(video, isPlaylist);
        const actionBtnHtml = isPlaylist
            ? `<button class="yt-card-action-btn btn-card-copy" data-url="${safeUrl}" title="Copy playlist URL" aria-label="Copy playlist URL">${COPY_ICON_SVG}</button>`
            : `<button class="yt-card-action-btn btn-card-download" data-url="${safeUrl}" title="Download video" aria-label="Download video">${DOWNLOAD_ICON_SVG}</button>`;

        card.innerHTML = `
            ${thumbHtml}
            <div class="yt-card-row">
                <div class="yt-channel-avatar" style="background: ${avatar.bg};" title="${safeUploader}">${avatar.initial}</div>
                <div class="yt-card-meta-col">
                    <h3 class="card-title" title="${safeTitle}">${safeTitle}</h3>
                    <div class="yt-card-channel-line">
                        <span class="yt-channel-name">${safeUploader}</span>
                        ${VERIFIED_ICON_SVG}
                    </div>
                    ${sublineHtml}
                </div>
                ${actionBtnHtml}
            </div>
        `;

        if (isPlaylist) {
            bindPrimaryCardTrigger(card, () => onOpenPlaylist?.(video));
            bindCopyButton(card, video.url);
        } else {
            bindPrimaryCardTrigger(card, () => onStreamVideo?.(video));
            const dlBtn = card.querySelector('.btn-card-download');
            if (dlBtn) {
                dlBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    onDownloadVideo?.(video);
                });
            }
        }

        videoGrid.appendChild(card);
    });
}
