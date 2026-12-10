import { escapeHtml } from '../../utils.js';

const svg = (body, filled = false) => filled
    ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`
    : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const DOWNLOAD_ICONS = {
    pause: svg('<rect x="6" y="5" width="4" height="14" rx="1"></rect><rect x="14" y="5" width="4" height="14" rx="1"></rect>', true),
    resume: svg('<polygon points="7 4 20 12 7 20 7 4"></polygon>', true),
    play: svg('<polygon points="7 4 20 12 7 20 7 4"></polygon>', true),
    cancel: svg('<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>'),
    retry: svg('<polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>'),
    folder: svg('<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>'),
    remove: svg('<polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>'),
    auth: svg('<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle>'),
    video: svg('<rect x="2" y="5" width="15" height="14" rx="2"></rect><polygon points="22 8 17 12 22 16 22 8"></polygon>'),
    playlist: svg('<line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><circle cx="3.5" cy="6" r="1"></circle><circle cx="3.5" cy="12" r="1"></circle><circle cx="3.5" cy="18" r="1"></circle>')
};

export function extractYouTubeVideoId(url) {
    if (!url || typeof url !== 'string') return '';
    try {
        const parsed = new URL(url.trim());
        const host = parsed.hostname.toLowerCase();
        if (host.endsWith('youtu.be')) return parsed.pathname.split('/')[1] || '';
        if (!host.includes('youtube.com')) return '';
        const shorts = parsed.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{6,})/);
        return parsed.searchParams.get('v') || (shorts ? shorts[1] : '');
    } catch (_) {
        return '';
    }
}

export function youtubeThumbUrl(videoId) {
    return videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg` : '';
}

export function buildActionButtons(actions) {
    return actions.map((action) => `
        <button type="button" class="dm-icon-btn${action.primary ? ' primary' : ''} dm-act-${action.id}" data-dl-action="${action.id}" title="${action.label}" aria-label="${action.label}">${DOWNLOAD_ICONS[action.id]}</button>
    `).join('');
}

export function buildRowShell(dl) {
    const fallbackIcon = dl.isPlaylist ? DOWNLOAD_ICONS.playlist : DOWNLOAD_ICONS.video;
    return `
        <div class="dm-row-main">
            <div class="dm-thumb">
                <span class="dm-thumb-fallback">${fallbackIcon}</span>
                <img class="dm-thumb-img" alt="" loading="lazy" hidden>
                <span class="dm-thumb-badge"></span>
            </div>
            <div class="dm-info">
                <div class="dm-title" title="${escapeHtml(dl.title)}">${escapeHtml(dl.title)}</div>
                <div class="dm-subtitle" hidden></div>
                <div class="dm-meta"></div>
                <div class="dm-progress" hidden><div class="dm-progress-fill"></div></div>
            </div>
            <div class="dm-row-actions"></div>
        </div>
    `;
}
