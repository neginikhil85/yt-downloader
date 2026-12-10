import { appEvents } from '../../core/eventBus.js';
import { escapeHtml } from '../utils.js';
import {
    getCachedYouTubeAuthStatus,
    selectYouTubeAccountSource,
    triggerAddYouTubeAccount
} from './account/accountSwitcher.js';

let feedDlPickerState = { video: null, videoUrl: '', videoTitle: '', selectedQuality: '', reqSeq: 0 };

const FALLBACK_RESOLUTIONS = [
    { height: 1080, quality: '1080p', label: '1080p Full HD', sizeStr: '' },
    { height: 720, quality: '720p', label: '720p HD', sizeStr: '' },
    { height: 480, quality: '480p', label: '480p SD', sizeStr: '' },
    { height: 360, quality: '360p', label: '360p', sizeStr: '' },
    { height: 0, quality: 'MP3', label: 'Audio MP3', sizeStr: '' }
];

const AUTH_ERROR_CODES = new Set(['MEMBERS_ONLY', 'AGE_RESTRICTED', 'BOT_CHECK', 'PRIVATE_VIDEO']);

function populatePickerAccountSelect() {
    const selectEl = document.getElementById('feed-dl-account-select');
    if (!selectEl) return;

    const status = getCachedYouTubeAuthStatus();
    const options = [];

    for (const acc of (status.accounts || [])) {
        const detail = acc.email || acc.handle || '';
        const suffix = detail ? ` (${detail})` : '';
        options.push({
            value: `account:${acc.id}`,
            label: `${acc.name || 'YouTube Account'}${suffix}`
        });
    }

    if (status.isResearchSignedIn || status.activeSource === 'research-browser') {
        options.push({
            value: 'research-browser',
            label: status.researchProfile?.name
                ? `${status.researchProfile.name} (Research Browser)`
                : 'Research Browser (Signed in)'
        });
    }

    if (status.activeSource && !status.activeSource.startsWith('account:') && status.activeSource !== 'none' && status.activeSource !== 'research-browser') {
        options.push({
            value: status.activeSource,
            label: `Browser (${status.activeSource})`
        });
    }

    options.push({ value: 'none', label: 'Guest Mode (Public Only)' });
    options.push({ value: '__add_account__', label: '+ Sign in / Add Account...' });

    selectEl.innerHTML = options
        .map((opt) => `<option value="${escapeHtml(opt.value)}">${escapeHtml(opt.label)}</option>`)
        .join('');
    selectEl.value = options.some((o) => o.value === status.activeSource) ? status.activeSource : 'none';
}

export function initFeedDownloadPicker() {
    const modal = document.getElementById('feed-dl-picker-modal');
    const btnClose = document.getElementById('btn-close-feed-dl-picker');
    const btnCancel = document.getElementById('btn-feed-dl-picker-cancel');
    const btnStart = document.getElementById('btn-feed-dl-picker-start');
    const accountSelect = document.getElementById('feed-dl-account-select');

    if (!modal) return;

    const closeModal = () => { modal.style.display = 'none'; };

    if (btnClose) btnClose.addEventListener('click', closeModal);
    if (btnCancel) btnCancel.addEventListener('click', closeModal);

    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    accountSelect?.addEventListener('change', async () => {
        const chosen = accountSelect.value;
        if (chosen === '__add_account__') {
            populatePickerAccountSelect();
            await triggerAddYouTubeAccount();
            return;
        }
        await selectYouTubeAccountSource(chosen);
    });

    appEvents.on('youtube-auth:updated', ({ sourceChanged }) => {
        if (modal.style.display !== 'flex') return;
        populatePickerAccountSelect();
        if (sourceChanged && feedDlPickerState.video) {
            fetchAndRenderPickerFormats(feedDlPickerState.video);
        }
    });

    if (btnStart) {
        btnStart.addEventListener('click', () => {
            if (!feedDlPickerState.selectedQuality || !feedDlPickerState.videoUrl) return;
            closeModal();
            appEvents.emit('download:start', {
                url: feedDlPickerState.videoUrl,
                title: feedDlPickerState.videoTitle,
                formatPreset: feedDlPickerState.selectedQuality
            });
        });
    }
}

