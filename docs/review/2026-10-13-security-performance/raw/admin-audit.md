# 管理后台安全与性能原始审计

日期：2026-10-13。审计者：独立子代理 audit_admin。基线 HEAD：`578de7478fb8336ff016e688c6efff92e18f1372`，已用 git rev-parse 核对。范围：`apps/web/src/owner`、`shared`、网关 owner 身份/授权/管理边界、MCP consent、备份恢复、附件渲染和桌面 bridge。

只读源码审计加一次纯内存合成 Office 投影验证；没有连接运行中的网关、云账户或设备，没有读取 .env、token、数据库、私有配置或真实文件内容，没有业务代码修改、部署、构建或全量门禁。唯一写入是本文档。已读取 C:/WorkSpace/AGENTS.md、README.md、docs/README.md，以及 review 技能入口与正文。`src/gateway.ts`、`src/backup.ts` 是 facade，已追踪 apps/gateway 实现。

本报告保留两个有具体代码依据的 P2 发现，其中 A-01 已安全复现输入/输出膨胀，A-02 是确定的事件循环同步全量 I/O 路径，未测真实耗时。没有证实未认证 Owner 越权、MCP 任意授权、任意活动文档执行或桌面 bridge 直接泄漏 Owner token。两项均待另一 fresh 只读会话独立复核，不能据此宣称整体 GREEN。

## A-01 / P2：XLSX 共享字符串展开不受预览输出预算约束

- 位置：`apps/web/src/owner/personal-artifacts-document.ts:42`、`:43`；结果限制位置 `apps/web/src/owner/personal-artifacts-document-client.ts:7`；跨线程传送位置 `apps/web/src/owner/personal-artifacts-document.worker.ts:2`。
- 触发：Owner 在成果页面主动预览包含重复 sharedStrings 引用的 XLSX。文件可以来自本人导入，或工作方产出经 Owner 收藏后预览。`personal-artifacts.tsx:59` 将已下载且 SHA-256 核对通过的字节交给 Office worker。摘要只能验证版本内容，不能限制内容算法开销。
- 原因：每个单元格将共享字符串全文拼入 `values`，再经 values.join、rows.join、result.join 汇总。源 XML 只有一个长字符串和很多短引用，输出却按引用次数完整重复。对于共享串长度 S、引用数量 C，输出空间/时间为 O(S×C)，而输入约为 O(S+C)。代码的 8 MiB expanded 限额只约束 ZIP 条目声明/实际解压字节，不约束这一步投影。到主线程 onmessage 才检查 text.length，完整文本此前已经分配并 structured-clone 传送。
- 安全复现：直接调用实际 officePreview，使用仓内测试 helper 构造 CRC 正确、不压缩、仅两条目的内存 ZIP，不写附件或文件，不启动服务。共享字符串 32,767 个字符，140 个单元格：输入 37,182 字节，输出 4,588,276 字符；280 个单元格：输入 41,382 字节，输出 9,176,636 字符，已经超出客户端 8 MiB 上限。只运行上述小样本，未尝试耗尽内存。
- 影响：小型不可信附件就能让预览 worker 构造远大于声明解压预算的文本。大量引用时可能导致显著内存压力、预览失败或浏览器进程受压；主线程在接收超大消息时还承担复制成本。未证明代码执行、凭据泄漏，也没有实测浏览器崩溃。
- 已有防护/反证：32 MiB 原文件、256 条目、2 MiB 单条目、8 MiB 解压、CRC、XML 指令/宏/路径检查均存在；worker 有 10 秒终止与页面取消；返回文本为 React `<pre>`，不会执行 HTML。它们有价值，但不能让分配量受 8 MiB 输出预算限制。10 秒时限是存活时间限制，不是内存上限。现有 `tests/personal-artifacts-document.test.ts` 覆盖压缩、实体、路径、公式缓存值，未覆盖共享串重复展开。
- 最小修复：在 worker 内维护累计输出字符/UTF-8 字节预算，在把每个值推入数组或拼接前计入共享字符串实际展开长度及分隔符，超限立即失败。对所有 Office 输出共用同一预算，避免只在主线程接收后检查。保留客户端二次验证。
- 验收：同样 280 引用 fixture 必须在构造/传送完整超限文本前拒绝；140 引用样本保持可用；多 sheet 累计超限也拒绝；现有公式不求值、宏/实体拒绝测试仍通过；浏览器验证取消后没有残留 worker。
- 现在价值：新增成果预览已有明确资源上限承诺，此处小输入即可越过预算，修复局部且能防正常大型共享字符串表引发异常，也覆盖恶意文档的可用性风险。

