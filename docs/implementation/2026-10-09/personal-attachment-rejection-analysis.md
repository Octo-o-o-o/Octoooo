# 第三上传429被ECONNRESET替代：只读定位与复现计划

2026-10-09；未改源码/二进制，未运行负载。真实失败：fixture `2026-10-09T13-49-34-578Z/faults-2026-10-09T14-04-04-444Z.json`，18630ms、samples=[]；wrapper output堆栈为benchmark line180第三个raw(fetch streaming128KiB)的read ECONNRESET。两个held上传已在finally释放；不能把这个错误解释成随后预期client abort。

当前生产会在PUT异常且!request.complete时设置Connection:close并request.resume，然后外层写错误响应。只读实际Node22.23.2内置_http_server.resOnFinish：响应_last时调用socket.destroySoon（否则end）；resume只安排读取，并不等待完整入站请求后才关闭。因此虽然已去掉自写finish→destroy，Connection:close仍存在Node自动关闭与对方下一chunk竞态。高可信待证假设：第三请求头到达立即429，客户端异步继续发送第二64KiB，响应发送完/套接字关闭先于排空，Windows上RST盖过可见HTTP错误。不能仅凭源码断言RST发生在哪一侧。

request.complete是HTTP消息是否完整解析，不是应用readableEnded；complete=true仍可能有readableLength待消费。单改if条件并不能证明修复。Undici内置client在响应完成而socket[kWriting]仍true时也会主动destroy该socket，但源码顺序先request.onComplete；需记录客户端是否见过headers/body后才能判断是否导致fetch拒绝。现无wire/event时间线，不应直接归咎半双工fetch客户端。

现T02.903用node:http写1B后停止，再vault lock，断言409完整body和close；缺少“拒绝期间客户端持续发送”这一必要差异。新反例应同时跑node/fastify，以及node:http/Undici两客户端；实际服务占满两个槽，第三请求仍要求429且完整JSON，不接受把ECONNRESET算通过。

开放窗口后的窄复现：
1. 真实小fixture、两个held上传保证diagnostics.uploads=2；第三128KiB分别一次Buffer、两64KiB setImmediate间隔、两块可控gate及chunked/Content-Length。每种客户端分别记录response headers/status/end/aborted/error，producer next/return，socket close/error；服务记录complete/readableEnded/readableLength/bytesRead、response finish/close（不记录正文/凭据）。每案有限超时，finally终止三请求并关闭gateway。
2. 强制两个分支：第三完整请求已解析但未被消费（complete=true且readableLength>0），和头+第一chunk已解析、第二块在响应开始后送达（complete=false）。不要靠任意sleep押时序，测试用受控gate与事件。先保留红例，再修。
3. 比较两个潜在修法，仅选证据支持者：早期有界拒绝排空（固定最多小buffer/字节/时长，绝不等无限大body）；或立即flush429 headers、将body结束/连接结束协调到有界入站结束。不无限读取1GiB拒绝体、不等永不结束上传、不移除身份/2并发限制、不把连接留到30分钟。Node的内置Connection:close关闭策略需要纳入真实测试，不能仅替换destroy为resume。

最终必须保留既有stalled lock拒绝测试、第三持续发送拒绝新例、HTTP Owner鉴权前不消费正文、lock取消源和槽释放。bench故障脚本可增强cause及已观察HTTP状态证据；不能把期待429改成任意transport error来掩盖产品失败。待root窗口后实施，当前仍未关闭。

## 生产修复与真实回归（2026-10-09 22:31）

新增 tests/personal-attachment-rejection.test.ts 的真实Node/Fastify双持槽第三128KiB AsyncIterable反例。142757462713Z-attachment-third-stream-red两种transport均fetch失败(write ECONNABORTED)，sourceChanged=true，保留而不作为稳定完整验收。只移除Connection:close后142837111128Z-attachment-third-stream-keepalive两例通过且双指纹稳定，支持早关闭根因。

最终生产变更：拒绝PUT仍有未读正文时request.resume丢弃数据，不累计正文；固定2秒deadline清理未结束请求，end/close清timer及listeners。不依赖request.complete等同应用已排空；不恢复upload slot，不改429。没有响应finish立即destroy。排空按时间有界，不宣称总接收字节固定；IncomingMessage仍使用其流缓冲机制。中间尝试256KiB后pause导致旧ready重传2MiB后复用连接被deadline误杀，142903150135Z稳定红已保留；已移除该pause。

稳定证据143011438660Z-attachment-third-stream-bounded-fixed：2文件9/9通过，source/artifact未变。覆盖Node/Fastify第三持续流完整429、第三停滞请求5秒内关闭而原两上传槽不变、既有lock时停滞流完整409后关闭、真实附件上传/重传拒绝后下载与Owner边界。旧T02.903去掉强制Connection:close头断言，保留HTTP错误完整与连接释放语义。ESLint及实际@typescript/native/bin/tsc --noEmit通过。大夹具faults尚须独立重跑；不是10GiB完整验收结论。
