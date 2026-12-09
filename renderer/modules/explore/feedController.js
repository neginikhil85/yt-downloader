import { escapeHtml } from '../utils.js';
import { appEvents } from '../../core/eventBus.js';
import { switchView } from '../navigation.js';
import {
    feedState,
    resetFeedStateForSearch,
    normalizePlaylistResults,
    getFilteredItems,
    updateFeedHeaderControls,
    updateFeedSubtitle,
    buildWatchContext
} from './feedState.js';
import { renderSkeletons, renderVideoCards } from './cardRenderer.js';
import { openFeedDownloadPicker } from './feedDownloadPicker.js';

function renderFeedItems(items, append = false) {
    renderVideoCards(items, append, {
        onOpenPlaylist: openPlaylist,
        onDownloadVideo: openFeedDownloadPicker,
        onStreamVideo: (video) => appEvents.emit('player:stream', {
            ...video,
            watchContext: buildWatchContext(video)
        })
    });
}

function handleReturnFromPlaylist() {
    if (!feedState.playlistReturnState) return;
    const prev = feedState.playlistReturnState;
    feedState.playlistReturnState = null;
    feedState.isPlaylistView = false;
    feedState.activePlaylistTitle = '';
    feedState.activePlaylistChannel = '';
    feedState.currentQuery = prev.query;
    feedState.currentPage = prev.page;
    feedState.hasMoreVideos = prev.hasMore;
    feedState.allLoadedItems = prev.items;
    feedState.activeFilter = prev.filter || 'all';

    const exploreTitle = document.getElementById('explore-title');
    if (exploreTitle) exploreTitle.textContent = prev.title;
    updateFeedHeaderControls();
    updateFeedSubtitle();
    renderFeedItems(getFilteredItems(), false);
}

function handleFilterPillClick(nextFilter) {
    if (nextFilter === feedState.activeFilter) return;
    feedState.activeFilter = nextFilter;
    updateFeedHeaderControls();

    const filtered = getFilteredItems();
    if (
        nextFilter === 'playlist' &&
        filtered.length === 0 &&
        feedState.currentQuery &&
        !feedState.isPlaylistView &&
        !/playlist/i.test(feedState.currentQuery)
    ) {
        performSearch(`${feedState.currentQuery} playlist`, false, { preserveFilter: true });
        return;
    }

    if (filtered.length === 0) {
        const videoGrid = document.getElementById('video-grid');
        if (videoGrid) {
            videoGrid.innerHTML = `
                <div class="empty-state" style="grid-column: 1 / -1;">
                    <svg class="empty-svg" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                    <h3>No ${nextFilter === 'playlist' ? 'Playlists' : 'Videos'} in Current Results</h3>
                    <p>Try switching back to All or searching "${escapeHtml(feedState.currentQuery)} playlist"</p>
                </div>`;
        }
        return;
    }

    renderFeedItems(filtered, false);
}

function bindSearchControls() {
    const searchInput = document.getElementById('search-input');
    const btnSearchSubmit = document.getElementById('btn-search-submit');
    const btnClearSearch = document.getElementById('btn-clear-search');
    const topicChips = document.querySelectorAll('.chip');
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

    if (backBtn) backBtn.addEventListener('click', handleReturnFromPlaylist);

    filterPills.forEach((pill) => {
        pill.addEventListener('click', () => handleFilterPillClick(pill.dataset.filter || 'all'));
    });

    btnSearchSubmit?.addEventListener('click', () => performSearch(searchInput.value));
    searchInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') performSearch(searchInput.value);
    });
    searchInput?.addEventListener('input', () => {
        if (btnClearSearch) btnClearSearch.style.display = searchInput.value ? 'block' : 'none';
    });
    btnClearSearch?.addEventListener('click', () => {
        searchInput.value = '';
        btnClearSearch.style.display = 'none';
        searchInput.focus();
    });
}

function bindInfiniteScroll() {
    const explorePanel = document.getElementById('view-explore');
    const scrollSentinel = document.getElementById('scroll-sentinel');
    if (!explorePanel) return;

    explorePanel.addEventListener('scroll', () => {
        if (explorePanel.scrollTop + explorePanel.clientHeight >= explorePanel.scrollHeight - 350) {
            loadNextPage();
        }
    });

    if ('IntersectionObserver' in window && scrollSentinel) {
        const observer = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting) loadNextPage();
        }, { root: explorePanel, rootMargin: '300px' });
        observer.observe(scrollSentinel);
    }
}

export function initSearchFeed() {
    bindSearchControls();
    bindInfiniteScroll();

    appEvents.on('youtube-auth:updated', ({ status, sourceChanged, feedPersonalizationChanged }) => {
        if (!feedState.currentQuery) return;
        const shouldReloadFeed = feedPersonalizationChanged ||
            (sourceChanged && (status?.useAccountForFeed || feedState.isPlaylistView || feedState.isPersonalizedHome));
        if (shouldReloadFeed) {
            performSearch(feedState.currentQuery, false, {
                preserveFilter: true,
                keepReturnState: feedState.isPlaylistView,
                playlistTitleHint: feedState.isPlaylistView ? feedState.activePlaylistTitle : ''
            });
        }
    });
}

