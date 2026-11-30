const FLAME_ICON_SVG = `
<svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <path d="M12 2C12.6 5.1 14.4 7.4 16.5 9.2C18.4 10.8 19.5 13 19.5 15.3C19.5 19.4 16.1 22 12 22C7.9 22 4.5 19.4 4.5 15.3C4.5 13.4 5.3 11.5 6.6 10C6.4 11.4 7.3 12.6 8.6 12.6C10 12.6 10.8 11.4 10.6 9.9C10.4 8.2 9.5 6.7 10.2 4.7C10.6 3.6 11.3 2.7 12 2Z" fill="url(#ddgBurnBadgeGrad)"/>
    <path d="M12.2 11.2C13.6 12.7 14.8 14.3 14.8 16.2C14.8 18 13.5 19.5 11.8 19.5C10.1 19.5 8.9 18.2 8.9 16.5C8.9 15.2 9.7 14.1 10.6 13.2C11.2 12.6 11.8 11.9 12.2 11.2Z" fill="#FEF08A"/>
    <defs>
        <linearGradient id="ddgBurnBadgeGrad" x1="12" y1="2" x2="12" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#FDE047"/>
            <stop offset="48%" stop-color="#FF5722"/>
            <stop offset="100%" stop-color="#B91C1C"/>
        </linearGradient>
    </defs>
</svg>`;

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInQuad = (t) => t * t;

const PLUME_TIERS = [
    {
        // Deep crimson-orange large background flames (icon-proportioned ~1:1.5)
        spacing: 115,
        minW: 150,
        maxW: 230,
        aspectMin: 1.35,
        aspectMax: 1.75,
        speed: 5.2,
        sway: 26,
        yOffset: 45,
        composite: 'source-over',
        outerStops: ['rgba(153, 27, 27, 0.08)', 'rgba(194, 40, 28, 0.88)', 'rgba(234, 88, 12, 0.95)'],
        coreStops: null
    },
    {
        // Mid DuckDuckGo vibrant orange multi-lick icon flames with golden inner belly
        spacing: 92,
        minW: 115,
        maxW: 180,
        aspectMin: 1.3,
        aspectMax: 1.65,
        speed: 7.4,
        sway: 22,
        yOffset: 36,
        composite: 'lighter',
        outerStops: ['rgba(234, 88, 12, 0.05)', 'rgba(255, 87, 34, 0.84)', 'rgba(251, 146, 60, 0.94)'],
        coreStops: ['rgba(251, 191, 36, 0.1)', 'rgba(253, 224, 71, 0.78)', 'rgba(255, 247, 237, 0.92)']
    },
    {
        // Foreground bright amber-gold flames
        spacing: 86,
        minW: 85,
        maxW: 135,
        aspectMin: 1.25,
        aspectMax: 1.55,
        speed: 9.6,
        sway: 16,
        yOffset: 28,
        composite: 'lighter',
        outerStops: ['rgba(245, 158, 11, 0.04)', 'rgba(251, 146, 60, 0.78)', 'rgba(253, 224, 71, 0.92)'],
        coreStops: ['rgba(254, 240, 138, 0.12)', 'rgba(254, 249, 195, 0.85)', 'rgba(255, 255, 255, 0.96)']
    }
];

function buildBasePlumes(width) {
    const plumes = [];
    PLUME_TIERS.forEach((tier, tierIdx) => {
        const count = Math.ceil(width / tier.spacing) + 3;
        for (let i = -1; i < count; i++) {
            const w = tier.minW + Math.random() * (tier.maxW - tier.minW);
            const aspect = tier.aspectMin + Math.random() * (tier.aspectMax - tier.aspectMin);
            plumes.push({
                tierIdx,
                baseX: i * tier.spacing + (Math.random() - 0.5) * tier.spacing * 0.6,
                halfW: w * 0.5,
                height: w * aspect,
                flip: Math.random() > 0.5 ? 1 : -1,
                phase: Math.random() * Math.PI * 2,
                phase2: Math.random() * Math.PI * 2,
                freqMul: 0.84 + Math.random() * 0.36
            });
        }
    });
    return plumes;
}

