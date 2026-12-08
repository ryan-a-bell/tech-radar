/* Appended to /w/<slug>/config.js by the hosted service only — the static
   site and edit_server.py never load this.

   1. window.storage shim: the dashboard keeps private notes through
      window.storage.get/set/delete. Here those calls go to the service's
      per-user notes API (/w/<slug>/api/notes/<key>), so notes follow the
      signed-in user across browsers. Relative URLs keep them per workspace.
   2. Account bar: who you are, your role, and (admins) the admin page. */
(function () {
  var S = window.RADAR_SERVICE;
  if (!S) return;

  var base = "api/notes/";
  var call = async function (method, key, body) {
    var r = await fetch(base + encodeURIComponent(key), {
      method: method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return r;
  };
  if (!window.storage) {
    window.storage = {
      get: async function (key) {
        var r = await call("GET", key);
        if (r.status === 404) return null;
        if (!r.ok) throw new Error("notes: " + r.status);
        return { key: key, value: (await r.json()).value };
      },
      set: async function (key, value) {
        var r = await call("PUT", key, { value: String(value) });
        if (!r.ok) throw new Error("notes: " + r.status);
        return { key: key, value: value };
      },
      delete: async function (key) {
        var r = await call("DELETE", key);
        if (!r.ok) throw new Error("notes: " + r.status);
        return { key: key, deleted: true };
      },
    };
  }

  var mount = function () {
    var bar = document.createElement("div");
    bar.id = "radar-account";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Account");
    bar.style.cssText = "position:fixed;right:14px;bottom:14px;z-index:40;display:flex;flex-wrap:wrap;" +
      "align-items:center;gap:10px;max-width:calc(100vw - 28px);padding:8px 12px;background:#1a1a1a;" +
      "color:#f4f0e6;font:11px/1.4 'IBM Plex Mono',monospace;letter-spacing:.5px;" +
      "box-shadow:0 2px 10px rgba(0,0,0,.25)";
    var text = function (t, color) {
      var s = document.createElement("span");
      s.textContent = t;
      if (color) s.style.color = color;
      bar.appendChild(s);
      return s;
    };
    var link = function (label, href, onclick) {
      var a = document.createElement("a");
      a.textContent = label;
      a.href = href;
      a.style.cssText = "color:#8fd3ff;text-decoration:underline;padding:4px 2px";
      if (onclick) a.addEventListener("click", onclick);
      bar.appendChild(a);
    };
    text(S.name || S.workspace, "#ffffff");
    if (S.user) {
      text(S.user);
      text(S.role, S.role === "viewer" ? "#bdb5a3" : "#7fd6a0");
    } else {
      text("not signed in · read-only", "#bdb5a3");
    }
    if (S.admin) link("Admin", "admin.html");
    if (!S.user && S.login) link("Sign in", S.login);
    if (S.logout) {
      link("Sign out", "#", async function (e) {
        e.preventDefault();
        await fetch("/auth/logout", { method: "POST" });
        location.reload();
      });
    }
    document.body.appendChild(bar);
  };
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
