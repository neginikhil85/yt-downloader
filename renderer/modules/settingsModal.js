import { state, saveSettings, subscribeSettings } from './state.js';
import { appEvents } from '../core/eventBus.js';
import { escapeHtml } from './utils.js';
import { bindSettingsTabs } from './settings/settingsTabs.js';
import { createAppearancePanel } from './settings/appearancePanel.js';

const STATIC_COOKIE_OPTIONS = [
    { value: 'none', label: 'None (Guest — Public Videos Only)' },
    { value: 'research-browser', label: 'App Research Browser (Signed-in YouTube)' },
    { value: 'chrome', label: 'Google Chrome' },
    { value: 'brave', label: 'Brave Browser' },
    { value: 'edge', label: 'Microsoft Edge' },
    { value: 'firefox', label: 'Firefox' },
    { value: 'safari', label: 'Safari' }
];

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
    const btnAddYtAccount = document.getElementById('btn-settings-add-yt-account');
    const btnBrowse = document.getElementById('btn-settings-browse');
    const btnClose = document.getElementById('btn-close-settings');
    const btnCancel = document.getElementById('btn-settings-cancel');
    const btnSave = document.getElementById('btn-settings-save');

    const settingsTabs = bindSettingsTabs(modal);
    const appearancePanel = createAppearancePanel({
        grid: document.getElementById('settings-app-themes-grid'),
        filterPills: Array.from(modal.querySelectorAll('[data-app-theme-cat]')),
        browserSyncToggle: document.getElementById('settings-browser-theme-sync')
    });

    function updateProfileUI(settings) {
        const name = settings.name || 'User';
        greetingName.textContent = name;
        avatarInitial.textContent = name.charAt(0).toUpperCase() || 'U';
        folderLabel.textContent = settings.savePath || '';
    }

    function renderSettingsAccountOptions(authStatus) {
        if (!ytCookiesSelect) return;
        const accountOpts = (authStatus?.accounts || []).map((acc) => {
            const detail = acc.email || acc.handle || '';
            const suffix = detail ? ` (${detail})` : '';
            return `<option value="${escapeHtml(`account:${acc.id}`)}">Signed-in: ${escapeHtml(acc.name || 'YouTube Account')}${escapeHtml(suffix)}</option>`;
        });
        const staticOpts = STATIC_COOKIE_OPTIONS.map(
            (opt) => `<option value="${escapeHtml(opt.value)}">${escapeHtml(opt.label)}</option>`
        );
        ytCookiesSelect.innerHTML = [...accountOpts, ...staticOpts].join('');
        const targetVal = authStatus?.activeSource || authStatus?.source || 'none';
        ytCookiesSelect.value = targetVal;
        if (ytCookiesSelect.value !== targetVal) {
            ytCookiesSelect.value = 'none';
        }
    }

    async function refreshYouTubeAuthStatus() {
        if (!window.electronAPI?.getYouTubeAuth) return;
        try {
            const authStatus = await window.electronAPI.getYouTubeAuth();
            renderSettingsAccountOptions(authStatus);
            if (ytCookiesStatus) {
                const count = authStatus?.accounts?.length || 0;
                if (count > 0) {
                    ytCookiesStatus.textContent = `${count} saved YouTube account${count === 1 ? '' : 's'} ready. You can also switch accounts anytime from the top bar.`;
                } else if (authStatus?.isResearchSignedIn) {
                    ytCookiesStatus.textContent = 'Research Browser: Signed in to YouTube account (cookies ready).';
                } else {
                    ytCookiesStatus.textContent = 'Add or switch YouTube accounts for Members-Only & Age-Restricted videos.';
                }
            }
        } catch (_) {}
    }

    async function openModal({ focusCookies = false, tab = 'general' } = {}) {
        nameInput.value = state.userSettings.name || '';
        pathInput.value = state.userSettings.savePath || '';
        qualitySelect.value = state.userSettings.defaultQuality || '1080p';
        if (ytCookiesSelect) {
            ytCookiesSelect.value = state.userSettings.ytCookieSource || 'none';
        }
        appearancePanel.open(state.userSettings.appTheme);
        settingsTabs.showTab(focusCookies ? 'general' : tab);
        modal.style.display = 'flex';
        await refreshYouTubeAuthStatus();
        if (focusCookies && ytCookiesSelect) {
            ytCookiesSelect.focus();
        } else if (tab === 'general') {
            nameInput.focus();
        }
    }

    function closeModalDiscardingPreview() {
        appearancePanel.revertPreview();
        modal.style.display = 'none';
    }

    subscribeSettings(updateProfileUI);
    updateProfileUI(state.userSettings);

    profileCard.addEventListener('click', () => openModal());
    appEvents.on('settings:open', (opts) => openModal(opts || {}));
    appEvents.on('youtube-auth:updated', () => {
        if (modal.style.display === 'flex') {
            refreshYouTubeAuthStatus();
        }
    });

    btnAddYtAccount?.addEventListener('click', () => {
        appEvents.emit('youtube-auth:add-account');
    });

    btnBrowse.addEventListener('click', async () => {
        const selected = await window.electronAPI.selectFolder();
        if (selected) {
            pathInput.value = selected;
        }
    });

    btnClose.addEventListener('click', closeModalDiscardingPreview);
    btnCancel.addEventListener('click', closeModalDiscardingPreview);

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

        appearancePanel.commit();
        saveSettings({
            name,
            savePath,
            defaultQuality,
            ytCookieSource,
            appTheme: appearancePanel.getSelectedTheme()
        });

        modal.style.display = 'none';
    });
}
