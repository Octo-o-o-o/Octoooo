/* GT3 腕上掠影（Wrist Horology）待机状态与两段唤醒纯逻辑模块。
   不依赖 @system.*，可同时在 Lite Wearable 运行时与 Node 单元测试中加载。 */

export var MIN_SYNCED_YEAR = 2025;
export var AOD_IDLE_MS = 300000;
export var QUOTA_WARN_PCT = 90;

var WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
var ORBIT = [
  [0, -3],
  [2, -2],
  [3, 0],
  [2, 2],
  [0, 3],
  [-2, 2],
  [-3, 0],
  [-2, -2]
];

function pad2(n) {
  return n < 10 ? "0" + n : "" + n;
}

export function standbyClockFontSize(step) {
  var s = parseInt(step, 10);
  if (isNaN(s)) {
    s = 0;
  }
  if (s <= -1) {
    return 74;
  }
  if (s === 0) {
    return 82;
  }
  if (s === 1) {
    return 85;
  }
  return 88;
}

export function formatStandbyClock(nowDate) {
  var d = nowDate instanceof Date ? nowDate : new Date();
  if (isNaN(d.getTime()) || d.getFullYear() < MIN_SYNCED_YEAR) {
    return {
      synced: false,
      clock: "--:--",
      dateLine: "等待校时",
      orbitX: 0,
      orbitY: 0
    };
  }
  var hours = d.getHours();
  var minutes = d.getMinutes();
  var slot = ((hours * 60 + minutes) % ORBIT.length + ORBIT.length) % ORBIT.length;
  var pair = ORBIT[slot];
  return {
    synced: true,
    clock: pad2(hours) + ":" + pad2(minutes),
    dateLine: (d.getMonth() + 1) + "月" + d.getDate() + "日 周" + WEEKDAYS[d.getDay()],
    orbitX: pair[0],
    orbitY: pair[1]
  };
}

export function shortQuotaAccount(label) {
  if (!label || typeof label !== "string") {
    return "额度";
  }
  var idx = label.indexOf("·");
  var head = idx >= 0 ? label.slice(0, idx) : label;
  var trimmed = head.replace(/^\s+|\s+$/g, "");
  return trimmed || "额度";
}

