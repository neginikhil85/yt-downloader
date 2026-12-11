// ==========================================================================
// YT Studio Pro — App Theme Preview Card Markup (mini app mockup)
// ==========================================================================

import { escapeHtml } from '../utils.js';

function buildMockupMarkup(preview) {
    const tile = `<span class="app-theme-mockup-tile" style="background: ${preview.tabActive};"></span>`;
    return `
        <span class="app-theme-mockup" style="background: ${preview.canvasBg};">
            <span class="app-theme-mockup-sidebar" style="background: ${preview.headerBg};">
                <span class="app-theme-mockup-logo"></span>
                <span class="app-theme-mockup-nav" style="background: ${preview.tabActive};"></span>
                <span class="app-theme-mockup-nav" style="background: ${preview.omnibarBg};"></span>
                <span class="app-theme-mockup-nav" style="background: ${preview.omnibarBg};"></span>
            </span>
            <span class="app-theme-mockup-content">
                <span class="app-theme-mockup-search" style="background: ${preview.omnibarBg};">
                    <span class="app-theme-mockup-accent" style="background: ${preview.accent};"></span>
                </span>
                <span class="app-theme-mockup-tiles">${tile}${tile}${tile}</span>
            </span>
        </span>
    `;
}

export function buildAppThemeCardMarkup(theme, isActive) {
    const badge = isActive ? 'Selected ✓' : theme.badge;
    return `
        <button type="button" class="app-theme-card${isActive ? ' active' : ''}" data-app-theme-key="${escapeHtml(theme.key)}" aria-pressed="${isActive}" title="${escapeHtml(theme.desc)}">
            ${buildMockupMarkup(theme.preview)}
            <span class="app-theme-meta">
                <span class="app-theme-name">${escapeHtml(theme.name)}</span>
                <span class="app-theme-badge" style="color: ${theme.preview.accent};">${escapeHtml(badge)}</span>
            </span>
        </button>
    `;
}
