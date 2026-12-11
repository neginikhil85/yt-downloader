const fs = require('fs');
const path = require('path');
const { formatBytes, sanitizeTransferFileName, resolveUniqueFilePath } = require('./p2pUtils');
const { getDefaultSavePath } = require('../libraryService');
const { renderMobilePortalHtml } = require('./mobilePortalTemplate');
const { computeTelemetry } = require('./p2pPeerClient');

function createP2PRoutesHandler({
    localPeerId,
    localDeviceName,
    getActiveSend,
    activeHttpResponses,
    onSendProgress,
    onSendComplete,
    onReceiveProgress,
    onReceiveComplete
}) {
    let sendTracker = null;

    function getOrCreateSendTracker(active, fallbackName, fallbackSize) {
        const totalSize = active.file?.size || fallbackSize;
        if (!sendTracker || sendTracker.code !== active.code) {
            sendTracker = {
                code: active.code,
                fileName: active.file?.name || fallbackName,
                totalBytes: totalSize,
                bytesDelivered: 0,
                lastReportTime: Date.now(),
                lastReportBytes: 0,
                completedSent: false
            };
        }
        return sendTracker;
    }

    function servePortal(res, urlObj) {
        const active = getActiveSend();
        const pin = urlObj.searchParams.get('pin') || active?.code || '';
        const html = renderMobilePortalHtml({ deviceName: localDeviceName, activeSend: active, pin });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
    }

    function serveInfo(res) {
        const active = getActiveSend();
        const activeSummary = active ? {
            code: active.code,
            token: active.token,
            file: active.file
        } : null;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ peerId: localPeerId, name: localDeviceName, activeSend: activeSummary }));
    }

    function serveProbe(res, urlObj) {
        const code = urlObj.searchParams.get('code');
        const active = getActiveSend();
        if (active && (active.code === code || active.token === code || active.token?.includes(code))) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ match: true, peerId: localPeerId, name: localDeviceName, file: active.file }));
        } else {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ match: false }));
        }
    }

    function serveDownload(req, res, urlObj) {
        const code = req.headers['x-transfer-code'] || urlObj.searchParams.get('code');
        const active = getActiveSend();

        if (!active || (active.code !== code && active.token !== code && code !== 'mobile_direct')) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Transfer session expired or closed by sender' }));
            return;
        }

        const fileIndex = Math.max(0, parseInt(urlObj.searchParams.get('index') || '0', 10) || 0);
        const fileEntry = Array.isArray(active.files) && active.files[fileIndex]
            ? active.files[fileIndex]
            : { filePath: active.filePath };

        const filePath = fileEntry?.filePath;
        if (!filePath || !fs.existsSync(filePath)) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'File no longer exists on sender machine' }));
            return;
        }

        const fileSize = fs.statSync(filePath).size;
        const fileName = path.basename(filePath);
        let start = 0;
        let end = Math.max(0, fileSize - 1);

        if (req.headers.range && fileSize > 0) {
            const parts = req.headers.range.replace(/bytes=/, '').split('-');
            start = parts[0] ? parseInt(parts[0], 10) : 0;
            end = parts[1] ? parseInt(parts[1], 10) : (fileSize - 1);
            if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || end >= fileSize || start > end) {
                res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
                res.end();
                return;
            }
        }

        const chunkSize = fileSize === 0 ? 0 : (end - start) + 1;
        const isPartial = fileSize > 0 && (start > 0 || end < (fileSize - 1));
        const headers = {
            'Content-Type': 'application/octet-stream',
            'Content-Length': chunkSize,
            'Accept-Ranges': 'bytes',
            'Content-Disposition': `attachment; filename="${fileName.replace(/["\r\n]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
            'X-File-Name': encodeURIComponent(fileName),
            'X-File-Size': String(fileSize)
        };
        if (isPartial) headers['Content-Range'] = `bytes ${start}-${end}/${fileSize}`;

        if (req.method === 'HEAD') {
            res.writeHead(200, headers);
            res.end();
            return;
        }

        if (res.socket && res.socket.setNoDelay) res.socket.setNoDelay(true);
        res.writeHead(isPartial ? 206 : 200, headers);
        activeHttpResponses.add(res);

        if (fileSize === 0) {
            res.end();
            activeHttpResponses.delete(res);
            onSendComplete({ fileName, fileSize: 0, formattedSize: '0 B' });
            return;
        }

        const tracker = getOrCreateSendTracker(active, fileName, fileSize);
        let streamCompleted = false;

        res.on('finish', () => {
            activeHttpResponses.delete(res);
            if (!streamCompleted) return;
            if (!tracker.completedSent && tracker.bytesDelivered >= tracker.totalBytes) {
                tracker.completedSent = true;
                onSendComplete({
                    fileName: tracker.fileName,
                    fileSize: tracker.totalBytes,
                    formattedSize: formatBytes(tracker.totalBytes)
                });
            }
        });
        res.on('close', () => activeHttpResponses.delete(res));

        const fileStream = fs.createReadStream(filePath, { start, end, highWaterMark: 4 * 1024 * 1024 });
        fileStream.on('data', (chunk) => {
            tracker.bytesDelivered += chunk.length;
            const now = Date.now();
            if (now - tracker.lastReportTime >= 250 || tracker.bytesDelivered >= tracker.totalBytes) {
                const { speedMBps, progress, etaSeconds } = computeTelemetry(
                    Math.min(tracker.bytesDelivered, tracker.totalBytes),
                    tracker.lastReportBytes,
                    tracker.totalBytes,
                    (now - tracker.lastReportTime) / 1000
                );
                onSendProgress({
                    sentBytes: Math.min(tracker.bytesDelivered, tracker.totalBytes),
                    totalBytes: tracker.totalBytes,
                    progress: Math.min(100, progress),
                    speedMBps,
                    etaSeconds,
                    fileName: tracker.fileName
                });
                tracker.lastReportTime = now;
                tracker.lastReportBytes = tracker.bytesDelivered;
            }
        });
        fileStream.on('end', () => { streamCompleted = true; });
        fileStream.on('error', (err) => {
            console.error('[P2P HTTP Stream] Error reading file:', err);
            activeHttpResponses.delete(res);
            if (!res.headersSent) res.writeHead(500);
            res.end();
        });
        fileStream.pipe(res);
        req.on('close', () => {
            activeHttpResponses.delete(res);
            fileStream.destroy();
        });
    }

    function handleUpload(req, res, urlObj) {
        const rawName = req.headers['x-file-name'] || urlObj.searchParams.get('name') || 'mobile_upload_file';
        const cleanName = sanitizeTransferFileName(rawName, 'mobile_upload_file');
        const totalBytes = parseInt(req.headers['content-length'] || req.headers['x-file-size'] || '0', 10);

        const saveDir = getDefaultSavePath();
        if (!fs.existsSync(saveDir)) fs.mkdirSync(saveDir, { recursive: true });

        const { fileName, finalPath } = resolveUniqueFilePath(saveDir, cleanName);
        const partPath = `${finalPath}.part`;
        const writeStream = fs.createWriteStream(partPath);
        let receivedBytes = 0;
        let lastReportTime = Date.now();
        let lastReportBytes = 0;
        let failed = false;

        writeStream.on('error', (err) => {
            if (failed) return;
            failed = true;
            req.destroy();
            try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (e) {}
            if (!res.headersSent) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message }));
            }
        });

        req.on('data', (chunk) => {
            if (failed) return;
            receivedBytes += chunk.length;
            if (!writeStream.write(chunk)) {
                req.pause();
                writeStream.once('drain', () => {
                    if (!failed) req.resume();
                });
            }
            const now = Date.now();
            if (now - lastReportTime >= 250 || (totalBytes > 0 && receivedBytes === totalBytes)) {
                const { speedMBps, progress, etaSeconds } = computeTelemetry(
                    receivedBytes, lastReportBytes, totalBytes, (now - lastReportTime) / 1000
                );
                onReceiveProgress({
                    receivedBytes,
                    totalBytes,
                    progress: totalBytes > 0 ? progress : 50,
                    speedMBps,
                    etaSeconds,
                    fileName
                });
                lastReportTime = now;
                lastReportBytes = receivedBytes;
            }
        });

        req.on('end', () => {
            if (failed) return;
            writeStream.end(() => {
                if (failed) return;
                try {
                    const target = fs.existsSync(finalPath)
                        ? resolveUniqueFilePath(saveDir, fileName)
                        : { fileName, finalPath };
                    fs.renameSync(partPath, target.finalPath);
                    const result = {
                        success: true,
                        fileName: target.fileName,
                        filePath: target.finalPath,
                        fileSize: receivedBytes,
                        formattedSize: formatBytes(receivedBytes)
                    };
                    onReceiveComplete(result);
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(result));
                } catch (err) {
                    if (!res.headersSent) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: err.message }));
                    }
                }
            });
        });

        req.on('error', (err) => {
            if (failed) return;
            failed = true;
            writeStream.destroy();
            try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (e) {}
            if (!res.headersSent) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message }));
            }
        });
    }

    return function routeP2PRequest(req, res, urlObj) {
        const { pathname } = urlObj;
        if (pathname === '/' || pathname === '/portal') { servePortal(res, urlObj); return true; }
        if (pathname === '/api/p2p/info' || pathname === '/api/p2p/status') { serveInfo(res); return true; }
        if (pathname === '/api/p2p/probe') { serveProbe(res, urlObj); return true; }
        if (pathname === '/api/p2p/download') { serveDownload(req, res, urlObj); return true; }
        if (pathname === '/api/p2p/upload' && req.method === 'POST') { handleUpload(req, res, urlObj); return true; }
        return false;
    };
}

module.exports = { createP2PRoutesHandler };
