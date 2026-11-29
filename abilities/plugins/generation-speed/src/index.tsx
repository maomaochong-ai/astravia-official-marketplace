import { definePlugin } from "@astravia-org/plugin-sdk";
import { generationMetricsStore } from "./features/turn-summary/services/generation-metrics-store";
import { fetchedPagesStore } from "./features/turn-sources/services/fetched-pages-store";
import { ReplyHudCard } from "./features/turn-summary/components/reply-hud-card";
import { setPluginContext } from "./plugin-context";
// Tailwind pipeline only — business CSS here would leak into the host page.
import "./style.css";

export default definePlugin({
	activate(ctx) {
		setPluginContext(ctx);

		// 最新一轮回复下方的 HUD：实时速度 + 本轮来源，点击打开详情。
		// 先注册卡片再订阅事件：订阅要 `agent.session.read`，宿主拒绝订阅不该让 HUD 一起消失。
		const card = ctx.ui.registerTurnCard({
			id: "turn-speed",
			component: ReplyHudCard,
			scope_use: ["conversation", "project"],
		});
		// 装上却看不到那一行时先查这条日志：能搜到就说明卡片已经交上去了，
		// 剩下的事在事件或宿主槽位，不在安装。
		console.info("[reply-enhancement] turn card registered (id: turn-speed)");

		// 自检：激活 12 秒后如果一条输入都没收到，说明宿主没把数据送到插件。
		// 这比“行不见了”有用得多：用户能直接看出是「没挂载」还是「没数据」，不用猜。
		const diagnose = setTimeout(() => {
			try {
				const snapshot = generationMetricsStore.getSnapshot();
				if ((snapshot.received ?? []).length > 0) return;
				ctx.ui.notify({
					variant: "warning",
					message: ctx.i18n.t("diagnostics.noInput"),
					durationMs: 10_000,
				});
			} catch (error) {
				console.warn("[reply-enhancement] diagnostics unavailable", error);
			}
		}, 12_000);

		// 宿主只推实时事件（订阅时会回放一次当前会话）：
		//   · 打开的网页 → 来源行；
		//   · 轮次 / delta / 工具事件 → 生成读数。
		//   · 打开的网页 → 来源行；
		//   · 轮次 / delta / 工具事件 → 生成读数。
		let conversationEvents: { dispose(): void } | null = null;
		try {
			conversationEvents = ctx.conversation.on((event) => {
				fetchedPagesStore.handle(event);
				generationMetricsStore.handle(event);
			});
		} catch (error) {
			console.warn("[generation-speed] conversation events unavailable; the HUD stays silent", error);
		}

		return () => {
			clearTimeout(diagnose);
			conversationEvents?.dispose();
			card.dispose();
			generationMetricsStore.dispose();
			setPluginContext(null);
		};
	},
});
