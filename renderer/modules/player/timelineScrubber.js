import { byId } from '../../core/domUtils.js';
import { formatTime } from '../utils.js';

export function bindTimelineScrubber({ videoEl, screenWrapper, togglePlayPause }) {
    const timelineWrap = byId('yt-timeline-wrap');
    const timelineHoverTime = byId('yt-timeline-hover-time');
    const timelineHoverBar = byId('yt-timeline-hover-bar');
    const timelineBuffer = byId('yt-timeline-buffer');
    const timelineProgress = byId('yt-timeline-progress');
    const timelineThumb = byId('yt-timeline-thumb');
    const timeDisplay = byId('yt-time-display');
    const currentTimeEl = byId('current-time');
    const totalDurationEl = byId('total-duration');
    const btnRewind10 = byId('btn-rewind-10');
    const btnForward10 = byId('btn-forward-10');
    const seekRippleLeft = byId('seek-ripple-left');
    const seekRippleRight = byId('seek-ripple-right');

    let isScrubbing = false;
    let showRemainingTime = false;

    function updateTimeline() {
        if (!videoEl.duration) return;
        const current = videoEl.currentTime;
        const total = videoEl.duration;
        const pct = (current / total) * 100;

        if (!isScrubbing) {
            if (timelineProgress) timelineProgress.style.width = `${pct}%`;
            if (timelineThumb) timelineThumb.style.left = `${pct}%`;
        }

        if (currentTimeEl) currentTimeEl.textContent = formatTime(current);
        if (totalDurationEl) {
            totalDurationEl.textContent = showRemainingTime
                ? `-${formatTime(total - current)}`
                : formatTime(total);
        }

        if (videoEl.buffered.length > 0 && timelineBuffer) {
            for (let i = videoEl.buffered.length - 1; i >= 0; i--) {
                if (videoEl.buffered.start(i) <= current) {
                    timelineBuffer.style.width = `${(videoEl.buffered.end(i) / total) * 100}%`;
                    break;
                }
            }
        }
    }

    function getPctFromMouse(e) {
        const rect = timelineWrap.getBoundingClientRect();
        return Math.max(0, Math.min(e.clientX - rect.left, rect.width)) / rect.width;
    }

    function seekRelative(delta, showVisual = true) {
        if (!videoEl.duration) return;
        videoEl.currentTime = Math.max(0, Math.min(videoEl.duration, videoEl.currentTime + delta));
        updateTimeline();

        if (showVisual) {
            const ripple = delta > 0 ? seekRippleRight : seekRippleLeft;
            if (ripple) {
                ripple.classList.add('active');
                setTimeout(() => ripple.classList.remove('active'), 400);
            }
        }
    }

    videoEl.addEventListener('timeupdate', updateTimeline);
    videoEl.addEventListener('progress', updateTimeline);

    if (timelineWrap) {
        timelineWrap.addEventListener('mousemove', (e) => {
            if (!videoEl.duration) return;
            const pct = getPctFromMouse(e);
            if (timelineHoverTime) {
                timelineHoverTime.style.display = 'block';
                timelineHoverTime.style.left = `${pct * 100}%`;
                timelineHoverTime.textContent = formatTime(pct * videoEl.duration);
            }
            if (timelineHoverBar) timelineHoverBar.style.width = `${pct * 100}%`;
        });

        timelineWrap.addEventListener('mouseleave', () => {
            if (timelineHoverTime) timelineHoverTime.style.display = 'none';
            if (timelineHoverBar) timelineHoverBar.style.width = '0%';
        });

        timelineWrap.addEventListener('mousedown', (e) => {
            if (!videoEl.duration) return;
            isScrubbing = true;
            timelineWrap.classList.add('scrubbing');

            const applyScrub = (evt) => {
                const pct = getPctFromMouse(evt);
                videoEl.currentTime = pct * videoEl.duration;
                if (timelineProgress) timelineProgress.style.width = `${pct * 100}%`;
                if (timelineThumb) timelineThumb.style.left = `${pct * 100}%`;
            };

            applyScrub(e);

            const onMouseMove = (moveEvent) => applyScrub(moveEvent);
            const onMouseUp = () => {
                isScrubbing = false;
                timelineWrap.classList.remove('scrubbing');
                window.removeEventListener('mousemove', onMouseMove);
                window.removeEventListener('mouseup', onMouseUp);
            };

            window.addEventListener('mousemove', onMouseMove);
            window.addEventListener('mouseup', onMouseUp);
        });
    }

    timeDisplay?.addEventListener('click', () => {
        showRemainingTime = !showRemainingTime;
        updateTimeline();
    });

    btnRewind10?.addEventListener('click', (e) => { e.stopPropagation(); seekRelative(-10); });
    btnForward10?.addEventListener('click', (e) => { e.stopPropagation(); seekRelative(10); });

    let clickTimeout = null;
    screenWrapper?.addEventListener('click', (e) => {
        if (
            e.target.closest('#player-controls') ||
            e.target.closest('#cinema-iframe') ||
            e.target.closest('.yt-settings-menu')
        ) {
            return;
        }
        if (clickTimeout === null) {
            clickTimeout = setTimeout(() => {
                clickTimeout = null;
                togglePlayPause(true);
            }, 220);
        } else {
            clearTimeout(clickTimeout);
            clickTimeout = null;
            const rect = screenWrapper.getBoundingClientRect();
            seekRelative((e.clientX - rect.left) > rect.width / 2 ? 10 : -10, true);
        }
    });

    return {
        updateTimeline,
        seekRelative,
        isScrubbing: () => isScrubbing
    };
}
