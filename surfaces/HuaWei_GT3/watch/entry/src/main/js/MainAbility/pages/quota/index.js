import router from "@system.router";
import { getJson } from "../../common/http.js";
import { applyFontStep, fontMap, dimMap } from "../../common/fontstep.js";

export default {
  data: {
    fontStep: 0,
    fontStepLabel: "0",
    fonts: fontMap(0),
    dims: dimMap(0),
    pct: "—",
    pctClass: "pct-muted",
    label: "没有选中窗口",
    hint: "不同来源不相加",
    items: [],
    moreLabel: "",
    nextCursor: ""
  },
  onShow() {
    applyFontStep(this, null, null, { header: 195, list: 180 });
    this.load("");
  },
  more() {
    if (this.nextCursor) {
      this.load(this.nextCursor);
    }
  },
  load(cursor) {
    var page = this;
    var path = cursor ? "/v1/quotas?cursor=" + cursor : "/v1/quotas";
    getJson(path, "quotas", function (env) {
      var payload = env.payload || {};
      var sel = payload.selected;
      if (sel) {
        var hasPct = sel.used_pct !== null && sel.used_pct !== undefined && sel.status !== "unknown" && sel.status !== "unavailable" && sel.status !== "empty";
        page.pct = hasPct ? sel.used_pct + "%" : "—";
        page.pctClass = !hasPct || sel.status === "stale" ? "pct-muted" : (sel.used_pct >= 90 ? "pct-warn" : "pct");
        page.label = sel.account_label || "";
        page.hint = (sel.window_id || "") + " · " + (sel.status_label || "") + " · 重置 " + (sel.reset_label || "—");
      } else {
        page.pct = "—";
        page.pctClass = "pct-muted";
        page.label = "没有可画的额度";
      }
      var rows = payload.items || [];
      var mapped = [];
      for (var i = 0; i < rows.length; i++) {
        mapped.push({
          account_id: rows[i].account_id,
          window_id: rows[i].window_id,
          title: (rows[i].account_label || "") + " · " + (rows[i].pct_text || "—"),
          meta: (rows[i].window_id || "") + " · " + (rows[i].status_label || "") + " · " + (rows[i].age_label || "")
        });
      }
      page.items = mapped;
      page.nextCursor = payload.next_cursor || "";
      page.moreLabel = page.nextCursor ? "更多" : "";
    }, function () {
      page.label = "电脑未连接";
      page.items = [];
    });
  },
  openAt(idx) {
    var item = this.items[idx];
    if (!item) {
      return;
    }
    router.push({
      uri: "pages/item/index",
      params: { kind: "quota", id: item.account_id + "/" + item.window_id }
    });
  },
  goBack() {
    router.back();
  }
};
