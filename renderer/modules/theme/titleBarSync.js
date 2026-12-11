// ==========================================================================
// YT Studio Pro — Native Title Bar Overlay Sync (follows app theme tokens)
// ==========================================================================

import { appEvents } from '../../core/eventBus.js';

function readCssToken(styles, name) {
    return styles.getPropertyValue(name).trim();
}

function pushTitleBarTheme() {
    if (!window.electronAPI?.setTitleBarTheme) return;
    const styles = getComputedStyle(document.documentElement);
    window.electronAPI.setTitleBarTheme({
        color: readCssToken(styles, '--titlebar-bg'),
        symbolColor: readCssToken(styles, '--titlebar-symbol'),
        backgroundColor: readCssToken(styles, '--bg-base')
    }).catch(() => {});
}

export function initTitleBarSync() {
    pushTitleBarTheme();
    appEvents.on('app-theme:changed', pushTitleBarTheme);
}
