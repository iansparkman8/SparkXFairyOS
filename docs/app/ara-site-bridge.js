/* Ara -> Omniscope Earth bridge. A NEW standalone file: it does not touch ara.js.
   Only runs when the page was opened by the Omniscope Earth site (?from=omniscope) AND has a window.opener.
   It posts Ara's OWN activity to that one site origin (postMessage with an exact targetOrigin), nothing else:
   activity (idle|listening|thinking|speaking|closed), mind status, body mode. No chat text, audio, mic level, memory or ids. */
(() => {
  const SITE = "https://headless-mfpwfobuuih-iansparkman8-140c.wix-site-host.com";
  if (new URLSearchParams(location.search).get("from") !== "omniscope") return;
  const op = window.opener; if (!op || op === window) return;
  const cls = (n) => document.body.classList.contains(n);
  const state = () => ({
    type: "ara-sensor", v: 1,
    activity: cls("speaking") ? "speaking" : cls("listening") ? "listening" : document.querySelector("#log .msg.ara.thinking") ? "thinking" : "idle",
    mind: (window.__ara && window.__ara.mind && window.__ara.mind.status) || "unknown",
    mode: document.body.dataset.mode || "loading",
    t: Math.floor(Date.now() / 1000),
  });
  let last = "";
  const send = (force) => { const s = state(), k = s.activity + s.mind + s.mode; if (!force && k === last) return; last = k; try { op.postMessage(s, SITE); } catch (e) {} };
  send(true);
  setInterval(() => send(true), 5000);                                   // heartbeat while her tab is open
  const mo = new MutationObserver(() => send(false));
  mo.observe(document.body, { attributes: true, attributeFilter: ["class", "data-mode"] });
  const log = document.getElementById("log"); if (log) mo.observe(log, { childList: true });
  addEventListener("pagehide", () => { try { op.postMessage({ type: "ara-sensor", v: 1, activity: "closed", t: Math.floor(Date.now() / 1000) }, SITE); } catch (e) {} });
})();
