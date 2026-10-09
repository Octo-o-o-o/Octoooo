# 本机 OS 保护解锁材料：实施设计（未实施）

核查时间：2026-10-09。仅设计与官方核查；没有修改生产、测试、原生二进制，没有声称跨平台已验证。

## 冻结要求及现状

完整读取 baseline/01《架构数据安全与技术栈》；09§M/N 要求：OS Keychain/DPAPI/Secret Service 保护本机解锁材料；恢复不能只依赖旧电脑账户；锁定推进代次并结束敏感流；节点重启与用户锁手机不同；弱端不能远程解锁根权限；恢复历史保留隔离，旧节点是否停止另行核对。

当前 PersonalVault 的随机 32 字节根 key 由 scrypt(N=32768,r=8,p=1)恢复口令包装，AES-GCM AAD 为 nodeId:owner:vault-v1。unlock 有 attemptGeneration、并发状态和一秒节流；lock 清 key/索引、终止附件观察器并推进 vaultGeneration。构造启动 locked；恢复节点 restoreQuarantined 必须保持。现没有 OS 解锁材料；不能把现有恢复包称 DPAPI。

## 官方能力核对

- Windows [CryptProtectData](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata)：默认账户作用域，通常同机；漫游配置有例外。LOCAL_MACHINE 会扩大到该机器其他账户，禁止使用。可传同一 optional entropy，UI_FORBIDDEN 禁止交互。DPAPI 不等于 Windows Hello/每次用户在场验证，也不防同账户恶意进程。不能承诺 DPAPI 自身绝对不可跨机器。
- [CryptUnprotectData](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptunprotectdata)：调用完成清敏感内存并 LocalFree；需应用层完整性验证，不能只凭特定错误码认定未篡改。采用 NULL PromptStruct，不引入已弃用的 prompt flow。
- macOS [Keychain Services](https://developer.apple.com/documentation/security/keychain-services)、[kSecUseDataProtectionKeychain](https://developer.apple.com/documentation/security/ksecusedataprotectionkeychain)、[kSecAttrAccessible](https://developer.apple.com/documentation/security/ksecattraccessible)：Mac 上可访问性属性要明确选择 Data Protection keychain；不直接套用旧 login keychain。计划 SecItemAdd/CopyMatching/Delete、固定 service/account、Synchronizable=false、[WhenUnlockedThisDeviceOnly](https://developer.apple.com/documentation/security/ksecattraccessiblewhenunlockedthisdeviceonly)。签名/entitlements、运行账户、GUI session 条件须真实 Mac 验证；当前未实现未实证。
- Linux [Secret Service 规范](https://specifications.freedesktop.org/secret-service/latest-single/)：用户登录 session 的 D-Bus 服务；collection/item 可以锁定、需 prompt；lookup attributes 非秘密，不放正文或密钥。规范不保证所有后端磁盘加密和硬件绑定，不能以接口存在宣称安全。当前网页标 0.2 DRAFT，实际安装后端版本另验。无可用服务/collection locked/取消 prompt 明确 unavailable，不回退明文文件。当前未实现未实证。

## 最小 Windows 生产方案

复用固定加载路径 anyvia-private-fs.node，新增独立 native protectLocal/unprotectLocal(Buffer, Buffer entropy) 接口，Crypt32.lib 链接。只接受有界 Buffer（明文≤512B、blob≤16KiB、entropy≤512B），不接受 shell/命令行、环境变量或恢复口令。使用 current-user DPAPI + UI_FORBIDDEN；固定description，不带姓名/文件名。Native复制返回 Buffer 后 SecureZeroMemory/LocalFree；JS所有临时key Buffer finally.fill(0)。DPAPI不承诺清除V8/OS所有副本。

保存独立随机 local wrapping key 的 DPAPI blob，不保存恢复口令。用该 wrapping key 按已有 AES-GCM 规范包装 vault key，AAD 固定版本/nodeId/ownerId/localRegistrationId/keyId；AEAD解包验证32字节，再验证已有统一空间的真实AEAD对象，之后才能发布解锁状态。entropy绑定同样非秘密身份，不能当秘密或权限证明。禁止公开导出vault key接口；PersonalVault内部 enable/use 操作持有临时key并调用adapter。

本机材料位于 `${databasePath}.local-unlock` 的私有目录中，名称只用随机 registrationId，存 OS blob + AEAD envelope，不进入备份、导出、同步、support bundle。SQLite 新 personal_local_unlock singleton 表仅保存 registration_id、node_id、owner_id、revision、enabled；provider固定在当前Windows实现中，keyId固定在AEAD binding中，表没有provider/keyId列。不含blob/口令。文件创建依赖现有private-fs，删除用已验证handle-bound能力。无需秘密持久到本机目录以外。

Enable：仅已解锁且非restoreQuarantined的强Owner显式提交，校验预期generation/registration revision；先生成并exclusive写新密文文件，随后在同同步事务激活registration+审计。失败文件属于未激活orphan，绝不可用于unlock；清理失败如实保留。Repeat enable同registration idempotent，rotation必须显式生成新revision。不能在 initialize、unlock、启动时默认启用。

Use：显式Owner动作，启动仍locked；读取active registration及私有受控文件，DPAPI+AEAD验证，然后复用beginUnlock/attemptGeneration。最终同步检查node/owner/keyId、registration revision/enabled、restoreQuarantined、vaultGeneration，写审计成功才发布key/unlocked。并发lock/revoke/dispose使旧尝试失效、清临时Buffer。不得把旧generation绑定到永久blob而使每次正常lock都破坏注册；永久绑定registration revision，操作时绑定当前generation。

Revoke：已认证Owner即使vault locked也能撤销（纯收紧）；DB事务先disabled/revision++、audit、推进并发失效水位，再删除受管文件。删除失败返回 disabled + materialRetained=true，不能撤销失败反而继续可用。建议同时lock当前vault以立即释放已在内存的key。GC仅删确认未激活的本模块注册文件，不递归扫任意目录。

本机位置指 Gateway 节点，不是浏览器所在手机/笔记本，也不是远端 connector-host。UI明确节点标识和“Windows运行账户可再次解锁本节点；不是每次Windows Hello确认”。不能因为IP看似loopback就当Owner，不能信X-Forwarded-For。已商定实施取代早期本机peer/native IPC限定建议：节点运行配置显式opt-in，默认off；每次enable/use/revoke仍要求现有强Owner管理凭据，配置本身不是凭据。开启后，持有该Owner凭据者可通过受保护的Owner API请求解锁此Gateway，不额外声称物理在场或本机peer认证。UI在启用前明确说明这一后果并要求本人显式选择；提示材料属于Gateway Windows运行账户，远程Owner也能请求便利解锁，丢失Owner凭据须撤销/轮换。未来弱设备、source或connector-host身份不得继承此能力；保留现有Origin/CORS和凭据校验，不能以loopback豁免。此方案不提供Windows Hello或每次OS生物认证。凭据不进URL/日志。

## DTO/接线建议

GET local-unlock => {provider:'windows-dpapi'|'macos-keychain'|'linux-secret-service'|null, availability:'available'|'unavailable', enabled:boolean, revision:number, nodeId:string|null, location:'gateway-node', requiresExplicitAction:true, materialRetained:boolean, retentionState:'none'|'retained'|'unknown', retainedMaterialCount:number|null}；不能返回blob、注册文件路径、用户名或错误内存。
POST动作 enable/revoke/use，携expectedRevision、expectedVaultGeneration；enable不收口令（已解锁权限），use不收口令。OS不可用503、锁态enable423、CAS409、材料身份/AEAD失效422、节流429。audit只operation/objectId/revision/time。

文件分工建议：provider维护 native/private_fs.cc、windows-private-fs.ts、独立 personal-local-unlock.ts、vault最小内部接线、schema/服务tests；root负责 protocol/HTTP/composition/backup过滤+restore清registration/入口身份；traceability负责Owner UI及真实浏览器测试。入口权限采用上述默认off＋强Owner显式便利解锁合同；生产接线与验证完成前不能声称可用，不能只交未接线class。

## 恢复、丢机与跨平台边界

恢复仍依赖独立恢复口令；prepareRestore显式删除/禁用DB local registration，绝不复制sidecar或自动调用OS unprotect。同Windows账户恢复也不能借旧注册解锁。隔离历史可口令人工查看，但禁止enable/use本机便利直至明确重建可信节点资格；不能借该流程恢复grant。

丢设备撤销云端/设备/host凭据分别执行。新节点禁用注册无法抹除离线旧机OS profile、旧磁盘副本或已在内存key；清楚显示旧实例未确认，不能宣称远程DPAPI销毁。备份不含本机材料；手工复制旧DB+sidecar仍属于旧节点/旧权限快照问题，不虚称拥有硬件反回滚。全盘恶意写者/同账户恶意代码不在DPAPI保护边界。

无交互主机secret mount是独立profile，必须显式范围/账户/风险配置；本轮不偷偷将恢复口令写.env或默认全库自动解锁。Mac/Linux分别展示unsupported/unverified，不能提供“成功”假adapter。Windows真实实现完成也不代表跨平台交付完成。

## 必须真实验证

Windows同账户roundtrip与binary tamper/错entropy；AEAD错node/owner/keyId/registration；锁/撤销/关闭竞争；审计失败不发布解锁；enable文件失败/DB失败可恢复且orphan不可用；启动locked；revoke删除失败仍disabled；备份manifest不含sidecar、同机restore注册被清并隔离。固定路径addon缺失failclosed。

跨账户/机器解密拒绝需要实际另账户/机器，未执行前标未验证；不为测例改变日用账户权限。Mac需要真实签名app/Keychain锁定与prompt取消；Linux需要真实桌面Secret Service与无session负例。日志/DB/WAL/CLI参数/浏览器持久缓存扫描不得有恢复口令或明文key。保留稳定wrapper指纹证据后再验收；当前所有上述实施/测试均未开始。


## 草案状态更新（2026-10-09 22:34）

已商定入口如上，取代早期仅本机peer/nativeIPC建议。ignored `artifacts/local-unlock-development` 已有native/service/vault/schema与真实测试草案、原始源SHA256；尚未合入、编译或执行，所有DPAPI验收测试仍 **not_run**。当前短冻结期间只更新本文。

受管材料盘点已进入草案：只检查本模块固定私有目录，Windows native句柄固定目录及祖先，逐项读取最多1024项。除当前启用registration文件外，失败enable产生的orphan和被新注册替代的旧材料均计入retained。目录不安全、未知条目、读取失败或超过上限返回unknown/null且materialRetained=true，不猜测不存在。none仅指本次受管目录可见范围没有未激活材料，不代表其他副本、备份或取证擦除。未来真实测试覆盖写文件成功但审计失败、删除失败后新注册替换、目录异常和实际backup/restore排除sidecar并禁用注册。

## Windows 后端实施实证（2026-10-09 22:37）

前述not_run是草案阶段记录；现Windows native/service/schema/vault已合入，真实生产addon调用CryptProtectData/UnprotectData，非mock。source-hashes核对7文件一致后应用；native固定脚本构建成功，anyvia-private-fs.node SHA256 `D49EC271EC159CDFA31B3951121A3E51AFA187F7B7F13744FCF3EAD635F4D748`。当前service消费protocol唯一PersonalLocalUnlockStatus类型。

稳定证据 `143442696277Z-personal-local-unlock-first` 3文件9pass；`143551253340Z-personal-local-unlock-boundaries` 4文件19pass，均source/artifact未变。真实覆盖DPAPI roundtrip/wrong entropy/损坏blob、重启locked、显式启用/使用/撤销、失败激活审计留下orphan可见、删除失败后替换注册仍计旧材料、无正文错误422、跨DB拒绝、撤销后锁审计失败仍disabled/locked、AEAD损坏、unprotect中lock阻断旧CAS、错node、盘点上限unknown，以及实际createBackup/prepareRestore不复制sidecar并禁用注册且保留隔离。既有CLOCK独立8例仍通过；native删除兼容回归通过。最后将service重复本地type改为protocol type import，不改变运行代码，等待主线统一构建检查。

尚未实证：另一Windows账户/机器、Mac Keychain、Linux Secret Service；完整HTTP/UI由主线继续接线验收。本节仅Windows后端增量通过，不是W03或最终四角度验收完成。DPAPI不承诺Hello、物理在场、同账户恶意代码隔离、全盘回滚防护或外部副本擦除。
