import { state, saveSettings, subscribeSettings } from './state.js';
import { appEvents } from '../core/eventBus.js';

export function initSettingsModal() {
    const profileCard = document.getElementById('user-profile-card');
    const avatarInitial = document.getElementById('user-avatar-initial');
    const greetingName = document.getElementById('user-greeting-name');
    const folderLabel = document.getElementById('sidebar-folder-label');

    const modal = document.getElementById('settings-modal');
    const nameInput = document.getElementById('settings-name');
    const pathInput = document.getElementById('settings-path');
    const qualitySelect = document.getElementById('settings-default-quality');
    const ytCookiesSelect = document.getElementById('settings-yt-cookies');
    const ytCookiesStatus = document.getElementById('settings-yt-cookies-status');
    const btnBrowse = document.getElementById('btn-settings-browse');
    const btnClose = document.getElementById('btn-close-settings');
    const btnCancel = document.getElementById('btn-settings-cancel');
    const btnSave = document.getElementById('btn-settings-save');

    function updateProfileUI(settings) {
        const name = settings.name || 'User';
        greetingName.textContent = name;
        avatarInitial.textContent = name.charAt(0).toUpperCase() || 'U';
        folderLabel.textContent = settings.savePath || '';
    }

    async function refreshYouTubeAuthStatus() {
        if (!window.electronAPI?.getYouTubeAuth) return;
        try {
            const authStatus = await window.electronAPI.getYouTubeAuth();
            if (ytCookiesSelect && authStatus?.source) {
                ytCookiesSelect.value = authStatus.source;
            }
            if (ytCookiesStatus) {
                ytCookiesStatus.textContent = authStatus?.isResearchSignedIn
                    ? 'Research Browser: Signed in to YouTube account (cookies ready).'
                    : 'Needed only for Members-Only or Age-Restricted playlists using a channel member account.';
            }
        } catch (_) {}
    }

    async function openModal({ focusCookies = false } = {}) {
        nameInput.value = state.userSettings.name || '';
        pathInput.value = state.userSettings.savePath || '';
        qualitySelect.value = state.userSettings.defaultQuality || '1080p';
        if (ytCookiesSelect) {
            ytCookiesSelect.value = state.userSettings.ytCookieSource || 'none';
        }
        modal.style.display = 'flex';
        await refreshYouTubeAuthStatus();
        if (focusCookies && ytCookiesSelect) {
            ytCookiesSelect.focus();
        } else {
            nameInput.focus();
        }
    }

    subscribeSettings(updateProfileUI);
    updateProfileUI(state.userSettings);

    profileCard.addEventListener('click', () => openModal());
    appEvents.on('settings:open', (opts) => openModal(opts || {}));

    btnBrowse.addEventListener('click', async () => {
        const selected = await window.electronAPI.selectFolder();
        if (selected) {
            pathInput.value = selected;
        }
    });

    btnClose.addEventListener('click', () => {
        modal.style.display = 'none';
    });

    btnCancel.addEventListener('click', () => {
        modal.style.display = 'none';
    });

    btnSave.addEventListener('click', async () => {
        const name = nameInput.value.trim() || 'User';
        const savePath = pathInput.value.trim() || state.userSettings.savePath;
        const defaultQuality = qualitySelect.value || '1080p';
        const ytCookieSource = ytCookiesSelect?.value || 'none';

        if (window.electronAPI?.setYouTubeAuth) {
            try {
                await window.electronAPI.setYouTubeAuth(ytCookieSource);
            } catch (_) {}
        }

        saveSettings({
            name,
            savePath,
            defaultQuality,
            ytCookieSource
        });

        modal.style.display = 'none';
    });
}
