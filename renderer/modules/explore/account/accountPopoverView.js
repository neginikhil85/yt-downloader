import { escapeHtml, buildChannelAvatarMeta } from '../../utils.js';

export const BROWSER_LABELS = {
    chrome: 'Google Chrome',
    brave: 'Brave Browser',
    edge: 'Microsoft Edge',
    firefox: 'Firefox',
    safari: 'Safari',
    chromium: 'Chromium'
};

const USER_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>';
const GLOBE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>';
const CHECK_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
const LOGOUT_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>';

export function formatActiveAccountLabel(status) {
    if (!status || status.activeSource === 'none') return 'Guest Mode';
    if (status.activeAccount) {
        const base = status.activeAccount.name || status.activeAccount.handle || 'YouTube Account';
        return status.activeAccount.email ? `${base} (${status.activeAccount.email})` : base;
    }
    if (status.activeSource === 'research-browser') {
        if (status.researchProfile?.email) {
            return `${status.researchProfile.name || 'Browser'} (${status.researchProfile.email})`;
        }
        return status.researchProfile?.name
            ? `${status.researchProfile.name} (Browser)`
            : 'Research Browser';
    }
    return BROWSER_LABELS[status.activeSource] || 'Connected Browser';
}

function renderAvatarHtml(account, sizeClass = '') {
    const meta = buildChannelAvatarMeta(account?.name || account?.handle || 'Y');
    if (account?.avatarUrl) {
        return `<img class="yt-acc-avatar-img ${sizeClass}" src="${escapeHtml(account.avatarUrl)}" alt="${escapeHtml(account.name || 'Account')}" referrerpolicy="no-referrer" />`;
    }
    return `<span class="yt-acc-avatar-fallback ${sizeClass}" style="background: ${meta.bg};">${meta.initial}</span>`;
}

export function renderAccountTriggerButton(status) {
    const triggerBtn = document.getElementById('btn-yt-account-trigger');
    const avatarBox = document.getElementById('yt-account-trigger-avatar');
    const labelEl = document.getElementById('yt-account-trigger-label');
    if (!triggerBtn || !avatarBox || !labelEl) return;

    const isGuest = !status || status.activeSource === 'none';
    triggerBtn.classList.toggle('authenticated', !isGuest);

    if (isGuest) {
        avatarBox.innerHTML = USER_SVG;
        labelEl.textContent = (status?.accounts?.length > 0) ? 'Guest Mode' : 'Sign in';
        return;
    }

    if (status.activeAccount) {
        avatarBox.innerHTML = renderAvatarHtml(status.activeAccount, 'sm');
        labelEl.textContent = status.activeAccount.name || status.activeAccount.handle || 'Account';
        return;
    }

    if (status.activeSource === 'research-browser') {
        avatarBox.innerHTML = status.researchProfile?.avatarUrl
            ? renderAvatarHtml(status.researchProfile, 'sm')
            : GLOBE_SVG;
        labelEl.textContent = status.researchProfile?.name || 'Research Browser';
        return;
    }

    avatarBox.innerHTML = GLOBE_SVG;
    labelEl.textContent = BROWSER_LABELS[status.activeSource] || 'Cookies Active';
}

function buildAccountRowMarkup({ sourceValue, isActive, avatarHtml, title, badgeText = '', subtitle = '', removableId = '' }) {
    const activeCls = isActive ? ' active' : '';
    const checkHtml = isActive ? `<span class="yt-acc-row-check">${CHECK_SVG}</span>` : '';
    const badgeHtml = badgeText ? `<span class="yt-acc-row-handle">${escapeHtml(badgeText)}</span>` : '';
    const removeBtnHtml = removableId
        ? `<button class="yt-acc-row-remove" type="button" data-remove-id="${escapeHtml(removableId)}" title="Sign out & remove this account">${LOGOUT_SVG}</button>`
        : '';

    return `
        <div class="yt-acc-row${activeCls}" data-source="${escapeHtml(sourceValue)}">
            <button class="yt-acc-row-select" type="button" data-select-source="${escapeHtml(sourceValue)}">
                <span class="yt-acc-row-avatar">${avatarHtml}</span>
                <span class="yt-acc-row-meta">
                    <span class="yt-acc-row-name-line">
                        <span class="yt-acc-row-name">${escapeHtml(title)}</span>
                        ${badgeHtml}
                    </span>
                    ${subtitle ? `<span class="yt-acc-row-sub" title="${escapeHtml(subtitle)}">${escapeHtml(subtitle)}</span>` : ''}
                </span>
                ${checkHtml}
            </button>
            ${removeBtnHtml}
        </div>
    `;
}

