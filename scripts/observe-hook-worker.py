#!/usr/bin/env python3
"""Bounded observation sidecar; never print payloads, decisions, or credentials."""
import os
import signal
import subprocess
import sys


def expired(_signal, _frame):
    raise TimeoutError()


signal.signal(signal.SIGALRM, expired)
signal.alarm(5)
child = None
try:
    root, adapter = sys.argv[1:3]
    if adapter not in ("claude-hook", "codex-hook", "cursor-hook", "antigravity-hook", "kimi-hook", "kimi-claude-hook", "glm-claude-hook", "qwen-hook", "qoder-hook", "codebuddy-hook", "opencode-event"):
        raise ValueError()
    payload = sys.stdin.buffer.read(65537)
    if len(payload) > 65536:
        raise ValueError()
    child = subprocess.Popen(
        [os.environ.get("OCTO_NODE", "node"), "dist/cli.js", "observe", adapter],
        cwd=root, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL, start_new_session=True,
    )
    child.communicate(payload, timeout=4)
except Exception:
    if child is not None and child.poll() is None:
        try:
            os.killpg(child.pid, signal.SIGKILL)
            child.wait(timeout=1)
        except (OSError, subprocess.TimeoutExpired):
            pass
finally:
    signal.alarm(0)
