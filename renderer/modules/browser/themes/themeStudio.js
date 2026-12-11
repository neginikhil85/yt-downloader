// ==========================================================================
// YT Studio Pro — Browser Theme Studio & Real-Time Engine
// ==========================================================================

import { BROWSER_THEMES } from '../../../data/browserThemes.js';
import { appEvents } from '../../../core/eventBus.js';
import { findAppTheme, getActiveAppTheme } from '../../theme/appThemeEngine.js';
import {
    BROWSER_THEME_CUSTOM,
    BROWSER_THEME_MATCH_APP,
    loadBrowserThemeMode,
    loadCustomBrowserTheme,
    saveBrowserThemeMode,
    saveCustomBrowserTheme
} from '../../theme/browserThemeMode.js';
import { buildBrowserThemeCard, buildMatchAppThemeCard } from './browserThemeCard.js';

export class ThemeStudio {
    constructor({ browserPanel, extThemesGrid, themeCatPills }) {
        this.browserPanel = browserPanel;
        this.extThemesGrid = extThemesGrid;
        this.themeCatPills = themeCatPills || [];
        this.currentThemeFilter = 'all';
        this.mode = loadBrowserThemeMode();

        this.init();
    }

    init() {
        this.paint();
        this.bindCategoryPills();
        this.bindThemeSyncEvents();
    }

    bindCategoryPills() {
        this.themeCatPills.forEach(pill => {
            pill.addEventListener('click', () => {
                this.themeCatPills.forEach(p => p.classList.remove('active'));
                pill.classList.add('active');
                this.currentThemeFilter = pill.getAttribute('data-theme-cat') || 'all';
                this.render();
            });
        });
    }

    bindThemeSyncEvents() {
        appEvents.on('app-theme:changed', () => {
            if (this.isMatchingApp()) this.paint();
        });
        appEvents.on('browser-theme:mode-changed', (mode) => {
            if (mode === this.mode) return;
            this.mode = mode;
            this.paint();
        });
    }

    isMatchingApp() {
        return this.mode === BROWSER_THEME_MATCH_APP;
    }

    resolveEffectiveTheme() {
        return this.isMatchingApp() ? getActiveAppTheme() : loadCustomBrowserTheme();
    }

    paint() {
        if (!this.browserPanel) return;
        this.browserPanel.setAttribute('data-browser-theme', this.resolveEffectiveTheme());
        this.render();
    }

    setMode(mode) {
        this.mode = mode;
        saveBrowserThemeMode(mode);
        this.paint();
    }

    applyTheme(themeKey) {
        saveCustomBrowserTheme(themeKey);
        this.setMode(BROWSER_THEME_CUSTOM);
    }

    matchAppTheme() {
        this.setMode(BROWSER_THEME_MATCH_APP);
    }

    buildCardsMarkup() {
        const customKey = this.isMatchingApp() ? null : this.resolveEffectiveTheme();
        const matchCard = this.currentThemeFilter === 'all'
            ? buildMatchAppThemeCard(findAppTheme(getActiveAppTheme()), this.isMatchingApp())
            : '';
        const themeCards = BROWSER_THEMES
            .filter(theme => this.currentThemeFilter === 'all' || theme.category === this.currentThemeFilter)
            .map(theme => buildBrowserThemeCard(theme, theme.key === customKey))
            .join('');
        return matchCard + themeCards;
    }

    render() {
        if (!this.extThemesGrid) return;
        this.extThemesGrid.innerHTML = this.buildCardsMarkup();

        this.extThemesGrid.querySelectorAll('.ext-theme-card').forEach(card => {
            card.addEventListener('click', () => {
                if (card.hasAttribute('data-theme-match-app')) {
                    this.matchAppTheme();
                    return;
                }
                const k = card.getAttribute('data-theme');
                if (k) this.applyTheme(k);
            });
        });
    }
}
