// ==========================================================================
// YT Studio Pro — P2P Share Service Facade & Orchestrator
// Unified Token Architecture with Deterministic Dual-Route (LAN/WAN)
// ==========================================================================

const fs = require('fs');
const path = require('path');
const http = require('http');
const { localPeerId, localDeviceName, generateTransferCode, getLocalIpAddresses, getPrimaryIp, formatBytes } = require('./p2p/p2pUtils');
const { encodeSessionToken, decodeSessionToken, compressToken, decompressToken } = require('./p2p/p2pTokenCodec');
const { startDiscoverySocket, broadcastDiscovery, stopDiscoverySocket, getDiscoveredPeers, getDiscoveryState, findPeerByTransferCode } = require('./p2p/p2pDiscovery');
const { getNetworkDiagnostics, openNetworkSettings } = require('./p2p/network/networkDiagnostics');
const { startHttpServer, abortActiveStreams, getHttpPort, stopHttpServer, downloadFileFromPeer } = require('./p2p/p2pHttpServer');
const { abortActiveReceives } = require('./p2p/p2pPeerClient');
const { generateQrSvg } = require('./p2p/qrCodeGenerator');
const { getDefaultSavePath } = require('./libraryService');

// Active Outgoing Share Session (Sender state)
let currentSendSession = null;
// Active Incoming Download Session (Receiver state)
let currentReceiveSession = null;

// Progress notification callback for Electron Renderer
let progressCallback = null;

function notifyRenderer(event, data) {
    if (progressCallback) {
        const hyphenEvent = event.replace(/:/g, '-');
        progressCallback(hyphenEvent, data);
        if (hyphenEvent !== event) {
            progressCallback(event, data);
        }
    }
}

/**
 * Initialize P2P subsystems on app startup
 */
async function initP2PService(onProgress) {
    if (onProgress) progressCallback = onProgress;

    await startHttpServer({
        port: 9876,
        localPeerId,
        localDeviceName,
        getActiveSend: () => currentSendSession,
        onSendProgress: (data) => notifyRenderer('p2p:send-progress', data),
        onSendComplete: (data) => notifyRenderer('p2p:send-complete', data),
        onReceiveProgress: (data) => notifyRenderer('p2p:receive-progress', data),
        onReceiveComplete: (data) => notifyRenderer('p2p:receive-complete', data)
    });

    startDiscoverySocket({
        getHttpPort,
        getActiveSend: () => currentSendSession ? {
            code: currentSendSession.code,
            token: currentSendSession.token,
            name: currentSendSession.file.name,
            size: currentSendSession.file.size,
            formattedSize: currentSendSession.file.formattedSize
        } : null,
        onPeersUpdated: (peers) => notifyRenderer('p2p:peers-updated', peers)
    });
}

/**
 * Gets local portal info (URL + SVG QR Code)
 */
async function getPortalInfo(pin) {
    const ip = getPrimaryIp();
    const port = getHttpPort();
    const activePin = pin || currentSendSession?.code || '';
    const portalUrl = activePin ? `http://${ip}:${port}/?pin=${encodeURIComponent(activePin)}` : `http://${ip}:${port}/`;
    const qrSvg = await generateQrSvg(portalUrl, { margin: 2, dark: '#000000', light: '#ffffff' });

    return {
        url: portalUrl,
        ip,
        port,
        pin: activePin,
        qrSvg
    };
}

/**
 * Starts sharing one or more local files and generates a unified compressed token + QR Code
 */
