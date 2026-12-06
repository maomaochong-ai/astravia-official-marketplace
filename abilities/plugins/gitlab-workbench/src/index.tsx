import { definePlugin } from "@astravia-org/plugin-sdk";
import { logger } from "@astravia-org/plugin-sdk/logger";
import { GlabClient } from "./domain/glab-client";
import { DEFAULT_HOST } from "./domain/instance";
// Tailwind pipeline only — business CSS here would leak into the host page.
import "./style.css";

const log = logger.child("gitlab-workbench");

/**
 * GitLab 工作台。
 *
 * 当前状态见 `README.md`「现在的进度」：传输层（`glab`）、实例与项目路径、假 GitLab 已就位并有
 * 测试覆盖；工作台页、活动面板、收件箱、MR 详情与流水线按
 * `docs/adr/gitlab-workbench/adr-0001-port-gh-workbench-on-glab.md` 的顺序接上来。
 *
 * 在那之前 `activate()` 只建立客户端并自检一次，不注册任何贡献点——一个只画骨架、点开是空的
 * 面板比没有面板更糟。所以本插件**没有**登记进能力市场。
 */
export default definePlugin({
    activate(ctx) {
        const glab = new GlabClient((file, args, options) => ctx.command.run(file, args, options), DEFAULT_HOST);

        void glab
            .isAuthenticated(DEFAULT_HOST)
            .then((ok) => {
                if (!ok) log.info("glab is not logged in to gitlab.com; the workbench will ask on first use");
            })
            .catch((error: unknown) => log.warn("Could not probe glab", { error }));

        return () => {
            // 定时器与订阅会在面板、收件箱接上来之后在这里释放。
        };
    },
});