export function deriveWatchStandby(env, cached, fetchFailed) {
  if (fetchFailed || !env || env.type === "error" || !env.payload) {
    var errCode = env && env.payload && env.payload.code ? env.payload.code : "";
    var isRevokedErr = errCode === "unauthorized" || errCode === "revoked" || errCode === "forbidden";
    return {
      revokedOrCollision: isRevokedErr,
      dotClass: "dial-dot-warn",
      quotaLine: isRevokedErr ? "" : "离线",
      quotaClass: "dial-quota-muted",
      quotaPct: null,
      pendingNum: 0,
      aodBeacon: false,
      presenceText: isRevokedErr ? "" : "离线 · 检查连接",
      presenceClass: isRevokedErr ? "dial-south-quiet" : "dial-south-warn",
      canOpenInbox: false
    };
  }

  var p = env.payload || {};
  var c = p.connection || {};
  var f = p.freshness || {};
  var scenario = p.scenario || "";

  // E5: Identity collision or revocation clears stale residue immediately (0ms).
  if (scenario === "identity_collision" || p.revoked === true || p.authorized === false) {
    return {
      revokedOrCollision: true,
      dotClass: "dial-dot-warn",
      quotaLine: "",
      quotaClass: "dial-quota-muted",
      quotaPct: null,
      pendingNum: 0,
      aodBeacon: false,
      presenceText: scenario === "identity_collision" ? "身份待核对" : "",
      presenceClass: "dial-south-quiet",
      canOpenInbox: false
    };
  }

  var offline =
    c.desktop === "offline" ||
    c.source === "offline" ||
    c.source === "unavailable" ||
    f.status === "offline" ||
    f.status === "unavailable";
  var stale = Boolean(f.stale || f.status === "stale" || cached);
  var pendingNum = typeof p.pending_count === "number" && p.pending_count > 0 ? Math.floor(p.pending_count) : 0;

  // E4: Primary quota indicator (never invent 0% for null/unknown; >=90% tints warm amber #F4B96B).
  var q = p.quota_hint;
  var quotaLine = "额度 —";
  var quotaClass = "dial-quota-muted";
  var quotaPct = null;
  if (q) {
    var acct = shortQuotaAccount(q.account_label);
    var qUnknown =
      q.used_pct === null ||
      q.used_pct === undefined ||
      q.status === "unknown" ||
      q.status === "unavailable" ||
      q.status === "empty";
    if (qUnknown) {
      quotaLine = acct + " —";
      quotaClass = "dial-quota-muted";
    } else {
      quotaPct = q.used_pct;
      quotaLine = acct + " " + q.used_pct + "%" + (q.status === "stale" ? " 旧" : "");
      if (q.status === "stale" || offline) {
        quotaClass = "dial-quota-muted";
      } else if (q.used_pct >= QUOTA_WARN_PCT) {
        quotaClass = "dial-quota-warn";
      } else {
        quotaClass = "dial-quota";
      }
    }
  }

  var dotClass = offline || stale ? "dial-dot-warn" : "dial-dot-online";
  var presenceText = "";
  var presenceClass = "dial-south-quiet";
  var canOpenInbox = pendingNum > 0;
  var aodBeacon = pendingNum > 0;

  if (offline) {
    presenceText = pendingNum > 0 ? "● " + pendingNum + " 待确认 · 离线" : "离线 · 旧采样";
    presenceClass = "dial-south-warn";
  } else if (stale) {
    presenceText = pendingNum > 0 ? "● " + pendingNum + " 待确认 · 旧采样" : "旧采样";
    presenceClass = pendingNum > 0 ? "dial-south-copper" : "dial-south-warn";
  } else if (pendingNum > 0) {
    presenceText = "● " + pendingNum + " 待确认";
    presenceClass = "dial-south-copper";
  }

  return {
    revokedOrCollision: false,
    dotClass: dotClass,
    quotaLine: quotaLine,
    quotaClass: quotaClass,
    quotaPct: quotaPct,
    pendingNum: pendingNum,
    aodBeacon: aodBeacon,
    presenceText: presenceText,
    presenceClass: presenceClass,
    canOpenInbox: canOpenInbox
  };
}

export function resolveStandbyTap(state, target) {
  var currentMode = state && state.mode === "overview" ? "overview" : "standby";
  var inAod = Boolean(state && state.aod);
  var canOpenInbox = Boolean(state && state.canOpenInbox);

  // Two-stage AOD wake: 1st tap on pure-black AOD ONLY wakes to Active Glance without navigating.
  if (currentMode === "standby" && inAod) {
    return {
      mode: "standby",
      aod: false,
      route: null,
      resetAodTimer: true
    };
  }

  if (target === "enter_aod") {
    return {
      mode: "standby",
      aod: true,
      route: null,
      resetAodTimer: false
    };
  }

  if (target === "enter_standby") {
    return {
      mode: "standby",
      aod: false,
      route: null,
      resetAodTimer: true
    };
  }

  if (target === "enter_overview") {
    return {
      mode: "overview",
      aod: false,
      route: null,
      resetAodTimer: false
    };
  }

  if (target === "presence") {
    if (canOpenInbox) {
      return {
        mode: "standby",
        aod: false,
        route: "pages/inbox/index",
        resetAodTimer: true
      };
    }
    return {
      mode: "overview",
      aod: false,
      route: null,
      resetAodTimer: false
    };
  }

  if (target === "quota") {
    return {
      mode: "standby",
      aod: false,
      route: "pages/quota/index",
      resetAodTimer: true
    };
  }

  return {
    mode: "overview",
    aod: false,
    route: null,
    resetAodTimer: false
  };
}
