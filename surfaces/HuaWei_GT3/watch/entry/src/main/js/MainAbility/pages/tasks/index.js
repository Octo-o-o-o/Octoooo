import router from "@system.router";
import { getJson } from "../../common/http.js";
import { applyFontStep, fontMap, dimMap } from "../../common/fontstep.js";

export default {
  data: {
    fontStep: 0,
    fontStepLabel: "0",
    fonts: fontMap(0),
    dims: dimMap(0),
    items: [],
    total: "0",
    empty: "",
    moreLabel: "",
    nextCursor: ""
  },
  onShow() {
    applyFontStep(this, null, null, { header: 94, list: 300 });
    this.load("");
  },
  more() {
    if (this.nextCursor) {
      this.load(this.nextCursor);
    }
  },
  load(cursor) {
    var page = this;
    var path = cursor ? "/v1/tasks?cursor=" + cursor : "/v1/tasks";
    getJson(path, "tasks", function (env) {
      var payload = env.payload || {};
      var rows = payload.items || [];
      page.total = String(payload.total || 0);
      page.empty = rows.length ? "" : "暂无任务";
      var mapped = [];
      for (var i = 0; i < rows.length; i++) {
        mapped.push({
          id: rows[i].id,
          title: rows[i].title,
          meta: (rows[i].state_label || "") + " · " + (rows[i].project_label || "") + " · " + (rows[i].age_label || "")
        });
      }
      page.items = mapped;
      page.nextCursor = payload.next_cursor || "";
      page.moreLabel = page.nextCursor ? "更多" : "";
    }, function () {
      page.empty = "电脑未连接";
      page.items = [];
    });
  },
  openAt(idx) {
    var item = this.items[idx];
    if (!item) {
      return;
    }
    router.push({ uri: "pages/item/index", params: { kind: "tasks", id: item.id } });
  },
  goBack() {
    router.back();
  }
};
