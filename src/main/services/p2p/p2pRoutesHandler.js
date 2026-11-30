const fs = require('fs');
const path = require('path');
const { formatBytes } = require('./p2pUtils');
const { getDefaultSavePath } = require('../libraryService');
const { renderMobilePortalHtml } = require('./mobilePortalTemplate');
const { computeTelemetry } = require('./p2pPeerClient');

function resolveUniqueFilePath(saveDir, initialFileName) {
    let fileName = initialFileName;
    let finalPath = path.join(saveDir, fileName);
    let counter = 1;
    const ext = path.extname(fileName);
    const base = path.basename(fileName, ext);
    while (fs.existsSync(finalPath)) {
        fileName = `${base}_${counter}${ext}`;
        finalPath = path.join(saveDir, fileName);
        counter++;
    }
    return { fileName, finalPath };
}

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
    function servePortal(res, urlObj) {
        const active = getActiveSend();
        const pin = urlObj.searchParams.get('pin') || active?.code || '';
        const html = renderMobilePortalHtml({ deviceName: localDeviceName, activeSend: active, pin });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
    }

    function serveInfo(res) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ peerId: localPeerId, name: localDeviceName, activeSend: getActiveSend() }));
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

        const filePath = active.filePath;
        if (!fs.existsSync(filePath)) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'File no longer exists on sender machine' }));
            return;
        }

        const fileSize = fs.statSync(filePath).size;
        const fileName = path.basename(filePath);
        let start = 0;
        let end = fileSize - 1;

        if (req.headers.range) {
            const parts = req.headers.range.replace(/bytes=/, '').split('-');
            start = parseInt(parts[0], 10);
            if (parts[1]) end = parseInt(parts[1], 10);
        }

        const chunkSize = (end - start) + 1;
        const isPartial = start > 0 || end < (fileSize - 1);
        const headers = {
            'Content-Type': 'application/octet-stream',
            'Content-Length': chunkSize,
            'Accept-Ranges': 'bytes',
            'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName)}"`,
            'X-File-Name': encodeURIComponent(fileName),
            'X-File-Size': String(fileSize)
        };
        if (isPartial) headers['Content-Range'] = `bytes ${start}-${end}/${fileSize}`;

        res.writeHead(isPartial ? 206 : 200, headers);
        activeHttpResponses.add(res);

        let sentBytes = start;
        let lastReportTime = Date.now();
        let lastReportBytes = start;

        res.on('finish', () => {
            activeHttpResponses.delete(res);
            if (sentBytes >= fileSize) {
                onSendComplete({ fileName, fileSize, formattedSize: formatBytes(fileSize) });
            }
        });
        res.on('close', () => activeHttpResponses.delete(res));

        const fileStream = fs.createReadStream(filePath, { start, end, highWaterMark: 2 * 1024 * 1024 });
        fileStream.on('data', (chunk) => {
            sentBytes += chunk.length;
            const now = Date.now();
            if (now - lastReportTime >= 300 || sentBytes === fileSize) {
                const { speedMBps, progress, etaSeconds } = computeTelemetry(
                    sentBytes, lastReportBytes, fileSize, (now - lastReportTime) / 1000
                );
                onSendProgress({ sentBytes, totalBytes: fileSize, progress, speedMBps, etaSeconds, fileName });
                lastReportTime = now;
                lastReportBytes = sentBytes;
            }
        });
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
        const cleanName = decodeURIComponent(rawName).replace(/[/\\]/g, '_');
        const totalBytes = parseInt(req.headers['content-length'] || req.headers['x-file-size'] || '0', 10);

        const saveDir = getDefaultSavePath();
        if (!fs.existsSync(saveDir)) fs.mkdirSync(saveDir, { recursive: true });

        const { fileName, finalPath } = resolveUniqueFilePath(saveDir, cleanName);
        const partPath = `${finalPath}.part`;
        const writeStream = fs.createWriteStream(partPath);
        let receivedBytes = 0;
        let lastReportTime = Date.now();
        let lastReportBytes = 0;

        req.on('data', (chunk) => {
            receivedBytes += chunk.length;
            writeStream.write(chunk);
            const now = Date.now();
            if (now - lastReportTime >= 300 || (totalBytes > 0 && receivedBytes === totalBytes)) {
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
            writeStream.end(() => {
                try {
                    if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
                    fs.renameSync(partPath, finalPath);
                    const result = {
                        success: true,
                        fileName,
                        filePath: finalPath,
                        fileSize: receivedBytes,
                        formattedSize: formatBytes(receivedBytes)
                    };
                    onReceiveComplete(result);
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(result));
                } catch (err) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: err.message }));
                }
            });
        });

        req.on('error', (err) => {
            writeStream.destroy();
            try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (e) {}
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: err.message }));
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
