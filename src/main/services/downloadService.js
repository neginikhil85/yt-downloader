const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const { YT_DLP_PATH, FFMPEG_DIR } = require('../config/paths');
const { getExtractorArgs } = require('../config/ytDlpConfig');
const { getYtCookieArgs } = require('./youtubeCookies');
const { classifyYtDlpError } = require('./ytdlpErrors');
const { getTreeKillableSpawnOptions, killProcessTree } = require('../utils/processTree');
const {
    isPlaylistUrl,
    buildProgressPayload,
    parseYtDlpStdoutLine
} = require('./downloadProgressParser');

const activeDownloads = new Map();

function resolveTargetDir(savePath) {
    const targetDir = savePath || path.join(app.getPath('downloads'), 'YT_Downloads');
    if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
    }
    return targetDir;
}

function buildFormatArgs(formatPreset) {
    if (formatPreset === 'MP3' || formatPreset === 'audio') {
        return ['-f', 'ba/best', '-x', '--audio-format', 'mp3', '--audio-quality', '0'];
    }
    if (formatPreset === 'M4A') {
        return ['-f', 'ba/best', '-x', '--audio-format', 'm4a'];
    }
    const heightMatch = String(formatPreset).match(/(\d+)/);
    if (heightMatch) {
        const h = parseInt(heightMatch[1], 10);
        return ['-f', `bestvideo[height<=${h}]+bestaudio/best[height<=${h}][protocol*=m3u8]/best[height<=${h}]/18/best`, '--merge-output-format', 'mp4'];
    }
    return ['-f', 'bestvideo+bestaudio/best[protocol*=m3u8]/best', '--merge-output-format', 'mp4'];
}

function createTaskState(child, { url, targetDir, formatPreset }) {
    return {
        child,
        url,
        savePath: targetDir,
        formatPreset,
        isPlaylist: isPlaylistUrl(url),
        playlistTitle: '',
        playlistIndex: 0,
        playlistTotal: 0,
        currentItemTitle: '',
        lastItemPercent: 0,
        stdoutRemainder: '',
        downloadedFilePath: '',
        stderrBuffer: '',
        isPaused: false,
        isCancelled: false
    };
}

function isStopRequested(taskState) {
    return taskState.isPaused || taskState.isCancelled;
}

function findLatestMediaFile(targetDir) {
    try {
        let latestFile = '';
        let latestMtime = 0;
        for (const f of fs.readdirSync(targetDir)) {
            if (!/\.(mp4|mkv|webm|mp3|m4a)$/i.test(f)) continue;
            const full = path.join(targetDir, f);
            const st = fs.statSync(full);
            if (st.mtimeMs > latestMtime) {
                latestMtime = st.mtimeMs;
                latestFile = full;
            }
        }
        return latestFile;
    } catch (e) {
        console.error('File scan error:', e);
        return '';
    }
}

function resolveFinalFilePath(taskState, targetDir) {
    let finalPath = taskState.downloadedFilePath || '';
    // Clean temp extension if present (.f137.mp4 -> .mp4)
    if (finalPath && /\.f\d+\.(mp4|m4a|webm)$/i.test(finalPath)) {
        finalPath = finalPath.replace(/\.f\d+\.(mp4|m4a|webm)$/i, '.$1');
    }
    // Fallback scan if file does not exist directly (due to title character sanitization like '|')
    if (!finalPath || !fs.existsSync(finalPath)) {
        finalPath = findLatestMediaFile(targetDir) || finalPath;
    }
    return finalPath;
}

function buildErrorPayload(taskState, downloadId, code) {
    const classified = classifyYtDlpError(taskState.stderrBuffer || `Process exited with code ${code}`);
    return {
        overallPercent: 100,
        isPlaylist: Boolean(taskState.isPlaylist),
        playlistTitle: taskState.playlistTitle || '',
        playlistIndex: taskState.playlistTotal || taskState.playlistIndex || 0,
        playlistTotal: taskState.playlistTotal || 0,
        currentItemTitle: taskState.currentItemTitle || '',
        downloadId,
        status: 'error',
        error: classified.userMessage === 'Stream Unavailable' ? `Process exited with code ${code}` : classified.userMessage,
        errorDetail: classified.detail,
        errorCode: classified.code
    };
}

