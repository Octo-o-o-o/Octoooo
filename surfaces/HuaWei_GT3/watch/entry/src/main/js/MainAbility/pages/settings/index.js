import router from "@system.router";
import { getBase, getJson, setBase } from "../../common/http.js";

export default {
  data: {
    url: "http://127.0.0.1:8791",
    status: ""
  },
  onShow() {
    var page = this;
    getBase(function (url) {
      page.url = url;
    });
    this.retry();
  },
  goBridge() { router.push({ uri: "pages/bridge/index" }); },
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
