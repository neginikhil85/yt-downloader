const fs = require('fs');
const path = require('path');
const { readExtensionManifest } = require('./manifestReader');

const COMPAT_VERSION = 2;
const SHIM_FILE_NAME = 'bruno-compat-shim.js';

const SHIM_CODE = `// Bruno App Universal Chrome & WebExtension Compatibility Layer
(function() {
    var g = typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : {}));
    if (!g.chrome) g.chrome = {};
    var c = g.chrome;

    function makeEvent() {
        return {
            addListener: function() {},
            removeListener: function() {},
            hasListener: function() { return false; },
            hasListeners: function() { return false; }
        };
    }

    function defaultTab(id, url) {
        return {
            id: Number(id) || 1,
            index: 0,
            active: true,
            selected: true,
            highlighted: true,
            pinned: false,
            windowId: 1,
            url: url || (typeof window !== 'undefined' && window.location ? window.location.href : 'https://www.youtube.com/'),
            title: 'Active Tab',
            status: 'complete',
            incognito: false,
            width: 1280,
            height: 800
        };
    }

    if (!c.tabs) c.tabs = {};
    var t = c.tabs;
    if (!t.query) t.query = function(q, cb) { var r = [defaultTab(1)]; if (typeof cb === 'function') cb(r); return Promise.resolve(r); };
    if (!t.get) t.get = function(id, cb) { var r = defaultTab(id); if (typeof cb === 'function') cb(r); return Promise.resolve(r); };
    if (!t.getCurrent) t.getCurrent = function(cb) { return t.get(1, cb); };
    if (!t.create) {
        t.create = function(props, cb) {
            var url = (props && props.url) || 'about:blank';
            try { if (typeof window !== 'undefined' && typeof window.open === 'function') window.open(url, '_blank'); } catch(e) {}
            var r = { id: Math.floor(Math.random() * 100000) + 10, url: url, active: true, windowId: 1 };
            if (typeof cb === 'function') cb(r);
            return Promise.resolve(r);
        };
    }
    if (!t.update) t.update = function(id, props, cb) { var r = { id: Number(id) || 1, url: props ? props.url : '', active: true, windowId: 1 }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); };
    if (!t.reload) t.reload = function(id, props, cb) { if (typeof cb === 'function') cb(); return Promise.resolve(); };
    if (!t.remove) t.remove = function(ids, cb) { if (typeof cb === 'function') cb(); return Promise.resolve(); };
    if (!t.sendMessage) t.sendMessage = function(id, msg, opt, cb) { if (typeof opt === 'function') cb = opt; if (typeof cb === 'function') cb({}); return Promise.resolve({}); };
    if (!t.executeScript) t.executeScript = function(id, d, cb) { if (typeof d === 'function') cb = d; if (typeof cb === 'function') cb([null]); return Promise.resolve([null]); };
    if (!t.insertCSS) t.insertCSS = function(id, d, cb) { if (typeof d === 'function') cb = d; if (typeof cb === 'function') cb(); return Promise.resolve(); };
    ['onUpdated','onActivated','onCreated','onRemoved','onHighlighted','onMoved','onReplaced'].forEach(function(ev) { if (!t[ev]) t[ev] = makeEvent(); });

    if (!c.windows) c.windows = {};
    var w = c.windows;
    var winObj = { id: 1, focused: true, state: 'normal', type: 'normal', width: 1280, height: 800 };
    if (!w.getCurrent) w.getCurrent = function(info, cb) { if (typeof info === 'function') cb = info; if (typeof cb === 'function') cb(winObj); return Promise.resolve(winObj); };
    if (!w.getLastFocused) w.getLastFocused = function(info, cb) { return w.getCurrent(info, cb); };
    if (!w.getAll) w.getAll = function(info, cb) { if (typeof info === 'function') cb = info; var r = [winObj]; if (typeof cb === 'function') cb(r); return Promise.resolve(r); };
    if (!w.create) {
        w.create = function(data, cb) {
            var url = (data && data.url) || 'about:blank';
            try { if (typeof window !== 'undefined') window.open(url, '_blank'); } catch(e) {}
            var r = { id: Math.floor(Math.random() * 100000) + 10, focused: true };
            if (typeof cb === 'function') cb(r);
            return Promise.resolve(r);
        };
    }
    ['onFocusChanged','onCreated','onRemoved'].forEach(function(ev) { if (!w[ev]) w[ev] = makeEvent(); });

    if (!c.webNavigation) {
        c.webNavigation = {
            onBeforeNavigate: makeEvent(), onCommitted: makeEvent(), onDOMContentLoaded: makeEvent(),
            onCompleted: makeEvent(), onErrorOccurred: makeEvent(), onCreatedNavigationTarget: makeEvent(),
            onReferenceFragmentUpdated: makeEvent(), onHistoryStateUpdated: makeEvent(),
            getFrame: function(d, cb) { if (cb) cb(null); return Promise.resolve(null); },
            getAllFrames: function(d, cb) { if (cb) cb([]); return Promise.resolve([]); }
        };
    }
    if (!c.contextMenus) {
        c.contextMenus = {
            create: function(p, cb) { if (cb) cb(); return 1; },
            update: function(id, p, cb) { if (cb) cb(); return Promise.resolve(); },
            remove: function(id, cb) { if (cb) cb(); return Promise.resolve(); },
            removeAll: function(cb) { if (cb) cb(); return Promise.resolve(); },
            onClicked: makeEvent()
        };
    }
    if (!c.notifications) {
        c.notifications = {
            create: function(id, opt, cb) { if (typeof opt === 'function') cb = opt; if (cb) cb(id || '1'); return Promise.resolve(id || '1'); },
            update: function(id, opt, cb) { if (cb) cb(true); return Promise.resolve(true); },
            clear: function(id, cb) { if (cb) cb(true); return Promise.resolve(true); },
            onClicked: makeEvent(), onClosed: makeEvent(), onButtonClicked: makeEvent()
        };
    }
    if (!c.commands) {
        c.commands = { getAll: function(cb) { if (cb) cb([]); return Promise.resolve([]); }, onCommand: makeEvent() };
    }

    if (g.browser) {
        g.browser.tabs = c.tabs;
        g.browser.windows = c.windows;
        if (!g.browser.webNavigation) g.browser.webNavigation = c.webNavigation;
        if (!g.browser.contextMenus) g.browser.contextMenus = c.contextMenus;
        if (!g.browser.notifications) g.browser.notifications = c.notifications;
        if (!g.browser.commands) g.browser.commands = c.commands;
    } else {
        g.browser = c;
    }
})();
`;

