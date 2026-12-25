# DSH 文件预览 · 接手说明

2026-12-24　｜　稳定基线 v0.1.33　｜　插件 `@yfwu2020/dsh-file-preview`

**接手第一步**　先在重启后的 DSH 中复测图片缩放和侧栏卡片切换。用户已确认前一阶段图片选中闪烁消失、卡顿暂时消失。最新两项图片交互已通过模拟测试，尚未收到用户对真机效果的确认。当前没有待开发的新功能。

**本轮改动（未发版）**　图片滚轮缩放改为平台修饰键：Mac 用 `⌘`（Command），Windows（及其他平台）用 `Ctrl`；普通滚轮不再缩放，只保留原生滚动或翻页。全屏 `bindPhotoZoom`、侧栏共享预览 `imageTools` 和插件自带侧栏预览均已覆盖，`viewer.js` 提示会按平台显示修饰键。

## 项目在哪里

- 源码目录为 `/Users/yfwu2025/Desktop/Code/DSH/Plugins/dsh-file-preview`。先读本文件和同目录的 `README.md`。旧 HTML 原型和本地预览服务不参与插件运行。
- DSH 桌面版安装目录 `~/.dsh/profiles/desktop/node_modules/@yfwu2020/dsh-file-preview` 在这台机器上是指向源码目录的符号链接。构建会更新安装目录的文件，正在运行的进程仍可能保留旧版。未替用户重启 DSH。
- 已初始化 Git 并连接 `https://github.com/yfwu2020/dsh-file-preview`。`v0.1.33` 已发布为 GitHub Release 与 npm 包 `@yfwu2020/dsh-file-preview@0.1.33`，发布由 `.github/workflows/publish.yml` 通过 npm Trusted Publishing（OIDC）完成。旧版本（包括 `@yfwu2020/dsh-file-preview@0.1.32` 和旧包名历史 `.tgz`）保留为回滚基线，`.tgz` 已被 `.gitignore` 忽略；后续发版用新版本号。

## 已确定的产品行为

目标是在当前会话里按画面和出现顺序快速找回文件，减少开标签、查目录和上翻聊天。范围包括输入、成功的工具读写记录和输出。仅索引已加载的会话记录，可主动加载更早记录。同轮相同路径的过程文件和输出会合并。路径读取反映当前内容，会话副本可能更旧。用户明确排除了历史版本管理和多文件并排比较。

| 使用场景 | 预期行为 |
|---|---|
| 会话中打开 | 鼠标指向附件、文件链接、交付卡片或成功的读写步骤路径，按空格原位展开。输入框、输入法和组合快捷键不受影响。再按空格、Esc 或点击空白处退出。 |
| 全屏左侧缩略图 | 悬停仅沿 Z 轴轻抬，停留约 650 ms 显示详情。放大表示当前文件。点击、按下拖选或方向键切换。滚轮只滚动缩略图列表，列表较短时不滚动。 |
| 全屏主画面 | 空白处滚轮翻文件，文档内滚动内容，图片上按住 ⌘/Ctrl 滚轮缩放，普通滚轮不缩放；模型上滚轮缩放、拖动旋转。保留毛玻璃和明暗主题跟随。 |
| 图片边界 | 大图在初始适应窗口的矩形内放大，边缘留白不变。小图先居中等比扩大，达到适配边界后在框内放大。普通滚轮不缩放，按住 ⌘（Mac）或 Ctrl（Windows）再滚轮才缩放。可拖动平移，双击复位。 |
| 侧栏图片 | 隐藏横向滚动条。打开时不显示缩放条，悬停底部中央或用键盘聚焦才显示。图片上需按住 ⌘/Ctrl 再滚轮才缩放，普通滚轮不缩放。缩放条与上方卡片入口独立。 |
| 侧栏快切 | 底部封面与上方卡片同步开合。悬停抽出，邻卡轻微响应，层级固定。移开恢复，单击替换当前文件。⌘/Ctrl 点击、上拉或右键可在新标签打开。左上双向箭头或反引号键来回切换最近两份文件。 |
| 文件总览 | 点击底部封面，按轮次、来源、类型或日期分组。带路径文件从总览、全屏和会话直接打开都沿用 DSH 原生侧栏。仅有附件 ID 时在插件内看副本，不落盘。 |

## 最容易回归的地方

