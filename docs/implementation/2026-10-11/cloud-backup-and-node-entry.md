# 个人节点入口与加密云备份候选

候选目录：`Anyvia-mac-continuation-20261010`。本次补齐 Owner 的新建节点、连接已有节点、从备份恢复入口，以及独立备份控制服务。本文描述候选软件与已运行验证，不表示 Google Drive / OneDrive 真实账户已经授权，也不表示当前日用节点已经迁移。

## 行为

- 首次设置可选择继续/新建当前节点、连接自己已有节点、打开备份恢复。连接切换会卸载旧 Owner 客户端，不携带旧管理凭据或恢复口令。
- 可配置独立目录、Google Drive `drive.appdata`、OneDrive `Files.ReadWrite.AppFolder`。云端只使用官方 OAuth 授权页面、PKCE/state、明确配置的应用和凭据路径；不扫描其他应用的账户或令牌。
- `createBackup` 提供真实 SQLite serialize 事务内的数据快照时间与包含附件的封闭快照。封装使用 scrypt + AES-256-GCM，逐帧容量受限，无压缩包路径执行；完整认证后才解封文件。
- 续传检查点、带权限的上传 URL、OAuth 状态与凭据加密保存在独立控制目录。恢复口令只用于本次请求和内存中的操作，不写入控制记录。
- Drive 使用预分配对象 ID 与 resumable session；OneDrive 使用应用目录与 signed upload session。断开后从服务端确认的范围续传。签名上传/下载请求不携带账户 Authorization。DNS 结果、官方域名、重定向、响应体与单次请求时间均有边界。
- 上传成功后完整回读密文字节验证 SHA-256，再发布目录清单。目录清单中的时间与限制序列属于待核对元数据；恢复认证后重新与内层快照时间和 SQLite 限制水位比较。
- 停用目标会中止当前传输，并阻止后续使用；不会声称撤销了服务提供方的授权。用户可在官方账户管理中撤销授权。
- 保留策略必须明确点击执行，只删除本节点独立加密日志中有完全一致成功凭证、且超过保留数量的对象。其他节点、无凭证或已变化的对象保留；容量不足时不会自动删除旧备份。
- 恢复下载、认证、解封到新私有目录，再调用既有 `prepareRestore`。得到锁定且恢复隔离的副本，原运行库不被覆盖。桌面恢复维护负责后续停止旧进程、核对与切换。

## 独立限制日志

`BackupRestrictionWitness` 在业务库中仅保留随机 stamp。首次在未恢复的 live 库启用时记录明确 baseline；后续 TEMP SQLite trigger 将完整有序事件快照传入同步 UDF，UDF 在业务事务提交前写入独立 FULL journal。它不在执行中的 SQLite UDF 内回读同一连接。

业务事务回滚可能留下独立日志超前；这是阻断条件，不自动吞掉或回退。业务 stamp 已存在但独立日志丢失、节点身份不匹配、事件或序列不同，均不能标记新鲜。恢复隔离库新增的安全限制事件只进入 `quarantined-restriction`，不会恢复 current 水位。

新机器没有独立日志时，仍允许下载并准备隔离副本，任务明确返回 `restrictionVerified:false`。这不构成最新撤权历史或行动权限恢复。创建新的备份则要求当前独立水位可验证。

## 配置

使用 `OCTO_PERSONAL_BACKUP_CONFIG` 指向节点上的私有 JSON 文件（绝对路径、当前用户私有权限）。配置及所有独立目录不得与 DB、附件、事件、devices、运行环境文件、资源包重叠。目录示例只表示格式，不能原样用于真实路径：

```json
{
  "root": "/absolute/private/anyvia-backup-control",
  "profiles": [
    {
      "id": "my-export",
      "label": "我的备份目录",
      "provider": "directory",
      "directory": "/absolute/private/anyvia-export",
      "maxBytes": 268435456,
      "maxTotalBytes": 2147483648,
      "retentionCount": 7
    }
  ]
}
```

云 profile 使用 `provider: "google-drive"` 或 `"onedrive"`，把 `directory` 换为独立 `credentialFile` 与 `oauth`：`clientId`、可选的私有 `clientSecretFile`、`redirectUri`。回调必须是当前节点准确来源下的 `/owner`，HTTPS 或回环 HTTP；OneDrive 可指定 `tenant`，默认 `consumers`。必须由用户注册/选用真实官方 OAuth 应用。`credentialFile` 由本服务加密写入，不能手填别的工具导出的 token JSON。

每个请求在 Owner 身份验证后执行。传输不自动重试，页面只按明确操作刷新；单次后台任务最多持有 15 分钟，然后暂停并保留检查点。配置最多 8 个目标、单包最多 1 GiB、每目标总量最多 20 GiB；热任务列表最多保留 100 个任务；较旧记录自动事务性移入独立加密归档，完整保存检查点、路径和任务状态，通过 Owner 分页读取并继续原任务。成功清单的账户绑定凭据单独持久化，归档不会丢失明确清理的授权依据。失败及准备中的本地材料保留在私有控制目录，需要节点维护核对；当前没有自动清理这些诊断/恢复材料的操作。

## 已运行证据

