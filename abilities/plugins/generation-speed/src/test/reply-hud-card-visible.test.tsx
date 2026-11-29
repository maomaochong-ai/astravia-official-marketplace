import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConversationMessage } from "@astravia-org/plugin-sdk";

/**
 * 端到端（组件 + 真 store，只 mock 宿主 hook）：
 *   · 空闲会话（不在流式输出）不出这一行；
 *   · 回复一开始增长就出，且不需要宿主发任何事件；
 *   · 流式结束后这一行留在原地显示结算值。
 *
 * 存在的理由：单元测试各自通过、真机却看不到时，问题要么在接线，要么在可见性判断
 * 把有数据的快照也吞了。这里把两者一起钉住。
 */

let messages: ConversationMessage[] = [];
let active: { id: string | null; isStreaming: boolean; model: string | null } = {
	id: "s1",
	isStreaming: false,
	model: null,
};

vi.mock("@astravia-org/plugin-sdk", async () => {
	const en = (await import("../../locales/en.json")).default as Record<string, string>;
	return {
		useActiveConversation: () => active,
		useConversationMessages: () => messages,
		useTranslation: () => ({
			locale: "en",
			t: (key: string, params?: Record<string, string | number>) =>
				(en[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params?.[name] ?? "")),
		}),
	};
});

// 宿主 UI 套件是 tooling 仓库的链接包，测试里换成同 role 的纯 DOM 实现。
vi.mock("@astravia-org/ui", async () => {
	const React = await import("react");
	type AnyProps = Record<string, unknown> & { children?: React.ReactNode };
	const box = (tag: string) => (props: AnyProps) => {
		const { children, ...rest } = props;
		return React.createElement(tag, rest as never, children as never);
	};
	return {
		Button: ({ children, variant, size, ...props }: AnyProps) =>
			React.createElement("button", { type: "button", ...(props as object) }, children as never),
		ButtonGroup: box("div"),
		ButtonGroupItem: ({ label, ...props }: AnyProps) =>
			React.createElement("button", { type: "button", ...(props as object) }, (label ?? null) as never),
		Dialog: ({ children }: AnyProps) => React.createElement(React.Fragment, null, children as never),
		DialogContent: ({ children, ...props }: AnyProps) =>
			React.createElement("div", { role: "dialog", ...(props as object) }, children as never),
		DialogHeader: box("div"),
		DialogTitle: box("h2"),
	};
});

const { ReplyHudCard } = await import("../features/turn-summary/components/reply-hud-card");
const { generationMetricsStore } = await import("../features/turn-summary/services/generation-metrics-store");

afterEach(() => {
	cleanup();
	generationMetricsStore.dispose();
	messages = [];
	active = { id: "s1", isStreaming: false, model: null };
	vi.unstubAllGlobals();
});

const reply = (chars: number, id = "a1"): ConversationMessage[] => [
	{ id: "u1", role: "user", text: "hello" },
	{ id, role: "assistant", text: "x".repeat(chars) },
];

describe("the line under the reply", () => {
	it("stays hidden in a conversation that is not generating", () => {
		vi.stubGlobal("window", { astravia: { session: { subscribe: () => Promise.resolve(() => {}) } } });
		messages = reply(900);
		render(<ReplyHudCard />);
		expect(document.body.textContent).toBe("");
	});

	it("appears once the reply starts growing, without any host event", () => {
		vi.stubGlobal("window", { astravia: { session: { subscribe: () => Promise.resolve(() => {}) } } });
		active = { id: "s1", isStreaming: true, model: null };
		messages = reply(0);
		const { rerender } = render(<ReplyHudCard />);

		messages = reply(400);
		rerender(<ReplyHudCard />);

		expect(screen.getByRole("button").textContent).toContain("≈100 output tokens");
	});

	it("keeps the settled reading after the stream stops", () => {
		vi.stubGlobal("window", { astravia: { session: { subscribe: () => Promise.resolve(() => {}) } } });
		active = { id: "s1", isStreaming: true, model: null };
		messages = reply(0);
		const { rerender } = render(<ReplyHudCard />);
		messages = reply(400);
		rerender(<ReplyHudCard />);

		// 宿主认为已经停了；结算不靠事件，靠快照本身。
		active = { id: "s1", isStreaming: false, model: null };
		messages = reply(400);
		rerender(<ReplyHudCard />);

		expect(screen.getByRole("button").textContent).toContain("≈100 output tokens");
		expect(screen.getByRole("button").textContent).toContain("tok/s");
	});
});
