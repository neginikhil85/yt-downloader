// ==========================================================================
// YT Studio Pro — Browser Theme Studio Card Markup (mini browser mockup)
// ==========================================================================

const FALLBACK_PREVIEW = {
    headerBg: '#14171f',
    tabActive: '#1e232e',
    tabText: '#f1f5f9',
    omnibarBg: 'rgba(255,255,255,0.06)',
    canvasBg: '#0c0e12',
    accent: '#3b82f6'
};

function buildThemeCardMarkup({ dataAttribute, preview, name, badge, desc, isActive }) {
    const p = preview || FALLBACK_PREVIEW;
    return `
        <div class="ext-theme-card ${isActive ? 'active' : ''}" ${dataAttribute}>
            <div class="mini-browser-mockup">
                <div class="mini-browser-titlebar" style="background: ${p.headerBg};">
                    <div class="mini-browser-traffic-lights">
                        <span class="mini-dot red"></span>
                        <span class="mini-dot yellow"></span>
                        <span class="mini-dot green"></span>
                    </div>
                    <div class="mini-browser-mini-tab" style="background: ${p.tabActive}; color: ${p.tabText};">
                        Tab
                    </div>
                    <div class="mini-browser-mini-omnibar" style="background: ${p.omnibarBg};">
                        <div class="mini-omnibar-pill" style="background: ${p.accent};"></div>
                    </div>
                </div>
                <div class="mini-browser-canvas" style="background: ${p.canvasBg};">
                    <div class="mini-canvas-search" style="background: ${p.omnibarBg}; border-color: ${p.accent}40;">
                        <div class="mini-canvas-dot" style="background: ${p.accent};"></div>
                    </div>
                </div>
            </div>
            <div>
                <div class="ext-theme-title-row">
                    <h5 class="ext-theme-name">${name}</h5>
                    <span class="ext-theme-badge" style="color: ${p.accent};">${isActive ? 'Active ✓' : badge}</span>
                </div>
                <p class="ext-theme-desc">${desc}</p>
            </div>
        </div>
    `;
}

export function buildBrowserThemeCard(theme, isActive) {
    return buildThemeCardMarkup({
        dataAttribute: `data-theme="${theme.key}"`,
        preview: theme.preview,
        name: theme.name,
        badge: theme.badge,
        desc: theme.desc,
        isActive
    });
}

export function buildMatchAppThemeCard(appTheme, isActive) {
    return buildThemeCardMarkup({
        dataAttribute: 'data-theme-match-app="true"',
        preview: appTheme?.preview,
        name: 'Match App Theme',
        badge: 'Auto',
        desc: `Follows Preferences › Appearance — currently ${appTheme?.name || 'Obsidian Studio'}`,
        isActive
    });
}
