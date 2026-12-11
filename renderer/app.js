// ==========================================================================
// YT Studio Pro — Main Application Bootstrap (ES Module)
// ==========================================================================

import { state, initSettings } from './modules/state.js';
import { initNavigation } from './modules/navigation.js';
import { initSearchFeed, initFeedDownloadPicker, initAccountSwitcher, performSearch } from './modules/searchFeed.js';
import { initVideoPlayer } from './modules/videoPlayer.js';
import { initDownloadManager } from './modules/downloadManager.js';
import { initLibraryManager } from './modules/libraryManager.js';
import { initOnboardingModal } from './modules/onboardingModal.js';
import { initSettingsModal } from './modules/settingsModal.js';
import { initBrowserManager } from './modules/browser/index.js';
import { initP2PShareManager } from './modules/p2pShareManager.js';
import { initAppTheme } from './modules/theme/appThemeEngine.js';
import { initTitleBarSync } from './modules/theme/titleBarSync.js';

window.addEventListener('error', (e) => {
    console.error('[Window Error]:', e.message, e.filename, e.lineno);
});

window.addEventListener('unhandledrejection', (e) => {
    console.error('[Unhandled Rejection]:', e.reason);
});

document.addEventListener('DOMContentLoaded', async () => {
    // 0. Platform styling class
    const platform = window.electronAPI?.platform || 'darwin';
    document.body.classList.add(`platform-${platform}`);

    // 1. Initialize State & Settings
    const settings = await initSettings();
    initAppTheme(settings);
    initTitleBarSync();

    // 2. Initialize Domain Controllers (EventBus subscribers before view activation)
    const initializers = [
        initVideoPlayer,
        initDownloadManager,
        initLibraryManager,
        initSearchFeed,
        initFeedDownloadPicker,
        initAccountSwitcher,
        initBrowserManager,
        initP2PShareManager,
        initSettingsModal,
        initOnboardingModal,
        initNavigation
    ];

    for (const init of initializers) {
        try {
            init();
        } catch (err) {
            console.error(`[Bootstrap] Controller init failed (${init.name}):`, err);
        }
    }

    // 3. Auto-load Explore Trending Feed in background if onboarding is already completed
    if (state.userSettings.onboardingCompleted) {
        performSearch('trending', false);
    }
});
