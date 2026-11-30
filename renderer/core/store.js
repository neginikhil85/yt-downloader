export class ObservableStore {
    constructor(initialState = {}) {
        this._state = { ...initialState };
        this._subscribers = new Set();
    }

    getState() {
        return this._state;
    }

    setState(patch) {
        const nextPatch = typeof patch === 'function' ? patch(this._state) : patch;
        if (!nextPatch || typeof nextPatch !== 'object') return this._state;
        const prev = this._state;
        this._state = { ...prev, ...nextPatch };
        this._notify(this._state, prev);
        return this._state;
    }

    subscribe(listener) {
        this._subscribers.add(listener);
        return () => this._subscribers.delete(listener);
    }

    _notify(next, prev) {
        for (const fn of Array.from(this._subscribers)) {
            try {
                fn(next, prev);
            } catch (err) {
                console.error('[Store] Subscriber error:', err);
            }
        }
    }
}
