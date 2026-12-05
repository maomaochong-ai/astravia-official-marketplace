/**
 * 侧栏导航与活动标签卡的图标，都从 `assets/` 内联成 data: URL。
 *
 * 为什么要内联、而不是交给宿主回落到 `plugin.json#icon`：
 *   · 侧栏按钮由宿主渲染，插件 CSS 里的 iconify 规则被 `@scope` 包住，管不到它；
 *   · 宿主那份 `@source inline(...)` 白名单只覆盖内置插件；
 *   · 插件图标经 `astravia-plugin://` 分发时，在 CSS `mask-image` 里不保证被加载，
 *     而且不报错 —— 表现就是「侧栏那一项没有图标」。
 *
 * 为什么要两个文件：
 *   · 侧栏走 `mask-image`，mask 取的是不透明度。`assets/icon.svg` 带整块底色矩形，
 *     直接做 mask 会得到一整块实心方块（就是这样翻车的）。
 *     → 用 `assets/mark.svg`：透明底 + 只有图形，颜色由 currentColor 跟随主题。
 *   · 活动标签卡的 icon 是 ReactNode，直接 `<img>` 显示彩色品牌图（icon.svg）。
 *
 * 两个源文件都在 `assets/`，由脚本生成此文件，请勿手改常量。
 */
export const BRAND_ICON_DATA_URL =
	"data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTAyNCIgaGVpZ2h0PSIxMDI0IiB2aWV3Qm94PSIwIDAgMTAyNCAxMDI0IiBmaWxsPSJub25lIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPgogIDwhLS0g5qGM6Z2i5bqU55So5Zu+5qCH5bqV5Zu+77ya5ZOB54mM5bqV6ImyICsg5LuT5bqT546w5pyJ5qCH6K+G55qE5pS+5aSn5Ymv5pys77yId2ViL3B1YmxpYy9sb2dvLnN2Z++8ieOAggogICAgICAg5pu/5o2i5q2j5byP5Zu+5qCH5pe25L+d5oyBIDEwMjTDlzEwMjQg5pa55b2i5Y2z5Y+v77yMc2NyaXB0cy9nZW5lcmF0ZS1pY29ucy5zaCDkvJrph43mlrDnlJ/miJDmlbTlpZflsLrlr7jjgIIgLS0+CiAgPHJlY3Qgd2lkdGg9IjEwMjQiIGhlaWdodD0iMTAyNCIgcng9IjIzMCIgZmlsbD0iIzAwMDdjZCIvPgogIDxnIHRyYW5zZm9ybT0idHJhbnNsYXRlKDI1NiAyNTYpIHNjYWxlKDgpIiBmaWxsPSIjZmZmZmZmIj4KICAgIDxwYXRoIGQ9Ik02IDhIMzZWMTZIMTRWMzZIMjhWNDRINlY4Wk01OCAyMEgzNlYyOEg1MFY0OEgyOFY1Nkg1OFYyMFpNMjQgMjdINDBWMzdIMjRWMjdaIi8+CiAgPC9nPgo8L3N2Zz4=";

/** 透明底单色标记：给 CSS mask 用，不要把带底色的 icon.svg 拿来做 mask。 */
export const BRAND_MARK_DATA_URL =
	"data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTAyNCIgaGVpZ2h0PSIxMDI0IiB2aWV3Qm94PSIwIDAgMTAyNCAxMDI0IiBmaWxsPSJub25lIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPgogIDwhLS0g5L6n5qCPIC8g5qCH562+5Y2h55So55qE5Y2V6Imy5qCH6K6w77ya6YCP5piO5bqVICsg5LiN6YCP5piO5Zu+5b2i44CCCiAgICAgICDkuLrku4DkuYjlv4XpobvkuI4gaWNvbi5zdmcg5YiG5byA77ya5a6/5Li75oqK5a+86Iiq5Zu+5qCH5riy5p+T5oiQIENTUwogICAgICAgYG1hc2staW1hZ2Vg77yMbWFzayDlj5bnmoTmmK8qKuS4jemAj+aYjuW6pioq44CCaWNvbi5zdmcg5bim5LiA5pW05Z2XIDEwMjTDlzEwMjQg55qECiAgICAgICDlupXoibLnn6nlvaLvvIzlgZogbWFzayDkvJrlvpfliLDkuIDmlbTlnZflrp7lv4PmlrnlnZfvvIjkvqfmoI/ph4zlsLHmmK/ov5nmoLfmmL7npLrnmoTvvInjgIIKICAgICAgIOi/memHjOWPquS/neeVmeWbvuW9ouacrOi6q++8jOminOiJsueUsSBtYXNrICsgY3VycmVudENvbG9yIOWGs+Wumu+8jOi3n+maj+S4u+mimOOAgiAtLT4KICA8ZyB0cmFuc2Zvcm09InRyYW5zbGF0ZSgyNTYgMjU2KSBzY2FsZSg4KSIgZmlsbD0iI2ZmZmZmZiI+CiAgICA8cGF0aCBkPSJNNiA4SDM2VjE2SDE0VjM2SDI4VjQ0SDZWOFpNNTggMjBIMzZWMjhINTBWNDhIMjhWNTZINThWMjBaTTI0IDI3SDQwVjM3SDI0VjI3WiIvPgogIDwvZz4KPC9zdmc+";
