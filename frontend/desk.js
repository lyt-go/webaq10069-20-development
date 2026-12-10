// 图册一侧：记录每次实际打开，并注册离线外壳。
// 记录键必须和 src/domain/handover.ts 里的 ATLAS_KEY 一致，交接只认在线访问。
const STATION_KEY = 'chunk-station:workstation';
const ATLAS_KEY = 'chunk-station:atlas-visits';

function stationOfThisTab() {
  try {
    const saved = window.sessionStorage.getItem(STATION_KEY);
    if (saved) return saved;
    const generated = 'W-' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0').toUpperCase();
    window.sessionStorage.setItem(STATION_KEY, generated);
    return generated;
  } catch {
    return 'W-LOCAL';
  }
}

// 交接里「对方实际冷开」只认在线访问；断网访问也留痕，但不算到达。
function markAtlasVisit() {
  try {
    const raw = window.localStorage.getItem(ATLAS_KEY);
    const visits = raw ? JSON.parse(raw) : [];
    const kept = (Array.isArray(visits) ? visits : []).slice(-49);
    kept.push({
      at: new Date().toISOString(),
      station: stationOfThisTab(),
      online: navigator.onLine,
      path: '/desk.html',
    });
    window.localStorage.setItem(ATLAS_KEY, JSON.stringify(kept));
  } catch {
    // 记录失败不影响图册读取
  }
}

function registerAtlasShell() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
    // 离线外壳不可用时仍可在线阅读
  });
}

markAtlasVisit();
registerAtlasShell();

const button = document.querySelector('#open');
button.addEventListener('click', async () => {
  const { renderProfile } = await import('./profile.js');
  renderProfile(document.querySelector('#profile'));
});
