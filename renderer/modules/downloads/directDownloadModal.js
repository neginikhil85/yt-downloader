import { byId } from '../../core/domUtils.js';
import { appEvents } from '../../core/eventBus.js';
import { state, subscribeSettings } from '../state.js';
import { escapeHtml } from '../utils.js';
import { changeSaveLocation } from './downloadLocationControls.js';
import {
    FALLBACK_OPTIONS,
    buildQualityOptions,
    formatDuration,
    parseDownloadInput,
    pickDefaultQuality,
    renderQualityOptions,
    renderQualitySkeleton
} from './directDownloadQualities.js';

const FETCH_DEBOUNCE_MS = 450;
const SPINNER_HTML = '<span class="ddl-spinner" aria-hidden="true"></span>';

const ui = {};
let fetchSeq = 0;
let debounceTimer = null;
let current = createEmptySelection();

function createEmptySelection() {
    return { url: '', title: '', isPlaylist: false, loading: false, options: [], selectedQuality: '' };
}

function cacheDom() {
    Object.assign(ui, {
        modal: byId('quick-dl-modal'),
        input: byId('quick-url-input'),
        btnPaste: byId('btn-ddl-paste'),
        btnClose: byId('btn-close-modal'),
        btnCancel: byId('btn-modal-cancel'),
        btnStart: byId('btn-modal-start'),
        startLabel: byId('ddl-start-label'),
        preview: byId('ddl-preview'),
        thumbImg: byId('ddl-thumb-img'),
        duration: byId('ddl-duration'),
        videoTitle: byId('ddl-video-title'),
        videoSub: byId('ddl-video-sub'),
        status: byId('ddl-status'),
        qualitySection: byId('ddl-quality-section'),
        videoOptions: byId('ddl-video-options'),
        audioOptions: byId('ddl-audio-options'),
        saveChip: byId('ddl-save-chip'),
        savePath: byId('ddl-save-path')
    });
    return Boolean(ui.modal && ui.input && ui.btnStart);
}

function setStatus(kind = '', html = '') {
    if (!ui.status) return;
    ui.status.className = `ddl-status${kind ? ` ${kind}` : ''}`;
    ui.status.innerHTML = html;
    ui.status.style.display = html ? 'flex' : 'none';
}

function renderSavePath(settings = state.userSettings) {
    const savePath = settings?.savePath || '';
    if (ui.savePath) ui.savePath.textContent = savePath || 'Default folder';
    if (ui.saveChip) ui.saveChip.title = savePath ? `Saving to: ${savePath} — click to change` : 'Choose download folder';
}

function updateStartButton() {
    const selected = current.options.find((o) => o.quality === current.selectedQuality);
    ui.btnStart.disabled = !current.url || !selected || current.loading;
    if (ui.startLabel) ui.startLabel.textContent = selected ? `Download ${selected.label}` : 'Download';
}

function selectQuality(quality) {
    current.selectedQuality = quality;
    ui.modal.querySelectorAll('.ddl-quality-option').forEach((el) => {
        el.classList.toggle('selected', el.dataset.quality === quality);
    });
    updateStartButton();
}

function showQualities(options) {
    current.options = options;
    current.selectedQuality = pickDefaultQuality(options, state.userSettings?.defaultQuality);
    renderQualityOptions(ui.videoOptions, options.filter((o) => o.height > 0), current.selectedQuality, selectQuality);
    renderQualityOptions(ui.audioOptions, options.filter((o) => o.height === 0), current.selectedQuality, selectQuality);
    ui.qualitySection.style.display = 'flex';
    updateStartButton();
}

function showPreview({ title, thumbnail, duration, resolutions = [] }) {
    const topHeight = resolutions.reduce((max, r) => Math.max(max, r.height || 0), 0);
    const videoCount = resolutions.filter((r) => r.height > 0).length;
    ui.videoTitle.textContent = title || 'YouTube Video';
    ui.videoSub.textContent = `${videoCount} video qualit${videoCount === 1 ? 'y' : 'ies'} · up to ${topHeight}p`;
    ui.duration.textContent = formatDuration(duration);
    const safeThumb = typeof thumbnail === 'string' && /^https:\/\//i.test(thumbnail) ? thumbnail : '';
    ui.thumbImg.style.display = safeThumb ? 'block' : 'none';
    if (safeThumb) ui.thumbImg.src = safeThumb;
    else ui.thumbImg.removeAttribute('src');
    ui.preview.style.display = 'flex';
}

function resetResults() {
    fetchSeq++;
    clearTimeout(debounceTimer);
    current = createEmptySelection();
    ui.preview.style.display = 'none';
    ui.qualitySection.style.display = 'none';
    setStatus();
    updateStartButton();
}

