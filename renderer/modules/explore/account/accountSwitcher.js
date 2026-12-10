import { appEvents } from '../../../core/eventBus.js';
import { saveSettings } from '../../state.js';
import {
    formatActiveAccountLabel,
    renderAccountTriggerButton,
    renderAccountPopoverView
} from './accountPopoverView.js';

let currentAuthStatus = {
    source: 'none',
    activeSource: 'none',
    useAccountForFeed: false,
    accounts: [],
    activeAccount: null,
    isResearchSignedIn: false,
    researchProfile: null
};

let isSigningIn = false;

export function getCachedYouTubeAuthStatus() {
    return currentAuthStatus;
}

export function getActiveAccountDisplayLabel(status = currentAuthStatus) {
    return formatActiveAccountLabel(status);
}

function rerenderAccountUi() {
    renderAccountTriggerButton(currentAuthStatus);
    renderAccountPopoverView(currentAuthStatus, {
        isSigningIn,
        onSelectSource: async (nextSource) => {
            if (nextSource === currentAuthStatus.activeSource) return;
            await selectYouTubeAccountSource(nextSource);
        },
        onRemoveAccount: async (accountId) => {
            if (!window.electronAPI?.removeYouTubeAccount) return;
            await window.electronAPI.removeYouTubeAccount(accountId);
        }
    });
}

function applyAuthStatusUpdate(nextStatus, { forceEmit = false } = {}) {
    if (!nextStatus) return;
    const prevSource = currentAuthStatus.activeSource;
    const prevFeedPref = currentAuthStatus.useAccountForFeed;
    const prevAccCount = currentAuthStatus.accounts?.length || 0;
    const nextAccCount = nextStatus.accounts?.length || 0;

    currentAuthStatus = { ...currentAuthStatus, ...nextStatus };
    const sourceChanged = prevSource !== currentAuthStatus.activeSource;
    const feedPersonalizationChanged = prevFeedPref !== currentAuthStatus.useAccountForFeed;
    const accountsChanged = prevAccCount !== nextAccCount;

    saveSettings({ ytCookieSource: currentAuthStatus.activeSource });
    rerenderAccountUi();

    if (forceEmit || sourceChanged || feedPersonalizationChanged || accountsChanged) {
        appEvents.emit('youtube-auth:updated', {
            status: currentAuthStatus,
            sourceChanged,
            feedPersonalizationChanged,
            accountsChanged
        });
    }
}

export async function selectYouTubeAccountSource(source) {
    if (!window.electronAPI?.setYouTubeAuth) return null;
    const status = await window.electronAPI.setYouTubeAuth(source);
    applyAuthStatusUpdate(status);
    return status;
}

export async function triggerAddYouTubeAccount() {
    if (isSigningIn || !window.electronAPI?.addYouTubeAccount) return null;
    isSigningIn = true;
    rerenderAccountUi();
    try {
        const res = await window.electronAPI.addYouTubeAccount();
        isSigningIn = false;
        if (res?.status) {
            applyAuthStatusUpdate(res.status);
        } else {
            rerenderAccountUi();
        }
        return res;
    } catch (err) {
        isSigningIn = false;
        rerenderAccountUi();
        console.warn('[YouTubeAccount] Sign-in notice:', err);
        return null;
    }
}

export function initAccountSwitcher() {
    const wrap = document.getElementById('yt-account-menu-wrap');
    const triggerBtn = document.getElementById('btn-yt-account-trigger');
    const popover = document.getElementById('yt-account-popover');
    const addBtn = document.getElementById('btn-yt-acc-add');
    const feedToggle = document.getElementById('yt-acc-feed-toggle');

    if (!wrap || !triggerBtn || !popover) return;

    const closePopover = () => {
        popover.style.display = 'none';
        triggerBtn.classList.remove('open');
    };

    const openPopover = async () => {
        popover.style.display = 'flex';
        triggerBtn.classList.add('open');
        if (window.electronAPI?.getYouTubeAuth) {
            try {
                const fresh = await window.electronAPI.getYouTubeAuth();
                applyAuthStatusUpdate(fresh);
            } catch (_) {}
        }
    };

    triggerBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (popover.style.display === 'flex') closePopover();
        else openPopover();
    });

    addBtn?.addEventListener('click', async (e) => {
        e.stopPropagation();
        const res = await triggerAddYouTubeAccount();
        if (res?.success) closePopover();
    });

    feedToggle?.addEventListener('change', async () => {
        if (!window.electronAPI?.setYouTubeFeedPersonalization) return;
        await window.electronAPI.setYouTubeFeedPersonalization(feedToggle.checked);
    });

    document.addEventListener('click', (e) => {
        if (popover.style.display === 'flex' && !wrap.contains(e.target)) {
            closePopover();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && popover.style.display === 'flex') {
            closePopover();
        }
    });

    window.electronAPI?.onYouTubeAuthChanged?.((status) => {
        applyAuthStatusUpdate(status);
    });

    appEvents.on('youtube-auth:open-switcher', ({ autoPromptSignIn = false } = {}) => {
        if (autoPromptSignIn && (!currentAuthStatus.accounts || currentAuthStatus.accounts.length === 0) && !currentAuthStatus.isResearchSignedIn) {
            triggerAddYouTubeAccount();
            return;
        }
        openPopover();
    });

    appEvents.on('youtube-auth:add-account', () => {
        triggerAddYouTubeAccount();
    });

    if (window.electronAPI?.getYouTubeAuth) {
        window.electronAPI.getYouTubeAuth()
            .then((status) => applyAuthStatusUpdate(status))
            .catch(() => {});
    }
}