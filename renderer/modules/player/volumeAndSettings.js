import { byId, qsa } from '../../core/domUtils.js';
import { appEvents } from '../../core/eventBus.js';
import { state } from '../state.js';

function applyStreamAndRestore({ videoEl, audioEl, streamUrl, audioUrl, savedTime, wasPlaying }) {
    videoEl.src = streamUrl;
    if (audioUrl && audioEl) {
        audioEl.src = audioUrl;
        audioEl.volume = videoEl.volume;
        audioEl.muted = videoEl.muted;
        audioEl.playbackRate = videoEl.playbackRate;
    } else if (audioEl) {
        audioEl.pause();
        audioEl.removeAttribute('src');
    }

    videoEl.addEventListener('loadedmetadata', () => {
        if (savedTime > 0) {
            try { videoEl.currentTime = savedTime; } catch {}
            if (audioEl?.src) { try { audioEl.currentTime = savedTime; } catch {} }
        }
        if (wasPlaying) {
            videoEl.play().catch((e) => console.warn('Play notice on quality switch:', e.message || e));
            if (audioEl?.src) audioEl.play().catch(() => {});
        }
    }, { once: true });
}

async function switchStreamQuality(btn, qualityOpts) {
    const quality = btn.dataset.quality || 'auto';
    qualityOpts.forEach((o) => o.classList.remove('active'));
    btn.classList.add('active');

    const settingsMenu = byId('yt-settings-menu');
    if (settingsMenu) settingsMenu.style.display = 'none';

    const videoEl = byId('cinema-video');
    const audioEl = byId('cinema-audio');
    if (!state.currentVideoData?.url || !videoEl) return;

    const savedTime = videoEl.currentTime || 0;
    const wasPlaying = !videoEl.paused;
    const cached = state.cachedResolutions || [];

    const matchedRes = quality === 'auto'
        ? (cached.find((r) => r.height === 1080 && r.streamUrl) ||
           cached.find((r) => r.height > 0 && r.height <= 1080 && r.streamUrl) ||
           cached.find((r) => r.height > 0 && r.streamUrl))
        : cached.find((r) => r.quality === quality || (parseInt(quality, 10) && r.height === parseInt(quality, 10)));

    if (matchedRes?.streamUrl) {
        applyStreamAndRestore({
            videoEl,
            audioEl,
            streamUrl: matchedRes.streamUrl,
            audioUrl: matchedRes.audioUrl,
            savedTime,
            wasPlaying
        });
        return;
    }

    const playerLoader = byId('player-loader');
    if (playerLoader) {
        playerLoader.style.display = 'flex';
        const span = playerLoader.querySelector('span');
        if (span) span.textContent = `Switching to ${btn.textContent.trim()}...`;
    }

    try {
        const res = await window.electronAPI.getStreamUrl(state.currentVideoData.url, quality);
        if (playerLoader) playerLoader.style.display = 'none';
        if (res?.success && res.streamUrl) {
            applyStreamAndRestore({
                videoEl,
                audioEl,
                streamUrl: res.streamUrl,
                audioUrl: res.audioUrl,
                savedTime,
                wasPlaying
            });
        }
    } catch (err) {
        if (playerLoader) playerLoader.style.display = 'none';
        console.error('Quality switch error:', err);
    }
}