async function startSendSession(filePathsInput) {
    const inputPaths = (Array.isArray(filePathsInput) ? filePathsInput : [filePathsInput])
        .filter((p) => typeof p === 'string' && p.trim().length > 0);

    if (inputPaths.length === 0) {
        return { success: false, error: 'No files selected' };
    }

    const files = [];
    for (let i = 0; i < inputPaths.length; i++) {
        const fp = inputPaths[i];
        if (!fs.existsSync(fp)) {
            return { success: false, error: `File does not exist: ${path.basename(fp)}` };
        }
        const stat = fs.statSync(fp);
        if (!stat.isFile()) continue;
        files.push({
            index: files.length,
            filePath: fp,
            name: path.basename(fp),
            size: stat.size,
            formattedSize: formatBytes(stat.size)
        });
    }

    if (files.length === 0) {
        return { success: false, error: 'Selected item is not a valid file' };
    }

    const code = generateTransferCode();
    const port = getHttpPort();
    const lanIps = getLocalIpAddresses();
    const primaryIp = getPrimaryIp();
    const totalSize = files.reduce((sum, f) => sum + f.size, 0);
    const displayName = files.length === 1
        ? files[0].name
        : `${files.length} files (${files[0].name} + ${files.length - 1} more)`;

    const publicItems = files.map(({ index, name, size, formattedSize }) => ({
        index,
        name,
        size,
        formattedSize
    }));

    const fileMeta = {
        name: displayName,
        size: totalSize,
        formattedSize: formatBytes(totalSize),
        count: files.length,
        items: publicItems
    };

    const token = encodeSessionToken({
        file: fileMeta,
        lanIps,
        port,
        key: code
    });

    currentSendSession = {
        code,
        token,
        filePath: files[0].filePath,
        files,
        file: fileMeta,
        lanIps,
        port,
        startTime: Date.now()
    };

    // Immediate beacon broadcast for nearby radar
    broadcastDiscovery({
        getHttpPort,
        getActiveSend: () => ({
            code,
            token,
            name: fileMeta.name,
            size: fileMeta.size,
            formattedSize: fileMeta.formattedSize,
            count: fileMeta.count,
            items: fileMeta.items
        })
    });

    const portalUrl = `http://${primaryIp}:${port}/?pin=${encodeURIComponent(code)}`;
    const qrSvg = await generateQrSvg(portalUrl, { margin: 2, dark: '#000000', light: '#ffffff' });

    return {
        success: true,
        token,
        code,
        localIp: primaryIp,
        port,
        portalUrl,
        qrSvg,
        deviceName: localDeviceName,
        file: currentSendSession.file
    };
}

/**
 * Cancels active outgoing share session
 */
function cancelSendSession() {
    currentSendSession = null;
    abortActiveStreams();
    broadcastDiscovery({
        getHttpPort,
        getActiveSend: () => null
    });
    return { success: true };
}

/**
 * Inspects a token and returns incoming file details without starting download
 */