1. **选中瞬间闪烁。** 对同一窗格、资源和版本已就绪的预览，保留原图、文档节点、iframe 或画布。不要先移除画面再重新加载。确认时并行检查文件与收卡，避免闪回旧图。不同窗格、不同版本不能复用。HTML 接续需要宿主支持 `moveBefore`。
2. **快速掠过卡片掉帧。** 保留每帧合并、首屏限量读取、延迟重型渲染和取消过期任务。全屏等新内容就绪后直接换帧，侧栏仅让新内容连同背景短暂渐入。不要统一改成长交叠。
3. **入口和回退。** 图片、Markdown、代码失败时在当前标签回退到原生查看器。有纯文本选项时仍隐藏重复菜单，其他第三方查看器存在时保留选择。普通 HTML、PDF 直接打开优先原生。路径栏的查看器菜单和左上角双向箭头是两个独立控件。
4. **资源与安全。** 侧栏悬停网页不运行作者脚本。确认后在隔离环境启动。仅解析文档当前目录及子目录的受限资源，不自动联网。动态请求和模块依赖树不保证可用。PDF.js 按需加载，主要用于阅读。3D 支持静态 STL、OBJ 和部分 GLB，详细限制见 README。

## 改动从哪里入手

| 模块 | 源文件，均相对项目目录 |
|---|---|
| 宿主注册、会话文件与打开路径 | `src/client.js`、`src/session.js`、`src/navigation.js`、`src/recovery.js` |
| 全屏、原位动画、主题 | `src/viewer.js`、`src/origin.js`、`src/preview.css`、`src/theme.js`、`src/theme.css` |
| 图片缩放和裁切 | `src/image-fit.js` 的 `bindPhotoZoom`、`src/preview.css` 的 `.photo-zoom`、`src/shared-preview.js` 的 `imageTools` |
| 侧栏卡片、缩放条和分组 | `src/sidebar.js`、`src/fan.js`、`src/sidebar.css` 的 `#scale`、`src/shared-preview.css` |
| 选中后复用、回退及菜单 | `src/stage.js`、`src/handoff.js`、`src/promotion.js`、`src/shared-preview.js`、`src/picture-viewer.js` |
| 内容和专用渲染 | `src/content.js`、`src/render-text.js`、`src/quick-source.js`、`src/sidebar-code.js`、`src/resources.js`、`src/interactive-html.js`、`src/fit-html.js`、`src/pdf.js`、`src/model.js` |

## 开发与复测

本机 Node.js 24.12.0。插件按 DeepSeek Harness 0.3.0-rc.4 客户端接口开发。改动写在 `src/`，不要手改打包文件。已有依赖可直接执行检查，新环境先运行 `npm ci --legacy-peer-deps`。

```sh
cd "/Users/yfwu2025/Desktop/Code/DSH/Plugins/dsh-file-preview"
npm run check
```

检查会先构建，再执行 `tests/preview.test.mjs` 与 `tests/model.test.mjs`。v0.1.33 检查结果为 121 项通过、0 失败。本机的 `.local/` 存有临时测试页和日志，不随包分发。发版时同步更新 package.json、package-lock.json 和 README.md，再执行 `npm run check` 和 `npm pack --ignore-scripts`；npm 发布由 `.github/workflows/publish.yml` 在推送 `v*` 标签时通过 OIDC 自动完成，`workflow_dispatch` 可用于手动运行或在版本已发布时跳过发布。

**真机验收顺序**

- 打开侧栏图片，鼠标停在图中央。确认普通滚轮不缩放；按住 ⌘（Mac）或 Ctrl（Windows）再滚轮可放大，且以指针为锚点。确认缩放条初始隐藏，移入后出现，点加号再移开会消失。放大后可横向拖动，底部无横向滚动条。
- 分别用横图、竖图、小图按空格预览，确认普通滚轮不缩放；按住平台修饰键滚轮缩放后连续放大并调整窗口。检查画布边界、留白、拖动和双击复位，移到边缘空白处滚轮应翻文件。
- 快速扫过图片、代码、Markdown，点选后看收卡是否完整，有无闪白、闪回或高亮延迟。用双向箭头切回。浏览器模拟验证不能替代真实触控板和 DSH 性能测试。
- 用带本地资源的 HTML、长 PDF、3D 模型和失效路径检查接续、回退与主题切换。若出现问题，先记录入口、文件类型、窗口大小和复现步骤，再针对对应模块修改。
