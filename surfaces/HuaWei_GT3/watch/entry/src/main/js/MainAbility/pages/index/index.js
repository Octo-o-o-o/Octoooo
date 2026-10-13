import router from "@system.router";
import { getJson } from "../../common/http.js";
import { applyFontStep, fontMap, dimMap } from "../../common/fontstep.js";
import { loadPages, pagesVisible } from "../../common/pages.js";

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
    freshClass: "meta"
  },
  onShow() {
    applyFontStep(this);
    this.reload();
    var page = this;
    loadPages(function (cfg) {
      var list = pagesVisible(cfg);
      page.navPages = list;
      var rows = Math.ceil(list.length / 2) || 1;
      page.navHeight = rows * (page.dims.cell + 8) + 8;
    });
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
