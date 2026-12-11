// ==========================================================================
// YT Studio Pro — Bulletproof Dual-Engine LAN Discovery
// 1. Multi-Interface UDP Broadcast + Multicast (Port 9877)
// 2. Netmask-Aware Batched HTTP Subnet Scanner & PIN Prober
// ==========================================================================

const dgram = require('dgram');
const {
    localPeerId,
    localDeviceName,
    getNetworkInterfaceConfigs,
    getLocalIpAddresses,
    buildOrderedSubnetIps
} = require('./p2pUtils');
const { isVirtualOrVpnInterface } = require('./network/subnetScanner');
const { checkPeerHttp, probeIpForCode } = require('./network/httpPeerProber');

const UDP_PORT = 9877;
const MULTICAST_ADDR = '239.255.255.250';
const STALE_PEER_MS = 45000;
const HTTP_SWEEP_INTERVAL_MS = 18000;
const SWEEP_BATCH_SIZE = 64;
const PROBE_BATCH_SIZE = 64;

let udpSocket = null;
let broadcastTimer = null;
let pruneTimer = null;
let httpSweepTimer = null;
let isDiscoveryActive = false;
let isSweeping = false;
let lastSweepAt = 0;
let lastUdpErrorCode = null;
let lastUdpErrorAt = 0;

const discoveredPeers = new Map();

function recordNetworkError(err) {
    if (!err || !err.code) return;
    if (err.code === 'EPERM' || err.code === 'EACCES') {
        lastUdpErrorCode = err.code;
        lastUdpErrorAt = Date.now();
    }
}

function clearNetworkError() {
    lastUdpErrorCode = null;
    lastUdpErrorAt = 0;
}

function registerPeer(peerId, peerData, onPeersUpdated) {
    if (!peerId || peerId === localPeerId) return;

    const localIps = new Set(getLocalIpAddresses());
    if (peerData.ip && (localIps.has(peerData.ip) || peerData.ip === '127.0.0.1' || peerData.ip === 'localhost')) {
        return;
    }
    if (peerData.name && peerData.name === localDeviceName) {
        return;
    }

    clearNetworkError();

    const existing = discoveredPeers.get(peerId);
    const wasSharing = existing?.activeSend?.code;
    const nowSharing = peerData.activeSend?.code;

    discoveredPeers.set(peerId, peerData);

    if (!existing || wasSharing !== nowSharing || existing.ip !== peerData.ip) {
        onPeersUpdated(getDiscoveredPeers());
    }
}

function broadcastDiscovery({ getHttpPort, getActiveSend }) {
    if (!udpSocket) return;

    try {
        const packet = JSON.stringify({
            type: 'P2P_LAN_BEACON',
            peerId: localPeerId,
            name: localDeviceName,
            port: getHttpPort ? getHttpPort() : 9876,
            activeSend: getActiveSend ? getActiveSend() : null,
            time: Date.now()
        });

        const buf = Buffer.from(packet);
        const configs = getNetworkInterfaceConfigs();

        udpSocket.send(buf, 0, buf.length, UDP_PORT, MULTICAST_ADDR, recordNetworkError);
        udpSocket.send(buf, 0, buf.length, UDP_PORT, '255.255.255.255', recordNetworkError);

        for (const conf of configs) {
            if (conf.broadcast && !isVirtualOrVpnInterface(conf.name, conf.address)) {
                udpSocket.send(buf, 0, buf.length, UDP_PORT, conf.broadcast, recordNetworkError);
            }
        }
    } catch (e) {
        recordNetworkError(e);
    }
}

async function sweepSubnetForPeers({ getHttpPort, onPeersUpdated }) {
    if (!isDiscoveryActive || isSweeping) return;
    isSweeping = true;

    try {
        const port = getHttpPort ? getHttpPort() : 9876;
        const probeOpts = {
            localPeerId,
            onPeerDiscovered: (id, data) => registerPeer(id, data, onPeersUpdated),
            onNetworkError: recordNetworkError
        };

        const knownIps = Array.from(new Set(getDiscoveredPeers().map((p) => p.ip).filter(Boolean)));
        if (knownIps.length > 0) {
            await Promise.allSettled(knownIps.map((ip) => checkPeerHttp(ip, port, probeOpts)));
        }

        const allConfigs = getNetworkInterfaceConfigs();
        const lanConfigs = allConfigs.filter((c) => !isVirtualOrVpnInterface(c.name, c.address));
        const configsToScan = lanConfigs.length > 0 ? lanConfigs : allConfigs;
        const localIps = new Set(allConfigs.map((c) => c.address));
        const knownSet = new Set(knownIps);

        for (const conf of configsToScan) {
            if (!isDiscoveryActive) break;
            const ipsToScan = buildOrderedSubnetIps(conf, localIps).filter((ip) => !knownSet.has(ip));

            for (let i = 0; i < ipsToScan.length; i += SWEEP_BATCH_SIZE) {
                if (!isDiscoveryActive) break;
                const batch = ipsToScan.slice(i, i + SWEEP_BATCH_SIZE);
                await Promise.allSettled(batch.map((ip) => checkPeerHttp(ip, port, probeOpts)));
            }
        }
        lastSweepAt = Date.now();
    } finally {
        isSweeping = false;
    }
}