function createRisingFlame(width, height, initial = false) {
    const flameW = 72 + Math.random() * 135;
    const aspect = 1.28 + Math.random() * 0.42;
    return {
        x: Math.random() * width,
        y: initial ? height * (0.25 + Math.random() * 0.85) : height + flameW * 0.6 + Math.random() * 60,
        vx: (Math.random() - 0.5) * 1.8,
        vy: -(5.8 + Math.random() * 6.8),
        halfW: flameW * 0.5,
        height: flameW * aspect,
        flip: Math.random() > 0.5 ? 1 : -1,
        phase: Math.random() * Math.PI * 2,
        swaySpeed: 5 + Math.random() * 4.5,
        life: initial ? 0.35 + Math.random() * 0.65 : 0.88 + Math.random() * 0.28,
        decay: 0.011 + Math.random() * 0.009,
        hot: Math.random() > 0.42
    };
}

function createGlowBillow(width, height, initial = false) {
    return {
        x: Math.random() * width,
        y: initial ? height * (0.35 + Math.random() * 0.7) : height + 50,
        vy: -(4.2 + Math.random() * 5.2),
        radius: 90 + Math.random() * 140,
        phase: Math.random() * Math.PI * 2,
        life: initial ? 0.3 + Math.random() * 0.6 : 0.85 + Math.random() * 0.25,
        decay: 0.012 + Math.random() * 0.008
    };
}

function createEmber(width, height) {
    return {
        x: Math.random() * width,
        y: height * (0.5 + Math.random() * 0.55),
        vx: (Math.random() - 0.5) * 3.2,
        vy: -(6.5 + Math.random() * 9.5),
        radius: 1.5 + Math.random() * 2.6,
        phase: Math.random() * Math.PI * 2,
        life: 0.5 + Math.random() * 0.6,
        warm: Math.random() > 0.35
    };
}

/**
 * Draws an organic multi-lobe flame silhouette matching the classic 🔥 flame icon:
 * rounded hemispherical base, full curved belly, secondary side-lick with U-notch,
 * and a thick S-curved hooked crown (never a geometric cone or flat triangle).
 */
function traceIconFlamePath(ctx, cx, bottomY, halfW, h, flip, sway, tipCurl, lickLift) {
    const px = (u, v) => cx + (u * halfW * flip) + sway * (v * v);
    const py = (v) => bottomY - v * h;

    const tipU = 0.06 + tipCurl;
    const sideU = -0.74 - lickLift * 0.35;
    const sideV = 0.59 + lickLift;

    ctx.beginPath();
    ctx.moveTo(px(0, 0), py(0));

    // 1. Rounded bottom -> full round outer belly
    ctx.bezierCurveTo(px(0.56, 0.0), py(0.0), px(1.0, 0.14), py(0.14), px(1.0, 0.35), py(0.35));
    // 2. Outer belly -> upper convex arch shoulder
    ctx.bezierCurveTo(px(1.0, 0.52), py(0.52), px(0.84, 0.61), py(0.61), px(0.60, 0.70), py(0.70));
    // 3. Upper shoulder -> gracefully curled S-bend crown tip
    ctx.bezierCurveTo(px(0.34, 0.80), py(0.80), px(tipU + 0.12, 0.91), py(0.91), px(tipU, 1.0), py(1.0));
    // 4. Crown tip -> thick curved inner S-neck
    ctx.bezierCurveTo(px(tipU - 0.16, 0.91), py(0.91), px(-0.26 + tipCurl * 0.4, 0.75), py(0.75), px(-0.17 + tipCurl * 0.3, 0.60), py(0.60));
    // 5. Inner S-neck -> smooth rounded U-valley notch
    ctx.bezierCurveTo(px(-0.12, 0.51), py(0.51), px(-0.30, 0.46), py(0.46), px(-0.45, 0.47), py(0.47));
    // 6. U-valley -> secondary fluttering side-lick lobe
    ctx.bezierCurveTo(px(-0.60, 0.48), py(0.48), px(sideU + 0.04, sideV - 0.06), py(sideV - 0.06), px(sideU, sideV), py(sideV));
    // 7. Side-lick outer curve -> left round belly -> rounded bottom
    ctx.bezierCurveTo(px(-0.92, sideV - 0.07), py(sideV - 0.07), px(-1.0, 0.46), py(0.46), px(-1.0, 0.33), py(0.33));
    ctx.bezierCurveTo(px(-1.0, 0.14), py(0.14), px(-0.56, 0.0), py(0.0), px(0, 0), py(0));
    ctx.closePath();
}

