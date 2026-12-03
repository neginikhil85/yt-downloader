import { byId } from '../../../core/domUtils.js';
import { appEvents } from '../../../core/eventBus.js';

/**
 * Hides the Cinema Player error overlay.
 */
export function hidePlayerError() {
    const overlay = byId('player-error-overlay');
    if (overlay) overlay.style.display = 'none';
}

/**
 * Displays a structured playback/access error inside the video player viewport.
 */
export function showPlayerError({ title, detail, code, video, onRetry }) {
    const loader = byId('player-loader');
    if (loader) loader.style.display = 'none';

    const overlay = byId('player-error-overlay');
    if (!overlay) return;

    const card = overlay.querySelector('.player-error-card');
    const titleEl = byId('player-error-title');
    const descEl = byId('player-error-desc');
    const btnBrowser = byId('btn-player-open-browser');
    const btnCookies = byId('btn-player-cookie-settings');
    const btnRetry = byId('btn-player-retry');

    if (card) card.classList.toggle('members', code === 'MEMBERS_ONLY');
    if (titleEl) titleEl.textContent = title || 'Stream Unavailable';
    if (descEl) descEl.textContent = detail || 'Unable to load this YouTube video stream.';

    const showAuthActions = !code || ['MEMBERS_ONLY', 'AGE_RESTRICTED', 'BOT_CHECK', 'PRIVATE_VIDEO', 'GENERIC'].includes(code);
    if (btnBrowser) {
        btnBrowser.style.display = showAuthActions ? 'inline-flex' : 'none';
        btnBrowser.onclick = () => appEvents.emit('browser:open-url', {
            url: video?.url || 'https://www.youtube.com/signin'
        });
    }
    if (btnCookies) {
        btnCookies.style.display = showAuthActions ? 'inline-flex' : 'none';
        btnCookies.onclick = () => appEvents.emit('settings:open', { focusCookies: true });
    }
    if (btnRetry) {
        btnRetry.onclick = () => onRetry?.();
    }

    overlay.style.display = 'flex';
}
