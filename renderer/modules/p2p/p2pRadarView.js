// ==========================================================================
// YT Studio Pro — Clean Nearby Devices List View
// Renders discovered LAN peers cleanly without circular radar clutter
// ==========================================================================

import { escapeHtml } from '../utils.js';

function filterExternalPeers(rawPeers, localInfo) {
    return (rawPeers || []).filter((p) => {
        if (!p) return false;
        if (localInfo) {
            if (p.id && p.id === localInfo.peerId) return false;
            if (p.name && p.name === localInfo.name) return false;
            if (p.ip && (p.ip === localInfo.localIp || p.ip === '127.0.0.1' || p.ip === 'localhost')) return false;
        }
        return true;
    });
}

function buildEmptyPeersMarkup() {
    return `
        <div class="ds-peer-empty">
            <div class="ds-peer-empty-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg>
            </div>
            <h5>No nearby devices found</h5>
            <p>Open YT Studio Pro on another computer on the same Wi-Fi network, or transfer with a phone below.</p>
        </div>
    `;
}

function buildPeerRowMarkup(peer) {
    const hasActiveSend = Boolean(peer.activeSend);
    const fileName = hasActiveSend ? (peer.activeSend.name || peer.activeSend.file?.name || 'File') : '';
    const fileSize = hasActiveSend ? (peer.activeSend.formattedSize || peer.activeSend.file?.formattedSize || '') : '';
    const token = hasActiveSend ? (peer.activeSend.token || '') : '';
    const code = hasActiveSend ? (peer.activeSend.code || '') : '';

    const subText = hasActiveSend
        ? `Sharing: ${escapeHtml(fileName)}${fileSize ? ` (${escapeHtml(fileSize)})` : ''}`
        : `${escapeHtml(peer.ip || 'Local Wi-Fi')} • Ready`;

    const actionChip = hasActiveSend
        ? '<span class="ds-peer-action-pill">Receive</span>'
        : '<span class="ds-peer-status-tag">Online</span>';

    return `
        <button class="ds-peer-list-item${hasActiveSend ? ' has-file' : ''}"
            type="button"
            data-ip="${escapeHtml(peer.ip || '')}"
            data-port="${peer.port || 9876}"
            data-code="${escapeHtml(code)}"
            data-token="${escapeHtml(token)}"
            data-name="${escapeHtml(peer.name || 'Device')}"
            data-size="${escapeHtml(fileSize)}"
            data-filename="${escapeHtml(fileName)}"
            data-has-send="${hasActiveSend ? '1' : '0'}">
            <div class="ds-peer-row-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg>
            </div>
            <div class="ds-peer-row-meta">
                <span class="ds-peer-row-name">${escapeHtml(peer.name || 'Device')}</span>
                <span class="ds-peer-row-sub">${subText}</span>
            </div>
            ${actionChip}
        </button>
    `;
}

export function initP2PRadarView(options = {}) {
    const { onSelectPeer = () => {}, onRefreshDiagnostics = () => {} } = options;
    const peersList = document.getElementById('toffee-peers-list');
    const countEl = document.getElementById('ds-peers-count');
    const bannerEl = document.getElementById('ds-network-banner');

    let localInfo = null;
    let lastRenderedHash = '';
    let lastBannerHash = '';

    if (window.electronAPI?.p2pGetLocalInfo) {
        window.electronAPI.p2pGetLocalInfo().then((info) => {
            localInfo = info;
        }).catch(() => {});
    }

    function renderDiagnostics(diag) {
        if (!bannerEl) return;
        const issue = diag?.issues?.[0] || null;
        const hash = issue ? JSON.stringify(issue) : '';
        if (hash === lastBannerHash) return;
        lastBannerHash = hash;

        if (!issue) {
            bannerEl.style.display = 'none';
            bannerEl.innerHTML = '';
            return;
        }

        bannerEl.classList.toggle('is-error', issue.severity === 'error');
        bannerEl.style.display = 'flex';
        bannerEl.innerHTML = `
            <div class="ds-network-banner-title">${escapeHtml(issue.title)}</div>
            <div class="ds-network-banner-msg">${escapeHtml(issue.message)}</div>
            ${issue.actionLabel ? `
                <div class="ds-network-banner-actions">
                    <button type="button" class="ds-network-banner-btn" id="btn-ds-network-action">${escapeHtml(issue.actionLabel)}</button>
                </div>
            ` : ''}
        `;

        const actionBtn = document.getElementById('btn-ds-network-action');
        if (actionBtn && issue.actionId) {
            actionBtn.addEventListener('click', async () => {
                if (window.electronAPI?.p2pOpenNetworkSettings) {
                    await window.electronAPI.p2pOpenNetworkSettings(issue.actionId);
                    setTimeout(() => onRefreshDiagnostics(), 1500);
                }
            });
        }
    }

    function renderPeers(rawPeers) {
        if (!peersList) return;

        const peers = filterExternalPeers(rawPeers, localInfo);
        const currentHash = JSON.stringify(peers);
        if (currentHash === lastRenderedHash) return;
        lastRenderedHash = currentHash;

        if (countEl) countEl.textContent = `${peers.length} found`;

        if (peers.length === 0) {
            peersList.innerHTML = buildEmptyPeersMarkup();
            return;
        }

        peersList.innerHTML = peers.map(buildPeerRowMarkup).join('');

        peersList.querySelectorAll('.ds-peer-list-item').forEach((node) => {
            node.addEventListener('click', (e) => {
                e.stopPropagation();
                if (node.getAttribute('data-has-send') !== '1') return;
                onSelectPeer({
                    ip: node.getAttribute('data-ip'),
                    port: parseInt(node.getAttribute('data-port'), 10) || 9876,
                    code: node.getAttribute('data-code'),
                    token: node.getAttribute('data-token'),
                    file: {
                        name: node.getAttribute('data-filename') || node.getAttribute('data-name'),
                        formattedSize: node.getAttribute('data-size') || ''
                    }
                });
            });
        });
    }

    return { renderPeers, renderDiagnostics };
}