export function bindVolumeAndSettings({ videoEl }) {
    const btnMute = byId('btn-mute');
    const volHigh = byId('vol-high');
    const volLow = byId('vol-low');
    const volMuted = byId('vol-muted');
    const volumeSlider = byId('volume-slider');
    const btnSettings = byId('btn-settings');
    const settingsMenu = byId('yt-settings-menu');
    const tabBtnQuality = byId('tab-btn-quality');
    const tabBtnSpeed = byId('tab-btn-speed');
    const qualityList = byId('yt-quality-list');
    const speedList = byId('yt-speed-list');

    let previousVolume = 0.9;

    function updateVolume(val) {
        const clamped = Math.max(0, Math.min(1, val));
        videoEl.volume = clamped;
        videoEl.muted = clamped === 0;
        if (volumeSlider) volumeSlider.value = clamped;

        if (volHigh) volHigh.style.display = clamped >= 0.5 ? 'block' : 'none';
        if (volLow) volLow.style.display = (clamped > 0 && clamped < 0.5) ? 'block' : 'none';
        if (volMuted) volMuted.style.display = clamped === 0 ? 'block' : 'none';
    }

    volumeSlider?.addEventListener('input', () => {
        const v = parseFloat(volumeSlider.value);
        updateVolume(v);
        if (v > 0) previousVolume = v;
    });

    btnMute?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (videoEl.volume > 0) {
            previousVolume = videoEl.volume;
            updateVolume(0);
        } else {
            updateVolume(previousVolume || 0.9);
        }
    });

    if (tabBtnQuality && tabBtnSpeed && qualityList && speedList) {
        tabBtnQuality.addEventListener('click', (e) => {
            e.stopPropagation();
            tabBtnQuality.classList.add('active');
            tabBtnSpeed.classList.remove('active');
            qualityList.style.display = 'flex';
            speedList.style.display = 'none';
        });

        tabBtnSpeed.addEventListener('click', (e) => {
            e.stopPropagation();
            tabBtnSpeed.classList.add('active');
            tabBtnQuality.classList.remove('active');
            speedList.style.display = 'flex';
            qualityList.style.display = 'none';
        });
    }

    if (btnSettings && settingsMenu) {
        btnSettings.addEventListener('click', (e) => {
            e.stopPropagation();
            settingsMenu.style.display = settingsMenu.style.display === 'block' ? 'none' : 'block';
        });

        document.addEventListener('click', (e) => {
            if (!e.target.closest('.yt-settings-wrap')) {
                settingsMenu.style.display = 'none';
            }
        });

        const speedOpts = qsa('#yt-speed-list .yt-menu-opt');
        speedOpts.forEach((btn) => {
            btn.addEventListener('click', () => {
                videoEl.playbackRate = parseFloat(btn.dataset.speed || '1.0');
                speedOpts.forEach((o) => o.classList.remove('active'));
                btn.classList.add('active');
                settingsMenu.style.display = 'none';
            });
        });

        const initialQualityOpts = qsa('#yt-quality-list .yt-menu-opt');
        initialQualityOpts.forEach((btn) => {
            btn.addEventListener('click', () => switchStreamQuality(btn, initialQualityOpts));
        });
    }

    return {
        updateVolume,
        btnMute,
        isSettingsMenuOpen: () => settingsMenu?.style.display === 'block'
    };
}

export function renderDynamicResolutions(resolutions = []) {
    state.cachedResolutions = resolutions;
    const qualityList = byId('yt-quality-list');
    const dlPresetsContainer = byId('player-dl-presets');

    if (qualityList && resolutions.length > 0) {
        const videoRes = resolutions.filter((r) => r.height > 0);
        let html = '<button class="yt-menu-opt active" data-quality="auto">Auto (Best Quality)</button>';
        videoRes.forEach((r) => {
            const sizeLabel = r.sizeStr ? ` (${r.sizeStr})` : '';
            html += `<button class="yt-menu-opt" data-quality="${r.quality}">${r.label}${sizeLabel}</button>`;
        });
        qualityList.innerHTML = html;

        const qualityOpts = qsa('.yt-menu-opt', qualityList);
        qualityOpts.forEach((btn) => {
            btn.addEventListener('click', () => switchStreamQuality(btn, qualityOpts));
        });
    }

    if (dlPresetsContainer && resolutions.length > 0) {
        dlPresetsContainer.innerHTML = '';
        resolutions.forEach((r, idx) => {
            const btn = document.createElement('button');
            const isTop = idx === 0 && r.height > 0;
            btn.className = `btn-dl-preset ${isTop ? 'primary' : ''} ${r.height === 0 ? 'audio' : ''}`;
            btn.setAttribute('data-format', r.quality);

            const sizeLabel = r.sizeStr ? ` • ${r.sizeStr}` : '';
            if (isTop) {
                btn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg> ${r.label}${sizeLabel}`;
            } else {
                btn.textContent = `${r.label}${sizeLabel}`;
            }

            btn.addEventListener('click', () => {
                if (!state.currentVideoData) return;
                appEvents.emit('download:start', {
                    url: state.currentVideoData.url,
                    title: state.currentVideoData.title,
                    formatPreset: r.quality
                });
            });

            dlPresetsContainer.appendChild(btn);
        });
    }
}
