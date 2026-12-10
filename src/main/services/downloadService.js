const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const { YT_DLP_PATH, FFMPEG_DIR } = require('../config/paths');
const { getExtractorArgs } = require('../config/ytDlpConfig');
const { getYtCookieArgs } = require('./youtubeCookies');
const { classifyYtDlpError } = require('./ytdlpErrors');
const {
    isPlaylistUrl,
    buildProgressPayload,
    parseYtDlpStdoutLine
} = require('./downloadProgressParser');

const activeDownloads = new Map();

/**
 * Spawns yt-dlp download process with real-time progress parsing
 */
async function startDownload(event, { downloadId, url, savePath, formatPreset }) {
    const targetDir = savePath || path.join(app.getPath('downloads'), 'YT_Downloads');
    if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
    }

    let formatOption = ['-f', 'bestvideo+bestaudio/best[protocol*=m3u8]/best', '--merge-output-format', 'mp4'];
    if (formatPreset === 'MP3' || formatPreset === 'audio') {
        formatOption = ['-f', 'ba/best', '-x', '--audio-format', 'mp3', '--audio-quality', '0'];
    } else if (formatPreset === 'M4A') {
        formatOption = ['-f', 'ba/best', '-x', '--audio-format', 'm4a'];
    } else {
        const heightMatch = String(formatPreset).match(/(\d+)/);
        if (heightMatch) {
            const h = parseInt(heightMatch[1], 10);
            formatOption = ['-f', `bestvideo[height<=${h}]+bestaudio/best[height<=${h}][protocol*=m3u8]/best[height<=${h}]/18/best`, '--merge-output-format', 'mp4'];
        }
    }

    const cookieArgs = await getYtCookieArgs();
    const args = [
        ...getExtractorArgs(),
        ...cookieArgs,
        ...formatOption,
        '-c', // Continue resuming partial downloads
        '--ffmpeg-location', FFMPEG_DIR,
        '-o', path.join(targetDir, '%(title)s.%(ext)s'),
        '--newline',
        '--no-warnings',
        url
    ];

    const child = spawn(YT_DLP_PATH, args);
    const taskState = {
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
    activeDownloads.set(downloadId, taskState);

    child.stdout.on('data', (chunk) => {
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

    child.stderr.on('data', (chunk) => {
        const text = chunk.toString();
        if (taskState.stderrBuffer.length < 16384) {
            taskState.stderrBuffer += text;
        }
        console.error('yt-dlp stderr:', text);
    });

    child.on('close', (code) => {
        const currentTask = activeDownloads.get(downloadId);
        activeDownloads.delete(downloadId);

        if (currentTask && currentTask.isPaused) {
            event.sender.send('download-progress', {
                downloadId,
                status: 'paused'
            });
            return;
        }

        if (currentTask && currentTask.isCancelled) {
            event.sender.send('download-progress', {
                downloadId,
                status: 'cancelled'
            });
            return;
        }

        if (code === 0) {
            let finalPath = currentTask ? currentTask.downloadedFilePath : '';
            
            // Clean temp extension if present (.f137.mp4 -> .mp4)
            if (finalPath && /\.f\d+\.(mp4|m4a|webm)$/i.test(finalPath)) {
                finalPath = finalPath.replace(/\.f\d+\.(mp4|m4a|webm)$/i, '.$1');
            }

            // Fallback scan if file does not exist directly (due to title character sanitization like '|')
            if (!finalPath || !fs.existsSync(finalPath)) {
                try {
                    const files = fs.readdirSync(targetDir);
                    let latestFile = '';
                    let latestMtime = 0;
                    for (const f of files) {
                        if (/\.(mp4|mkv|webm|mp3|m4a)$/i.test(f)) {
                            const full = path.join(targetDir, f);
                            const st = fs.statSync(full);
                            if (st.mtimeMs > latestMtime) {
                                latestMtime = st.mtimeMs;
                                latestFile = full;
                            }
                        }
                    }
                    if (latestFile) {
                        finalPath = latestFile;
                    }
                } catch (e) {
                    console.error('File scan error:', e);
                }
            }

            event.sender.send('download-progress', {
                downloadId,
                status: 'completed',
                percent: 100,
                filePath: finalPath,
                saveDir: targetDir
            });
        } else {
            const classified = classifyYtDlpError(currentTask?.stderrBuffer || `Process exited with code ${code}`);
            event.sender.send('download-progress', {
                overallPercent: 100,
                isPlaylist: Boolean(currentTask?.isPlaylist),
                playlistTitle: currentTask?.playlistTitle || '',
                playlistIndex: currentTask?.playlistTotal || currentTask?.playlistIndex || 0,
                playlistTotal: currentTask?.playlistTotal || 0,
                currentItemTitle: currentTask?.currentItemTitle || '',
                downloadId,
                status: 'error',
                error: classified.userMessage === 'Stream Unavailable' ? `Process exited with code ${code}` : classified.userMessage,
                errorDetail: classified.detail,
                errorCode: classified.code
            });
        }
    });

    return { success: true, downloadId, targetDir };
}

function pauseDownload(downloadId) {
    if (activeDownloads.has(downloadId)) {
        const task = activeDownloads.get(downloadId);
        task.isPaused = true;
        try {
            task.child.kill('SIGTERM');
        } catch (e) {}
        return true;
    }
    return false;
}

function cancelDownload(downloadId) {
    if (activeDownloads.has(downloadId)) {
        const task = activeDownloads.get(downloadId);
        task.isCancelled = true;
        try {
            task.child.kill('SIGKILL');
        } catch (e) {}
        activeDownloads.delete(downloadId);
        return true;
    }
    return false;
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
