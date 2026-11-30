// ==========================================================================
// YT Studio Pro — P2P Local HTTP Server Coordinator
// Composes localStreamProxy (stream + CONNECT tunnel) and p2pRoutesHandler
// ==========================================================================

const http = require('http');
const {
    setLocalProxyPort,
    getLocalProxyPort,
    handleForwardProxyRequest,
    handleMediaStreamProxyRequest,
    attachConnectTunnelHandler
} = require('../../network/localStreamProxy');
const { createP2PRoutesHandler } = require('./p2pRoutesHandler');
const { downloadFileFromPeer } = require('./p2pPeerClient');

let httpServer = null;
let httpPort = 9876;
const activeHttpResponses = new Set();

function applyCorsHeaders(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Transfer-Code, X-File-Name, X-File-Size, Range');
}

function startHttpServer(options = {}) {
    if (httpServer) return Promise.resolve(httpPort);

    const {
        port = 9876,
        localPeerId,
        localDeviceName,
        getActiveSend = () => null,
        onSendProgress = () => {},
        onSendComplete = () => {},
        onReceiveProgress = () => {},
        onReceiveComplete = () => {}
    } = options;

    const routeP2PRequest = createP2PRoutesHandler({
        localPeerId,
        localDeviceName,
        getActiveSend,
        activeHttpResponses,
        onSendProgress,
        onSendComplete,
        onReceiveProgress,
        onReceiveComplete
    });

    return new Promise((resolve) => {
        httpPort = port;
        setLocalProxyPort(httpPort);

        httpServer = http.createServer((req, res) => {
            const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
            applyCorsHeaders(res);

            if (req.method === 'OPTIONS') {
                res.writeHead(204);
                res.end();
                return;
            }

            if (handleForwardProxyRequest(req, res, urlObj.pathname)) return;
            if (handleMediaStreamProxyRequest(req, res, urlObj)) return;
            if (routeP2PRequest(req, res, urlObj)) return;

            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Endpoint not found' }));
        });

        attachConnectTunnelHandler(httpServer);

        httpServer.listen(port, '0.0.0.0', () => {
            setLocalProxyPort(httpPort);
            console.log(`[P2P Stream Server] Active on port ${httpPort}`);
            resolve(httpPort);
        });

        httpServer.on('error', (err) => {
            if (err.code === 'EADDRINUSE') {
                httpPort += 1;
                setLocalProxyPort(httpPort);
                console.warn(`[P2P Stream Server] Port busy, trying ${httpPort}...`);
                httpServer.listen(httpPort, '0.0.0.0', () => resolve(httpPort));
            } else {
                console.error('[P2P Stream Server] Error:', err);
                resolve(httpPort);
            }
        });
    });
}
function abortActiveStreams() {
    for (const res of activeHttpResponses) {
        try {
            res.destroy(new Error('Session cancelled by sender'));
        } catch (e) {}
    }
    activeHttpResponses.clear();
}

function getHttpPort() {
    return getLocalProxyPort();
}

function stopHttpServer() {
    abortActiveStreams();
    if (httpServer) {
        try {
            httpServer.close();
        } catch (e) {}
        httpServer = null;
    }
}

module.exports = {
    startHttpServer,
    abortActiveStreams,
    getHttpPort,
    stopHttpServer,
    downloadFileFromPeer
};