function showFormatError(res) {
    const reason = res?.error
        ? `<strong>${escapeHtml(res.error)}</strong>${res.errorDetail ? `<br>${escapeHtml(res.errorDetail)}` : ''}`
        : 'Couldn\'t read the available qualities for this link.';
    setStatus('error', `<div>${reason}<div class="ddl-status-hint">You can still try one of the standard qualities below.</div></div>`);
}

async function loadFormats(parsed) {
    const seq = ++fetchSeq;
    current = { ...createEmptySelection(), url: parsed.url, isPlaylist: parsed.isPlaylist };
    ui.preview.style.display = 'none';

    if (parsed.isPlaylist) {
        current.title = 'YouTube Playlist';
        setStatus('info', '<div><strong>Playlist link detected</strong><div class="ddl-status-hint">Every video in this playlist will be downloaded in the quality you pick.</div></div>');
        showQualities(FALLBACK_OPTIONS);
        return;
    }

    current.loading = true;
    setStatus('loading', `${SPINNER_HTML}<span>Fetching available qualities…</span>`);
    renderQualitySkeleton(ui.videoOptions, 4);
    renderQualitySkeleton(ui.audioOptions, 2);
    ui.qualitySection.style.display = 'flex';
    updateStartButton();

    let res = null;
    try {
        res = await window.electronAPI.getVideoFormats(parsed.url);
    } catch (err) {
        console.warn('Direct download format fetch failed:', err);
    }
    if (seq !== fetchSeq) return;
    current.loading = false;

    if (res?.success && res.resolutions?.some((r) => r.height > 0)) {
        current.title = res.title || '';
        setStatus();
        showPreview(res);
        showQualities(buildQualityOptions(res.resolutions));
        return;
    }

    showFormatError(res);
    showQualities(FALLBACK_OPTIONS);
}

function handleInputChange({ immediate = false } = {}) {
    clearTimeout(debounceTimer);
    const raw = ui.input.value.trim();
    const parsed = parseDownloadInput(raw);

    if (!parsed) {
        resetResults();
        if (raw) setStatus('error', 'That doesn\'t look like a link. Paste a YouTube URL or an 11-character video ID.');
        return;
    }
    if (parsed.url === current.url) return;

    // Drop stale results so Enter can't download the previous link while the new one is pending.
    resetResults();
    if (immediate) loadFormats(parsed);
    else debounceTimer = setTimeout(() => loadFormats(parsed), FETCH_DEBOUNCE_MS);
}

async function pasteFromClipboard() {
    try {
        const text = await navigator.clipboard.readText();
        if (text) {
            ui.input.value = text.trim();
            handleInputChange({ immediate: true });
        }
    } catch (err) {
        console.warn('Clipboard read failed:', err);
    }
    ui.input.focus();
}

function closeModal() {
    ui.modal.style.display = 'none';
}

function startDownload() {
    if (ui.btnStart.disabled) return;
    appEvents.emit('download:start', {
        url: current.url,
        title: current.title || (current.isPlaylist ? 'YouTube Playlist' : 'YouTube Video'),
        formatPreset: current.selectedQuality
    });
    closeModal();
    ui.input.value = '';
    resetResults();
}

export function openDirectDownloadModal() {
    if (!ui.modal) return;
    ui.modal.style.display = 'flex';
    renderSavePath();
    if (!ui.input.value.trim()) resetResults();
    ui.input.focus();
    ui.input.select();
}

function bindModalEvents() {
    ui.input.addEventListener('input', () => handleInputChange());
    ui.input.addEventListener('paste', () => setTimeout(() => handleInputChange({ immediate: true }), 0));
    ui.input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (!ui.btnStart.disabled) startDownload();
        else handleInputChange({ immediate: true });
    });

    ui.btnPaste?.addEventListener('click', pasteFromClipboard);
    ui.btnClose?.addEventListener('click', closeModal);
    ui.btnCancel?.addEventListener('click', closeModal);
    ui.btnStart.addEventListener('click', startDownload);
    ui.saveChip?.addEventListener('click', () => {
        changeSaveLocation().catch((err) => console.error('Change download location failed:', err));
    });

    ui.modal.addEventListener('mousedown', (e) => {
        if (e.target === ui.modal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && ui.modal.style.display === 'flex') closeModal();
    });
}

export function initDirectDownloadModal() {
    if (!cacheDom()) return;
    bindModalEvents();
    subscribeSettings(renderSavePath);
    renderSavePath();
    byId('btn-quick-download')?.addEventListener('click', openDirectDownloadModal);
    byId('btn-empty-quick-dl')?.addEventListener('click', openDirectDownloadModal);
}
