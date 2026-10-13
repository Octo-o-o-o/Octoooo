#!/bin/sh
# Agent hook 入口：读完 stdin 后在后台上报来源观测，立即返回，不阻塞 Codex / Cursor（它们的 hook 没有异步选项）。
# 用法：DOTENV_CONFIG_PATH=.env OCTO_OBSERVE_HOST=<固定主机名> [OCTO_NODE=/path/to/node] scripts/observe-hook.sh codex-hook|cursor-hook
adapter="$1"
input=$(cat)
cd "$(dirname "$0")/.." || exit 0
printf '%s' "$input" | "${OCTO_NODE:-node}" dist/cli.js observe "$adapter" >/dev/null 2>&1 &
exit 0
