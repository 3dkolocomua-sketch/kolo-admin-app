/* Запуск застосунку */
'use strict';

applyTheme();
applyRole();

$$('#tabbar button').forEach((b) => b.onclick = () => showTab(b.dataset.tab));
$('#backBtn').onclick = back;
$('#refreshBtn').onclick = () => {
  const b = $('#refreshBtn'); b.classList.add('spin');
  statusList = null; invalidateInventory();
  refresh();
  setTimeout(() => b.classList.remove('spin'), 700);
};

async function pollForeground() {
  if (document.hidden || !Settings.ok() || !unlocked) return;
  const n = await checkOrdersNow();
  if (n > 0 && !stack.length && (currentTab === 'dashboard' || currentTab === 'orders')) {
    statusList = null;
    refresh();
  }
}

if (P.App) {
  P.App.addListener('backButton', () => {
    if (!$('#lock').hidden) { P.App.exitApp(); return; }
    if (!$('#sheet').hidden) { hideSheet(); return; }
    if (back()) return;
    if (currentTab !== 'dashboard' && Settings.ok()) { showTab('dashboard'); return; }
    P.App.exitApp();
  });
  P.App.addListener('pause', () => { pausedAt = Date.now(); });
  P.App.addListener('resume', async () => {
    if (Settings.load().lock && Date.now() - pausedAt > 60 * 1000) { unlocked = false; await requireUnlock(); }
    if (Settings.ok()) { statusList = null; refresh(); pollForeground(); autoCheckUpdate(); autoSyncDeliveries(); }
  });
}

(async () => {
  await initSecrets();
  await requireUnlock();
  showTab(Settings.ok() ? 'dashboard' : 'settings');
  if (Settings.ok()) {
    await syncRunnerConfig(false);
    if (Settings.load().notify) ensureNotifyPermission();
  }
  setInterval(pollForeground, 60 * 1000);
  setTimeout(autoCheckUpdate, 2500);
  setTimeout(autoSyncDeliveries, 6000);
  setTimeout(() => initPush(), 1500);
})();