function startDiscoverySocket(options = {}) {
    const {
        getHttpPort = () => 9876,
        getActiveSend = () => null,
        onPeersUpdated = () => {}
    } = options;

    stopDiscoverySocket();
    isDiscoveryActive = true;

    try {
        udpSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

        udpSocket.on('error', (err) => {
            recordNetworkError(err);
            console.warn('[P2P UDP Socket] Warning:', err.message);
        });

        udpSocket.on('message', (msg, rinfo) => {
            try {
                const data = JSON.parse(msg.toString());
                const localIps = new Set(getLocalIpAddresses());
                if (data.type === 'P2P_LAN_BEACON' && data.peerId !== localPeerId && !localIps.has(rinfo.address) && data.name !== localDeviceName) {
                    registerPeer(data.peerId, {
                        id: data.peerId,
                        name: data.name,
                        ip: rinfo.address,
                        port: data.port || 9876,
                        activeSend: data.activeSend,
                        lastSeen: Date.now()
                    }, onPeersUpdated);
                }
            } catch (e) {}
        });

        udpSocket.bind(UDP_PORT, () => {
            try { udpSocket.addMembership(MULTICAST_ADDR); } catch (e) {}
            try {
                udpSocket.setBroadcast(true);
                udpSocket.setMulticastTTL(128);
            } catch (e) {}
        });
    } catch (err) {
        recordNetworkError(err);
        console.warn('[P2P Discovery] UDP init failed, relying on HTTP engine:', err.message);
    }

    broadcastTimer = setInterval(() => {
        broadcastDiscovery({ getHttpPort, getActiveSend });
    }, 4000);
    broadcastDiscovery({ getHttpPort, getActiveSend });

    sweepSubnetForPeers({ getHttpPort, onPeersUpdated }).catch(() => {});
    httpSweepTimer = setInterval(() => {
        sweepSubnetForPeers({ getHttpPort, onPeersUpdated }).catch(() => {});
    }, HTTP_SWEEP_INTERVAL_MS);

    pruneTimer = setInterval(() => {
        const now = Date.now();
        let changed = false;
        for (const [key, peer] of discoveredPeers.entries()) {
            if (now - peer.lastSeen > STALE_PEER_MS) {
                discoveredPeers.delete(key);
                changed = true;
            }
        }
        if (changed) {
            onPeersUpdated(getDiscoveredPeers());
        }
    }, 5000);
}

async function findPeerByTransferCode(code, getHttpPort = () => 9876) {
    const port = typeof getHttpPort === 'function' ? getHttpPort() : (getHttpPort || 9876);
    const probeOpts = { onNetworkError: recordNetworkError };

    const peers = getDiscoveredPeers();
    const cached = peers.find((p) => p.activeSend && (p.activeSend.code === code || p.activeSend.token === code));
    if (cached) {
        const verified = await probeIpForCode(cached.ip, cached.port || port, code, probeOpts);
        if (verified) return verified;
    }

    const allConfigs = getNetworkInterfaceConfigs();
    const lanConfigs = allConfigs.filter((c) => !isVirtualOrVpnInterface(c.name, c.address));
    const configsToScan = lanConfigs.length > 0 ? lanConfigs : allConfigs;
    const localIps = new Set(allConfigs.map((c) => c.address));

    for (const conf of configsToScan) {
        const ipsToScan = buildOrderedSubnetIps(conf, localIps);
        for (let i = 0; i < ipsToScan.length; i += PROBE_BATCH_SIZE) {
            const batch = ipsToScan.slice(i, i + PROBE_BATCH_SIZE);
            try {
                const match = await Promise.any(
                    batch.map((ip) => probeIpForCode(ip, port, code, probeOpts).then((res) => (res ? res : Promise.reject())))
                );
                if (match) return match;
            } catch (e) {}
        }
    }

    return null;
}

function stopDiscoverySocket() {
    isDiscoveryActive = false;
    if (broadcastTimer) { clearInterval(broadcastTimer); broadcastTimer = null; }
    if (pruneTimer) { clearInterval(pruneTimer); pruneTimer = null; }
    if (httpSweepTimer) { clearInterval(httpSweepTimer); httpSweepTimer = null; }
    if (udpSocket) {
        try { udpSocket.close(); } catch (e) {}
        udpSocket = null;
    }
    discoveredPeers.clear();
}

function getDiscoveredPeers() {
    return Array.from(discoveredPeers.values());
}

function getDiscoveryState() {
    return {
        isDiscoveryActive,
        isSweeping,
        lastSweepAt,
        lastUdpErrorCode,
        lastUdpErrorAt,
        peerCount: discoveredPeers.size
    };
}

module.exports = {
    startDiscoverySocket,
    broadcastDiscovery,
    sweepSubnetForPeers,
    stopDiscoverySocket,
    getDiscoveredPeers,
    getDiscoveryState,
    findPeerByTransferCode
};
