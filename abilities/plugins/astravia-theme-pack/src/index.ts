import { installNewSessionBleed } from "./bleed.mjs";
import { syncThemePairing, THEME_STORAGE_KEY } from "./pairing.mjs";

const RELOAD_DELAY_MS = 80;

export default {
	activate() {
		let disposed = false;
		let reloadScheduled = false;
		const stopBleed = installNewSessionBleed();

		const check = () => {
			if (disposed) return;
			let changed = false;
			try {
				changed = syncThemePairing(window.localStorage, window.localStorage.getItem(THEME_STORAGE_KEY));
			} catch (error) {
				console.warn("[astravia-theme-pack] could not pair the Christmas appearance", error);
				return;
			}
			if (!changed || reloadScheduled) return;
			reloadScheduled = true;
			window.setTimeout(() => {
				if (!disposed) window.location.reload();
			}, RELOAD_DELAY_MS);
		};

		check();
		const observer = new MutationObserver(check);
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
		window.addEventListener("storage", check);

		return () => {
			disposed = true;
			observer.disconnect();
			window.removeEventListener("storage", check);
			stopBleed();
		};
	},
};