可重复的纯内存验证（PowerShell；不写文件）：

```powershell
@'
import {officePreview} from './apps/web/src/owner/personal-artifacts-document.ts';
import {officeZip} from './tests/helpers/artifact-documents.ts';
for(const cells of [140,280]) {
 const input=officeZip({
  'xl/sharedStrings.xml':'<sst><si><t>'+'x'.repeat(32767)+'</t></si></sst>',
  'xl/worksheets/sheet1.xml':'<worksheet><row>'+Array.from({length:cells},(_,i)=>'<c r="A'+(i+1)+'" t="s"><v>0</v></c>').join('')+'</row></worksheet>'
 },false);
 const output=await officePreview(input);
 console.log(JSON.stringify({cells,inputBytes:input.length,outputCharacters:output.length,exceeds8MiB:output.length>8*1024*1024}));
}
'@ | node --import tsx --input-type=module
```

## A-02 / P2：在线备份/恢复的完整同步校验阻塞网关事件循环

- 位置：`apps/gateway/src/backup-cloud/service.ts:62`（上传前完整 hash）、`:66`（下载后完整 hash 与 prepareRestore）；真正同步循环 `apps/gateway/src/private-fs.ts:1022`、`:1030`–`:1034`。其他同类路径：`backup-cloud/envelope.ts:17`、`:24`、`:43` 调用同步 verifyBackup；`apps/gateway/src/backup.ts:260`–`:289` 遍历 payload/附件、SQLite integrity_check、JSONL 校验。
- 触发：已配置备份的用户从 owner 备份页创建/继续备份或准备恢复，包及附件较大。配置 `backup-cloud/config.ts:15` 允许单包最大 1 GiB。`gateway/composition.ts:230` 在网关进程实例化服务；`service.ts:52` 的 Promise.resolve().then 调度 execute 没有创建 worker/子进程。
- 原因/复杂度：hashRegularFileNoFollow 用 64 KiB buffer 的 readSync + digest.update 循环读取整个 B 字节文件，在整个 O(B) 过程没有 await/yield/取消检查。固定 buffer 控制了内存，却没有限制单轮占用主事件循环的时间；1 GiB 包意味着约 16,384 次同步读取后才归还控制。同步 verifyBackup 还会遍历所有附件和数据库，整体为 O(包总字节+文件数+数据库完整性校验成本)。此处不是从函数有 async 关键字推断非阻塞。
- 影响：在完整校验期间同进程 HTTP、WS、计时器、撤权/暂停请求无法得到正常调度。大包/慢盘下表现为全节点短时停顿，而不只是备份页面等待。没有测量本机实盘延迟，不给出毫秒或断线率，不宣称必然达到某一超时阈值。
- 已有防护/反证：服务 single-flight、15 分钟任务 deadline、boundary guard、每 MiB 加解密 yieldIO、附件下载 yieldImmediate 都存在；它们控制并发并保护身份/数据完整性。它们不能覆盖 service 中完整同步 hash，以及 envelope 前后同步 verifyBackup。中止 timer 也要等同步函数返回才可运行。不能通过删除完整性验证来修复。
- 最小修复：先把在线调用的完整包 hash 改成异步分块读取并按块检查 signal/guard，保留 fd 文件身份与前后元数据比对；进一步把整个同步 verifyBackup/prepareRestore 放进受控 worker/独立维护进程，或提供等价的异步在线版本。不要将既有同步 CLI API 一概删掉，也不要把真实性校验降级为大小比较。
- 验收：在隔离测试目录用合成 128 MiB/512 MiB 文件或可控慢 I/O adapter，并行记录 heartbeat、只读请求延迟和取消延迟；校验不可产生与全文件读取总时长相同的事件循环连续空窗。篡改、路径替换、附件 hash 不符仍必须拒绝。运行隔离网关 fixture，不使用真实数据库/云凭据。本轮只提供此验收设计，未运行大文件 I/O 基准。
- 现在价值：备份和设备/审批共享网关，正常的大附件备份不应暂停整个节点的服务；这是当前在线链路的确定生命周期问题，不是泛泛建议异步化。最终实施宜归入后端跨端共享任务，避免管理后台与后端重复修复。

