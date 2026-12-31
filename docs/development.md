# 开发与验证

本页面向修改源码或发布版本的人；安装和使用请看 [README](../README.md)。

## 环境与命令

使用 Node.js 24。在项目目录执行：

```sh
npm ci --legacy-peer-deps
npm run check
npm pack --ignore-scripts
```

`npm run check` 会先构建，再运行 `tests/*.test.mjs` 中的全部测试。构建产物在 `lib/`，不要手改；`src/` 是源码入口。推送 `v*` 标签时，`.github/workflows/publish.yml` 会执行同样的检查，并通过 npm Trusted Publishing 发布尚未发布的版本；也支持手动触发。

## 源码入口

- [`src/client.js`](../src/client.js)：注册客户端、快捷键和侧边栏槽位。
- [`src/session.js`](../src/session.js)：按会话收集文件；[`src/navigation.js`](../src/navigation.js)、[`src/recovery.js`](../src/recovery.js) 处理打开路径与恢复。
- [`src/content.js`](../src/content.js)、[`src/render-text.js`](../src/render-text.js)、[`src/quick-source.js`](../src/quick-source.js)、[`src/sidebar-code.js`](../src/sidebar-code.js)：读取与渲染内容。
- [`src/viewer.js`](../src/viewer.js)、[`src/origin.js`](../src/origin.js)：全屏预览与原位展开；[`src/theme.js`](../src/theme.js) 和样式文件负责主题。
- [`src/mark-gestures.js`](../src/mark-gestures.js) 处理 Option 手势和网页内的第一笔。网页只传递指针事件和少数编辑操作，不能请求写入剪贴板、附件或文件。[`src/mark-viewport.js`](../src/mark-viewport.js) 对齐当前可见范围，[`src/mark-drawing.js`](../src/mark-drawing.js) 处理工具、笔迹、选区和撤销记录，[`src/mark-ui.js`](../src/mark-ui.js) 提供按钮与图标。
- [`src/mark-ink.js`](../src/mark-ink.js) 负责曲线平滑和笔迹绘制。[`src/mark-recognize.js`](../src/mark-recognize.js) 处理闭合图形识别和修正动效。[`src/mark-crops.js`](../src/mark-crops.js) 管理截图命中、多选和草稿接收记录。[`src/mark-motion.js`](../src/mark-motion.js) 提供阻尼动效，[`src/mark-toolbar.js`](../src/mark-toolbar.js) 负责工具条的展开和悬停反馈，[`src/mark-mixer.js`](../src/mark-mixer.js) 处理原位调笔，[`src/mark-pull.js`](../src/mark-pull.js) 处理缩略图拖动和回弹。笔迹和选区使用底图像素坐标，动效使用面板内的显示坐标，导出时只合成底图和笔迹。
- [`src/mark.js`](../src/mark.js)、[`src/mark-capture.js`](../src/mark-capture.js)、[`src/mark-attachment.js`](../src/mark-attachment.js) 和 [`src/mark.css`](../src/mark.css) 负责共享标记编辑器、底图生成、PNG 合成与会话草稿附件。升级 DSH 时需核对编辑器选择器和附件接收行为，确认拒收不会退出标记或误投其他会话。
- [`src/sidebar.js`](../src/sidebar.js)、[`src/fan.js`](../src/fan.js)：侧栏卡片运动、命中与文件总览。
- [`src/shared-preview.js`](../src/shared-preview.js)、[`src/promotion.js`](../src/promotion.js)、[`src/stage.js`](../src/stage.js)、[`src/handoff.js`](../src/handoff.js)：侧栏渲染器、窗格交接、回退与菜单。
- [`src/html-snapshot.js`](../src/html-snapshot.js) 在副本中还原网页视口。交互网页通过一次性的 MessageChannel 返回 ImageBitmap，静态预览只读取插件自己的无脚本 srcdoc。验证时分别检查全屏、侧栏直开、卡片确认和附件，核对原 iframe、滚动位置、表单值和缩放后的画面。
- [`src/resources.js`](../src/resources.js)、[`src/interactive-html.js`](../src/interactive-html.js)、[`src/fit-html.js`](../src/fit-html.js)、[`src/native-html.js`](../src/native-html.js)：受限本地资源、HTML 沙箱与宽度适配。
- [`src/pdf.js`](../src/pdf.js)、[`src/model.js`](../src/model.js)、[`src/model-data.js`](../src/model-data.js)、[`src/picture-viewer.js`](../src/picture-viewer.js)：PDF、3D 与图片查看器。
- [`src/index.js`](../src/index.js)：宿主入口。

## 验证范围

测试在 jsdom 中加载编译产物，以模拟会话服务、React 槽位和画布检查行为。真实 DSH 仍需核验插件加载、不同文件权限、网页及 PDF 渲染、3D 显示、触控板手感和窗口缩放。

发布新版本时，同步更新 `package.json`、`package-lock.json`、`README.md` 与 `docs/index.html` 中的版本号、安装命令和 Release 链接，再执行 `npm run check`。