function patchBackgroundManifest(extDir, manifest) {
    const bg = manifest && manifest.background;
    if (!bg) return false;
    let changed = false;

    if (Array.isArray(bg.scripts) && bg.scripts[0] !== SHIM_FILE_NAME) {
        bg.scripts.unshift(SHIM_FILE_NAME);
        changed = true;
    }

    if (typeof bg.service_worker === 'string' && bg.service_worker !== SHIM_FILE_NAME) {
        const swRel = bg.service_worker.split(path.sep).join('/').replace(/^\/+/, '');
        const swAbs = path.join(extDir, swRel);
        if (fs.existsSync(swAbs)) {
            if (bg.type === 'module') {
                const sw = fs.readFileSync(swAbs, 'utf8');
                if (!sw.includes(SHIM_FILE_NAME)) {
                    const depth = swRel.split('/').length - 1;
                    const spec = depth > 0 ? `${'../'.repeat(depth)}${SHIM_FILE_NAME}` : `./${SHIM_FILE_NAME}`;
                    fs.writeFileSync(swAbs, `import '${spec}';\n${sw}`, 'utf8');
                }
            } else {
                const wrapperName = 'bruno-sw-entry.js';
                fs.writeFileSync(
                    path.join(extDir, wrapperName),
                    `importScripts('/${SHIM_FILE_NAME}');\nimportScripts('/${swRel}');\n`,
                    'utf8'
                );
                bg.service_worker = wrapperName;
                changed = true;
            }
        }
    }
    return changed;
}

function patchPopupFallbacks(extDir) {
    const tabFallback = 'let info = await browser.runtime.sendMessage({ command: "getCurrentTabInfo", tabId });\n  if (!info || !info.settings) { info = { disabledSite: false, url: "https://www.youtube.com", id: 1, settings: { color_themes: { popup_menu: "default_theme" }, display_menu_stats: true, show_stats: true }, paused: false, domainPaused: false, blockCountPage: 0, blockCountTotal: 100, whitelisted: false }; }';
    const needle = 'const info = await browser.runtime.sendMessage({ command: "getCurrentTabInfo", tabId });';

    for (const rel of ['header.js', 'popup.js']) {
        const file = path.join(extDir, 'button', rel);
        if (fs.existsSync(file)) {
            const content = fs.readFileSync(file, 'utf8');
            if (content.includes(needle)) {
                fs.writeFileSync(file, content.replace(needle, tabFallback), 'utf8');
            }
        }
    }

    const popupSectionsJs = path.join(extDir, 'button', 'popup-sections.js');
    if (fs.existsSync(popupSectionsJs)) {
        const ps = fs.readFileSync(popupSectionsJs, 'utf8');
        if (ps.includes('sessionStorageSet(PAGE_INFO_KEY, pageInfo);') && !ps.includes('if (!pageInfo || !pageInfo.settings)')) {
            fs.writeFileSync(
                popupSectionsJs,
                ps.replace(
                    'sessionStorageSet(PAGE_INFO_KEY, pageInfo);',
                    'if (!pageInfo || !pageInfo.settings) { pageInfo = { disabledSite: false, url: "https://www.youtube.com", id: 1, settings: { display_menu_stats: true, show_stats: true, show_stats_total: true, display_stats: true }, paused: false, domainPaused: false, blockCountPage: 0, blockCountTotal: 100, whitelisted: false }; }\n    sessionStorageSet(PAGE_INFO_KEY, pageInfo);'
                ),
                'utf8'
            );
        }
    }
}

function patchExtensionCompatibility(extDir) {
    if (!extDir || !fs.existsSync(extDir)) return;
    try {
        fs.writeFileSync(path.join(extDir, SHIM_FILE_NAME), SHIM_CODE, 'utf8');
        const manifest = readExtensionManifest(extDir);
        if (manifest && patchBackgroundManifest(extDir, manifest)) {
            fs.writeFileSync(path.join(extDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
        }
        patchPopupFallbacks(extDir);
    } catch (e) {
        console.warn(`[ExtensionService] Could not patch extension ${path.basename(extDir)}:`, e.message);
    }
}

module.exports = {
    COMPAT_VERSION,
    patchExtensionCompatibility
};
