import router from "@system.router";
import { getJson } from "../../common/http.js";
import { applyFontStep, fontMap, dimMap } from "../../common/fontstep.js";

export default {
  data: {
    fontStep: 0,
    fontStepLabel: "0",
    fonts: fontMap(0),
    dims: dimMap(0),
    kind: "inbox",
    id: "",
    source: "",
    title: "",
    project: "",
    stateLine: "",
    reason: "只读，请回电脑处理",
    options: []
  },
  onInit() {
    this.kind = this.kind || "inbox";
    this.id = this.id || "";
  },
  onShow() {
    applyFontStep(this, null, null, { header: 144, list: 160 });
    var page = this;
    var path = "/v1/inbox/" + encodeURIComponent(this.id);
    var key = "inbox";
    if (this.kind === "tasks") {
      path = "/v1/tasks/" + encodeURIComponent(this.id);
      key = "tasks";
    } else if (this.kind === "quota") {
      path = "/v1/quotas/" + this.id;
      key = "quotas";
    } else if (this.kind === "history") {
      path = "/v1/history/" + encodeURIComponent(this.id);
      key = "history";
    }
    getJson(path, key, function (env) {
      var p = env.payload || {};
      if (key !== "inbox" && key !== "tasks" && p.items) {
        page.title = p.selected ? p.selected.account_label : "用量";
        page.stateLine = p.selected ? p.selected.status_label : "";
        page.options = [];
        return;
      }
      page.source = p.source_label || p.state_label || "";
      page.title = p.title || p.text || "";
      page.project = p.full_project || p.project_label || "";
      page.stateLine = (p.state_label || p.reason || "") + (p.note ? " · " + p.note : "");
      page.reason = p.reason || "只读，请回电脑处理。历史没有执行按钮。";
      page.options = p.options || p.answers || [];
    }, function () {
      page.title = "无法打开";
      page.reason = "电脑未连接";
    });
  },
  goBack() {
    router.back();
  }
};
