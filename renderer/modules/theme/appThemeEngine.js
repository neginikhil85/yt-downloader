// ==========================================================================
// YT Studio Pro — App-wide Theme Engine (<html data-app-theme>)
// ==========================================================================

import { appEvents } from '../../core/eventBus.js';
import { BROWSER_THEMES } from '../../data/browserThemes.js';

export const DEFAULT_APP_THEME = 'obsidian';
export const APP_THEMES = BROWSER_THEMES;

const THEME_ATTRIBUTE = 'data-app-theme';
const KNOWN_THEME_KEYS = new Set(APP_THEMES.map((theme) => theme.key));

export function resolveAppThemeKey(themeKey) {
    return KNOWN_THEME_KEYS.has(themeKey) ? themeKey : DEFAULT_APP_THEME;
}

export function getActiveAppTheme() {
    return resolveAppThemeKey(document.documentElement.getAttribute(THEME_ATTRIBUTE));
}

export function findAppTheme(themeKey) {
    const key = resolveAppThemeKey(themeKey);
    return APP_THEMES.find((theme) => theme.key === key);
}

export function applyAppTheme(themeKey) {
    const nextKey = resolveAppThemeKey(themeKey);
    const root = document.documentElement;
    if (root.getAttribute(THEME_ATTRIBUTE) === nextKey) return nextKey;

    root.setAttribute(THEME_ATTRIBUTE, nextKey);
    appEvents.emit('app-theme:changed', nextKey);
    return nextKey;
}

export function initAppTheme(settings) {
    return applyAppTheme(settings?.appTheme);
}
