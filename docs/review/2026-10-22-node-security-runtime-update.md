# 2026-10-22 Anyvia Node 安全更新：后台与安装包

## 第一轮：现有后台服务更新

用户在 OctoDesk 安全更新任务中明确追加“一并处理 Octoooo”。本轮已将日用 Mac 的三项现有后台服务从 **Node 22.23.2 更新至官方 22.23.4 / ABI 127**，并实际重启、核验进程加载的可执行文件：

| 服务 | 更新前运行时来源 | 更新结果 |
| --- | --- | --- |
| `com.octoooo.gateway` | 已安装 Anyvia.app 内置 Node | 独立用户目录中的 22.23.4；继续运行原安装包的 service.mjs |
| `com.octoooo.device-relay` | Homebrew Node 22 | 同一固定 22.23.4；原 relay 入口保持 |
| `com.octoooo.lan-device-tls` | Homebrew Node 22 | 同一固定 22.23.4；原 TLS 入口、证书与策略保持 |

三份 LaunchAgent 只更换 `ProgramArguments[0]`。其余参数、工作目录、环境、配置引用、日志及自动启动设置经结构比较一致。没有更新全局 Homebrew Node，也没有重启其他项目。`com.octoooo.codex-app-server` 与 `com.saydo.pipeline` 的 PID 保持。

这是既有后台服务的运行时补丁。没有把当前含大量未提交工作的业务源码重新构建部署，没有提交、推送、上传安装包或发布 Release。

## 来源与后续构建

