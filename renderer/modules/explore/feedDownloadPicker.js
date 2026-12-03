import { appEvents } from '../../core/eventBus.js';
import { escapeHtml } from '../utils.js';

let feedDlPickerState = { videoUrl: '', videoTitle: '', selectedQuality: '' };

const FALLBACK_RESOLUTIONS = [
    { height: 1080, quality: '1080p', label: '1080p Full HD', sizeStr: '' },
    { height: 720, quality: '720p', label: '720p HD', sizeStr: '' },
    { height: 480, quality: '480p', label: '480p SD', sizeStr: '' },
    { height: 360, quality: '360p', label: '360p', sizeStr: '' },
    { height: 0, quality: 'MP3', label: 'Audio MP3', sizeStr: '' }
];

export function initFeedDownloadPicker() {
    const modal = document.getElementById('feed-dl-picker-modal');
    const btnClose = document.getElementById('btn-close-feed-dl-picker');
    const btnCancel = document.getElementById('btn-feed-dl-picker-cancel');
    const btnStart = document.getElementById('btn-feed-dl-picker-start');

    if (!modal) return;

    const closeModal = () => { modal.style.display = 'none'; };

    if (btnClose) btnClose.addEventListener('click', closeModal);
    if (btnCancel) btnCancel.addEventListener('click', closeModal);

    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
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

export async function openFeedDownloadPicker(video) {
    const modal = document.getElementById('feed-dl-picker-modal');
    const titleEl = document.getElementById('feed-dl-picker-video-title');
    const loadingEl = document.getElementById('feed-dl-picker-loading');
    const errorEl = document.getElementById('feed-dl-picker-error');
    const optionsEl = document.getElementById('feed-dl-picker-options');
    const btnStart = document.getElementById('btn-feed-dl-picker-start');

    if (!modal) return;

    feedDlPickerState = { videoUrl: video.url, videoTitle: video.title, selectedQuality: '' };
    if (titleEl) titleEl.textContent = video.title;
    if (loadingEl) loadingEl.style.display = 'flex';
    if (errorEl) { errorEl.style.display = 'none'; errorEl.innerHTML = ''; }
    if (optionsEl) { optionsEl.style.display = 'none'; optionsEl.innerHTML = ''; }
    if (btnStart) { btnStart.disabled = true; }

    modal.style.display = 'flex';

    try {
        const res = await window.electronAPI.getVideoFormats(video.url);
        if (loadingEl) loadingEl.style.display = 'none';

        if (res && !res.success && res.error && res.errorCode && res.errorCode !== 'GENERIC') {
            if (errorEl) {
                errorEl.innerHTML = `<strong>${escapeHtml(res.error)}</strong><br>${escapeHtml(res.errorDetail || '')}`;
                errorEl.style.display = 'block';
            }
            return;
        }

        if (res && res.resolutions && res.resolutions.length > 0) {
            renderPickerOptions(res.resolutions);
        } else {
            renderPickerOptions(FALLBACK_RESOLUTIONS);
        }
    } catch (err) {
        if (loadingEl) loadingEl.style.display = 'none';
        console.warn('Format fetch notice:', err);
        renderPickerOptions(FALLBACK_RESOLUTIONS);
    }
}
