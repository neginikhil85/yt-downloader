// ==========================================================================
// YT Studio Pro — Research Browser Theme Mode (match app vs. custom)
// ==========================================================================

import { appEvents } from '../../core/eventBus.js';
import { DEFAULT_APP_THEME } from './appThemeEngine.js';

export const BROWSER_THEME_MATCH_APP = 'match-app';
export const BROWSER_THEME_CUSTOM = 'custom';

const MODE_STORAGE_KEY = 'yt_browser_theme_mode';
const CUSTOM_THEME_STORAGE_KEY = 'yt_browser_theme';

function isKnownMode(mode) {
    return mode === BROWSER_THEME_MATCH_APP || mode === BROWSER_THEME_CUSTOM;
}

// Users who already picked a non-default browser theme keep it as their custom choice.
function migrateLegacyMode() {
    const legacyTheme = localStorage.getItem(CUSTOM_THEME_STORAGE_KEY);
    return legacyTheme && legacyTheme !== DEFAULT_APP_THEME ? BROWSER_THEME_CUSTOM : BROWSER_THEME_MATCH_APP;
}

export function loadBrowserThemeMode() {
    const stored = localStorage.getItem(MODE_STORAGE_KEY);
    if (isKnownMode(stored)) return stored;

    const migrated = migrateLegacyMode();
    localStorage.setItem(MODE_STORAGE_KEY, migrated);
    return migrated;
}

export function saveBrowserThemeMode(mode) {
    if (!isKnownMode(mode) || loadBrowserThemeMode() === mode) return;
    localStorage.setItem(MODE_STORAGE_KEY, mode);
    appEvents.emit('browser-theme:mode-changed', mode);
}

export function loadCustomBrowserTheme() {
    return localStorage.getItem(CUSTOM_THEME_STORAGE_KEY) || DEFAULT_APP_THEME;
}

export function saveCustomBrowserTheme(themeKey) {
    localStorage.setItem(CUSTOM_THEME_STORAGE_KEY, themeKey);
}
