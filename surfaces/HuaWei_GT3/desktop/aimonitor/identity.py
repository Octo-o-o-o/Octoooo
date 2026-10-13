"""稳定身份。标题和文件夹末段不能当主键。"""

from __future__ import annotations

from typing import Any
from urllib.parse import quote, unquote


def folder_label(project: Any) -> str:
    raw = str(project or "").strip()
    if not raw:
        return ""
    raw = unquote(raw).replace("\\", "/").rstrip("/")
    leaf = raw.split("/")[-1] if raw else ""
    return leaf or raw


def stable_part(value: Any, *, max_len: int = 128) -> str:
    if not isinstance(value, str) or not value or value != value.strip():
        return ""
    return quote(value, safe="-._~")


def task_identity(source_id: str, host_id: str, remote_task_id: Any) -> tuple[str | None, str]:
    remote = stable_part(remote_task_id)
    src = stable_part(source_id)
    host = stable_part(host_id)
    if not src or not host or not remote:
        return None, "observation"
    return f"{src}:{host}:{remote}", "stable"


def project_identity(source_id: str, host_id: str, remote_project_id: Any) -> str | None:
    remote = stable_part(remote_project_id)
    src = stable_part(source_id)
    host = stable_part(host_id)
    if not src or not host or not remote:
        return None
    return f"{src}:{host}:{remote}"


def question_identity(source_id: str, host_id: str, remote_question_id: Any, revision: int) -> tuple[str | None, str]:
    remote = stable_part(remote_question_id)
    src = stable_part(source_id)
    host = stable_part(host_id)
    if not src or not host or not remote or type(revision) is not int or revision < 1:
        return None, "observation"
    return f"{src}:{host}:{remote}:r{revision}", "stable"


def observation_key(kind: str, source_id: str, host_id: str, index: int) -> str:
    return f"obs:{kind}:{stable_part(source_id)}:{stable_part(host_id)}:{index}"


def shared_quota_key(account_id: str, window_id: str) -> str:
    return f"{stable_part(account_id)}|{stable_part(window_id)}"
