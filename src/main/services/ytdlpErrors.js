/**
 * Classifies yt-dlp CLI error output into structured, user-readable reasons.
 */

const ERROR_PATTERNS = [
    {
        code: 'MEMBERS_ONLY',
        title: 'Members-Only Video',
        regex: /available to this channel'?s members|members-only content|join this channel to get access|subscriber_only/i,
        buildDetail: (line) => {
            const tierMatch = line.match(/on level:\s*([^.]+(?:\([^)]+\))?)/i);
            const tierNote = tierMatch ? `Required level: ${tierMatch[1].trim()}. ` : '';
            return `${tierNote}YouTube restricts this content to paid channel members. If you are already a member, sign in via Research Browser and enable YouTube Cookies in Preferences.`;
        }
    },
    {
        code: 'AGE_RESTRICTED',
        title: 'Age-Restricted Video',
        regex: /sign in to confirm your age|inappropriate for some users|age-restricted/i,
        buildDetail: () => 'YouTube requires an authenticated adult account for this video. Sign in via Research Browser or select a browser cookie source in Preferences.'
    },
    {
        code: 'BOT_CHECK',
        title: 'YouTube Sign-In Verification Required',
        regex: /sign in to confirm you.?re not a bot/i,
        buildDetail: () => 'YouTube requested session verification. Sign in via Research Browser or configure YouTube Cookies in Preferences and retry.'
    },
    {
        code: 'PRIVATE_VIDEO',
        title: 'Private Content',
        regex: /private video|this video is private|this playlist is private/i,
        buildDetail: () => 'This video or playlist is marked Private by the uploader and cannot be accessed without permission.'
    },
    {
        code: 'GEO_BLOCKED',
        title: 'Unavailable in Your Region',
        regex: /not available in your country|uploader has not made this video available/i,
        buildDetail: () => 'The uploader has restricted playback or download in this region.'
    },
    {
        code: 'UNAVAILABLE',
        title: 'Video Unavailable',
        regex: /video unavailable|no longer available|removed by the uploader|playlist does not exist/i,
        buildDetail: (line) => line || 'This video or playlist is no longer available on YouTube.'
    }
];

/**
 * Extracts the most relevant ERROR line from yt-dlp stderr/message output.
 */
function extractErrorLine(rawText) {
    const lines = String(rawText || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

    const explicitErr = [...lines].reverse().find((l) => /^ERROR:/i.test(l));
    const chosen = explicitErr || lines[lines.length - 1] || 'Unable to load YouTube stream.';
    return chosen.replace(/^ERROR:\s*(?:\[[^\]]+\]\s*[a-zA-Z0-9_-]+:\s*)?/i, '').trim();
}

/**
 * Maps raw yt-dlp error/stderr text into { code, title, userMessage, detail }.
 */
function classifyYtDlpError(rawText) {
    const text = String(rawText || '');
    const cleanLine = extractErrorLine(text);

    for (const rule of ERROR_PATTERNS) {
        if (rule.regex.test(text) || rule.regex.test(cleanLine)) {
            return {
                code: rule.code,
                title: rule.title,
                userMessage: rule.title,
                detail: rule.buildDetail(cleanLine)
            };
        }
    }

    return {
        code: 'GENERIC',
        title: 'Stream Unavailable',
        userMessage: cleanLine || 'Stream Unavailable',
        detail: cleanLine || 'Could not resolve playable media stream from YouTube.'
    };
}

module.exports = {
    classifyYtDlpError,
    extractErrorLine
};
