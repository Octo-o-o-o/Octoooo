"""合成世界。固定时钟，不含真实账号或任务。"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from .freshness import DEFAULT_STALE_MS
from .identity import project_identity, question_identity, task_identity
from .models import Connection, HistoryEvent, Host, Question, QuotaWindow, Source, Task, World

NOW = datetime(2026, 9, 9, 12, 0, tzinfo=timezone.utc)
SCENARIOS = (
    "pending_home",
    "tasks_0",
    "tasks_1",
    "tasks_3",
    "tasks_10",
    "quota_edges",
    "offline_desktop",
    "offline_source",
    "stale",
    "identity_collision",
    "shared_quota",
    "gone_source",
    "host_offline",
    "history_mixed",
    "empty_all",
)


def _task(
    *,
    source_id: str,
    host_id: str,
    remote_id: str | None,
    title: str,
    state: str,
    project_remote: str | None,
    project_label: str,
    host_label: str,
    source_label: str,
    observed_at: datetime | None,
    note: str = "",
    identity_kind: str | None = None,
) -> Task:
    task_id, kind = task_identity(source_id, host_id, remote_id)
    if identity_kind:
        kind = identity_kind
        if kind == "observation":
            task_id = None
    display = task_id or f"obs:task:{source_id}:{host_id}:{title[:12]}"
    return Task(
        task_id=task_id,
        display_id=display,
        source_id=source_id,
        host_id=host_id,
        project_id=project_identity(source_id, host_id, project_remote),
        title=title,
        state=state,
        observed_at=observed_at,
        identity_kind=kind,
        project_label=project_label,
        host_label=host_label,
        source_label=source_label,
        note=note,
    )


def _question(
    *,
    source_id: str,
    host_id: str,
    remote_id: str,
    revision: int,
    text: str,
    options: tuple[str, ...],
    project_remote: str,
    project_label: str,
    source_label: str,
    task: Task,
    observed_at: datetime | None,
    computer_only: bool = True,
    reason: str = "M1 只读，请回电脑处理",
    expires_at: str | None = None,
    state: str = "OPEN",
) -> Question:
    qid, kind = question_identity(source_id, host_id, remote_id, revision)
    return Question(
        question_id=qid,
        display_id=qid or f"obs:q:{remote_id}",
        revision=revision,
        task_id=task.task_id,
        project_id=project_identity(source_id, host_id, project_remote),
        text=text,
        options=options,
        expires_at=expires_at,
        allowed_actions=(),
        identity_kind=kind,
        state=state,
        source_id=source_id,
        host_id=host_id,
        project_label=project_label,
        source_label=source_label,
        computer_only=computer_only,
        reason=reason,
        observed_at=observed_at,
    )


def _hosts_live(now: datetime) -> list[Host]:
    return [
        Host("studio", "Mac Studio", "ok", now - timedelta(seconds=8)),
        Host("old-mbp", "旧笔记本", "stale", now - timedelta(hours=16)),
    ]


def _sources_live(now: datetime) -> list[Source]:
    seen = now - timedelta(seconds=8)
    return [
        Source("claude", "studio", "Claude · work", ("quota", "ask"), seen, "online", ("studio",)),
        Source("cursor", "studio", "Cursor · personal", ("quota",), seen, "online", ("studio",)),
    ]


def _quota_common(now: datetime) -> list[QuotaWindow]:
    seen = now - timedelta(seconds=8)
    return [
        QuotaWindow(
            "acct-claude-work",
            "5h",
            "used_pct",
            64,
            100,
            64,
            "2026-09-09T16:00:00Z",
            seen,
            "Claude · work",
            "claude",
            ("studio",),
            "quota",
            "fresh",
        ),
        QuotaWindow(
            "acct-claude-work",
            "7d",
            "used_pct",
            22,
            100,
            22,
            "2026-09-11T13:00:00Z",
            seen,
            "Claude · work",
            "claude",
            ("studio",),
            "quota",
            "fresh",
        ),
        QuotaWindow(
            "acct-cursor-personal",
            "month",
            "used_pct",
            100,
            100,
            100,
            "2026-09-12T02:00:00Z",
            seen,
            "Cursor · personal",
            "cursor",
            ("studio",),
            "quota",
            "cached",
            "缓存窗口，不是合计",
        ),
    ]


def _history(now: datetime) -> list[HistoryEvent]:
    return [
        HistoryEvent(
            "evt-1",
            "claude:studio:ask-old:r1",
            "claude:studio:proj-gt3",
            "是否继续生成测试",
            "source_received",
            now - timedelta(hours=2),
            "Claude",
            "HuaWei_GT3",
            ("继续",),
        ),
        HistoryEvent(
            "evt-2",
            "claude:studio:ask-lost:r1",
            "claude:studio:proj-gt3",
            "选择发布渠道",
            "unknown",
            now - timedelta(hours=5),
            "Claude",
            "HuaWei_GT3",
            ("商店",),
        ),
        HistoryEvent(
            "evt-3",
            "claude:studio:ask-exp:r2",
            "cursor:studio:proj-other",
            "旧题已过期",
            "expired",
            now - timedelta(days=1),
            "Claude",
            "other-app",
            (),
        ),
    ]


def build(name: str, *, now: datetime | None = None) -> World:
    clock = now or NOW
    if name not in SCENARIOS:
        raise KeyError(name)
    return _BUILDERS[name](clock)


def _pending_home(now: datetime) -> World:
    hosts = _hosts_live(now)
    seen = now - timedelta(seconds=8)
    migrate = _task(
        source_id="claude",
        host_id="studio",
        remote_id="task-migrate",
        title="等待确认数据库迁移",
        state="waiting_user",
        project_remote="proj-gt3",
        project_label="HuaWei_GT3",
        host_label="Mac Studio",
        source_label="Claude",
        observed_at=seen,
    )
    compile_task = _task(
        source_id="cursor",
        host_id="studio",
        remote_id="task-compile",
        title="正在编译手表工程",
        state="running",
        project_remote="proj-gt3",
        project_label="HuaWei_GT3",
        host_label="Mac Studio",
        source_label="Cursor",
        observed_at=seen,
    )
    done = _task(
        source_id="claude",
        host_id="studio",
        remote_id="task-docs",
        title="需求文档已写完",
        state="completed",
        project_remote="proj-gt3",
        project_label="HuaWei_GT3",
        host_label="Mac Studio",
        source_label="Claude",
        observed_at=seen,
    )
    q1 = _question(
        source_id="claude",
        host_id="studio",
        remote_id="ask-migrate",
        revision=2,
        text="是否在 HuaWei_GT3 仓库执行数据库迁移 scripts/migrate.sql？这会改本地合成库，不会动圆盘生产服务。",
        options=("执行迁移", "先导出备份", "取消"),
        project_remote="proj-gt3",
        project_label="HuaWei_GT3",
        source_label="Claude",
        task=migrate,
        observed_at=seen,
        expires_at="2026-09-09T13:00:00Z",
    )
    q2 = _question(
        source_id="claude",
        host_id="studio",
        remote_id="ask-channel",
        revision=1,
        text="下一封说明发给谁？",
        options=("只留在本机", "发给试用用户"),
        project_remote="proj-gt3",
        project_label="HuaWei_GT3",
        source_label="Claude",
        task=migrate,
        observed_at=seen,
    )
    return World(
        observed_at=seen,
        generated_at=now - timedelta(seconds=2),
        connection=Connection(),
        hosts=hosts,
        sources=_sources_live(now),
        quotas=_quota_common(now),
        tasks=[migrate, compile_task, done],
        questions=[q1, q2],
        history=_history(now),
        scenario="pending_home",
        note="合成数据，非真实 Agent",
    )


def _tasks_0(now: datetime) -> World:
    world = _pending_home(now)
    world.tasks = []
    world.questions = []
    world.scenario = "tasks_0"
    world.note = "暂无任务"
    return world


def _tasks_1(now: datetime) -> World:
    world = _pending_home(now)
    world.tasks = world.tasks[:1]
    world.questions = world.questions[:1]
    world.scenario = "tasks_1"
    return world


def _tasks_3(now: datetime) -> World:
    world = _pending_home(now)
    world.scenario = "tasks_3"
    return world


def _tasks_10(now: datetime) -> World:
    world = _pending_home(now)
    seen = now - timedelta(seconds=8)
    extra = []
    for i in range(7):
        extra.append(
            _task(
                source_id="claude",
                host_id="studio",
                remote_id=f"task-extra-{i}",
                title=f"后台检查 {i + 1}",
                state="running",
                project_remote=f"proj-{i}",
                project_label=f"proj-{i}",
                host_label="Mac Studio",
                source_label="Claude",
                observed_at=seen,
            )
        )
    world.tasks = world.tasks + extra
    world.scenario = "tasks_10"
    return world


def _quota_edges(now: datetime) -> World:
    seen = now - timedelta(seconds=8)
    unknown_time = None
    quotas = [
        QuotaWindow(
            "acct-zero",
            "5h",
            "used_pct",
            0,
            100,
            0,
            "2026-09-09T18:00:00Z",
            seen,
            "Kimi · work",
            "kimi",
            ("studio",),
            "quota",
            "fresh",
        ),
        QuotaWindow(
            "acct-full",
            "month",
            "used_pct",
            100,
            100,
            100,
            "2026-09-12T02:00:00Z",
            seen,
            "Cursor · personal",
            "cursor",
            ("studio",),
            "quota",
            "fresh",
        ),
        QuotaWindow(
            "acct-unknown",
            "5h",
            "used_pct",
            17,
            100,
            17,
            None,
            unknown_time,
            "Ghost · ?",
            "ghost",
            ("ghost",),
            "quota",
            "unknown",
            "主机归属未知，不冒充新鲜",
        ),
        QuotaWindow(
            "acct-stale",
            "5h",
            "used_pct",
            88,
            100,
            88,
            "2026-09-09T16:00:00Z",
            now - timedelta(minutes=10),
            "Old · laptop",
            "old",
            ("old-mbp",),
            "quota",
            "stale",
            "旧数据",
            sla_ms=DEFAULT_STALE_MS,
        ),
        QuotaWindow(
            "acct-error",
            "unknown",
            "used_pct",
            None,
            None,
            None,
            None,
            seen,
            "Gemini · work",
            "gemini",
            ("studio",),
            "quota",
            "unavailable",
            "采集失败，不是 0%",
        ),
        QuotaWindow(
            "acct-empty",
            "unknown",
            "used_pct",
            None,
            None,
            None,
            None,
            seen,
            "GLM · work",
            "glm",
            ("studio",),
            "quota",
            "empty",
            "缺失，不是 0%",
        ),
    ]
    world = _pending_home(now)
    world.quotas = quotas
    world.scenario = "quota_edges"
    world.note = "0/100/未知/过期/不可用分开，不相加"
    return world


def _offline_desktop(now: datetime) -> World:
    world = _pending_home(now)
    world.connection = Connection(desktop="offline", phone="not_in_path", source="online")
    world.scenario = "offline_desktop"
    world.note = "电脑未连接；缓存阅读，不能回复"
    return world


def _offline_source(now: datetime) -> World:
    world = _pending_home(now)
    world.connection = Connection(desktop="online", phone="not_in_path", source="unavailable")
    world.scenario = "offline_source"
    world.note = "数据源不可用"
    return world


def _stale(now: datetime) -> World:
    old = now - timedelta(seconds=90)
    world = _pending_home(now)
    world.observed_at = old
    for i, task in enumerate(world.tasks):
        world.tasks[i] = Task(**{**task.__dict__, "observed_at": old, "note": "采集已过期，不冒充实时"})
    world.scenario = "stale"
    world.note = "采集已过期，不冒充实时"
    return world


def _identity_collision(now: datetime) -> World:
    seen = now - timedelta(seconds=8)
    a = _task(
        source_id="claude",
        host_id="studio",
        remote_id="task-a",
        title="fix tests",
        state="running",
        project_remote="proj-111",
        project_label="app",
        host_label="Mac Studio",
        source_label="Claude",
        observed_at=seen,
    )
    b = _task(
        source_id="claude",
        host_id="old-mbp",
        remote_id="task-b",
        title="fix tests",
        state="running",
        project_remote="proj-222",
        project_label="app",
        host_label="旧笔记本",
        source_label="Claude",
        observed_at=now - timedelta(hours=16),
        note="同名文件夹，不同主机",
    )
    c = _task(
        source_id="claude",
        host_id="studio",
        remote_id=None,
        title="fix tests",
        state="unknown",
        project_remote=None,
        project_label="app",
        host_label="Mac Studio",
        source_label="Claude",
        observed_at=seen,
        note="无稳定 task ID，仅观察",
        identity_kind="observation",
    )
    world = _pending_home(now)
    world.tasks = [a, b, c]
    world.questions = []
    world.scenario = "identity_collision"
    world.note = "标题和文件夹不能当身份"
    return world


def _shared_quota(now: datetime) -> World:
    world = _pending_home(now)
    seen = now - timedelta(seconds=8)
    duplicate = QuotaWindow(
        "acct-claude-work",
        "5h",
        "used_pct",
        64,
        100,
        64,
        "2026-09-09T16:00:00Z",
        seen,
        "Claude · work",
        "claude",
        ("studio",),
        "quota",
        "fresh",
        "重复订阅，应被去重",
    )
    world.quotas = [world.quotas[0], duplicate, world.quotas[1]]
    world.scenario = "shared_quota"
    return world


def _gone_source(now: datetime) -> World:
    world = _pending_home(now)
    task = world.tasks[1]
    world.tasks[1] = Task(
        **{
            **task.__dict__,
            "state": "unknown",
            "note": "来源已消失，不是完成",
        }
    )
    world.sources[0] = Source(**{**world.sources[0].__dict__, "status": "gone"})
    world.scenario = "gone_source"
    world.note = "来源消失不是完成"
    return world


def _host_offline(now: datetime) -> World:
    world = _pending_home(now)
    world.hosts[0] = Host("studio", "Mac Studio", "offline", now - timedelta(minutes=3))
    task = world.tasks[1]
    world.tasks[1] = Task(**{**task.__dict__, "state": "unknown", "note": "主机离线，不是失败"})
    world.connection = Connection(desktop="online", phone="not_in_path", source="offline")
    world.scenario = "host_offline"
    world.note = "主机离线不是失败"
    return world


def _history_mixed(now: datetime) -> World:
    world = _pending_home(now)
    extra = [
        HistoryEvent(
            "evt-4",
            "claude:studio:ask-4:r1",
            "claude:studio:proj-gt3",
            "已发送尚未确认",
            "sent",
            now - timedelta(minutes=20),
            "Claude",
            "HuaWei_GT3",
            ("方案 A",),
        ),
        HistoryEvent(
            "evt-5",
            "claude:studio:ask-5:r1",
            "claude:studio:proj-gt3",
            "用户取消",
            "cancelled",
            now - timedelta(minutes=40),
            "Claude",
            "HuaWei_GT3",
            (),
        ),
        HistoryEvent(
            "evt-6",
            "claude:studio:ask-6:r1",
            "claude:studio:proj-gt3",
            "转交失败",
            "failed",
            now - timedelta(hours=3),
            "Claude",
            "HuaWei_GT3",
            ("否",),
        ),
    ]
    world.history = extra + world.history
    world.scenario = "history_mixed"
    return world


def _empty_all(now: datetime) -> World:
    return World(
        observed_at=now - timedelta(seconds=8),
        generated_at=now - timedelta(seconds=1),
        connection=Connection(),
        hosts=_hosts_live(now),
        sources=_sources_live(now),
        quotas=[],
        tasks=[],
        questions=[],
        history=[],
        scenario="empty_all",
        note="空列表",
    )


_BUILDERS = {
    "pending_home": _pending_home,
    "tasks_0": _tasks_0,
    "tasks_1": _tasks_1,
    "tasks_3": _tasks_3,
    "tasks_10": _tasks_10,
    "quota_edges": _quota_edges,
    "offline_desktop": _offline_desktop,
    "offline_source": _offline_source,
    "stale": _stale,
    "identity_collision": _identity_collision,
    "shared_quota": _shared_quota,
    "gone_source": _gone_source,
    "host_offline": _host_offline,
    "history_mixed": _history_mixed,
    "empty_all": _empty_all,
}
