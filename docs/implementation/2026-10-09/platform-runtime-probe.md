# Mac arm64 隔离 W03 检查点运行验证

状态：**精确070de009归档构建失败；确认12个schema索引CRLF哈希问题后，仅在Mac副本重生成派生API索引，构建通过。25个局部测试文件中22通过、2失败、1跳过；149项通过、7失败、10跳过。** 这不是完整Mac验收，也不是当前W04源码回归。

## 源码与隔离范围

已阅读用户远程访问指南，通过既有 `mac-octodesk` LAN 别名、BatchMode和StrictHostKeyChecking连接。目标macOS27.2、arm64。任务根为 `/Users/wangyixiao/WorkSpace/Anyvia-complete-upgrade-20261009`；未访问OctoDesk日用项目、Keychain、签名账户或launchd，不执行全平台测试。

完整传输文件 `anyvia-070de009-source-lan.tar` 为331161600B，Mac端流式SHA256核对为 `9b33e2a22629c2c35f67e5a9dc5d608d4bfb3582d839cb43ad889baf884f54a9`。精确Git归档HEAD为 `070de009a99a602ec1414a177544ce14a3ea4a80`。保留此前Tailnet传输partial文件，未覆盖或删除。

解压前检查3521项，拒绝绝对路径、`..`文件路径和特殊项。首次严格检查拒绝仓库内symlink，尚未创建目标；只读确认唯一链接 `surfaces/mobile/shared/contracts → ../../../docs/contracts/1.2.0` 的规范化目标是归档内部目录、且没有通过链接写入的子项后，才允许该精确链接并解压至不存在的 `source-070de009`。没有关闭路径检查。

Node22.23.2 arm64、Corepack0.34.6、pnpm11.20.0均来自任务内runtime；每条命令单独设置PATH/COREPACK_HOME/cache/store，没有改全局PATH或HOME。使用既有loopback代理，未降低TLS验证。依赖安装严格 `--frozen-lockfile`，只允许workspace既有better-sqlite3/esbuild构建规则。

**隔离例外必须保留**：初次native构建遗漏专用node-gyp devdir，macOS工具未服从XDG_CACHE_HOME，实际写入 `~/Library/Caches/node-gyp/22.23.2`，安装log的common.gypi/node_root_dir证明该事实。未删除或修改共享缓存。后续runner显式设置任务内devdir、TMPDIR/TMP/TEMP；另运行node-gyp install headers时明确 `--devdir=<task>/runtime/node-gyp`，真实成功且该目录common.gypi存在。后续修正不能追溯把首次安装称为全程目录隔离；没有因此重编译或覆盖既有Mac日用模块。

## 运行与故障证据

| 阶段（UTC目录前缀） | exit | 真实结果 |
|---|---:|---|
| 153411Z-install | 0 | 40.78s；SQLite预编译下载TLS连接失败，按既有规则fallback本机node-gyp编译成功 |
| 153518Z-build | 1 | 精确归档API index drift，不能称checkpoint原样构建通过 |
| 153629Z-api-diff | 0 | 仅12个contract-index schema.sha256不同 |
| 153722Z-api-regenerate | 0 | 仅副本执行既有build:api-index；原/新index均保存 |
| 153724Z-build | 0 | 4.19s；contracts/client/web/gateway与legacy入口完整构建通过 |
| 153800Z-personal | 1 | 17.73s；25files，149pass/7fail/10skip |
| 153930Z-native-headers | 0 | 显式任务devdir实际下载/校验headers成功 |
| 153947Z-runtime | 0 | SQLite内存查询与实际native加载路径/hash记录 |

12项哈希差异全部由 `hash(LF → CRLF)==committedHash` 精确解释，涉及attachment/deletion/links/list、dispatch/grant/list、import、local-unlock、history/search/version schemas。原Git归档是LF，而索引绑定Windows工作树CRLF字节。schema正文和测试oracle没有改动。主线已接手LF守卫及索引修复；本Mac记录仍标记 **070de009 + 本机派生索引重生成**，不能冒称后续修复已在Mac验证。

实际runtime为Node22.23.2，better-sqlite3包12.11.1，SQLite3.53.2。Mac本地编译addon1931376B，SHA256=`08648688d454a9147ac9600fada1b7eb845a976d940f17f62d1a279951a4aaad`。Node executable、lockfile及每阶段log SHA亦在原始result.json中。未复用WindowsSQLite二进制。

