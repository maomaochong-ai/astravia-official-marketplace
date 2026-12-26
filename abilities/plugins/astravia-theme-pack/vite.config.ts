// @ts-nocheck — plugin-vite 与插件自己的 vite 是不同物理实例，rollup 私有类型不兼容，只影响 IDE 红线。
import { defineConfig } from "vite";
import { astraviaPluginFederation } from "@astravia-org/plugin-vite";

export default defineConfig({
	base: "./",
	plugins: [
		astraviaPluginFederation({
			name: "astravia_theme_pack",
			entry: "./src/index.ts",
		}),
	],
});
