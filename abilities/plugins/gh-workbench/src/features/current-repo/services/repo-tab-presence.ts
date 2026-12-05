import type { Disposable, PluginContext } from "@astravia-org/plugin-sdk";
import type { RepoProbeCache } from "./repo-probe-cache";

/**
 * Keeps the `repo` activity tab in the tab bar only inside a GitHub clone.
 *
 * The tab is registered with `initiallyVisible: false`, so the plugin owns the
 * condition. The host's newer `useMeta` hook is not available in this plugin API
 * version, and a tab component cannot decide its own presence — it only mounts
 * once the tab is already in the bar. So the decision is made here: follow the
 * active conversation's cwd, probe it once, and push the answer through
 * `setActivityTabVisible` whenever it changes.
 *
 * Unknown (`undefined`) is not "no": we say nothing until the probe lands, so a
 * slow `git remote` does not make the tab flicker out and back.
 */
export function keepRepoTabInTabBar(ctx: PluginContext, probes: RepoProbeCache): Disposable {
    let cwd: string | null = null;
    let lastKey = "";

    const apply = () => {
        if (!cwd) return;
        const probe = probes.peek(cwd);
        if (probe === undefined) return;
        const visible = probe !== false;
        const key = `${cwd}\u0000${visible}`;
        if (key === lastKey) return;
        lastKey = key;
        ctx.ui.setActivityTabVisible("repo", visible, { cwd });
    };

    const stopWatchingCache = probes.subscribe(apply);
    // The SDK replays one `conversation-changed` right after subscribing, so the
    // current conversation is handled without waiting for a session switch.
    const stopWatchingConversation = ctx.conversation.on((event) => {
        if (event.type !== "conversation-changed") return;
        cwd = event.conversation.cwd;
        lastKey = "";
        if (cwd) probes.probe(cwd);
        apply();
    });

    return {
        dispose() {
            stopWatchingCache();
            stopWatchingConversation.dispose();
        },
    };
}