function renderPickerOptions(resolutions) {
    const optionsEl = document.getElementById('feed-dl-picker-options');
    const btnStart = document.getElementById('btn-feed-dl-picker-start');
    if (!optionsEl) return;

    optionsEl.innerHTML = '';
    optionsEl.style.display = 'flex';

    const topVideoRes = resolutions.find((r) => r.height > 0);
    const defaultQuality = topVideoRes ? topVideoRes.quality : resolutions[0]?.quality || '1080p';

    resolutions.forEach((r) => {
        const btn = document.createElement('button');
        btn.className = 'feed-dl-option';
        btn.type = 'button';

        const sizeLabel = r.sizeStr ? r.sizeStr : '';
        btn.innerHTML = `
            <span class="feed-dl-radio"></span>
            <span class="feed-dl-label">${r.label}</span>
            ${sizeLabel ? `<span class="feed-dl-size">${sizeLabel}</span>` : ''}
        `;

        if (r.quality === defaultQuality) {
            btn.classList.add('selected');
            feedDlPickerState.selectedQuality = r.quality;
            if (btnStart) btnStart.disabled = false;
        }

        btn.addEventListener('click', () => {
            optionsEl.querySelectorAll('.feed-dl-option').forEach((o) => o.classList.remove('selected'));
            btn.classList.add('selected');
            feedDlPickerState.selectedQuality = r.quality;
            if (btnStart) btnStart.disabled = false;
        });

        optionsEl.appendChild(btn);
    });
}

function renderPickerAuthError(errorEl, res, video) {
    if (!errorEl) return;
    const needsAuthAction = AUTH_ERROR_CODES.has(res.errorCode);
    const actionMarkup = needsAuthAction
        ? `
            <div class="feed-dl-error-actions">
                <button type="button" class="btn-primary" id="btn-picker-err-signin" style="padding: 5px 12px; font-size: 11.5px;">+ Sign in with Member Account</button>
                <button type="button" class="btn-secondary" id="btn-picker-err-retry" style="padding: 5px 12px; font-size: 11.5px;">Retry</button>
            </div>
        `
        : '';

    errorEl.innerHTML = `<strong>${escapeHtml(res.error)}</strong><br>${escapeHtml(res.errorDetail || '')}${actionMarkup}`;
    errorEl.style.display = 'block';

    errorEl.querySelector('#btn-picker-err-signin')?.addEventListener('click', () => {
        triggerAddYouTubeAccount();
    });
    errorEl.querySelector('#btn-picker-err-retry')?.addEventListener('click', () => {
        fetchAndRenderPickerFormats(video);
    });
}

async function fetchAndRenderPickerFormats(video) {
    const loadingEl = document.getElementById('feed-dl-picker-loading');
    const errorEl = document.getElementById('feed-dl-picker-error');
    const optionsEl = document.getElementById('feed-dl-picker-options');
    const btnStart = document.getElementById('btn-feed-dl-picker-start');

    const seq = ++feedDlPickerState.reqSeq;
    feedDlPickerState.selectedQuality = '';
    if (loadingEl) loadingEl.style.display = 'flex';
    if (errorEl) { errorEl.style.display = 'none'; errorEl.innerHTML = ''; }
    if (optionsEl) { optionsEl.style.display = 'none'; optionsEl.innerHTML = ''; }
    if (btnStart) btnStart.disabled = true;

    try {
        const res = await window.electronAPI.getVideoFormats(video.url);
        if (seq !== feedDlPickerState.reqSeq) return;
        if (loadingEl) loadingEl.style.display = 'none';

        if (res && !res.success && res.error && res.errorCode && res.errorCode !== 'GENERIC') {
            renderPickerAuthError(errorEl, res, video);
            return;
        }

        if (res && res.resolutions && res.resolutions.length > 0) {
            renderPickerOptions(res.resolutions);
        } else {
            renderPickerOptions(FALLBACK_RESOLUTIONS);
        }
    } catch (err) {
        if (seq !== feedDlPickerState.reqSeq) return;
        if (loadingEl) loadingEl.style.display = 'none';
        console.warn('Format fetch notice:', err);
        renderPickerOptions(FALLBACK_RESOLUTIONS);
    }
}

export async function openFeedDownloadPicker(video) {
    const modal = document.getElementById('feed-dl-picker-modal');
    const titleEl = document.getElementById('feed-dl-picker-video-title');
    if (!modal || !video) return;

    feedDlPickerState = {
        video,
        videoUrl: video.url,
        videoTitle: video.title,
        selectedQuality: '',
        reqSeq: feedDlPickerState.reqSeq
    };
    if (titleEl) titleEl.textContent = video.title;
    populatePickerAccountSelect();
    modal.style.display = 'flex';

    await fetchAndRenderPickerFormats(video);
}
