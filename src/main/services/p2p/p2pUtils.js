// ==========================================================================
// YT Studio Pro — P2P Utilities & Network Helpers
// ==========================================================================

const os = require('os');
const fs = require('fs');
const path = require('path');
const {
    calculateBroadcast,
    netmaskToCidr,
    scoreInterfaceConfig,
    buildOrderedSubnetIps
} = require('./network/subnetScanner');

const localPeerId = 'peer_' + Math.random().toString(36).substring(2, 10);
const localDeviceName = `${os.hostname()} (${process.platform === 'darwin' ? 'Mac' : (process.platform === 'win32' ? 'Windows' : 'Linux')})`;

const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function generateTransferCode() {
    return Math.floor(100000 + Math.random() * 900000).toString();
}

function getNetworkInterfaceConfigs() {
    const interfaces = os.networkInterfaces();
    const configs = [];

    for (const [name, iface] of Object.entries(interfaces)) {
        for (const net of iface || []) {
            if (net.family === 'IPv4' && !net.internal && net.address) {
                const netmask = net.netmask || '255.255.255.0';
                const broadcast = calculateBroadcast(net.address, netmask);
                const subnetPrefix = net.address.split('.').slice(0, 3).join('.');
                const conf = {
                    name,
                    address: net.address,
                    netmask,
                    cidr: netmaskToCidr(netmask),
                    broadcast,
                    subnetPrefix
                };
                conf.score = scoreInterfaceConfig(conf);
                configs.push(conf);
            }
        }
    }

    configs.sort((a, b) => b.score - a.score);
    return configs;
}

function getLocalIpAddresses() {
    const configs = getNetworkInterfaceConfigs();
    const list = configs.map((c) => c.address);
    return list.length > 0 ? list : ['127.0.0.1'];
}

function getPrimaryIp() {
    return getLocalIpAddresses()[0] || '127.0.0.1';
}

function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function sanitizeTransferFileName(rawName, fallback = 'downloaded_file') {
    let decoded = String(rawName || '').trim();
    try {
        decoded = decodeURIComponent(decoded);
    } catch (e) {}

    // Strip directory paths and characters forbidden on Windows/macOS/Linux
    const baseName = path.basename(decoded.replace(/\\/g, '/'));
    let clean = baseName
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/[. ]+$/g, '')
        .trim();

    if (!clean || clean === '.' || clean === '..') {
        clean = fallback;
    }

    const ext = path.extname(clean);
    const stem = path.basename(clean, ext);
    if (WINDOWS_RESERVED_RE.test(stem)) {
        clean = `_${stem}${ext}`;
    }

    return clean.slice(0, 240);
}

function resolveUniqueFilePath(saveDir, initialFileName) {
    const safeName = sanitizeTransferFileName(initialFileName);
    let fileName = safeName;
    let finalPath = path.join(saveDir, fileName);
    let counter = 1;
    const ext = path.extname(safeName);
    const base = path.basename(safeName, ext);

    while (fs.existsSync(finalPath)) {
        fileName = `${base}_${counter}${ext}`;
        finalPath = path.join(saveDir, fileName);
        counter++;
    }

    return { fileName, finalPath };
}

module.exports = {
    localPeerId,
    localDeviceName,
    generateTransferCode,
    getNetworkInterfaceConfigs,
    getLocalIpAddresses,
    getPrimaryIp,
    formatBytes,
    buildOrderedSubnetIps,
    sanitizeTransferFileName,
    resolveUniqueFilePath
};
