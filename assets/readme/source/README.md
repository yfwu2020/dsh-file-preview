# README 主视觉源文件

- [`hero-layout.svg`](./hero-layout.svg)：深色排版底图，使用纯 SVG 保存标题、标签和预览窗边框。
- [`screens/`](./screens)：2026-12-25 在 DeepSeek Harness 桌面版中，由 Computer Use 从全新只读示例会话采集的真实全屏预览截图。截图只包含插件界面与原创示例素材，不含个人路径。
- [`hero.webp`](../hero.webp)：静态回退图，采用 Markdown 示例帧。
- [`hero.gif`](../hero.gif)：1200 × 832、8 秒、20 FPS 的循环演示，依次展示图片、Markdown、代码、HTML 和 3D 模型 5 个真实预览状态。

重新生成时，将 `hero-layout.svg` 渲染为 1200 × 832 底图，再把 `screens/` 中的截图等比缩放并放入底图的预览窗口，输出静态图及循环 GIF。
