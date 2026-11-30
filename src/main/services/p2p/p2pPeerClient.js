const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { formatBytes } = require('./p2pUtils');
const { getDefaultSavePath } = require('../libraryService');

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

function downloadFileFromPeer(options = {}, retries = 2) {
    const {
        ip,
        port,
        code,
        targetDir = getDefaultSavePath(),
        onProgress = () => {},
        onComplete = () => {},
        onError = () => {}
    } = options;

    return new Promise((resolve, reject) => {
        const url = `http://${ip}:${port}/api/p2p/download?code=${encodeURIComponent(code)}`;

        const req = http.get(url, { headers: { 'X-Transfer-Code': code } }, (res) => {
            if (res.statusCode !== 200 && res.statusCode !== 206) {
                let errBody = '';
                res.on('data', (d) => { errBody += d; });
                res.on('end', () => {
                    const msg = `Transfer rejected (${res.statusCode}): ${errBody || 'Session closed'}`;
                    onError({ error: msg });
                    reject(new Error(msg));
                });
                return;
            }

            const fileName = decodeURIComponent(res.headers['x-file-name'] || 'downloaded_file');
            const totalBytes = parseInt(res.headers['x-file-size'] || res.headers['content-length'] || '0', 10);

            if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

            const finalPath = path.join(targetDir, fileName);
            const partPath = `${finalPath}.part`;
            const writeStream = fs.createWriteStream(partPath, { flags: 'w' });
            const hash = crypto.createHash('sha256');

            let receivedBytes = 0;
            let lastReportTime = Date.now();
            let lastReportBytes = 0;

            res.on('data', (chunk) => {
                receivedBytes += chunk.length;
                hash.update(chunk);
                writeStream.write(chunk);

                const now = Date.now();
                if (now - lastReportTime >= 300 || receivedBytes === totalBytes) {
                    const { speedMBps, progress, etaSeconds } = computeTelemetry(
                        receivedBytes, lastReportBytes, totalBytes, (now - lastReportTime) / 1000
                    );
                    onProgress({ receivedBytes, totalBytes, progress, speedMBps, etaSeconds, fileName });
                    lastReportTime = now;
                    lastReportBytes = receivedBytes;
                }
            });

            res.on('end', () => {
                writeStream.end(() => {
                    if (totalBytes > 0 && receivedBytes < totalBytes) {
                        try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (e) {}
                        const abortedMsg = 'Transfer aborted: Sender closed or cancelled the session.';
                        onError({ error: abortedMsg });
                        reject(new Error(abortedMsg));
                        return;
                    }

                    const sha256 = hash.digest('hex');
                    try {
                        if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
                        fs.renameSync(partPath, finalPath);
                        const result = {
                            success: true,
                            fileName,
                            filePath: finalPath,
                            fileSize: totalBytes,
                            formattedSize: formatBytes(totalBytes),
                            sha256
                        };
                        onComplete(result);
                        resolve(result);
                    } catch (renameErr) {
                        onError({ error: `Could not finalize file: ${renameErr.message}` });
                        reject(renameErr);
                    }
                });
            });

            res.on('error', (err) => {
                writeStream.destroy();
                try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (e) {}
                onError({ error: `Connection dropped: ${err.message}` });
                reject(err);
            });
        });

        req.on('error', async (err) => {
            const transient = err.message.includes('EHOSTUNREACH') ||
                err.message.includes('ECONNREFUSED') ||
                err.message.includes('ETIMEDOUT');
            if (retries > 0 && transient) {
                console.warn(`[P2P Download] Retrying connection to ${ip}:${port} (${retries} attempts left)...`);
                await new Promise((r) => setTimeout(r, 400));
                downloadFileFromPeer(options, retries - 1).then(resolve).catch(reject);
                return;
            }
            onError({ error: `Connection failed: ${err.message}` });
            reject(err);
        });

        req.setTimeout(30000, () => req.destroy(new Error('Connection timed out')));
    });
}

module.exports = {
    computeTelemetry,
    downloadFileFromPeer
};
