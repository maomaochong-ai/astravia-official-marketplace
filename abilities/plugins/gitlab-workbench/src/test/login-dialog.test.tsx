import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../locales/en.json";
import { LoginDialog } from "../features/workbench/components/login-dialog";
import type { WorkbenchDeps } from "../shared/state/workbench-deps";

vi.mock("@astravia-org/plugin-sdk", () => ({
    useTranslation: () => ({
        locale: "en",
        t: (key: string, params?: Record<string, string | number>) => {
            const text = (en as Record<string, string>)[key];
            if (text === undefined) throw new Error(`Missing locale key: ${key}`);
            return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ""));
        },
    }),
}));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

function setup(login: (host: string, token: string) => Promise<{ ok: boolean; message: string }>) {
    const addInstance = vi.fn(async () => {});
    const deps = {
        client: { loginWithToken: login, forgetExecutable: vi.fn() },
        store: { refresh: vi.fn(async () => {}), addInstance },
        notify: vi.fn(),
        openExternal: vi.fn(),
    } as unknown as WorkbenchDeps;
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    render(<LoginDialog deps={deps} host="gitlab.example.com" onClose={onClose} onSuccess={onSuccess} />);
    return { deps, onClose, onSuccess };
}

/**
 * 登录发生在插件里，不用切终端：建 token → 粘贴 → 插件执行 glab auth login --token → 立刻刷新。
 */
describe("login dialog", () => {
    it("opens the token page with the name and scopes prefilled", async () => {
        const { deps } = setup(async () => ({ ok: true, message: "1 project(s)" }));
        await userEvent.click(screen.getByRole("button", { name: en["login.openPage"] }));
        expect(deps.openExternal).toHaveBeenCalledWith(expect.stringContaining("/-/user_settings/personal_access_tokens?name=Astravia&scopes=api,read_api"));
        expect(deps.openExternal).toHaveBeenCalledWith(expect.stringContaining("https://gitlab.example.com"));
    });

    it("signs in, refreshes the panels and closes", async () => {
        const login = vi.fn(async () => ({ ok: true, message: "1 project(s)" }));
        const { deps, onSuccess, onClose } = setup(login);

        await userEvent.type(screen.getByLabelText(en["login.tokenLabel"]), "glpat-abcdefghijklmnop");
        await userEvent.click(screen.getByRole("button", { name: en["login.submit"] }));

        expect(login).toHaveBeenCalledWith("gitlab.example.com", "glpat-abcdefghijklmnop");
        // 记住实例，否则刷新只查默认站点，登录看起来没生效。
        expect(deps.store.addInstance).toHaveBeenCalledWith("gitlab.example.com");
        expect(deps.store.refresh).toHaveBeenCalled();
        expect(onSuccess).toHaveBeenCalled();
        expect(onClose).toHaveBeenCalled();
    });

    it("shows why a token was rejected instead of closing", async () => {
        const login = vi.fn(async () => ({ ok: false, message: "401 Unauthorized" }));
        const { onClose, onSuccess } = setup(login);

        await userEvent.type(screen.getByLabelText(en["login.tokenLabel"]), "glpat-bad");
        await userEvent.click(screen.getByRole("button", { name: en["login.submit"] }));

        expect(await screen.findByText(/401 Unauthorized/)).toBeTruthy();
        expect(onClose).not.toHaveBeenCalled();
        expect(onSuccess).not.toHaveBeenCalled();
    });

    it("keeps the button disabled until something is pasted", () => {
        setup(async () => ({ ok: true, message: "" }));
        expect(screen.getByRole("button", { name: en["login.submit"] }).hasAttribute("disabled")).toBe(true);
    });
});
