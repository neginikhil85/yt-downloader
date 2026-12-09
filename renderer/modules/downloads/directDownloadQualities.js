import { escapeHtml } from '../utils.js';

const AUDIO_OPTIONS = [
    { quality: 'MP3', height: 0, label: 'MP3', tag: 'Audio', meta: 'Best quality' },
    { quality: 'M4A', height: 0, label: 'M4A', tag: 'Audio', meta: 'Original AAC' }
];

// Used when real formats can't be fetched (playlists, network/auth errors).
export const FALLBACK_OPTIONS = [
    { quality: 'best', height: 99999, label: 'Best', tag: 'MAX', meta: 'Highest available' },
    { quality: '1080p', height: 1080, label: '1080p', tag: 'Full HD', meta: 'MP4' },
    { quality: '720p', height: 720, label: '720p', tag: 'HD', meta: 'MP4' },
    { quality: '480p', height: 480, label: '480p', tag: 'SD', meta: 'Smaller file' },
    { quality: '360p', height: 360, label: '360p', tag: 'SD', meta: 'Fast download' },
    { quality: '240p', height: 240, label: '240p', tag: 'Low', meta: 'Data saver' },
    ...AUDIO_OPTIONS
];

const QUALITY_TAGS = [[2160, '4K'], [1440, '2K'], [1080, 'Full HD'], [720, 'HD'], [1, 'SD']];
const VIDEO_ID_PATTERN = /^[\w-]{11}$/;
const YOUTUBE_HOST_PATTERN = /(^|\.)(youtube\.com|youtube-nocookie\.com)$/i;

function qualityTag(height) {
    return QUALITY_TAGS.find(([min]) => height >= min)?.[1] || '';
}

export function formatApproxSize(bytes) {
    if (!bytes || bytes <= 0) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return `~${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function formatDuration(totalSeconds) {
    const seconds = Math.floor(Number(totalSeconds) || 0);
    if (seconds <= 0) return '';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = String(seconds % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * Normalizes a pasted link / video ID into a clean download URL.
 * Watch links that also carry `list=` are reduced to the single video.
 */
export function parseDownloadInput(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;
    if (VIDEO_ID_PATTERN.test(text)) {
        return { url: `https://www.youtube.com/watch?v=${text}`, isPlaylist: false };
    }

    let parsed;
    try {
        parsed = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    } catch (_) {
        return null;
    }
    if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname.includes('.')) return null;

    if (/(^|\.)youtu\.be$/i.test(parsed.hostname)) {
        const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
        return VIDEO_ID_PATTERN.test(id) ? { url: `https://www.youtube.com/watch?v=${id}`, isPlaylist: false } : null;
    }

    if (YOUTUBE_HOST_PATTERN.test(parsed.hostname)) {
        const videoId = parsed.searchParams.get('v');
        const listId = parsed.searchParams.get('list');
        if (videoId && VIDEO_ID_PATTERN.test(videoId)) {
            return { url: `https://www.youtube.com/watch?v=${videoId}`, isPlaylist: false };
        }
        if (listId) {
            return { url: `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`, isPlaylist: true };
        }
    }

    return { url: parsed.href, isPlaylist: false };
}

/**
 * Converts `getVideoFormats` resolutions into quality tiles with approximate
 * total size (video stream + best audio stream).
 */
export function buildQualityOptions(resolutions = []) {
    const audioBytes = resolutions.find((r) => r.quality === 'MP3')?.sizeBytes || 0;
    const videos = resolutions
        .filter((r) => r.height > 0)
        .map((r) => {
            const meta = [];
            if (r.fps > 30) meta.push(`${Math.round(r.fps)}fps`);
            meta.push(formatApproxSize(r.sizeBytes ? r.sizeBytes + audioBytes : 0) || 'MP4');
            return { quality: r.quality, height: r.height, label: r.quality, tag: qualityTag(r.height), meta: meta.join(' · ') };
        });
    const audioSize = formatApproxSize(audioBytes);
    const audio = AUDIO_OPTIONS.map((o) => ({ ...o, meta: audioSize || o.meta }));
    return [...videos, ...audio];
}

/**
 * Picks the tile matching the user's default quality setting, falling back
 * to the highest resolution that doesn't exceed it.
 */
export function pickDefaultQuality(options, preferred = '1080p') {
    const videos = options.filter((o) => o.height > 0);
    if (preferred === 'MP3') return 'MP3';
    if (preferred === 'best') return (options.find((o) => o.quality === 'best') || videos[0] || options[0])?.quality || '';
    const target = parseInt(preferred, 10) || 1080;
    const fit = videos.find((o) => o.height <= target);
    return (fit || videos[videos.length - 1] || options[0])?.quality || '';
}

export function renderQualityOptions(container, options, selectedQuality, onSelect) {
    if (!container) return;
    container.innerHTML = '';
    for (const opt of options) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ddl-quality-option${opt.quality === selectedQuality ? ' selected' : ''}`;
        btn.dataset.quality = opt.quality;
        btn.innerHTML = `
            <span class="ddl-q-main">${escapeHtml(opt.label)}${opt.tag ? `<span class="ddl-q-tag">${escapeHtml(opt.tag)}</span>` : ''}</span>
            <span class="ddl-q-meta">${escapeHtml(opt.meta || '')}</span>
        `;
        btn.addEventListener('click', () => onSelect(opt.quality));
        container.appendChild(btn);
    }
}

export function renderQualitySkeleton(container, count = 4) {
    if (!container) return;
    container.innerHTML = '<span class="ddl-quality-skeleton"></span>'.repeat(count);
}