## 局部测试结果边界

通过范围包括vault/clock、dispatch、import、历史与历史backup、search服务/HTTP/lifecycle、export服务/HTTP，以及附件HTTP/rejection/独立安全review。仅选择personal相关测试，没有launchd、系统入口或全平台测试。测试临时目录设置在任务根tmp。

7项失败保持原样：

- `T11.301`及`T02.804/805/806/809/818`断言附件目录清空，但POSIX生产安全设计保留无法可靠原子删除的密文。这暴露测试与跨平台物理删除能力边界，不能直接降低断言或伪称removed。
- `T02.808`通过 `readdir(root)[0]`选“新”frame；旧blob保留时可能读到旧frame。此次该断言失败不能单独证明实际复用了加密key，也不能冒称该场景已通过。

10项skip由local-unlock服务8项和gateway2项Windows分支组成，**不代表Mac本地解锁/Keychain通过**。gateway另有2项通过也只覆盖当前接口边界。原测试未改动、未skip失败项重跑制造全绿。

后续主线history跨连接删除竞态等W04修复不在此旧检查点内；不得将本结果当最新工作树或最终四角度review验收。

## 持久归档

[mac-w03-probe-evidence.zip](evidence/mac-runtime/mac-w03-probe-evidence.zip)，44356B，SHA256=`8843b1f4a26053e925590410f3a3661444a8cd28690cea77f550f9e8021508f0`；[逐成员索引](evidence/mac-runtime/mac-w03-probe-index.json)。远端及回传Windows后均校验ZIP CRC和每成员SHA。

归档包含源码归档校验、路径审查、12项CRLF诊断、原/新派生索引、全部阶段日志/退出码/哈希和任务脚本；不包含完整源码tar、node_modules、数据库、env、账号或私钥。远端任务目录和失败证据保留，方便后续精确新检查点复验。

## 七项平台断言修正复验（15:49 UTC）

只修改 `tests/personal-attachments.test.ts` 和 `tests/personal-attachments-backup.test.ts`，生产代码未改。已提交附件的删除、最后引用删除及 backup pin 释放后：Windows 断言密文物理消失且 files ledger 清空；POSIX 断言每个原始密文 frame 字节不变、原 files ledger 完整保留，同时业务下载被拒绝，pin 确实释放。没有 skip 删除安全语义。

失败上传单独断言 pending 不可下载及 files ledger 事务回滚为空。POSIX 会保留失败 blob 目录（长度不足时为空；已 flush 时为加密 frame），pending.blob_id 仍指向该尝试；它并没有已提交 files ledger。重试替换 blob 后旧密文留存属于当前平台清理限制，不宣称已经物理擦除或完整纳入持久文件台账。T02.808 改为从该附件的实际 blob_id 读取新旧 frame，断言身份不同、密文不同且重启后下载正文完全相等，避免 readdir 首项误选旧文件。

- Mac `20261009T154902Z-personal`：25 文件，156 pass / 10 原有 Windows DPAPI skip，0 fail，exit 0。原 7 fail 日志完整保留。此次是 **070de009 + 派生 API index 重生成 + 两测试补丁**，不是精确 HEAD 或最新 W04 验收。
- 同阶段新旧测试字节、API index、Node executable 和实际 SQLite addon SHA 在补丁报告中绑定，运行期间上述指纹未变。
- Windows `20261009T154910888639Z-mac-platform-assertions-windows`：2 文件 20/20 pass，exit 0；制品稳定，sourceChanged=true，逐文件差异仅主线并行的 `scripts/api-index.ts` 与 `tests/api-index.test.ts`。不声称冻结源码运行。两测试定向 ESLint exit 0。

[补丁与原始结果归档](evidence/mac-runtime/mac-attachment-platform-patch.zip)，22305B，SHA256=`bd2397c2206497a68148fc4a0260ea0d6f3abfdcabe29cc84849db186f3c5be2`；[逐成员索引](evidence/mac-runtime/mac-attachment-platform-patch-index.json)。Mac 和回传 Windows 均验证 ZIP CRC 与全部成员 SHA。包括两测试修改前后精确字节、补丁运行脚本、结果和完整日志，无数据库/env。
