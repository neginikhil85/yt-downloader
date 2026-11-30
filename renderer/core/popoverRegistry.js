export class BasePopoverPanel {
    constructor({ id, panelEl, toggleBtnEl = null, onBeforeOpen = null }) {
        this.id = id;
        this.panel = panelEl;
        this.btnToggle = toggleBtnEl;
        this.onBeforeOpen = onBeforeOpen;
    }

    isOpen() {
        if (!this.panel) return false;
        return this.panel.style.display !== 'none' && this.panel.style.display !== '';
    }

    open() {
        if (!this.panel) return;
        if (this.onBeforeOpen) this.onBeforeOpen(this.id);
        this.panel.style.display = this._openDisplayMode();
        this.btnToggle?.classList.add('active');
        this.onOpened();
    }

    close() {
        if (!this.panel) return;
        this.panel.style.display = 'none';
        this.btnToggle?.classList.remove('active');
        this.onClosed();
    }

    toggle() {
        if (this.isOpen()) this.close();
        else this.open();
    }

    containsTarget(target) {
        return Boolean(
            (this.panel && this.panel.contains(target)) ||
            (this.btnToggle && this.btnToggle.contains(target))
        );
    }

    _openDisplayMode() {
        return 'flex';
    }

    onOpened() {}
    onClosed() {}
}

export class PopoverRegistry {
    constructor() {
        this._panels = new Map();
    }

    register(id, controller) {
        if (id && controller) {
            this._panels.set(id, controller);
        }
        return controller;
    }

    get(id) {
        return this._panels.get(id) || null;
    }

    closeAll(exceptId = null) {
        for (const [id, panel] of this._panels.entries()) {
            if (id === exceptId) continue;
            if (typeof panel.isOpen === 'function' && panel.isOpen()) {
                panel.close();
            }
        }
    }

    closeOutside(target) {
        for (const panel of this._panels.values()) {
            if (typeof panel.isOpen !== 'function' || !panel.isOpen()) continue;
            if (typeof panel.containsTarget === 'function' && panel.containsTarget(target)) continue;
            panel.close();
        }
    }
}
