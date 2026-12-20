(function () {
  try {
    var mode = localStorage.getItem("raul_theme") || "dark";
    var resolved = mode;
    if (mode === "system") {
      resolved = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    var root = document.documentElement;
    root.setAttribute("data-theme", resolved);
    var reduceMotion =
      localStorage.getItem("raul_reduced_motion") === "true" ||
      localStorage.getItem("raul_reduce_motion") === "true";
    root.className = (resolved === "light" ? "theme-light" : "theme-dark") + (reduceMotion ? " reduce-motion" : "");
    root.style.colorScheme = resolved;
  } catch (e) {}
})();
