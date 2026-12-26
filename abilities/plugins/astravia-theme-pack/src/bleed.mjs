// Lets the theme pack's full-bleed new-session scenery cover the whole main frame (including the
// window's top header strip and the 8px AppFrame inset) instead of only the page content box.
// Host 0.6.58 renders plugin backgrounds inside the page drop-zone, which leaves theme-coloured
// bands above and below the picture.

export const BLEED_ATTR = "data-atp-bleed";
export const BLEED_ON_ATTR = "data-atp-bleed-on";
export const BLEED_STYLE_ID = "astravia-theme-pack-bleed-css";
export const BLEED_LAYER_SELECTOR = '[data-plugin-background^="astravia-theme-pack/"]';
export const BLEED_PREFIX = "astravia-theme-pack/";

export const BLEED_CSS = [
	".app-main-frame[data-atp-bleed-on] > [data-atp-bleed] {",
	"\tposition: absolute;",
	"\tinset: -0.5rem;",
	"\tz-index: 0;",
	"\tpointer-events: none;",
	"\tbackground-position: center;",
	"\tbackground-repeat: no-repeat;",
	"\tbackground-size: cover;",
	"}",
	".sidebar-dock:not([inert]) ~ .app-main-frame[data-atp-bleed-on] > [data-atp-bleed] {",
	"\tleft: 0;",
	"}",
	".app-main-frame[data-atp-bleed-on] .new-session-layout > div {",
	"\tbackground-color: transparent !important;",
	"}",
	".app-main-frame[data-atp-bleed-on] .new-session-layout [data-plugin-background] {",
	"\tvisibility: hidden !important;",
	"}",
].join("\n");

/** Mirrors the cover image the host painted on the plugin background layer. */
export function bleedImageFor(layer) {
	if (!layer) return "";
	const id = typeof layer.getAttribute === "function" ? layer.getAttribute("data-plugin-background") : "";
	if (!id || !id.startsWith(BLEED_PREFIX)) return "";
	const image = layer.style?.backgroundImage ?? "";
	return image && image !== "none" ? image : "";
}

/**
 * Paints the active theme-pack cover background over the main frame behind the header and
 * content, then keeps it in sync with route, theme mode and background changes.
 */
export function installNewSessionBleed(doc = document, win = window) {
	let disposed = false;
	let frame = 0;

	const ensureStyle = () => {
		if (doc.getElementById(BLEED_STYLE_ID)) return;
		const style = doc.createElement("style");
		style.id = BLEED_STYLE_ID;
		style.textContent = BLEED_CSS;
		doc.head.appendChild(style);
	};

	const removeBleed = (main) => {
		main?.removeAttribute(BLEED_ON_ATTR);
		doc.querySelectorAll(`[${BLEED_ATTR}]`).forEach((node) => node.remove());
	};

	const sync = () => {
		if (disposed) return;
		const main = doc.querySelector(".app-main-frame");
		const layout = main?.querySelector(".new-session-layout");
		const layer = layout?.querySelector(BLEED_LAYER_SELECTOR);
		const image = bleedImageFor(layer);
		if (!main || !image) {
			removeBleed(main);
			return;
		}
		ensureStyle();
		let bleed = main.querySelector(`:scope > [${BLEED_ATTR}]`);
		if (!bleed) {
			bleed = doc.createElement("div");
			bleed.setAttribute(BLEED_ATTR, "");
			bleed.setAttribute("aria-hidden", "true");
			main.appendChild(bleed);
		}
		if (bleed.style.backgroundImage !== image) bleed.style.backgroundImage = image;
		main.setAttribute(BLEED_ON_ATTR, "");
	};

	const schedule = () => {
		if (disposed || frame) return;
		const raf = typeof win.requestAnimationFrame === "function" ? win.requestAnimationFrame.bind(win) : setTimeout;
		frame = raf(() => {
			frame = 0;
			sync();
		});
	};

	const themeObserver = new MutationObserver(schedule);
	themeObserver.observe(doc.documentElement, {
		attributes: true,
		attributeFilter: ["data-theme", "data-mode"],
	});
	const treeObserver = new MutationObserver(schedule);
	const startTreeObserver = () => {
		if (doc.body) treeObserver.observe(doc.body, { childList: true, subtree: true });
	};

	sync();
	startTreeObserver();
	win.addEventListener("resize", schedule);

	return () => {
		disposed = true;
		if (frame) {
			const cancel = typeof win.cancelAnimationFrame === "function" ? win.cancelAnimationFrame.bind(win) : clearTimeout;
			cancel(frame);
			frame = 0;
		}
		themeObserver.disconnect();
		treeObserver.disconnect();
		win.removeEventListener("resize", schedule);
		doc.querySelectorAll(`[${BLEED_ATTR}]`).forEach((node) => node.remove());
		doc.querySelectorAll(`[${BLEED_ON_ATTR}]`).forEach((node) => node.removeAttribute(BLEED_ON_ATTR));
		doc.getElementById(BLEED_STYLE_ID)?.remove();
	};
}
