import router from "@system.router";
import { getBase, getJson, setBase } from "../../common/http.js";
import { applyFontStep, cycleStep, fontMap, dimMap } from "../../common/fontstep.js";
import { loadPages, savePages, pagesEffective, pageToggle, pageMove } from "../../common/pages.js";

export default {
  data: {
    fontStep: 0,
    fontStepLabel: "0",
    fonts: fontMap(0),
    dims: dimMap(0),
    url: "http://127.0.0.1:8791",
    status: "",
    pageRows: [],
    pageCfg: null
  },
  onShow() {
    var page = this;
    applyFontStep(page);
    getBase(function (url) {
      page.url = url;
    });
    loadPages(function (cfg) {
      page.pageCfg = cfg;
      page.refreshPageRows();
    });
    this.retry();
  },
  refreshPageRows() {
    var defs = pagesEffective(this.pageCfg || { order: [], hidden: {} });
    var rows = [];
    for (var i = 0; i < defs.length; i++) {
      rows.push({
        id: defs[i].id,
        title: defs[i].title,
        state: this.pageCfg && this.pageCfg.hidden[defs[i].id] ? "已隐藏" : "显示中",
        first: i === 0,
        last: i === defs.length - 1
      });
    }
    this.pageRows = rows;
  },
  persistPages() {
    var page = this;
    savePages(this.pageCfg, function () {
      page.refreshPageRows();
    });
  },
  togglePage(idx) {
    var row = this.pageRows[idx];
    if (!row || !this.pageCfg) {
      return;
    }
    pageToggle(this.pageCfg, row.id);
    this.persistPages();
  },
  movePageUp(idx) {
    var row = this.pageRows[idx];
    if (!row || !this.pageCfg) {
      return;
    }
    pageMove(this.pageCfg, row.id, -1);
    this.persistPages();
  },
  movePageDown(idx) {
    var row = this.pageRows[idx];
    if (!row || !this.pageCfg) {
      return;
    }
    pageMove(this.pageCfg, row.id, 1);
    this.persistPages();
  },
  goBridge() { router.push({ uri: "pages/bridge/index" }); },
  cycleFont() {
    var page = this;
    cycleStep(this.fontStep, function () {
      applyFontStep(page);
    });
  },
  useLocal() {
    var page = this;
    setBase("http://127.0.0.1:8791", function () {
      page.url = "http://127.0.0.1:8791";
      page.retry();
    });
  },
  retry() {
    var page = this;
    getJson("/v1/health", "home", function (env, cached) {
      var p = env.payload || {};
      page.status = cached ? "用的是本地缓存" : "已连接 · " + (p.scenario || "");
    }, function () {
      page.status = "电脑未连接";
    });
  },
  goBack() {
    router.back();
  }
};
