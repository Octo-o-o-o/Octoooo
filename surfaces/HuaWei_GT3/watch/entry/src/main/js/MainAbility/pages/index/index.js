import router from "@system.router";
import { getJson } from "../../common/http.js";
import { applyFontStep, fontMap, dimMap } from "../../common/fontstep.js";

export default {
  data: {
    fontStep: 0,
    fontStepLabel: "0",
    fonts: fontMap(0),
    dims: dimMap(0),
    pendingCount: "—",
    headline: "正在读取",
    project: "",
    freshLine: "",
    freshClass: "meta"
  },
  onShow() {
    applyFontStep(this);
    this.reload();
  },
  reload() {
    var page = this;
    getJson("/v1/home", "home", function (env, cached) {
      var p = env.payload || {};
      var h = p.headline || {};
      var f = p.freshness || {};
      var c = p.connection || {};
      page.pendingCount = String(p.pending_count === undefined ? "—" : p.pending_count);
      page.headline = h.title || "空闲";
      page.project = h.project_label || "";
      page.freshLine = (c.desktop_label || "") + " · " + (c.source_label || "") + " · " + (f.age_label || "");
      if (cached) {
        page.freshLine = page.freshLine + " · 合成演示";
      }
      page.freshClass = f.stale ? "warn" : "meta";
    }, function () {
      page.headline = "电脑未连接";
      page.pendingCount = "—";
      page.freshClass = "warn";
      page.freshLine = "检查设置里的电脑地址";
    });
  },
  goInbox() {
    router.push({ uri: "pages/inbox/index" });
  },
  goTasks() {
    router.push({ uri: "pages/tasks/index" });
  },
  goQuota() {
    router.push({ uri: "pages/quota/index" });
  },
  goHistory() {
    router.push({ uri: "pages/history/index" });
  },
  goSettings() {
    router.push({ uri: "pages/settings/index" });
  }
};
