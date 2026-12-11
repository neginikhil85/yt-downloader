// ==========================================================================
// YT Studio Pro — Batched HTTP Peer Prober & Subnet Radar Sweeper
// Discovers peers & resolves PINs over HTTP even when UDP broadcast is blocked
// ==========================================================================

const http = require('http');

function checkPeerHttp(ip, port, { localPeerId, onPeerDiscovered, onNetworkError }) {
    return new Promise((resolve) => {
        const req = http.get(`http://${ip}:${port}/api/p2p/info`, { timeout: 650 }, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                resolve(false);
                return;
            }
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                try {
                    const json = JSON.parse(data);
                    if (json.peerId && json.peerId !== localPeerId) {
                        onPeerDiscovered(json.peerId, {
                            id: json.peerId,
                            name: json.name,
                            ip,
                            port,
                            activeSend: json.activeSend,
                            lastSeen: Date.now()
                        });
                        resolve(true);
                        return;
                    }
                } catch (e) {}
                resolve(false);
            });
        });

        req.on('error', (err) => {
            if (onNetworkError) onNetworkError(err);
            resolve(false);
        });
        req.on('timeout', () => {
            req.destroy();
            resolve(false);
        });
    });
}

function probeIpForCode(ip, port, code, { onNetworkError } = {}) {
    return new Promise((resolve) => {
        const req = http.get(`http://${ip}:${port}/api/p2p/probe?code=${encodeURIComponent(code)}`, { timeout: 1000 }, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                resolve(null);
                return;
            }
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                try {
                    const json = JSON.parse(data);
                    if (json.match) {
                        resolve({ ip, port, peerId: json.peerId, name: json.name, file: json.file });
                        return;
                    }
                } catch (e) {}
                resolve(null);
            });
        });

        req.on('error', (err) => {
            if (onNetworkError) onNetworkError(err);
            resolve(null);
        });
        req.on('timeout', () => {
            req.destroy();
            resolve(null);
        });
    });
}

module.exports = {
    checkPeerHttp,
    probeIpForCode
};
