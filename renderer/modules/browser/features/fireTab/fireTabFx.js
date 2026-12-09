// Visual-only flame layer for Fire tabs (ring, flame rows, sparks); styled in styles/fire/fireTabChip.css.
const SPARKS = [
    { x: '8%', delay: '0s', duration: '1.5s', drift: '3px' },
    { x: '24%', delay: '0.6s', duration: '1.8s', drift: '-4px' },
    { x: '41%', delay: '0.25s', duration: '1.4s', drift: '5px' },
    { x: '58%', delay: '0.95s', duration: '1.7s', drift: '-3px' },
    { x: '74%', delay: '0.4s', duration: '1.6s', drift: '4px' },
    { x: '90%', delay: '1.15s', duration: '1.9s', drift: '-5px' }
];

function buildFireFxLayer() {
    const layer = document.createElement('span');
    layer.className = 'tab-fire-fx';
    layer.setAttribute('aria-hidden', 'true');
    const sparks = SPARKS.map((s) =>
        `<i class="tab-fire-spark" style="--spark-x:${s.x};--spark-delay:${s.delay};--spark-duration:${s.duration};--spark-drift:${s.drift}"></i>`
    ).join('');
    layer.innerHTML = `<span class="tab-fire-ring"></span><span class="tab-fire-flames back"></span><span class="tab-fire-flames"></span>${sparks}`;
    return layer;
}

export function syncFireTabFx(tabEl, isFire) {
    if (!tabEl) return;
    const existing = tabEl.querySelector(':scope > .tab-fire-fx');
    if (isFire && !existing) tabEl.prepend(buildFireFxLayer());
    else if (!isFire && existing) existing.remove();
}
