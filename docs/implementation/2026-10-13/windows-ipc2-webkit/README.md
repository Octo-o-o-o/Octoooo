本目录是固定代码候选的 Windows IPC close / WebKit Blob 音频验收证据，代码提交与证据提交分开。实际代码 SHA、每条命令、数量、退出码及原始日志 SHA 在 RESULT.md / COMMANDS.json。原始日志留在本机专用测试根；本目录没有原始日志、私钥、凭据或安装包发布。

便携归档名称对照：原稿内的 `REPRODUCTION-IPC2-WEBKIT.md` 对应本目录 [REPRODUCTION.md](REPRODUCTION.md)，`COMMANDS-IPC2-WEBKIT.json` 对应 [COMMANDS.json](COMMANDS.json)，`REPORT-IPC2-WEBKIT.md` 对应 [RESULT.md](RESULT.md)。这些是归档时改名后的同一资料入口，不代表另有三份缺失报告；冻结原稿保留执行时的名称。

Anyvia 代码：`2e7c78146d3314278d1b260f10c1f29f3f89f8e0`；Assistant 代码：`454430f083485f8ff274ac7e0bde3a63a9bd86ea`。CLI metadata 的 sourceRevision 是64位构建输入SHA256，和40位Git代码SHA分别记录。此目录不属于CLI构建输入。

`${TEST_ROOT}` 指独立双仓测试根，其中源码子目录为 `Anyvia` / `Assistant`，夹具子目录为 `evidence`；`${LINUX_TEST_ROOT}` 指Linux原生文件系统上的独立双仓clone，`${PRIVATE_TEST_HOME}` / `${PRIVATE_HOME}` / `${WINDOWS_WORKSPACE}` 等是执行机私有路径的公开占位。原数据的字节与哈希和脱敏后的本目录字节、哈希在 INPUTS.json 分别保存；不得拿脱敏文件哈希代替原执行日志哈希。

按 REPRODUCTION.md 检出固定代码，在两个平台各自装依赖和实际运行时。将本目录 fixtures 的原始字节复制到新 `${TEST_ROOT}/evidence`；Blob夹具原相对import依赖 `${TEST_ROOT}/Anyvia/node_modules/playwright`。用新结果名执行，禁止覆盖本机旧证据。原队列失败夹具与仅原子发布控制标记的修正夹具同时保留。Assistant安装后结论是68原用例加16原断言/期限用例的qualified84；Anyvia安装及Linux原84有各自单列证据。

RESULT.md封存时推送、main合并及GitHub托管CI为NOT_RUN，后续实际执行结果另记，不能用本地PASS冒充托管CI通过。真人确认、干净Windows环境、macOS和实体移动设备、生物识别、付费账号、目标Linux发行版及正式发布的剩余范围单列，不改变安全断言或测试skip。
