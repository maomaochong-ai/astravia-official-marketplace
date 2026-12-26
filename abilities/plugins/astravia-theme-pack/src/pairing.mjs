// Pairs the Winter Christmas colour theme with its own scenery and snow globe on hosts that predate
// manifest `pairing` support (Plugin API 2.20.0 / Astravia 0.6.58). The host stores these three
// appearance choices in localStorage and reads them at boot, so a change needs a reload to show.

export const THEME_STORAGE_KEY = "astravia-color-theme";
export const THEME_ID = "astravia-theme-pack/christmas";
export const PAIRING_STATE_KEY = "astravia-theme-pack/pairing";

export const DECOR_KEYS = {
	texture: "astravia-new-session-texture",
	chatBackground: "astravia-chat-background",
	ornament: "astravia-hero-ornament",
};

export const CHRISTMAS_DECOR = {
	texture: "astravia-theme-pack/christmas-eve",
	chatBackground: "astravia-theme-pack/christmas-sweater",
	ornament: "astravia-theme-pack/snow-globe",
};

// What the host shows when no decor key is stored (new-session texture defaults to doodle,
// chat background and ornament default to none). Used when Christmas decor was already selected
// before pairing knew about it, so leaving the theme still returns to the neutral appearance.
const DEFAULT_DECOR = {
	texture: "doodle",
	chatBackground: null,
	ornament: null,
};

const FIELDS = ["texture", "chatBackground", "ornament"];

function readState(storage) {
	const raw = storage.getItem(PAIRING_STATE_KEY);
	if (!raw) return null;
	try {
		const state = JSON.parse(raw);
		if (state && typeof state === "object" && state.previous && state.applied) return state;
	} catch {
		// A corrupted marker falls through as no state, which lets the next sync repair it.
	}
	return null;
}

/**
 * Applies or restores the Christmas appearance pair. Returns true when any stored decor value
 * changed and the caller should reload so the host reads the new selection.
 */
export function syncThemePairing(storage, themeId) {
	const state = readState(storage);
	if (themeId === THEME_ID) {
		if (state) return false;
		const previous = {};
		let changed = false;
		for (const field of FIELDS) {
			const key = DECOR_KEYS[field];
			const current = storage.getItem(key);
			if (current === CHRISTMAS_DECOR[field]) {
				previous[field] = DEFAULT_DECOR[field];
				continue;
			}
			previous[field] = current;
			storage.setItem(key, CHRISTMAS_DECOR[field]);
			changed = true;
		}
		// Even with nothing to change, remember a baseline so switching away can undo the scenery.
		storage.setItem(PAIRING_STATE_KEY, JSON.stringify({ previous, applied: CHRISTMAS_DECOR }));
		return changed;
	}
	if (!state) return false;
	let changed = false;
	for (const field of FIELDS) {
		const key = DECOR_KEYS[field];
		// Only revert what the pairing wrote; a manual choice made since is left alone.
		if (storage.getItem(key) !== state.applied[field]) continue;
		const previous = state.previous[field];
		if (typeof previous === "string" && previous.length > 0) storage.setItem(key, previous);
		else storage.removeItem(key);
		changed = true;
	}
	storage.removeItem(PAIRING_STATE_KEY);
	return changed;
}
