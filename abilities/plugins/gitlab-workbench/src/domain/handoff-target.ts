/**
 * 决定「交给 AI」的文本该落到哪个会话。
 *
 * 宿主只提供 `conversation.insertText`（写当前会话的输入框），没有「发到指定会话」的接口。所以
 * 默认行为要反过来做：**当用户正停在一个项目克隆的会话里时，先把话带到普通对话**——否则点插件
 * 里的按钮，内容就落在那个项目会话里，回到普通对话反而看不到。
 */
export type HandoffTarget = "chat" | "current";

export interface HandoffInput {
    /** 宿主当前显示的会话 cwd；没有活跃会话时为 null。 */
    activeCwd: string | null;
    /** 这个 cwd 是不是某个已配置项目的克隆目录。 */
    activeIsProject: boolean;
    /** 学到过的普通对话 cwd（插件在用户待在普通对话时记下来的）。 */
    chatCwd: string | null;
    target: HandoffTarget;
}

export type HandoffPlan =
    | { kind: "insert" }
    | { kind: "start-chat"; cwd: string }
    | { kind: "learn-chat"; cwd: string };

/**
 * `start-chat` 表示「先新建/切到普通对话再插入」，`learn-chat` 表示「这次就在当前会话插入，
 * 顺便把它的 cwd 记成普通对话」。
 */
export function planHandoff({ activeCwd, activeIsProject, chatCwd, target }: HandoffInput): HandoffPlan {
    if (target === "current" || !activeCwd) return { kind: "insert" };
    if (!activeIsProject) {
        // 当前就是普通对话：记下它，以后从项目会话里也能回到同一处。
        return chatCwd === activeCwd ? { kind: "insert" } : { kind: "learn-chat", cwd: activeCwd };
    }
    if (chatCwd && chatCwd !== activeCwd) return { kind: "start-chat", cwd: chatCwd };
    // 还没见过普通对话：只能就地插入，至少不要凭空造一个会话。
    return { kind: "insert" };
}
