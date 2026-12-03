import { byId } from '../../../core/domUtils.js';
import { appEvents } from '../../../core/eventBus.js';
import { state } from '../../state.js';
import { escapeHtml } from '../../utils.js';

const FALLBACK_RESOLUTIONS = [
    { height: 1080, quality: '1080p', label: '1080p Full HD', sizeStr: '' },
    { height: 720, quality: '720p', label: '720p HD', sizeStr: '' },
    { height: 480, quality: '480p', label: '480p SD', sizeStr: '' },
    { height: 360, quality: '360p', label: '360p', sizeStr: '' },
    { height: 0, quality: 'MP3', label: 'Audio Only (MP3)', sizeStr: '' }
];

let selectedQuality = '1080p';
let availableResolutions = [...FALLBACK_RESOLUTIONS];
let popoverBound = false;

function closePopover() {
    const popover = byId('watch-dl-popover');
    const toggleBtn = byId('btn-watch-download');
    if (popover) popover.style.display = 'none';
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
}

function updateConfirmLabel() {
    const confirmBtn = byId('btn-watch-dl-confirm');
    if (!confirmBtn) return;
    const active = availableResolutions.find((r) => r.quality === selectedQuality);
    confirmBtn.textContent = active ? `Download ${active.quality}` : 'Download Selected';
}

function renderPopoverOptions() {
    const listEl = byId('watch-dl-options');
    if (!listEl) return;

    listEl.innerHTML = '';
    const hasCurrent = availableResolutions.some((r) => r.quality === selectedQuality);
    if (!hasCurrent) {
        const firstVideo = availableResolutions.find((r) => r.height > 0);
        selectedQuality = firstVideo ? firstVideo.quality : (availableResolutions[0]?.quality || '1080p');
    }

    availableResolutions.forEach((res) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = `watch-dl-option${res.quality === selectedQuality ? ' selected' : ''}`;
        const label = escapeHtml(res.label || res.quality);
        const sizeStr = res.sizeStr ? `<span class="watch-dl-size">${escapeHtml(res.sizeStr)}</span>` : '';
        row.innerHTML = `
            <span class="watch-dl-radio"></span>
            <span class="watch-dl-label">${label}</span>
            ${sizeStr}
        `;
        row.addEventListener('click', (e) => {
            e.stopPropagation();
            selectedQuality = res.quality;
            listEl.querySelectorAll('.watch-dl-option').forEach((o) => o.classList.remove('selected'));
            row.classList.add('selected');
            updateConfirmLabel();
        });
        listEl.appendChild(row);
    });

    updateConfirmLabel();
}

/**
 * Binds toggle, click-outside, Escape dismissal, and confirm events for the Watch Download Popover.
 */
export function initWatchDownloadPopover() {
    if (popoverBound) return;
    popoverBound = true;

    const btnToggle = byId('btn-watch-download');
    const btnClose = byId('btn-watch-dl-close');
    const btnConfirm = byId('btn-watch-dl-confirm');
    const popover = byId('watch-dl-popover');

    btnToggle?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!popover) return;
        const isOpen = popover.style.display === 'block';
        if (isOpen) {
            closePopover();
        } else {
            renderPopoverOptions();
            popover.style.display = 'block';
            btnToggle.setAttribute('aria-expanded', 'true');
        }
    });

    btnClose?.addEventListener('click', (e) => {
        e.stopPropagation();
        closePopover();
    });

    btnConfirm?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!state.currentVideoData?.url || !selectedQuality) return;
        closePopover();
        appEvents.emit('download:start', {
            url: state.currentVideoData.url,
            title: state.currentVideoData.title,
            formatPreset: selectedQuality
        });
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.watch-dl-anchor')) closePopover();
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closePopover();
    });
}

/**
 * Updates available resolutions displayed inside the anchored Watch Download Popover.
 */
export function setWatchDownloadResolutions(resolutions = []) {
    availableResolutions = Array.isArray(resolutions) && resolutions.length > 0
        ? resolutions
        : [...FALLBACK_RESOLUTIONS];
    selectedQuality = (availableResolutions.find((r) => r.height === 1080) ||
        availableResolutions.find((r) => r.height > 0) ||
        availableResolutions[0])?.quality || '1080p';
    renderPopoverOptions();
}

/**
 * Toggles YouTube Watch pills vs Local File action pills based on playback mode.
 */
export function syncWatchActionPills(item, isLocal = false) {
    initWatchDownloadPopover();
    closePopover();

    const ytActions = byId('watch-yt-actions');
    const localActions = byId('player-local-actions');

    if (isLocal) {
        if (ytActions) ytActions.style.display = 'none';
        if (localActions) localActions.style.display = 'flex';

        const btnOpenExternal = byId('btn-player-open-external');
        const btnFinder = byId('btn-player-reveal-finder');
        if (btnOpenExternal) {
            btnOpenExternal.onclick = () => window.electronAPI.openFile(item?.fullPath);
        }
        if (btnFinder) {
            btnFinder.textContent = navigator.userAgent.includes('Mac') ? 'Reveal in Finder' : 'Show in Folder';
            btnFinder.onclick = () => window.electronAPI.openInFinder(item?.fullPath);
        }
        return;
    }

    if (ytActions) ytActions.style.display = 'flex';
    if (localActions) localActions.style.display = 'none';

    const btnShare = byId('btn-watch-share');
    const btnBrowser = byId('btn-watch-open-browser');

    if (btnShare) {
        const label = btnShare.querySelector('.watch-pill-label');
        if (label) label.textContent = 'Copy Link';
        btnShare.onclick = async () => {
            if (!item?.url) return;
            try {
                await navigator.clipboard.writeText(item.url);
                if (label) label.textContent = 'Copied!';
                setTimeout(() => { if (label) label.textContent = 'Copy Link'; }, 1500);
            } catch (_) {}
        };
    }

    if (btnBrowser) {
        btnBrowser.onclick = () => {
            if (item?.url) appEvents.emit('browser:open-url', { url: item.url });
        };
    }
}
