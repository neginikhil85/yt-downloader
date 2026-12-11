import { ObservableStore } from '../core/store.js';
import { appEvents } from '../core/eventBus.js';

const STORAGE_KEY = 'yt_studio_user_settings';

const DEFAULT_SETTINGS = {
    name: 'User',
    savePath: '',
    defaultQuality: '1080p',
    ytCookieSource: 'none',
    appTheme: 'obsidian',
    onboardingCompleted: false
};

export const appStore = new ObservableStore({
    userSettings: { ...DEFAULT_SETTINGS },
    currentVideoData: null,
    activeDownloadsMap: new Map()
});

// Live facade preserving backward compatibility while delegating through appStore
export const state = {
    get userSettings() {
        return appStore.getState().userSettings;
    },
    set userSettings(next) {
        appStore.setState({ userSettings: next });
    },
    get currentVideoData() {
        return appStore.getState().currentVideoData;
    },
    set currentVideoData(next) {
        appStore.setState({ currentVideoData: next });
        appEvents.emit('video:current-changed', next);
    },
    get activeDownloadsMap() {
        return appStore.getState().activeDownloadsMap;
    }
};

export function setCurrentVideo(videoData) {
    state.currentVideoData = videoData;
}

export function subscribeSettings(fn) {
    return appStore.subscribe((next, prev) => {
        if (next.userSettings !== prev.userSettings) {
            fn(next.userSettings);
        }
    });
}

export async function initSettings() {
    const defaultPath = await window.electronAPI.getDefaultSavePath();
    let merged = { ...DEFAULT_SETTINGS, savePath: defaultPath };

    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
            merged = { ...merged, ...JSON.parse(stored) };
        }
    } catch (e) {
        console.error('Failed to load settings:', e);
    }

    appStore.setState({ userSettings: merged });
    appEvents.emit('settings:updated', merged);
    return merged;
}

export function saveSettings(newSettings) {
    const merged = { ...appStore.getState().userSettings, ...newSettings };
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    } catch (e) {
        console.error('Failed to save settings:', e);
    }
    appStore.setState({ userSettings: merged });
    appEvents.emit('settings:updated', merged);
    return merged;
}