export function openPlaylist(playlistItem) {
    if (!playlistItem?.url) return;
    const exploreTitle = document.getElementById('explore-title');
    feedState.playlistReturnState = {
        query: feedState.currentQuery,
        page: feedState.currentPage,
        hasMore: feedState.hasMoreVideos,
        items: [...feedState.allLoadedItems],
        filter: feedState.activeFilter,
        title: exploreTitle ? exploreTitle.textContent : `Results for "${feedState.currentQuery}"`
    };
    feedState.activePlaylistChannel = playlistItem.uploader || '';
    performSearch(playlistItem.url, false, {
        keepReturnState: true,
        playlistTitleHint: playlistItem.title
    });
}

export async function performSearch(query, shouldSwitchView = true, options = {}) {
    const cleanQuery = query.trim();
    if (!cleanQuery) return;

    resetFeedStateForSearch(cleanQuery, options);

    const exploreTitle = document.getElementById('explore-title');
    const exploreSubtitle = document.getElementById('explore-subtitle');
    const videoGrid = document.getElementById('video-grid');
    const exploreLoading = document.getElementById('explore-loading');
    const infiniteLoading = document.getElementById('infinite-loading');

    if (shouldSwitchView) switchView('explore');
    if (exploreTitle) exploreTitle.textContent = options.playlistTitleHint || `Results for "${cleanQuery}"`;
    if (exploreSubtitle) exploreSubtitle.textContent = options.playlistTitleHint ? 'Loading playlist videos...' : 'Searching YouTube...';
    if (exploreLoading) exploreLoading.style.display = 'none';
    if (infiniteLoading) infiniteLoading.style.display = 'none';
    updateFeedHeaderControls();
    renderSkeletons(8);

    try {
        const response = await window.electronAPI.searchYouTube(cleanQuery, 1);

        if (!response.success || !response.results || response.results.length === 0) {
            const errTitle = response?.error ? escapeHtml(response.error) : 'No Results Found';
            const errDesc = response?.errorDetail
                ? escapeHtml(response.errorDetail)
                : 'Try searching with different keywords or paste a playlist link';
            if (exploreSubtitle) exploreSubtitle.textContent = response?.error || 'No videos or playlists found. Try different search terms.';
            if (videoGrid) {
                videoGrid.innerHTML = `
                    <div class="empty-state" style="grid-column: 1 / -1;">
                        <svg class="empty-svg" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                        <h3>${errTitle}</h3>
                        <p>${errDesc}</p>
                    </div>`;
            }
            return;
        }

        feedState.isPlaylistView = Boolean(response.isPlaylistView);
        feedState.isPersonalizedHome = Boolean(response.isPersonalizedHome);
        const normalizedResults = normalizePlaylistResults(response.results);
        feedState.allLoadedItems = normalizedResults;
        feedState.hasMoreVideos = response.hasMore !== false;

        if (feedState.isPlaylistView) {
            feedState.activePlaylistTitle = response.playlistTitle || options.playlistTitleHint || 'YouTube Playlist';
            if (exploreTitle) exploreTitle.textContent = feedState.activePlaylistTitle;
        } else if (feedState.isPersonalizedHome) {
            if (exploreTitle) exploreTitle.textContent = 'For You';
        }
        updateFeedHeaderControls();
        updateFeedSubtitle();
        renderFeedItems(getFilteredItems(), false);
    } catch (err) {
        if (exploreSubtitle) exploreSubtitle.textContent = 'Error connecting to YouTube engine.';
        if (videoGrid) {
            videoGrid.innerHTML = `
                <div class="empty-state" style="grid-column: 1 / -1;">
                    <svg class="empty-svg" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                    <h3>Connection Error</h3>
                    <p>Failed to retrieve video feed. Please try again.</p>
                </div>`;
        }
        console.error('Search failed:', err);
    } finally {
        feedState.isLoadingMore = false;
    }
}

export async function loadNextPage() {
    if (feedState.isLoadingMore || !feedState.hasMoreVideos || !feedState.currentQuery) return;

    feedState.isLoadingMore = true;
    const infiniteLoading = document.getElementById('infinite-loading');
    if (infiniteLoading) infiniteLoading.style.display = 'flex';

    const nextPage = feedState.currentPage + 1;

    try {
        const response = await window.electronAPI.searchYouTube(feedState.currentQuery, nextPage);
        if (infiniteLoading) infiniteLoading.style.display = 'none';

        if (response.success && response.results && response.results.length > 0) {
            feedState.currentPage = nextPage;
            const normalized = normalizePlaylistResults(response.results);
            feedState.allLoadedItems.push(...normalized);
            feedState.hasMoreVideos = response.hasMore !== false;
            updateFeedSubtitle();
            renderFeedItems(getFilteredItems(normalized), true);
        } else {
            feedState.hasMoreVideos = false;
            updateFeedSubtitle();
        }
    } catch (err) {
        if (infiniteLoading) infiniteLoading.style.display = 'none';
        console.error('Infinite load failed:', err);
    } finally {
        feedState.isLoadingMore = false;
    }
}

export { renderSkeletons };
