# AI Monitor for HUAWEI WATCH GT 3

M1 只读闭环候选：电脑合成服务 + 应用层协议 + Lite Wearable 只读页面。

**还不是用户产品，也没有通过 G0。** 没有真机安装证据，没有双向 Wear Engine，没有通知，没有真实 Agent，没有手机伴侣。包名 `com.aimonitor.gt3` 和产品名都是暂定。

需求见 [PROJECT_REQUIREMENTS.md](PROJECT_REQUIREMENTS.md)。阶段边界见 [docs/M1.md](docs/M1.md)。

## 本机可验证

需要 Python 3.12。无第三方依赖。

```bash
cd /Users/wangyixiao/WorkSpace/AI_Monitor/HuaWei_GT3
PYTHONPATH=desktop python3 -m unittest discover -s tests -v
PYTHONPATH=desktop python3 -m aimonitor.export_fixtures
PYTHONPATH=desktop python3 -m aimonitor --port 8791
```

浏览器打开 `http://127.0.0.1:8791/preview`，可切换合成场景。这是电脑预览，不能代替 GT3 真机。

## 目录

| 路径 | 内容 |
| --- | --- |
| `protocol/` | 信封 schema、版本规则、合成 fixtures |
| `desktop/aimonitor/` | 归一化、状态机、分页、HTTP |
| `watch/` | Lite Wearable HML/CSS/JS，打开 DevEco 后按 [watch/README.md](watch/README.md) 接入 |
| `tests/` | 合同、身份、过期、分页、状态机、HTTP |
| `docs/` | M1 边界与空白兼容表 |

圆盘项目只作语义参考，本仓库重写适配层，没有改那个仓库，也没有复制 USB 整幅图协议。