## 已核对与排除的候选

1. Owner 凭据：`owner/client.ts` 仅内存保存，origin 必须等于规范化 base，所有请求 redirect:error、cache:no-store；Owner API allowlist 和响应合同检查；401/403 与合同失败触发失效。下载逐块比对 generation，绑定变化中止 stream。未发现 URL 拼接把 Owner token 发往外部来源。
2. 服务端身份：`protocol-adapter.ts:271` 先 applyCors；owner 回调最终 `requireStaticToken:1224`，比较使用 security.ts 哈希后 timingSafeEqual。无 Origin 原生客户端仍需 Bearer，不因 originAllowed 对无 Origin 返回 true 就判为匿名绕过。HTTP、Fastify wildcard/hijack 最终回到同一 dispatcher。
3. personal owner 总入口：`personal-http.ts:81`–`:83` 先验证路由表和 context.owner，再分发个人数据/附件/MCP/备份等路由。子 handler 自身未重复 owner 的情况不能独立算漏鉴权。Owner 与设备鉴权不互换。
4. 设备权限编辑：identity-http owner 检查、role/scope 解析；manage-device 检查 binding_id/generation、revoked、父端约束、事务写入；提交后 invalidateDeviceSessions。未发现普通设备可修改自己授权的路径。
5. 个人写入边界：parsePersonalWriteBoundary 对 nodeId、epoch、generation、restrictionSequence 做严格字段/整数校验；已追 owner 保存入口与 vault assertOwnerWriteBoundary。MCP 决策另核请求原始边界、installation revision、expiry、状态和 owner credentialDigest。
6. MCP：register 只允许规范 HTTPS 或显式 loopback redirect，拒绝预置 code/error/state/iss；授权请求绑定精确 redirect/resource/S256 PKCE，owner consent 展示安装与回调并需主动确认；decide 不只相信 UI ack，核 pending/revision/expiry/identity；exchange 核 PKCE/redirect/resource/client，refresh 轮换与 replay 撤权。没有把“安装注册”误当成全库访问。公开 OAuth HTTP 的全套速率/代理边界未在本子审计深入复核。
7. 附件/预览：Owner HTTP 输出 octet-stream、attachment、nosniff、sandbox CSP；文本/HTML/SVG 都作为 React text；PDF 只渲染前四页到 bounded canvas，禁 XFA/注释、不启用脚本查看器，worker 超时；Office 无 DOM、宏、外链求值。grep 未找到 owner/shared 的 eval/new Function/dangerouslySetInnerHTML/innerHTML 赋值。不能由此声称依赖内部绝无漏洞。
8. 附件流：PersonalAttachments.download 双重并发限额 2、scope/revision、逐块哈希/GCM、代次/限制水位 guard、结束完整摘要，chunk 后 yield；页面全量预览限制 32 MiB，下载提供流式或小文件内存模式。没有将服务器整包无限 Buffer 归为本链路问题。
9. 备份恢复：先认证 GCM 再解封、固定 allowlist 路径、数量/字节上限、新私有目录、完整快照验证、restriction witness、账号绑定、恢复 quarantine；浏览器只准备副本，不能覆盖正在运行的数据目录。OAuth callback 从地址历史移除、state/PKCE/epoch 与凭据摘要校验，口令不进浏览器 storage，隐藏清除。未发现凭清单元数据直接恢复行动授权的路径。
10. 桌面 bridge：Windows Probe 后注入、exact owner 主框架、禁止 frame/new window、请求同源约束、权限 deny、下载只允许本源 blob；消息 exact shape/限定 preference key/长度，Owner token take-once；Mac nonPersistent/主框架+securityOrigin+path 核对和限定消息。两平台对远程 OAuth 导航的阻断会影响功能可用性，但不是本轮确立的安全/性能漏洞，未提升为发现。
11. workspace 生命周期：可见性改变清状态/中止；vault→spaces→vault 三步核同一寿命，限制水位变化 remount 子页面。8 秒 refresh 会取消上轮请求，慢网络下有饥饿疑点，尚无专项模拟，不列为成立问题。
12. encrypted-drafts：阅读了 origin/node/owner/profile 绑定、PBKDF2/AES-GCM、strict IDB 事务、generation、跨页面 lock epoch、quota、CAS/冲突分支和 disposal 路径；没有发现草稿自动转送的路径。未做真实浏览器加密存储运行验收。

