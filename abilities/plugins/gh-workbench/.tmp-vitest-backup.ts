import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** 本包自己的 React 入口（绝对路径，不受 importer 位置影响）。 */
const local = (path: string) => fileURLToPath(new URL(`./node_modules/${path}`, import.meta.url));

export default defineConfig({
	// 宿主 UI 包（@astravia-org/ui）以源码形式分发 TSX：它同样需要自动 JSX 运行时。
	esbuild: { jsx: "automatic", jsxImportSource: "react" },
	resolve: {
		/*
		 * @astravia-org/ui 及其 radix-ui 依赖是指向 .tooling/open-astravia 的 junction。
		 * 按真实路径解析时，radix 会拿到 .tooling 里那一份 react（19.3.0），而 react-dom
		 * 来自本包（19.1.1）——两个版本配对不成立，一渲染 radix 组件就抛
		 * `Cannot read properties of null (reading 'useMemo')`。
		 * `dedupe` 管不到 .bun 的软链布局，这里按入口精确钉死，只影响测试，不影响产物。
		 */
		alias: [
			{ find: /^react$/, replacement: local("react/index.js") },
			{ find: /^react\/jsx-runtime$/, replacement: local("react/jsx-runtime.js") },
			{ find: /^react\/jsx-dev-runtime$/, replacement: local("react/jsx-dev-runtime.js") },
			{ find: /^react-dom$/, replacement: local("react-dom/index.js") },
			{ find: /^react-dom\/client$/, replacement: local("react-dom/client.js") },
		],
	},
	test: {
		environment: "jsdom",
		include: ["src/test/**/*.test.ts", "src/test/**/*.test.tsx"],
		/*
		 * .tooling 在工程根目录之外，默认被当成外部依赖交给 Node 原生解析——
		 * 那样 radix 自己解析到的 react 就绕过了上面的 alias。
		 * 交给 vite 处理，alias 才生效。
		 */
		server: { deps: { inline: [/open-astravia/] } },
	},
});
