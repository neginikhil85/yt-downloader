const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

export class ZoomController {
    constructor({ browserPanel, getActiveTab }) {
        this.browserPanel = browserPanel;
        this.getActiveTab = getActiveTab;
        this.toastEl = null;
        this.toastTimer = null;
    }

    zoom(direction) {
        const wv = this.getActiveTab()?.webviewEl;
        if (!wv || !wv.getZoomFactor || !wv.setZoomFactor) return;

        let factor = 1;
        if (direction !== 0) {
            const current = wv.getZoomFactor();
            factor = direction > 0
                ? (ZOOM_STEPS.find((z) => z > current + 0.001) || ZOOM_STEPS[ZOOM_STEPS.length - 1])
                : ([...ZOOM_STEPS].reverse().find((z) => z < current - 0.001) || ZOOM_STEPS[0]);
        }

        wv.setZoomFactor(factor);
        this.showToast(factor);
    }

    showToast(factor) {
        if (!this.browserPanel) return;
        if (!this.toastEl) {
            this.toastEl = document.createElement('div');
            this.toastEl.className = 'browser-zoom-toast';
            this.browserPanel.appendChild(this.toastEl);
        }
        this.toastEl.textContent = `Zoom ${Math.round(factor * 100)}%`;
        this.toastEl.classList.add('visible');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => this.toastEl.classList.remove('visible'), 1200);
    }
}