[Node.js 官方 2026-10-21 安全公告](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases)列出的修复线为 22.23.4、24.22.1 和 26.12.1。本轮使用 [22.23.4 官方发行目录](https://nodejs.org/dist/v22.23.4/)及其 SHASUMS256.txt。

- macOS arm64 官方归档 SHA-256：`c9e1dbc748b33ed2d14f42445191ecaf14c56259c7a9a26d0042c49ec2b66428`。
- macOS x64 官方归档 SHA-256：`efcc2b0db6f94bf53eddb038fe2b370277a042bd29e4f19b8f8e23598795b819`。
- 实际安装的 arm64 Node 二进制 SHA-256：`2cc28a1880d0774616959f2210ee739bffa6ac695c887e8988a496a21271f6c0`。
- 安装位置为用户专属 Anyvia runtimes 目录，不依赖 Homebrew 的可变 symlink。官方二进制签名检查通过。
- `.node-version`、macOS `desktop-node22.json` 及下载器的精确版本守卫同步至 22.23.4；原有摘要校验、断网缓存和失败保留机制保持。新清单已实际读取并成功验证本轮完整官方 arm64 归档。

## 备份与实际验证

重启前先确认三项目标服务没有活动子进程，再停止它们，确认原 PID 已退出且 SQLite 没有打开句柄。使用项目现有备份实现创建独立恢复包，并另行执行 verify，均返回 `verified`：2350 条完整事件记录、SQLite、合同和设备清单及实现要求的附件清单。备份根只属于本任务，未删除任何已有备份；未复制 `.env`、Keychain 或提供方凭据文件。

随后切换三个运行时路径，先启动网关，再启动两个设备入口。停止、备份、校验、切换和启动全过程约 6.6 秒；这不是精确停机时间或可用性 SLA 测量。

| 验证项 | 更新前 | 更新后 |
| --- | --- | --- |
| 网关 `/health` | 200 / ok | 200 / ok |
| 本机 challenge/HMAC 实例身份 | 200，匹配原 Owner 身份 | 200，仍匹配 |
| Owner API 无凭据 / 原凭据 | 401 / 200 | 401 / 200 |
| relay Owner 路由 / 无凭据设备路由 | 404 / 401 | 404 / 401 |
| LAN TLS，使用原证书执行信任及地址校验 | Owner 404 / 设备 401 | Owner 404 / 设备 401 |
| SQLite `quick_check` | ok | ok |
| 事件 / 活动 / 设备 / Agent 会话 / Agent 消息计数 | 2350 / 327 / 145 / 1 / 1 | 相同 |
| 三项业务入口文件摘要 | 初始摘要已记录 | 全部相同 |
| Owner HTML 及四项 JS/CSS 资源摘要 | 初始摘要已记录 | 全部相同 |
| Anyvia.app 深度严格签名校验 | 通过 | 通过 |

新运行时还实际加载了已安装包原有的 `better-sqlite3`，在内存库执行 SQL 成功，无需重建依赖。四个相关测试文件共 **11 项通过**：运行时归档完整性/离线/拒绝损坏缓存、设备 relay、LAN TLS 和打包服务启动/身份/数据路径/资源/SIGTERM 退出。测试均由本轮新 Node 启动。

原配置文件摘要与 LaunchAgent 非运行时字段保持。恢复材料保留，未触发回退，未把备份恢复检查称为实际灾难恢复演练。

## 第一轮结束时尚未覆盖的边界（后续见第二轮）

- 已签名的 `Anyvia.app` 没有改写，内部仍携带旧 Node。该安装包自身启动的网关、MCP 或安装器流程仍需正式更新的包；本轮后台外置运行时不代表安装包已经修复。后续 macOS 构建来源已更新，但本轮没有重新构建、签名、公证或安装新包。
- Windows 自定义 `v22.23.2-anyvia-ipc2` 不是可直接换成普通官方包的运行时。它的 IPC 修复、完整 npm 树、来源摘要、安装 DACL 和原始进程所有权负例必须一起保留并在新安全底座上重验。本轮没有修改该候选，也没有宣称 Anyvia Windows 产品运行时已更新；它不同于前一轮已更新的 OctoDesk Windows sandbox。
- 未运行全仓 gate、全平台打包、浏览器完整产品验收、远端 CI、付费模型调用、四拓扑性能或正式发布门禁。既有多设备 SLO FAIL 保持原结论。

## 第一轮证据与恢复（历史）

完整收据位于仓外私有目录 `Octoooo-task-artifacts/node-security-20261022T010139Z/`。主要文件：`baseline/probes.json`、`post-probes.json`、`deployment.json`、`comparison.json`、`runtime-install.json`、`targeted-tests.log`、原 LaunchAgent 副本及 `recovery/` 中已验证的备份。该目录包含私人业务备份，不能提交或上传。

需要回退时，应在确认无活动工作后停止这三项服务，恢复原 LaunchAgent 文件并重新加载；不要把恢复包覆盖到仍在写入的数据库上。原可执行文件和已签名安装包保持，可按旧路径恢复。旧版本存在本批安全风险，回退只用于故障恢复并需继续安排修复。


## 第二轮：用户追加授权的安装包运行时更新

用户随后明确要求“Anyvia.app 内置 Node 和 Windows 定制 IPC 运行时也一起升级，保留原有 IPC 修复，验证通过后部署”。Windows 另有备份设置任务在更新同一安装程序；用户选择先等该任务完成，再由本轮最后部署 Node。第一轮的安装包待办是当时的真实边界，后续按以下结果逐项闭合。

### macOS 已安装 App：已部署

以原 `/Applications/Anyvia.app` 为业务基线，仅替换官方 22.23.4 arm64 Node，再用原 Developer ID、hardened runtime 和原 entitlements 签名。没有从含大量未提交工作的主仓重新构建业务。新旧原生启动器移除代码签名后的载荷摘要相同，所有业务资源、原 SQLite 依赖和 service 入口字节相同。

Apple 公证服务分别接受了 App 与 DMG，均已 stapler 验证。公证提交编号为 `4c6e8e4d-c802-48fb-ae8e-22ef42e8cec6`（App）、`723bf544-3b29-4e48-8f76-b64261f40563`（DMG）。DMG SHA-256 为 `58ac2b9af6f463e9a21929db8a11a85e5565408d50331905959ef01553caf5a9`，没有上传或公开发布。

实际挂载该只读 DMG、复制 App 后卸载磁盘，在无用户 Node 的 PATH 下执行原生 App 走查，**32 项通过**。随后部署完全相同的 App 到 Applications，重启原网关 LaunchAgent，并核验该进程真实加载新 App 内置的 22.23.4。relay 和 LAN TLS 两项服务继续使用第一轮已固定的外置 22.23.4。

部署后原实例 HMAC、TLS 信任及地址校验、健康、401/200 权限边界、SQLite `quick_check` 均通过；事件/活动/设备/Agent 会话/消息计数仍为 2350/327/145/1/1，Owner HTML 与四项 JS/CSS、三项服务入口摘要相同。签名与 stapled ticket 在实际安装位置复验通过。重启前另留已验证业务恢复包；没有复制凭据文件。

本机 Gatekeeper enforcement 原已关闭；本轮没有修改该策略。`spctl` 的本机退出码不能证明默认策略的全新 Mac 验收，公证 Accepted 与 staple 验证是独立记录。未验证 Intel Mac、全新机器、付费模型或正式 Release 门禁。

### Windows 定制运行时：编译完成，后续验收及部署进行中

官方 22.23.4 源码 SHA-256 为 `7b9adc82d612d0a2a863d96c46de2292552e250cee51956ebbe0146c42aacae9`。原 IPC 补丁原样应用，补丁 SHA-256 保持 `bc26c36029d929564b7545074bcdf85d23fd74678a8177b4ca5f205d2fa19033`，编译后二进制内 `internal/child_process` 的 SHA-256 仍为 `dc3c74b9ab1569a7248d4a0fb96ffb91ce9885c4a83c3d8a2430530f6e2ffd4d`。

完整 `vcbuild`（含 cctest，保留 LTCG）最终 exit 0，生成真实 `v22.23.4-anyvia-ipc2` / ABI 127。二进制 SHA-256 为 `924eca1bd91574420acda41a00121d480d3da5547e28ab289ac0ed81e51b0d9c`。这是项目构建的未签名运行时，不声称为供应商签名的官方 Windows Node。

初次构建沿用全局 `/utf-8` 时与 ICU 的显式字符集参数冲突；全局改为 `/source-charset:utf-8` 又与 V8 冲突；清空全局字符集后，中文代码页使 cctest 的原 UTF-8 字符串编译失败。最终仅对 Node/libnode/cctest 引入固定 `.props` 的 UTF-8 设置，保留 ICU/V8 自身参数。没有改测试源码、删除 cctest 或降低链接设置。失败日志与每次构建收据保留。

五个原 IPC fixture 保持原字节及五秒期限。前四个原测试的 68 项通过；接收半帧测试首跑因未捕获的 peer TCP `ECONNRESET` 中止，随后同一未改动测试在旧版与新版各有完整 16 项通过，再次旧版对照也出现同类中止。该不稳定结果及通过结果分别保留，不能将其写成首跑全绿或声称本轮修复了它。上游回归、制品摘要链、原生 App 走查与实际安装复验按各自收据继续核验。

第二轮证据位于仓外私有 `Octoooo-task-artifacts/node-package-security-20261022T011349Z/`；Windows 任务目录为本轮新建私有根，不重建已退役的历史测试环境。Mac 原安装 App 位于该目录的 `deployment-previous/Anyvia.app`，安装前后与公证走查收据均保留。第二轮回退应依据其实际部署收据，不能照搬第一轮尚未更改 App 时的路径假设。


### Windows 运行时制品核验结果（部署前）

- 与实际供应商签名有效的官方 22.23.4 Windows Node 对照，OpenSSL、Brotli、c-ares、SQLite、Undici、zlib、ICU、ABI 版本均相同，内置根证书集合摘要相同。
- 原 IPC 五组有 84 个不同场景的通过记录（4/16/24/24/16）；最后一组首跑及旧版对照出现的 TCP 重置中止另留原始失败，不改成通过，不把复测累加成更多独立场景。
- 上游 child-process 的 114 个场景：**106 通过、7 个原有 Windows 平台 skip、1 个本机环境阻塞**。受阻的是默认 PowerShell 加载被系统默认策略拒绝的个人 profile 后产生 stderr；未修改的官方 22.23.4 与原已安装 22.23.2 在同一原测试也失败。没有修改个人 profile 或执行策略，不称整套全绿。
- 原 Brotli/TLS 回归 **4 通过**；完整原生 cctest **170 通过**，未删目标或减断言。
- 固定归档含 1,966 个文件，38,279,579 字节，SHA-256 `911479f26d7c8d3df4f7641e69d01fb742a835066b99f541dd0d11f213150440`；策略 SHA-256 `3d7ce39356baabc395cd673fe6515642425a45cf5ace7ea825d5861dcd682cfb`。npm 树来自固定官方 ZIP，字节未改。
- 原安装校验器实际核验完整归档、全部成员、受保护私有 DACL、实际 Node 版本/ABI/execPath/nlink；其安装的新运行时实际执行 npm CLI 成功。单字节损坏归档被拒绝，目标目录尚未创建，原制品与已验 Node 保持。
- 本机所有执行策略 scope 均为 Undefined。原 `-File` 调用被默认文件脚本策略拒绝，失败保留；之后在普通 PowerShell 5.1 的 NoProfile 命令模式中，核对原校验器字节摘要并绑定脚本根目录，执行原校验器主体和全部断言。没有提权、改 UAC、放宽执行策略或改系统信任设置。
- 三项 SDK/OpenCode 原生诊断未运行：当前主仓缺少对应测试依赖，官方 npm 连接出现 TLS EOF；没有关闭 TLS 校验或替换未固定的提供方二进制。这不同于后续实际 App、网关、SQLite、IPC 和 Job Object 运行验收，不声称全仓 native gate 通过。

较早的 Windows 实例观察已确认现有数据是原 App 的 AppData 重定向位置，健康、TLS、Owner HMAC 和 SQLite 均正常。没有在 SSH 下看不到的逻辑目录重新初始化身份或资料；实际部署将保留原原生父进程和启动上下文，并在备份设置任务结束后重新冻结当前安装内容。

### Windows 切换中断与并发部署（尚未完成）

备份设置任务结束后，冻结的旧业务 App 配合新 Node 完成了 21 项原生 WinForms/WebView2 走查、139 ms 的 Job Object 子进程清理和第二实例互斥检查。测试使用独立资料目录，不依赖开发机 PATH。首个测试启动器因 PowerShell 自动变量命名冲突在启动 App 前失败；修正后的产品断言通过，但调度任务最终返回 1。独立后检确认候选进程已全部退出；任务返回 1 的具体清理原因未证实，不能将调度结果改记为 0。

实际切换保留了以下中断记录：最初预检将合法系统控制台子进程误判为工作子进程，未停止服务；后一次正常停止网关并切换运行时文件，但启动时托盘隐藏窗口存在歧义，遂恢复旧文件。该次自动回退的启动操作也失败；之后旧 Node 网关已恢复，原 TLS、身份及资料复核正常。后续重试有一次因既有网关已运行而在预检停止，另一次未找到唯一启用的托盘操作，均未写入运行时。

随后另一项 Windows 界面工作重新安装了带备份设置的新业务 App，完整文件清单守卫因此拒绝旧候选，未覆盖这些新业务文件。用户明确要求等所有界面重装结束后再由本轮最后部署 Node；当前 Windows 安装目录、主仓和构建缓存停止写入。前述旧业务候选的原生走查不代表新安装 App 已验收；最终切换须重新冻结最新业务内容、执行原生检查并核验实际进程。

Mac 在等待期间再次完成实际安装位置的签名、公证票据、原身份、健康、权限、TLS、SQLite 和业务资源复核，三项服务仍为 22.23.4。补充探针首次误加载开发目录的 SQLite 模块，被 hardened runtime 的 Team ID 校验拒绝；改为加载已安装包自带的原 SQLite 模块后通过，未放宽签名隔离或改动模块。失败与修正后的收据分别保留。
