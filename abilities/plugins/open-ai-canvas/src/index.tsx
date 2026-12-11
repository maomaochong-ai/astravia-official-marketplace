import "./style.css";
import { definePlugin } from "@astravia-org/plugin-sdk";
import type { Disposable } from "@astravia-org/plugin-sdk";
import type { JSX } from "react";
import { CanvasController } from "./runtime";
import { canvasInstruction, isCanvasEngaged, setCanvasEngaged } from "./engagement";
import { getCanvasSettings, loadCanvasSettings } from "./embed-settings";
import { BRAND_ICON_DATA_URL, BRAND_MARK_DATA_URL } from "./brand-icon";
import { VIEW_ID } from "./runtime-contract";
import { CanvasTabPanel } from "./features/canvas-tab/components/canvas-tab-panel";
import { CanvasView } from "./features/canvas-workspace/components/canvas-view";
import { CanvasMediaToolCall } from "./features/conversation-media/components/canvas-media-tool-call";

/** 活动面板里的画布 tab id。 */
const TAB_ID = "canvas";

/**
 * 会在结果里带回成品的画布工具。
 *
 * 宿主按 `toolName` 精确匹配（第一个注册者胜出），所以这里只能逐个列：多列一个不存在的
 * 工具不会报错，少列一个就少一处内联显示。
 */
const CANVAS_MEDIA_TOOLS = [
	"generate_image",
	"generate_video",
	"text_to_image",
	"text_to_video",
	"image_to_image",
	"image_to_video",
	"get_task",
	"get_generation_task",
	"list_artifacts",
];

/**
 * 一次激活独占的资源。宿主升级插件时会先激活新版本、再拆旧版本，两段生命周期
 * 因此交叠（ADR-0014）：句柄若放在模块作用域，旧激活的 cleanup 会释放掉新激活
 * 刚注册的视图，侧栏入口就此消失，直到重启 App 或重载插件。
 */
interface Activation {
  controller: CanvasController;
  disposables: Disposable[];
  timer: ReturnType<typeof setTimeout>;
  released: boolean;
}

let current: Activation | null = null;

/** 幂等释放：cleanup 可能被宿主调用两次，宿主视图的 dispose 不耐受重复释放。 */
function release(activation: Activation): void {
  if (activation.released) return;
  activation.released = true;
  clearTimeout(activation.timer);
  setCanvasEngaged(false);
  for (const disposable of activation.disposables) disposable.dispose();
  void activation.controller.dispose();
  if (current === activation) current = null;
}

export default definePlugin({
  activate(ctx) {
    // 先撤上一份：同一 id 的视图短暂并存会让侧栏出现两个同名入口。
    if (current) release(current);

    const controller = new CanvasController(ctx);
    // 模型桥的执行侧必须早于视图存在：用户只要装了插件并启动过服务，画布的请求
    // 就该有人接。它自己会一直重试，shim 没起也不算错。
    controller.startBridge();

		void loadCanvasSettings(ctx);

		const view = ctx.ui.registerWorkspaceView({
			id: VIEW_ID,
			// 侧栏导航项由宿主渲染，图标最终是 CSS `mask-image`，取的是不透明度。
			// 所以必须用透明底的 mark.svg；带底色的 icon.svg 做 mask 会变成一整块实心方块。
			// data: URL 也绕开了两个坑：插件 CSS 的 iconify 规则被 @scope 包住（管不到侧栏），
			// 宿主那份 @source inline(…) 白名单又只覆盖内置插件。
			icon: BRAND_MARK_DATA_URL,
			label: "%view.label%",
			description: "%view.description%",
			badge: { kind: "beta" },
			component: function CanvasWorkspaceView(): JSX.Element {
				return (
					<CanvasView
						controller={controller}
						setHeader={(header) => ctx.ui.setWorkspaceViewHeader(VIEW_ID, header)}
					/>
				);
			},
		});

		// 画布本体就在活动面板的 tab 里；侧栏视图负责启动/配置/诊断，两者不复用一块屏幕。
		const tab = ctx.ui.registerActivityTab({
			id: TAB_ID,
			label: "%tab.label%",
			icon: <img src={BRAND_ICON_DATA_URL} alt="" className="h-4 w-4 shrink-0" draggable={false} />,
			scope_use: ["conversation", "project"],
			// 注册只入池：打开画布时才上栏。
			initiallyVisible: false,
			component: function CanvasActivityTab(): JSX.Element {
				return <CanvasTabPanel controller={controller} />;
			},
		});


		// 输入框开关：行内条目 + 激活后的胶囊。
		//
		// 点它不是「去侧栏看控制面板」，而是直接把画布打开：侧栏那个视图是诊断/启动/模型
		// 的控制台，不是画布本体，先跳过去再跳浏览器等于让用户多看一个与来意无关的页面。
		// 所以这里只做两件事：把服务拉起来，把画布在浏览器打开。控制台仍然可从侧栏进入。
		const action = ctx.permissions.has("ui.slot.input-action")
			? ctx.ui.registerInputAction({
					id: "open-ai-canvas:canvas",
					label: "Open AI Canvas",
					defaultActive: false,
					scope_use: ["conversation", "project"],
					onToggle(active) {
						setCanvasEngaged(active === true);
						if (active !== true) return;
						ctx.ui.openActivityTab(TAB_ID);
						// 先把服务拉起来：没就绪时 iframe 只会看到一个空面板。
						// 是否同时在系统浏览器里开一份，由侧栏视图的开关决定。
						void controller
							.ensureRunning()
							.then(() => (getCanvasSettings().externalBrowser ? controller.openInBrowser() : undefined))
							.catch(() => undefined);
					},
					decoratePrompt: () => {
						if (!isCanvasEngaged()) return {};
						const state = controller.getState();
						return {
							instructions: [
								canvasInstruction({
									ready: state.phase === "running",
									...(state.origin ? { origin: state.origin } : {}),
									...(state.detail ? { detail: state.detail } : {}),
								}),
							],
						};
					},
				})
			: null;

		// 对话里显示生成物：宿主对 MCP 工具只画一段 JSON，图片与视频要插件自己画。
		// 逐工具注册（第一个注册者胜出），没有 `ui.slot.tool-call` 权限时整块跳过，
		// 其余功能不受影响。
		const toolCallSlots = ctx.permissions.has("ui.slot.tool-call")
			? CANVAS_MEDIA_TOOLS.map((toolName) =>
					ctx.ui.registerToolCallSlot({
						id: `open-ai-canvas:media:${toolName}`,
						toolName,
						component: CanvasMediaToolCall,
					}),
				)
			: [];

		// 先把它拉回「不上栏」再加载：`initiallyVisible` 只管「没记录时」，而用户先前用过
		// 输入栏开关后宿主会把 attach 记录按工作区持久化 —— 那些记录会让 tab 每次启动都
		// 自己回来，白白多一份 iframe。需要时用输入栏开关或面板的「+」打开。
		// 放在下一个宏任务：激活本身处在一轮渲染里，同步广播会让宿主同轮重入渲染。
		const timer = setTimeout(() => {
			ctx.ui.setActivityTabVisible(TAB_ID, false);
			void controller.ensureLoaded();
		}, 0);

		// 整套资源建好后才入册：中途抛错不会留下半份注册。
		const activation: Activation = {
			controller,
			disposables: [...[view, tab], ...(action ? [action] : []), ...toolCallSlots],
			timer,
			released: false,
		};
		current = activation;
		// 定时器已交给 activation.timer 管；这里不额外持有。

    return () => release(activation);
  },
  deactivate() {},
});
