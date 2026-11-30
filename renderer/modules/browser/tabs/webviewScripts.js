const LINK_CAPTURE_SCRIPT = `
(function() {
    if (window.__yt_link_capture_injected) return;
    window.__yt_link_capture_injected = true;

    function getClosestAnchor(el) {
        while (el && el !== document && el !== document.body) {
            if (el.tagName && el.tagName.toLowerCase() === 'a' && el.href) return el;
            el = el.parentElement || el.parentNode;
        }
        return null;
    }

    function onLinkInteraction(e) {
        const isMiddle = e.button === 1;
        const isModifier = (e.metaKey || e.ctrlKey || isMiddle);
        if (!isModifier && !e.shiftKey) return;

        const anchor = getClosestAnchor(e.target);
        if (!anchor) return;

        const href = anchor.href;
        if (!href || href.startsWith('javascript:') || href === '#' || href.startsWith('#')) return;

        e.preventDefault();
        e.stopPropagation();
        console.log('[YT_BROWSER_OPEN_LINK]:' + JSON.stringify({ url: href, activate: true }));
    }

    document.addEventListener('click', onLinkInteraction, true);
    document.addEventListener('auxclick', onLinkInteraction, true);
})();
`;

export function injectLinkHandler(wv) {
    if (!wv) return;
    wv.executeJavaScript(LINK_CAPTURE_SCRIPT).catch(() => {});
}

export function injectWebstoreHelper(wv, url) {
    if (!wv || !url || !url.includes('chromewebstore.google.com/detail/')) return;
    const match = url.match(/\/detail\/(?:[^/]+\/)?([a-z]{32,33})/i);
    if (!match) return;

    const extId = match[1];
    const helperScript = `
        (function() {
            if (window.__yt_cws_preload_active) return;
            const existing = document.getElementById('yt-webstore-installer-pill');
            if (existing) existing.remove();

            const pill = document.createElement('div');
            pill.id = 'yt-webstore-installer-pill';
            pill.style.cssText = 'position:fixed; bottom:28px; right:28px; z-index:2147483647; background:#0f172a; border:1px solid rgba(255,255,255,0.15); border-radius:14px; padding:14px 20px; display:flex; align-items:center; gap:14px; box-shadow:0 12px 40px rgba(0,0,0,0.5); font-family:-apple-system,BlinkMacSystemFont,sans-serif; color:#f8fafc; font-size:13.5px; backdrop-filter:blur(12px);';
            pill.innerHTML = '<div style="display:flex;align-items:center;gap:8px;font-weight:600;"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" stroke-width="2"><path d="M20.5 11H19V7a2 2 0 0 0-2-2h-4V3.5a1.5 1.5 0 0 0-3 0V5H6a2 2 0 0 0-2 2v4H2.5a1.5 1.5 0 0 0 0 3H4v4a2 2 0 0 0 2 2h4v1.5a1.5 1.5 0 0 0 3 0V20h4a2 2 0 0 0 2-2v-4h1.5a1.5 1.5 0 0 0 0-3z"/></svg><span>Add to Research Browser</span></div><button id="btn-inject-install-ext" style="background:#2563eb;color:#fff;border:none;padding:8px 18px;border-radius:8px;font-weight:600;cursor:pointer;font-size:13px;transition:all 0.15s ease;">Install Now</button>';
            document.body.appendChild(pill);

            document.getElementById('btn-inject-install-ext').addEventListener('click', function() {
                this.disabled = true;
                this.textContent = 'Installing...';
                this.style.background = '#475569';
                console.log('[YT_BROWSER_INSTALL_EXTENSION]:${extId}');
            });
        })();
    `;

    setTimeout(() => {
        wv.executeJavaScript(helperScript).catch(() => {});
    }, 800);
}

export async function handleWebstoreInstallSignal(wv, extId) {
    if (!extId || !window.electronAPI?.extensionInstall) return;
    try {
        const res = await window.electronAPI.extensionInstall(extId);
        if (res && res.success) {
            wv.executeJavaScript(`
                (function() {
                    const btn = document.getElementById('btn-inject-install-ext');
                    if (btn) { btn.style.background = '#10b981'; btn.textContent = '✓ Installed & Active'; }
                })();
            `).catch(() => {});
            const extName = res.extension?.name || 'Extension';
            const extVer = res.extension?.version || '1.0';
            alert(`✓ Successfully installed ${extName} (v${extVer}) into Research Browser!`);
        } else {
            const errMsg = (res?.error || 'Failed').replace(/'/g, "\\'");
            wv.executeJavaScript(`
                (function() {
                    const btn = document.getElementById('btn-inject-install-ext');
                    if (btn) { btn.disabled = false; btn.style.background = '#ef4444'; btn.textContent = '✕ Install notice: ${errMsg}'; }
                })();
            `).catch(() => {});
        }
    } catch (err) {
        alert(`Install Error: ${err.message}`);
    }
}
