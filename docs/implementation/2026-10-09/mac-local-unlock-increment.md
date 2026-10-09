# Mac OS 保护的本机解锁增量

状态：`implemented_unverified` 的隔离开发包，尚未正式合并。不能作为真实 Data Protection、签名安装或完整 W03 通过证据。当前正式本机解锁仍以 Windows DPAPI 已验证路径为准。

原26文件包覆盖App持有的Swift broker、严格签名父进程的native helper、Node宿主注入、异步Vault ticket、SQLite OS材料登记/恢复隔离及打包接线。原包发现JS重定向stdout未隔离底层fd0/1，普通`stdio:inherit`子进程仍可窃读/污染broker。因此必须同时整合后续fd修复，不能直接使用旧bootstrap。

修复包增加窄N-API桥，在加载Gateway/创建worker前将两根匿名pipe复制为CLOEXEC私有描述符，并将stdin置为/dev/null、stdout转向stderr。真实macOS arm64原生攻击A/B验证：旧方案攻击子进程读到公开hello并污染请求；修后读取0字节、无额外开放描述符，父进程私有请求仍完成。现有Swift broker与修复通道的valid/foreign/extra/timeout四条真实进程路径通过，helper回应是明确的合成公开测试值，没有访问用户Keychain。失败部分变更时bootstrap直接退出，不回退旧不安全通道。

主线已核对压缩包SHA、CRC及修复包24个REPORT文件hash绑定：

| 归档 | SHA256 |
|---|---|
| evidence/mac-local-unlock/review-bundle.zip | eded31025db46bbf9123f6337a488c866fe7dfe91b4e81d6c8969ffc2ce8956a |
| evidence/mac-local-unlock/fd-fix-review.zip | 6b8f00df232178a0c96123d99959a9cb40dc423bcdc51a551489445f4534f7b1 |

前包包含实际macOS13部署目标的现有App+新增Swift编译、真实native helper默认拒绝、隔离SQLite/Vault服务10项及组合入口bundle/typecheck证据。后包包含实际clang编译、原生继承攻击、Swift进程协议原始日志及源/Node/addon哈希。它们不是同一正式候选制品；INTEL/最低版本实机、产品签名profile、实际Data Protection store/read/delete、锁屏/权限提示、完整安装退出仍未验证。

后续正式合并需要保留ownerId及当前Obligation迁移修复，重跑Windows本机解锁/备份恢复/Owner HTTP、加入addon制品指纹和签名资源封印，并提供保留OS材料的显式清理路径。可信Gateway进程内的恶意代码不在匿名pipe的隔离保证之内；已执行的修复保护普通子进程继承，不能将其称为恶意插件沙箱。

## 根复核：原始节点与HTTP取消

29文件在隔离stage三方rebase到当前Mandate与record边界，四处新增import/对象登记冲突逐项保留双方；尚未formal合入。根新增mandatory expectedNodeId与caller AbortSignal：use取消即时使真实Vault ticket失效，忽略abort后返回的OS key仍不能解锁；enable迟到写入保留prepared ledger但不能激活；revoke先可靠提交本地撤销再尽力清理OS材料。实际HTTP断开绑定代码已写，真实双入口HTTP测试尚未运行。

171146070420Z隔离实际SQLite/Vault probe14项通过，包含T02.521–524外来节点、迟到OS结果、取消store与已取消revoke；只使用synthetic OS port，绝非Keychain真机验收。ignored stage不在一般源码指纹内，故归档完整精确源码/编译probe并独立校验所有成员SHA和ZIP CRC。归档`docs/implementation/2026-10-09/evidence/mac-local-unlock/caller-cancel-review.zip`，SHA256 `f82b6e6389022c497b972c4aa0a9f5522c3f4d17c896f8d6e4c3554803a8512e`，199208字节，46数据成员。

29文件Mac增量已在2026-10-10 01:18正式合入；恢复点artifacts/mac-local-unlock-final-stage/applied-20261010T011855。合并保留最新Owner四字段、附件上传与本机expectedNodeId边界，local-unlock三个动作await真实服务，断开监听finally移除。新增实际SQLite14场景正式测试T02.525与Node/Fastify真实HTTP断开T02.526；当前尚待执行。真实Keychain/签名制品/设备验收仍未完成。

172046630437Z正式六文件51/51通过（包含真实Windows DPAPI既有功能及合成Mac OS port真实HTTP断开），源码/制品稳定；172046623924Z类型通过。172046666121Z依赖检查失败定位installer计算import，已改固定import+打包外部单例路径，不放宽boundary规则。首轮整合gate172237985839Z build通过但lint失败，补显式Node builtin imports与type-only import。第二轮172450767974Z完整gate通过：148files1635pass2skip；sourceChanged=true仅IMPLEMENTATION-STATUS.md台账hash改变，生产/测试源码一致，artifactChanged=false。保留原标记，不冒称冻结签名验收。

174158204936Z正式工作区test:delivery通过，sourceChanged=false、artifactChanged=false，实际交付目录architecture-delivery-ZtLHbO。包含私有宿主模块原位复制及installer固定external接线；Windows消费者启动/SDK/浏览器/合成协议回归不是实际Mac签名Keychain调用验收。
