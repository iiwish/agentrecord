// The public site and the edge accept the same closed vocabulary. No arbitrary strings.
export function validEvent(event, detail, theme) {
  if (theme !== "dark" && theme !== "light") return false;
  switch (event) {
    case "page_view": return detail === "other" || detail === "poster";
    case "demo_open":
    case "github_click": return detail === "none";
    case "copy_ai":
    case "copy_terminal": return ["windows","macos","linux","wsl"].includes(detail);
    case "copy_failed": return detail === "agent" || detail === "terminal";
    case "poster_download": return ["annual","tracks","meters"].includes(detail);
    default: return false;
  }
}

// Embedded only by site/build.mjs. Neither the CLI nor offline reports import this code.
export function startAnalytics() {
  const control = document.getElementById("usage-stats");
  const key = "agentrecord.recap.stats-disabled";
  const privateMode = navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" || window.doNotTrack === "1";
  let optedOut = false;
  try { optedOut = localStorage.getItem(key) === "1"; } catch {}
  control.disabled = privateMode;
  control.checked = !privateMode && !optedOut;
  control.onchange = () => {
    try {
      if (control.checked) localStorage.removeItem(key);
      else localStorage.setItem(key, "1");
    } catch {}
  };

  function count(event, detail = "none") {
    if (location.origin !== "https://recap.ouvo.ai" || privateMode || !control.checked) return;
    const theme = document.documentElement.dataset.appearance;
    if (!validEvent(event, detail, theme)) return;
    try {
      fetch("/_events", {
        method:"POST", mode:"same-origin", credentials:"omit", referrerPolicy:"strict-origin",
        redirect:"error", keepalive:true, cache:"no-store", headers:{"Content-Type":"application/json"},
        body:JSON.stringify([event,detail,theme])
      }).catch(()=>{});
    } catch {} // Offline/blocked measurement must not affect copies or downloads.
  }
  function view() {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", view);
    const fromPoster = new URLSearchParams(location.search).get("from") === "poster";
    const navigation = performance.getEntriesByType?.("navigation")[0]?.type;
    count("page_view", fromPoster && (!navigation || navigation === "navigate") ? "poster" : "other");
  }
  document.addEventListener("visibilitychange", view);
  view();
  function link(event) {
    const a = event.target.closest?.("a");
    if (!a || (event.type === "auxclick" && event.button !== 1)) return;
    if (a.getAttribute("href") === "./demo/") count("demo_open");
    if (a.getAttribute("href") === "https://github.com/iiwish/agentrecord") count("github_click");
  }
  document.addEventListener("click", link);
  document.addEventListener("auxclick", link);
  return count;
}
