#!/bin/bash
# 在本机终端隐藏输入一个密钥并写入网关 env 文件（0600）。密钥不回显、不进命令参数、不进 shell 历史。
# 用法：scripts/set-env-secret.sh .env.ai-passport OCTO_ASSISTANT_LLM_API_KEY
set -euo pipefail

file="${1:-}"
key="${2:-}"
if [[ -z "$file" || -z "$key" ]]; then
  echo "用法: $0 <env 文件> <变量名>" >&2
  exit 2
fi
if [[ ! "$key" =~ ^[A-Z][A-Z0-9_]{2,63}$ ]]; then
  echo "变量名只能是大写字母、数字和下划线" >&2
  exit 2
fi
if [[ ! -t 0 ]]; then
  echo "请在交互式终端里运行，避免密钥经管道或文件传入" >&2
  exit 2
fi

IFS= read -r -s -p "输入 ${key}（不回显，回车结束）: " value
echo
if [[ -z "$value" ]]; then
  echo "未输入，文件未改动" >&2
  exit 1
fi
if [[ "$value" =~ [[:space:]\"\'\\] ]]; then
  echo "密钥含空白、引号或反斜杠，已拒绝写入" >&2
  exit 1
fi

umask 077
touch "$file"
tmp="$(mktemp "$(dirname "$file")/.env-secret.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
grep -v "^${key}=" "$file" > "$tmp" || true
printf '%s=%s\n' "$key" "$value" >> "$tmp"
chmod 600 "$tmp"
mv "$tmp" "$file"
trap - EXIT
chmod 600 "$file"
echo "已写入 ${key}（长度 ${#value}），$file 权限 $(stat -f '%Lp' "$file" 2>/dev/null || stat -c '%a' "$file")。重启网关后生效。"
