const { protocol } = require('electron');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const MIME_MAP = {
    '.mp4': 'video/mp4',
    '.mkv': 'video/x-matroska',
    '.webm': 'video/webm',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav'
};

function getMimeType(filePath) {
    return MIME_MAP[path.extname(filePath).toLowerCase()] || 'video/mp4';
}

function resolveMediaPath(requestUrl) {
    let rawPath = decodeURIComponent(requestUrl.replace(/^media:\/\//, ''));
    if (/^[a-zA-Z]\//.test(rawPath)) {
        rawPath = `${rawPath[0]}:${rawPath.slice(1)}`;
    }
    if (process.platform === 'win32') {
        if (/^\/[a-zA-Z]:/.test(rawPath)) rawPath = rawPath.slice(1);
    } else if (!rawPath.startsWith('/')) {
        rawPath = `/${rawPath}`;
    }
    return path.normalize(rawPath);
}

function serveRangeResponse(filePath, fileSize, mimeType, rangeHeader) {
    const parts = rangeHeader.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

    if (start >= fileSize || end >= fileSize) {
        return new Response('Requested Range Not Satisfiable', {
            status: 416,
            headers: { 'Content-Range': `bytes */${fileSize}` }
        });
    }

    const webStream = Readable.toWeb(fs.createReadStream(filePath, { start, end }));
    return new Response(webStream, {
        status: 206,
        statusText: 'Partial Content',
        headers: {
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String((end - start) + 1),
            'Content-Type': mimeType
        }
    });
}

function serveFullResponse(filePath, fileSize, mimeType) {
    const webStream = Readable.toWeb(fs.createReadStream(filePath));
    return new Response(webStream, {
        status: 200,
        headers: {
            'Content-Length': String(fileSize),
            'Accept-Ranges': 'bytes',
            'Content-Type': mimeType
        }
    });
}

function registerMediaSchemePrivileges() {
    protocol.registerSchemesAsPrivileged([
        {
            scheme: 'media',
            privileges: {
                secure: true,
                standard: true,
                supportFetchAPI: true,
                stream: true,
                bypassCSP: true
            }
        }
    ]);
}

function registerMediaProtocolHandler() {
    protocol.handle('media', (request) => {
        try {
            const normalizedPath = resolveMediaPath(request.url);
            if (!fs.existsSync(normalizedPath)) {
                console.error('Media file does not exist:', normalizedPath);
                return new Response('File Not Found', { status: 404 });
            }

            const { size } = fs.statSync(normalizedPath);
            const mimeType = getMimeType(normalizedPath);
            const rangeHeader = request.headers.get('range');

            return rangeHeader
                ? serveRangeResponse(normalizedPath, size, mimeType, rangeHeader)
                : serveFullResponse(normalizedPath, size, mimeType);
        } catch (err) {
            console.error('Media protocol error:', err);
            return new Response('Internal Server Error', { status: 500 });
        }
    });
}

module.exports = {
    registerMediaSchemePrivileges,
    registerMediaProtocolHandler
};