export function renderAccountPopoverView(status, { isSigningIn = false, onSelectSource, onRemoveAccount } = {}) {
    const statusPill = document.getElementById('yt-acc-status-pill');
    const descEl = document.getElementById('yt-acc-pop-desc');
    const listEl = document.getElementById('yt-acc-list');
    const feedRow = document.getElementById('yt-acc-feed-toggle-row');
    const feedToggle = document.getElementById('yt-acc-feed-toggle');
    const addLabel = document.getElementById('btn-yt-acc-add-label');
    const addBtn = document.getElementById('btn-yt-acc-add');

    if (!listEl) return;

    const isGuest = !status || status.activeSource === 'none';
    if (statusPill) {
        statusPill.textContent = isGuest ? 'Guest' : 'Active';
        statusPill.classList.toggle('online', !isGuest);
    }
    if (descEl) {
        descEl.textContent = isGuest
            ? 'Sign in or pick an account to unlock Members-Only & Age-Restricted downloads.'
            : `Downloads & streams use ${formatActiveAccountLabel(status)}.`;
    }

    const rows = [];

    for (const acc of (status.accounts || [])) {
        rows.push(buildAccountRowMarkup({
            sourceValue: `account:${acc.id}`,
            isActive: status.activeSource === `account:${acc.id}`,
            avatarHtml: renderAvatarHtml(acc),
            title: acc.name || 'YouTube Account',
            badgeText: acc.email && acc.handle ? acc.handle : '',
            subtitle: acc.email || acc.handle || 'Signed-in YouTube profile',
            removableId: acc.id
        }));
    }

    if (status.isResearchSignedIn || status.activeSource === 'research-browser') {
        const rbEmail = status.researchProfile?.email || '';
        const rbHandle = status.researchProfile?.handle || '';
        rows.push(buildAccountRowMarkup({
            sourceValue: 'research-browser',
            isActive: status.activeSource === 'research-browser',
            avatarHtml: status.researchProfile?.avatarUrl
                ? renderAvatarHtml(status.researchProfile)
                : `<span class="yt-acc-avatar-icon">${GLOBE_SVG}</span>`,
            title: status.researchProfile?.name
                ? `${status.researchProfile.name} (Research Browser)`
                : 'Research Browser Session',
            badgeText: rbEmail && rbHandle ? rbHandle : '',
            subtitle: status.isResearchSignedIn
                ? (rbEmail || rbHandle || 'Signed-in browser tab cookies')
                : 'Not currently signed into YouTube'
        }));
    }

    if (BROWSER_LABELS[status.activeSource]) {
        rows.push(buildAccountRowMarkup({
            sourceValue: status.activeSource,
            isActive: true,
            avatarHtml: `<span class="yt-acc-avatar-icon">${GLOBE_SVG}</span>`,
            title: BROWSER_LABELS[status.activeSource],
            subtitle: 'External system browser cookies'
        }));
    }

    if (rows.length > 0) {
        rows.push(buildAccountRowMarkup({
            sourceValue: 'none',
            isActive: isGuest,
            avatarHtml: `<span class="yt-acc-avatar-icon">${USER_SVG}</span>`,
            title: 'Guest Mode (Signed Out)',
            subtitle: 'Public videos only — pause account cookies'
        }));
    }

    listEl.innerHTML = rows.length > 0
        ? rows.join('')
        : `<div class="yt-acc-empty">No YouTube accounts added yet. Add one or more accounts to switch anytime with one click.</div>`;

    const canPersonalizeFeed = Boolean(status.activeAccount) || (status.activeSource === 'research-browser' && status.isResearchSignedIn);
    if (feedRow && feedToggle) {
        feedRow.classList.toggle('disabled', !canPersonalizeFeed);
        feedToggle.disabled = !canPersonalizeFeed;
        feedToggle.checked = Boolean(status.useAccountForFeed) && canPersonalizeFeed;
    }

    if (addLabel) {
        addLabel.textContent = isSigningIn
            ? 'Waiting for Google Sign-In...'
            : ((status.accounts?.length > 0) ? 'Add Another Account' : 'Sign in with YouTube');
    }
    if (addBtn) addBtn.disabled = isSigningIn;

    listEl.querySelectorAll('[data-select-source]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            onSelectSource?.(btn.dataset.selectSource || 'none');
        });
    });

    listEl.querySelectorAll('[data-remove-id]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (btn.dataset.removeId) onRemoveAccount?.(btn.dataset.removeId);
        });
    });
}