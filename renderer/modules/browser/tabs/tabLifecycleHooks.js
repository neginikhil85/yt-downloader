export class TabLifecyclePipeline {
    constructor() {
        this._hooks = {
            beforeCreate: [],
            created: [],
            beforeClose: [],
            afterClose: []
        };
    }

    register(stage, fn) {
        if (!this._hooks[stage] || typeof fn !== 'function') return () => {};
        this._hooks[stage].push(fn);
        return () => {
            const list = this._hooks[stage];
            const idx = list.indexOf(fn);
            if (idx >= 0) list.splice(idx, 1);
        };
    }

    runSync(stage, context) {
        for (const fn of this._hooks[stage] || []) {
            try {
                fn(context);
            } catch (err) {
                console.warn(`[TabLifecycle] "${stage}" hook error:`, err);
            }
        }
    }

    async runAsync(stage, context) {
        for (const fn of this._hooks[stage] || []) {
            try {
                const res = await fn(context);
                if (res === false) return false;
            } catch (err) {
                console.warn(`[TabLifecycle] "${stage}" async hook error:`, err);
            }
        }
        return true;
    }
}
