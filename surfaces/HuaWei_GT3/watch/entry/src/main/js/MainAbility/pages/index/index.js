import router from "@system.router";
import { getJson } from "../../common/http.js";
import { applyFontStep, fontMap, dimMap } from "../../common/fontstep.js";
import { loadPages, pagesVisible } from "../../common/pages.js";
import {
  AOD_IDLE_MS,
  deriveWatchStandby,
  formatStandbyClock,
  resolveStandbyTap,
  standbyClockFontSize
} from "../../common/standby.js";

export default {
  data: {
    fontStep: 0,
    fontStepLabel: "0",
    fonts: fontMap(0),
    dims: dimMap(0),
    navPages: [],
    navHeight: 148,
    pendingCount: "—",
    headline: "正在读取",
    project: "",
    freshLine: "",
    freshClass: "meta",
    mode: "standby",
    aod: false,
    isAod: false,
    isStandbyGlance: true,
    isOverview: false,
    screenClass: "screen",
    clockFont: 82,
    clockText: "--:--",
    dateLine: "等待校时",
    orbitPadLeft: 0,
    orbitPadTop: 0,
    dotClass: "dial-dot-online",
    quotaLine: "",
    quotaClass: "dial-quota-muted",
    aodBeacon: false,
    presenceText: "",
    presenceClass: "dial-south-quiet",
    canOpenInbox: false,
    minuteTimer: null,
    aodTimer: null
  },
  onShow() {
    var page = this;
    applyFontStep(this);
    this.clockFont = standbyClockFontSize(this.fontStep);
    this.syncModeFlags();
    this.tickClock();
    this.startMinuteCadence();
    this.armAodTimer();
    this.reload();
    loadPages(function (cfg) {
      var list = pagesVisible(cfg);
      page.navPages = list;
      var rows = Math.ceil(list.length / 2) || 1;
      page.navHeight = rows * (page.dims.cell + 8) + 8;
      page.clockFont = standbyClockFontSize(page.fontStep);
    });
  },
  onHide() {
    this.clearTimers();
  },
  onDestroy() {
    this.clearTimers();
  },
  clearTimers() {
    if (this.minuteTimer !== null) {
      clearTimeout(this.minuteTimer);
      this.minuteTimer = null;
    }
    if (this.aodTimer !== null) {
      clearTimeout(this.aodTimer);
      this.aodTimer = null;
    }
  },
  syncModeFlags() {
    this.isAod = this.mode === "standby" && Boolean(this.aod);
    this.isStandbyGlance = this.mode === "standby" && !this.aod;
    this.isOverview = this.mode === "overview";
    this.screenClass = this.isAod ? "screen-aod" : "screen";
    this.clockFont = standbyClockFontSize(this.fontStep);
  },
  tickClock() {
    var snap = formatStandbyClock(new Date());
    this.clockText = snap.clock;
    this.dateLine = snap.dateLine;
    this.orbitPadLeft = snap.orbitX < 0 ? 0 : snap.orbitX * 2;
    this.orbitPadTop = snap.orbitY < 0 ? 0 : snap.orbitY * 2;
  },
  startMinuteCadence() {
    var page = this;
    if (this.minuteTimer !== null) {
      clearTimeout(this.minuteTimer);
    }
    var now = Date.now();
    var delayMs = 60000 - (now % 60000);
    if (delayMs < 1000) {
      delayMs = 1000;
    }
    this.minuteTimer = setTimeout(function () {
      page.tickClock();
      page.startMinuteCadence();
    }, delayMs);
  },
  armAodTimer() {
    var page = this;
    if (this.aodTimer !== null) {
      clearTimeout(this.aodTimer);
      this.aodTimer = null;
    }
    if (this.mode !== "standby" || this.aod) {
      return;
    }
    this.aodTimer = setTimeout(function () {
      page.aod = true;
      page.syncModeFlags();
    }, AOD_IDLE_MS);
  },
  applyStandbyModel(derived) {
    this.dotClass = derived.dotClass;
    this.quotaLine = derived.quotaLine;
    this.quotaClass = derived.quotaClass;
    this.aodBeacon = derived.aodBeacon;
    this.presenceText = derived.presenceText;
    this.presenceClass = derived.presenceClass;
    this.canOpenInbox = derived.canOpenInbox;
  },
  reload() {
    var page = this;
    getJson("/v1/home", "home", function (env, cached) {
      var p = env.payload || {};
      var h = p.headline || {};
      var f = p.freshness || {};
      var c = p.connection || {};
      var derived = deriveWatchStandby(env, cached, false);
      page.applyStandbyModel(derived);
      if (derived.revokedOrCollision) {
        page.pendingCount = "—";
        page.headline = p.scenario === "identity_collision" ? "身份待核对" : "尚未授权";
        page.project = "";
        page.freshLine = "";
        page.freshClass = "meta";
        return;
      }
      page.pendingCount = String(p.pending_count === undefined ? "—" : p.pending_count);
      page.headline = h.title || "空闲";
      page.project = h.project_label || "";
      page.freshLine = (c.desktop_label || "") + " · " + (c.source_label || "") + " · " + (f.age_label || "");
      if (cached) {
        page.freshLine = page.freshLine + " · 合成演示";
      }
      page.freshClass = f.stale ? "warn" : "meta";
    }, function () {
      var derived = deriveWatchStandby(null, false, true);
      page.applyStandbyModel(derived);
      page.headline = "电脑未连接";
      page.pendingCount = "—";
      page.freshClass = "warn";
      page.freshLine = "检查设置里的电脑地址";
    });
  },
  dispatchTap(target) {
    var next = resolveStandbyTap({
      mode: this.mode,
      aod: this.aod,
      canOpenInbox: this.canOpenInbox
    }, target);
    this.mode = next.mode;
    this.aod = next.aod;
    this.syncModeFlags();
    if (next.resetAodTimer) {
      this.armAodTimer();
    } else if (this.aodTimer !== null) {
      clearTimeout(this.aodTimer);
      this.aodTimer = null;
    }
    if (next.route) {
      router.push({ uri: next.route });
    }
  },
  tapScreen() {
    this.dispatchTap("screen");
  },
  tapPresence() {
    this.dispatchTap("presence");
  },
  tapQuota() {
    this.dispatchTap("quota");
  },
  enterOverview() {
    this.dispatchTap("enter_overview");
  },
  enterAod() {
    this.dispatchTap("enter_aod");
  },
  enterStandby() {
    this.dispatchTap("enter_standby");
  },
  openInboxDirect() {
    router.push({ uri: "pages/inbox/index" });
  },
  go(idx) {
    var item = this.navPages[idx];
    if (!item) {
      return;
    }
    router.push({ uri: item.uri });
  },
  goSettings() {
    router.push({ uri: "pages/settings/index" });
  }
};
