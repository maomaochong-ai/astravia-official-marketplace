# Saved Prompts · 常用提示词

Save the things you keep typing, and put them in the composer when you need them.

- **Next to the composer:** search, pick with the keyboard, press Enter. The prompt goes below what you have already typed and is never sent for you. You can also save what you are typing.
- **In the side panel:** read whole prompts and insert them with one click. The panel is registered as an activity tab that stays out of the tab bar until you open it.
- **On its own page:** write, edit, pin and delete prompts, or start with a few suggestions.

Prompts are stored on this computer in the plugin's own storage (`prompts.json`). The plugin does not use the network and does not read your project files.

---

把反复输入的话存下来，要用的时候放进输入框。

- **输入框旁边**：搜索、用键盘选择、回车插入。提示词接在已输入的内容后面，不会替你发送；也可以把正在写的内容存下来。
- **右侧面板**：看完整内容，点一下就插入。面板注册为活动标签，默认只入池，不占标签栏。
- **单独的页面**：新建、编辑、置顶、删除，也可以从几条推荐开始。

提示词只存在这台电脑上本插件自己的数据目录里（`prompts.json`）。插件不联网，也不读取项目文件。

## Develop / 开发

```bash
npm install
npm run check
npm test
npm run build
npx astravia-plugin-cli validate
```

The plugin targets Plugin API `^2.22.0`. Because the local host's `openWorkspaceView` takes no route params, requests to open a specific editor state are published through an in-memory channel in `src/runtime.ts` and consumed by `LibraryView`.
