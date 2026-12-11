// ==========================================================================
// YT Studio Pro — Pre-paint App Theme Bootstrap (classic script, runs before CSS paint)
// Mirrors the `yt_studio_user_settings` key owned by modules/state.js
// ==========================================================================

(function applySavedAppTheme() {
    try {
        const stored = JSON.parse(localStorage.getItem('yt_studio_user_settings') || '{}');
        document.documentElement.setAttribute('data-app-theme', stored.appTheme || 'obsidian');
    } catch (_) {
        document.documentElement.setAttribute('data-app-theme', 'obsidian');
    }
})();
