# W03 本机解锁、可读导出与历史恢复增量

状态：in_progress；2026-10-09。不是W03结项、签名候选或整体升级验收。

## 生产接线

Windows便利解锁：config `OCTO_PERSONAL_LOCAL_UNLOCK=true` 显式开放，默认false。Owner HTTP GET/POST `/v3/owner/personal/local-unlock` → composition → PersonalLocalUnlock →当前Windows账户DPAPI及vault内部AEAD验证。节点启动保持locked；每次use需要显式Owner请求，非Windows Hello、非本人在场证明。凭Owner管理权限可远程请求已启用节点解锁，UI在启用前明确同意。来源、设备凭据不能替代Owner。

本机材料位于数据库相邻 `.local-unlock` 私有目录，不随完整备份复制；恢复注册禁用并保持隔离。撤销先持久禁用，再锁库和精确对象删除；失败留下材料时不宣称擦除。仅受管目录的有界盘点提供none/retained/unknown与数量，不能证明离线旧副本被清除。Mac Keychain/Linux Secret Service仍未接通、不得显示假可用。

可读导出：GET `/v3/owner/personal/export-content?spaceId=…&format=json|markdown` → composition → PersonalExport；每50条metadata游标页、每次一条正文、16KiB输出块、最多2并发。每个输出边界核验vault及数据变更水位；锁定取消流。只含所选空间当前未删除资料，保留候选、冲突、过期标识，跨空间与已删资料不出。JSON和Markdown均是明文阅读资料，不含附件原件、历史版本或行动权，不冒称恢复档案。

旧JSON endpoint保留兼容但限制100条及序列化1MiB；超限413指引流式路径，禁止先无界全库读取。OwnerClient只允许两个指定同源binary路由带凭据，每块核验身份代次。UI显式明文同意，普通下载32MiB上限，大文件需真实浏览器File System Access能力；完整EOF/结束标记后才报告完整。直接保存须writer.close成功，普通下载只报告已交浏览器；取消/锁定/换空间/后台中止读写，不宣称已导出副本收回。

## 当前实证

- `142758372028Z-history-backup-roundtrip`：失败，pnpm子进程PATH未指定Node22导致ABI137/127不匹配，未重编SQLite掩盖。
- `142823258779Z-history-backup-roundtrip-node22`：1/1稳定通过；两空间各3真实版本正文/来源逐项相等，删除来源抑制、旧游标失效、旧派发unknown、恢复隔离与旧行动权不恢复。
- `143442696277Z-personal-local-unlock-first`：9/9稳定通过；当前账户真实DPAPI/native及生产备份恢复。
- `143551253340Z-personal-local-unlock-boundaries`：19/19稳定通过；包含8项clock回归、AEAD材料篡改、unprotect期间lock/CAS、错node、遗留材料盘点上限。之后service类型改用protocol唯一DTO，运行逻辑未改。
- `143552707801Z-local-unlock-export-http`：4文件11/11稳定通过；Node/Fastify真实DPAPI HTTP、默认off、Owner边界，跨页JSON/Markdown正文、取消/变更，真实binary transport以及历史备份往返。
- typecheck先因未生成新合同失败，再因UI多余abort调用失败，均已保留；`143641231162Z-local-unlock-export-typecheck-fixed`稳定通过。
- 新Windows private-fs addon SHA256 `d49ec271ec159cdfa31b3951121a3e51afa187f7b7f13744fcf3ead635f4d748`。该hash只绑定相应当前检查，不回填旧10GiB阶段。

构建、浏览器及整合回归正继续。32MiB以上浏览器直接保存、跨Windows账户/机器OS拒绝、Mac/Linux秘密服务、所有平台最终制品均未实证。10GiB通过是单独版本/单独本地基准；不推导8GiB参考设备、联合搜索或云后端通过。见personal-attachments-large-run.md与各原始runner记录。

## 浏览器与Owner客户端取消修复（22:59）

首次三引擎运行保留Chromium错误并由主线要求中止唯一Vitest子进程；Python wrapper自然保存非零退出`143820315437Z`，不称完整三引擎已执行。`144357715623Z`确定性诊断表明两个快速解锁命中真实429（无fake clock），导出故障proxy误把OPTIONS 204延迟，导致GET不发生。仅修测试等待真实1.1秒窗口及仅暂缓GET后，`144515495897Z` Chromium8/8通过。

六文件三引擎`144617887250Z`41pass/1fail，唯一Firefox失败揭示真实OwnerClient缺陷：组件卸载主动abort已收headers的JSON读，catch误当坏合同清凭据。新增`owner-client-cancellation.test.ts`使用实际Node/Fastify Gateway＋真实响应前缀延迟，spy仅观察原生Response.json调用、不替换返回值。`145008640821Z`两种入口均稳定红（invalidation=1）；修复主动signal abort不清身份后`145037971695Z`14项稳定通过，仍保留真实401/403/坏合同的失效保护。

独立只读review再发现binary错误响应在读取JSON前finish移出stream集合，重新bind无法中止旧错误正文且读完未验代次。`145709347758Z`稳定红，两入口均旧body在rebind后仍存活；将finish移到读取finally，并在错误输出前再验generation/signal，`145818881199Z`稳定通过。Owner身份不会因取消或旧错误回执被串用。这些是应用故障测试，不是外部provider验收。

`145137538488Z`新增过期历史往返1项通过：两个空间每个3版本在过期后仍完整备份/恢复并可历史查看，但用途预览不复活；首次新fixture删除重放断言被无效过期时间先挡，`145114866204Z`失败保留，修为有效重放输入后验证真实删除抑制。

`145915768011Z`当前typecheck稳定通过。重建、三个引擎复验及真实>32MiB普通下载上限测试继续；native文件保存仍未实证。

## 23:16 实际浏览器闭环

重建后 `150036035133Z` 六文件三引擎42/42通过，source/artifact稳定。`150238727372Z` Chromium真实275条合法资料、累计36,120,645B JSON超限时0下载，但底层cancel拒绝覆盖上限提示，真实fail已归档。修复两个超限分支的取消清理异常处理，`150855104975Z` 同规模公开文本fixture通过，0下载、同意状态清除、32MiB明确提示可见、真实网络ERR_ABORTED。为减少无关布局，第二fixture由换行制表符改为相同JSON逃逸膨胀的引号和反斜杠；没有降低32MiB边界。该证据不证明native文件选择器或原生设备验收。
