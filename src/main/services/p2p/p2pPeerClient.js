// ==========================================================================
// YT Studio Pro — P2P Peer Client (Single Sequential TCP Stream + Range Resume)
// Supports single & multi-file batch transfers with TCP_NODELAY & 4 MB buffer
// ==========================================================================

const http = require('http');
const fs = require('fs');
const { formatBytes, resolveUniqueFilePath } = require('./p2pUtils');
const { getDefaultSavePath } = require('../libraryService');

const STREAM_BUFFER_BYTES = 4 * 1024 * 1024; // 4 MB sequential write buffer
const MAX_RESUME_RETRIES = 3;
const activeReceiveControllers = new Set();

function computeTelemetry(currentBytes, lastBytes, totalBytes, elapsedSec) {
    const deltaBytes = currentBytes - lastBytes;
    const speedMBps = elapsedSec > 0 ? (deltaBytes / (1024 * 1024) / elapsedSec).toFixed(1) : '0.0';
    const progress = totalBytes > 0 ? (currentBytes / totalBytes) * 100 : 100;
    const remainingBytes = Math.max(0, totalBytes - currentBytes);
    const etaSeconds = parseFloat(speedMBps) > 0
        ? Math.ceil((remainingBytes / (1024 * 1024)) / parseFloat(speedMBps))
        : 0;
    return { speedMBps, progress, etaSeconds };
}

function abortActiveReceives() {
    for (const ctrl of activeReceiveControllers) {
        try { ctrl.abort(); } catch (e) {}
    }
    activeReceiveControllers.clear();
}

function buildDownloadUrl(ip, port, code, fileIndex) {
    let url = `http://${ip}:${port}/api/p2p/download?code=${encodeURIComponent(code)}`;
    if (typeof fileIndex === 'number' && fileIndex >= 0) {
        url += `&index=${fileIndex}`;
    }
    return url;
}

function streamFileOnce({ url, code, targetDir, resumeOffset, existingTarget, signal, onProgress }) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(Object.assign(new Error('Transfer cancelled'), { noRetry: true }));
            return;
        }

        const headers = { 'X-Transfer-Code': code };
        if (resumeOffset > 0) {
            headers.Range = `bytes=${resumeOffset}-`;
        }

        const req = http.get(url, { headers }, (res) => {
            if (res.socket && res.socket.setNoDelay) res.socket.setNoDelay(true);

            if (res.statusCode !== 200 && res.statusCode !== 206) {
                let errBody = '';
                res.on('data', (d) => { errBody += d; });
                res.on('end', () => {
                    reject(Object.assign(
                        new Error(`Transfer rejected (${res.statusCode}): ${errBody || 'Session closed'}`),
                        { noRetry: true }
                    ));
                });
                return;
            }

            const isResumed206 = res.statusCode === 206 && resumeOffset > 0;
            const effectiveStart = isResumed206 ? resumeOffset : 0;
            const rawName = res.headers['x-file-name'] || 'downloaded_file';
            const totalBytes = parseInt(res.headers['x-file-size'] || '0', 10)
                || (effectiveStart + parseInt(res.headers['content-length'] || '0', 10));
            const acceptRanges = (res.headers['accept-ranges'] || '').toLowerCase() === 'bytes';

            if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
            const target = existingTarget || resolveUniqueFilePath(targetDir, rawName);
            const partPath = `${target.finalPath}.part`;
            const writeStream = fs.createWriteStream(partPath, {
                flags: isResumed206 ? 'a' : 'w',
                highWaterMark: STREAM_BUFFER_BYTES
            });

            let receivedBytes = effectiveStart;
            let lastReportTime = Date.now();
            let lastReportBytes = effectiveStart;
            let settled = false;

            const cleanupAbort = () => {
                if (!settled) {
                    settled = true;
                    writeStream.destroy();
                    res.destroy();
                    try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (e) {}
                    reject(Object.assign(new Error('Transfer cancelled'), { noRetry: true }));
                }
            };
            if (signal) signal.addEventListener('abort', cleanupAbort, { once: true });

            function failStream(err, allowResume) {
                if (settled) return;
                settled = true;
                if (signal) signal.removeEventListener('abort', cleanupAbort);
                writeStream.destroy();
                res.destroy();
                if (!allowResume) {
                    try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (e) {}
                }
                err.receivedBytes = receivedBytes;
                err.canResume = allowResume && acceptRanges && receivedBytes > 0;
                err.target = target;
                reject(err);
            }

            writeStream.on('error', (err) => {
                failStream(Object.assign(new Error(`Disk write failed: ${err.message}`), { noRetry: true }), false);
            });

            res.on('data', (chunk) => {
                if (settled || signal?.aborted) return;
                receivedBytes += chunk.length;
                if (!writeStream.write(chunk)) {
                    res.pause();
                    writeStream.once('drain', () => {
                        if (!settled && !signal?.aborted) res.resume();
                    });
                }

                const now = Date.now();
                if (now - lastReportTime >= 250 || (totalBytes > 0 && receivedBytes >= totalBytes)) {
                    const { speedMBps, progress, etaSeconds } = computeTelemetry(
                        receivedBytes, lastReportBytes, totalBytes, (now - lastReportTime) / 1000
                    );
                    onProgress({ receivedBytes, totalBytes, progress, speedMBps, etaSeconds, fileName: target.fileName });
                    lastReportTime = now;
                    lastReportBytes = receivedBytes;
                }
            });

            res.on('end', () => {
                if (settled) return;
                writeStream.end(() => {
                    if (settled) return;
                    if (signal) signal.removeEventListener('abort', cleanupAbort);

                    if (totalBytes > 0 && receivedBytes < totalBytes) {
                        failStream(new Error('Transfer interrupted before completion'), true);
                        return;
                    }

                    try {
                        const finalTarget = fs.existsSync(target.finalPath)
                            ? resolveUniqueFilePath(targetDir, target.fileName)
                            : target;
                        fs.renameSync(partPath, finalTarget.finalPath);
                        settled = true;
                        const finalSize = totalBytes || receivedBytes;
                        resolve({
                            success: true,
                            fileName: finalTarget.fileName,
                            filePath: finalTarget.finalPath,
                            fileSize: finalSize,
                            formattedSize: formatBytes(finalSize)
                        });
                    } catch (renameErr) {
                        failStream(Object.assign(new Error(`Could not finalize file: ${renameErr.message}`), { noRetry: true }), false);
                    }
                });
            });

            res.on('error', (err) => {
                failStream(new Error(`Connection dropped: ${err.message}`), true);
            });
        });

        req.on('error', (err) => {
            if (signal?.aborted) return;
            err.receivedBytes = resumeOffset;
            err.canResume = resumeOffset > 0;
            err.target = existingTarget;
            reject(err);
        });

        req.setTimeout(30000, () => req.destroy(new Error('Connection timed out')));
    });
}

