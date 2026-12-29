/* popup.js — sender kommandoer til innholdsskriptet i aktiv fane */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);

  function activeTab() {
    return new Promise((res) => chrome.tabs.query({ active: true, currentWindow: true }, (t) => res(t[0])));
  }
  function send(action) {
    activeTab().then((tab) => {
      // trigger: samme id i alle frames, så toppvinduet kan samle tilbakemeldingene
      if (tab) chrome.tabs.sendMessage(tab.id, { action, trigger: Date.now() }, () => void chrome.runtime.lastError);
      window.close();
    });
  }

  activeTab().then((tab) => {
    const url = (tab && tab.url) || "";
    const ctx = $("ctx");
    if (/:\/\/[^/]*fastlegen\.com/.test(url)) ctx.textContent = "Aktiv fane: FastlegeKI (kilde).";
    else if (/:\/\/[^/]*pasientsky\.no/.test(url)) ctx.textContent = "Aktiv fane: PasientSky (mål).";
    else ctx.textContent = "Åpne FastlegeKI eller PasientSky i denne fanen.";
  });

  $("transfer").addEventListener("click", () => send("transfer"));
  $("learn").addEventListener("click", () => send("startLearn"));
  $("paste").addEventListener("click", () => send("fill"));
  $("learnDialog").addEventListener("click", () => send("startDialogLearn"));
  $("learnOutgoing").addEventListener("click", () => send("startOutgoingLearn"));
  $("learnHnOut").addEventListener("click", () => send("startHnOutLearn"));
  $("learnHnReply").addEventListener("click", () => send("startHnReplyLearn"));
  $("learnHnRx").addEventListener("click", () => send("startHnRxLearn"));
  // Vises bare når funksjonen er slått på. Vinduet hentes på forhånd, fordi
  // sidePanel.open må kalles direkte i klikket.
  chrome.storage.sync.get("settings", ({ settings }) => { $("lmg").hidden = !(settings && settings.lmgEnabled); });
  let vindu = null;
  chrome.windows.getCurrent((w) => { vindu = w.id; });
  $("lmg").addEventListener("click", () => { 
    chrome.sidePanel.open({ windowId: vindu }).then(() => window.close());
    chrome.runtime.sendMessage({ action: "flkLmgAapnet", vindu }).catch(() => {});
  });
  $("opts").addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
})();
