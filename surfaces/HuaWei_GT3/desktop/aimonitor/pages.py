"""把世界模型裁成手表可吃的分页报文。"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Callable, TypeVar

from .freshness import DEFAULT_STALE_MS, age_ms, classify, format_age, format_reset, is_stale
from .identity import shared_quota_key
from .models import HistoryEvent, Question, QuotaWindow, Task, World
from .normalize import dedupe_quotas
from .protocol import ProtocolError, dumps, isoformat, utc_now

TITLE_LIST = 36
TEXT_PAGE = 160
TASKS_PER_PAGE = 3
INBOX_PER_PAGE = 3
QUOTA_PER_PAGE = 3
HISTORY_PER_PAGE = 4
T = TypeVar("T")

STATE_LABEL = {
    "idle": "空闲",
    "running": "运行中",
    "waiting_user": "等待用户",
    "completed": "已完成",
    "failed": "失败",
    "unknown": "状态未知",
    "queued": "排队",
}
CONN_LABEL = {
    "online": "已连接",
    "offline": "未连接",
    "unavailable": "不可用",
    "not_in_path": "本路未用手机",
    "gone": "已消失",
}
QUOTA_LABEL = {
    "fresh": "新鲜",
    "cached": "缓存",
    "stale": "过期",
    "unknown": "未知",
    "unavailable": "不可用",
    "empty": "无数据",
}
HIST_LABEL = {
    "sent": "已发送",
    "source_received": "原任务已接收",
    "expired": "过期",
    "cancelled": "取消",
    "failed": "失败",
    "unknown": "结果未知",
}


def clip(text: str, limit: int) -> str:
    value = text or ""
    if len(value) <= limit:
        return value
    return value[: limit - 1] + "…"


def parse_cursor(raw: str | None) -> int:
    if not raw:
        return 0
    if raw.startswith("o:"):
        raw = raw[2:]
    try:
        offset = int(raw)
    except ValueError as exc:
        raise ProtocolError("bad_cursor", "cursor must be an offset") from exc
    if offset < 0:
        raise ProtocolError("bad_cursor", "cursor must be >= 0")
    return offset


def next_cursor(offset: int, taken: int, total: int) -> str | None:
    nxt = offset + taken
    if nxt >= total:
        return None
    return f"o:{nxt}"


def page_of(items: list[T], cursor: str | None, limit: int) -> tuple[list[T], str | None, int]:
    offset = parse_cursor(cursor)
    if offset > len(items):
        offset = len(items)
    chunk = items[offset : offset + limit]
    return chunk, next_cursor(offset, len(chunk), len(items)), len(items)


def connection_block(world: World) -> dict[str, Any]:
    return {
        "desktop": world.connection.desktop,
        "phone": world.connection.phone,
        "source": world.connection.source,
        "desktop_label": CONN_LABEL.get(world.connection.desktop, world.connection.desktop),
        "phone_label": CONN_LABEL.get(world.connection.phone, world.connection.phone),
        "source_label": CONN_LABEL.get(world.connection.source, world.connection.source),
    }


def freshness_block(world: World, now: datetime) -> dict[str, Any]:
    age = age_ms(world.observed_at, now)
    status = classify(world.observed_at, now=now, connection=world.connection.desktop if world.connection.desktop != "online" else world.connection.source)
    return {
        "observed_at": isoformat(world.observed_at),
        "generated_at": isoformat(world.generated_at) if world.generated_at else None,
        "age_ms": age,
        "age_label": format_age(age),
        "stale": is_stale(world.observed_at, now),
        "status": status,
        "sla_ms": DEFAULT_STALE_MS,
        "cache_note": "采集时间，不是界面生成时间",
    }


def project_line(label: str, host_label: str) -> str:
    parts = [p for p in (label, host_label) if p]
    return " · ".join(parts)


def home(world: World, now: datetime | None = None) -> dict[str, Any]:
    clock = utc_now(now)
    pending = [q for q in world.questions if q.state == "OPEN"]
    headline: dict[str, Any]
    if world.connection.desktop == "offline":
        headline = {"kind": "offline", "title": "电脑未连接", "project_label": "", "ref": ""}
    elif world.connection.source == "unavailable":
        headline = {"kind": "offline", "title": "数据源不可用", "project_label": "", "ref": ""}
    elif pending:
        top = pending[0]
        headline = {
            "kind": "question",
            "title": clip(top.text, TITLE_LIST),
            "project_label": project_line(top.project_label, top.host_id),
            "ref": top.display_id,
        }
    elif world.tasks:
        live = [t for t in world.tasks if t.state in {"running", "waiting_user"}]
        top = live[0] if live else world.tasks[0]
        headline = {
            "kind": "task",
            "title": clip(top.title, TITLE_LIST),
            "project_label": project_line(top.project_label, top.host_label),
            "ref": top.display_id,
        }
    else:
        headline = {"kind": "idle", "title": "空闲", "project_label": "", "ref": ""}
    selected = None
    quotas = visible_quotas(world)
    pick = _selected_quota(quotas)
    if pick:
        selected = {
            "account_label": pick.account_label,
            "window_id": pick.window_id,
            "used_pct": pick.used_pct,
            "status": pick.status,
            "status_label": QUOTA_LABEL.get(pick.status, pick.status),
        }
    return {
        "connection": connection_block(world),
        "freshness": freshness_block(world, clock),
        "pending_count": len(pending),
        "task_count": len(world.tasks),
        "headline": headline,
        "quota_hint": selected,
        "note": world.note,
        "scenario": world.scenario,
        "nav": ["inbox", "tasks", "quota", "history"],
        "can_reply": False,
    }


def visible_quotas(world: World) -> list[QuotaWindow]:
    return [q for q in dedupe_quotas(world.quotas) if q.kind == "quota"]


def _selected_quota(items: list[QuotaWindow]) -> QuotaWindow | None:
    for item in items:
        if item.used_pct is not None and item.status in {"fresh", "cached"}:
            return item
    return items[0] if items else None


def inbox_item(question: Question, now: datetime) -> dict[str, Any]:
    return {
        "id": question.display_id,
        "question_id": question.question_id,
        "revision": question.revision,
        "identity_kind": question.identity_kind,
        "title": clip(question.text, TITLE_LIST),
        "project_label": project_line(question.project_label, question.host_id),
        "source_label": question.source_label,
        "state": question.state,
        "computer_only": question.computer_only,
        "reason": question.reason,
        "option_count": len(question.options),
        "age_label": format_age(age_ms(question.observed_at, now)),
    }


def task_item(task: Task, now: datetime) -> dict[str, Any]:
    return {
        "id": task.display_id,
        "task_id": task.task_id,
        "identity_kind": task.identity_kind,
        "title": clip(task.title, TITLE_LIST),
        "project_label": project_line(task.project_label, task.host_label),
        "source_label": task.source_label,
        "state": task.state,
        "state_label": STATE_LABEL.get(task.state, task.state),
        "note": task.note,
        "age_label": format_age(age_ms(task.observed_at, now)),
        "can_target": task.identity_kind == "stable" and task.task_id is not None,
    }


def quota_item(item: QuotaWindow, now: datetime) -> dict[str, Any]:
    pct_text = "—" if item.used_pct is None else f"{item.used_pct}%"
    return {
        "id": shared_quota_key(item.account_id, item.window_id),
        "account_id": item.account_id,
        "window_id": item.window_id,
        "account_label": item.account_label,
        "used_pct": item.used_pct,
        "used_label": "—" if item.used_pct is None else f"已用 {item.used_pct}%",
        "pct_text": pct_text,
        "reset_label": format_reset(item.reset_at, now),
        "status": item.status,
        "status_label": QUOTA_LABEL.get(item.status, item.status),
        "note": item.note,
        "age_label": format_age(age_ms(item.observed_at, now)),
        "metric": item.metric,
    }


def history_item(item: HistoryEvent) -> dict[str, Any]:
    return {
        "id": item.event_id,
        "question_id": item.question_id,
        "title": clip(item.summary, TITLE_LIST),
        "project_label": item.project_label,
        "source_label": item.source_label,
        "state": item.state,
        "state_label": HIST_LABEL.get(item.state, item.state),
        "occurred_at": isoformat(item.occurred_at),
        "can_act": False,
    }


def paged(
    type_name: str,
    items: list[T],
    cursor: str | None,
    limit: int,
    render: Callable[[T], dict[str, Any]],
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    chunk, nxt, total = page_of(items, cursor, limit)
    payload = {
        "items": [render(item) for item in chunk],
        "next_cursor": nxt,
        "total": total,
        "empty": total == 0,
    }
    if extra:
        payload.update(extra)
    encoded = dumps(payload)
    if len(encoded.encode("utf-8")) > 1800 and chunk:
        smaller, nxt2, _ = page_of(items, cursor, max(1, len(chunk) - 1))
        payload["items"] = [render(item) for item in smaller]
        payload["next_cursor"] = nxt2
        payload["shrunk"] = True
    return payload


def inbox_page(world: World, cursor: str | None, now: datetime | None = None) -> dict[str, Any]:
    clock = utc_now(now)
    return paged("inbox.page", world.questions, cursor, INBOX_PER_PAGE, lambda q: inbox_item(q, clock), {"can_reply": False})


def tasks_page(world: World, cursor: str | None, now: datetime | None = None) -> dict[str, Any]:
    clock = utc_now(now)
    return paged("tasks.page", world.tasks, cursor, TASKS_PER_PAGE, lambda t: task_item(t, clock))


def quotas_page(world: World, cursor: str | None, now: datetime | None = None) -> dict[str, Any]:
    clock = utc_now(now)
    items = visible_quotas(world)
    selected = None
    pick = _selected_quota(items)
    if pick:
        selected = quota_item(pick, clock)
    extra = {"selected": selected, "summed": False, "can_total": False}
    return paged("quotas.page", items, cursor, QUOTA_PER_PAGE, lambda q: quota_item(q, clock), extra)


def history_page(world: World, cursor: str | None, now: datetime | None = None) -> dict[str, Any]:
    rows = world.history[:50]
    return paged("history.page", rows, cursor, HISTORY_PER_PAGE, history_item, {"readonly": True, "can_act": False})


def text_pages(text: str) -> list[str]:
    if not text:
        return [""]
    return [text[i : i + TEXT_PAGE] for i in range(0, len(text), TEXT_PAGE)]


def question_detail(world: World, display_id: str, page: int, now: datetime | None = None) -> dict[str, Any]:
    clock = utc_now(now)
    found = next((q for q in world.questions if q.display_id == display_id or q.question_id == display_id), None)
    if found is None:
        raise ProtocolError("not_found", "question not found")
    pages = text_pages(found.text)
    index = min(max(page, 0), len(pages) - 1)
    item = inbox_item(found, clock)
    item["title"] = found.text if len(pages) == 1 else pages[index]
    return {
        **item,
        "text": pages[index],
        "text_page": index,
        "text_pages": len(pages),
        "options": list(found.options),
        "expires_at": found.expires_at,
        "allowed_actions": [],
        "task_id": found.task_id,
        "full_project": project_line(found.project_label, found.host_id),
    }


def task_detail(world: World, display_id: str, now: datetime | None = None) -> dict[str, Any]:
    clock = utc_now(now)
    found = next((t for t in world.tasks if t.display_id == display_id or t.task_id == display_id), None)
    if found is None:
        raise ProtocolError("not_found", "task not found")
    return {
        **task_item(found, clock),
        "title": found.title,
        "source_id": found.source_id,
        "host_id": found.host_id,
        "project_id": found.project_id,
        "observed_at": isoformat(found.observed_at) if found.observed_at else None,
    }


def quota_detail(world: World, account_id: str, window_id: str, now: datetime | None = None) -> dict[str, Any]:
    clock = utc_now(now)
    items = visible_quotas(world)
    found = next((q for q in items if q.account_id == account_id and q.window_id == window_id), None)
    if found is None:
        raise ProtocolError("not_found", "quota not found")
    siblings = [quota_item(q, clock) for q in items if q.account_id == account_id]
    return {
        **quota_item(found, clock),
        "windows": siblings,
        "reset_at": found.reset_at,
        "used": found.used,
        "limit": found.limit,
    }


def history_detail(world: World, event_id: str) -> dict[str, Any]:
    found = next((h for h in world.history if h.event_id == event_id), None)
    if found is None:
        raise ProtocolError("not_found", "history not found")
    return {
        **history_item(found),
        "title": found.summary,
        "answers": list(found.answers),
        "can_act": False,
        "replay": False,
    }
