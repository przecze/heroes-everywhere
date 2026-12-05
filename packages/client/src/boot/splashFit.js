// Right after the stage's tag in index.html (a plain script, a file of its own: no inline script under the page's
// Content-Security-Policy): the splash's picture where the game's screen will be (under the page bar on a computer),
// so it doesn't jump when the game takes over.
(() => {
  const r = document.getElementById("stage").getBoundingClientRect();
  const splash = document.getElementById("splash");
  if (splash && r.height > 100) Object.assign(splash.style, { top: `${r.top}px`, height: `${r.height}px`, bottom: "auto" });
})();