async function downloadSingleWithResume(options) {
    const url = buildDownloadUrl(options.ip, options.port, options.code, options.fileIndex);
    let resumeOffset = 0;
    let existingTarget = null;

    for (let attempt = 0; attempt <= MAX_RESUME_RETRIES; attempt++) {
        try {
            return await streamFileOnce({
                url,
                code: options.code,
                targetDir: options.targetDir,
                resumeOffset,
                existingTarget,
                signal: options.signal,
                onProgress: options.onProgress
            });
        } catch (err) {
            if (err.noRetry || options.signal?.aborted || attempt === MAX_RESUME_RETRIES) {
                if (existingTarget) {
                    try { if (fs.existsSync(`${existingTarget.finalPath}.part`)) fs.unlinkSync(`${existingTarget.finalPath}.part`); } catch (e) {}
                }
                throw err;
            }
            const transient = /EHOSTUNREACH|ECONNREFUSED|ETIMEDOUT|ECONNRESET|Connection dropped|interrupted|timed out/i.test(err.message);
            if (!transient && !err.canResume) throw err;

            if (err.canResume && err.receivedBytes > resumeOffset) {
                resumeOffset = err.receivedBytes;
                existingTarget = err.target;
            }
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        }
    }
}

async function downloadFileFromPeer(options = {}) {
    const {
        ip,
        port,
        code,
        items,
        targetDir = getDefaultSavePath(),
        onProgress = () => {},
        onComplete = () => {},
        onError = () => {}
    } = options;

    const controller = new AbortController();
    activeReceiveControllers.add(controller);

    const fileItems = Array.isArray(items) && items.length > 0
        ? items
        : [{ index: 0, name: options.fileName, size: options.fileSize }];

    const isBatch = fileItems.length > 1;
    const totalBatchBytes = fileItems.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    let completedBatchBytes = 0;
    let lastBatchReport = Date.now();
    let lastBatchBytes = 0;
    const downloadedResults = [];

    try {
        for (let i = 0; i < fileItems.length; i++) {
            const item = fileItems[i];
            const itemIndex = typeof item.index === 'number' ? item.index : i;

            const result = await downloadSingleWithResume({
                ip,
                port,
                code,
                fileIndex: itemIndex,
                targetDir,
                signal: controller.signal,
                onProgress: (p) => {
                    if (!isBatch) {
                        onProgress(p);
                        return;
                    }
                    const currentTotal = completedBatchBytes + p.receivedBytes;
                    const now = Date.now();
                    if (now - lastBatchReport >= 250 || currentTotal >= totalBatchBytes) {
                        const elapsed = (now - lastBatchReport) / 1000;
                        const { speedMBps, progress, etaSeconds } = computeTelemetry(
                            currentTotal,
                            lastBatchBytes,
                            totalBatchBytes || p.totalBytes,
                            elapsed
                        );
                        onProgress({
                            receivedBytes: currentTotal,
                            totalBytes: totalBatchBytes || p.totalBytes,
                            progress: Math.min(100, progress),
                            speedMBps,
                            etaSeconds,
                            fileName: `[${i + 1}/${fileItems.length}] ${p.fileName}`
                        });
                        lastBatchReport = now;
                        lastBatchBytes = currentTotal;
                    }
                }
            });

            completedBatchBytes += result.fileSize || 0;
            downloadedResults.push(result);
        }

        const totalSavedSize = downloadedResults.reduce((sum, r) => sum + (r.fileSize || 0), 0);
        const summaryResult = isBatch
            ? {
                success: true,
                fileName: `${downloadedResults.length} files`,
                filePath: downloadedResults[0]?.filePath || targetDir,
                fileCount: downloadedResults.length,
                files: downloadedResults,
                fileSize: totalSavedSize,
                formattedSize: formatBytes(totalSavedSize)
            }
            : downloadedResults[0];

        onComplete(summaryResult);
        return summaryResult;
    } catch (err) {
        const msg = err?.message || 'Transfer failed';
        onError({ error: msg });
        throw err;
    } finally {
        activeReceiveControllers.delete(controller);
    }
}

module.exports = {
    computeTelemetry,
    downloadFileFromPeer,
    abortActiveReceives
};
