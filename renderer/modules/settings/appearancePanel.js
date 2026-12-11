// ==========================================================================
// YT Studio Pro — Settings › Appearance (live-preview app theme picker)
// ==========================================================================

import { APP_THEMES, applyAppTheme, resolveAppThemeKey } from '../theme/appThemeEngine.js';
import {
    BROWSER_THEME_CUSTOM,
    BROWSER_THEME_MATCH_APP,
    loadBrowserThemeMode,
    saveBrowserThemeMode
} from '../theme/browserThemeMode.js';
import { buildAppThemeCardMarkup } from './appThemeCard.js';

export function createAppearancePanel({ grid, filterPills, browserSyncToggle }) {
    let savedThemeKey = resolveAppThemeKey();
    let selectedThemeKey = savedThemeKey;
    let categoryFilter = 'all';

    function filterThemes() {
        if (categoryFilter === 'all') return APP_THEMES;
        return APP_THEMES.filter((theme) => theme.category === categoryFilter);
    }

    function render() {
        if (!grid) return;
        grid.innerHTML = filterThemes()
            .map((theme) => buildAppThemeCardMarkup(theme, theme.key === selectedThemeKey))
            .join('');
    }

    function previewTheme(themeKey) {
        selectedThemeKey = applyAppTheme(themeKey);
        render();
    }

    function setCategoryFilter(category) {
        categoryFilter = category || 'all';
        filterPills.forEach((pill) => {
            pill.classList.toggle('active', pill.dataset.appThemeCat === categoryFilter);
        });
        render();
    }

    grid?.addEventListener('click', (event) => {
        const card = event.target.closest('[data-app-theme-key]');
        if (card) previewTheme(card.dataset.appThemeKey);
    });

    filterPills.forEach((pill) => {
        pill.addEventListener('click', () => setCategoryFilter(pill.dataset.appThemeCat));
    });

    return {
        open(currentThemeKey) {
            savedThemeKey = resolveAppThemeKey(currentThemeKey);
            selectedThemeKey = savedThemeKey;
            if (browserSyncToggle) {
                browserSyncToggle.checked = loadBrowserThemeMode() === BROWSER_THEME_MATCH_APP;
            }
            setCategoryFilter('all');
        },
        revertPreview() {
            applyAppTheme(savedThemeKey);
        },
        getSelectedTheme() {
            return selectedThemeKey;
        },
        commit() {
            savedThemeKey = selectedThemeKey;
            if (browserSyncToggle) {
                saveBrowserThemeMode(browserSyncToggle.checked ? BROWSER_THEME_MATCH_APP : BROWSER_THEME_CUSTOM);
            }
        }
    };
}
