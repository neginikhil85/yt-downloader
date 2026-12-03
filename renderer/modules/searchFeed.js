import { escapeHtml } from './utils.js';
import { appEvents } from '../core/eventBus.js';
import { state } from './state.js';
import { switchView } from './navigation.js';

let currentQuery = '';
let currentPage = 1;
let isLoadingMore = false;
let hasMoreVideos = true;
let totalVideosLoaded = 0;
let allLoadedItems = [];
let activeFilter = 'all';
let isPlaylistView = false;
let activePlaylistChannel = '';
let playlistReturnState = null;

function updateFeedHeaderControls() {
    const backBtn = document.getElementById('explore-back-btn');
    const filterPillsWrap = document.getElementById('explore-filter-pills');
    if (backBtn) {
        backBtn.style.display = isPlaylistView && playlistReturnState ? 'inline-flex' : 'none';
    }
    if (filterPillsWrap) {
        filterPillsWrap.style.display = isPlaylistView ? 'none' : 'inline-flex';
        filterPillsWrap.querySelectorAll('.feed-filter-pill').forEach((pill) => {
            pill.classList.toggle('active', pill.dataset.filter === activeFilter);
        });
    }
}

function getFilteredItems(items = allLoadedItems) {
    if (isPlaylistView || activeFilter === 'all') return items;
    return items.filter((item) => {
        const itemType = item.type === 'playlist' ? 'playlist' : 'video';
        return itemType === activeFilter;
    });
}

function updateFeedSubtitle() {
    const exploreSubtitle = document.getElementById('explore-subtitle');
    if (!exploreSubtitle) return;
    if (isPlaylistView) {
        exploreSubtitle.textContent = `${allLoadedItems.length} videos in playlist${hasMoreVideos ? ' (scroll for more)' : ''}`;
        return;
    }
    const videoCount = allLoadedItems.filter((i) => i.type !== 'playlist').length;
    const playlistCount = allLoadedItems.filter((i) => i.type === 'playlist').length;
    const parts = [];
    if (videoCount > 0) parts.push(`${videoCount} video${videoCount === 1 ? '' : 's'}`);
    if (playlistCount > 0) parts.push(`${playlistCount} playlist${playlistCount === 1 ? '' : 's'}`);
    const summary = parts.length > 0 ? parts.join(' • ') : '0 results';
    exploreSubtitle.textContent = `Showing ${summary} for "${currentQuery}"`;
}

export function initSearchFeed() {
    const searchInput = document.getElementById('search-input');
    const btnSearchSubmit = document.getElementById('btn-search-submit');
    const btnClearSearch = document.getElementById('btn-clear-search');
    const topicChips = document.querySelectorAll('.chip');
    const explorePanel = document.getElementById('view-explore');
    const scrollSentinel = document.getElementById('scroll-sentinel');
    const backBtn = document.getElementById('explore-back-btn');
    const filterPills = document.querySelectorAll('.feed-filter-pill');

    topicChips.forEach((chip) => {
        chip.addEventListener('click', () => {
            topicChips.forEach((c) => c.classList.remove('active'));
            chip.classList.add('active');
            const topic = chip.dataset.topic;
            performSearch(topic === 'all' ? 'trending' : topic);
        });
    });

    if (backBtn) {
        backBtn.addEventListener('click', () => {
            if (!playlistReturnState) return;
            const prev = playlistReturnState;
            playlistReturnState = null;
            isPlaylistView = false;
            activePlaylistChannel = '';
            currentQuery = prev.query;
            currentPage = prev.page;
            hasMoreVideos = prev.hasMore;
            allLoadedItems = prev.items;
            totalVideosLoaded = prev.items.length;
            activeFilter = prev.filter || 'all';

            const exploreTitle = document.getElementById('explore-title');
            if (exploreTitle) exploreTitle.textContent = prev.title;
            updateFeedHeaderControls();
            updateFeedSubtitle();
            renderVideoCards(getFilteredItems(), false);
        });
    }

    filterPills.forEach((pill) => {
        pill.addEventListener('click', () => {
            const nextFilter = pill.dataset.filter || 'all';
            if (nextFilter === activeFilter) return;
            activeFilter = nextFilter;
            updateFeedHeaderControls();

            const filtered = getFilteredItems();
            if (
                nextFilter === 'playlist' &&
                filtered.length === 0 &&
                currentQuery &&
                !isPlaylistView &&
                !/playlist/i.test(currentQuery)
            ) {
                performSearch(`${currentQuery} playlist`, false, { preserveFilter: true });
                return;
            }

            if (filtered.length === 0) {
                const videoGrid = document.getElementById('video-grid');
                if (videoGrid) {
                    videoGrid.innerHTML = `
                        <div class="empty-state" style="grid-column: 1 / -1;">
                            <svg class="empty-svg" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <h3>No ${nextFilter === 'playlist' ? 'Playlists' : 'Videos'} in Current Results</h3>
                            <p>Try switching back to All or searching "${escapeHtml(currentQuery)} playlist"</p>
                        </div>`;
                }
            } else {
                renderVideoCards(filtered, false);
            }
        });
    });

    btnSearchSubmit.addEventListener('click', () => {
        performSearch(searchInput.value);
    });

    searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            performSearch(searchInput.value);
        }
    });

    searchInput.addEventListener('input', () => {
        btnClearSearch.style.display = searchInput.value ? 'block' : 'none';
    });

    btnClearSearch.addEventListener('click', () => {
        searchInput.value = '';
        btnClearSearch.style.display = 'none';
        searchInput.focus();
    });

    // 1. Scroll listener on view-explore panel
    explorePanel.addEventListener('scroll', () => {
        if (explorePanel.scrollTop + explorePanel.clientHeight >= explorePanel.scrollHeight - 350) {
            loadNextPage();
        }
    });

    // 2. IntersectionObserver on scroll-sentinel for instant trigger
    if ('IntersectionObserver' in window && scrollSentinel) {
        const observer = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting) {
                loadNextPage();
            }
        }, { root: explorePanel, rootMargin: '300px' });
        observer.observe(scrollSentinel);
    }
}

