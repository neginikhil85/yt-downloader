const { formatProxiedStreamUrl } = require('../../network/localStreamProxy');

const langDisplayNames = typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'language' })
    : null;

function normalizeBaseLanguage(lang) {
    if (!lang || typeof lang !== 'string') return '';
    return lang.trim().toLowerCase().split(/[-_]/)[0];
}

function isDirectHttpFormat(f) {
    if (!f || !f.url) return false;
    if (!f.protocol) return true;
    return f.protocol === 'http' || f.protocol === 'https';
}

function isDubbedTrack(f) {
    const note = String(f?.format_note || '').toLowerCase();
    if (/\bdubbed\b/.test(note)) return true;
    return typeof f?.language_preference === 'number' && f.language_preference < 0;
}

function scoreAudioTrack(f, videoLang) {
    let score = 0;
    const note = String(f.format_note || '').toLowerCase();
    const videoBase = normalizeBaseLanguage(videoLang);
    const trackBase = normalizeBaseLanguage(f.language);

    if (/\boriginal\b/.test(note)) score += 1000;
    if (/\bdefault\b/.test(note)) score += 400;
    if (videoBase && trackBase && videoBase === trackBase) score += 600;
    if (typeof f.language_preference === 'number') score += f.language_preference * 50;
    if (isDubbedTrack(f)) score -= 2000;

    if (f.ext === 'webm' || f.ext === 'm4a') score += 30;
    if (f.filesize || f.filesize_approx) score += 10;
    score += Math.min(Number(f.abr || f.tbr || 0), 512) / 10;

    return score;
}

function pickBestAudioFormat(formats = [], videoLang = '') {
    const audioOnly = formats.filter(
        (f) => f && f.url && f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none')
    );
    if (audioOnly.length === 0) return null;

    const directCandidates = audioOnly.filter(isDirectHttpFormat);
    const pool = directCandidates.length > 0
        ? directCandidates
        : audioOnly.filter((f) => !f.protocol || f.protocol.startsWith('http'));
    const candidates = pool.length > 0 ? pool : audioOnly;

    let best = candidates[0];
    let bestScore = scoreAudioTrack(best, videoLang);
    for (let i = 1; i < candidates.length; i++) {
        const s = scoreAudioTrack(candidates[i], videoLang);
        if (s > bestScore) {
            best = candidates[i];
            bestScore = s;
        }
    }
    return best;
}

function pickBestMuxedFormat(formats = [], height, videoLang = '') {
    const videoBase = normalizeBaseLanguage(videoLang);
    const muxed = formats.filter((mf) => {
        if (
            !mf ||
            mf.height !== height ||
            !mf.vcodec ||
            mf.vcodec === 'none' ||
            !mf.acodec ||
            mf.acodec === 'none' ||
            !isDirectHttpFormat(mf) ||
            isDubbedTrack(mf)
        ) {
            return false;
        }
        const trackBase = normalizeBaseLanguage(mf.language);
        const note = String(mf.format_note || '');
        const explicitlyOriginal = /\boriginal\b/i.test(note) || (typeof mf.language_preference === 'number' && mf.language_preference > 0);
        if (videoBase && trackBase && trackBase !== videoBase && !explicitlyOriginal) {
            return false;
        }
        return true;
    });
    if (muxed.length === 0) return null;

    let best = muxed[0];
    let bestScore = scoreAudioTrack(best, videoLang);
    for (let i = 1; i < muxed.length; i++) {
        const s = scoreAudioTrack(muxed[i], videoLang);
        if (s > bestScore) {
            best = muxed[i];
            bestScore = s;
        }
    }
    return best;
}

function formatAudioTrackLabel(f, videoLang = '', isDefault = false) {
    const rawLang = f?.language || (isDefault ? videoLang : '');
    const base = normalizeBaseLanguage(rawLang);
    let name = '';
    if (base && langDisplayNames) {
        try {
            name = langDisplayNames.of(rawLang) || langDisplayNames.of(base) || '';
        } catch (_) {}
    }
    if (!name) {
        name = rawLang ? rawLang.toUpperCase() : 'Original';
    }
    const note = String(f?.format_note || '');
    const isOrig = /\boriginal\b/i.test(note) ||
        (typeof f?.language_preference === 'number' && f.language_preference > 0) ||
        (base && base === normalizeBaseLanguage(videoLang) && !isDubbedTrack(f)) ||
        isDefault;
    return isOrig && name !== 'Original' ? `${name} (Original)` : name;
}

function extractAudioTracks(formats = [], videoLang = '', bestAudio = null) {
    const audioOnly = formats.filter(
        (f) => f && f.url && f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none')
    );
    if (audioOnly.length === 0) return [];

    const directCandidates = audioOnly.filter(isDirectHttpFormat);
    const pool = directCandidates.length > 0
        ? directCandidates
        : audioOnly.filter((f) => !f.protocol || f.protocol.startsWith('http'));
    const candidates = pool.length > 0 ? pool : audioOnly;

    const byLang = new Map();
    for (const f of candidates) {
        const key = normalizeBaseLanguage(f.language) || 'default';
        const existing = byLang.get(key);
        if (!existing || scoreAudioTrack(f, videoLang) > scoreAudioTrack(existing, videoLang)) {
            byLang.set(key, f);
        }
    }

    const defaultKey = bestAudio ? (normalizeBaseLanguage(bestAudio.language) || 'default') : null;
    const tracks = Array.from(byLang.entries()).map(([key, f]) => {
        const isDefault = defaultKey ? key === defaultKey : f === bestAudio;
        return {
            key,
            language: f.language || videoLang || '',
            label: formatAudioTrackLabel(f, videoLang, isDefault),
            isDefault,
            isDubbed: isDubbedTrack(f),
            abr: f.abr || f.tbr || 0,
            audioUrl: formatProxiedStreamUrl(f.url)
        };
    });

    tracks.sort((a, b) => {
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
        return a.label.localeCompare(b.label);
    });

    return tracks;
}

module.exports = {
    pickBestAudioFormat,
    pickBestMuxedFormat,
    extractAudioTracks
};