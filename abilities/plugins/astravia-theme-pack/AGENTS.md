<!-- astravia-guide-revision: 3 -->
# Astravia Theme Pack

Astravia 桌面插件工程（插件 id：`astravia-theme-pack`）。外观包：主题 / 背景 / 装饰件由清单声明；`src/index.ts` 是一个很小的运行时入口：在旧宿主上把「冬季圣诞」配色与配套背景、装饰件自动配对（宿主仅启动时读取这些 localStorage 键，所以改完会重载一次），并用 `src/bleed.mjs` 让主题包的新会话整幅背景铺满主框架（宿主 0.6.58 只把背景画在页面投放区，顶栏和 8px 内边距会露出主题底色）。

**本文件不讲规则，只告诉你去哪读。** 规则在手册里，手册随 SDK 升级；写在这里的任何一条都会
停在这个工程创建那天。两者冲突时一律以手册为准。

## 第一步：装依赖，找到手册

```bash
npm install
npx astravia-plugin-cli docs --check-latest
```

`astravia-plugin-cli` 是 `@astravia-org/plugin-cli` 的命令名，装完才在 `node_modules/.bin` 里；
没装就用全名 `npx @astravia-org/plugin-cli docs`。

## 第二步：读这两章

| 顺序 | 文件 | 为什么 |
| --- | --- | --- |
| 1 | `themes.md` | 本工程唯一的能力：`themes` / `backgrounds` / `ornaments` 的字段与取值规则 |
| 2 | `manifest.md` | `plugin.json` 的身份、i18n `%key%`、以及「只带外观可以省略 `entry`」 |

改配色前先确认令牌名与颜色格式，`astravia-plugin validate` 会拒绝拼错的字段和不支持的颜色写法。

## 常用命令

```bash
npm run validate   # 清单 + 主题文件校验
npm test           # 配对逻辑单元测试（node --test）
npm run build      # vite build 生成 dist/ 入口（不提交）
npm run pack       # release/astravia-theme-pack-<version>.astraviapkg
```

## 边界

- 只改颜色、圆角与阴影；页面背景与装饰件分别由 `backgrounds` / `ornaments` 声明。字体、终端 16 色、代码高亮、自定义 CSS 都不在格式内。
- `themes[].id` 发布后不要改：用户的选择按 `<插件 id>/<主题 id>` 记录。
- 新增主题时同步提升 `plugin.json`、`ability.json`、`package.json`、`package-lock.json` 与
  `.astravia/marketplace.source.json` 的 `version`，并更新 `locales/*.json` 的标签键与市场条目里的简介。
- 新增背景或装饰件时把图片放进 `images/`，并在 `plugin.json` 的 `backgrounds` / `ornaments` 中声明；
  对应的标签键同样写进 `locales/*.json`。
