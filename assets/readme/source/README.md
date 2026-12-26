# README 视觉素材源文件

- [`hero-layout.svg`](./hero-layout.svg)：深色排版底图，使用纯 SVG 保存标题、标签和预览窗边框。
- [`screens/`](./screens)：2026-12-25 在 DeepSeek Harness 桌面版中，从「深空图鉴」只读示例会话得到的真实全屏截图。截图只包含插件界面与示例素材，不含个人路径；`07-orbit-knot.jpg` 已更新为最终低多边形模型的真实录屏帧。
- [`hero.webp`](../hero.webp)：静态回退图，采用南极光示例帧。
- [`hero.gif`](../hero.gif)：1080 × 749、4.60 秒、25 FPS 的循环主视觉，依次展示南极光、宇宙悬崖、深空观测手记、交互式 HTML 网页与 3D 环结模型；每个状态停留 0.8 秒，以 0.12 秒交叉淡入切换。
- [`demo-open.gif`](../demo-open.gif)：840 × 473、6.52 秒、25 FPS、163 帧。在收起左栏、关闭右侧预览的会话窗口中，悬停 `aurora-australis.jpg` 文件链接出现会话内预览，按 Space 打开全屏；按 ↓ 切到 `cosmic-cliffs.jpg`，再按 ↓ 切到 `pillars-of-creation.jpg`，按 ↑ 回到 `cosmic-cliffs.jpg`。只演示从会话到全屏以及上下切换图片，不包含后续格式浏览或退出。
- [`demo-sidebar.gif`](../demo-sidebar.gif)：840 × 473、18.80 秒、25 FPS、470 帧。整窗录屏：左侧栏收起，右侧为文件预览侧栏，主会话仍可见。先悬停底部手柄展开卡片扇，滑到 `cosmic-cliffs.jpg` 并单击选中；再点击路径栏往返箭头在 `aurora-australis.jpg` 与 `cosmic-cliffs.jpg` 之间往返；悬停缩放条点击 `+` 三次（28% → 48%），再点击百分比复位到 28%；最后点击底部叠卡按钮打开文件总览，把分组改为「按类型」，点选 `pillars-of-creation.jpg` 返回预览并定格 1.25 秒。右侧路径栏文字用白底遮挡，仅保留标签页名和操作图标。
- [`demo-formats.gif`](../demo-formats.gif)：840 × 473、11.04 秒、25 FPS、276 帧。全屏依次浏览南极光、宇宙悬崖、创生之柱、深空观测手记、`render-orbit.js` 与 `deep-field.html`。
- [`demo-3d.gif`](../demo-3d.gif)：840 × 473、6.84 秒、25 FPS、171 帧。`orbit-knot.obj` 最终低多边形环结模型的真实鼠标拖动旋转。

旧版的 `demo-cards.gif`、`demo-overview.gif` 与三张 `thumb-*.gif` 已移除：侧栏的卡片切换、往返与缩放、文件总览合并为上面的一张 `demo-sidebar.gif`。

`hero.gif`、`demo-formats.gif` 与 `demo-3d.gif` 沿用 2026-12-25 的真实界面录屏。本次重录的 `demo-open.gif` 与 `demo-sidebar.gif` 由真实的 macOS 桌面录屏（3840 × 2160、60 fps、H.264，含系统真实光标）重采样为 25 FPS 后直接合成；没有逐帧拼装界面，也没有叠加说明条。侧栏整窗录制前通过界面按钮收起左侧栏，因此不会出现工作区、最近会话或会话列表；右侧路径栏在缩放前用白底遮挡文字，画面中只保留演示会话的会话内容与右侧预览。录屏演示会话为「深空图鉴预览示例检查」，七个示例文件放在 `.local/preview-gallery/`，不提交到仓库。主视觉仍以 25 FPS 输出，1200 × 832 排版源等比输出为 1080 × 749。

README 面向 GitHub 的 Markdown 渲染：只用 GitHub 允许的静态 HTML 标签（`p align`、`img width`、`sub`、`kbd`、`br`）做居中、图片宽度和小字说明，**不使用 `table` 或卡片网格**，也不使用脚本或内联样式。安装方式用加粗小标题加独立代码块；演示说明、会话顺序与安全边界都用普通段落；支持文件与更多文档用列表；功能演示中的 GIF 全部单张全宽（`width="100%"`），侧栏不再拆成三列，3D 演示也不缩小。网页版在 [`docs/index.html`](../../docs/index.html)，是带自定义 CSS、内嵌轻量动图的自包含页面；DSH 侧栏预览 README 时仍会把原始 HTML 显示成文字，这是预期取舍，不再为侧栏预览降级 GitHub README。

## 示例照片来源

- 南极光：[NASA, *Aurora Australis From ISS*](https://commons.wikimedia.org/wiki/File:Aurora_Australis_From_ISS.JPG)，公有领域。
- 宇宙悬崖：[NASA / ESA / CSA / STScI, *NASA’s Webb Reveals Cosmic Cliffs, Glittering Landscape of Star Birth*](https://commons.wikimedia.org/wiki/File:NASA%E2%80%99s_Webb_Reveals_Cosmic_Cliffs,_Glittering_Landscape_of_Star_Birth.jpg)，Wikimedia Commons 标注为公有领域。
- 创生之柱：[NASA / ESA / CSA / STScI, *Pillars of Creation (NIRCam Image)*](https://commons.wikimedia.org/wiki/File:Pillars_of_Creation_%28NIRCam_Image%29.jpg)，Wikimedia Commons 标注为公有领域。
