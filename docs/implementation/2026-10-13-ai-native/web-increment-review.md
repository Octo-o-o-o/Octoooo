# Web 增量独立验收：RED

范围：当前未提交 Owner Focus/成果比较接入、Owner 路由以及 P1 Device/Tasks/Microphone。只读源代码；仅在 test-results 写独立验证夹具和证据。不评价九端交付是否完成，不把作者 23 项夹具结果称为真实 Gateway/Agent/ASR 验收。

## 阻塞 P2：固定版本比较随成果刷新与历史分页消失

位置：apps/web/src/owner/personal-artifacts.tsx:83；相关组件 apps/web/src/owner/personal-artifact-compare.tsx:8。

接入 key 包含 artifact.revision 和整页 version IDs；versions.length <= 1 时更直接卸载。选择 v1/v2 并读取两版正文后，同一成果得到新 revision 并点击成果重新读取，会清空两侧选择和正文。进入较早版本页也丢失比较，导致无法跨页选择旧版与新版。这与组件“新版到达不会替换这次比较”的固定阅读语义不符。

独立 Chromium 验证真实 PersonalArtifactsPage 和 PersonalWorkspaceProvider 接入，客户端为确定性夹具，PDF worker URL 被替换为未使用的空地址（测试只读取 text/markdown）。运行 node test-results/reviewer-compare.mjs：

```json
{"before":{"left":"v1","right":"v2","texts":["旧版：保持授权边界。","新版：先选择目标，再确认发送。"]},"after":{"left":"","right":"","texts":[]},"earlier":{"comparisons":0},"hiddenCleared":true}
```

修复建议：在相同成果和 workspace lifetime 内保留明确选中的不可变版本快照与正文，历史分页合并可选版本；不要仅去掉 key 后依赖当前页 versions.find，因为旧版本可能不在新页。切换成果、权限代际变化、隐藏/退出仍需清理。回归须挂真实 PersonalArtifactsPage，直接挂比较组件无法捕捉本问题。

## 其他核查

- PersonalFocus 通过前后 vault lifetime 核对、scope key、AbortController 和 ticket 避免跨空间迟到结果；Provider 对隐藏/失效清理。浏览器模拟 visibilitychange 独立验证真实成果页面清除。
- 比较正文先校验长度、SHA256、UTF-8，取消/卸载有代际守卫，未调用接受或派发接口；无发现自动派发/自动验收。
- Owner now 仅由 experience=focus 开启；已有 #o-、#d-、MCP consent 分派逻辑保留。路由为源代码核查，未跑完整 Owner 登录集成。
- P1 核查录音释放/迟到转写、独立目标草稿、请求 flight 防重、未知回执原 ID 重试以及离开 Now 音频组件卸载；本次未重跑作者全部 23 项浏览器夹具，也未测真实麦克风/ASR/设备权限撤销联调。

候选 SHA256：personal-focus.tsx 3CCCC59AC992C59A4DF72D4DDB747CB2B112600B7E9F26A42E8CF186EF0D7CE6；personal-artifact-compare.tsx D497276F2CC1A6AFE29CACF9C018AD6A747CD40067CC32D358FD16A4E9926694；personal-artifacts.tsx 448C3B382872A76FE7F0849047F4CAC9F1E6AA4495EA0979EF74E267C42C3CCD。
