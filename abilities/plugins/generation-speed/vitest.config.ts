import { defineConfig } from "vitest/config";

export default defineConfig({
	// 宿主 UI 包（@astravia-org/ui）以源码形式分发 TSX：它同样需要自动 JSX 运行时。
	esbuild: { jsx: "automatic", jsxImportSource: "react" },
	test: {
		environment: "happy-dom",
		include: ["src/test/**/*.test.ts", "src/test/**/*.test.tsx"],
		environmentOptions: {
			happyDom: {
				// 组件里的 CSS 导入在测试环境会被当成 <link> 去请求；本机没有 dev server，
				// 那次失败会以 unhandled rejection 的形式把整轮退出码改成 1（测试全绿却红）。
				disableCSSFileLoading: true,
				disableJavaScriptFileLoading: true,
			},
		},
	},
});
