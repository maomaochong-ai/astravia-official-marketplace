/**
 * 每个测试文件跑之前先做全局兜底。
 *
 * gh-workbench 里这个文件预热懒加载的 Markdown 栈（`react-markdown` 一整套要 1.5s 以上，
 * 会顶掉详情对话框 1s 的等待预算）。本插件还没有 Markdown 层，先只做 jsdom 缺的浏览器 API，
 * 等 UI 迁过来再把预热加回来。
 */
Object.assign(Element.prototype, {
    scrollIntoView: () => {},
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
});

globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
} as never;
