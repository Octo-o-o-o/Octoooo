# 增量验证原始证据

各目录的 output.txt 是对应本地 output.log 的逐字节副本；result.json.gz 是原始 result.json 的无损 gzip（包含执行命令、起止时间、退出码、源码及指定构建制品前后文件SHA256清单）。可用 Python gzip.decompress 读取。evidence-index.json绑定这些文件的SHA256。

这些是隔离工作区验证，不是已签名RC，不等于真实provider、设备或备份验收。build本来会改变制品；测试期间源码/制品变化需在结果中显式保留。失败、错误测试oracle及修复后的重新运行分别留存，不覆盖原始结果。
