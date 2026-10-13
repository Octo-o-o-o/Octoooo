(function () {
  var screen = document.getElementById("screen") || document.querySelector(".screen[data-role]");
  if (!screen) return;

  function mark(group, value) {
    document.querySelectorAll('[data-set="' + group + '"]').forEach(function (btn) {
      btn.classList.toggle("on", btn.getAttribute("data-value") === value);
    });
  }

  function apply(group, value) {
    if (group === "variant") {
      var host = document.querySelector("[data-variant-host]") || document.querySelector(".bezel");
      if (host && host.getAttribute("data-variants")) {
        host.getAttribute("data-variants").split(/\s+/).forEach(function (cls) {
          host.classList.remove(cls);
        });
        if (value) host.classList.add(value);
      }
      if (host) host.setAttribute("data-variant", value);
      document.querySelectorAll("[data-show-variant]").forEach(function (el) {
        var want = el.getAttribute("data-show-variant");
        if (!want) return;
        el.hidden = want !== value;
      });
    } else {
      screen.setAttribute("data-" + group, value);
    }
    mark(group, value);
    var out = document.getElementById("kit-now");
    if (out) {
      out.textContent =
        "role=" + screen.getAttribute("data-role") +
        " · input=" + screen.getAttribute("data-input") +
        " · state=" + screen.getAttribute("data-state") +
        (document.querySelector("[data-variant-host]")
          ? " · variant=" + (document.querySelector("[data-variant-host]").getAttribute("data-variant") || "")
          : "");
    }
  }

  document.addEventListener("click", function (ev) {
    var btn = ev.target.closest("[data-set]");
    if (!btn) return;
    apply(btn.getAttribute("data-set"), btn.getAttribute("data-value"));
  });

  ["role", "input", "state"].forEach(function (g) {
    mark(g, screen.getAttribute("data-" + g));
  });
  var host = document.querySelector("[data-variant-host]");
  if (host && host.getAttribute("data-variant")) mark("variant", host.getAttribute("data-variant"));
})();
