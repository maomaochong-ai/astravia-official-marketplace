/**
 * 侧栏导航与活动标签卡的图标。
 *
 * 内联成 data: URL，而不是交给宿主回落到 `plugin.json#icon`：侧栏按钮由宿主渲染，
 * 图标最终落成 CSS 的 `mask-image: url(...)`。插件图标经 `astravia-plugin://` 分发时
 * 在 mask 里不一定被加载，而宿主不会报错 —— 表现就是「侧栏那一项没有图标」。
 * data: URL 一定可加载，也不依赖宿主那份只覆盖内置插件的图标白名单。
 *
 * 源文件：assets/icon.svg（1024×1024，深蓝底 + 白色影策标识）。
 */
export const BRAND_ICON_DATA_URL =
	"data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTAyNCIgaGVpZ2h0PSIxMDI0IiB2aWV3Qm94PSIwIDAgMTAyNCAxMDI0IiBmaWxsPSJub25lIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPgogIDwhLS0g5qGM6Z2i5bqU55So5Zu+5qCH5bqV5Zu+77ya5ZOB54mM5bqV6ImyICsg5LuT5bqT546w5pyJ5qCH6K+G55qE5pS+5aSn5Ymv5pys77yId2ViL3B1YmxpYy9sb2dvLnN2Z++8ieOAggogICAgICAg5pu/5o2i5q2j5byP5Zu+5qCH5pe25L+d5oyBIDEwMjTDlzEwMjQg5pa55b2i5Y2z5Y+v77yMc2NyaXB0cy9nZW5lcmF0ZS1pY29ucy5zaCDkvJrph43mlrDnlJ/miJDmlbTlpZflsLrlr7jjgIIgLS0+CiAgPHJlY3Qgd2lkdGg9IjEwMjQiIGhlaWdodD0iMTAyNCIgcng9IjIzMCIgZmlsbD0iIzAwMDdjZCIvPgogIDxnIHRyYW5zZm9ybT0idHJhbnNsYXRlKDI1NiAyNTYpIHNjYWxlKDgpIiBmaWxsPSIjZmZmZmZmIj4KICAgIDxwYXRoIGQ9Ik02IDhIMzZWMTZIMTRWMzZIMjhWNDRINlY4Wk01OCAyMEgzNlYyOEg1MFY0OEgyOFY1Nkg1OFYyMFpNMjQgMjdINDBWMzdIMjRWMjdaIi8+CiAgPC9nPgo8L3N2Zz4=";
