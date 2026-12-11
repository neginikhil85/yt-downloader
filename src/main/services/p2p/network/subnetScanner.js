// ==========================================================================
// YT Studio Pro — Netmask-Aware Subnet Scanner & Interface Ranker
// Supports /24, /20 (office Wi-Fi), and clamped /16+ networks across all OSes
// ==========================================================================

const MAX_SCAN_HOSTS = 4094; // /20 subnet cap to avoid socket exhaustion on /16 or /8

const VIRTUAL_OR_VPN_RE = /(utun|tun\d*|tap\d*|ppp|wg\d*|wireguard|tailscale|zerotier|hamachi|docker|veth|br-|bridge|vmnet|vboxnet|vethernet|hyper-v|awdl|llw|anpi)/i;
const PREFERRED_LAN_RE = /^(en\d+|eth\d+|wlan\d+|wi-?fi|ethernet)/i;

function ipToInt(ip) {
    if (!ip || typeof ip !== 'string') return null;
    const parts = ip.split('.');
    if (parts.length !== 4) return null;
    let acc = 0;
    for (let i = 0; i < 4; i++) {
        const octet = Number(parts[i]);
        if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
        acc = ((acc << 8) | octet) >>> 0;
    }
    return acc;
}

function intToIp(num) {
    const n = num >>> 0;
    return [
        (n >>> 24) & 255,
        (n >>> 16) & 255,
        (n >>> 8) & 255,
        n & 255
    ].join('.');
}

function netmaskToCidr(netmask) {
    const maskInt = ipToInt(netmask);
    if (maskInt === null) return 24;
    let bits = 0;
    let m = maskInt;
    while (m !== 0) {
        bits += (m & 1);
        m >>>= 1;
    }
    return bits;
}

function calculateBroadcast(ip, netmask) {
    const ipInt = ipToInt(ip);
    const maskInt = ipToInt(netmask || '255.255.255.0');
    if (ipInt === null || maskInt === null) return '255.255.255.255';
    return intToIp((ipInt | (~maskInt >>> 0)) >>> 0);
}

function isLinkLocalOrCgnat(ip) {
    const ipInt = ipToInt(ip);
    if (ipInt === null) return false;
    // 169.254.0.0/16 (link-local)
    if ((ipInt & 0xffff0000) >>> 0 === 0xa9fe0000) return true;
    // 100.64.0.0/10 (Tailscale / carrier-grade NAT)
    if ((ipInt & 0xffc00000) >>> 0 === 0x64400000) return true;
    return false;
}

function isPrivateLanIp(ip) {
    const ipInt = ipToInt(ip);
    if (ipInt === null) return false;
    // 192.168.0.0/16
    if ((ipInt & 0xffff0000) >>> 0 === 0xc0a80000) return true;
    // 10.0.0.0/8
    if ((ipInt & 0xff000000) >>> 0 === 0x0a000000) return true;
    // 172.16.0.0/12
    if ((ipInt & 0xfff00000) >>> 0 === 0xac100000) return true;
    return false;
}

function isVirtualOrVpnInterface(name, ip) {
    if (name && VIRTUAL_OR_VPN_RE.test(name)) return true;
    if (isLinkLocalOrCgnat(ip)) return true;
    return false;
}

function scoreInterfaceConfig(conf) {
    let score = 0;
    const isVirtual = isVirtualOrVpnInterface(conf.name, conf.address);
    if (!isVirtual) score += 100;
    else score -= 80;

    if (isPrivateLanIp(conf.address)) {
        score += 50;
        if (conf.address.startsWith('192.168.')) score += 15;
        else if (conf.address.startsWith('10.')) score += 10;
    }

    if (conf.name && PREFERRED_LAN_RE.test(conf.name)) score += 20;
    if (isLinkLocalOrCgnat(conf.address)) score -= 100;

    return score;
}

function calculateSubnetBounds(ip, netmask = '255.255.255.0', maxHosts = MAX_SCAN_HOSTS) {
    const ipInt = ipToInt(ip);
    const maskInt = ipToInt(netmask || '255.255.255.0');
    if (ipInt === null || maskInt === null) return null;

    const cidr = netmaskToCidr(netmask);
    const networkInt = (ipInt & maskInt) >>> 0;
    const broadcastInt = (networkInt | (~maskInt >>> 0)) >>> 0;

    let firstHost = (networkInt + 1) >>> 0;
    let lastHost = (broadcastInt - 1) >>> 0;
    if (lastHost < firstHost) return null;

    const totalHosts = (lastHost - firstHost) + 1;
    if (totalHosts > maxHosts) {
        // Clamp huge subnets (/16, /8) to local /20 window around this device's IP
        const local20Mask = 0xfffff000;
        const local20Net = (ipInt & local20Mask) >>> 0;
        const local20Broadcast = (local20Net | 0x00000fff) >>> 0;
        firstHost = Math.max(firstHost, (local20Net + 1) >>> 0);
        lastHost = Math.min(lastHost, (local20Broadcast - 1) >>> 0);
    }

    return {
        ipInt,
        cidr,
        networkInt,
        broadcastInt,
        startInt: firstHost,
        endInt: lastHost,
        clamped: totalHosts > maxHosts
    };
}

function buildOrderedSubnetIps(conf, localIpsSet = new Set()) {
    const bounds = calculateSubnetBounds(conf.address, conf.netmask);
    if (!bounds) return [];

    const localSlash24 = (bounds.ipInt >>> 8) >>> 0;
    const minSlash24 = (bounds.startInt >>> 8) >>> 0;
    const maxSlash24 = (bounds.endInt >>> 8) >>> 0;

    // Order /24 blocks radiating outward from local /24 so nearby peers respond first
    const orderedBlocks = [localSlash24];
    const maxDelta = Math.max(localSlash24 - minSlash24, maxSlash24 - localSlash24);
    for (let delta = 1; delta <= maxDelta; delta++) {
        if (localSlash24 + delta <= maxSlash24) orderedBlocks.push(localSlash24 + delta);
        if (localSlash24 - delta >= minSlash24) orderedBlocks.push(localSlash24 - delta);
    }

    const targets = [];
    for (const block24 of orderedBlocks) {
        const blockStart = Math.max(bounds.startInt, (block24 << 8) >>> 0);
        const blockEnd = Math.min(bounds.endInt, ((block24 << 8) | 255) >>> 0);
        for (let current = blockStart; current <= blockEnd; current++) {
            const candidateIp = intToIp(current);
            if (!localIpsSet.has(candidateIp)) {
                targets.push(candidateIp);
            }
        }
    }
    return targets;
}

module.exports = {
    MAX_SCAN_HOSTS,
    ipToInt,
    intToIp,
    netmaskToCidr,
    calculateBroadcast,
    isPrivateLanIp,
    isVirtualOrVpnInterface,
    scoreInterfaceConfig,
    calculateSubnetBounds,
    buildOrderedSubnetIps
};