/**
 * Renders modern animated shimmer skeleton cards while fetching from YouTube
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

function openPlaylist(playlistItem) {
    if (!playlistItem?.url) return;
    const exploreTitle = document.getElementById('explore-title');
    playlistReturnState = {
        query: currentQuery,
        page: currentPage,
        hasMore: hasMoreVideos,
        items: [...allLoadedItems],
        filter: activeFilter,
        title: exploreTitle ? exploreTitle.textContent : `Results for "${currentQuery}"`
    };
    activePlaylistChannel = playlistItem.uploader || '';
    performSearch(playlistItem.url, false, {
        keepReturnState: true,
        playlistTitleHint: playlistItem.title
    });
}

export async function performSearch(query, shouldSwitchView = true, options = {}) {
    const cleanQuery = query.trim();
    if (!cleanQuery) return;

    if (!options.keepReturnState) {
        playlistReturnState = null;
        activePlaylistChannel = '';
    }
    if (!options.preserveFilter) {
        activeFilter = 'all';
    }

    currentQuery = cleanQuery;
    currentPage = 1;
    hasMoreVideos = true;
    isLoadingMore = true; // Lock pagination until initial search finishes
    totalVideosLoaded = 0;
    allLoadedItems = [];
    isPlaylistView = false;

    const exploreTitle = document.getElementById('explore-title');
    const exploreSubtitle = document.getElementById('explore-subtitle');
    const videoGrid = document.getElementById('video-grid');
    const exploreLoading = document.getElementById('explore-loading');
    const infiniteLoading = document.getElementById('infinite-loading');

    if (shouldSwitchView) {
        switchView('explore');
    }
    exploreTitle.textContent = options.playlistTitleHint || `Results for "${cleanQuery}"`;
    exploreSubtitle.textContent = options.playlistTitleHint ? 'Loading playlist videos...' : 'Searching YouTube...';
    if (exploreLoading) exploreLoading.style.display = 'none';
    if (infiniteLoading) infiniteLoading.style.display = 'none';
    updateFeedHeaderControls();

    // Render Shimmer Skeleton Grid immediately
    renderSkeletons(8);

    try {
        const response = await window.electronAPI.searchYouTube(cleanQuery, 1);

        if (!response.success || !response.results || response.results.length === 0) {
            const errTitle = response?.error ? escapeHtml(response.error) : 'No Results Found';
            const errDesc = response?.errorDetail
                ? escapeHtml(response.errorDetail)
                : 'Try searching with different keywords or paste a playlist link';
            exploreSubtitle.textContent = response?.error || 'No videos or playlists found. Try different search terms.';
            videoGrid.innerHTML = `
                <div class="empty-state" style="grid-column: 1 / -1;">
                    <svg class="empty-svg" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                    <h3>${errTitle}</h3>
                    <p>${errDesc}</p>
                </div>`;
            return;
        }

        isPlaylistView = Boolean(response.isPlaylistView);
        const normalizedResults = activePlaylistChannel
            ? response.results.map((r) => (
                r.uploader === 'YouTube Creator' ? { ...r, uploader: activePlaylistChannel } : r
            ))
            : response.results;

        allLoadedItems = normalizedResults;
        totalVideosLoaded = normalizedResults.length;
        hasMoreVideos = response.hasMore !== false;

        if (isPlaylistView) {
            exploreTitle.textContent = response.playlistTitle || options.playlistTitleHint || 'YouTube Playlist';
        }
        updateFeedHeaderControls();
        updateFeedSubtitle();
        renderVideoCards(getFilteredItems(), false);
    } catch (err) {
        exploreSubtitle.textContent = 'Error connecting to YouTube engine.';
        videoGrid.innerHTML = `
            <div class="empty-state" style="grid-column: 1 / -1;">
                <svg class="empty-svg" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                <h3>Connection Error</h3>
                <p>Failed to retrieve video feed. Please try again.</p>
            </div>`;
        console.error('Search failed:', err);
    } finally {
        isLoadingMore = false;
    }
}

async function loadNextPage() {
    if (isLoadingMore || !hasMoreVideos || !currentQuery) return;

    isLoadingMore = true;
    const infiniteLoading = document.getElementById('infinite-loading');
    if (infiniteLoading) infiniteLoading.style.display = 'flex';

    const nextPage = currentPage + 1;

    try {
        const response = await window.electronAPI.searchYouTube(currentQuery, nextPage);
        if (infiniteLoading) infiniteLoading.style.display = 'none';

        if (response.success && response.results && response.results.length > 0) {
            currentPage = nextPage;
            const normalized = activePlaylistChannel
                ? response.results.map((r) => (
                    r.uploader === 'YouTube Creator' ? { ...r, uploader: activePlaylistChannel } : r
                ))
                : response.results;
            allLoadedItems = [...allLoadedItems, ...normalized];
            totalVideosLoaded = allLoadedItems.length;
            hasMoreVideos = response.hasMore !== false;
            updateFeedSubtitle();
            const toAppend = getFilteredItems(normalized);
            if (toAppend.length > 0) renderVideoCards(toAppend, true);
        } else {
            hasMoreVideos = false;
            updateFeedSubtitle();
        }
    } catch (err) {
        if (infiniteLoading) infiniteLoading.style.display = 'none';
        console.error('Failed to load next page:', err);
    } finally {
        isLoadingMore = false;
    }
}

const CHANNEL_AVATAR_PALETTE = [
    '#0f766e',
    '#1d4ed8',
    '#be123c',
    '#b45309',
    '#6d28d9',
    '#047857',
    '#4338ca',
    '#9f1239'
];

const VERIFIED_ICON_SVG = '<svg class="yt-verified-icon" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm-1.4 14.3l-3.7-3.7 1.4-1.4 2.3 2.3 5.1-5.1 1.4 1.4-6.5 6.5z"/></svg>';
const MEMBERS_STAR_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const PLAYLIST_BADGE_ICON_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>';
const PLAY_PILL_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>';
const DOWNLOAD_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>';
const COPY_ICON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
const CHECK_ICON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';

/**
 * Derive a deterministic avatar initial and surface color from a channel name.
 */
