# 项目结构、审计基线与覆盖口径

日期：2026-10-13（Asia/Shanghai）。对象：`C:\WorkSpace\Octoooo` 当前工作区，HEAD `578de7478fb8336ff016e688c6efff92e18f1372`。这是 Anyvia 主仓，原名 Octoooo；不把独立 Anyvia Assistant 仓库视为已审计对象。

## 当前实现与数据流

```mermaid
flowchart LR
  Native[macOS / Windows 桌面宿主] --> Owner[React Owner 管理面]
  Browser[设备 Web / PWA] --> SDK[Device SDK]
  Mobile[Apple / Android / HarmonyOS] --> HTTP[HTTP / WebSocket 入口]
  Owner --> HTTP
  SDK --> HTTP
  HTTP --> Auth[owner / source / device 身份与对象授权]
  Auth --> Service[Gateway 应用服务]
  Service --> DB[SQLite / 私有资料 / 同步状态]
  Service --> Connectors[显式登记的 Agent 与来源适配器]
  Contracts[protocol 合同与验证器] -.-> SDK
  Contracts -.-> HTTP
```

| 范围 | 实现权威 | 关键检查链路 |
| --- | --- | --- |
| 桌面端 | `surfaces/desktop/macos`、`surfaces/desktop/windows`、相关 `scripts` | 私有实例启动与身份核验、WebView 凭据注入、导航/网络边界、进程退出、状态持久化、安装包 |
| 后端 | `apps/gateway/src` | 传输入口、身份与配对、对象授权、Agent 副作用、同步、SQLite、私有数据、媒体与后台任务 |
| 管理后台 | `apps/web/src/owner` 与对应 Gateway owner API | OwnerClient、锁定/切空间/异步回执、附件预览、MCP consent、备份与管理授权 |
| Web 端 | `apps/web/src/device`、`shared`、`presentation`，`packages/client` | 配对与凭据绑定、WS/HTTP 同步、断网/撤权清理、媒体播放、轮询及离线资源；补查 `anyvia-site` |
| 移动端 | `surfaces/mobile/apple`、`android`、`harmonyos` | 凭据/TLS、同步与生命周期、推送、输入与媒体缓存、前后台资源管理；穿戴端按实际共享代码纳入 |
| 共享基础 | `protocol/src`、`protocol/docs/contracts`、`packages/connector-api` | wire 合同、设备与来源能力、实例绑定、回执及不确定结果 |

`src` 多为迁移 facade，不是另一份后端实现。`apps/web/legacy` 是显式回退候选，根 `web` 含兼容/生成资源；不以 legacy 已修复推断 React 已修复。`apps/web` 的 Owner 和 Device 是两个产品入口，但路径隔离本身不构成 Origin 隔离。桌面宿主内嵌 Owner，同时通过独立 Device 身份操作设备。

HTTP `/v1`/`/v2`/`/v3` 路由、WS 1.0/1.1 握手、1.2 同步资源 schema 和包版本必须分别理解。Source/Device 的能力声明不是授权。普通弱端回发与经明确 grant 的 Agent 控制是不同路径；不能将“代码中存在执行能力”直接认定为越权。

## 基线与盘点

开始时已有 7 个 tracked 文件修改，涉及官网、Windows 构建与桌面程序；另有官网资源、设计样例和 Windows 视觉/引导代码等 untracked 文件。本轮保留其原样，审计包含当前可见源码，而非只检查 HEAD。不得把本轮结果当作已签名安装制品的安全结论。

[`source-inventory.json`](source-inventory.json) 记录盘点时非忽略文件的相对路径、大小和 SHA-256，共 2,400 项。盘点使用 `rg --files`，覆盖 apps/packages/protocol/src/surfaces/scripts/web/anyvia-site/tests/firmware/deploy/.github，排除常见二进制媒体、压缩包、部分锁文件及 reparse point。它是候选追踪清单，不是“2,400 文件逐行审计完成”的证明；它也不是 Git 全量文件或发布制品 manifest。

| 目录 | 盘点项数 |
| --- | ---: |
| apps | 726 |
| surfaces | 470 |
| tests | 509 |
| protocol | 201 |
| firmware | 173 |
| src | 116 |
| scripts | 100 |
| web | 55 |
| anyvia-site | 22 |
| packages | 17 |
| .github | 9 |
| deploy | 2 |

全面梳理覆盖项目布局、入口、共享包、合同、平台工程、构建与测试职责；漏洞判断采用关键调用链深读和针对性反证。各端真正深读的范围、排除项和未验事项以 `raw/*-audit.md` 与 `raw/*-cross-review.md` 为准。历史方案、设计样例、第三方固件、所有测试/依赖并未逐行穷尽；本轮不声称无遗漏或完成全仓形式验证。

## 审计约束与证据等级

- 5 个初审 subagent 各负责一端；随后各由另一个 fresh、无作者聊天历史的 subagent 对实际源码和初稿进行交叉核验，共 10 个独立角色。
- 原稿保留，主审按触发条件、已有防护、真实影响和收益合并；不按投票、模型名称或发现数量判定。
- 静态成立、隔离夹具复现、真实运行/平台验收分别记录。没有运行数据的性能项写复杂度/资源增长依据，不虚构延迟或吞吐提升。
- 不读取 `.env`、真实凭据、数据库、录音或私有会话；不触发真实 Agent/远程机器/生产网关，不修改业务代码，不部署或发布。
- Windows 是当前审计宿主；macOS/iOS/watchOS/Android/HarmonyOS 的源码阅读不等于平台构建、模拟器或真机验收。
- 未做联网依赖漏洞数据库核验；锁定版本存在不等于存在可利用 CVE。历史 gate、签名和真机报告只用于理解边界，不能当作本次验证。

## 阅读入口

本轮先读了工作区 `AGENTS.md`、根 README、`SECURITY.md`、`CONTRIBUTING.md`、`docs/README.md`、`docs/architecture-development.md`、`docs/adr/0001-modular-foundation.md`、`docs/project-relationship.md`、`surfaces/README.md`，并核对根及各 workspace 包配置、主要传输/组合/客户端入口。其余具体实现由五路初审和五路复核按各自覆盖清单追踪。
