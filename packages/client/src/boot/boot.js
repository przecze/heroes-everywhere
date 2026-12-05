// The page's first scripts, before the game's own (index.html loads this as a plain script, not a module, so it runs
// at once and in browsers where the game's modules don't; vite.config's classicScripts() makes it a file under assets/
// with its hash, as the rest). A file and not inline: the Content-Security-Policy allows no inline script (2026-11-25).
// Old-browser JavaScript on purpose: it must run where the game itself may not.
// The splash's loading picture is shown once it is in (it was an inline onload, which the policy forbids). This
// script runs right after the picture's tag, so the picture may be in already.
(function () {
  var art = document.getElementById("splashArt");
  if (!art) return;
  var shown = function () { art.style.visibility = "visible"; };
  art.addEventListener("load", shown);
  if (art.complete && art.naturalWidth) shown();
})();
// The browser's stored settings and progress under their earlier names ("hota.…", "hota-…"; the game is "Heroes"
// since 2026-11-03): moved to "heroes.…" / "heroes-…" once, before anything reads them (the databases: movedDb.ts).
try {
  [localStorage, sessionStorage].forEach(function (s) {
    var old = [];
    for (var i = 0; i < s.length; i++) if (/^hota[.-]/.test(s.key(i) || "")) old.push(s.key(i));
    old.forEach(function (k) {
      var v = s.getItem(k);
      var n = "heroes" + k.slice(4);
      s.removeItem(k);
      try {
        if (s.getItem(n) === null) s.setItem(n, v);
      } catch (e) {}
    });
  });
} catch (e) {}
// The loading picture shown last (ui/backdrops.ts, EXTRAS backdrops), so a game's load is one picture from the first moment.
try {
  var splashArt = localStorage.getItem("heroes.splashArt");
  if (splashArt) document.getElementById("splashArt").src = splashArt;
  // "Remade for the web" under the picture's logo, as the game's loading screen has it (ui/webEmblem.ts keeps its
  // picture, ui/backdrops.ts where it sits on this backdrop): there from the first moment (2026-10-27).
  var emb = JSON.parse(localStorage.getItem("heroes.splashEmblem") || "null");
  var embAt = JSON.parse(localStorage.getItem("heroes.splashEmblemAt") || "[390,258]");
  if (emb && emb.src) {
    var e = document.createElement("img");
    e.id = "splashEmblem";
    e.alt = "";
    e.src = emb.src;
    e.style.cssText = "position:absolute;visibility:hidden";
    document.getElementById("splash").appendChild(e);
    var placeEmblem = function () {
      // (Gone with the splash: every later resize, a keyboard or a turn, used to throw here; 2026-11-02.)
      var splash = document.getElementById("splash");
      if (!splash || !document.getElementById("splashEmblem")) return void window.removeEventListener("resize", placeEmblem);
      var box = splash.getBoundingClientRect();
      // The 800x600 picture as object-fit: contain draws it; the emblem as the loading screen sizes it.
      var k = Math.min(box.width / 800, box.height / 600);
      var w = emb.w * Math.max(0.7 * k, 9 / 17);
      Object.assign(e.style, { left: (box.width - 800 * k) / 2 + embAt[0] * k - w / 2 + "px", top: (box.height - 600 * k) / 2 + embAt[1] * k + "px", width: w + "px", visibility: "visible" });
    };
    e.onload = placeEmblem;
    window.addEventListener("resize", placeEmblem);
  }
} catch (e) {}
// A start that never finishes (a script or file that failed to load: the network, a deploy
// meanwhile) left the splash or the loading bar up for ever. After a minute: say so, with a way out,
// and tell the server what went wrong on the way (feedback/telemetry.jsonl, client "stuck"): a browser
// we can't watch (a console's) otherwise just hangs with nothing for us to read.
(function () {
  var waited = 0, box = null, errors = [], told = false;
  // Its boxes are built here, styled in code (the page's policy allows no style attribute in HTML, and style.css may
  // be what failed to load).
  var BUTTON = "font:16px Georgia,serif;padding:8px 18px";
  function el(parent, tag, css, text) {
    var e = parent.appendChild(document.createElement(tag));
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }
  function note(what) { if (errors.length < 20) errors.push(String(what).slice(0, 300)); }
  window.addEventListener("error", function (e) {
    var t = e.target;
    note(t && t !== window && (t.src || t.href) ? "failed to load " + (t.src || t.href) : (e.message || "error") + " at " + (e.filename || "?") + ":" + (e.lineno || "?"));
  }, true);
  window.addEventListener("unhandledrejection", function (e) { note("rejection: " + (e.reason && (e.reason.stack || e.reason.message) || e.reason)); });
  // How far the start got (main.ts sets data-boot at each step): the step a hang is in.
  function boot() { return document.documentElement.dataset.boot || "the page's scripts not started"; }
  function tell() {
    if (told) return;
    told = true;
    try {
      fetch("/__telemetry", { method: "POST", body: JSON.stringify({ client: "stuck", at: new Date().toISOString(), ua: navigator.userAgent, url: location.href, boot: boot(), errors: errors, splash: (document.getElementById("splash") || {}).textContent }) });
    } catch (e) {}
  }
  // Feedback before the game's own Feedback is set up (a start that hangs or fails, 2026-11-01): the button
  // still opens a plain box, and the note goes with what the start did (the step, the errors, the browser).
  var plain = null;
  function plainNote() {
    if (plain) return plain.querySelector("textarea").focus();
    plain = document.createElement("div");
    plain.id = "fbPlain";
    plain.style.cssText = "position:fixed;left:50%;top:20%;transform:translateX(-50%);z-index:200;background:#2a1d10;color:#f0e0b0;border:2px solid #b08a40;padding:12px;font:16px Georgia,serif;width:min(90vw,420px);box-sizing:border-box";
    el(plain, "div", "margin-bottom:8px", "Feedback (the game is still loading)");
    var area = el(plain, "textarea", "width:100%;box-sizing:border-box;font:16px Georgia,serif");
    area.rows = 4;
    var row = el(plain, "div", "text-align:right;margin-top:8px");
    var b = [el(row, "button", BUTTON + ";margin-left:6px", "Cancel"), el(row, "button", BUTTON + ";margin-left:6px", "Send")];
    b[0].onclick = function () { plain.remove(); plain = null; };
    b[1].onclick = function () {
      var text = area.value.trim();
      if (!text) return area.focus();
      var key = "start-" + Date.now().toString(36);
      var body = JSON.stringify({ text: text, context: { start: { boot: boot(), errors: errors, waited: waited, splash: !!document.getElementById("splash"), loading: !!document.documentElement.dataset.loading } }, meta: { bundle: key, ua: navigator.userAgent, url: location.href, at: new Date().toISOString(), startNote: true } });
      b[1].disabled = true;
      b[1].textContent = "Sending…";
      fetch("/__feedback", { method: "POST", headers: { "content-type": "application/json" }, body: body }).then(function (r) {
        if (!r.ok) throw new Error(String(r.status));
        plain.remove(); plain = null;
      }).catch(function (e) {
        b[1].disabled = false;
        b[1].textContent = "Send again (" + (e && e.message || "failed") + ")";
      });
    };
    document.body.appendChild(plain);
    area.focus();
  }
  document.addEventListener("click", function (e) {
    if (window.__feedbackReady || !e.target || !e.target.closest || !e.target.closest("#fbToggle")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    plainNote();
  }, true);
  setInterval(function () {
    var loading = document.getElementById("splash") || document.documentElement.dataset.loading;
    waited = loading ? waited + 5 : 0;
    // The graphics' start hanging (a phone whose GPU is still restarting after a crash, 2026-11-01): one more try
    // after 20 s, once in two minutes.
    if (waited === 20 && boot() === "graphics (WebGL)") {
      try {
        if (Date.now() - Number(sessionStorage.getItem("heroes.glStartRetry") || 0) > 120000) {
          sessionStorage.setItem("heroes.glStartRetry", String(Date.now()));
          return location.reload();
        }
      } catch (e) {}
    }
    if (!loading && box) { box.remove(); box = null; }
    if (waited < 60 || box) return;
    tell();
    box = document.createElement("div");
    box.style.cssText = "position:fixed;left:50%;bottom:10%;transform:translateX(-50%);z-index:100;background:#2a1d10;color:#f0e0b0;border:2px solid #b08a40;padding:12px 16px;font:16px Georgia,serif;text-align:center;max-width:90vw";
    el(box, "div", "", "The game is taking too long to load.");
    var b = [el(box, "button", BUTTON + ";margin:10px 6px 0", "Reload"), el(box, "button", BUTTON + ";margin:10px 6px 0", "Main menu"), el(box, "button", BUTTON + ";margin:10px 6px 0", "Feedback")];
    el(box, "div", "", errors[0] || "Stuck at: " + boot());
    b[0].onclick = function () { location.reload(); };
    b[1].onclick = function () { location.hash = "#menu"; location.reload(); };
    b[2].onclick = function () { window.__feedbackReady ? document.getElementById("fbToggle").click() : plainNote(); };
    document.body.appendChild(box);
  }, 5000);
})();