## 覆盖和未验边界

深读关键链路：OwnerClient/main/OriginBoundary/endpoint/workspace；identity-http、owner-http、management-http、manage-device、personal-http、personal-routes 入口与 HTTP dispatcher；MCP 页面→owner handler→PersonalMcpIdentity→URL canonicalizer；附件页面/成果页面→附件 HTTP→PersonalAttachments.download 与取消/限额；Office/PDF/worker 全链路；备份页→owner-http→service→envelope→verifyBackup/hash helper；Windows/Mac OwnerPanel bridge。数据授权、连接、agent invocation 的 owner 总边界已扫描，但各 provider/native 执行栈不属于本子代理逐行深读结论。

本机已有未提交 website、Windows 桌面/installer/build 改动；没有覆盖/暂存/撤销。OwnerPanel.cs 的未提交 diff 仅样式/toolbar/DPI；bridge 关键实现与基线一致，但文中 Windows 行号以当前工作树为准。README、AGENTS 缺失检查没有读取凭据。完整状态清单由主代理统一记录。

未验：真实浏览器/三引擎、Windows/Mac 原生 bridge 实机、恢复切换、云 OAuth/云传输、WebAuthn 硬件、长稳及真实数据规模。没有运行现有测试套件，因此“现有保护”是源码反证，不是本轮测试通过。后台多数业务页只做边界/危险 sink/轮询扫描，不能宣称所有交互均已深入审完。下列文件清单明确区分深读、局部阅读/全域扫描与非逻辑资源。

### owner/shared 逐文件覆盖清单

