import fetch from "@system.fetch";
import storage from "@system.storage";
import fallback from "./fallback.js";

var DEFAULT_URL = "http://127.0.0.1:8791";

export function getBase(cb) {
  storage.get({
    key: "base_url",
    success: function (data) {
      cb(data || DEFAULT_URL);
    },
    fail: function () {
      cb(DEFAULT_URL);
    }
  });
}

export function setBase(url, cb) {
  storage.set({
    key: "base_url",
    value: url,
    success: function () {
      if (cb) {
        cb(true);
      }
    },
    fail: function () {
      if (cb) {
        cb(false);
      }
    }
  });
}

export function fallbackBundle() {
  return fallback;
}

export function getJson(path, key, success, fail) {
  getBase(function (base) {
    fetch.fetch({
      url: base + path,
      method: "GET",
      responseType: "json",
      success: function (resp) {
        var data = resp.data;
        if (typeof data === "string") {
          try {
            data = JSON.parse(data);
          } catch (e) {
            useFallback(key, success, fail);
            return;
          }
        }
        if (!data || data.type === "error") {
          useFallback(key, success, fail);
          return;
        }
        success(data, false);
      },
      fail: function () {
        useFallback(key, success, fail);
      }
    });
  });
}

function useFallback(key, success, fail) {
  if (fallback && fallback[key]) {
    success(fallback[key], true);
    return;
  }
  fail("电脑未连接");
}
