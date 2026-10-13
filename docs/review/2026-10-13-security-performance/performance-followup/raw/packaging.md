# 发布体积专项原稿（主审）

2026-10-13；只读源码与本机依赖/既有 dist 盘点，无构建、安装、清理。HEAD 沿用上轮；当前工作区修改受保护。

## PK-01：发布目录包含运行不需要的 sourcemap（P2，发布时优化）

- `apps/web/vite.config.ts:39` 设置 `sourcemap: true`；`scripts/build-delivery.ts:48` 递归复制两个 dist，没有 map 过滤。`scripts/build-windows.ts:10` 继续复制整个 web；`scripts/build-installer.ts:17,35` 复制 web 并列入 npm files。因此 map 随正常发布流进入制品。
- 本机已有 dist：device 7,614,602 字节，其中 map 5,775,848；owner 19,503,322 字节，其中 map 14,715,146。合计 map 20,490,994 字节，占这两个目录约 75.6%。此 dist **未证明由当前源码生成**，不是新构建验收，不承诺当前安装包恰好减少该数字；压缩后下载节省也不同。
- 网关 `apps/gateway/src/gateway/static.ts:11` 静态白名单不允许 `.map`，独立 `scripts/serve-web.mjs:10,15` 也不提供此类型。正常页面无须下载/解析 map，不能把上述数字算成常驻内存、首屏流量或启动提速。
- 建议保留独立诊断制品（按版本/hash索引），发布清单排除 map；或生产构建关闭，调试构建开启。不得丢失错误定位渠道，不改业务数据缓存规则。对两个平台最终制品清单验无 map、HTML/JS引用正常、诊断制品可回溯。收益明确、实施小，安排下次发布构建处理。

## PK-02：Windows 运行包复制 SQLite 源码及安装依赖（P3，需制品裁剪验收）

- `scripts/native-runtime.ts:12-22` 从 better-sqlite3/ws 递归收集 dependencies；`scripts/build-delivery.ts:36` 无过滤复制整个包目录；Windows 直接继承。当前 better-sqlite3 目录 12,312,482 字节，其中 `deps/sqlite3/sqlite3.c` 9,507,980、`sqlite3.h` 690,725，目标 `.node` 1,918,976 字节。
- 当前本机依赖目录还包含 prebuild-install 依赖树、部分 test/fixture/README。`node_modules/better-sqlite3/lib/database.js:48-55` 运行时通过 bindings 或明确 nativeBinding 加载已经编译的 `.node`，这些 C 源不是本路径的运行载荷。
- 限制：Mac/Linux 的 `npm pack` 在 `scripts/build-installer.ts:24` 明确考虑依赖自己的 files 规则；不能把 Windows 目录尺寸直接推广成 Mac 最终包。包元数据声明安装依赖，本轮未验证删去这些依赖对所有安装/修复/ABI路径的影响。
- 方案先对 **固定平台、固定 Node ABI、已有签名 native 二进制** 的 Windows 发布增加运行文件 allowlist 和最终 manifest 检查；保留运行 JS、package.json、目标 native、所有许可/NOTICE。源码与构建工具放独立开发/诊断制品。对新装、升级、启动、SQLite CRUD、备份恢复做验收后才能删。不要执行 `node_modules` 手工清理，不能声称减少 CPU。

## 不判定为浪费

- `web/legacy` 当前约 2,127,841 字节，有 `scripts/serve-web.mjs:6` 显式 legacy 产品选择用途。可以按发行目标选择附带回退包，但不能因为主入口不用就直接删除；小于当前 map 的体积收益。
- `scripts/build-delivery.ts` 还产生 SDK/connector 等交付物，但桌面只复制 gateway 和 web；不能把整个 architecture-delivery 目录都算入桌面包。
- Node runtime、WebView2 runtime、native sqlite 与许可证有实际运行/分发用途。重复 gateway bundle 是否值得拆分需要结合进程角色、模块初始化和桌面高频工具调用测量，尚不单独判冗余。
- 根 artifacts、开发 node_modules、设计 demo、测试夹具是工作区资产；没有证据表明整个工作区被发布或被运行程序加载，不建议自动删除。

## 证据

[`../evidence/package-inventory.json`](../evidence/package-inventory.json) 保存既有 dist 每文件字节/hash、当前 runtimePackages 各包文件尺寸；只遍历程序构建及依赖文件，没有读取私人数据。
