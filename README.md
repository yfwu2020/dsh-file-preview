<p>
  <strong>● DSH 文件预览</strong>
  &nbsp;&nbsp;
  <a href="#安装">安装</a> · <a href="#功能演示">功能演示</a> · <a href="#支持的文件">支持的文件</a> · <a href="#安全与边界">安全与边界</a>
  &nbsp;&nbsp;
  <a href="https://yfwu2020.github.io/dsh-file-preview/"><strong>网页版 ↗</strong></a>
</p>

<sub>DEEPSEEK HARNESS PLUGIN · V0.1.34</sub>

# DSH 文件预览

**按会话顺序找回、预览和切换文件。**

在对话里的文件上按 <kbd>Space</kbd> 打开预览；也可以从侧栏或全屏预览继续浏览。

[**查看功能演示**](#功能演示) &nbsp;&nbsp; [静态预览](./assets/readme/hero.webp)

<p><a href="./assets/readme/hero.webp"><img src="./assets/readme/hero.gif" alt="演示：依次查看图片、Markdown、代码、网页和 3D 模型。" width="100%"></a></p>

<p><sub>v0.1.34 · DeepSeek Harness 0.3.0-rc.4 · <a href="./LICENSE">MIT License</a> · <a href="https://yfwu2020.github.io/dsh-file-preview/">网页版 README</a></sub></p>

<sub>INSTALL</sub>

## 安装

**01 · DSH 插件管理** — 在 DSH 的插件管理中安装 npm 包：

```text
@yfwu2020/dsh-file-preview@0.1.34
```

**02 · DSH 命令行** — 安装到指定的 profile：

```sh
dsh plugin --profile <profile> add @yfwu2020/dsh-file-preview@0.1.34
```

**03 · npm** — 直接通过 npm 安装：

```sh
npm install @yfwu2020/dsh-file-preview@0.1.34
```

`npm install` 只装到当前项目，不会自动加入 DSH；在 DSH 中使用请用插件管理或 `dsh plugin`。

离线安装：从 [v0.1.34 Release](https://github.com/yfwu2020/dsh-file-preview/releases/tag/v0.1.34) 下载 tgz，在 DSH 的本地插件安装入口选择。安装后把鼠标移到文件上按 <kbd>Space</kbd> 即可预览，也可以从新标签页选择「文件预览」。

<sub>DEMOS · 25 FPS</sub>

## 功能演示

真实界面录屏，25 FPS，原速循环。

### 01 从会话到全屏

<p><img src="./assets/readme/demo-open.gif" alt="演示：按 Space 打开全屏预览，依次浏览图片、Markdown、代码、交互网页和 3D 模型，最后按 Esc 返回会话。" width="100%"></p>

**会话里直接打开** — 把鼠标移到附件、文件卡片或文件链接上，按 <kbd>Space</kbd> 原位展开。再按 <kbd>Space</kbd>、<kbd>Esc</kbd> 或点击画面外退出。输入框、输入法组合和带修饰键的空格不受影响。

**全屏连续浏览** — 左侧缩略图按出现顺序排列；点击、拖动或方向键切换，滚轮翻页。内容可直接滚动；图片上按住 <kbd>⌘</kbd>（Mac）或 <kbd>Ctrl</kbd>（Windows）再滚轮缩放，拖动平移，双击复位，普通滚轮不缩放。

### 02 侧栏：切换、往返、缩放与总览

<p align="center">
  <a href="./assets/readme/demo-cards.gif"><img src="./assets/readme/demo-cards.gif" alt="演示：底部卡片扇形展开，滑过即可切换预览。" width="32%"></a>
  <a href="./assets/readme/demo-sidebar.gif"><img src="./assets/readme/demo-sidebar.gif" alt="演示：在最近两份文件之间往返，再放大图片并恢复适应窗口。" width="32%"></a>
  <a href="./assets/readme/demo-overview.gif"><img src="./assets/readme/demo-overview.gif" alt="演示：按轮次和类型查看文件，点选后直接预览。" width="32%"></a>
  <br>
  <sub>卡片切换 · 往返与缩放 · 文件总览</sub>
</p>

**卡片切换** — 在预览底部悬停展开卡片，滑过即可切换预览，单击选中；<kbd>⌘</kbd>/<kbd>Ctrl</kbd> 单击或右键可在新标签打开。

**往返与缩放** — 点击路径栏的双向箭头，或在预览区域按反引号键 <kbd>`</kbd>，在最近两份文件之间往返。图片支持 <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + 滚轮或底部缩放条；点击百分比恢复适应窗口。

**文件总览** — 点击底部叠卡按钮，或从新标签页选择「文件预览」。可按轮次、来源、类型或日期分组，直接点选文件。

**回到原生查看器** — 点击「在侧边栏打开」；有路径的文件沿用 DSH 原生标签、路径栏与文件树，没有路径的附件显示为「会话副本」。

### 03 全屏里的多格式

<p><img src="./assets/readme/demo-formats.gif" alt="演示：全屏预览图片、Markdown、代码、交互网页。" width="100%"></p>

<p align="center"><img src="./assets/readme/demo-3d.gif" alt="演示：拖动旋转 3D 模型。" width="66%"></p>

**3D 模型** — 可拖动旋转、滚轮缩放、双击复位。图片自动适应窗口；代码带语法高亮、行号和换行；网页在隔离沙箱中运行。

<sub>SUPPORTED FILES</sub>

## 支持的文件

- **图片 / 音视频**：图片可缩放、平移，双击复位；常见音视频按浏览器能力播放。
- **Markdown**：渲染常见排版、表格和代码块；支持本地图片和链接，不执行原始 HTML 或 MDX。
- **代码 / 文本**：语法高亮、行号、换行和复制；未识别时按等宽纯文本显示。
- **表格**：CSV、TSV，最多 1000 行 × 80 列。
- **网页**：全屏在隔离沙箱中运行脚本，支持 Canvas 和 WebGL；侧栏悬停不执行，确认后启动。
- **PDF**：本地渲染，最多前 5000 页；不支持选择文字、批注和密码输入。
- **3D 模型**：支持二进制/ASCII STL、OBJ 和 GLB 2.0；可旋转、缩放、双击复位。
- **其他**：工作区文件可交给 DSH 打开；仅有附件的文件可在全屏中下载。

<sub>CONVERSATION ORDER</sub>

## 会话顺序，不猜目录

插件只读取当前会话里的文件：附件、文件链接、交付文件和成功的读写记录。同一轮里的同一个文件只显示一次；按路径读取显示当前内容，不保存历史版本，也不做并排比较。不扫描工作目录，不启动独立服务。

更早的记录未加载时，点击缩略图计数旁的 `↑` 继续读取。原文件不可用但会话里还有可读附件时，侧栏显示「会话副本」，不会写回磁盘。工作区的图片、Markdown 和常用代码默认用「文件预览」；读取或渲染失败时切到 DSH 内置查看器。通过会话打开 HTML 或 PDF 时，优先用内置查看器。

界面跟随 DSH 的明暗主题；开启「减少动态效果」或「降低透明度」时会简化动画。

<sub>SAFETY &amp; LIMITS</sub>

## 安全与边界

**网页资源受限** — 只加载当前文档目录及子目录里的本地 JS、CSS、图片和字体：最多 48 个资源、16 MiB、3 个并发。不访问外网、父目录或绝对路径，不处理模块依赖、动态 `fetch` 或 CSS `@import`。侧栏悬停时不执行脚本，确认后才在隔离环境运行。

**按需读取** — 普通文本和代码最多展示 2 MiB；侧栏悬停时先读取开头 16 KiB 并按视口渲染。切换或关闭预览时释放页面、模型等资源。

**3D 与 PDF 上限** — 3D 文件最多 64 MiB、100 万个三角面，需要 WebGL 2；只显示静态几何，不读取贴图、不联网，不支持骨骼、Draco 或 Meshopt。后台解析不可用时只处理 4 MiB 以内的文件；PDF 最多预览前 5000 页，首次打开才加载 PDF.js。

**回退** — HTML 属性事件和脚本执行顺序可能与浏览器直接打开时不同；宿主权限、已移动文件、浏览器解码器和 `moveBefore` 支持也会影响功能。无法预览时，工作区文件可交给 DSH 原生查看器，附件可从全屏预览下载。

<sub>MORE</sub>

## 更多文档

- [完整行为与边界](./docs/behavior.md)：全部交互、原生查看器回退、格式限制与安全边界。
- [开发与验证](./docs/development.md)：Node.js 24 构建、测试、源码入口与发布注意事项。
- [MIT License](./LICENSE)：开源许可与再使用说明。

<p align="center"><sub>DSH 文件预览 · v0.1.34 · DeepSeek Harness 0.3.0-rc.4 · <a href="./LICENSE">MIT</a></sub></p>