function traceInnerBellyCore(ctx, cx, bottomY, halfW, h, flip, sway) {
    const coreBottom = bottomY - h * 0.06;
    const coreH = h * 0.5;
    const coreW = halfW * 0.48;
    const px = (u, v) => cx + (u * coreW * flip) + sway * 0.35 * (v * v);
    const py = (v) => coreBottom - v * coreH;

    ctx.beginPath();
    ctx.moveTo(px(0, 0), py(0));
    ctx.bezierCurveTo(px(0.58, 0), py(0), px(1.0, 0.18), py(0.18), px(1.0, 0.4), py(0.4));
    ctx.bezierCurveTo(px(1.0, 0.66), py(0.66), px(0.32, 0.86), py(0.86), px(0.08, 1.0), py(1.0));
    ctx.bezierCurveTo(px(-0.26, 0.84), py(0.84), px(-1.0, 0.64), py(0.64), px(-1.0, 0.38), py(0.38));
    ctx.bezierCurveTo(px(-1.0, 0.18), py(0.18), px(-0.58, 0), py(0), px(0, 0), py(0));
    ctx.closePath();
}

function drawOrganicIconFlame(ctx, params) {
    const { cx, bottomY, halfW, h, flip, sway, tipCurl, lickLift, outerStops, coreStops } = params;
    if (h < 12 || halfW < 6) return;

    traceIconFlamePath(ctx, cx, bottomY, halfW, h, flip, sway, tipCurl, lickLift);
    const outerGrad = ctx.createLinearGradient(cx + sway, bottomY - h, cx, bottomY);
    outerGrad.addColorStop(0, outerStops[0]);
    outerGrad.addColorStop(0.36, outerStops[1]);
    outerGrad.addColorStop(1, outerStops[2]);
    ctx.fillStyle = outerGrad;
    ctx.fill();

    if (coreStops) {
        traceInnerBellyCore(ctx, cx, bottomY, halfW, h, flip, sway);
        const coreGrad = ctx.createLinearGradient(cx + sway * 0.35, bottomY - h * 0.56, cx, bottomY - h * 0.06);
        coreGrad.addColorStop(0, coreStops[0]);
        coreGrad.addColorStop(0.45, coreStops[1]);
        coreGrad.addColorStop(1, coreStops[2]);
        ctx.fillStyle = coreGrad;
        ctx.fill();
    }
}

const FLAME_SPRITE_URL = new URL('../../../../../assets/flames-tab.png', import.meta.url).href;

export class FireBurnOverlay {
    constructor() {
        this._activePromise = null;
        this._overlayEl = null;
        this._canvasEl = null;
        this._flameImg = new Image();
        this._flameImgReady = false;
        this._flameImg.onload = () => {
            this._flameImgReady = this._flameImg.naturalWidth > 0;
        };
        this._flameImg.src = FLAME_SPRITE_URL;
    }

    _ensureMounted() {
        const host = document.getElementById('browser-webview-container') || document.body;
        if (this._overlayEl) {
            if (this._overlayEl.parentElement !== host) host.appendChild(this._overlayEl);
            return;
        }
        const el = document.createElement('div');
        el.className = 'fire-burn-overlay';
        el.setAttribute('aria-hidden', 'true');
        el.innerHTML = `<canvas class="fire-burn-canvas"></canvas>`;
        host.appendChild(el);
        this._overlayEl = el;
        this._canvasEl = el.querySelector('.fire-burn-canvas');
    }

    play({
        durationMs = 1950,
        waitForPeak = false
    } = {}) {
        if (this._activePromise) return this._activePromise;
        this._ensureMounted();

        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            return this._playReducedMotion();
        }

