# Anyvia Brand01 评审 demo

这是独立的界面色对照入口。2026-10-22 owner 已确认候选并授权正式采用；正式产品从 `docs/brand/ui-palette.json` 生成公共颜色，而不是导入此 demo 的样式。“当前”冻结为升级前对照，“候选”保留批准方案。

```sh
pnpm build:brand-demo
node scripts/serve-brand-demo.mjs
```

在仓库根目录运行，使用项目 Node / pnpm 版本。服务只绑定 `127.0.0.1`，终端打印实际随机端口 URL；访问 `/demo/demo.html`。当前会话 URL 也记录在 `artifacts/brand01-ui-20261022/demo-server.json`，进程结束后端口不保证可用。`pnpm demo:brand` 可完成构建并启动本地预览。

构建产物 `artifacts/brand01-ui-20261022/demo/demo.html` 自包含脚本、样式与标志，可直接打开。file:// 下官网页为明确标注的离线结构示例；通过本地服务打开才能预览真实 `anyvia-site/` 页面。服务不包含网关，不读取真实资料，也不发布到外网。

界面顶部可切换“当前 / 候选”和“浅 / 深”。四个场景：工作区、真实官网、组件与表单、图标校样。工作区与表单数据为合成示例，动作不调用真实 Agent 或保存配置；导航、展开、输入与按钮交互状态可检查。

```sh
pnpm exec tsc -p design-demos/2026-10-22-brand01/tsconfig.json --noEmit
node scripts/check-brand-demo.mjs
```

运行检查前启动预览服务。检查读取服务器回执，产生 `demo-checks.json` 与浅/深、当前/候选各场景截图。细节见 [配色规范草案](../../docs/brand/ui-color-proposal.md)、[品牌盘点](../../docs/brand/brand01-inventory.md)及[实施记录](../../docs/implementation/2026-10-22-brand01-ui.md)。本地浏览器验证不代表签名、安装、真机或商店验收。
