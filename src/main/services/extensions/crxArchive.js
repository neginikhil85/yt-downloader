const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const zlib = require('zlib');

function extractZipFromCrx(crxBuf) {
    if (!crxBuf || crxBuf.length < 16) {
        throw new Error('Downloaded extension archive was empty.');
    }

    if (crxBuf.readUInt32BE(0) === 0x504b0304) return crxBuf;

    if (crxBuf.slice(0, 4).toString('latin1') !== 'Cr24') {
        const idx = crxBuf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
        if (idx === -1) throw new Error('CRX archive did not contain valid ZIP data.');
        return crxBuf.slice(idx);
    }

    const version = crxBuf.readUInt32LE(4);
    let zipStart;

    if (version === 2) {
        zipStart = 16 + crxBuf.readUInt32LE(8) + crxBuf.readUInt32LE(12);
    } else if (version === 3) {
        zipStart = 12 + crxBuf.readUInt32LE(8);
    } else {
        throw new Error(`Unsupported CRX format version ${version}.`);
    }

    if (zipStart >= crxBuf.length) {
        throw new Error('CRX header declared an invalid payload offset.');
    }

    const zipBuf = crxBuf.slice(zipStart);
    if (zipBuf.readUInt32BE(0) !== 0x504b0304) {
        throw new Error('CRX payload was not a valid ZIP archive.');
    }
    return zipBuf;
}

function locateCentralDirectory(zipBuf) {
    const EOCD_SIG = 0x06054b50;
    let eocd = -1;
    const scanFloor = Math.max(0, zipBuf.length - 65557);
    for (let i = zipBuf.length - 22; i >= scanFloor; i--) {
        if (zipBuf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
    }
    if (eocd === -1) throw new Error('ZIP archive is corrupt (no end-of-central-directory record).');

    let entryCount = zipBuf.readUInt16LE(eocd + 10);
    let cdOffset = zipBuf.readUInt32LE(eocd + 16);

    if (cdOffset === 0xffffffff || entryCount === 0xffff) {
        const locatorSig = 0x07064b50;
        let loc = -1;
        for (let i = eocd - 20; i >= 0; i--) {
            if (zipBuf.readUInt32LE(i) === locatorSig) { loc = i; break; }
        }
        if (loc === -1) throw new Error('ZIP64 archive is corrupt (missing locator).');
        const z64Offset = Number(zipBuf.readBigUInt64LE(loc + 8));
        entryCount = Number(zipBuf.readBigUInt64LE(z64Offset + 32));
        cdOffset = Number(zipBuf.readBigUInt64LE(z64Offset + 48));
    }

    return { entryCount, cdOffset };
}

function extractSingleEntry(zipBuf, resolvedRoot, method, compSize, localOffset, rawName) {
    if (rawName.startsWith('_metadata/') || rawName.endsWith('/')) return;

    const destPath = path.resolve(resolvedRoot, rawName);
    if (destPath !== resolvedRoot && !destPath.startsWith(resolvedRoot + path.sep)) {
        console.warn(`[ExtensionService] Skipping unsafe archive path: ${rawName}`);
        return;
    }

    if (zipBuf.readUInt32LE(localOffset) !== 0x04034b50) return;
    const lhNameLen = zipBuf.readUInt16LE(localOffset + 26);
    const lhExtraLen = zipBuf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
    const compressed = zipBuf.slice(dataStart, dataStart + compSize);

    let contents;
    if (method === 0) contents = compressed;
    else if (method === 8) contents = zlib.inflateRawSync(compressed);
    else {
        console.warn(`[ExtensionService] Unsupported compression (${method}) for ${rawName}`);
        return;
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, contents);
}

function extractZipBuffer(zipBuf, targetDir) {
    fs.mkdirSync(targetDir, { recursive: true });
    const { entryCount, cdOffset } = locateCentralDirectory(zipBuf);
    const resolvedRoot = path.resolve(targetDir);
    let ptr = cdOffset;

    for (let n = 0; n < entryCount; n++) {
        if (zipBuf.readUInt32LE(ptr) !== 0x02014b50) break;
        const method = zipBuf.readUInt16LE(ptr + 10);
        const compSize = zipBuf.readUInt32LE(ptr + 20);
        const nameLen = zipBuf.readUInt16LE(ptr + 28);
        const extraLen = zipBuf.readUInt16LE(ptr + 30);
        const commentLen = zipBuf.readUInt16LE(ptr + 32);
        const localOffset = zipBuf.readUInt32LE(ptr + 42);
        const rawName = zipBuf.slice(ptr + 46, ptr + 46 + nameLen).toString('utf8');
        ptr += 46 + nameLen + extraLen + commentLen;

        extractSingleEntry(zipBuf, resolvedRoot, method, compSize, localOffset, rawName);
    }
}

function downloadCrx(url, maxRedirects = 8) {
    return new Promise((resolve, reject) => {
        if (maxRedirects <= 0) return reject(new Error('Too many redirects while downloading extension'));

        const client = url.startsWith('https') ? https : http;
        const req = client.get(url, {
            rejectUnauthorized: false,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
                'Accept': '*/*'
            }
        }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                let redir = res.headers.location;
                if (!redir.startsWith('http')) {
                    redir = new URL(redir, new URL(url).origin).href;
                }
                res.resume();
                return downloadCrx(redir, maxRedirects - 1).then(resolve).catch(reject);
            }

            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`Server returned HTTP ${res.statusCode}`));
            }

            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => resolve(Buffer.concat(chunks)));
            res.on('error', reject);
        });

        req.on('error', reject);
        req.setTimeout(30000, () => {
            req.destroy();
            reject(new Error('Extension download timed out'));
        });
    });
}

function parseExtensionId(input) {
    if (!input || typeof input !== 'string') return null;
    const trimmed = input.trim();
    if (/^[a-z]{32,33}$/i.test(trimmed)) return trimmed.toLowerCase();

    const urlMatch = trimmed.match(/\/detail\/(?:[^/]+\/)?([a-z]{32,33})/i);
    if (urlMatch) return urlMatch[1].toLowerCase();

    const paramMatch = trimmed.match(/[?&]id=([a-z]{32,33})/i);
    if (paramMatch) return paramMatch[1].toLowerCase();

    return null;
}

module.exports = {
    extractZipFromCrx,
    extractZipBuffer,
    downloadCrx,
    parseExtensionId
};
