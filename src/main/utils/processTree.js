const { spawn } = require('child_process');

const IS_WINDOWS = process.platform === 'win32';

/**
 * Spawn options that let killProcessTree() reach every descendant (yt-dlp spawns
 * helper processes such as ffmpeg and, on Windows, a PyInstaller child).
 */
function getTreeKillableSpawnOptions() {
    return IS_WINDOWS ? { windowsHide: true } : { detached: true };
}

function isProcessAlive(child) {
    return Boolean(child && child.pid && child.exitCode === null && child.signalCode === null);
}

function killWithFallback(child, signal) {
    try {
        child.kill(signal);
    } catch (_) {}
}

function killWindowsTree(child, signal) {
    const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
    killer.on('error', () => killWithFallback(child, signal));
}

function killPosixGroup(child, signal) {
    try {
        process.kill(-child.pid, signal);
    } catch (_) {
        killWithFallback(child, signal);
    }
}

function killProcessTree(child, signal = 'SIGTERM') {
    if (!isProcessAlive(child)) return;
    if (IS_WINDOWS) {
        killWindowsTree(child, signal);
    } else {
        killPosixGroup(child, signal);
    }
}

module.exports = {
    getTreeKillableSpawnOptions,
    killProcessTree
};
