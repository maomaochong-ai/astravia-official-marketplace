import assert from "node:assert/strict";
import test from "node:test";
import { BLEED_CSS, bleedImageFor } from "./bleed.mjs";

function layer(id, image = 'url("astravia-plugin://astravia-theme-pack/versions/1.1.3/images/christmas-eve-dark.webp")') {
	return {
		getAttribute: (name) => (name === "data-plugin-background" ? id : null),
		style: { backgroundImage: image },
	};
}

test("mirrors the image of the active theme-pack background layer", () => {
	assert.match(bleedImageFor(layer("astravia-theme-pack/christmas-eve")), /christmas-eve-dark\.webp/);
});

test("ignores layers from other plugins and empty styles", () => {
	assert.equal(bleedImageFor(layer("other-theme-pack/snow")), "");
	assert.equal(bleedImageFor(layer("astravia-theme-pack/christmas-eve", "")), "");
	assert.equal(bleedImageFor(layer("astravia-theme-pack/christmas-eve", "none")), "");
	assert.equal(bleedImageFor(null), "");
});

test("bleed CSS covers the frame padding, clears the drop zone and keeps the sidebar gutter", () => {
	assert.match(BLEED_CSS, /\.app-main-frame\[data-atp-bleed-on\] > \[data-atp-bleed\][\s\S]*inset: -0\.5rem;/);
	assert.match(BLEED_CSS, /background-size: cover;/);
	assert.match(BLEED_CSS, /\.sidebar-dock:not\(\[inert\]\) ~ \.app-main-frame\[data-atp-bleed-on\] > \[data-atp-bleed\][\s\S]*left: 0;/);
	assert.match(BLEED_CSS, /\.new-session-layout > div[\s\S]*background-color: transparent !important;/);
	assert.match(BLEED_CSS, /\.new-session-layout \[data-plugin-background\][\s\S]*visibility: hidden !important;/);
});
