import { byId } from '../../../core/domUtils.js';
import { appEvents } from '../../../core/eventBus.js';
import { getCachedYouTubeAuthStatus } from '../../explore/account/accountSwitcher.js';

let activeErrorRetryHandler = null;
let authListenerBound = false;

function ensureAuthRetryListener() {
    if (authListenerBound) return;
    authListenerBound = true;
    appEvents.on('youtube-auth:updated', ({ sourceChanged }) => {
        const overlay = byId('player-error-overlay');
        if (!sourceChanged || !overlay || overlay.style.display !== 'flex') return;
        if (typeof activeErrorRetryHandler === 'function') {
            activeErrorRetryHandler();
        }
    });
}

/**
 * Hides the Cinema Player error overlay.
 */
export function hidePlayerError() {
    activeErrorRetryHandler = null;
    const overlay = byId('player-error-overlay');
    if (overlay) overlay.style.display = 'none';
}

/**
 * Displays a structured playback/access error inside the video player viewport.
 */
export function showPlayerError({ title, detail, code, video, onRetry }) {
    ensureAuthRetryListener();
    activeErrorRetryHandler = onRetry || null;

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
        const authStatus = getCachedYouTubeAuthStatus();
        const hasAccounts = (authStatus?.accounts?.length || 0) > 0 || authStatus?.isResearchSignedIn;
        btnCookies.style.display = showAuthActions ? 'inline-flex' : 'none';
        btnCookies.textContent = hasAccounts ? 'Switch YouTube Account' : 'Sign in to YouTube';
        btnCookies.onclick = () => appEvents.emit('youtube-auth:open-switcher', { autoPromptSignIn: !hasAccounts });
    }
    if (btnRetry) {
        btnRetry.onclick = () => onRetry?.();
    }

    overlay.style.display = 'flex';
}