        let resolvePeak;
        const peakPromise = waitForPeak ? new Promise((r) => { resolvePeak = r; }) : null;

        this._activePromise = new Promise((resolve) => {
            this._runCanvasSequence(durationMs, () => {
                resolvePeak?.();
                this._activePromise = null;
                resolve();
            }, () => {
                resolvePeak?.();
            });
        });

        return waitForPeak ? peakPromise : this._activePromise;
    }

    _playReducedMotion() {
        this._overlayEl.classList.add('active', 'reduced-motion');
        return new Promise((resolve) => {
            setTimeout(() => {
                this._overlayEl.classList.remove('active', 'reduced-motion');
                this._activePromise = null;
                resolve();
            }, 340);
        });
    }

    _runCanvasSequence(durationMs, onDone, onPeak) {
        const canvas = this._canvasEl;
        const ctx = canvas.getContext('2d');
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const host = this._overlayEl.parentElement || document.body;
        const width = host.clientWidth || window.innerWidth;
        const height = host.clientHeight || window.innerHeight;

        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const basePlumes = buildBasePlumes(width);
        const risingFlames = Array.from({ length: 34 }, () => createRisingFlame(width, height, true));
        const billows = Array.from({ length: 22 }, () => createGlowBillow(width, height, true));
        const embers = Array.from({ length: 58 }, () => createEmber(width, height));
        const startTime = performance.now();
        let peakFired = false;
        this._overlayEl.classList.add('active');

        const tick = (now) => {
            const elapsed = now - startTime;
            const progress = Math.min(1, elapsed / durationMs);
            const timeSec = elapsed / 1000;

            if (!peakFired && progress >= 0.54) {
                peakFired = true;
                onPeak?.();
            }

            ctx.clearRect(0, 0, width, height);
            this._drawFrame(ctx, width, height, progress, timeSec, basePlumes, risingFlames, billows, embers);

            if (progress < 1) {
                requestAnimationFrame(tick);
            } else {
                this._overlayEl.classList.remove('active');
                this._overlayEl.style.backdropFilter = '';
                this._overlayEl.style.webkitBackdropFilter = '';
                ctx.clearRect(0, 0, width, height);
                onDone();
            }
        };

        requestAnimationFrame(tick);
    }

    _drawSpriteFlameWall(ctx, width, height, timeSec, stretchY, scaleX, bedLiftY, masterAlpha, burnOut = 0) {
        const img = this._flameImg;
        const aspect = img.naturalWidth / img.naturalHeight;
        const layers = [
            {
                heightFactor: 0.92,
                speed: -135,
                bobAmp: 14,
                bobFreq: 4.8,
                yOffset: 48,
                alpha: 0.88 * (1 - burnOut * 0.65),
                composite: 'screen',
                flip: false
            },
            {
                heightFactor: 0.76,
                speed: 185,
                bobAmp: 16,
                bobFreq: 6.7,
                yOffset: 36,
                alpha: 0.70 * Math.max(0, 1 - burnOut * 1.15),
                composite: 'lighter',
                flip: true
            },
            {
                heightFactor: 0.58,
                speed: -245,
                bobAmp: 12,
                bobFreq: 9.4,
                yOffset: 24,
                alpha: 0.60 * Math.max(0, 1 - burnOut * 1.5),
                composite: 'lighter',
                flip: false
            }
        ];

        for (const layer of layers) {
            const bob = Math.sin(timeSec * layer.bobFreq) * layer.bobAmp;
            const baseH = height * layer.heightFactor;
            const tileW = Math.max(80, baseH * aspect * scaleX);
            const tileH = Math.max(40, baseH * stretchY + bob);
            const bottomY = height + layer.yOffset + bedLiftY;
            const topY = bottomY - tileH;
            const totalShift = timeSec * layer.speed;
            const baseTileIdx = Math.floor(-totalShift / tileW);
            const startX = totalShift + baseTileIdx * tileW;

            ctx.save();
            ctx.globalCompositeOperation = layer.composite;
            ctx.globalAlpha = Math.max(0, Math.min(1, layer.alpha * masterAlpha));

            let offsetIdx = 0;
            for (let x = startX; x < width + tileW; x += tileW) {
                const isOdd = (((baseTileIdx + offsetIdx) % 2) + 2) % 2 === 1;
                const mirror = layer.flip ? !isOdd : isOdd;
                if (mirror) {
                    ctx.save();
                    ctx.translate(x + tileW, topY);
                    ctx.scale(-1, 1);
                    ctx.drawImage(img, 0, 0, tileW, tileH);
                    ctx.restore();
                } else {
                    ctx.drawImage(img, x, topY, tileW, tileH);
                }
                offsetIdx++;
            }
            ctx.restore();
        }
    }

    _drawFrame(ctx, width, height, progress, timeSec, basePlumes, risingFlames, billows, embers) {
        let plumeScale;
        let scaleX = 1;
        let bedLiftY = 0;
        let smokeAlpha;
        let masterAlpha = 1;
        let burnOut = 0;
        let blurPx = 0;

        if (progress < 0.46) {
            // 1. Ignite at bottom and grow upward to ~2.4x viewport height so solid fire engulfs the whole tab
            const p = easeOutCubic(progress / 0.46);
            plumeScale = 0.35 + p * 2.25;
            scaleX = 0.96 + p * 0.08;
            bedLiftY = (1 - p) * 90;
            smokeAlpha = p;
            blurPx = p * 22;
        } else if (progress < 0.62) {
            // 2. Peak roaring burn: whole screen engulfed in fire while old tab is swapped out underneath
            plumeScale = 2.60 + Math.sin((progress - 0.46) * Math.PI * 5) * 0.10;
            scaleX = 1.04;
            bedLiftY = 0;
            smokeAlpha = 1;
            blurPx = 22;
        } else {
            // 3. Fire burns out: flames collapse downward & cool from yellow -> red -> smoke, revealing fresh tab
            const p = easeInQuad((progress - 0.62) / 0.38);
            burnOut = p;
            plumeScale = Math.max(0.20, 2.60 * (1 - p * 0.90));
            scaleX = 1.04;
            bedLiftY = 0;
            smokeAlpha = Math.pow(1 - p, 1.35);
            blurPx = 22 * (1 - p);
            masterAlpha = 1 - Math.pow(p, 1.4);
        }

        const blurVal = blurPx > 0.2 ? `blur(${blurPx.toFixed(1)}px)` : '';
        this._overlayEl.style.backdropFilter = blurVal;
        this._overlayEl.style.webkitBackdropFilter = blurVal;

        ctx.save();

        // 1. Dark smoky backdrop + warm fire-engulfment glow
        if (smokeAlpha > 0.005) {
            ctx.fillStyle = `rgba(9, 9, 12, ${smokeAlpha.toFixed(3)})`;
            ctx.fillRect(0, 0, width, height);

            const heatAlpha = Math.min(0.42, (plumeScale - 0.5) * 0.20) * masterAlpha;
            if (heatAlpha > 0.01) {
                const heatGrad = ctx.createLinearGradient(0, 0, 0, height);
                heatGrad.addColorStop(0, `rgba(185, 28, 28, ${(heatAlpha * 0.75).toFixed(3)})`);
                heatGrad.addColorStop(0.55, `rgba(234, 88, 12, ${heatAlpha.toFixed(3)})`);
                heatGrad.addColorStop(1, `rgba(255, 112, 52, ${(heatAlpha * 1.1).toFixed(3)})`);
                ctx.fillStyle = heatGrad;
                ctx.fillRect(0, 0, width, height);
            }
        }

        // 2. Soft volumetric heat billows so flames blend warmly like real fire
        ctx.globalCompositeOperation = 'lighter';
        for (const b of billows) {
            b.y += b.vy;
            b.x += Math.sin(timeSec * 3.5 + b.phase) * 1.4;
            b.life -= b.decay;

            if (b.life <= 0 || b.y + b.radius < -40) {
                if (progress < 0.72) {
                    Object.assign(b, createGlowBillow(width, height, false));
                } else {
                    continue;
                }
            }

            const alpha = Math.max(0, Math.min(1, b.life)) * 0.24 * masterAlpha;
            const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.radius);
            g.addColorStop(0, `rgba(255, 112, 52, ${alpha.toFixed(3)})`);
            g.addColorStop(0.55, `rgba(185, 28, 28, ${(alpha * 0.5).toFixed(3)})`);
            g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
            ctx.fill();
        }

        if (this._flameImgReady) {
            this._drawSpriteFlameWall(ctx, width, height, timeSec, plumeScale, scaleX, bedLiftY, masterAlpha, burnOut);
        } else {
            // Fallback: procedural rising & grounded icon flames
            for (const rf of risingFlames) {
                rf.y += rf.vy;
                rf.x += rf.vx + Math.sin(timeSec * rf.swaySpeed + rf.phase) * 1.8;
                rf.life -= rf.decay;

                if (rf.life <= 0 || rf.y < -40) {
                    if (progress < 0.74) {
                        Object.assign(rf, createRisingFlame(width, height, false));
                    } else {
                        continue;
                    }
                }

                const life = Math.max(0, Math.min(1, rf.life));
                const sizeScale = (0.45 + life * 0.65) * plumeScale;
                const t = timeSec * rf.swaySpeed + rf.phase;

                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = life * 0.82 * masterAlpha;
                drawOrganicIconFlame(ctx, {
                    cx: rf.x,
                    bottomY: rf.y,
                    halfW: rf.halfW * sizeScale,
                    h: rf.height * sizeScale,
                    flip: rf.flip,
                    sway: Math.sin(t) * 18,
                    tipCurl: Math.sin(t * 1.3) * 0.16,
                    lickLift: Math.cos(t * 1.7) * 0.07,
                    outerStops: rf.hot
                        ? ['rgba(234, 88, 12, 0)', 'rgba(255, 87, 34, 0.85)', 'rgba(251, 146, 60, 0.94)']
                        : ['rgba(153, 27, 27, 0)', 'rgba(220, 38, 38, 0.8)', 'rgba(234, 88, 12, 0.9)'],
                    coreStops: rf.hot && life > 0.45
                        ? ['rgba(251, 191, 36, 0)', 'rgba(253, 224, 71, 0.75)', 'rgba(255, 251, 235, 0.9)']
                        : null
                });
            }

            let activeTier = -1;
            ctx.globalAlpha = Math.max(0, masterAlpha);
            for (const p of basePlumes) {
                if (p.tierIdx !== activeTier) {
                    activeTier = p.tierIdx;
                    ctx.globalCompositeOperation = PLUME_TIERS[activeTier].composite;
                }
                const tier = PLUME_TIERS[activeTier];
                const t = timeSec * tier.speed * p.freqMul;
                const breathW = 0.92 + 0.1 * Math.sin(t + p.phase2);
                const breathH = 0.86 + 0.2 * Math.sin(t * 1.25 + p.phase);

                drawOrganicIconFlame(ctx, {
                    cx: p.baseX,
                    bottomY: height + tier.yOffset + bedLiftY,
                    halfW: p.halfW * breathW * plumeScale,
                    h: p.height * breathH * plumeScale,
                    flip: p.flip,
                    sway: Math.sin(t + p.phase) * tier.sway,
                    tipCurl: Math.sin(t * 1.4 + p.phase2) * 0.18,
                    lickLift: Math.cos(t * 1.9 + p.phase) * 0.08,
                    outerStops: tier.outerStops,
                    coreStops: tier.coreStops
                });
            }
        }

        // 5. Soft glowing rising embers
        ctx.globalCompositeOperation = 'lighter';
        for (const e of embers) {
            e.x += e.vx + Math.sin(timeSec * 7 + e.phase) * 2.0;
            e.y += e.vy;
            e.life -= 0.016;

            if (e.life <= 0 || e.y < -20) {
                if (progress < 0.75) {
                    Object.assign(e, createEmber(width, height));
                }
                continue;
            }

            ctx.globalAlpha = Math.max(0, Math.min(1, e.life)) * masterAlpha;
            ctx.fillStyle = e.warm ? '#FEF08A' : '#FF7043';
            ctx.beginPath();
            ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }
}

export const fireBurnOverlay = new FireBurnOverlay();
