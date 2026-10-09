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
