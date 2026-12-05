import type { PluginContext } from "@astravia-org/plugin-sdk";

/**
 * 决定 `repo` 活动标签何时进标签栏。
 *
 * 标签注册时不带 `initiallyVisible`（false = 只入池），出现条件完全由插件掌握：
 * 只有当前会话目录是一个 GitHub 克隆时，它才上栏。
 *
 * **为什么不在 activate 里订阅会话**：`ctx.conversation.on()` 要 `agent.session.read`
 * 权限，而 manifest 与上游一致只声明了 `agent.session.write`。少这一个权限时
 * `require()` 直接抛错，宿主会把这次激活的全部贡献回滚——workspace view、活动标签、
 * 工具一起消失，界面上只表现为「插件装上了但什么都没有」。
 *
 * 所以这里只负责「去重 + 调用」，订阅交给常驻的 `RepoPresenceHost`：它用
 * `useActiveConversation()`（纯 hook，不跨权限边界）拿当前目录。
 */
export function createRepoTabVisibility(ctx: PluginContext): (cwd: string, probe: string | false) => void {
	let lastKey = "";

	return (cwd, probe) => {
		const visible = probe !== false;
		// 同一目录同一结论只推一次：宿主按 cwd 持久化这条记录，重复调用是纯噪音。
		const key = `${cwd}\u0000${visible}`;
		if (key === lastKey) return;
		lastKey = key;
		ctx.ui.setActivityTabVisible("repo", visible, { cwd });
	};
}
