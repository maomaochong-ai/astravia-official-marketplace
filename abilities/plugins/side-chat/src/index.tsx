import { definePlugin, useTranslation } from "@astravia-org/plugin-sdk";
import type { ConversationMessage } from "@astravia-org/plugin-sdk";
import { logger } from "@astravia-org/plugin-sdk/logger";
import { SideChatPanel } from "./features/side-chat/components/side-chat-panel";
import { SideChatStore } from "./features/side-chat/services/side-chat-store";
import { SolarIcon } from "./shared/components/solar-icon";
import type { SideChatDeps } from "./shared/state/side-chat-deps";
import type { TextStorage } from "./features/side-chat/services/side-chat-store";
// Tailwind pipeline only — business CSS here would leak into the host page.
import "./style.css";

const TAB_ID = "chat";
const log = logger.child("side-chat");

const DECLARED = [
    "ui.slot.activity-tab",
    "ui.slot.header-action",
    "agent.session.read",
    "agent.session.write",
    "ai.complete",
    "storage.read",
    "storage.write",
] as const;

/** Keeps history for this run only, used when storage was not granted. */
function memoryStorage(): TextStorage {
    const files = new Map<string, string>();
    return {
        readFile: async (path) => files.get(path) ?? null,
        writeFile: async (path, data) => {
            files.set(path, data);
        },
    };
}

/**
 * 主对话的本地镜像。
 *
 * 宿主没有「把整段对话交给我」的接口，只有事件流：`message-added` 给完整消息，
 * `message-updated` 只给增量。所以这里自己按 id 累积，切会话时整体作废——不累积就
 * 等于侧聊永远只看见最近一句话。
 */
function createTranscript() {
    let conversationId: string | null = null;
    let messages: ConversationMessage[] = [];

    return {
        apply(event: { type: string } & Record<string, unknown>): void {
            if (event.type === "conversation-changed") {
                const next = (event.conversation as { id?: string | null } | undefined)?.id ?? null;
                if (next !== conversationId) {
                    // 换了会话：旧消息不属于新的上下文，直接丢弃。
                    conversationId = next;
                    messages = [];
                }
                return;
            }
            if (event.type === "message-added") {
                const message = event.message as ConversationMessage | undefined;
                if (!message) return;
                const index = messages.findIndex((entry) => entry.id === message.id);
                messages = index >= 0 ? messages.map((entry) => (entry.id === message.id ? message : entry)) : [...messages, message];
                return;
            }
            if (event.type === "message-updated") {
                const delta = typeof event.delta === "string" ? event.delta : "";
                if (!delta) return;
                const last = messages[messages.length - 1];
                // 增量属于「正在生成的那一条」：没有就丢弃，别把它拼到上一条用户消息上。
                if (!last || last.role === "user") return;
                messages = [...messages.slice(0, -1), { ...last, text: last.text + delta }];
            }
        },
        messages: () => messages,
    };
}

export default definePlugin({
    activate(ctx) {
        const t = (key: string, params?: Record<string, string | number>) => ctx.i18n.t(key, params);

        // A declared but ungranted permission must not take the whole plugin down: say what is
        // missing once and keep everything that still works.
        const missing = DECLARED.filter((permission) => !ctx.permissions.has(permission));
        if (missing.length) {
            log.warn("Permissions not granted", { missing });
            ctx.ui.notify({ variant: "warning", durationMs: 0, message: t("permissions.missing", { list: missing.join(", ") }) });
        }
        const canStore = ctx.permissions.has("storage.read") && ctx.permissions.has("storage.write");

        const transcript = createTranscript();
        const transcriptSub = ctx.conversation.on((event) => transcript.apply(event as never));

        const store = new SideChatStore({
            stream: (request, options) => ctx.ai.stream(request, options),
            getMainMessages: () => transcript.messages(),
            storage: canStore ? ctx.storage : memoryStorage(),
            notify: (options) => ctx.ui.notify(options),
            insertText: (text) => ctx.conversation.insertText(text),
            t,
        });

        const deps: SideChatDeps = {
            store,
            copy: async (text) => {
                try {
                    await navigator.clipboard.writeText(text);
                    return true;
                } catch (error) {
                    ctx.ui.notify({ message: t("error.copy"), error });
                    return false;
                }
            },
        };

        const disposables = [
            transcriptSub,
            ctx.ui.registerActivityTab({
                id: TAB_ID,
                label: "%tab.label%",
                icon: <SolarIcon name="chat" />,
                component: () => <SideChatPanel deps={deps} />,
                scope_use: ["conversation", "project"],
                defaultWidth: 380,
                // 只入池不上栏：面板由顶栏按钮或用户在「+」里打开。
                initiallyVisible: false,
            }),
            ctx.ui.registerHeaderAction({
                id: "open",
                order: 200,
                useAction: () => {
                    const { t: translate } = useTranslation();
                    return {
                        title: translate("header.open"),
                        icon: <SolarIcon name="chat" />,
                        onClick: () => ctx.ui.openActivityTab(TAB_ID),
                    };
                },
            }),
        ];

        void store.load().catch((error: unknown) => {
            log.warn("Could not load side chat data", { error });
            ctx.ui.notify({ message: t("error.load"), error });
        });

        return () => {
            store.dispose();
            for (const disposable of disposables) disposable.dispose();
        };
    },
});