- `tests/personal-cloud-backup.test.ts`：13 个测试 PASS。真实 SQLite/封闭快照/目录端到端、密文损坏/错误口令、独立日志回滚与缺失、Drive 服务端范围续传、OneDrive signed 传输、OAuth state/重放/取消竞争、暂停后重启续传、容量不足不删旧包、配置路径隔离。
- `tests/personal-cloud-backup-http.test.ts`：2 个测试 PASS。Node 与 Fastify 实际 Gateway HTTP、Owner/source 身份隔离、真实快照和目录传输、进程重建后恢复任务、原库保持运行状态；响应实际通过 Owner contract 校验。
- `tests/personal-cloud-backup-ui.test.ts`：Chromium / Firefox / WebKit 共 3/3 PASS。真实 Owner bundle、真实 Gateway、三入口、口令提交后清空、加密备份与隔离恢复、全新未初始化节点缺日志提示。证据在 `test-results/personal-cloud-backup-ui/<engine>/`。WebKit 390 px 截图另经人工图像检查，未见横向溢出。
- TypeScript（主项目与 Web）、本模块 ESLint、API index 与 169 个架构 contract 构建通过。最后一次 Owner build 包含主会话修正的 ACP `acknowledged` 合同。

初次浏览器尝试因候选默认目录没有当前 Playwright revision 而失败；没有跳过或替换引擎。随后复用 `Anyvia-mac-continuation-tools-20261010/playwright-164-browsers`，三引擎实际启动并通过。

## 尚未运行的外部边界

没有用户指定的真实 Google / Microsoft OAuth 应用及账户，本次未执行真实云授权、真实云上传/下载/配额/令牌刷新/账户撤权。因此云协议测试是可控传输夹具，不冒充服务提供方的运行验收。目录后端端到端为真实本地文件系统与运行网关。桌面停止旧进程并切换副本由既有恢复控制器负责，本次浏览器验证没有切换任何日用资料库。

## 官方协议依据

- [Google Drive resumable upload](https://developers.google.com/workspace/drive/api/guides/manage-uploads)
- [Google Drive pre-generated IDs](https://developers.google.com/workspace/drive/api/guides/create-file)
- [Google Drive about.get](https://developers.google.com/workspace/drive/api/reference/rest/v3/about/get)
- [Microsoft app folder](https://learn.microsoft.com/en-us/graph/onedrive-sharepoint-appfolder)
- [Microsoft upload session](https://learn.microsoft.com/graph/api/driveitem-createuploadsession?view=graph-rest-1.0)

## 2026-10-11 独立评审修复候选

冻结评审的 B1/B2 已先独立复现为失败，再修改：统一生命周期租约覆盖授权 callback 的完整网络交换、开始任务的完整预检、目录核对和清理；后台传输继续排斥账户更换。停用/关闭中止并等待前台与后台操作结束，授权及 refresh 在网络返回后检查取消信号，防止迟到写入。关闭后公开操作拒绝访问已关闭的日志。

第 101 次操作不再触发永久日志额度。归档只移动控制记录，不删除本地快照、密文或已准备的恢复目录；旧 failed/paused 任务可按原 ID 提升回热列表继续。分页按照稳定 ID 顺序读取，每页 25 个；并非全局时间排序。磁盘容量仍是实际边界，归档不会自动清理材料。

新增 `tests/personal-cloud-backup-lifecycle.test.ts` 覆盖 UPGRADE.T07.919–923：真实业务快照与 Google 协议夹具确认账户交换互斥；130 次历史任务后仍可开始并恢复归档任务；忽略 AbortSignal 的迟到 OAuth 响应也不发布凭据；归档恢复路径/检查点重启保持，旧成功备份仍按独立凭据清理；反向预检/目录/清理互斥。此处是作者修复及回归证据，原 RED 仍需新的只读独立评审才能关闭。

修复后冻结验证（02:47）：Node 服务/真实 HTTP 共 20/20 PASS（13 原回归 + 5 生命周期 + 2 HTTP）；Chromium / Firefox / WebKit 共 3/3 PASS，增加重启后 27 条归档的两页读取并显示继续入口。主 TypeScript、Web TypeScript、所改备份文件 ESLint、API index check 均 PASS。生成包 170 schemas / 265 files，使用 artifacts 同轮最终 Owner bundle。首轮归档浏览器夹具用了不属于公开枚举的 failure 值，Owner 如约拒收；改为真实 interrupted 值后上述三引擎通过，产品代码未为此放宽契约。

### 第二轮独立复验与 OneDrive 目录修复

第二轮 fresh 只读复验确认原 B1/B2/B3 在软件证据范围内通过（20 项 Node/HTTP、Chromium 一项；默认浏览器制品路径首次失败单列）。它发现 B4：A→B 授权切换后 `CloudBackupBackend` 仍缓存 A 的 app folder，直接读取目录会带 B 的令牌查询旧文件夹。未据此发现跨账号上传。

移除跨请求的 OneDrive folder 缓存，目录及上传位置每次通过当前凭据重新解析官方 app folder，不要求用户手动额外 probe。新增 T07.924 使用真实服务/OAuth 与公开 HTTP fixture，覆盖 A→B→A 后直接 catalog。作者自行先复现 RED，修复后连同原备份回归共 21/21 PASS；原失败日志保留。该改动另交 fresh 只读复验，尚不能由作者自行宣布独立验收通过。真实 Google/Microsoft 账户仍未验。

B4 随后的 fresh 独立复验结论为固定范围 PASS：独立运行 21/21 Node/HTTP；自建 fixture 验证切换账户上传、5 MiB 中断续传、跨账户删除拒绝与恢复身份阻断；17 个范围文件前后哈希一致。未运行真实云账户、浏览器或全仓 gate。原稿保存在本轮工具目录 `review-backup-root-final.md`，前两轮 RED 原稿均保留。此结论关闭备份软件范围的 B1–B4，仍不代表整个升级或真实云服务验收通过。
