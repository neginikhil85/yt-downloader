// ==========================================================================
// YT Studio Pro — Cross-OS P2P Network Diagnostics & Settings Launcher
// Detects Local Network blocks (macOS), Firewall (Windows/Linux), VPN, Offline
// ==========================================================================

const { shell } = require('electron');
const { exec } = require('child_process');
const { getNetworkInterfaceConfigs } = require('../p2pUtils');
const { isVirtualOrVpnInterface } = require('./subnetScanner');

let cachedFirewallBlocked = null;
let lastFirewallCheckAt = 0;
const FIREWALL_CACHE_MS = 30000;

function checkWindowsFirewallRule() {
    if (process.platform !== 'win32') return Promise.resolve(false);
    const now = Date.now();
    if (cachedFirewallBlocked !== null && (now - lastFirewallCheckAt) < FIREWALL_CACHE_MS) {
        return Promise.resolve(cachedFirewallBlocked);
    }

    return new Promise((resolve) => {
        exec('netsh advfirewall firewall show rule name="bruno"', { timeout: 2500 }, (err, stdout = '') => {
            lastFirewallCheckAt = Date.now();
            if (err) {
                // Rule missing -> might still be allowed via node/electron rule, only warn if no electron/bruno rule found
                exec('netsh advfirewall firewall show rule name=all | findstr /I "bruno"', { timeout: 2500 }, (err2, out2 = '') => {
                    cachedFirewallBlocked = Boolean(err2 || !out2.trim());
                    resolve(cachedFirewallBlocked);
                });
                return;
            }
            const disabled = /Enabled:\s*No/i.test(stdout);
            cachedFirewallBlocked = disabled;
            resolve(cachedFirewallBlocked);
        });
    });
}

async function getNetworkDiagnostics({ getHttpPort = () => 9876, getDiscoveryState = () => ({}) } = {}) {
    const configs = getNetworkInterfaceConfigs();
    const discovery = getDiscoveryState() || {};
    const lanConfigs = configs.filter((c) => !isVirtualOrVpnInterface(c.name, c.address));
    const vpnConfigs = configs.filter((c) => isVirtualOrVpnInterface(c.name, c.address) && !c.address.startsWith('169.254.'));
    const primary = lanConfigs[0] || configs[0] || null;
    const issues = [];

    if (configs.length === 0) {
        issues.push({
            id: 'offline',
            severity: 'error',
            title: 'No Wi-Fi or LAN connection',
            message: 'Connect both devices to the same Wi-Fi network or Mobile Hotspot to share files.',
            actionLabel: process.platform === 'darwin' ? 'Open Wi-Fi Settings' : 'Open Network Settings',
            actionId: 'open-wifi-settings'
        });
    } else if (
        process.platform === 'darwin' &&
        (discovery.lastUdpErrorCode === 'EPERM' || discovery.lastUdpErrorCode === 'EACCES')
    ) {
        issues.push({
            id: 'macos-local-network',
            severity: 'error',
            title: 'Local Network Access Blocked',
            message: 'macOS is blocking local Wi-Fi discovery. Enable Local Network access for bruno in System Settings.',
            actionLabel: 'Open Local Network Settings',
            actionId: 'open-local-network-settings'
        });
    } else if (process.platform === 'win32') {
        const fwBlocked = await checkWindowsFirewallRule();
        if (fwBlocked && discovery.peerCount === 0) {
            issues.push({
                id: 'windows-firewall',
                severity: 'warning',
                title: 'Windows Firewall Check',
                message: `If other devices cannot see this PC, allow incoming port ${getHttpPort()} in Windows Defender Firewall.`,
                actionLabel: 'Allow Firewall Access',
                actionId: 'allow-windows-firewall'
            });
        }
    }

    if (vpnConfigs.length > 0 && discovery.peerCount === 0 && issues.length === 0) {
        issues.push({
            id: 'vpn-active',
            severity: 'warning',
            title: 'VPN Connection Active',
            message: 'A VPN adapter is active. If nearby devices do not appear, enable LAN access in your VPN or pause it briefly.',
            actionLabel: '',
            actionId: ''
        });
    }

    return {
        platform: process.platform,
        status: issues.some((i) => i.severity === 'error') ? 'error' : (issues.length > 0 ? 'warning' : 'ok'),
        primaryIp: primary ? primary.address : null,
        subnetCidr: primary ? `${primary.address}/${primary.cidr || 24}` : null,
        interfaceName: primary ? primary.name : null,
        httpPort: getHttpPort(),
        peerCount: discovery.peerCount || 0,
        issues
    };
}

async function openNetworkSettings(actionId, { getHttpPort = () => 9876 } = {}) {
    try {
        if (process.platform === 'darwin') {
            if (actionId === 'open-wifi-settings') {
                await shell.openExternal('x-apple.systempreferences:com.apple.Network-Settings.extension');
            } else {
                await shell.openExternal('x-apple.systempreferences:com.apple.PrivacySecurity.extension?Privacy_LocalNetwork');
            }
            return { success: true };
        }

        if (process.platform === 'win32') {
            if (actionId === 'allow-windows-firewall') {
                const port = getHttpPort();
                const exePath = process.execPath.replace(/'/g, "''");
                const psCmd = [
                    `netsh advfirewall firewall delete rule name='bruno' | Out-Null;`,
                    `netsh advfirewall firewall add rule name='bruno' dir=in action=allow program='${exePath}' enable=yes profile=any;`,
                    `netsh advfirewall firewall add rule name='bruno P2P Port' dir=in action=allow protocol=TCP localport=${port} enable=yes profile=any`
                ].join(' ');
                exec(`powershell -NoProfile -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -Command \"${psCmd.replace(/"/g, '\\"')}\"'"`, () => {
                    cachedFirewallBlocked = false;
                });
                return { success: true, triggeredPrompt: true };
            }
            if (actionId === 'open-wifi-settings') {
                await shell.openExternal('ms-settings:network-wifi');
                return { success: true };
            }
            exec('control firewall.cpl');
            return { success: true };
        }

        if (actionId === 'open-wifi-settings') {
            exec('nm-connection-editor || gnome-control-center wifi');
        }
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

module.exports = {
    getNetworkDiagnostics,
    openNetworkSettings
};
