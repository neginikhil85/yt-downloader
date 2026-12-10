const path = require('path');

function isPlaylistUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
        const parsed = new URL(url.trim());
        const host = parsed.hostname.toLowerCase();
        if (!host.includes('youtube.com') && !host.includes('youtu.be')) return false;
        const listId = parsed.searchParams.get('list');
        if (!listId) return false;
        return parsed.pathname.includes('/playlist') || !parsed.searchParams.get('v');
    } catch (_) {
        return false;
    }
}

function cleanVideoTitleFromPath(filePath) {
    if (!filePath) return '';
    const base = path.basename(filePath);
    return base
        .replace(/\.f\d+\.(mp4|m4a|webm|mkv)$/i, '')
        .replace(/\.(mp4|m4a|webm|mkv|mp3|part)$/i, '')
        .trim();
}

function computeOverallPercent(taskState, itemPercent) {
    if (!taskState.isPlaylist || !taskState.playlistTotal || taskState.playlistTotal <= 0) {
        return itemPercent;
    }
    const idx = Math.max(1, taskState.playlistIndex || 1);
    const completedBefore = Math.min(taskState.playlistTotal, idx - 1);
    const ratio = (completedBefore + (Math.max(0, Math.min(100, itemPercent)) / 100)) / taskState.playlistTotal;
    return Math.min(100, Math.max(0, Number((ratio * 100).toFixed(1))));
}

function buildProgressPayload(taskState, downloadId, overrides = {}) {
    const itemPercent = overrides.percent !== undefined ? overrides.percent : (taskState.lastItemPercent || 0);
    const overallPercent = computeOverallPercent(taskState, itemPercent);
    return {
        downloadId,
        status: 'downloading',
        percent: itemPercent,
        overallPercent,
        isPlaylist: Boolean(taskState.isPlaylist),
        playlistTitle: taskState.playlistTitle || '',
        playlistIndex: taskState.playlistIndex || 0,
        playlistTotal: taskState.playlistTotal || 0,
        currentItemTitle: taskState.currentItemTitle || '',
        ...overrides
    };
}

function parseYtDlpStdoutLine(line, taskState, targetDir) {
    const trimmed = String(line || '').trim();
    if (!trimmed) return null;

    const plTitleMatch = trimmed.match(/^\[download\]\s+Downloading playlist:\s+(.+)$/i);
    if (plTitleMatch) {
        taskState.isPlaylist = true;
        taskState.playlistTitle = plTitleMatch[1].trim();
        return { kind: 'meta' };
    }

    const itemMatch = trimmed.match(/^\[(?:download|youtube:tab)\](?:[^:]*:)?\s+Downloading (?:item|video)\s+(\d+)\s+of\s+(\d+)/i);
    if (itemMatch) {
        taskState.isPlaylist = true;
        taskState.playlistIndex = parseInt(itemMatch[1], 10) || 1;
        taskState.playlistTotal = parseInt(itemMatch[2], 10) || 0;
        taskState.lastItemPercent = 0;
        return { kind: 'meta' };
    }

    const destMatch = trimmed.match(/^\[Merger\]\s+Merging formats into "(.+)"/) ||
        trimmed.match(/^\[download\]\s+Destination:\s+(.+)/) ||
        trimmed.match(/^\[download\]\s+(.+)\s+has already been downloaded/);
    if (destMatch) {
        let raw = destMatch[1].replace(/^"+|"+$/g, '').trim();
        if (!path.isAbsolute(raw)) {
            raw = path.join(targetDir, raw);
        }
        if (!/\.f\d+\.(mp4|m4a|webm)$/i.test(raw) || !taskState.downloadedFilePath) {
            taskState.downloadedFilePath = raw;
        }
        const itemTitle = cleanVideoTitleFromPath(raw);
        if (itemTitle) {
            taskState.currentItemTitle = itemTitle;
        }
        if (/has already been downloaded/i.test(trimmed)) {
            taskState.lastItemPercent = 100;
            return { kind: 'progress', percent: 100, speed: 'Already downloaded', eta: '00:00' };
        }
        return { kind: 'meta' };
    }

    const progMatch = trimmed.match(/\[download\]\s+([\d.]+)%\s+of\s+~?([\d.]+\w+)\s+at\s+([\d.]+\w+\/s)\s+ETA\s+([\d:]+)/);
    if (progMatch) {
        const percent = parseFloat(progMatch[1]);
        taskState.lastItemPercent = percent;
        return {
            kind: 'progress',
            percent,
            totalSize: progMatch[2],
            speed: progMatch[3],
            eta: progMatch[4]
        };
    }

    const doneMatch = trimmed.match(/\[download\]\s+100%\s+of\s+~?([\d.]+\w+)/);
    if (doneMatch) {
        taskState.lastItemPercent = 100;
        return {
            kind: 'progress',
            percent: 100,
            totalSize: doneMatch[1],
            speed: 'Processing...',
            eta: '00:00'
        };
    }

    return null;
}

module.exports = {
    isPlaylistUrl,
    buildProgressPayload,
    parseYtDlpStdoutLine
};