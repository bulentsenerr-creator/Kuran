/* Kur'an PWA v1.4
   v1.3 özellikleri eksiksiz + v1.4 ekleri:
   - Toplu indirme iptali (Tüm Kur’ân Metin+Meal indir)
   - Depolama kotası (navigator.storage.estimate) gösterimi
   - Offline okuma paketlerini meal bazında filtreleme
*/

const API = "https://api.alquran.cloud/v1";

const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
};

const DB_NAME = "quran_pwa";
const DB_VER = 4; // v1.4: quotaCache

function openDB(){
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv", { keyPath: "key" });
      if (!db.objectStoreNames.contains("bookmarks")) db.createObjectStore("bookmarks", { keyPath: "id" });
      if (!db.objectStoreNames.contains("searchCache")) db.createObjectStore("searchCache", { keyPath: "edition" });
      if (!db.objectStoreNames.contains("textPacks")) db.createObjectStore("textPacks", { keyPath: "id" });
      if (!db.objectStoreNames.contains("sizeCache")) db.createObjectStore("sizeCache", { keyPath: "key" });
      if (!db.objectStoreNames.contains("quotaCache")) db.createObjectStore("quotaCache", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(storeName, value){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function dbGet(storeName, key){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGetAll(storeName){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbDelete(storeName, key){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function dbClear(storeName){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const state = {
  surahs: [],
  currentSurah: store.get("currentSurah", 1),
  viewMode: store.get("viewMode", "ayah"),
  currentPage: null,
  arabicEdition: "quran-uthmani",
  translationEdition: store.get("translationEdition", null),
  audioEdition: store.get("audioEdition", "ar.alafasy"),
  translationList: [],
  reciterList: [],
  data: { arabicAyahs: [], trAyahs: [], audioAyahs: [] },
  searchScope: store.get("searchScope", "surah"),
  search: "",
  audio: new Audio(),
  playingKey: null,
  downloadingAudio: false,
  downloadingText: false,
  downloadingAllText: false,
  repeat: { running: false, cancelToken: 0 },
  bookmarks: new Map(),
  lastRead: null,
  highlightAyah: null,
  sizeCalcRunning: false,
  textPackFilter: store.get("textPackFilter", "all")
};

const el = {
  status: document.getElementById("status"),
  list: document.getElementById("list"),
  surahSelect: document.getElementById("surahSelect"),
  viewAyah: document.getElementById("viewAyah"),
  viewPage: document.getElementById("viewPage"),
  pageField: document.getElementById("pageField"),
  pageSelect: document.getElementById("pageSelect"),
  prevPage: document.getElementById("prevPage"),
  nextPage: document.getElementById("nextPage"),
  translationSelect: document.getElementById("translationSelect"),
  reciterSelect: document.getElementById("reciterSelect"),
  packWarning: document.getElementById("packWarning"),
  searchScope: document.getElementById("searchScope"),
  searchInput: document.getElementById("searchInput"),
  searchHint: document.getElementById("searchHint"),
  fontSize: document.getElementById("fontSize"),
  btnTheme: document.getElementById("btnTheme"),
  btnAbout: document.getElementById("btnAbout"),
  aboutDialog: document.getElementById("aboutDialog"),
  closeAbout: document.getElementById("closeAbout"),

  // offline
  btnDownloadAudio: document.getElementById("btnDownloadAudio"),
  btnClearAudio: document.getElementById("btnClearAudio"),
  btnDownloadText: document.getElementById("btnDownloadText"),
  btnClearText: document.getElementById("btnClearText"),
  btnDownloadAllText: document.getElementById("btnDownloadAllText"),
  btnCancelAllText: document.getElementById("btnCancelAllText"),
  btnClearAllText: document.getElementById("btnClearAllText"),

  dlStatus: document.getElementById("dlStatus"),
  dlBar: document.getElementById("dlBar"),
  dlText: document.getElementById("dlText"),
  txtStatus: document.getElementById("txtStatus"),
  txtBar: document.getElementById("txtBar"),
  txtText: document.getElementById("txtText"),
  allTxtStatus: document.getElementById("allTxtStatus"),
  allTxtBar: document.getElementById("allTxtBar"),
  allTxtText: document.getElementById("allTxtText"),

  offlineBadge: document.getElementById("offlineBadge"),

  // repeat
  repStart: document.getElementById("repStart"),
  repEnd: document.getElementById("repEnd"),
  repCount: document.getElementById("repCount"),
  repDelay: document.getElementById("repDelay"),
  btnRepeat: document.getElementById("btnRepeat"),
  btnStop: document.getElementById("btnStop"),
  hideTr: document.getElementById("hideTr"),
  hideAr: document.getElementById("hideAr"),

  // header
  btnBookmarks: document.getElementById("btnBookmarks"),
  btnContinue: document.getElementById("btnContinue"),
  btnOfflineMgr: document.getElementById("btnOfflineMgr"),

  // bookmarks modal
  bmDialog: document.getElementById("bmDialog"),
  closeBm: document.getElementById("closeBm"),
  bmList: document.getElementById("bmList"),

  // offline manager modal
  offDialog: document.getElementById("offDialog"),
  closeOff: document.getElementById("closeOff"),
  offAudioList: document.getElementById("offAudioList"),
  offTextList: document.getElementById("offTextList"),
  textPackFilter: document.getElementById("textPackFilter"),
  btnRefreshSizes: document.getElementById("btnRefreshSizes"),
  btnRefreshQuota: document.getElementById("btnRefreshQuota"),
  btnClearAllOfflineAudio: document.getElementById("btnClearAllOfflineAudio"),
  btnClearAllOfflineText: document.getElementById("btnClearAllOfflineText"),
  sizeSummary: document.getElementById("sizeSummary"),
  quotaSummary: document.getElementById("quotaSummary"),

  // global search download modal
  dlQDialog: document.getElementById("dlQDialog"),
  closeDlQ: document.getElementById("closeDlQ"),
  qBar: document.getElementById("qBar"),
  qText: document.getElementById("qText")
};

init();

async function init() {
  wireUI();
  registerSW();

  await loadBookmarksAndLastRead();

  setStatus("Süreler yükleniyor…");
  await loadSurahList();

  setStatus("Türkçe meal listesi…");
  await loadTranslationList();

  setStatus("Kâri listesi…");
  await loadReciterList();

  if (!state.translationEdition) {
    state.translationEdition = pickDefaultTranslation();
    store.set("translationEdition", state.translationEdition);
  }

  populateTranslationSelect();
  populateReciterSelect();

  el.searchScope.value = state.searchScope;
  el.searchHint.hidden = (state.searchScope !== "all");

  document.body.classList.toggle("hide-tr", store.get("hideTr", false));
  document.body.classList.toggle("hide-ar", store.get("hideAr", false));
  el.hideTr.checked = store.get("hideTr", false);
  el.hideAr.checked = store.get("hideAr", false);

  setStatus(`Sure ${state.currentSurah} yükleniyor…`);
  await loadSurah(state.currentSurah);

  setStatus("");
  applyViewMode(state.viewMode);
  initRepeatDefaults();
  await updateOfflineIndicators();
  await render();

  startReadTracker();
}

async function loadBookmarksAndLastRead(){
  const bms = await dbGetAll("bookmarks");
  state.bookmarks = new Map(bms.map(b => [b.id, b]));
  const lr = await dbGet("kv", "lastRead");
  state.lastRead = lr?.value || null;
}

function wireUI() {
  el.viewAyah.addEventListener("click", () => setViewMode("ayah"));
  el.viewPage.addEventListener("click", () => setViewMode("page"));

  el.surahSelect.addEventListener("change", async (e) => {
    state.currentSurah = Number(e.target.value);
    store.set("currentSurah", state.currentSurah);
    await loadSurah(state.currentSurah);
    initRepeatDefaults();
    await updateOfflineIndicators();
    await render();
  });

  el.pageSelect.addEventListener("change", async (e) => {
    state.currentPage = Number(e.target.value);
    await render();
  });

  el.prevPage.addEventListener("click", async () => { shiftPage(-1); await render(); });
  el.nextPage.addEventListener("click", async () => { shiftPage(1); await render(); });

  el.translationSelect.addEventListener("change", async (e) => {
    state.translationEdition = e.target.value;
    store.set("translationEdition", state.translationEdition);
    await loadSurah(state.currentSurah);
    initRepeatDefaults();
    await updateOfflineIndicators();
    await render();
  });

  el.reciterSelect.addEventListener("change", async (e) => {
    state.audioEdition = e.target.value;
    store.set("audioEdition", state.audioEdition);
    await loadSurah(state.currentSurah);
    await updateOfflineIndicators();
    await render();
  });

  el.searchScope.addEventListener("change", async (e) => {
    state.searchScope = e.target.value;
    store.set("searchScope", state.searchScope);
    el.searchHint.hidden = (state.searchScope !== "all");
    state.search = "";
    el.searchInput.value = "";
    await render();
  });

  el.searchInput.addEventListener("input", async (e) => {
    state.search = (e.target.value || "").trim().toLowerCase();
    await render();
  });

  el.fontSize.addEventListener("input", (e) => {
    const px = Number(e.target.value);
    document.documentElement.style.setProperty("--ayah-ar-size", `${px}px`);
  });

  el.btnTheme.addEventListener("click", toggleTheme);
  el.btnAbout.addEventListener("click", () => el.aboutDialog.showModal());
  el.closeAbout.addEventListener("click", () => el.aboutDialog.close());

  // Offline buttons
  el.btnDownloadAudio.addEventListener("click", () => downloadCurrentSurahAudioOffline());
  el.btnClearAudio.addEventListener("click", () => clearAudioForCurrent());
  el.btnDownloadText.addEventListener("click", () => downloadCurrentSurahTextOffline());
  el.btnClearText.addEventListener("click", () => clearTextForCurrent());
  el.btnDownloadAllText.addEventListener("click", () => downloadAllTextOffline());
  el.btnCancelAllText.addEventListener("click", () => cancelAllTextDownload());
  el.btnClearAllText.addEventListener("click", () => clearAllOfflineText());

  // Repeat
  el.btnRepeat.addEventListener("click", () => startRepeat());
  el.btnStop.addEventListener("click", () => stopRepeat());

  el.hideTr.addEventListener("change", () => {
    const v = el.hideTr.checked;
    document.body.classList.toggle("hide-tr", v);
    store.set("hideTr", v);
  });
  el.hideAr.addEventListener("change", () => {
    const v = el.hideAr.checked;
    document.body.classList.toggle("hide-ar", v);
    store.set("hideAr", v);
  });

  // Header
  el.btnBookmarks.addEventListener("click", () => openBookmarks());
  el.btnContinue.addEventListener("click", () => continueLastRead());
  el.btnOfflineMgr.addEventListener("click", () => openOfflineManager());

  // Modals
  el.closeBm.addEventListener("click", () => el.bmDialog.close());
  el.closeOff.addEventListener("click", () => el.offDialog.close());

  // Offline manager controls
  el.textPackFilter.addEventListener("change", async (e) => {
    state.textPackFilter = e.target.value;
    store.set("textPackFilter", state.textPackFilter);
    await renderOfflineLists();
  });

  el.btnRefreshSizes.addEventListener("click", async () => {
    await refreshSizeSummary(true);
    await renderOfflineLists();
  });
  el.btnRefreshQuota.addEventListener("click", async () => {
    await refreshQuotaSummary(true);
  });

  el.btnClearAllOfflineAudio.addEventListener("click", () => clearAllOfflineAudio());
  el.btnClearAllOfflineText.addEventListener("click", () => clearAllOfflineText());

  el.closeDlQ.addEventListener("click", () => el.dlQDialog.close());

  // Audio
  state.audio.addEventListener("ended", () => { state.playingKey = null; render(); });
}

function toggleTheme() {
  const root = document.documentElement;
  const isLight = root.getAttribute("data-theme") === "light";
  root.setAttribute("data-theme", isLight ? "" : "light");
  el.btnTheme.textContent = isLight ? "🌙" : "☀️";
}

function setViewMode(mode) {
  state.viewMode = mode;
  store.set("viewMode", mode);
  applyViewMode(mode);
  render();
}

function applyViewMode(mode) {
  el.viewAyah.classList.toggle("active", mode === "ayah");
  el.viewPage.classList.toggle("active", mode === "page");
  el.pageField.hidden = (mode !== "page");

  if (mode === "page" && state.currentPage == null) {
    const pages = getPages();
    state.currentPage = pages.length ? pages[0] : null;
    populatePageSelect();
  }
}

function shiftPage(delta) {
  const pages = getPages();
  if (!pages.length) return;
  const i = pages.indexOf(state.currentPage);
  const next = pages[Math.min(pages.length - 1, Math.max(0, i + delta))];
  state.currentPage = next;
  el.pageSelect.value = String(next);
}

function setStatus(msg) {
  el.status.textContent = msg || "";
  el.status.style.display = msg ? "block" : "none";
}

// ---------- Data ----------
async function loadSurahList() {
  const res = await fetchJSON(`${API}/surah`);
  state.surahs = res.data || [];
  el.surahSelect.innerHTML = state.surahs.map(s =>
    `<option value="${s.number}">${s.number}. ${s.englishName} (${s.name})</option>`
  ).join("");
  el.surahSelect.value = String(state.currentSurah);
}

async function loadTranslationList() {
  try {
    const r = await fetchJSON(`${API}/edition?language=tr&type=translation`);
    state.translationList = (r.data || []).sort((a,b) => (a.englishName||"").localeCompare(b.englishName||""));
  } catch {
    state.translationList = [{ identifier: "tr.diyanet", englishName: "Diyanet", name: "Türkçe" }];
  }
}

function pickDefaultTranslation() {
  const preferred = ["tr.diyanet", "tr.yazir", "tr.ates", "tr.ozturk"];
  for (const id of preferred) if (state.translationList.some(x => x.identifier === id)) return id;
  return state.translationList[0]?.identifier || "tr.diyanet";
}

function populateTranslationSelect() {
  el.translationSelect.innerHTML = state.translationList.map(x =>
    `<option value="${x.identifier}">${escapeHTML(x.englishName || x.name || x.identifier)}</option>`
  ).join("");
  el.translationSelect.value = state.translationEdition;
}

async function loadReciterList() {
  try {
    const r = await fetchJSON(`${API}/edition?format=audio&type=versebyverse&language=ar`);
    const list = r.data || [];
    state.reciterList = list
      .filter(x => (x.identifier || "").startsWith("ar."))
      .sort((a,b) => (a.englishName||"").localeCompare(b.englishName||""));

    if (!state.reciterList.some(x => x.identifier === state.audioEdition)) {
      state.audioEdition = state.reciterList[0]?.identifier || "ar.alafasy";
      store.set("audioEdition", state.audioEdition);
    }
  } catch {
    state.reciterList = [{ identifier: "ar.alafasy", englishName: "Alafasy" }];
  }
}

function populateReciterSelect() {
  el.reciterSelect.innerHTML = state.reciterList.map(x =>
    `<option value="${x.identifier}">${escapeHTML(x.englishName || x.name || x.identifier)}</option>`
  ).join("");
  el.reciterSelect.value = state.audioEdition;
}

function textPackId(surah){
  return `text-${state.arabicEdition}__${state.translationEdition}__s${surah}`;
}

async function loadSurah(surahNumber) {
  setStatus(`Sure ${surahNumber} yükleniyor…`);

  const packId = textPackId(surahNumber);

  try {
    const [ar, tr, au] = await Promise.all([
      fetchJSON(`${API}/surah/${surahNumber}/${state.arabicEdition}`),
      fetchJSON(`${API}/surah/${surahNumber}/${state.translationEdition}`),
      fetchJSON(`${API}/surah/${surahNumber}/${state.audioEdition}`)
    ]);

    state.data.arabicAyahs = ar.data?.ayahs || [];
    state.data.trAyahs = tr.data?.ayahs || [];
    state.data.audioAyahs = au.data?.ayahs || [];

    // snapshot pack for offline
    await saveTextPack(packId, surahNumber, state.data.arabicAyahs, state.data.trAyahs);

    setStatus("");
  } catch {
    const cached = await dbGet("textPacks", packId);
    if (cached?.arabicAyahs?.length) {
      state.data.arabicAyahs = cached.arabicAyahs;
      state.data.trAyahs = cached.trAyahs || [];
      setStatus("Offline: Metin+Meal cihazdan yüklendi.");
      setTimeout(() => setStatus(""), 1200);
    } else {
      setStatus("İnternet yok ve bu sure için offline metin+meal bulunamadı.");
    }
  }

  populatePageSelect(true);
  if (state.lastRead?.surah === state.currentSurah) state.highlightAyah = state.lastRead.ayah;
}

function populatePageSelect(resetToFirst = false) {
  const pages = getPages();
  el.pageSelect.innerHTML = pages.map(p => `<option value="${p}">${p}</option>`).join("");
  if (resetToFirst || state.currentPage == null) state.currentPage = pages[0] ?? null;
  if (state.currentPage != null) el.pageSelect.value = String(state.currentPage);
}

function getPages() {
  const pages = [...new Set((state.data.arabicAyahs||[]).map(a => a.page).filter(Boolean))];
  pages.sort((a,b) => a-b);
  return pages;
}

function buildMergedAyahs() {
  const trByNo = new Map((state.data.trAyahs||[]).map(a => [a.numberInSurah, a.text]));
  const auByNo = new Map((state.data.audioAyahs||[]).map(a => [a.numberInSurah, a.audio]));

  return (state.data.arabicAyahs||[]).map(a => ({
    no: a.numberInSurah,
    page: a.page,
    ar: a.text,
    tr: trByNo.get(a.numberInSurah) || "",
    audio: auByNo.get(a.numberInSurah) || null
  }));
}

// ---------- Render ----------
async function render() {
  const merged = buildMergedAyahs();

  if (merged.length) {
    el.repStart.max = String(merged.length);
    el.repEnd.max = String(merged.length);
  }

  if (state.searchScope === "all" && state.search) {
    await renderGlobalSearch();
    return;
  }

  let filtered = merged;
  if (state.viewMode === "page" && state.currentPage != null) filtered = filtered.filter(x => x.page === state.currentPage);
  if (state.search) filtered = filtered.filter(x => (x.tr || "").toLowerCase().includes(state.search));

  if (!filtered.length) {
    el.list.innerHTML = `<div class="ayah"><div class="tr">Sonuç bulunamadı.</div></div>`;
    return;
  }

  el.list.innerHTML = filtered.map(x => ayahCardHTML(x)).join("");

  document.querySelectorAll("[data-play]").forEach(btn => btn.addEventListener("click", () => onPlayClicked(btn.dataset.play)));
  document.querySelectorAll("[data-bm]").forEach(btn => btn.addEventListener("click", () => toggleBookmark(btn.dataset.bm)));
}

function ayahCardHTML(x) {
  const key = `${state.currentSurah}:${x.no}`;
  const isPlaying = state.playingKey === key;
  const isBm = state.bookmarks.has(key);

  return `
    <article class="ayah ${state.highlightAyah===x.no?"highlight":""}" id="a-${x.no}">
      <div class="ayahHead">
        <div class="badge">Ayet ${x.no} • Sayfa ${x.page ?? "-"}</div>
        <div class="tools">
          <button class="btn small star" data-bm="${key}">${isBm ? "★" : "☆"} Yer imi</button>
          <button class="btn small play" data-play="${key}">${isPlaying ? "⏸ Duraklat" : "▶ Dinle"}</button>
        </div>
      </div>
      <div class="ar" dir="rtl" lang="ar">${escapeHTML(x.ar)}</div>
      <div class="tr">${escapeHTML(x.tr)}</div>
    </article>
  `;
}

// ---------- Bookmarks & Continue ----------
async function loadBookmarksAndLastRead(){
  const bms = await dbGetAll("bookmarks");
  state.bookmarks = new Map(bms.map(b => [b.id, b]));
  const lr = await dbGet("kv", "lastRead");
  state.lastRead = lr?.value || null;
}

async function toggleBookmark(id) {
  if (state.bookmarks.has(id)) {
    state.bookmarks.delete(id);
    await dbDelete("bookmarks", id);
  } else {
    const [surah, ayah] = id.split(":").map(Number);
    const bm = { id, surah, ayah, ts: Date.now(), edition: state.translationEdition };
    state.bookmarks.set(id, bm);
    await dbPut("bookmarks", bm);
  }
  await render();
}

async function openBookmarks(){
  const all = [...state.bookmarks.values()].sort((a,b) => b.ts - a.ts);
  if (!all.length) {
    el.bmList.innerHTML = `<div class="ayah"><div class="tr">Henüz yer imi yok.</div></div>`;
  } else {
    el.bmList.innerHTML = all.map(b => `
      <div class="ayah">
        <div class="ayahHead">
          <div class="badge">Sure ${b.surah} • Ayet ${b.ayah}</div>
          <div class="tools">
            <button class="btn small" data-go="${b.id}">Git</button>
            <button class="btn small ghost" data-del="${b.id}">Sil</button>
          </div>
        </div>
        <div class="tr muted">${new Date(b.ts).toLocaleString("tr-TR")}</div>
      </div>
    `).join("");

    el.bmList.querySelectorAll("[data-go]").forEach(btn => btn.addEventListener("click", async () => { await goToAyahId(btn.dataset.go, true); el.bmDialog.close(); }));
    el.bmList.querySelectorAll("[data-del]").forEach(btn => btn.addEventListener("click", async () => {
      const id = btn.dataset.del;
      state.bookmarks.delete(id);
      await dbDelete("bookmarks", id);
      openBookmarks();
      await render();
    }));
  }
  el.bmDialog.showModal();
}

async function continueLastRead(){
  if (!state.lastRead) return alert("Kayıtlı bir 'kaldığın yer' bulunamadı.");
  await goToAyahId(`${state.lastRead.surah}:${state.lastRead.ayah}`, true);
}

async function goToAyahId(id, scroll=true){
  const [surah, ayah] = id.split(":").map(Number);
  if (state.currentSurah !== surah) {
    state.currentSurah = surah;
    store.set("currentSurah", surah);
    el.surahSelect.value = String(surah);
    await loadSurah(surah);
    initRepeatDefaults();
    await updateOfflineIndicators();
  }
  state.highlightAyah = ayah;
  await render();
  if (scroll) requestAnimationFrame(() => document.getElementById(`a-${ayah}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
}

// ---------- Read tracker ----------
function startReadTracker(){
  let timer = null;
  window.addEventListener("scroll", () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(captureReadingPosition, 180);
  }, { passive: true });
  setTimeout(captureReadingPosition, 400);
}

async function captureReadingPosition(){
  const cards = [...document.querySelectorAll(".ayah[id^='a-']")];
  if (!cards.length) return;
  const vh = window.innerHeight || 800;
  let best = null;
  for (const c of cards){
    const r = c.getBoundingClientRect();
    if (r.bottom > 80 && r.top < vh*0.6) { best = c; break; }
  }
  if (!best) return;
  const ayah = Number((best.id||"").replace("a-", ""));
  if (!ayah) return;
  const lr = { surah: state.currentSurah, ayah, ts: Date.now() };
  state.lastRead = lr;
  await dbPut("kv", { key: "lastRead", value: lr });
}

// ---------- Audio / Repeat ----------
function initRepeatDefaults(){
  const max = buildMergedAyahs().length || 7;
  const base = (state.lastRead?.surah === state.currentSurah) ? state.lastRead.ayah : 1;
  el.repStart.value = String(Math.max(1, Math.min(max, base)));
  el.repEnd.value = String(Math.max(1, Math.min(max, base + 2)));
}

function stopRepeat(){
  if (!state.repeat.running) return;
  state.repeat.cancelToken++;
  state.repeat.running = false;
  try { state.audio.pause(); } catch {}
  state.playingKey = null;
}

async function startRepeat(){
  stopRepeat();
  const merged = buildMergedAyahs();
  const max = merged.length;
  if (!max) return;

  let start = Number(el.repStart.value || 1);
  let end = Number(el.repEnd.value || start);
  let count = Number(el.repCount.value || 1);
  let delay = Number(el.repDelay.value || 0);

  start = Math.max(1, Math.min(max, start));
  end = Math.max(1, Math.min(max, end));
  if (end < start) [start, end] = [end, start];
  count = Math.max(1, Math.min(50, count));
  delay = Math.max(0, Math.min(10, delay));

  const token = ++state.repeat.cancelToken;
  state.repeat.running = true;

  for (let rep = 1; rep <= count; rep++) {
    for (let a = start; a <= end; a++) {
      if (token !== state.repeat.cancelToken) return;
      const item = merged.find(x => x.no === a);
      if (!item?.audio) continue;
      state.playingKey = `${state.currentSurah}:${a}`;
      state.highlightAyah = a;
      await render();
      await playAudio(item.audio);
      if (token !== state.repeat.cancelToken) return;
      if (delay) await sleep(delay*1000, token);
    }
  }

  state.repeat.running = false;
  state.playingKey = null;
  await render();
}

function onPlayClicked(key) {
  stopRepeat();
  if (state.playingKey === key && !state.audio.paused) {
    state.audio.pause();
    state.playingKey = null;
    render();
    return;
  }
  const ayahNo = Number(key.split(":")[1]);
  const item = buildMergedAyahs().find(x => x.no === ayahNo);
  if (!item?.audio) return alert("Bu ayet için ses bulunamadı (offline olabilir).");
  state.audio.src = item.audio;
  state.audio.play().catch(() => {});
  state.playingKey = key;
  state.highlightAyah = ayahNo;
  render();
}

function playAudio(url){
  return new Promise((resolve) => {
    try{
      state.audio.onended = () => resolve();
      state.audio.onerror = () => resolve();
      state.audio.src = url;
      const p = state.audio.play();
      if (p && p.catch) p.catch(() => resolve());
    }catch{ resolve(); }
  });
}

function sleep(ms, token){
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    const check = () => {
      if (token !== state.repeat.cancelToken) { clearTimeout(t); resolve(); }
      else requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}

// ---------- Offline Audio ----------
function audioCacheName(surah = state.currentSurah, reciter = state.audioEdition){
  return `quran-offline-${reciter}-s${surah}`;
}

async function downloadCurrentSurahAudioOffline() {
  if (state.downloadingAudio) return;
  stopRepeat();
  const urls = buildMergedAyahs().map(x => x.audio).filter(Boolean);
  if (!urls.length) return alert("Bu sure için ses bulunamadı.");

  state.downloadingAudio = true;
  el.dlStatus.hidden = false;
  el.dlBar.style.width = "0%";
  el.dlText.textContent = "İndiriliyor…";
  el.btnDownloadAudio.disabled = true;

  const cacheName = audioCacheName();
  const cache = await caches.open(cacheName);

  let okCount = 0;
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    const pct = Math.round((i / urls.length) * 100);
    el.dlBar.style.width = `${pct}%`;
    el.dlText.textContent = `İndiriliyor: ${i+1}/${urls.length}`;
    try {
      const req = new Request(url, { mode: "cors" });
      const existing = await cache.match(req);
      if (!existing) {
        const res = await fetch(req);
        if (res.ok) { await cache.put(req, res.clone()); okCount++; }
      } else okCount++;
    } catch {}
  }

  el.dlBar.style.width = "100%";
  el.dlText.textContent = `Tamamlandı. Offline ses hazır: ${okCount}/${urls.length}`;
  state.downloadingAudio = false;
  el.btnDownloadAudio.disabled = false;

  await dbDelete("sizeCache", `audio:${cacheName}`);
  await updateOfflineIndicators();
}

async function clearAudioForCurrent(){
  const name = audioCacheName();
  await caches.delete(name);
  await dbDelete("sizeCache", `audio:${name}`);
  alert("Seçili sure offline ses paketi silindi.");
  await updateOfflineIndicators();
}

// ---------- Offline Text ----------
async function saveTextPack(id, surah, arabicAyahs, trAyahs){
  const bytesApprox = approximateJsonBytes({ arabicAyahs, trAyahs });
  await dbPut("textPacks", {
    id,
    surah,
    arabicEdition: state.arabicEdition,
    translationEdition: state.translationEdition,
    ts: Date.now(),
    bytesApprox,
    arabicAyahs,
    trAyahs
  });
  await dbDelete("sizeCache", `summary:${state.arabicEdition}`);
}

async function downloadCurrentSurahTextOffline(){
  if (state.downloadingText) return;
  state.downloadingText = true;
  el.txtStatus.hidden = false;
  el.txtBar.style.width = "0%";
  el.txtText.textContent = "İndiriliyor…";
  el.btnDownloadText.disabled = true;

  const surah = state.currentSurah;
  const packId = textPackId(surah);

  try {
    const [ar, tr] = await Promise.all([
      fetchJSON(`${API}/surah/${surah}/${state.arabicEdition}`),
      fetchJSON(`${API}/surah/${surah}/${state.translationEdition}`)
    ]);

    el.txtBar.style.width = "60%";
    el.txtText.textContent = "Kaydediliyor…";

    await saveTextPack(packId, surah, ar.data?.ayahs || [], tr.data?.ayahs || []);

    el.txtBar.style.width = "100%";
    el.txtText.textContent = "Tamamlandı. Offline okuma hazır.";
  } catch {
    el.txtText.textContent = "Hata: Metin+Meal indirilemedi.";
  }

  state.downloadingText = false;
  el.btnDownloadText.disabled = false;
  await updateOfflineIndicators();
}

async function clearTextForCurrent(){
  const id = textPackId(state.currentSurah);
  await dbDelete("textPacks", id);
  alert("Seçili sure offline metin+meal paketi silindi.");
  await updateOfflineIndicators();
}

// Toplu indirme + iptal
async function downloadAllTextOffline(){
  if (state.downloadingAllText) return;
  if (!confirm("Bu işlem seçili meal için tüm Kur’ân metin+meal verisini indirir (büyük olabilir). Devam edilsin mi?")) return;

  state.downloadingAllText = true;
  el.btnCancelAllText.disabled = false;
  el.allTxtStatus.hidden = false;
  el.allTxtBar.style.width = "0%";
  el.allTxtText.textContent = "İndiriliyor…";
  el.btnDownloadAllText.disabled = true;

  const token = Date.now();
  await dbPut("kv", { key: "allTextDownloadToken", value: token });

  try {
    const [qar, qtr] = await Promise.all([
      fetchJSON(`${API}/quran/${state.arabicEdition}`),
      fetchJSON(`${API}/quran/${state.translationEdition}`)
    ]);

    const arabicSurahs = qar.data?.surahs || [];
    const trSurahs = qtr.data?.surahs || [];
    const trMap = new Map(trSurahs.map(s => [s.number, s.ayahs || []]));

    for (let i = 0; i < arabicSurahs.length; i++) {
      const s = arabicSurahs[i];
      const surahNo = s.number;

      const savedToken = (await dbGet("kv", "allTextDownloadToken"))?.value;
      if (savedToken !== token) throw new Error("cancelled");

      const pct = Math.round((i / arabicSurahs.length) * 100);
      el.allTxtBar.style.width = `${pct}%`;
      el.allTxtText.textContent = `Kaydediliyor… Sure ${surahNo}/114`;

      await saveTextPack(textPackId(surahNo), surahNo, s.ayahs || [], trMap.get(surahNo) || []);
      if (i % 6 === 0) await new Promise(r => setTimeout(r, 0));
    }

    el.allTxtBar.style.width = "100%";
    el.allTxtText.textContent = "Tamamlandı. Tüm Kur’ân offline okuma hazır.";
  } catch (e) {
    if (String(e).includes("cancelled")) el.allTxtText.textContent = "İptal edildi.";
    else el.allTxtText.textContent = "Hata: Tüm Kur’ân indirilemedi.";
  }

  state.downloadingAllText = false;
  el.btnCancelAllText.disabled = true;
  el.btnDownloadAllText.disabled = false;
  await updateOfflineIndicators();
}

async function cancelAllTextDownload(){
  // invalidate token so loop exits
  await dbPut("kv", { key: "allTextDownloadToken", value: -1 });
  el.allTxtText.textContent = "İptal isteği gönderildi…";
  el.btnCancelAllText.disabled = true;
}

async function clearAllOfflineText(){
  if (!confirm("Tüm offline OKUMA paketleri silinsin mi?")) return;
  await dbClear("textPacks");
  await dbClear("sizeCache");
  alert("Tüm offline okuma paketleri silindi.");
  await updateOfflineIndicators();
  if (el.offDialog.open) await openOfflineManager();
}

async function clearAllOfflineAudio(){
  if (!confirm("Tüm offline SES paketleri silinsin mi?")) return;
  const keys = (await caches.keys()).filter(k => k.startsWith("quran-offline-"));
  await Promise.all(keys.map(k => caches.delete(k)));
  // remove related size cache entries
  const sc = await dbGetAll("sizeCache");
  await Promise.all(sc.filter(x => (x.key||"").startsWith("audio:")).map(x => dbDelete("sizeCache", x.key)));
  alert("Tüm offline ses paketleri silindi.");
  await updateOfflineIndicators();
  if (el.offDialog.open) await openOfflineManager();
}

// ---------- Offline indicators ----------
async function updateOfflineIndicators(){
  const hasAudio = (await caches.keys()).includes(audioCacheName());
  const pack = await dbGet("textPacks", textPackId(state.currentSurah));
  const hasText = !!(pack?.arabicAyahs?.length);

  el.packWarning.hidden = hasText;

  if (hasAudio || hasText) {
    el.offlineBadge.hidden = false;
    el.offlineBadge.textContent = `Offline hazır: ${hasText ? "Okuma" : ""}${hasText && hasAudio ? " + " : ""}${hasAudio ? "Ses" : ""}`;
  } else {
    el.offlineBadge.hidden = true;
    el.offlineBadge.textContent = "";
  }
}

// ---------- Offline Manager ----------
async function openOfflineManager(){
  await populateTextPackFilter();
  await renderOfflineLists();
  await refreshSizeSummary(false);
  await refreshQuotaSummary(false);
  el.offDialog.showModal();
}

async function populateTextPackFilter(){
  const packs = await dbGetAll("textPacks");
  const editions = [...new Set(packs.map(p => p.translationEdition).filter(Boolean))].sort();
  const opts = [
    { v: "all", t: "Tümü" },
    { v: "current", t: `Sadece seçili meal (${state.translationEdition})` }
  ].concat(editions.map(ed => ({ v: ed, t: ed })));

  el.textPackFilter.innerHTML = opts.map(o => `<option value="${escapeHTML(o.v)}">${escapeHTML(o.t)}</option>`).join("");
  if (!opts.some(o => o.v === state.textPackFilter)) state.textPackFilter = "all";
  el.textPackFilter.value = state.textPackFilter;
}

async function renderOfflineLists(){
  // audio
  const audioKeys = (await caches.keys()).filter(k => k.startsWith("quran-offline-"));
  if (!audioKeys.length) {
    el.offAudioList.innerHTML = `<div class="ayah"><div class="tr">Offline ses paketi yok.</div></div>`;
  } else {
    const sizeEntries = await dbGetAll("sizeCache");
    const sizeMap = new Map(sizeEntries.filter(e=> (e.key||"").startsWith("audio:")).map(e => [e.key.replace("audio:",""), e.bytes]));

    el.offAudioList.innerHTML = audioKeys.map(k => {
      const parsed = parseAudioKey(k);
      const sz = sizeMap.get(k);
      return `
        <div class="ayah">
          <div class="ayahHead">
            <div class="badge">Sure ${parsed.surah ?? "?"} • ${escapeHTML(parsed.reciter ?? k)}</div>
            <div class="tools">
              <span class="muted tiny">${sz!=null ? formatBytes(sz) : "Boyut: ?"}</span>
              <button class="btn small" data-audgo="${k}">Aç</button>
              <button class="btn small ghost" data-auddel="${k}">Sil</button>
            </div>
          </div>
          <div class="tr muted">Cache: ${escapeHTML(k)}</div>
        </div>
      `;
    }).join("");

    el.offAudioList.querySelectorAll("[data-auddel]").forEach(btn => btn.addEventListener("click", async () => {
      const k = btn.dataset.auddel;
      await caches.delete(k);
      await dbDelete("sizeCache", `audio:${k}`);
      await renderOfflineLists();
      await refreshSizeSummary(false);
      await updateOfflineIndicators();
    }));

    el.offAudioList.querySelectorAll("[data-audgo]").forEach(btn => btn.addEventListener("click", async () => {
      const parsed = parseAudioKey(btn.dataset.audgo);
      if (parsed.surah) {
        await goToAyahId(`${parsed.surah}:1`, true);
        el.offDialog.close();
      }
    }));
  }

  // text packs
  let packs = (await dbGetAll("textPacks")).sort((a,b)=> (b.ts||0)-(a.ts||0));
  const filter = state.textPackFilter;
  if (filter === "current") packs = packs.filter(p => p.translationEdition === state.translationEdition);
  else if (filter !== "all") packs = packs.filter(p => p.translationEdition === filter);

  if (!packs.length) {
    el.offTextList.innerHTML = `<div class="ayah"><div class="tr">Offline okuma paketi yok (filtreye göre).</div></div>`;
  } else {
    el.offTextList.innerHTML = packs.map(p => `
      <div class="ayah">
        <div class="ayahHead">
          <div class="badge">Sure ${p.surah} • ${escapeHTML(p.translationEdition)}</div>
          <div class="tools">
            <span class="muted tiny">${p.bytesApprox ? formatBytes(p.bytesApprox) : "Boyut: ?"}</span>
            <button class="btn small" data-txtgo="${p.surah}">Aç</button>
            <button class="btn small ghost" data-txtdel="${p.id}">Sil</button>
          </div>
        </div>
        <div class="tr muted">Arapça: ${escapeHTML(p.arabicEdition)} • Kaydedildi: ${new Date(p.ts).toLocaleString("tr-TR")}</div>
      </div>
    `).join("");

    el.offTextList.querySelectorAll("[data-txtdel]").forEach(btn => btn.addEventListener("click", async () => {
      await dbDelete("textPacks", btn.dataset.txtdel);
      await populateTextPackFilter();
      await renderOfflineLists();
      await refreshSizeSummary(false);
      await updateOfflineIndicators();
    }));

    el.offTextList.querySelectorAll("[data-txtgo]").forEach(btn => btn.addEventListener("click", async () => {
      await goToAyahId(`${btn.dataset.txtgo}:1`, true);
      el.offDialog.close();
    }));
  }
}

function parseAudioKey(k){
  const m = /^quran-offline-(.+)-s(\d+)$/.exec(k);
  if (!m) return { reciter: null, surah: null };
  return { reciter: m[1], surah: Number(m[2]) };
}

// ---------- Sizes (approx) ----------
async function refreshSizeSummary(forceRecalc){
  const cacheKey = `summary:${state.arabicEdition}`;
  const cached = await dbGet("sizeCache", cacheKey);
  if (cached && !forceRecalc) {
    el.sizeSummary.hidden = false;
    el.sizeSummary.textContent = cached.text;
    return;
  }
  if (state.sizeCalcRunning) return;
  state.sizeCalcRunning = true;

  el.sizeSummary.hidden = false;
  el.sizeSummary.textContent = "Boyutlar hesaplanıyor…";

  const audioKeys = (await caches.keys()).filter(k => k.startsWith("quran-offline-"));
  let audioTotal = 0;
  for (let i=0;i<audioKeys.length;i++){
    const k = audioKeys[i];
    let entry = await dbGet("sizeCache", `audio:${k}`);
    if (!entry || forceRecalc) {
      const bytes = await estimateCacheSizeBytes(k);
      await dbPut("sizeCache", { key: `audio:${k}`, bytes, ts: Date.now() });
      entry = { bytes };
    }
    audioTotal += (entry.bytes || 0);
  }

  const packs = await dbGetAll("textPacks");
  let textTotal = 0;
  for (const p of packs) textTotal += (p.bytesApprox || approximateJsonBytes({ arabicAyahs: p.arabicAyahs, trAyahs: p.trAyahs }));

  const msg = `Toplam yaklaşık depolama: Okuma ${formatBytes(textTotal)} • Ses ${formatBytes(audioTotal)} • Genel ${formatBytes(textTotal+audioTotal)}`;
  await dbPut("sizeCache", { key: cacheKey, text: msg, ts: Date.now() });
  el.sizeSummary.textContent = msg;
  state.sizeCalcRunning = false;
}

async function estimateCacheSizeBytes(cacheName){
  try {
    const cache = await caches.open(cacheName);
    const reqs = await cache.keys();
    let sum = 0;
    for (let i=0;i<reqs.length;i++){
      const res = await cache.match(reqs[i]);
      if (!res) continue;
      const cl = res.headers.get("content-length");
      if (cl) { sum += Number(cl); continue; }
      const buf = await res.clone().arrayBuffer();
      sum += buf.byteLength;
      if (i % 10 === 0) await new Promise(r=>setTimeout(r,0));
    }
    return sum;
  } catch {
    return 0;
  }
}

function approximateJsonBytes(obj){
  try { return JSON.stringify(obj).length * 2; } catch { return 0; }
}

function formatBytes(bytes){
  if (bytes == null) return "?";
  const units = ["B","KB","MB","GB"];
  let b = bytes;
  let u = 0;
  while (b >= 1024 && u < units.length-1) { b/=1024; u++; }
  return `${b.toFixed(u===0?0:1)} ${units[u]}`;
}

// ---------- Storage quota ----------
async function refreshQuotaSummary(force){
  const key = "quota:default";
  const cached = await dbGet("quotaCache", key);
  if (cached && !force) {
    el.quotaSummary.hidden = false;
    el.quotaSummary.textContent = cached.text;
    return;
  }
  if (!navigator.storage || !navigator.storage.estimate) {
    el.quotaSummary.hidden = false;
    el.quotaSummary.textContent = "Depolama kotası: Bu tarayıcı estimate API’yi desteklemiyor.";
    await dbPut("quotaCache", { key, text: el.quotaSummary.textContent, ts: Date.now() });
    return;
  }
  try {
    const est = await navigator.storage.estimate();
    const usage = est.usage ?? null;
    const quota = est.quota ?? null;
    const free = (usage!=null && quota!=null) ? Math.max(0, quota-usage) : null;
    const msg = `Tarayıcı depolama: Kullanılan ${formatBytes(usage)} • Kota ${formatBytes(quota)} • Boş ${formatBytes(free)}`;
    el.quotaSummary.hidden = false;
    el.quotaSummary.textContent = msg;
    await dbPut("quotaCache", { key, text: msg, ts: Date.now() });
  } catch {
    const msg = "Depolama kotası: Hesaplanamadı.";
    el.quotaSummary.hidden = false;
    el.quotaSummary.textContent = msg;
    await dbPut("quotaCache", { key, text: msg, ts: Date.now() });
  }
}

// ---------- Global search (unchanged) ----------
async function ensureGlobalSearchCache(){
  const edition = state.translationEdition;
  const cached = await dbGet("searchCache", edition);
  if (cached?.items?.length) return cached.items;

  el.dlQDialog.showModal();
  el.qBar.style.width = "0%";
  el.qText.textContent = "İndiriliyor…";

  const res = await fetchJSON(`${API}/quran/${edition}`);
  const surahs = res.data?.surahs || [];

  const items = [];
  let total = 0;
  for (const s of surahs) total += (s.ayahs || []).length;

  let done = 0;
  for (const s of surahs){
    for (const a of (s.ayahs || [])){
      items.push({ surah: s.number, ayah: a.numberInSurah, text: a.text });
      done++;
      if (done % 350 === 0) {
        const pct = Math.round((done/total)*100);
        el.qBar.style.width = `${pct}%`;
        el.qText.textContent = `Kaydediliyor… ${done}/${total}`;
        await new Promise(r => setTimeout(r, 0));
      }
    }
  }

  await dbPut("searchCache", { edition, items, ts: Date.now() });
  el.qBar.style.width = "100%";
  el.qText.textContent = `Hazır. ${items.length} ayet indekslendi.`;
  setTimeout(() => { try{ el.dlQDialog.close(); }catch{} }, 500);
  return items;
}

async function renderGlobalSearch(){
  const q = state.search;
  if (!q) { el.list.innerHTML = ""; return; }

  setStatus("Tüm Kur’ân araması…");
  const items = await ensureGlobalSearchCache();

  const matches = [];
  const qLower = q.toLowerCase();
  for (const it of items){
    if ((it.text||"").toLowerCase().includes(qLower)) {
      matches.push(it);
      if (matches.length >= 120) break;
    }
  }

  setStatus("");

  if (!matches.length) {
    el.list.innerHTML = `<div class="ayah"><div class="tr">Sonuç bulunamadı.</div></div>`;
    return;
  }

  el.list.innerHTML = matches.map(m => {
    const id = `${m.surah}:${m.ayah}`;
    return `
      <div class="ayah">
        <div class="ayahHead">
          <div class="badge">Sure ${m.surah} • Ayet ${m.ayah}</div>
          <div class="tools"><button class="btn small" data-go="${id}">Git</button></div>
        </div>
        <div class="tr">${escapeHTML(m.text)}</div>
      </div>
    `;
  }).join("");

  el.list.querySelectorAll("[data-go]").forEach(btn => btn.addEventListener("click", async () => {
    const id = btn.dataset.go;
    await goToAyahId(id, true);
    state.searchScope = "surah";
    el.searchScope.value = "surah";
    store.set("searchScope", "surah");
    state.search = "";
    el.searchInput.value = "";
    await render();
  }));
}

// ---------- Helpers ----------
function escapeHTML(s) {
  return (s ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"
  }[c]));
}

async function fetchJSON(url) {
  const res = await fetch(url, { headers: { "Accept": "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

function registerSW() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(()=>{});
  }
}
