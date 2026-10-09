# Mac/Linux 本机解锁 provider 实施设计

2026-10-09，只读官方研究。未连接远端、未读取钥匙串内容或签名身份、未安装软件/启动服务/修改系统设置。Windows 当前回归运行中，正式源码、测试、二进制均未改。Mac 隔离 Node22 runtime、Xcode27 arm64可用，以及 WSL 无org.freedesktop.secrets、缺libsecret.pc，均采用主线提供的环境事实，不冒充本次独立探测。

## 官方边界

Apple [TN3137](https://developer.apple.com/documentation/technotes/tn3137-on-mac-keychains)区分两套实现：Data Protection只在用户登录上下文可用，访问组由主程序签名entitlements决定；有受限entitlement的CLI还需可嵌入授权profile的app式bundle。N-API库的权限来自宿主Node主程序，不是给.node库单独签名便能获得。现有arm64 Node22可运行不是产品签名、profile或用户账户授权证据。

Apple推荐SecItem API。传统file-based keychain使用SecAccess ACL；Data Protection使用access group/SecAccessControl。前者SecItem查询默认搜索多个keychain，必须显式kSecMatchSearchList，写入用kSecUseKeychain固定目标。SecKeychainCreate已在macOS12 SDK标记deprecated，不能将独立传统测试keychain成功等同推荐DataProtection生产路径完成。以上细节依据同一[TN3137](https://developer.apple.com/documentation/technotes/tn3137-on-mac-keychains)。

[Data Protection开关](https://developer.apple.com/documentation/security/ksecusedataprotectionkeychain)及[访问性属性](https://developer.apple.com/documentation/security/ksecattraccessible)须显式选择；计划Synchronizable=false、WhenUnlockedThisDeviceOnly。不能假称普通login keychain自动符合该设备限定语义。签名授权组要求见[Sharing access](https://developer.apple.com/documentation/security/sharing-access-to-keychain-items-among-a-collection-of-apps)。

Linux [Secret Service规范](https://specifications.freedesktop.org/secret-service/latest-single/)属于用户session的D-Bus秘密服务，锁定collection/item不能读secret，可能需要prompt；lookup attributes非秘密。规范存在不等于当前系统有服务，也不保证所有实现硬件绑定或同等存储保护。[libsecret Service](https://gnome.pages.gitlab.gnome.org/libsecret/class.Service.html)公开会话、collection、prompt API，且描述portal后端可能性；本产品要明确选定验证过的provider，不把任意fallback统称SecretService。当前libsecret文档版本0.21.8.2不证明本机已安装。

## 具体 provider 抽象和注册服务复用

保留现有PersonalLocalUnlock的Owner鉴权前置、默认off opt-in、node/owner/registration/keyId AEAD绑定、CAS与审计、启动locked、恢复禁用、revoke先停权再清理。新增仓内port，生产按显式平台能力选择，禁止测试adapter覆盖生产选择：

```
type LocalProviderId = 'windows-dpapi' | 'macos-data-protection' | 'linux-secret-service';
interface LocalProtectionProvider {
  id: LocalProviderId;
  availability(): Promise<{state:'available'|'unavailable'|'locked'|'interaction_required'; reasonCode:string|null}>;
  store(registration: PublicBinding, key: Buffer, signal: AbortSignal): Promise<OpaqueReference>;
  load(reference: OpaqueReference, registration: PublicBinding, signal: AbortSignal): Promise<Buffer>;
  remove(reference: OpaqueReference, registration: PublicBinding, signal: AbortSignal): Promise<'removed'|'retained'>;
}
```

key仅32字节临时local wrapping key；reference不可含明文秘密。Windows adapter包装现有DPAPI blob；Mac/Linux reference是自家固定命名空间item引用，key在OS服务内。sidecar保留AEAD envelope和版本/provider/reference，无恢复口令。应严格schema和大小上限。路径由Gateway拥有的固定配置生成，HTTP不能传keychain path、DBus地址、任意item ID或provider命令。

schema下一增量增加provider列（老记录迁移为windows-dpapi），新API只返回真实provider。不能按当前OS悄悄读取另一种已注册材料；换provider是显式撤销再启用。现Windows表无provider列的已测事实不改写成已有跨平台支持。

OS调用可能等待prompt，不用同步SecItem/libsecret把Node主循环卡住。固定受信native桥通过N-API async work或签名helper的受控IPC，限制并发与超时；所有返回Buffer受限且finally清零。超时/Abort后结果视为过期，不发布根key；有些OS调用不能马上取消，要保留completion清理，不能提前释放存活native工作并宣称停止。任何await后重新核对registration revision、node/owner、restore quarantine、vault generation和attempt generation；OS读取成功本身不授予行动权。

当前vault.unlockLocal是同步方法，async OS阶段须引入vault begin/finalize/cancel ticket（仅内部应用层使用，token有界不HTTP输出），在await前占unlocking/attempt，最终事务内guard+audit后才发布key。root lock/revoke/dispose取消ticket；不要等到OS返回后才beginUnlock，因为其间lock又unlock会掩盖旧操作。Windows也可走同一编排以减少两套语义，回归既有CLOCK/锁态测试。

OS item有跨资源事务问题：先持久metadata-only材料准备ledger（独立提交、不可用状态），再store OS，最后在注册激活+audit事务中切active。写OS成功但主事务失败，prepared ledger仍追踪orphan；不能只靠sidecar目录盘点OS里的旧项。每项保存provider/node/owner/registration/reference非秘密与pending/active/revoked/cleanup_unknown；查询最多有界自家ledger，不枚举用户已有钥匙串。OS返回前crash导致未知reference时，按固定自家binding精确查找，不扫描所有item。撤销先禁用registration，之后定向remove，失败retained/unknown；备份排除可用于便利解锁的OS材料，恢复使全部注册禁用，保留必要非秘密retention事实不激活旧权。

## Mac 真实接线选项

推荐产品路径：使用已有桌面app中受签名/profile授权的helper作为Data Protection主程序；明确service `com.anyvia.local-unlock.v1`、account为node+registration随机ID、固定access group，不使用sync。Gateway经受控用户session IPC访问；helper核验调用方代码身份/同用户与请求绑定，不能开一个任意进程可读根key的socket。签名/profile获取、打包与已有桌面接线由主线核对；本次不读取已有身份或发起账号登录。没有这些条件则macos-data-protection unavailable，恢复口令仍可用。

可先做真实但不同级别的API验证：后续明确执行窗口，在隔离workspace创建独立synthetic file-based keychain，用Security framework SecKeychainCreate（已deprecated，仅测试）传内存随机口令；不得把口令放security CLI参数/环境/文件日志。只向此keychain写随机32B测试item，所有SecItem查询带精确service/account和kSecMatchSearchList，只返回自身item；不更改系统default/search list、不调用读取login/System内容的API。进程内保持口令、退出清零，删除仅本次明确路径keychain和其受管副文件。测试可证明传统API存取/锁定/删除，不算DataProtection、TouchID或生产注册闭环通过。

若要以传统file-based keychain支持无GUI节点，必须作为单独明确profile评审：如何安全解锁此keychain不能通过把主口令再放明文secret文件循环解决；不可默认从DataProtection降级。现阶段不以它绕过签名/账户阻塞。

## Linux 真实接线选项

优先官方libsecret经本地native桥，明确session bus、实际org.freedesktop.secrets owner、受测实现及版本。使用固定schema/精确binding属性，secret_value持32B二进制；配置独立Anyvia collection或限定自家items，prompt由实际桌面服务处理；不把label/attributes当秘密存储。锁定/取消prompt/缺bus/服务消失分别返回不可用或需要本机操作，不回退文件保存key。

现WSL既没有服务也缺编译pkg-config描述，不能做生产成功测试。后续安装开发依赖、启动独立dbus-session和真实gnome-keyring等是明确环境变更，须主线安排窗口；不能仅造org.freedesktop.secrets假daemon跑绿。可用隔离HOME/XDG目录+独立session bus+真实守护进程测试，测试口令通过受控stdin/原生API内存传递而非argv。必须关闭自家会话并验证无孤儿进程、不修改现有桌面keyring。

无桌面SecretService的服务器应返回unavailable；baseline允许显式secret mount属于另一个无人值守profile，须独立配置、服务账户权限和范围，不伪称SecretService完成。当前不会安装/启动/修改WSL。

## 分步验收与阻塞

1. port与async ticket/材料ledger在Windows做现有真实DPAPI回归，证明provider重构不降低当前闭环；root HTTP/UI呈现真实provider/interaction/unavailable/retention，默认关闭不变。
2. Mac先隔离传统keychain API实验，再按产品签名/profile条件完成DataProtection helper与Gateway真实IPC；分别记录，不能合并成Mac全pass。测试错binding、外部调用者拒绝、keychain锁、prompt取消、helper重启、vault锁竞态、备份恢复、旧item残留。
3. Linux先缺服务真实负例，再实际libsecret+真实服务存取/锁定/重启/prompt/取消/清理；未满足环境前保留阻塞。每个provider均测active注册和OS材料不一致、成功store后审计失败、撤销清理失败、跨node复制、根key不落日志/argv/普通缓存。
4. 与Windows同样，跨机器/同账户恶意代码与离线副本边界如实说明。平台可用机器不等于账户或签名授权；当前本任务仅设计，没有remote写入或任何Mac/Linux通过实证。
