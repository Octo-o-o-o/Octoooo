"""把可选的 Aindle 快照收成世界模型。语义从圆盘项目重写，不复用其 USB 协议。"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from .freshness import DEFAULT_STALE_MS, age_ms, classify, used_pct
from .identity import folder_label, project_identity, question_identity, shared_quota_key, task_identity
from .models import Connection, HistoryEvent, Host, Question, QuotaWindow, Source, Task, World
from .protocol import parse_iso, utc_now

AINDLE_SCHEMA = "aindle.snapshot.v2"
QUOTA_KINDS = frozenset({"quota", "", None})


def waiting_user(run: dict[str, Any]) -> bool:
    return (
        run.get("state") == "wait"
        and run.get("stateConfidence") == "direct"
        and run.get("waitReason") == "needs_input"
    )


def task_state(run: dict[str, Any], *, host_offline: bool, source_gone: bool, stale_host: bool) -> tuple[str, str]:
    if source_gone:
        return "unknown", "来源已消失，不是完成"
    if host_offline:
        return "unknown", "主机离线，不是失败"
    if stale_host:
        return "unknown", "主机过期，不是正在运行"
    if waiting_user(run):
        return "waiting_user", ""
    state = str(run.get("state") or "")
    mapped = {
        "active": "running",
        "idle": "idle",
        "done": "completed",
        "fail": "failed",
        "queued": "queued",
    }.get(state)
    if mapped == "queued" and run.get("queueEvidence") is not True:
        return "unknown", "没有排队证据"
    if mapped:
        return mapped, ""
    if state == "wait":
        return "unknown", "等待但不是可确认的 needs_input"
    return "unknown", "状态未知"


def _stale_host_ids(snapshot: dict[str, Any], now: datetime) -> set[str]:
    stale: set[str] = set()
    freshness = snapshot.get("freshness") or {}
    for host_id in freshness.get("staleHosts") or []:
        if host_id:
            stale.add(str(host_id))
    for host in snapshot.get("hosts") or []:
        if not isinstance(host, dict):
            continue
        host_id = str(host.get("id") or "")
        if not host_id:
            continue
        if host.get("status") in {"stale", "error", "offline", "gone"}:
            stale.add(host_id)
        seen = parse_iso(host.get("seenAt"))
        if seen is None or age_ms(seen, now) is None:
            stale.add(host_id)
        elif age_ms(seen, now) > DEFAULT_STALE_MS and host.get("status") in {"stale", "error", "offline"}:
            stale.add(host_id)
        elif age_ms(seen, now) and age_ms(seen, now) > 5 * 60 * 1000:
            stale.add(host_id)
    return stale


def _quota_status(conf: str, stale_ids: set[str], known_ids: set[str], host_ids: list[str] | None) -> str:
    if conf in {"error"}:
        return "unavailable"
    if conf in {"none"}:
        return "empty"
    if not host_ids:
        return "unknown" if conf == "live" else (conf if conf in {"cached", "stale", "unknown"} else "unknown")
    live = {h for h in host_ids if h in known_ids and h not in stale_ids}
    stale = {h for h in host_ids if h in stale_ids}
    if stale:
        return "stale"
    if live:
        if conf == "cached":
            return "cached"
        if conf == "stale":
            return "stale"
        return "fresh"
    return "unknown"


def from_aindle(snapshot: dict[str, Any] | None, *, now: datetime | None = None, scenario: str = "aindle") -> World:
    clock = utc_now(now)
    if not isinstance(snapshot, dict):
        return World(
            observed_at=clock,
            connection=Connection(source="unavailable"),
            note="快照不是对象",
            scenario=scenario,
        )
    if snapshot.get("schema") != AINDLE_SCHEMA:
        return World(
            observed_at=clock,
            connection=Connection(source="unavailable"),
            note=f"schema 不是 {AINDLE_SCHEMA}",
            scenario=scenario,
        )

    stale_ids = _stale_host_ids(snapshot, clock)
    hosts: list[Host] = []
    known: set[str] = set()
    latest_seen: datetime | None = None
    for raw in snapshot.get("hosts") or []:
        if not isinstance(raw, dict):
            continue
        host_id = str(raw.get("id") or "")
        if not host_id:
            continue
        known.add(host_id)
        seen = parse_iso(raw.get("seenAt"))
        status = str(raw.get("status") or "unknown")
        if host_id in stale_ids and status == "ok":
            status = "stale"
        hosts.append(
            Host(
                host_id=host_id,
                label=str(raw.get("label") or host_id),
                status=status,
                seen_at=seen,
                known=True,
            )
        )
        if seen is not None and (latest_seen is None or seen > latest_seen):
            latest_seen = seen

    sources: list[Source] = []
    quotas: list[QuotaWindow] = []
    seen_quota: set[str] = set()
    for raw in snapshot.get("subscriptions") or []:
        if not isinstance(raw, dict):
            continue
        account_id = str(raw.get("id") or "")
        tool = str(raw.get("tool") or "未知")
        label = str(raw.get("label") or tool)
        kind = str(raw.get("kind") or "quota")
        host_ids_raw = raw.get("hostIds")
        host_ids = [str(x) for x in host_ids_raw] if isinstance(host_ids_raw, list) else []
        primary = host_ids[0] if host_ids else ""
        collected = parse_iso(raw.get("collectedAt"))
        conf = str(raw.get("confidence") or "none")
        status = _quota_status(conf, stale_ids, known, host_ids if host_ids else None)
        if status in {"fresh", "cached"}:
            temporal_status = classify(collected, now=clock)
            if temporal_status != "fresh":
                status = temporal_status
        source_id = account_id or f"src:{tool}"
        sources.append(
            Source(
                source_id=source_id,
                host_id=primary,
                account_label=label,
                capabilities=("quota",) if kind in QUOTA_KINDS else (kind,),
                observed_at=collected,
                status="unavailable" if status == "unavailable" else "online",
                host_ids=tuple(host_ids),
            )
        )
        if kind == "spend" or kind not in {"quota", ""}:
            continue
        if status == "unavailable":
            key = shared_quota_key(account_id, "_unavailable")
            if key in seen_quota:
                continue
            seen_quota.add(key)
            quotas.append(
                QuotaWindow(
                    account_id=account_id or source_id,
                    window_id="unknown",
                    metric="used_pct",
                    used=None,
                    limit=None,
                    used_pct=None,
                    reset_at=None,
                    observed_at=collected,
                    account_label=label,
                    source_id=source_id,
                    host_ids=tuple(host_ids),
                    kind="quota",
                    status="unavailable",
                    note="采集失败，不是 0%",
                )
            )
            continue
        windows = raw.get("windows") or []
        if not windows or status == "empty":
            key = shared_quota_key(account_id, "_empty")
            if key in seen_quota:
                continue
            seen_quota.add(key)
            quotas.append(
                QuotaWindow(
                    account_id=account_id or source_id,
                    window_id="unknown",
                    metric="used_pct",
                    used=None,
                    limit=None,
                    used_pct=None,
                    reset_at=None,
                    observed_at=collected,
                    account_label=label,
                    source_id=source_id,
                    host_ids=tuple(host_ids),
                    kind="quota",
                    status="empty",
                    note="缺失，不是 0%",
                )
            )
            continue
        for win in windows:
            if not isinstance(win, dict):
                continue
            window_id = str(win.get("key") or "").strip()
            pct = used_pct(win.get("pct"))
            if not window_id:
                continue
            key = shared_quota_key(account_id, window_id)
            if key in seen_quota:
                continue
            seen_quota.add(key)
            note = ""
            if status == "unknown":
                note = "主机归属未知，不冒充新鲜"
            quotas.append(
                QuotaWindow(
                    account_id=account_id or source_id,
                    window_id=window_id,
                    metric="used_pct",
                    used=None if pct is None else float(pct),
                    limit=100.0 if pct is not None else None,
                    used_pct=pct,
                    reset_at=win.get("resetsAt") if isinstance(win.get("resetsAt"), str) else None,
                    observed_at=collected,
                    account_label=label,
                    source_id=source_id,
                    host_ids=tuple(host_ids),
                    kind="quota",
                    status=status,
                    note=note,
                )
            )

    host_lookup = {h.host_id: h for h in hosts}
    tasks: list[Task] = []
    questions: list[Question] = []
    for index, raw in enumerate(snapshot.get("runs") or []):
        if not isinstance(raw, dict):
            continue
        host_id = str(raw.get("hostId") or "")
        tool = str(raw.get("tool") or "Agent")
        source_id = str(raw.get("sourceId") or tool.lower() or "agent")
        host = host_lookup.get(host_id)
        stale_host = (not host_id) or host_id not in known or host_id in stale_ids
        host_offline = bool(host and host.status in {"offline", "error"})
        source_gone = bool(raw.get("sourceGone")) or (host is not None and host.status == "gone")
        state, note = task_state(raw, host_offline=host_offline, source_gone=source_gone, stale_host=stale_host)
        remote_id = raw.get("id")
        task_id, identity_kind = task_identity(source_id, host_id, remote_id)
        display_id = task_id or f"obs:task:{source_id}:{host_id}:{index}"
        project_label = folder_label(raw.get("project"))
        remote_project = raw.get("projectId") or raw.get("projectKey")
        proj_id = project_identity(source_id, host_id, remote_project)
        observed = parse_iso(raw.get("observedAt"))
        if observed is None and not note:
            note = "任务采集时间未知"
        title = str(raw.get("title") or "").strip() or "无标题"
        tasks.append(
            Task(
                task_id=task_id,
                display_id=display_id,
                source_id=source_id,
                host_id=host_id,
                project_id=proj_id,
                title=title,
                state=state,
                observed_at=observed,
                identity_kind=identity_kind,
                project_label=project_label,
                host_label=host.label if host else host_id or "未知主机",
                source_label=tool,
                note=note,
                queued_evidenced=state == "queued",
            )
        )
        if state == "waiting_user" and not stale_host:
            revision = raw.get("questionRevision")
            qid, q_kind = question_identity(source_id, host_id, raw.get("questionId"), revision)
            questions.append(
                Question(
                    question_id=qid,
                    display_id=qid or f"obs:q:{display_id}",
                    revision=revision if q_kind == "stable" else 0,
                    task_id=task_id,
                    project_id=proj_id,
                    text=title,
                    options=(),
                    expires_at=None,
                    allowed_actions=(),
                    identity_kind=q_kind,
                    state="OPEN",
                    source_id=source_id,
                    host_id=host_id,
                    project_label=project_label,
                    source_label=tool,
                    computer_only=True,
                    reason="只读观察，请回电脑处理",
                    observed_at=observed,
                )
            )

    live_hosts = [h for h in hosts if h.host_id not in stale_ids]
    if not hosts:
        conn_source = "unavailable"
        observed = clock
    elif not live_hosts:
        conn_source = "online"
        observed = latest_seen or clock
    else:
        conn_source = "online"
        observed = latest_seen or clock
    freshness = classify(observed, now=clock, connection=conn_source)
    note = "口径：窗口已用% · 账户不合计 · 余额非限额"
    if freshness == "stale":
        note = "采集已过期，不冒充实时 · " + note
    return World(
        observed_at=observed,
        generated_at=parse_iso(snapshot.get("generatedAt")),
        connection=Connection(desktop="online", phone="not_in_path", source=conn_source),
        hosts=hosts,
        sources=sources,
        quotas=quotas,
        tasks=tasks,
        questions=questions,
        history=[],
        scenario=scenario,
        note=note,
    )


def dedupe_quotas(windows: list[QuotaWindow]) -> list[QuotaWindow]:
    seen: set[str] = set()
    out: list[QuotaWindow] = []
    for item in windows:
        key = shared_quota_key(item.account_id, item.window_id)
        if key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out
