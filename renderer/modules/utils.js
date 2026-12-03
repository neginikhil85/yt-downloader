/**
 * Escapes HTML characters for safe template string interpolation
 */
export function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * Formats seconds into mm:ss or hh:mm:ss
 */
export function formatTime(seconds) {
    if (isNaN(seconds)) return '00:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const CHANNEL_AVATAR_PALETTE = [
    '#0f766e',
    '#1d4ed8',
    '#be123c',
    '#b45309',
    '#6d28d9',
    '#047857',
    '#4338ca',
    '#9f1239'
];

/**
 * Derives a deterministic initial letter and background color from a channel name.
 */
export function buildChannelAvatarMeta(uploader) {
    const clean = (uploader || '').trim();
    const firstChar = clean ? clean.charAt(0).toUpperCase() : 'Y';
    let hash = 0;
    for (let i = 0; i < clean.length; i++) {
        hash = ((hash << 5) - hash) + clean.charCodeAt(i);
        hash |= 0;
    }
    const bg = CHANNEL_AVATAR_PALETTE[Math.abs(hash) % CHANNEL_AVATAR_PALETTE.length];
    return { initial: escapeHtml(firstChar), bg };
}

export const MEMBERS_STAR_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
