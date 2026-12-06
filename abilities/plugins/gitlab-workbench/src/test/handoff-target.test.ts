import { describe, expect, it } from "vitest";
import { planHandoff } from "../domain/handoff-target";

describe("handoff target", () => {
    it("starts a fresh chat when the user is parked in a project clone", () => {
        expect(planHandoff({ activeCwd: "/code/proj", activeIsProject: true, chatCwd: "/home/me", target: "chat" })).toEqual({
            kind: "start-chat",
            cwd: "/home/me",
        });
    });

    it("learns the ordinary conversation the first time it sees one", () => {
        expect(planHandoff({ activeCwd: "/home/me", activeIsProject: false, chatCwd: null, target: "chat" })).toEqual({
            kind: "learn-chat",
            cwd: "/home/me",
        });
    });

    it("inserts straight away when it is already the ordinary conversation", () => {
        expect(planHandoff({ activeCwd: "/home/me", activeIsProject: false, chatCwd: "/home/me", target: "chat" })).toEqual({ kind: "insert" });
    });

    it("never invents a session when no ordinary conversation is known yet", () => {
        expect(planHandoff({ activeCwd: "/code/proj", activeIsProject: true, chatCwd: null, target: "chat" })).toEqual({ kind: "insert" });
    });

    it("honours the explicit 'current conversation' choice", () => {
        expect(planHandoff({ activeCwd: "/code/proj", activeIsProject: true, chatCwd: "/home/me", target: "current" })).toEqual({ kind: "insert" });
    });

    it("does nothing clever without an active conversation", () => {
        expect(planHandoff({ activeCwd: null, activeIsProject: false, chatCwd: "/home/me", target: "chat" })).toEqual({ kind: "insert" });
    });
});
