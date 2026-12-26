import { installNewSessionBleed } from "./bleed.mjs";
import { syncThemePairing, THEME_STORAGE_KEY } from "./pairing.mjs";

// The host plays a 620ms view transition around a theme switch; a reload attempted mid-transition
// can be dropped, so retry a few times and let the first successful navigation win.
const RELOAD_DELAYS_MS = [90, 700, 1600];
const CHECK_INTERVAL_MS = 600;

export default {
	activate() {
		let disposed = false;
		let reloadScheduled = false;
		const stopBleed = installNewSessionBleed();

		const scheduleReload = () => {
			if (reloadScheduled) return;
			reloadScheduled = true;
			for (const delay of RELOAD_DELAYS_MS) {
				window.setTimeout(() => {
					if (!disposed) window.location.reload();
				}, delay);
			}
		};

		const check = () => {
			if (disposed) return;
			let changed = false;
			try {
				changed = syncThemePairing(window.localStorage, window.localStorage.getItem(THEME_STORAGE_KEY));
			} catch (error) {
				console.warn("[astravia-theme-pack] could not pair the Christmas appearance", error);
				return;
			}
			if (changed) scheduleReload();
		};

		check();
		const observer = new MutationObserver(check);
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
		window.addEventListener("storage", check);
		// A theme picker can store the new id without changing data-theme before the reload lands;
		// the poll also catches switches made while a view transition is still running.
		const poll = window.setInterval(check, CHECK_INTERVAL_MS);

		return () => {
			disposed = true;
			observer.disconnect();
			window.removeEventListener("storage", check);
			window.clearInterval(poll);
			stopBleed();
		};
	},
};
