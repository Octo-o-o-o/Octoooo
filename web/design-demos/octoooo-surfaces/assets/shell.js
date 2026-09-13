/* ============================================================
   Octoooo · 多端概念 Demo — 场景切换外壳
   页面约定:
     - window.OCTO_DEVICE = { name: "iPhone Air", note: "6.5\"" }
     - window.OCTO_SCENES = [{ id, t, d, group: "flow"|"usage" }, ...]
     - 每个场景是 <section class="scene" data-scene="id">
   URL: page.html#scene-id ; 嵌入总览墙时加 ?embed=1
   ============================================================ */
(function () {
  var scenes = window.OCTO_SCENES || [];
  var device = window.OCTO_DEVICE || { name: "" };

  if (/[?&]embed=1/.test(location.search)) document.body.classList.add("embed");

  function qsa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  var els = qsa(".scene[data-scene]");
  var order = scenes.map(function (s) { return s.id; }).filter(function (id) {
    return els.some(function (e) { return e.dataset.scene === id; });
  });

  function current() {
    var h = (location.hash || "").replace(/^#\/?/, "");
    return order.indexOf(h) >= 0 ? h : order[0];
  }

  var capT, capD, chipEls = {};
  var historyStack = [];

  /* 场景内 SVG 环描绘动画(进入场景时弧段从 0 长到目标值;墨水页由 .ink 规则禁用) */
  function animateRings(sceneEl) {
    if (!sceneEl) return;
    qsa(".ring-fg", sceneEl).forEach(function (c) {
      var parts = (c.getAttribute("stroke-dasharray") || "").split(/\s+/).map(parseFloat);
      if (parts.length < 2 || !isFinite(parts[0])) return;
      var total = parts[0] + parts[1];
      try {
        c.animate(
          [{ strokeDashoffset: total }, { strokeDashoffset: 0 }],
          { duration: 900, easing: "cubic-bezier(0.25, 0.8, 0.3, 1)", fill: "backwards" }
        );
      } catch { /* 老内核静默降级 */ }
    });
  }

  function activate(id, push) {
    if (window.OCTO_SURFACE_GATE) id = window.OCTO_SURFACE_GATE(id);
    els.forEach(function (e) {
      e.classList.toggle("active", e.dataset.scene === id);
    });
    Object.keys(chipEls).forEach(function (k) {
      chipEls[k].classList.toggle("on", k === id);
    });
    var meta = null;
    scenes.forEach(function (s) { if (s.id === id) meta = s; });
    if (meta && capT) {
      capT.innerHTML =
        '<span class="idx">' + String(order.indexOf(id) + 1).padStart(2, "0") +
        " / " + String(order.length).padStart(2, "0") + "</span>" + meta.t;
      capD.textContent = meta.d || "";
    }
    if (push !== false) history.replaceState(null, "", "#" + id);
    var active = els.filter(function (e) { return e.dataset.scene === id; })[0];
    animateRings(active);
    if (active) active.dispatchEvent(new CustomEvent("scene:enter", { bubbles: false }));
  }

  /* 元素级导航:data-goto="场景" 点击直达,data-goback 返回上一场景(保留上下文) */
  document.addEventListener("click", function (ev) {
    var back = ev.target.closest("[data-goback]");
    if (back) {
      var prev = historyStack.pop();
      if (prev) { activate(prev); ev.preventDefault(); }
      return;
    }
    var t = ev.target.closest("[data-goto]");
    if (t && order.indexOf(t.dataset.goto) >= 0) {
      if (current() !== t.dataset.goto) historyStack.push(current());
      activate(t.dataset.goto);
      ev.preventDefault();
    }
  });

  function step(dir) {
    var i = order.indexOf(current());
    var n = (i + dir + order.length) % order.length;
    activate(order[n]);
  }

  /* 自动巡展:每 3.2s 前进一幕,任意手动操作即停 */
  var tourTimer = null, tourBtn = null;
  function stopTour() {
    if (tourTimer) { clearInterval(tourTimer); tourTimer = null; }
    if (tourBtn) { tourBtn.textContent = "▶"; tourBtn.title = "自动巡展"; tourBtn.classList.remove("on-tour"); }
  }
  function toggleTour() {
    if (tourTimer) { stopTour(); return; }
    if (tourBtn) { tourBtn.textContent = "⏸"; tourBtn.title = "停止巡展"; tourBtn.classList.add("on-tour"); }
    tourTimer = setInterval(function () { step(1); }, 3200);
  }

  /* 导轨收起:露出设备底部 */
  var railEl = null;
  function toggleRail() {
    if (!railEl) return;
    railEl.classList.toggle("min");
  }

  document.addEventListener("keydown", function (ev) {
    if (document.body.classList.contains("embed")) return;
    if (ev.key === "ArrowRight" || ev.key === "PageDown") step(1);
    else if (ev.key === "ArrowLeft" || ev.key === "PageUp") step(-1);
    else if (ev.key === "Home") activate(order[0]);
    else if (ev.key === "End") activate(order[order.length - 1]);
    else if (/^[1-9]$/.test(ev.key)) {
      var i = parseInt(ev.key, 10) - 1;
      if (order[i]) activate(order[i]);
    }
  });

  window.addEventListener("hashchange", function () { activate(current(), false); });

  /* 伪 QR:由字符串确定性生成 25x25 模块图案,仅视觉占位 */
  function paintQR(el) {
    var seed = el.getAttribute("data-qr") || "octoooo";
    var h = 2166136261;
    function rnd() {
      h ^= h << 13; h ^= h >>> 17; h ^= h << 5; h >>>= 0;
      return h / 4294967296;
    }
    for (var i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = (h * 16777619) >>> 0; }
    var N = 25, m = "";
    function finder(x, y) {
      m += '<rect x="' + x + '" y="' + y + '" width="7" height="7" fill="#000"/>';
      m += '<rect x="' + (x + 1) + '" y="' + (y + 1) + '" width="5" height="5" fill="#fff"/>';
      m += '<rect x="' + (x + 2) + '" y="' + (y + 2) + '" width="3" height="3" fill="#000"/>';
    }
    for (var y = 0; y < N; y++) {
      for (var x = 0; x < N; x++) {
        var inFinder = (x < 8 && y < 8) || (x > N - 9 && y < 8) || (x < 8 && y > N - 9);
        if (!inFinder && rnd() > 0.52) {
          m += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="#000"/>';
        }
      }
    }
    finder(0, 0); finder(N - 7, 0); finder(0, N - 7);
    el.innerHTML = '<svg viewBox="-1 -1 ' + (N + 2) + " " + (N + 2) +
      '" width="100%" height="100%" shape-rendering="crispEdges">' + m + "</svg>";
  }
  qsa("[data-qr]").forEach(paintQR);

  function buildRail() {
    if (document.body.classList.contains("embed")) return;

    var home = document.createElement("a");
    home.className = "rail home";
    home.href = "index.html";
    home.textContent = "← 全部设备";
    document.body.appendChild(home);

    var badge = document.createElement("div");
    badge.className = "rail badge";
    badge.textContent = "合成数据 · 概念 DEMO · 待对齐";
    document.body.appendChild(badge);

    var rail = document.createElement("nav");
    rail.className = "rail";
    railEl = rail;

    var cap = document.createElement("div");
    cap.className = "caption";
    capT = document.createElement("div"); capT.className = "t";
    capD = document.createElement("div"); capD.className = "d";
    cap.appendChild(capT); cap.appendChild(capD);

    var chips = document.createElement("div");
    chips.className = "chips";
    scenes.forEach(function (s) {
      if (order.indexOf(s.id) < 0) return;
      var c = document.createElement("button");
      c.className = "chip";
      c.dataset.group = s.group || "flow";
      c.textContent = s.t;
      c.addEventListener("click", function () { activate(s.id); });
      chipEls[s.id] = c;
      chips.appendChild(c);
    });

    var nav = document.createElement("div");
    nav.className = "navrow";
    var prev = document.createElement("button");
    prev.className = "navbtn"; prev.textContent = "‹"; prev.title = "上一幕 (←)";
    var next = document.createElement("button");
    next.className = "navbtn"; next.textContent = "›"; next.title = "下一幕 (→)";
    prev.addEventListener("click", function () { stopTour(); step(-1); });
    next.addEventListener("click", function () { stopTour(); step(1); });
    tourBtn = document.createElement("button");
    tourBtn.className = "navbtn tour";
    tourBtn.textContent = "▶"; tourBtn.title = "自动巡展";
    tourBtn.addEventListener("click", toggleTour);
    chips.addEventListener("click", stopTour);
    document.addEventListener("keydown", stopTour);
    var dev = document.createElement("span");
    dev.className = "fine";
    dev.style.letterSpacing = "0.06em";
    dev.textContent = device.name + (device.note ? " · " + device.note : "");
    nav.appendChild(prev); nav.appendChild(tourBtn); nav.appendChild(dev); nav.appendChild(next);
    var fold = document.createElement("button");
    fold.className = "navbtn fold"; fold.textContent = "—"; fold.title = "收起/展开导轨";
    fold.addEventListener("click", toggleRail);
    nav.appendChild(fold);

    rail.appendChild(cap);
    rail.appendChild(chips);
    rail.appendChild(nav);
    document.body.appendChild(rail);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { buildRail(); activate(current(), false); });
  } else {
    buildRail(); activate(current(), false);
  }
})();
