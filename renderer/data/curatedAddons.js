// ==========================================================================
// YT Studio Pro — Curated Extensions Catalog Data
// Re-exports canonical catalog from src/shared/curatedAddons.json
// ==========================================================================

import curatedAddons from '../../src/shared/curatedAddons.json' with { type: 'json' };

export const CURATED_ADDONS_DATA = curatedAddons;
