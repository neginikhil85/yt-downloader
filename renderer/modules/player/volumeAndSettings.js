import { byId, qsa } from '../../core/domUtils.js';
import { appEvents } from '../../core/eventBus.js';
import { state } from '../state.js';

function findMatchingResolution(resolutions = [], quality = 'auto') {
    if (!Array.isArray(resolutions) || resolutions.length === 0) return null;
    if (quality === 'auto') {
        return resolutions.find((r) => r.height === 1080 && r.streamUrl) ||
            resolutions.find((r) => r.height > 0 && r.height <= 1080 && r.streamUrl) ||
            resolutions.find((r) => r.height > 0 && r.streamUrl) ||
            null;
    }
    const targetHeight = parseInt(quality, 10);
    return resolutions.find((r) => r.quality === quality || (targetHeight && r.height === targetHeight)) || null;
}

function resolveStreamsForCurrentAudio(matchedRes) {
    if (!matchedRes) return { streamUrl: null, audioUrl: null };
    const track = state.selectedAudioTrack;
    if (track?.audioUrl) {
        if (matchedRes.audioUrl) {
            return { streamUrl: matchedRes.streamUrl, audioUrl: track.audioUrl };
        }
        if (!track.isDefault && matchedRes.adaptiveStreamUrl) {
            return { streamUrl: matchedRes.adaptiveStreamUrl, audioUrl: track.audioUrl };
        }
    }
    return { streamUrl: matchedRes.streamUrl, audioUrl: matchedRes.audioUrl };
}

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

function switchAudioTrack(track, audioOpts) {
    if (!track?.audioUrl) return;
    audioOpts.forEach((o) => o.classList.remove('active'));
    const clickedBtn = audioOpts.find((o) => o.dataset.audioKey === track.key);
    if (clickedBtn) clickedBtn.classList.add('active');

    const settingsMenu = byId('yt-settings-menu');
    if (settingsMenu) settingsMenu.style.display = 'none';

    const videoEl = byId('cinema-video');
    const audioEl = byId('cinema-audio');
    if (!videoEl || !audioEl) return;

    state.selectedAudioTrack = track;
    const savedTime = videoEl.currentTime || 0;
    const wasPlaying = !videoEl.paused;
    const matchedRes = findMatchingResolution(state.cachedResolutions || [], state.currentQuality || 'auto');

    // If current video element is muxed (audio baked in), switch to adaptive video + selected audio track
    const needsVideoSwap = matchedRes && !matchedRes.audioUrl && (
        (!track.isDefault && matchedRes.adaptiveStreamUrl) ||
        (track.isDefault && matchedRes.streamUrl && videoEl.src !== matchedRes.streamUrl)
    );

    if (needsVideoSwap) {
        const { streamUrl, audioUrl } = resolveStreamsForCurrentAudio(matchedRes);
        if (streamUrl) {
            applyStreamAndRestore({ videoEl, audioEl, streamUrl, audioUrl, savedTime, wasPlaying });
            return;
        }
    }

    // Adaptive playback: swap only the audio track while keeping the video stream intact
    if (wasPlaying) videoEl.pause();
    audioEl.pause();
    audioEl.src = track.audioUrl;
    audioEl.volume = videoEl.volume;
    audioEl.muted = videoEl.muted;
    audioEl.playbackRate = videoEl.playbackRate;

    let settled = false;
    const resumeAfterTrackSwap = () => {
        if (settled) return;
        settled = true;
        if (savedTime > 0) {
            try { audioEl.currentTime = savedTime; } catch {}
        }
        if (wasPlaying) {
            videoEl.play().catch(() => {});
            audioEl.play().catch((e) => console.warn('Audio track play notice:', e.message || e));
        }
    };
    audioEl.addEventListener('loadedmetadata', resumeAfterTrackSwap, { once: true });
    audioEl.addEventListener('error', resumeAfterTrackSwap, { once: true });
}

async function switchStreamQuality(btn, qualityOpts) {
    const quality = btn.dataset.quality || 'auto';
    state.currentQuality = quality;
    qualityOpts.forEach((o) => o.classList.remove('active'));
    btn.classList.add('active');

    const settingsMenu = byId('yt-settings-menu');
    if (settingsMenu) settingsMenu.style.display = 'none';

    const videoEl = byId('cinema-video');
    const audioEl = byId('cinema-audio');
    if (!state.currentVideoData?.url || !videoEl) return;

    const savedTime = videoEl.currentTime || 0;
    const wasPlaying = !videoEl.paused;
    const matchedRes = findMatchingResolution(state.cachedResolutions || [], quality);

    if (matchedRes?.streamUrl) {
        const { streamUrl, audioUrl } = resolveStreamsForCurrentAudio(matchedRes);
        applyStreamAndRestore({
            videoEl,
            audioEl,
            streamUrl,
            audioUrl,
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
        } else if (res?.error) {
            const channelStatus = document.querySelector('#view-player .channel-status');
            if (channelStatus) channelStatus.textContent = `${res.error} — kept current stream`;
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
    const tabBtnAudio = byId('tab-btn-audio');
    const tabBtnSpeed = byId('tab-btn-speed');
    const qualityList = byId('yt-quality-list');
    const audioList = byId('yt-audio-list');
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

    const menuTabs = [
        { btn: tabBtnQuality, list: qualityList },
        { btn: tabBtnAudio, list: audioList },
        { btn: tabBtnSpeed, list: speedList }
    ].filter((t) => t.btn && t.list);

    menuTabs.forEach(({ btn, list }) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            menuTabs.forEach((other) => {
                const isTarget = other.btn === btn;
                other.btn.classList.toggle('active', isTarget);
                other.list.style.display = isTarget ? 'flex' : 'none';
            });
        });
    });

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

export function renderDynamicResolutions(resolutions = [], audioTracks = []) {
    state.cachedResolutions = resolutions;
    state.cachedAudioTracks = audioTracks;
    const qualityList = byId('yt-quality-list');
    const audioList = byId('yt-audio-list');
    const tabBtnAudio = byId('tab-btn-audio');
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

    if (tabBtnAudio) {
        tabBtnAudio.textContent = audioTracks.length > 1 ? `Audio (${audioTracks.length})` : 'Audio';
    }

    if (audioList) {
        audioList.innerHTML = '';
        if (audioTracks.length === 0) {
            const btn = document.createElement('button');
            btn.className = 'yt-menu-opt active';
            btn.dataset.audioKey = 'default';
            btn.textContent = 'Original';
            audioList.appendChild(btn);
        } else {
            const defaultTrack = audioTracks.find((t) => t.isDefault) || audioTracks[0];
            if (!state.selectedAudioTrack && defaultTrack) {
                state.selectedAudioTrack = defaultTrack;
            }
            const activeKey = state.selectedAudioTrack?.key || defaultTrack?.key;

            audioTracks.forEach((track) => {
                const btn = document.createElement('button');
                btn.className = `yt-menu-opt${track.key === activeKey ? ' active' : ''}`;
                btn.dataset.audioKey = track.key;
                btn.textContent = track.label;
                audioList.appendChild(btn);
            });

            const audioOpts = qsa('.yt-menu-opt', audioList);
            audioOpts.forEach((btn, idx) => {
                const track = audioTracks[idx];
                if (track) btn.addEventListener('click', () => switchAudioTrack(track, audioOpts));
            });
        }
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
