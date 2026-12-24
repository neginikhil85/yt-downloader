// ==========================================================================
// Main-process in-memory error & crash log ring buffer
// Captures main warnings/errors, crashes, renderer errors, and webview errors
// so the in-app Error Console can inspect failures in real time.
// ==========================================================================

const fs = require('fs');
const path = require('path');

const MAX_LOG_ENTRIES = 500;
const CRASH_LOG_TAIL_BYTES = 64 * 1024;

let nextId = 1;
const entries = [];
const listeners = new Set();

function truncate(value, maxLen = 4000) {
    const str = String(value ?? '');
    return str.length > maxLen ? `${str.slice(0, maxLen)}…` : str;
}

function serializeDetail(detail) {
    if (detail == null) return '';
    if (typeof detail === 'string') return truncate(detail);
    if (detail instanceof Error) {
        return truncate(`${detail.name}: ${detail.message}\n${detail.stack || ''}`.trim());
    }
    try {
        return truncate(JSON.stringify(detail, null, 2));
    } catch {
        return truncate(String(detail));
    }
}

function normalizeLevel(level) {
    const lower = String(level || 'error').toLowerCase();
    if (lower === 'crash' || lower === 'fatal') return 'crash';
    if (lower === 'warn' || lower === 'warning') return 'warn';
    if (lower === 'info' || lower === 'log') return 'info';
    return 'error';
}

function addLog({ level = 'error', source = 'main', category = 'general', message = '', detail = '', url = '' } = {}) {
    const entry = {
        id: nextId++,
        timestamp: new Date().toISOString(),
        level: normalizeLevel(level),
        source: String(source || 'main').toLowerCase(),
        category: String(category || 'general'),
        message: truncate(message || '(no message)', 1000),
        detail: serializeDetail(detail),
        url: truncate(url || '', 500)
    };

    entries.push(entry);
    if (entries.length > MAX_LOG_ENTRIES) {
        entries.splice(0, entries.length - MAX_LOG_ENTRIES);
    }

    for (const listener of listeners) {
        try {
            listener(entry);
        } catch {
            // Never let a UI subscriber break logging
        }
    }

    return entry;
}

function getLogs() {
    return entries.slice();
}

function clearLogs() {
    entries.length = 0;
    return true;
}

function subscribeLogs(listener) {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function readCrashLogTail(logPath) {
    if (!logPath || !fs.existsSync(logPath)) return '';
    try {
        const stat = fs.statSync(logPath);
        if (stat.size === 0) return '';
        const start = Math.max(0, stat.size - CRASH_LOG_TAIL_BYTES);
        const length = stat.size - start;
        const fd = fs.openSync(logPath, 'r');
        try {
            const buffer = Buffer.alloc(length);
            fs.readSync(fd, buffer, 0, length, start);
            const text = buffer.toString('utf8');
            return start > 0 ? `… (truncated earlier logs)\n${text}` : text;
        } finally {
            fs.closeSync(fd);
        }
    } catch (err) {
        return `[Unable to read crash log: ${err.message}]`;
    }
}

function formatConsoleArgs(args) {
    const parts = [];
    let stackDetail = '';
    for (const arg of args) {
        if (arg instanceof Error) {
            parts.push(`${arg.name}: ${arg.message}`);
            if (arg.stack) stackDetail = stackDetail ? `${stackDetail}\n${arg.stack}` : arg.stack;
        } else if (typeof arg === 'object' && arg !== null) {
            try {
                const json = JSON.stringify(arg);
                parts.push(json.length > 300 ? `${json.slice(0, 300)}…` : json);
                if (!stackDetail) stackDetail = serializeDetail(arg);
            } catch {
                parts.push(String(arg));
            }
        } else {
            parts.push(String(arg));
        }
    }
    return { message: parts.join(' '), detail: stackDetail };
}

let consoleHookInstalled = false;

function installMainConsoleCapture() {
    if (consoleHookInstalled) return;
    consoleHookInstalled = true;

    let inHook = false;
    for (const [method, level] of [['error', 'error'], ['warn', 'warn']]) {
        const original = console[method].bind(console);
        console[method] = (...args) => {
            original(...args);
            if (inHook) return;
            inHook = true;
            try {
                const { message, detail } = formatConsoleArgs(args);
                if (!message.startsWith('[CRASH]')) {
                    const source = message.includes('[Adblock') ? 'adblock'
                        : (message.includes('[Network') || message.includes('[Netskope')) ? 'network'
                        : message.includes('[Renderer ') ? 'renderer'
                        : 'main';
                    addLog({ level, source, category: `console.${method}`, message, detail });
                }
            } catch {
                // Never break stdout/stderr logging
            } finally {
                inHook = false;
            }
        };
    }
}

module.exports = {
    addLog,
    getLogs,
    clearLogs,
    subscribeLogs,
    readCrashLogTail,
    installMainConsoleCapture
};
