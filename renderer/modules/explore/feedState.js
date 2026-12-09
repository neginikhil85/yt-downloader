import { getCachedYouTubeAuthStatus, getActiveAccountDisplayLabel } from './account/accountSwitcher.js';

export const feedState = {
    currentQuery: '',
    currentPage: 1,
    isLoadingMore: false,
    hasMoreVideos: true,
    allLoadedItems: [],
    activeFilter: 'all',
    isPlaylistView: false,
    isPersonalizedHome: false,
    activePlaylistTitle: '',
    activePlaylistChannel: '',
    playlistReturnState: null
};

export function resetFeedStateForSearch(cleanQuery, options = {}) {
    if (!options.keepReturnState) {
        feedState.playlistReturnState = null;
        feedState.activePlaylistChannel = '';
    }
    if (!options.preserveFilter) {
        feedState.activeFilter = 'all';
    }
    feedState.currentQuery = cleanQuery;
    feedState.currentPage = 1;
    feedState.hasMoreVideos = true;
    feedState.isLoadingMore = true;
    feedState.allLoadedItems = [];
    feedState.isPlaylistView = false;
    feedState.isPersonalizedHome = false;
    feedState.activePlaylistTitle = options.playlistTitleHint || '';
}

export function normalizePlaylistResults(results = []) {
    if (!feedState.activePlaylistChannel) return results;
    return results.map((r) => (
        r.uploader === 'YouTube Creator' ? { ...r, uploader: feedState.activePlaylistChannel } : r
    ));
}

export function getFilteredItems(items = feedState.allLoadedItems) {
    if (feedState.isPlaylistView || feedState.activeFilter === 'all') return items;
    return items.filter((item) => {
        const itemType = item.type === 'playlist' ? 'playlist' : 'video';
        return itemType === feedState.activeFilter;
    });
}

export function updateFeedHeaderControls() {
    const backBtn = document.getElementById('explore-back-btn');
    const filterPillsWrap = document.getElementById('explore-filter-pills');
    if (backBtn) {
        backBtn.style.display = feedState.isPlaylistView && feedState.playlistReturnState ? 'inline-flex' : 'none';
    }
    if (filterPillsWrap) {
        filterPillsWrap.style.display = feedState.isPlaylistView ? 'none' : 'inline-flex';
        filterPillsWrap.querySelectorAll('.feed-filter-pill').forEach((pill) => {
            pill.classList.toggle('active', pill.dataset.filter === feedState.activeFilter);
        });
    }
}

export function updateFeedSubtitle() {
    const exploreSubtitle = document.getElementById('explore-subtitle');
    if (!exploreSubtitle) return;
    if (feedState.isPlaylistView) {
        exploreSubtitle.textContent = `${feedState.allLoadedItems.length} videos in playlist${feedState.hasMoreVideos ? ' (scroll for more)' : ''}`;
        return;
    }
    const videoCount = feedState.allLoadedItems.filter((i) => i.type !== 'playlist').length;
    const playlistCount = feedState.allLoadedItems.filter((i) => i.type === 'playlist').length;
    const parts = [];
    if (videoCount > 0) parts.push(`${videoCount} video${videoCount === 1 ? '' : 's'}`);
    if (playlistCount > 0) parts.push(`${playlistCount} playlist${playlistCount === 1 ? '' : 's'}`);
    const summary = parts.length > 0 ? parts.join(' • ') : '0 results';

    if (feedState.isPersonalizedHome) {
        const authStatus = getCachedYouTubeAuthStatus();
        exploreSubtitle.textContent = `Personalized feed (${getActiveAccountDisplayLabel(authStatus)}) • ${summary}`;
        return;
    }
    exploreSubtitle.textContent = `Showing ${summary} for "${feedState.currentQuery}"`;
}

/**
 * Captures current playlist/feed items so opening a video populates Watch Sidebar.
 */
export function buildWatchContext(video) {
    if (feedState.isPlaylistView) {
        return {
            playlistTitle: feedState.activePlaylistTitle || 'YouTube Playlist',
            playlistChannel: feedState.activePlaylistChannel || video?.uploader || '',
            playlistItems: feedState.allLoadedItems.filter((item) => item.type !== 'playlist'),
            feedItems: feedState.playlistReturnState?.items || []
        };
    }
    return {
        playlistTitle: '',
        playlistChannel: '',
        playlistItems: [],
        feedItems: feedState.allLoadedItems.filter((item) => item.type !== 'playlist')
    };
}