function buildChannelAvatarMeta(uploader) {
    const clean = (uploader || '').trim();
    const firstChar = clean ? clean.charAt(0).toUpperCase() : 'Y';
    let hash = 0;
    for (let i = 0; i < clean.length; i++) {
        hash = ((hash << 5) - hash) + clean.charCodeAt(i);
        hash |= 0;
    }
    const bg = CHANNEL_AVATAR_PALETTE[Math.abs(hash) % CHANNEL_AVATAR_PALETTE.length];
    return { initial: escapeHtml(firstChar), bg };
}

/**
 * Bind click handlers on primary card surface elements (thumbnail, avatar, metadata)
 * while letting the trailing circular action button handle its own click.
 */
function bindPrimaryCardTrigger(card, onPrimaryClick) {
    ['.thumb-box', '.yt-channel-avatar', '.yt-card-meta-col'].forEach((selector) => {
        const el = card.querySelector(selector);
        if (el) el.addEventListener('click', onPrimaryClick);
    });
}

export function renderVideoCards(videos, append = false) {
    const videoGrid = document.getElementById('video-grid');
    if (!append) {
        videoGrid.innerHTML = '';
    }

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

        const membersBadgeHtml = (!isPlaylist && video.isMembersOnly)
            ? `<span class="members-badge">${MEMBERS_STAR_SVG} Members only</span>`
            : '';

        const thumbHtml = isPlaylist
            ? `
                <div class="playlist-thumb-shell">
                    <div class="playlist-stack-top" aria-hidden="true"></div>
                    <div class="playlist-stack-mid" aria-hidden="true"></div>
                    <div class="thumb-box">
                        <img class="thumb-img" src="${escapeHtml(thumbUrl)}" alt="${safeTitle}" loading="lazy" />
                        <span class="duration-badge">${PLAYLIST_BADGE_ICON_SVG} ${badgeText}</span>
                    </div>
                </div>
            `
            : `
                <div class="thumb-box">
                    <img class="thumb-img" src="${escapeHtml(thumbUrl)}" alt="${safeTitle}" loading="lazy" />
                    ${membersBadgeHtml}
                    <div class="thumb-play-overlay" aria-hidden="true">
                        <div class="thumb-play-pill">${PLAY_PILL_SVG}</div>
                    </div>
                    <span class="duration-badge">${badgeText}</span>
                </div>
            `;

        let sublineHtml = '';
        if (isPlaylist) {
            sublineHtml = '<div class="playlist-view-link">View full playlist</div>';
        } else if (video.isMembersOnly) {
            const extra = (video.views && video.views !== 'N/A' && video.views !== 'Members only')
                ? ` • ${escapeHtml(video.views)}`
                : '';
            sublineHtml = `<div class="yt-card-subline"><span class="yt-members-pill">${MEMBERS_STAR_SVG} Members only</span>${extra}</div>`;
        } else if (video.views && video.views !== 'N/A') {
            sublineHtml = `<div class="yt-card-subline">${escapeHtml(video.views)}</div>`;
        }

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
            bindPrimaryCardTrigger(card, () => openPlaylist(video));
            const copyBtn = card.querySelector('.btn-card-copy');
            if (copyBtn) {
                copyBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    try {
                        await navigator.clipboard.writeText(video.url);
                        copyBtn.innerHTML = CHECK_ICON_SVG;
                        copyBtn.classList.add('copied');
                        setTimeout(() => {
                            copyBtn.innerHTML = COPY_ICON_SVG;
                            copyBtn.classList.remove('copied');
                        }, 1500);
                    } catch (_) {}
                });
            }
        } else {
            bindPrimaryCardTrigger(card, () => appEvents.emit('player:stream', video));
            const dlBtn = card.querySelector('.btn-card-download');
            if (dlBtn) {
                dlBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    openFeedDownloadPicker(video);
                });
            }
        }

        videoGrid.appendChild(card);
    });
}

