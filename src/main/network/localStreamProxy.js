const http = require('http');
const https = require('https');
const net = require('net');

let activeProxyPort = 9876;

function setLocalProxyPort(port) {
    if (Number.isFinite(port) && port > 0) {
        activeProxyPort = port;
    }
}

function getLocalProxyPort() {
    return activeProxyPort;
}

function formatProxiedStreamUrl(rawStreamUrl) {
    if (!rawStreamUrl || !rawStreamUrl.startsWith('http')) return rawStreamUrl;
    const port = getLocalProxyPort() || 9876;
    return `http://127.0.0.1:${port}/api/stream?url=${encodeURIComponent(rawStreamUrl)}`;
}

function handleForwardProxyRequest(req, res, pathname) {
    if (!req.url.startsWith('http://') || pathname.startsWith('/api') || pathname.startsWith('/portal')) {
        return false;
    }
    const parsed = new URL(req.url);
    const proxyReq = http.request({
        hostname: parsed.hostname,
        port: parsed.port || 80,
        path: parsed.pathname + parsed.search,
        method: req.method,
        headers: req.headers
    }, (proxyRes) => {
        res.writeHead(proxyRes.statusCode, proxyRes.headers);
        proxyRes.pipe(res);
    });
    proxyReq.on('error', () => {
        if (!res.headersSent) res.writeHead(502);
        res.end('Bad Gateway');
    });
    req.pipe(proxyReq);
    return true;
}

function handleMediaStreamProxyRequest(req, res, urlObj) {
    if (urlObj.pathname !== '/api/stream') return false;

    const targetUrl = urlObj.searchParams.get('url');
    if (!targetUrl) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing target url parameter' }));
        return true;
    }

    try {
        const parsedTarget = new URL(targetUrl);
        const ua = targetUrl.includes('c=ANDROID')
            ? 'com.google.android.youtube/19.29.37 (Linux; U; Android 11; en_US)'
            : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

        const clientHeaders = {
            'User-Agent': ua,
            'Accept': '*/*',
            'Accept-Encoding': 'identity;q=1, *;q=0',
            'Accept-Language': 'en-US,en;q=0.9',
            'Connection': 'keep-alive'
        };
        if (req.headers.range) clientHeaders['Range'] = req.headers.range;

        const isHttps = parsedTarget.protocol === 'https:';
        const client = isHttps ? https : http;

        const proxyReq = client.request({
            protocol: parsedTarget.protocol,
            hostname: parsedTarget.hostname,
            port: parsedTarget.port || (isHttps ? 443 : 80),
            path: parsedTarget.pathname + parsedTarget.search,
            method: 'GET',
            headers: clientHeaders,
            rejectUnauthorized: false
        }, (proxyRes) => {
            if ([301, 302, 303, 307, 308].includes(proxyRes.statusCode) && proxyRes.headers.location) {
                res.writeHead(302, { 'Location': `/api/stream?url=${encodeURIComponent(proxyRes.headers.location)}` });
                return res.end();
            }

            const responseHeaders = {
                'Access-Control-Allow-Origin': '*',
                'Content-Type': proxyRes.headers['content-type'] || 'video/mp4',
                'Accept-Ranges': 'bytes',
                'Cache-Control': 'no-cache'
            };
            if (proxyRes.headers['content-length']) responseHeaders['Content-Length'] = proxyRes.headers['content-length'];
            if (proxyRes.headers['content-range']) responseHeaders['Content-Range'] = proxyRes.headers['content-range'];

            res.writeHead(proxyRes.statusCode || 200, responseHeaders);
            proxyRes.pipe(res);
        });

        proxyReq.on('error', (err) => {
            console.error('[StreamProxy Error]:', err.message);
            if (!res.headersSent) {
                res.writeHead(502, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message }));
            }
        });

        req.on('close', () => proxyReq.destroy());
        proxyReq.end();
    } catch (err) {
        console.error('[StreamProxy Parse Error]:', err.message);
        if (!res.headersSent) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid stream URL' }));
        }
    }
    return true;
}

function attachConnectTunnelHandler(server) {
    server.on('connect', (req, clientSocket, head) => {
        const [host, port] = req.url.split(':');
        const targetPort = parseInt(port, 10) || 443;

        const serverSocket = net.connect(targetPort, host, () => {
            clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
            if (head && head.length > 0) serverSocket.write(head);
            serverSocket.pipe(clientSocket);
            clientSocket.pipe(serverSocket);
        });

        serverSocket.on('error', () => clientSocket.destroy());
        clientSocket.on('error', () => serverSocket.destroy());
        serverSocket.on('close', () => clientSocket.destroy());
        clientSocket.on('close', () => serverSocket.destroy());
    });
}

module.exports = {
    setLocalProxyPort,
    getLocalProxyPort,
    formatProxiedStreamUrl,
    handleForwardProxyRequest,
    handleMediaStreamProxyRequest,
    attachConnectTunnelHandler
};
