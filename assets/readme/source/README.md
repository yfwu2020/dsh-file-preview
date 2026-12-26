# README 视觉素材源文件

- [`hero-layout.svg`](./hero-layout.svg)：深色排版底图，使用纯 SVG 保存标题、标签和预览窗边框。
- [`screens/`](./screens)：2026-12-25 在 DeepSeek Harness 桌面版中，从「深空图鉴」只读示例会话得到的真实全屏截图。截图只包含插件界面与示例素材，不含个人路径；`07-orbit-knot.jpg` 已更新为最终低多边形模型的真实录屏帧。
- [`hero.webp`](../hero.webp)：静态回退图，采用南极光示例帧。
- [`hero.gif`](../hero.gif)：1080 × 749、4.60 秒、25 FPS 的循环主视觉，依次展示南极光、宇宙悬崖、深空观测手记、交互式 HTML 网页与 3D 环结模型；每个状态停留 0.8 秒，以 0.12 秒交叉淡入切换。
- [`demo-open.gif`](../demo-open.gif)：840 × 473、19.84 秒、25 FPS、496 帧。在会话中悬停 `aurora-australis.jpg` 按 Space 全屏展开；依次浏览南极光、宇宙悬崖、创生之柱与深空观测手记，滚动查看 `render-orbit.js` 和带动态星空的 `deep-field.html`，再拖动旋转 `orbit-knot.obj`，最后按 Esc 回到会话。
- [`demo-cards.gif`](../demo-cards.gif)：480 × 602、8.84 秒、25 FPS、221 帧。完整右侧面板内，侧栏卡片扇形展开；真实指针沿扇形滑过，背景预览依次切到深空观测手记、创生之柱与宇宙悬崖，再回到创生之柱并单击该卡片，扇形收拢后停在竖图。
- [`demo-sidebar.gif`](../demo-sidebar.gif)：480 × 602、11.56 秒、25 FPS、289 帧。完整右侧面板内，最近两份文件往返、避开叠卡热区连续点击缩放条 `+`（40% → 48% → 58% → 70%）并点击百分比恢复到适应窗口（40%）。
- [`demo-overview.gif`](../demo-overview.gif)：480 × 602、9.20 秒、25 FPS、230 帧。完整右侧面板内，文件总览先按轮次展示七个文件，展开分组下拉并选择「按类型」，再点选 `cosmic-cliffs.jpg` 缩略图显示宇宙悬崖宽图。
- [`demo-formats.gif`](../demo-formats.gif)：840 × 473、11.04 秒、25 FPS、276 帧。全屏依次浏览南极光、宇宙悬崖、创生之柱、深空观测手记、`render-orbit.js` 与 `deep-field.html`。
- [`demo-3d.gif`](../demo-3d.gif)：840 × 473、6.84 秒、25 FPS、171 帧。`orbit-knot.obj` 最终低多边形环结模型的真实鼠标拖动旋转。
- [`thumb-cards.gif`](../thumb-cards.gif)、[`thumb-sidebar.gif`](../thumb-sidebar.gif)、[`thumb-overview.gif`](../thumb-overview.gif)：210 × 263、25 FPS，时长分别与上方对应的完整版相同（8.84 / 11.56 / 9.20 秒）。由完整版等比缩小，未裁切内容；当前 README 使用完整版 GIF，缩略图留给 v0.1.34 之前的历史版本与备用。

功能演示 GIF 均由真实的 macOS 桌面录屏（3840 × 2160、30 fps、H.264，含系统真实光标）重采样为 25 FPS 后直接合成；没有逐帧拼装界面，也没有叠加底部说明条。侧栏三段统一裁切**完整的右侧预览面板**（原始录屏 `x=2224..3840, y=132..2160`，即 808 × 1014 CSS 像素），只去除顶部标签栏与机器路径栏、左侧会话列表，保留完整面板宽度与对称留白，让分组下拉菜单、全部七张卡片、最右侧文件和缩放后的图片都不再被裁掉。打开流程与全屏段落保留整窗的 16:9 画面，只含「深空图鉴」演示会话。侧栏三段（卡片、往返缩放、总览）均由真实系统鼠标与键盘事件驱动的自动化脚本完成，指针移动与操作同步并直接录进画面；没有隐私路径。主视觉同样以 25 FPS 输出，1200 × 832 排版源等比输出为 1080 × 749，外缘统一为底图自身的深色以保持 GIF 差分透明正常工作。

README 面向 GitHub 的 Markdown 渲染：只用 GitHub 允许的静态 HTML 标签（`p align`、`img width`、`sub`、`kbd`、`br`）做居中、图片宽度和小字说明，**不使用 `table` 或卡片网格**，也不使用脚本或内联样式。安装方式用加粗小标题加独立代码块；演示说明、会话顺序与安全边界都用普通段落；支持文件与更多文档用列表；三张侧栏 GIF 放在同一段里，用三个 `width="32%"` 的行内图片并排（只保留空白换行作为间隔，不要再加 `&nbsp;`，否则会折到下一行），下方一行 `<sub>` 作为共同图注。网页版在 [`docs/index.html`](../../docs/index.html)，是带自定义 CSS、内嵌轻量动图的自包含页面；DSH 侧栏预览 README 时仍会把原始 HTML 显示成文字，这是预期取舍，不再为侧栏预览降级 GitHub README。

## 示例照片来源

- 南极光：[NASA, *Aurora Australis From ISS*](https://commons.wikimedia.org/wiki/File:Aurora_Australis_From_ISS.JPG)，公有领域。
- 宇宙悬崖：[NASA / ESA / CSA / STScI, *NASA’s Webb Reveals Cosmic Cliffs, Glittering Landscape of Star Birth*](https://commons.wikimedia.org/wiki/File:NASA%E2%80%99s_Webb_Reveals_Cosmic_Cliffs,_Glittering_Landscape_of_Star_Birth.jpg)，Wikimedia Commons 标注为公有领域。
- 创生之柱：[NASA / ESA / CSA / STScI, *Pillars of Creation (NIRCam Image)*](https://commons.wikimedia.org/wiki/File:Pillars_of_Creation_%28NIRCam_Image%29.jpg)，Wikimedia Commons 标注为公有领域。