function attachStdoutHandler(event, taskState, downloadId, targetDir) {
    taskState.child.stdout.on('data', (chunk) => {
        if (isStopRequested(taskState)) return;
        const combined = taskState.stdoutRemainder + chunk.toString();
        const lines = combined.split(/\r?\n|\r/);
        taskState.stdoutRemainder = lines.pop() || '';

        for (const line of lines) {
            const parsed = parseYtDlpStdoutLine(line, taskState, targetDir);
            if (!parsed) continue;
            if (parsed.kind === 'progress') {
                event.sender.send('download-progress', buildProgressPayload(taskState, downloadId, {
                    percent: parsed.percent,
                    totalSize: parsed.totalSize,
                    speed: parsed.speed,
                    eta: parsed.eta
                }));
            } else if (parsed.kind === 'meta') {
                event.sender.send('download-progress', buildProgressPayload(taskState, downloadId));
            }
        }
    });
}

function attachStderrHandler(taskState) {
    taskState.child.stderr.on('data', (chunk) => {
        const text = chunk.toString();
        if (taskState.stderrBuffer.length < 16384) {
            taskState.stderrBuffer += text;
        }
        console.error('yt-dlp stderr:', text);
    });
}

function attachCloseHandler(event, taskState, downloadId, targetDir) {
    taskState.child.on('close', (code) => {
        // Only drop our own entry: a resumed task may already reuse this downloadId.
        if (activeDownloads.get(downloadId) === taskState) {
            activeDownloads.delete(downloadId);
        }

        if (taskState.isPaused) {
            event.sender.send('download-progress', { downloadId, status: 'paused' });
        } else if (taskState.isCancelled) {
            event.sender.send('download-progress', { downloadId, status: 'cancelled' });
        } else if (code === 0) {
            event.sender.send('download-progress', {
                downloadId,
                status: 'completed',
                percent: 100,
                filePath: resolveFinalFilePath(taskState, targetDir),
                saveDir: targetDir
            });
        } else {
            event.sender.send('download-progress', buildErrorPayload(taskState, downloadId, code));
        }
    });
}

/**
 * Spawns yt-dlp download process with real-time progress parsing
 */
async function startDownload(event, { downloadId, url, savePath, formatPreset }) {
    const targetDir = resolveTargetDir(savePath);
    const cookieArgs = await getYtCookieArgs();
    const args = [
        ...getExtractorArgs(),
        ...cookieArgs,
        ...buildFormatArgs(formatPreset),
        '-c', // Continue resuming partial downloads
        '--ffmpeg-location', FFMPEG_DIR,
        '-o', path.join(targetDir, '%(title)s.%(ext)s'),
        '--newline',
        '--no-warnings',
        url
    ];

    const child = spawn(YT_DLP_PATH, args, getTreeKillableSpawnOptions());
    const taskState = createTaskState(child, { url, targetDir, formatPreset });
    activeDownloads.set(downloadId, taskState);

    child.on('error', (err) => console.error('yt-dlp spawn error:', err));
    attachStdoutHandler(event, taskState, downloadId, targetDir);
    attachStderrHandler(taskState);
    attachCloseHandler(event, taskState, downloadId, targetDir);

    return { success: true, downloadId, targetDir };
}

function stopDownload(downloadId, flag) {
    const task = activeDownloads.get(downloadId);
    if (!task) return false;
    task[flag] = true;
    killProcessTree(task.child);
    activeDownloads.delete(downloadId);
    return true;
}

function pauseDownload(downloadId) {
    return stopDownload(downloadId, 'isPaused');
}

function cancelDownload(downloadId) {
    return stopDownload(downloadId, 'isCancelled');
}

function deleteDownloadFile(filePath) {
    try {
        if (filePath && fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
            return { success: true };
        }
    } catch (e) {
        console.error('Delete file error:', e);
        return { success: false, error: e.message };
    }
    return { success: true };
}

module.exports = {
    startDownload,
    pauseDownload,
    cancelDownload,
    deleteDownloadFile
};
