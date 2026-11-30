export const byId = (id) => document.getElementById(id);
export const qs = (selector, root = document) => (root ? root.querySelector(selector) : null);
export const qsa = (selector, root = document) => (root ? Array.from(root.querySelectorAll(selector)) : []);

export class ListenerGroup {
    constructor() {
        this._controller = new AbortController();
        this._disposables = [];
    }

    get signal() {
        return this._controller.signal;
    }

    listen(target, type, handler, options = {}) {
        if (!target || typeof target.addEventListener !== 'function') return () => {};
        const merged = typeof options === 'boolean'
            ? { capture: options, signal: this._controller.signal }
            : { ...options, signal: this._controller.signal };
        target.addEventListener(type, handler, merged);
        return () => target.removeEventListener(type, handler, merged);
    }

    add(disposeFn) {
        if (typeof disposeFn === 'function') this._disposables.push(disposeFn);
    }

    dispose() {
        this._controller.abort();
        for (const fn of this._disposables.splice(0)) {
            try {
                fn();
            } catch (err) {
                console.warn('[ListenerGroup] Dispose error:', err);
            }
        }
        this._controller = new AbortController();
    }
}