function inspectToken(tokenStr) {
    try {
        const decoded = decodeSessionToken(tokenStr);
        return {
            success: true,
            file: {
                name: decoded.file.name,
                size: decoded.file.size,
                formattedSize: formatBytes(decoded.file.size),
                hash: decoded.file.hash
            },
            lanIps: decoded.lanIps,
            port: decoded.port,
            key: decoded.key
        };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

function fetchProbeDetails(ip, port, code, timeoutMs = 600) {
    return new Promise((resolve) => {
        const req = http.get(`http://${ip}:${port}/api/p2p/probe?code=${encodeURIComponent(code)}`, { timeout: timeoutMs }, (res) => {
            if (res.statusCode === 200) {
                let body = '';
                res.on('data', c => body += c);
                res.on('end', () => {
                    try {
                        const json = JSON.parse(body);
                        if (json.match) {
                            resolve({ ok: true, file: json.file || null });
                            return;
                        }
                    } catch (e) {}
                    resolve(null);
                });
            } else {
                res.resume();
                resolve(null);
            }
        });

        req.on('error', () => resolve(null));
        req.on('timeout', () => {
            req.destroy();
            resolve(null);
        });
    });
}

/**
 * Connects and receives one or more files using a unified token, PIN, or peer options
 */
async function receiveByCodeOrPeer(params = {}) {
    const { token, code, ip, port, targetDir = getDefaultSavePath() } = params;

    let targetIp = ip;
    let targetPort = port || 9876;
    let transferCode = code;
    let fileItems = null;

    // 1. If token is provided, decode and resolve route
    if (token) {
        try {
            const decoded = decodeSessionToken(token);
            transferCode = decoded.key;
            targetPort = decoded.port || 9876;

            // Probe LAN IPs in parallel to find the fastest local route
            if (decoded.lanIps && decoded.lanIps.length > 0) {
                const results = await Promise.all(
                    decoded.lanIps.map(async (lanIp) => {
                        const res = await fetchProbeDetails(lanIp, targetPort, transferCode, 600);
                        return res ? { lanIp, file: res.file } : null;
                    })
                );
                const hit = results.find((r) => r !== null);
                if (hit) {
                    targetIp = hit.lanIp;
                    fileItems = hit.file?.items || null;
                }
            }

            // Fallback: If WAN endpoint exists in token, attempt WAN
            if (!targetIp && decoded.wanEndpoint) {
                const [wanIp, wanPort] = decoded.wanEndpoint.split(':');
                if (wanIp) {
                    targetIp = wanIp;
                    targetPort = parseInt(wanPort, 10) || targetPort;
                }
            }
        } catch (err) {
            return { success: false, error: err.message };
        }
    }

    // 2. If short code was provided (legacy or radar peer click), search subnet
    if (!targetIp && transferCode) {
        const found = await findPeerByTransferCode(transferCode, getHttpPort);
        if (found) {
            targetIp = found.ip;
            targetPort = found.port || 9876;
            fileItems = found.file?.items || null;
        }
    }

    if (!targetIp) {
        return {
            success: false,
            error: 'Unable to reach sender. Ensure sender app is open and on the same network.'
        };
    }

    // Ensure multi-file items metadata is fetched when connecting directly by IP/peer tap
    if (!fileItems && transferCode) {
        const probeInfo = await fetchProbeDetails(targetIp, targetPort, transferCode, 1000);
        if (probeInfo?.file?.items) {
            fileItems = probeInfo.file.items;
        }
    }

    try {
        const result = await downloadFileFromPeer({
            ip: targetIp,
            port: targetPort,
            code: transferCode,
            items: fileItems,
            targetDir,
            onProgress: (data) => notifyRenderer('p2p:receive-progress', data),
            onComplete: (data) => notifyRenderer('p2p:receive-complete', data),
            onError: (err) => notifyRenderer('p2p:receive-error', err)
        });

        return result;
    } catch (err) {
        return { success: false, error: err.message };
    }
}

/**
 * Returns current local P2P runtime info
 */
function getLocalP2PInfo() {
    return {
        peerId: localPeerId,
        name: localDeviceName,
        localIp: getPrimaryIp(),
        port: getHttpPort(),
        activeSend: currentSendSession ? {
            code: currentSendSession.code,
            token: currentSendSession.token,
            file: currentSendSession.file
        } : null
    };
}

function setProgressCallback(cb) {
    progressCallback = cb;
}

function cancelReceiving() {
    abortActiveReceives();
    return { success: true };
}

function sendClipboardToPeer(ip, port, text) {
    return { success: true };
}

// Backward-compatible API exports
module.exports = {
    initP2PService,
    startSendSession,
    cancelSendSession,
    receiveByCodeOrPeer,
    inspectToken,
    getLocalP2PInfo,
    getPortalInfo,
    getDiagnostics: () => getNetworkDiagnostics({ getHttpPort, getDiscoveryState }),
    openSettings: (actionId) => openNetworkSettings(actionId, { getHttpPort }),
    setProgressCallback,
    cancelReceiving,
    sendClipboardToPeer,

    // Legacy Aliases
    startSendingFile: (filePath) => startSendSession(filePath),
    cancelSendingFile: () => cancelSendSession(),
    receiveFileFromPeer: (ip, port, code) => receiveByCodeOrPeer({ ip, port, code }),
    connectByCode: (code) => receiveByCodeOrPeer({ code }),
    getLocalInfo: () => getLocalP2PInfo()
};