// ======================================================================
// Feed Download Resolution Picker Modal
// ======================================================================

let feedDlPickerState = { videoUrl: '', videoTitle: '', selectedQuality: '' };

export function initFeedDownloadPicker() {
    const modal = document.getElementById('feed-dl-picker-modal');
    const btnClose = document.getElementById('btn-close-feed-dl-picker');
    const btnCancel = document.getElementById('btn-feed-dl-picker-cancel');
    const btnStart = document.getElementById('btn-feed-dl-picker-start');

    if (!modal) return;

    const closeModal = () => { modal.style.display = 'none'; };

    if (btnClose) btnClose.addEventListener('click', closeModal);
    if (btnCancel) btnCancel.addEventListener('click', closeModal);

    // Click overlay to close
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    if (btnStart) {
        btnStart.addEventListener('click', () => {
            if (!feedDlPickerState.selectedQuality || !feedDlPickerState.videoUrl) return;
            closeModal();
            appEvents.emit('download:start', {
                url: feedDlPickerState.videoUrl,
                title: feedDlPickerState.videoTitle,
                formatPreset: feedDlPickerState.selectedQuality
            });
        });
    }
}

async function openFeedDownloadPicker(video) {
    const modal = document.getElementById('feed-dl-picker-modal');
    const titleEl = document.getElementById('feed-dl-picker-video-title');
    const loadingEl = document.getElementById('feed-dl-picker-loading');
    const errorEl = document.getElementById('feed-dl-picker-error');
    const optionsEl = document.getElementById('feed-dl-picker-options');
    const btnStart = document.getElementById('btn-feed-dl-picker-start');

    if (!modal) return;

    // Reset state
    feedDlPickerState = { videoUrl: video.url, videoTitle: video.title, selectedQuality: '' };
    if (titleEl) titleEl.textContent = video.title;
    if (loadingEl) loadingEl.style.display = 'flex';
    if (errorEl) { errorEl.style.display = 'none'; errorEl.innerHTML = ''; }
    if (optionsEl) { optionsEl.style.display = 'none'; optionsEl.innerHTML = ''; }
    if (btnStart) { btnStart.disabled = true; }

    modal.style.display = 'flex';

    // Fetch available formats
    try {
        const res = await window.electronAPI.getVideoFormats(video.url);
        if (loadingEl) loadingEl.style.display = 'none';

        if (res && !res.success && res.error && res.errorCode && res.errorCode !== 'GENERIC') {
            if (errorEl) {
                errorEl.innerHTML = `<strong>${escapeHtml(res.error)}</strong><br>${escapeHtml(res.errorDetail || '')}`;
                errorEl.style.display = 'block';
            }
            return;
        }

        if (res && res.resolutions && res.resolutions.length > 0) {
            renderPickerOptions(res.resolutions);
        } else {
            // Fallback: offer standard preset options
            renderPickerOptions([
                { height: 1080, quality: '1080p', label: '1080p Full HD', sizeStr: '' },
                { height: 720, quality: '720p', label: '720p HD', sizeStr: '' },
                { height: 480, quality: '480p', label: '480p SD', sizeStr: '' },
                { height: 360, quality: '360p', label: '360p', sizeStr: '' },
                { height: 0, quality: 'MP3', label: 'Audio MP3', sizeStr: '' }
            ]);
        }
    } catch (err) {
        if (loadingEl) loadingEl.style.display = 'none';
        console.warn('Format fetch notice:', err);
        // Fallback presets on error
        renderPickerOptions([
            { height: 1080, quality: '1080p', label: '1080p Full HD', sizeStr: '' },
            { height: 720, quality: '720p', label: '720p HD', sizeStr: '' },
            { height: 480, quality: '480p', label: '480p SD', sizeStr: '' },
            { height: 360, quality: '360p', label: '360p', sizeStr: '' },
            { height: 0, quality: 'MP3', label: 'Audio MP3', sizeStr: '' }
        ]);
    }
}

