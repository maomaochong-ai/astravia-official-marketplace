# art

`images/*.webp` 的源文件，不进入插件包；全部是自包含的程序化 Canvas 2D 页面，不引用外部图片或字体。

- `christmas-eve.html`：平安夜主视觉（2560×1600），`#dark` / `#light` 两种色调。套色木刻 / 剪纸年画风格的雪岭守夜：
  月旁飞过的和平鸽、远山长城与烽火台、三层雪岭、志愿军行军队伍（号手与旗手）、挂着星灯与红旗的雪松、
  亮着窗花与春联的小屋，以及前景雪松与剪纸雪片；画面中部留出问候语与输入框的安静区。
- `christmas-sweater.html`：哑光手织羊毛提花平铺纹（56 针 × 12px = 672 宽，62 行 × 10px = 620 高），
  每针织出 V 形线圈与捻股，上下左右无缝循环：上行是号角 / 雪松 / 镜像号角，下行是五角星 / 雪花交替，两条边框收边。
- `images/snow-globe.svg`：手写木刻风格 SVG 装饰件，球内是雪岭上打旗与吹号的志愿军队伍、亮灯的小屋和松林，
  前景是木纹底座与黄铜铭牌 1950.12.24。

重新导出：

```bash
CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node art/build.mjs
```

脚本用无头 Chrome 按 2560×1600 与 672×620 截图，再用 `cwebp` 压缩写入 `../images/`。