| 文件 | 本轮程度 |
|---|---|
| `apps/web/src/owner/anyvia-mark.svg` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/client.ts` | 关键链路阅读 |
| `apps/web/src/owner/devices.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/feishu.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/main.tsx` | 关键链路阅读 |
| `apps/web/src/owner/management.tsx` | 关键链路阅读 |
| `apps/web/src/owner/onboarding.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/page-search.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-acp-invocation.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-artifact-bytes.ts` | 关键链路阅读 |
| `apps/web/src/owner/personal-artifact-device-grant.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-artifacts-document-client.ts` | 关键链路阅读 |
| `apps/web/src/owner/personal-artifacts-document.ts` | 关键链路阅读 |
| `apps/web/src/owner/personal-artifacts-document.worker.ts` | 关键链路阅读 |
| `apps/web/src/owner/personal-artifacts-pdf.ts` | 关键链路阅读 |
| `apps/web/src/owner/personal-artifacts.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/personal-artifacts.tsx` | 关键链路阅读 |
| `apps/web/src/owner/personal-attachments.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/personal-attachments.tsx` | 关键片段阅读及全域边界/sink扫描 |
| `apps/web/src/owner/personal-attention-review.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-attention.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-backup.tsx` | 关键链路阅读 |
| `apps/web/src/owner/personal-candidate-owner.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-cases.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-claude-invocation.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-connections.tsx` | 关键片段阅读及全域边界/sink扫描 |
| `apps/web/src/owner/personal-data-owner.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/personal-data-owner.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-device-access.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-device-input.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-device-media.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-export.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-followups.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-history.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/personal-history.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-human.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/personal-human.tsx` | 关键片段阅读及全域边界/sink扫描 |
| `apps/web/src/owner/personal-import.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-key-rotation.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/personal-key-rotation.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-local-unlock.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-maintenance.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-mandate-responses.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-mandates.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/personal-mandates.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-mcp.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/personal-mcp.tsx` | 关键链路阅读 |
| `apps/web/src/owner/personal-media-disclosure.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-native-status.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-node-entry.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-obligations.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-onboarding.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-openclaw-invocation.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-opencode-invocation.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-product-connections.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-record-drafts.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/personal-record-drafts.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-saydo-business.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-saydo-connection.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-saydo-events.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/personal-workspace.tsx` | 关键链路阅读 |
| `apps/web/src/owner/personal.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/personal.tsx` | 关键片段阅读及全域边界/sink扫描 |
| `apps/web/src/owner/product-menu.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/product-navigation.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/product-owner.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/records.tsx` | 关键链路阅读 |
| `apps/web/src/owner/responses.ts` | 关键片段阅读及全域边界/sink扫描 |
| `apps/web/src/owner/speech.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/studio.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/workspace-connections.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/workspace-pending.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/owner/workspace-records.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/owner/workspace-records.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/shared/activity.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/shared/consumption.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/shared/desktop.ts` | 关键链路阅读 |
| `apps/web/src/shared/device-identity.ts` | 关键片段阅读及全域边界/sink扫描 |
| `apps/web/src/shared/dialog.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/shared/encrypted-drafts.ts` | 关键链路阅读 |
| `apps/web/src/shared/endpoint.ts` | 关键链路阅读 |
| `apps/web/src/shared/i18n.ts` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/shared/messages.zh-CN.ts` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/shared/microphone.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/shared/navigation.tsx` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/shared/origin.tsx` | 关键链路阅读 |
| `apps/web/src/shared/pcm.ts` | 目录清点及全域边界/sink/生命周期扫描；未逐行深读 |
| `apps/web/src/shared/preferences.ts` | 关键片段阅读及全域边界/sink扫描 |
| `apps/web/src/shared/shell.css` | 目录清点；非逻辑资源，未做视觉验收 |
| `apps/web/src/shared/shell.tsx` | 关键片段阅读及全域边界/sink扫描 |
| `apps/web/src/shared/theme.css` | 目录清点；非逻辑资源，未做视觉验收 |

### 网关与桌面支撑文件

关键阅读：

- `apps/gateway/src/gateway/{protocol-adapter,origin,fastify-http,http-routes,identity-http,owner-http,management-http,personal-http,personal-attachment-http,personal-mcp-owner-http,personal-human-http,personal-webauthn-http,personal-write-boundary-http,static,composition}.ts`。protocol-adapter/composition 为相关方法片段，不是全文逐行。
- `apps/gateway/src/adapters/sqlite/personal-mcp-identity.ts`、`personal-attachments.ts`（下载/并发/guard/取消重点）、`personal-vault.ts`（records 和 owner boundary 相关片段）。
- `apps/gateway/src/backup-cloud/{owner-http,service,envelope,oauth,config}.ts`；`apps/gateway/src/backup.ts`（verifyBackup/prepareRestore相关）；`apps/gateway/src/private-fs.ts`（hash helper）。
- `apps/gateway/src/modules/shared/mcp-oauth-url.ts`、`modules/identity/application/manage-device.ts`、`security.ts`。
- `surfaces/desktop/windows/Anyvia/OwnerPanel.cs`、`surfaces/desktop/macos/OwnerPanel.swift`；`shared/desktop.ts`。
- `tests/personal-artifacts-document.test.ts`、`tests/helpers/artifact-documents.ts` 为已有保护/复现辅助阅读，没有运行 suite。

其它 gateway owner handler 用 owner 调用及总路由归属扫描覆盖；更下层 data/mandate/native/source 业务语义由其它分工或后续复核承担，不宣称本报告已完整验证。

### 原始结果状态

- A-01：成立候选，实际函数合成输入复现；fresh 独立核验待补。
- A-02：成立候选，同步调用链和 O(B) 占用证据；真实耗时未测，fresh 独立核验待补。
- 本报告是原始发现与覆盖台账，不是部署放行意见。