function renderPickerOptions(resolutions) {
    const optionsEl = document.getElementById('feed-dl-picker-options');
    const btnStart = document.getElementById('btn-feed-dl-picker-start');
    if (!optionsEl) return;

    optionsEl.innerHTML = '';
    optionsEl.style.display = 'flex';

    // Default selection = highest available quality (first video resolution, which is sorted descending)
    const topVideoRes = resolutions.find(r => r.height > 0);
    const defaultQuality = topVideoRes ? topVideoRes.quality : resolutions[0]?.quality || '1080p';

    resolutions.forEach((r) => {
        const btn = document.createElement('button');
        btn.className = 'feed-dl-option';
        btn.type = 'button';

        const sizeLabel = r.sizeStr ? r.sizeStr : '';
        btn.innerHTML = `
            <span class="feed-dl-radio"></span>
            <span class="feed-dl-label">${r.label}</span>
            ${sizeLabel ? `<span class="feed-dl-size">${sizeLabel}</span>` : ''}
        `;

        // Pre-select the highest quality (default)
        if (r.quality === defaultQuality) {
            btn.classList.add('selected');
            feedDlPickerState.selectedQuality = r.quality;
            if (btnStart) btnStart.disabled = false;
        }

        btn.addEventListener('click', () => {
            // Deselect all, select this
            optionsEl.querySelectorAll('.feed-dl-option').forEach(o => o.classList.remove('selected'));
            btn.classList.add('selected');
            feedDlPickerState.selectedQuality = r.quality;
            if (btnStart) btnStart.disabled = false;
        });

        optionsEl.appendChild(btn);
    });
}
