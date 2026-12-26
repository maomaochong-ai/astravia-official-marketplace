import assert from "node:assert/strict";
import test from "node:test";
import {
	CHRISTMAS_DECOR,
	DECOR_KEYS,
	PAIRING_STATE_KEY,
	THEME_ID,
	syncThemePairing,
} from "./pairing.mjs";

function memoryStorage(initial = {}) {
	const values = new Map(Object.entries(initial));
	return {
		getItem: (key) => (values.has(key) ? values.get(key) : null),
		setItem: (key, value) => values.set(key, String(value)),
		removeItem: (key) => values.delete(key),
		read: (key) => (values.has(key) ? values.get(key) : null),
	};
}

test("applies the Christmas scenery once and records the previous choices", () => {
	const storage = memoryStorage({
		[DECOR_KEYS.texture]: "doodle",
		[DECOR_KEYS.chatBackground]: "none",
		[DECOR_KEYS.ornament]: "mario",
	});
	assert.equal(syncThemePairing(storage, THEME_ID), true);
	assert.equal(storage.read(DECOR_KEYS.texture), CHRISTMAS_DECOR.texture);
	assert.equal(storage.read(DECOR_KEYS.chatBackground), CHRISTMAS_DECOR.chatBackground);
	assert.equal(storage.read(DECOR_KEYS.ornament), CHRISTMAS_DECOR.ornament);
	assert.ok(storage.read(PAIRING_STATE_KEY));
	// A second pass after the reload must not request another reload.
	assert.equal(syncThemePairing(storage, THEME_ID), false);
});

test("restores the previous choices when another theme is selected", () => {
	const storage = memoryStorage({ [DECOR_KEYS.texture]: "doodle", [DECOR_KEYS.ornament]: "mario" });
	assert.equal(syncThemePairing(storage, THEME_ID), true);
	assert.equal(syncThemePairing(storage, "mono"), true);
	assert.equal(storage.read(DECOR_KEYS.texture), "doodle");
	assert.equal(storage.read(DECOR_KEYS.chatBackground), null);
	assert.equal(storage.read(DECOR_KEYS.ornament), "mario");
	assert.equal(storage.read(PAIRING_STATE_KEY), null);
	// Switching between two non-Christmas themes does nothing.
	assert.equal(syncThemePairing(storage, "nord"), false);
});

test("keeps a decor choice the user changed while the Christmas theme was active", () => {
	const storage = memoryStorage({ [DECOR_KEYS.texture]: "doodle" });
	syncThemePairing(storage, THEME_ID);
	storage.setItem(DECOR_KEYS.ornament, "maomao-winter");
	assert.equal(syncThemePairing(storage, "mono"), true);
	assert.equal(storage.read(DECOR_KEYS.texture), "doodle");
	assert.equal(storage.read(DECOR_KEYS.ornament), "maomao-winter");
});

test("does not reload when the desired scenery is already selected but still records a baseline", () => {
	const storage = memoryStorage({
		[DECOR_KEYS.texture]: CHRISTMAS_DECOR.texture,
		[DECOR_KEYS.chatBackground]: CHRISTMAS_DECOR.chatBackground,
		[DECOR_KEYS.ornament]: CHRISTMAS_DECOR.ornament,
	});
	assert.equal(syncThemePairing(storage, THEME_ID), false);
	assert.ok(storage.read(PAIRING_STATE_KEY));
	assert.equal(syncThemePairing(storage, "mono"), true);
	assert.equal(storage.read(DECOR_KEYS.texture), "doodle");
	assert.equal(storage.read(DECOR_KEYS.chatBackground), null);
	assert.equal(storage.read(DECOR_KEYS.ornament), null);
	assert.equal(storage.read(PAIRING_STATE_KEY), null);
});
