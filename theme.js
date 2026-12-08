// theme.js — shared light/dark switch for every page.
//
// Load it in <head> AFTER the React CDN scripts and BEFORE any page script:
//   <link rel="stylesheet" href="theme.css" />
//   <script src="theme.js"></script>
//
// It stamps <html data-theme> immediately (no flash of the wrong theme), keeps
// the choice in localStorage so every tab agrees, follows the OS preference
// until the user picks one, and syncs other open tabs via the storage event.
// It also exposes, as globals for the in-browser-Babel pages:
//   ThemeToggle  — the button each TopBar renders
//   useTheme()   — returns "light" | "dark"; re-renders on change (canvas
//                  views add it to their draw-effect deps so they repaint)
//   TRTheme      — { get, set, toggle, color(cssVarName) }
(function () {
  var KEY = "tr-theme";
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  var listeners = [];

  function saved() {
    try { var v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : null; }
    catch (e) { return null; }
  }
  function resolve() { return saved() || (mq && mq.matches ? "dark" : "light"); }
  function apply(t) {
    if (root.getAttribute("data-theme") === t) return;
    root.setAttribute("data-theme", t);
    listeners.slice().forEach(function (fn) { fn(t); });
  }

  apply(resolve());

  var TRTheme = {
    get: function () { return root.getAttribute("data-theme") || "light"; },
    set: function (t) {
      try { localStorage.setItem(KEY, t); } catch (e) {}
      apply(t);
    },
    toggle: function () { TRTheme.set(TRTheme.get() === "dark" ? "light" : "dark"); },
    // canvas can't read var(); draw code asks for the resolved value instead
    color: function (name) { return getComputedStyle(root).getPropertyValue(name).trim(); },
    subscribe: function (fn) {
      listeners.push(fn);
      return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
    },
  };
  window.TRTheme = TRTheme;

  // another tab flipped the theme → follow it
  window.addEventListener("storage", function (e) { if (e.key === KEY) apply(resolve()); });
  // OS preference changed and the user never picked one → follow the OS
  if (mq) {
    var onOS = function () { if (!saved()) apply(resolve()); };
    if (mq.addEventListener) mq.addEventListener("change", onOS); else if (mq.addListener) mq.addListener(onOS);
  }

  if (!window.React) return;
  var h = React.createElement;

  window.useTheme = function useTheme() {
    var s = React.useState(TRTheme.get());
    React.useEffect(function () { return TRTheme.subscribe(s[1]); }, []);
    return s[0];
  };

  window.ThemeToggle = function ThemeToggle(props) {
    var theme = window.useTheme();
    var next = theme === "dark" ? "light" : "dark";
    return h("button", {
      type: "button",
      className: "tr-theme-toggle",
      style: props && props.style,
      onClick: TRTheme.toggle,
      title: "Switch to " + next + " mode",
      "aria-label": "Switch to " + next + " mode",
      "aria-pressed": theme === "dark",
    }, theme === "dark" ? "☀ LIGHT" : "☾ DARK");
  };
})();
