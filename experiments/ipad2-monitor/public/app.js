/* iPad 2 / iOS 9.3.x — ES5 only. No let/const/arrows/modules. */
(function () {
  var SUCCESS_WAIT_MS = 15000;
  var REQUEST_TIMEOUT_MS = 8000;
  var STALE_AFTER_MS = 75000;
  var OFFLINE_AFTER_MS = 90000;
  var MAX_BACKOFF_MS = 30000;

  var startedAt = new Date().getTime();
  var pollTimer = null;
  var healthTimer = null;
  var activeXhr = null;
  var lastSuccessAt = 0;
  var lastSuccessText = "never";
  var consecutiveFailures = 0;
  var lastRevision = null;
  var jsErrorCount = 0;
  var lastError = "";
  var pageStopped = false;

  var els = {
    health: document.getElementById("health"),
    healthLabel: document.getElementById("health-label"),
    clock: document.getElementById("clock"),
    lastUpdate: document.getElementById("last-update"),
    connection: document.getElementById("connection"),
    revision: document.getElementById("revision"),
    agents: document.getElementById("agents"),
    sysHost: document.getElementById("sys-host"),
    sysCpu: document.getElementById("sys-cpu"),
    sysMem: document.getElementById("sys-mem"),
    sysNote: document.getElementById("sys-note"),
    diagUa: document.getElementById("diag-ua"),
    diagViewport: document.getElementById("diag-viewport"),
    diagOnline: document.getElementById("diag-online"),
    diagSuccess: document.getElementById("diag-success"),
    diagFailures: document.getElementById("diag-failures"),
    diagRevision: document.getElementById("diag-revision"),
    diagUptime: document.getElementById("diag-uptime"),
    diagErrors: document.getElementById("diag-errors"),
    diagStandalone: document.getElementById("diag-standalone"),
    safariHint: document.getElementById("safari-hint"),
    stage: document.getElementById("stage")
  };

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function formatClock(date) {
    return pad2(date.getHours()) + ":" + pad2(date.getMinutes()) + ":" + pad2(date.getSeconds());
  }

  function formatUptime(ms) {
    var total = Math.floor(ms / 1000);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    if (h > 0) return h + "h " + pad2(m) + "m " + pad2(s) + "s";
    if (m > 0) return m + "m " + pad2(s) + "s";
    return s + "s";
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function setText(el, text) {
    if (el) el.textContent = text;
  }

  function isStandalone() {
    return window.navigator && window.navigator.standalone === true;
  }

  function fitStage() {
    if (!els.stage) return;
    els.stage.style.width = window.innerWidth + "px";
    els.stage.style.height = window.innerHeight + "px";
    if (els.safariHint) {
      els.safariHint.className = isStandalone() ? "safari-hint" : "safari-hint show";
    }
  }

  function connectionState() {
    var now = new Date().getTime();
    var online = navigator.onLine !== false;
    if (!online) return "offline";
    if (!lastSuccessAt) return "offline";
    var age = now - lastSuccessAt;
    if (age >= OFFLINE_AFTER_MS) return "offline";
    if (age >= STALE_AFTER_MS) return "stale";
    return "ok";
  }

  function renderHealth() {
    var state = connectionState();
    var label = "OK";
    if (state === "stale") label = "STALE";
    if (state === "offline") label = "OFFLINE";

    els.health.className = "health " + state;
    setText(els.healthLabel, label);
    setText(els.clock, formatClock(new Date()));
    setText(els.connection, label);
    setText(els.lastUpdate, lastSuccessAt ? formatClock(new Date(lastSuccessAt)) : "never");
    setText(els.revision, lastRevision === null ? "—" : String(lastRevision));

    setText(els.diagUa, navigator.userAgent || "unknown");
    setText(els.diagViewport, window.innerWidth + "×" + window.innerHeight);
    setText(els.diagOnline, navigator.onLine === false ? "offline" : "online");
    setText(els.diagSuccess, lastSuccessText);
    setText(els.diagFailures, String(consecutiveFailures) + (lastError ? " (" + lastError + ")" : ""));
    setText(els.diagRevision, lastRevision === null ? "—" : String(lastRevision));
    setText(els.diagUptime, formatUptime(new Date().getTime() - startedAt));
    setText(els.diagErrors, String(jsErrorCount));
    setText(els.diagStandalone, isStandalone() ? "yes" : "no · use home screen icon");
  }

  function renderAgents(agents) {
    clearNode(els.agents);
    if (!agents || !agents.length) {
      setText(els.agents, "no agents in snapshot");
      return;
    }
    var i;
    for (i = 0; i < agents.length; i++) {
      var agent = agents[i];
      var wrap = document.createElement("div");
      wrap.className = "agent";

      var head = document.createElement("div");
      head.className = "agent-head";

      var name = document.createElement("div");
      name.className = "agent-name";
      name.textContent = agent.label || agent.id || "agent";

      var state = document.createElement("div");
      state.className = "agent-state " + String(agent.state || "");
      state.textContent = String(agent.state || "unknown").toUpperCase();

      head.appendChild(name);
      head.appendChild(state);

      var detail = document.createElement("p");
      detail.className = "agent-detail";
      detail.textContent = agent.detail || "";

      wrap.appendChild(head);
      wrap.appendChild(detail);
      els.agents.appendChild(wrap);
    }
  }

  function applySnapshot(data) {
    lastSuccessAt = new Date().getTime();
    lastSuccessText = formatClock(new Date()) + " · rev " + data.revision;
    lastRevision = data.revision;
    consecutiveFailures = 0;
    lastError = "";

    renderAgents(data.agents);
    if (data.system) {
      setText(els.sysHost, data.system.host || "—");
      setText(els.sysCpu, data.system.cpu_percent + "%");
      setText(els.sysMem, data.system.memory_gb + " GB");
      setText(els.sysNote, data.system.note || "");
    }
    renderHealth();
  }

  function abortActive() {
    if (!activeXhr) return;
    try {
      activeXhr.abort();
    } catch (err) {}
    activeXhr = null;
  }

  function nextDelay() {
    if (consecutiveFailures <= 0) return SUCCESS_WAIT_MS;
    var delay = 1000 * Math.pow(2, consecutiveFailures);
    if (delay > MAX_BACKOFF_MS) delay = MAX_BACKOFF_MS;
    return delay;
  }

  function scheduleNext() {
    if (pageStopped) return;
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    pollTimer = setTimeout(function () {
      pollTimer = null;
      poll();
    }, nextDelay());
  }

  function fail(reason) {
    consecutiveFailures += 1;
    lastError = reason;
    renderHealth();
    scheduleNext();
  }

  function poll() {
    if (pageStopped) return;
    if (activeXhr) return;

    var xhr = new XMLHttpRequest();
    var settled = false;
    var watchdog = null;
    var url = "/api/status?t=" + new Date().getTime();
    activeXhr = xhr;

    function settle(ok, payload, reason) {
      if (settled) return;
      settled = true;
      if (watchdog) {
        clearTimeout(watchdog);
        watchdog = null;
      }
      if (activeXhr === xhr) activeXhr = null;
      if (ok) {
        try {
          applySnapshot(payload);
          scheduleNext();
        } catch (err) {
          fail("apply");
        }
      } else {
        fail(reason);
      }
    }

    xhr.open("GET", url, true);
    try {
      xhr.timeout = REQUEST_TIMEOUT_MS;
    } catch (err) {}
    watchdog = setTimeout(function () {
      try {
        xhr.abort();
      } catch (err2) {}
      settle(false, null, "timeout");
    }, REQUEST_TIMEOUT_MS);
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status === 200) {
        try {
          settle(true, JSON.parse(xhr.responseText), "");
        } catch (err) {
          settle(false, null, "parse");
        }
        return;
      }
      if (xhr.status === 0) {
        settle(false, null, "aborted");
        return;
      }
      settle(false, null, "http-" + xhr.status);
    };
    xhr.onerror = function () {
      settle(false, null, "network");
    };
    xhr.send();
  }

  function startHealthClock() {
    function tick() {
      renderHealth();
      healthTimer = setTimeout(tick, 1000);
    }
    tick();
  }

  window.onerror = function () {
    jsErrorCount += 1;
    renderHealth();
  };

  window.ononline = function () {
    renderHealth();
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    poll();
  };

  window.onoffline = function () {
    renderHealth();
  };

  window.onpagehide = function () {
    abortActive();
  };

  window.onresize = function () {
    fitStage();
    renderHealth();
  };

  window.onorientationchange = function () {
    setTimeout(function () {
      fitStage();
      renderHealth();
    }, 300);
  };

  window.MONITOR_BOOTED = 1;
  fitStage();
  renderHealth();
  startHealthClock();
  poll();
})();
