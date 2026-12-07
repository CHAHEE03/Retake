"use strict";

const $ = (id) => document.getElementById(id);
// window.pywebview.api.<이름>() 을 api.<이름>() 으로
const api = new Proxy({}, { get: (_, name) => (...args) => window.pywebview.api[name](...args) });
const COLORS = ["#4b8bff", "#ff8a4c", "#3ecf8e", "#e26bd6", "#f5c542", "#4cc9f0", "#ff6b81", "#a78bfa"];
const LANG_NAMES = { ko: "한국어", en: "영어", ja: "일본어", zh: "중국어" };

const S = {
  file: null,          // 시작 화면에서 고른 파일
  project: null,       // { version, media_path, language, speakers, segments }
  projectPath: null,   // 저장한 적 있으면 그 경로 (다음 저장은 묻지 않음)
  dirty: false,
  active: -1,          // 지금 재생 중인 줄
  loopIdx: -1,         // 반복할 줄
  loop: false,
  triedPreview: false,
  userScrollAt: 0,
  shotBase: "",        // 캡처 이미지 주소 앞부분 (토큰 포함)
  shotVer: {},         // 다시 캡처한 줄은 새로 불러오게
  capturing: false,
  sel: new Set(),      // 선택한 줄 번호 (일괄 수정용)
  undo: [],            // 되돌리기용 이전 상태들
};
const KIND_NAMES = { scene: "장면", act: "지문", effect: "효과", music: "음악", memo: "메모" };
const video = $("video");

/* 앱 안 확인 창 (브라우저 confirm·prompt 대신 모양을 맞춘다).
   ask(제목, {text, ok, danger, value}) → 확인: true (value를 주면 적은 글), 취소·Esc·바깥 클릭: null */
function ask(title, { text = "", ok = "확인", danger = false, value } = {}) {
  return new Promise((done) => {
    const m = document.createElement("div");
    m.className = "modal ask";
    m.innerHTML = `<section class="close-card" role="alertdialog"><h2></h2><p></p>${value !== undefined ? '<input class="ask-in" spellcheck="false">' : ""}`
      + `<div class="close-btns"><button class="btn ghost">취소</button><button class="btn ${danger ? "danger" : "primary"}"></button></div></section>`;
    m.querySelector("h2").textContent = title;
    const p = m.querySelector("p");
    if (text) p.textContent = text; else p.remove();
    const [no, yes] = m.querySelectorAll("button"), inp = m.querySelector("input");
    yes.textContent = ok;
    if (inp) inp.value = value;
    const end = (v) => { m.remove(); removeEventListener("keydown", key, true); done(v); };
    // 밑에 열린 창이 Esc·Enter를 같이 받지 않게 먼저 가로챈다
    const key = (e) => {
      if (e.key !== "Escape" && e.key !== "Enter") return;
      e.stopPropagation(); e.preventDefault();
      e.key === "Escape" ? end(null) : yes.click();
    };
    no.onclick = () => end(null);
    yes.onclick = () => (inp ? (inp.value.trim() ? end(inp.value.trim()) : inp.focus()) : end(true));
    m.onpointerdown = (e) => { if (e.target === m) end(null); };
    addEventListener("keydown", key, true);
    document.body.append(m);
    (inp || yes).focus();
    inp?.select();
  });
}

/* ── 작은 도우미 ── */
function fmt(t) {
  if (!isFinite(t) || t < 0) t = 0;
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = Math.floor(t % 60), d = Math.floor((t % 1) * 10);
  return (h ? h + ":" : "") + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0") + "." + d;
}
const baseName = (p) => (p || "").split(/[\\/]/).pop();
const segs = () => S.project.segments;
const spkNum = (id) => parseInt(String(id).split("_").pop(), 10) || 0;
const color = (id) => COLORS[spkNum(id) % COLORS.length];
const spkName = (id) => S.project.speakers[id] || spkDefault(id);
// 이름이 비었을 때 붙이는 "화자N" (다른 화자가 이미 쓰는 이름은 피한다). 예전엔 SPEAKER_0 같은 속 번호가 그대로 보였다
function spkDefault(id, sp = S.project.speakers) {
  const used = new Set(Object.entries(sp).filter(([k]) => k !== id).map(([, v]) => v));
  let n = spkNum(id) + 1;
  while (used.has(`화자${n}`)) n++;
  return `화자${n}`;
}
/* ── 한 줄의 상태 규칙: 사람이 고친 칸은 덮지 않고, 입력이 바뀐 자동 칸만 다시 만든다 (경우의 수 시험은 아래) ──
   원문 글 = orig ?? text. asr = 처음 인식된 원문 (사람이 처음 고칠 때 남김, 고친 적 없으면 없음)
   시간: fix.start/end = 사람이 맞춤, al = 이 원문으로 시간을 맞췄다
   번역: orig 가 있으면 text 는 한국어. stale = 원문이 바뀌어 번역이 낡음, trEd = 한국어를 사람이 고침 */
const srcOf = (s) => s.orig ?? s.text;
const isEdited = (s) => !s.kind && s.asr !== undefined && srcOf(s) !== s.asr;  // 원문 글을 사람이 고친 줄
const needAlign = (s) => !s.kind && isEdited(s) && s.al !== srcOf(s);  // 고친 글에 시간을 아직 안 맞춤
const needTr = (s) => !s.kind && !!srcOf(s).trim() && (s.orig == null || !!s.stale);  // 번역이 없거나 낡음
const keepText = (s) => isEdited(s) || !!s.trEd;  // 다시 인식이 글을 바꾸면 안 되는 줄 (고친 번역의 원문도 지킨다)
const isSpkEdited = (s) => !s.kind && s.asrSpk !== undefined && s.speaker !== s.asrSpk;  // 사람이 화자를 바꾼 줄
const isTouched = (s) => isEdited(s) || isSpkEdited(s);  // 사람이 손댄 줄 (글 또는 화자) → 번호 옆 점
// 화자를 사람이 바꾼다: 원래(인식/직전) 화자를 asrSpk 에 남겨 두면 되돌릴 때 표시도 사라진다. 다시 나누기·다시 인식은 ok 를 지킨다
function setSpeaker(s, id) {
  if (s.asrSpk === undefined) s.asrSpk = s.speaker;
  s.speaker = id;
  s.ok = 1;
  delete s.unsure;
}
function setSrc(s, t) {  // 원문 글을 고침
  if (!s.kind && s.asr === undefined) s.asr = srcOf(s);
  if (s.orig == null) s.text = t;
  else if (t !== s.orig) { s.orig = t; s.stale = true; }
}
function setShown(s, t) {  // 화면의 대사 칸을 고침: 번역한 줄이면 한국어, 아니면 원문
  if (s.orig == null) return setSrc(s, t);
  s.text = t;
  s.trEd = true;
}
function applyTr(s, src, ko) {  // 번역 결과
  s.orig = src;
  if (ko) s.text = ko;
  delete s.stale;
  delete s.trEd;
}
function applyRecog(s, t) {  // 다시 인식이 새로 받아쓴 원문 (keepText 가 아닌 줄만 온다)
  if (s.orig == null) s.text = t;
  else if (t !== s.orig) { s.orig = t; s.stale = true; }
  delete s.asr;
}
// 내보낼 대사: tr 번역문(지금 text) / orig 원문 / both 같이(원문을 sub 로 둘째 줄에). 번역 안 한 대본·줄은 그대로
//  - 원문: 번역 안 한 줄은 원래 글 그대로, 원문이 빈 줄(번역 줄을 나눈 뒷줄: 원문은 앞줄에 통째로)은 뺀다
//  - 같이: 원문이 번역문과 같으면(이름 등) 둘째 줄을 안 붙인다
function langSegs(a, mode) {
  if (mode !== "orig" && mode !== "both") return a;
  return a.flatMap((s) => {
    if (s.kind || s.orig == null) return [s];
    if (mode === "orig") return s.orig ? [{ ...s, text: s.orig }] : [];
    return s.orig && s.orig !== s.text ? [{ ...s, sub: s.orig }] : [s];
  });
}
function mergeLine(a, b) {  // 같은 화자 두 줄을 a 하나로 (시간은 부르는 쪽에서)
  if (isEdited(a) || isEdited(b)) a.asr = `${a.asr ?? srcOf(a)} ${b.asr ?? srcOf(b)}`.trim();
  if (a.orig != null || b.orig != null) {
    if (a.orig == null || b.orig == null || b.stale) a.stale = true;  // 한쪽만 번역했으면 한국어 칸에 원문이 섞인다
    if (b.trEd) a.trEd = true;
    a.orig = `${srcOf(a)} ${srcOf(b)}`.trim();
  }
  a.text = `${a.text} ${b.text}`.trim();
}
const busy = () => {
  const el = document.activeElement;
  return el && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName));
};

let toastTimer;
function toast(msg, err = false, action = null) {
  const t = $("toast");
  t.textContent = msg;
  if (action) {  // 예: 내보낸 뒤 '폴더 열기'
    const b = document.createElement("button");
    b.textContent = action.label;
    b.onclick = () => { t.hidden = true; action.fn(); };
    t.append(b);
  }
  t.classList.toggle("err", err);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), err || action ? 5000 : 2600);
}

function setChip(el, id) {
  el.style.setProperty("--c", color(id));
  el.textContent = spkName(id);
  el.dataset.spk = id;
}

// 자동 저장은 하지 않는다: 저장은 Ctrl+S, 작업이 닫힐 때(닫기 · 다른 작업 · 새로 만들기) askSave 가 묻는다
// 대신 강제 종료·오류 대비 복구 사본만 따로 (원본 작업 파일은 그대로): 고친 게 있으면 2분 30초마다 + 큰 작업 끝난 뒤 (withProgress)
const recKey = () => S.projectPath || "media:" + (S.project?.media_path || "");
function recoverNow() { if (S.project && S.dirty && SET.recover !== "off") api.recover_put(recKey(), S.project); }
setInterval(recoverNow, 150000);
function setDirty(v) {
  S.dirty = v;
  if (window.pywebview) api.set_dirty(v);
  renderTitle();
  if (v) setSaveState("저장 안 됨");
}

function setSaveState(text, err = false) {
  $("saveState").textContent = text;
  $("saveState").classList.toggle("err", err);
}

function renderTitle() {
  const t = $("docTitle");
  t.textContent = "";
  if (!S.project || $("editor").hidden) return;
  const b = document.createElement("b");
  b.textContent = docName();
  t.append(b);
  if (S.dirty) {
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.title = "저장하지 않은 변경";
    t.append(dot);
  }
}

// 지금 작업이 닫힐 때만 (닫기 · 다른 작업 열기 · 새로 만들기) 묻는다. 홈 화면은 작업을 열어 둔 채라 묻지 않는다.
// Windows 표준: 저장 / 저장 안 함 / 취소. 넘어가도 되면 true
function askSave() {
  if (!S.dirty || !S.project) return Promise.resolve(true);
  $("closeTitle").textContent = `"${docName()}"의 변경 내용을 저장할까요?`;
  $("closeDlg").hidden = false;
  $("closeSave").focus();
  return new Promise((res) => {
    const done = (v) => { $("closeDlg").hidden = true; res(v); };
    $("closeCancel").onclick = () => done(false);
    $("closeDiscard").onclick = () => { api.recover_drop(recKey()); setDirty(false); done(true); };  // 버린 변경은 되살리지 않는다
    $("closeSave").onclick = async () => { await save(); if (!S.dirty) done(true); };  // 저장 실패·위치 고르기 취소면 창을 그대로
    $("closeDlg").onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } };
  });
}

function showView(name) {
  $("home").hidden = name !== "home";
  $("editor").hidden = name !== "editor";
  $("topbar").hidden = name !== "editor";
  document.querySelector(".status-keys").hidden = name !== "editor";
  if (name === "home") {
    video.pause();
    loadRecent();
  }
  renderTitle();
  renderStatus();
  if (window.pywebview) api.set_title(name === "editor" && S.project ? docName() : "");
}

const docName = () => baseName(S.projectPath || S.project.media_path).replace(/\.json$/i, "");

function renderStatus() {
  const p = S.project;
  $("statusLeft").textContent = p && !$("editor").hidden
    ? `대사 ${p.segments.filter((x) => !x.kind).length}줄 · 화자 ${Object.keys(p.speakers).length}명 · ${LANG_NAMES[p.language] || p.language}`
    : "준비됨";
}

/* ── 홈 ── */
function ago(sec) {
  const d = Date.now() / 1000 - sec;
  if (d < 60) return "방금 전";
  if (d < 3600) return `${Math.floor(d / 60)}분 전`;
  if (d < 86400) return `${Math.floor(d / 3600)}시간 전`;
  if (d < 86400 * 7) return `${Math.floor(d / 86400)}일 전`;
  const t = new Date(sec * 1000);
  return `${t.getFullYear()}. ${t.getMonth() + 1}. ${t.getDate()}.`;
}

function thumbEl(r, cls) {
  const el = document.createElement("div");
  el.className = cls;
  if (r.thumb) {
    el.classList.add("has");
    el.style.backgroundImage = `url("${r.thumb}")`;
  }
  el.innerHTML += '<svg><use href="#i-wave"/></svg>';
  return el;
}

async function loadRecent() {
  const items = window.pywebview ? await api.recent_list() : [];
  const box = $("recent");
  box.textContent = "";
  const top = items.find((r) => r.exists);
  $("resume").hidden = !top;
  $("first").hidden = !!top;
  $("steps").hidden = !!top;
  $("recentHead").hidden = !items.length;
  $("recentCount").textContent = items.length ? `${items.length}개` : "";
  $("homeTitle").textContent = top ? "다시 연습해 볼까요?" : "어서 오세요";
  $("homeSub").textContent = top ? "마지막으로 하던 작업을 이어서 하거나 새 영상으로 시작하세요."
                                 : "영상을 넣으면 화자별 대본을 만들어 드려요.";
  if (top) {
    const th = thumbEl(top, "resume-thumb");
    $("resumeThumb").replaceWith(th);
    th.id = "resumeThumb";
    $("resumeName").textContent = top.name;
    $("resumeMeta").textContent = `${ago(top.updated)} · 대사 ${top.lines}줄 · 화자 ${top.speakers}명`;
    $("resumeBtn").onclick = () => openProjectPath(top.path);
  }
  if (S.project) {  // 홈에 와도 작업은 열린 채: 그 작업으로 돌아가기 (저장 안 했으면 알린다)
    $("resume").hidden = false;
    $("first").hidden = $("steps").hidden = true;
    const th = thumbEl(top?.path === S.projectPath ? top : {}, "resume-thumb");
    $("resumeThumb").replaceWith(th);
    th.id = "resumeThumb";
    $("resumeName").textContent = docName();
    $("resumeMeta").textContent = `${S.dirty ? "저장 안 됨 · " : "열려 있음 · "}대사 ${segs().filter((x) => !x.kind).length}줄 · 화자 ${Object.keys(S.project.speakers).length}명`;
    $("resumeMeta").classList.toggle("unsaved", S.dirty);
    $("resumeBtn").onclick = () => showView("editor");
  } else $("resumeMeta").classList.remove("unsaved");
  for (const r of items) {
    const card = document.createElement("div");
    card.className = "card" + (r.exists ? "" : " missing");
    card.tabIndex = 0;
    card.title = r.path;
    card.append(thumbEl(r, "thumb"));
    const body = document.createElement("div");
    body.className = "card-body";
    const title = document.createElement("span");
    title.className = "card-title";
    title.textContent = r.name;
    const meta = document.createElement("span");
    meta.className = "card-meta";
    meta.textContent = r.exists ? `${ago(r.updated)} · ${r.lines}줄 · ${r.speakers}명` : "작업 파일을 찾을 수 없어요";
    body.append(title, meta);
    card.append(body);
    if (!r.exists) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "파일 없음";
      card.append(badge);
    }
    const x = document.createElement("button");
    x.className = "card-x";
    x.title = "목록에서 빼기 (파일은 지우지 않아요)";
    x.innerHTML = '<svg><use href="#i-x"/></svg>';
    x.onclick = async (e) => { e.stopPropagation(); await api.recent_remove(r.path); loadRecent(); };
    card.append(x);
    const open = () => (r.exists ? openProjectPath(r.path) : toast("작업 파일이 옮겨졌거나 지워졌어요. 목록에서 빼려면 ✕를 누르세요.", true));
    card.onclick = open;
    card.onkeydown = (e) => { if (e.key === "Enter") open(); };
    box.append(card);
  }
}

$("homeNew").onclick = $("firstNew").onclick = () => openNew();
$("homeOpen").onclick = $("firstOpen").onclick = async () => {
  const p = await api.pick_project();
  if (p) openProjectPath(p);
};

/* 새로 만들기 대화상자는 newdlg.js */

window.onProgress = (stage, f) => {
  $("pcStage").textContent = stage;
  // 아직 잴 수 없는 동안(모델 불러오기, 짧은 구간)은 멈춘 0% 대신 흐르는 막대 (Adobe 방식)
  $("pcBar").parentElement.classList.toggle("indet", f <= 0);
  $("pcBar").style.width = f > 0 ? (f * 100).toFixed(1) + "%" : "";
  $("pcPct").textContent = f > 0 ? Math.round(f * 100) + "%" : " ";
};

$("btnConvert").onclick = async () => {
  if (!S.file) return;
  if (!(await askSave())) return;  // 지금 작업이 닫힌다
  closeNew();
  $("pcFile").textContent = baseName(S.file);
  onProgress("준비 중", 0);
  // 작업 화면을 먼저 띄우고(영상까지) 그 위에 흐린 막을 덮어 진행 상황을 보여 준다
  openProject({ version: 1, media_path: S.file, speakers: {}, segments: [] }, null);
  $("overlay").classList.add("soft");
  $("overlay").hidden = false;
  let r;
  try {
    r = await api.transcribe(S.file, String(NEW.speakers), NEW.quality, NEW.lang);
  } finally {
    $("overlay").hidden = true;
    $("overlay").classList.remove("soft");
  }
  if (r.error && !r.project) { showView("home"); return toast(r.error, true); }
  S.undo = [];
  openProject(r.project, r.path || null);
  const cast = applyNewSchemes(NEW.schemes);  // 미리 고른 읽는 인원대로 배역까지
  setDirty(!r.path || cast);
  if (r.path && !cast) setSaveState("저장됨");
  if (r.error) toast(r.error, true);
  else toast(`대본을 만들었어요 · 문서\\Retake 에 저장됨`);
};

// 파일 놓기: 전체 경로는 파이썬(pywebview)이 받아서 onDropFiles 로 넘겨준다
for (const ev of ["dragenter", "dragover"]) {
  document.addEventListener(ev, (e) => { e.preventDefault(); $("drop").classList.add("over"); });
}
document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) $("drop").classList.remove("over"); });
document.addEventListener("drop", (e) => { e.preventDefault(); $("drop").classList.remove("over"); });

window.onDropFiles = (paths) => {
  const p = paths[0];
  if (window.photoDrop?.(p)) return;  // 사진 창이 열려 있으면 그쪽으로
  if (/\.(json|zip)$/i.test(p)) return openProjectPath(p);  // .zip = 작업 묶음
  if (!$("overlay").hidden) return;
  if (paths.length > 1) toast("여러 파일은 아직 한 번에 하나씩 변환해요. 첫 번째 파일을 골랐어요.");
  openNew(p);
};

/* ── 작업 열기 / 저장 / 내보내기 ── */
$("btnHome").onclick = () => showView("home");

async function openProjectPath(path) {
  if (S.project && path === S.projectPath) return showView("editor");  // 열려 있는 작업이면 그대로 돌아간다 (고친 내용 유지)
  const r = await api.load_project(path);
  if (r.error) return toast(r.error, true);
  if (!(await askSave())) return;
  openProject(r.project, r.path);
  setDirty(false);
  setSaveState("저장됨");
}

async function save() {
  if (!S.project) return;
  const key = recKey();
  const r = await api.save_project(S.project, S.projectPath);
  if (r.error) { setSaveState("저장 실패", true); return toast(r.error, true); }
  if (!r.path) return;
  S.projectPath = r.path;
  S.dirty = false;
  api.set_dirty(false);
  api.recover_drop(key);  // 저장했으니 복구 사본은 필요 없다
  renderTitle();
  setSaveState("저장됨");
  toast("저장했어요");
}

/* 내보내기는 exportdlg.js */

/* ── 대본 화면 ── */
function openProject(p, path) {
  migrateCast(p);
  for (const x of p.segments) if (x.shot) { x.shots = [x.shot]; delete x.shot; }  // 예전 파일: 사진 한 장 → 여러 장
  if (!p.kindFree) {  // 예전 파일: 효과·음악·메모는 바로 뒤 대사 시간에 붙어 있었다 → 그 시간을 자기 시간으로 (보이는 건 그대로)
    let pend = [];
    for (const x of p.segments) if (x.kind) pend.push(x); else { for (const r of pend) r.start = r.end = x.start; pend = []; }
    p.kindFree = 1;
  }
  for (const s of p.segments) if (!s.kind && s.speaker != null && !(s.speaker in p.speakers)) p.speakers[s.speaker] = "";
  for (const [k, v] of Object.entries(p.speakers)) if (!v || v === k) p.speakers[k] = spkDefault(k, p.speakers);  // 이름 없는 화자
  S.project = p;
  S.projectPath = path;
  S.active = -1;
  S.loopIdx = -1;
  S.only = S.selSpk = null;
  S.undo = [];
  S.redo = [];
  renderUndo();
  S.triedPreview = false;
  showView("editor");
  renderSpeakers();
  renderLines();
  renderScrubSegs();
  setActive(-1);
  api.set_media_source(p.media_path);
  loadMedia(p.media_path);
  loadPeaks(p.media_path);
}

// OL(겹침): 바로 앞 대사(다른 화자)가 끝나기 전에 시작하는 대사. 저장하지 않고 시간으로 매번 센다 (core/export.py _ol_ids 와 같게)
const OL_GAP = 0.15;
function olIds() {
  const out = new Set();
  let prev = null;
  for (const s of segs()) {
    if (s.kind) continue;
    if (prev && s.speaker !== prev.speaker && s.start < prev.end - OL_GAP) out.add(s);
    prev = s;
  }
  return out;
}
console.assert((() => { const sv = S.project; S.project = { segments: [{ start: 0, end: 2, speaker: "A" }, { start: 1.5, end: 3, speaker: "B" }, { start: 2.9, end: 4, speaker: "A" }, { start: 3.5, end: 5, speaker: "A" }] };
  const r = [...olIds()].map((s) => s.start).join(); S.project = sv; return r === "1.5"; })(), "olIds");

function renderLines() {
  const box = $("lines");
  S.ol = olIds();
  box.textContent = "";
  const frag = document.createDocumentFragment();
  S.sel.clear();
  let n = 0, prev = null;  // prev: 바로 앞 대사의 화자 (대본 보기에서 이어지는 줄은 이름을 안 쓴다)
  segs().forEach((seg, i) => {
    const row = document.createElement("div");
    row.className = seg.kind ? `line k-${seg.kind}${seg.text.trim() === "■" ? " stop" : ""}` : "line" + (isTouched(seg) ? " edited" : "") + (seg.stale ? " stale" : "") + (seg.ok ? " ok" : "");  // edited: 손댄 줄(글·화자) 점 · ok: 배역 맞추기에서 확인한 줄
    row.dataset.i = i;
    const idx = document.createElement("span");
    idx.className = "idx";
    idx.title = "눌러서 선택 (Shift: 범위)";
    idx.textContent = seg.kind ? "" : ++n;
    const time = document.createElement("span");
    time.className = "time";
    time.textContent = seg.kind ? "" : fmt(seg.start);
    if (!seg.kind) {  // 대사 길이: 입 맞추기 연습할 때 얼마나 빨리 읽을지
      const d = document.createElement("span");
      d.className = "dur";
      d.textContent = `${(seg.end - seg.start).toFixed(1)}초`;
      time.append(d);
    }
    let chip;
    if (seg.kind) {
      chip = document.createElement("span");
      chip.className = "kind";
      chip.textContent = KIND_NAMES[seg.kind];
    } else {
      chip = document.createElement("button");
      chip.className = "chip";
      chip.title = "화자 바꾸기";
      setChip(chip, seg.speaker);
      if (seg.unsure) {  // 목소리로 확신하지 못한 줄: 사용자가 화자를 고르면 사라진다
        chip.classList.add("unsure");
        chip.title = "화자가 애매해요 · 들어 보고 숫자키로 맞는 화자를 골라 주세요 (같은 화자면 그 번호)";
        const q = document.createElement("span");
        q.className = "q";
        q.textContent = "?";
        chip.append(q);
      }
      const code = codesOf(seg.speaker);
      chip.dataset.code = code ? code + ")" : "";
      if (isMe(seg.speaker)) row.classList.add("me");
      if (prev === seg.speaker) row.classList.add("cont");
    }
    prev = seg.kind ? null : seg.speaker;
    const body = document.createElement("div");
    body.className = "body";
    fillBody(body, seg);
    row.append(idx, time, chip, body);
    frag.append(row);
  });
  // 대본 보기의 머리(제목·등장인물)와 꼬리(수고하셨습니다): 출력물과 같은 코드로 (exportdlg.js renderDocParts)
  const head = document.createElement("div"), foot = document.createElement("div");
  head.id = "docHead";
  foot.id = "docFoot";
  head.className = foot.className = "doc-part";
  frag.prepend(head);
  frag.append(foot);
  box.append(frag);
  window.renderDocParts?.();
  placeCard();  // 줄 카드 · 감정 칸이 열려 있으면 제자리에
  placeDirPop();
  renderUnsure();
  renderOrigBtns();
  markFind();
  renderBulk();
  renderStatus();
  if (typeof wizRefresh === "function") wizRefresh();  // 배역 맞추기 칸도 같이
}

// 대사 칸: (지문) 대사 + 캡처
function fillBody(body, seg) {
  body.textContent = "";
  if (S.ol?.has(seg)) {
    const o = document.createElement("span");
    o.className = "ol";
    o.textContent = "OL";
    o.title = "앞 사람 대사가 끝나기 전에 들어가요 (시간이 겹쳐서 자동으로 붙어요)";
    body.append(o);
  }
  if (seg.dir) body.append(dirEl(seg));
  const txt = document.createElement("p");
  // sound: (기침) 같은 소리 대사는 지문처럼 연하게 · has-orig: 원문 보기에서 원문으로 바꿔 보인다
  txt.className = "txt" + (!seg.kind && isSoundLine(seg.text) ? " sound" : "") + (seg.orig && !seg.kind ? " has-orig" : "");
  if (seg.kind === "scene" && seg.when) txt.dataset.when = seg.when;  // 대본 보기: '# 장소 (시간)' (출력물처럼)
  fillTxt(txt, seg.text);
  // 줄 버튼: 목록에선 오른쪽 위에 뜨고, 대본 보기에선 글 바로 뒤에 연하게
  const acts = document.createElement("span");
  acts.className = "acts";
  // 대본 보기는 사진 · GIF, 목록 보기는 사진 · GIF · 지우기. 고치기는 글을 두 번 눌러 (장면·효과 줄은 한 번)
  acts.innerHTML = '<button data-act="png" title="지금 영상 화면(멈춘 자리)을 이 줄 사진으로">사진</button>'
    + (seg.kind && seg.kind !== "scene" ? "" : '<button data-act="gif" title="지금 영상 위치부터 움직이는 GIF로 (4초까지, 이 줄 끝을 넘지 않아요)">GIF</button>')
    + '<button data-act="del" class="x" title="이 줄 지우기 (Del)">×</button>';
  body.append(txt);
  if (seg.orig && !seg.kind) {  // 번역한 줄의 원문 (대사 글 바로 뒤: 원문만 보기에서 그 자리에)
    const o = document.createElement("p");
    o.className = "orig";
    o.textContent = seg.orig;
    o.title = "원문 · 두 번 눌러 고치기";
    body.append(o);
    if (seg.stale) txt.title = "원문이 바뀌어 번역이 예전 것이에요 (끝의 주황 점) · [번역하기] 또는 오른쪽 클릭 '다시 번역'";
  }
  if (seg.kind === "music" && seg.bgm) body.append(bgmMeta(seg));
  body.append(acts);
  if (seg.kind === "scene") body.append(sceneMeta(seg));
  if (seg.shots?.length && S.projectPath) {  // 한 줄에 3장까지 가로로 (대본 문서와 같게)
    const row = document.createElement("div");
    row.className = "shots";
    for (const f of seg.shots) {
      const box = document.createElement("div");
      box.className = "shot";
      const img = document.createElement("img");
      img.src = `${S.shotBase}&p=${encodeURIComponent(S.projectPath)}&f=${encodeURIComponent(f)}&v=${S.shotVer[seg.id] || 0}`;
      img.alt = "";
      const x = document.createElement("button");
      x.className = "x";
      x.dataset.f = f;
      x.title = "이 사진 빼기";
      x.textContent = "×";
      box.append(img, x);
      row.append(box);
    }
    body.append(row);
  }
}

function bgmMeta(seg) {
  const m = document.createElement("span");
  m.className = "bgm-meta";
  m.title = "배경 음악 파일";
  m.textContent = "♪ " + baseName(seg.bgm);
  return m;
}
function dirEl(seg) {
  const d = document.createElement("span");
  d.className = "dir";
  d.title = "눌러서 감정 고르기";
  d.textContent = `(${seg.dir})`;
  return d;
}

// "/" 는 호흡(끊어 읽기) 표시로 빨갛게
function fillTxt(p, text) {  // 호흡 표시 / 는 빨간 글자로, 앞뒤 띄어쓰기는 빼고 (출력물 export.py _esc_text 와 같게)
  p.textContent = "";
  const parts = text.split("/");
  parts.forEach((part, k) => {
    if (k) {
      const b = document.createElement("span");
      b.className = "br";
      b.textContent = "/";
      p.append(b);
    }
    p.append(parts.length > 1 ? part.trim() : part);
  });
}

function rowBody(i) {
  return document.querySelector(`.line[data-i="${i}"] .body`);
}

// 감정·지문 고르기 칸: 대본의 그 줄 바로 아래에 열린다 (고치기 카드와 같은 자리). 누르면 바로 붙고 다시 누르면 빠진다.
// 줄의 (지문) · 넣기 탭 감정(대본·타임라인·트랙 어디에 놓든)이 같이 쓴다
const DIRPOP = $("dirPop");  // renderLines 가 대본을 비워도 잃지 않게 잡아 둔다
let dirSeg = null;
function dirClose() {
  if (!DIRPOP.hidden) DIRPOP.commit?.();  // 직접 쓰기 칸에 쓰다 만 글도 넣고 닫는다 (완료 · 밖 누르기)
  DIRPOP.hidden = true;
  document.querySelectorAll(".line.writing").forEach((r) => r.classList.remove("writing"));
}
function placeDirPop() {
  if (DIRPOP.hidden) return;
  const row = document.querySelector(`#lines .line[data-i="${segs().indexOf(dirSeg)}"]`);
  if (!row) { dirClose(); return; }
  if (DIRPOP.dataset.tools && TK.view === "tools") {  // 넣기 탭에서 고를 땐 넣기 버튼 밑에, 대본엔 그 줄 표시
    document.querySelectorAll(".line.writing").forEach((r) => r.classList.remove("writing"));
    row.classList.add("writing");
    if (DIRPOP.parentNode !== $("tools")) $("tools").append(DIRPOP);
    return;
  }
  if (row.nextSibling !== DIRPOP) row.after(DIRPOP);
}
// tools: 넣기 탭의 감정 버튼으로 열었을 때
function dirPick(i, tools) {
  const seg = segs()[i], pop = DIRPOP;
  if (!seg || seg.kind) return;
  closeCard();
  dirSeg = seg;
  const orig = seg.dir;  // 취소(Esc)면 연 때로 되돌린다. 밖을 누르거나 완료면 그대로
  const set = (v, quiet) => {
    if (!quiet) snap();
    if (v) seg.dir = v; else delete seg.dir;
    setDirty(true);
    const b = rowBody(segs().indexOf(seg));
    if (b) fillBody(b, seg);
    if (typeof wizRefresh === "function") wizRefresh();
    draw();
  };
  let more = false;
  const draw = () => {
    pop.textContent = "";
    const on = dirParts(seg.dir), mk = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
    const custom = on.filter((d) => !DIR_GROUPS.some(([, l]) => l.includes(d)));
    for (const [name, list] of [...DIR_GROUPS, ...(custom.length ? [["직접 쓴 것", custom]] : [])]) {
      pop.append(mk("span", "dl", name));
      list.forEach((d, k) => {
        if (!more && k >= DIR_SHOW && !on.includes(d)) return;
        const b = mk("button", on.includes(d) ? "on" : "", d);
        b.type = "button";
        if (DIR_TIP[d]) b.title = DIR_TIP[d];
        b.onclick = () => set(toggleDir(seg.dir, d));
        pop.append(b);
      });
    }
    const mb = mk("button", "more", more ? "접기" : "+ 더 보기");
    mb.type = "button";
    mb.onclick = () => { more = !more; draw(); };
    pop.append(mb);
    const inp = document.createElement("input");
    inp.placeholder = "+ 직접 쓰기 (Enter)";
    inp.spellcheck = false;
    inp.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Escape") cancel();
      if (e.key !== "Enter") return;
      // 한글은 글자를 조합하는 중에 Enter 를 누르면 조합만 끝나고 Enter 가 다시 안 온다 → 조합이 끝나면 넣는다
      if (e.isComposing || e.keyCode === 229) return inp.addEventListener("compositionend", () => setTimeout(() => commit() && pop.querySelector("input")?.focus()), { once: true });
      if (!commit()) return dirClose();  // 빈 칸에서 Enter = 완료
      pop.querySelector("input").focus();
    };
    pop.append(inp);
    const foot = mk("div", "cd-foot", "");
    const no = mk("button", "", "취소"), ok = mk("button", "ok", "완료 (Enter)");
    no.type = ok.type = "button";
    no.title = "연 때로 되돌리기 (Esc)";
    no.onclick = cancel;
    ok.onclick = dirClose;
    foot.append(mk("span", "grow", ""), no, ok);
    pop.append(foot);
  };
  // 직접 쓰기 칸의 글을 감정에 넣는다. 넣었으면 true
  const commit = () => {
    const inp = pop.querySelector("input"), v = (inp?.value || "").replace(/^\(|\)$/g, "").trim();
    if (!v) return false;
    inp.value = "";
    if (!dirParts(seg.dir).includes(v)) set(toggleDir(seg.dir, v));
    return true;
  };
  const cancel = () => {
    pop.querySelector("input") && (pop.querySelector("input").value = "");  // 취소는 쓰던 글도 버린다
    if ((seg.dir || "") !== (orig || "")) { set(orig); toast("감정을 되돌렸어요"); }
    dirClose();
  };
  DIRPOP.cancel = cancel;
  DIRPOP.commit = commit;
  draw();
  pop.hidden = false;
  if (tools) pop.dataset.tools = 1; else delete pop.dataset.tools;
  placeDirPop();
  if (tools) document.querySelector(`#lines .line[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" });
  pop.scrollIntoView({ block: "nearest" });
}
addEventListener("pointerdown", (e) => { if (!DIRPOP.hidden && !DIRPOP.contains(e.target)) dirClose(); }, true);
addEventListener("keydown", (e) => { if (e.key === "Escape" && !DIRPOP.hidden) { DIRPOP.cancel?.(); e.stopPropagation(); } }, true);

const MAX_SHOTS = 3;
// 사진을 찍을 구간: 대사는 그 대사, 장면·효과 줄(길이 0)은 다음 줄이 시작할 때까지
function shotSpan(i) {
  const seg = segs()[i];
  if (!seg.kind) return [seg.start, seg.end];
  const nx = segs().slice(i + 1).find((s) => s.start > seg.start + 0.3);
  return [seg.start, nx ? nx.start : seg.start + 5];
}
// 사진들은 찍은 시간 순서로 놓는다. seg.shotT = 사진마다 찍은 시간 (seg.shots 와 같은 순서).
// 예전 파일처럼 shotT 가 없으면 순서를 모르니 뒤에 붙이기만 한다
function addShot(seg, file, t) {
  const have = seg.shots || [], ts = seg.shotT?.length === have.length ? seg.shotT : have.length ? null : [];
  const shots = [...have, file];
  if (!ts) { seg.shots = shots; delete seg.shotT; return; }
  const all = [...ts, t], o = shots.map((_, k) => k).sort((x, y) => all[x] - all[y]);
  seg.shots = o.map((k) => shots[k]);
  seg.shotT = o.map((k) => all[k]);
}
{  // 자체검사: 가운데 → 앞 → 뒤로 찍어도 시간 순서
  const sg = {};
  addShot(sg, "a", 5); addShot(sg, "b", 2); addShot(sg, "c", 8);
  console.assert(sg.shots.join() === "b,a,c" && sg.shotT.join() === "2,5,8", "addShot", sg);
  const old = { shots: ["x"] };
  addShot(old, "y", 1);
  console.assert(old.shots.join() === "x,y" && !old.shotT, "addShot old");
}
// 사진 한 장 더 (한 줄에 3장까지). 사진 버튼은 지금 영상 위치(멈춘 자리) 그대로.
// GIF 는 그 줄 구간, 자동 캡처는 t 를 준다. 놓이는 건 시간 순서
async function shoot(i, kind, t) {
  const seg = segs()[i], have = seg.shots || [];
  if (have.length >= MAX_SHOTS) { toast("한 줄에 사진은 3장까지예요. 하나를 빼고 넣어 주세요", true); return false; }
  const [a, b] = shotSpan(i), now = video.currentTime;
  const used = seg.shotT || [], free = (x) => used.every((u) => Math.abs(u - x) > 0.3);
  if (t == null && kind === "png") {  // 사진 버튼: 늘 지금 영상 위치 (그 줄 구간 밖이어도 보이는 화면 그대로)
    if (!free(now)) { toast("이 자리 사진은 이미 있어요. 영상을 조금 옮겨서 찍어 주세요"); return false; }
    t = now;
  }
  t ??= [0.5, 0.2, 0.8, 0.35, 0.65].map((f) => a + (b - a) * f).find(free) ?? (a + b) / 2;  // GIF · 자동 캡처
  const slot = [0, 1, 2].find((k) => !have.some((f) => f.replace(/\.\w+$/, "") === `L${seg.id}${k ? "_" + k : ""}`));
  const gifA = kind === "gif" ? now : a;  // GIF 는 지금 영상(타임라인) 위치에서 시작, 그 줄 끝까지 (최대 4초는 capture 가 자른다)
  const r = await api.capture(S.projectPath, { id: seg.id, start: gifA, end: b }, kind, t, slot);
  if (r.error) { toast(r.error, true); return false; }
  snap();
  addShot(seg, r.file, kind === "gif" ? gifA : +t.toFixed(2));
  S.shotVer[seg.id] = Date.now();
  fillBody(rowBody(i), seg);
  setDirty(true);
  return true;
}

// 장면 캡처: only = 고른 줄 번호들 (없으면 전체). 버튼은 고르기 모드로 (edit.js redoStart "shot")
async function autoShot(only) {
  if (S.capturing || !S.project) return;
  const keep = only && new Set(only);
  const plan = (await withProgress(docName(), "장면 바뀌는 곳 찾는 중", () => api.auto_plan(segs()))).filter(([i]) => !keep || keep.has(i));
  if (!plan.length) return toast(keep ? "고른 줄에는 더 넣을 장면이 없어요" : "더 넣을 장면이 없어요");
  const total = plan.reduce((n, [, ts]) => n + ts.length, 0);
  if (!(await ask(`사진 ${total}장을 넣을까요?`, { text: `화면이 바뀌는 ${plan.length}곳에 넣어요. 한 줄에 3장까지 가로로 들어가요.`, ok: "넣기" }))) return;
  S.capturing = true;
  const btn = $("btnAutoShot");
  btn.disabled = true;
  let ok = 0;
  let n = 0;
  out: for (const [i, times] of plan) {
    for (const t of times) {
      btn.textContent = `캡처 중 ${++n}/${total}`;
      if (!(await shoot(i, "png", t))) break out;
    }
    ok++;
  }
  btn.textContent = "장면 캡처";
  btn.disabled = false;
  S.capturing = false;
  if (ok) toast(`${ok}곳에 사진을 넣었어요`);
}

// 이름을 안 바꾼 "화자N" 은 번호(대사 많은 순)와 맞춘다: 2번 옆에 "화자3" 이 오면 헷갈린다
function syncSpkNames(ids) {  // (속 번호를 다시 매기는 renumberSpeakers 는 edit.js)
  const sp = S.project.speakers;
  ids.forEach((id, k) => {
    if (!/^화자\d+$/.test(sp[id] || "") || sp[id] === `화자${k + 1}`) return;
    sp[id] = `화자${k + 1}`;
    document.querySelectorAll(`[data-spk="${id}"]`).forEach((el) => (el.textContent = sp[id]));
  });
}

function renderSpeakers() {
  const box = $("spkList");
  box.textContent = "";
  const ids = spkIds();
  syncSpkNames(ids);
  if (S.selSpk && !S.project.speakers[S.selSpk]) S.selSpk = null;  // 고른 화자를 지웠으면 "그 화자 줄만" 도 푼다 (안 풀면 대본이 통째로 빈다)
  spkOnly();
  // 내 배역만 강조 (더보기 메뉴): 다른 화자 대사를 흐리게 (연습용, 작업 파일에 남지 않는다)
  if (!(S.project.me || []).length) S.meOnly = false;
  $("lines").classList.toggle("me-only", !!S.meOnly);
  for (const id of ids) {
    const n = segs().filter((s) => !s.kind && s.speaker === id).length;
    const c = castOf(id);
    const row = document.createElement("div");
    row.className = "spk" + (isMe(id) ? " me" : "");
    row.style.setProperty("--c", color(id));
    // 번호 = 숫자키
    const num = document.createElement("span");
    num.className = "num";
    num.textContent = ids.indexOf(id) + 1;
    num.title = "숫자키로 지금 줄을 이 화자로";
    const star = document.createElement("button");
    star.className = "star";
    star.title = isMe(id) ? "내 배역 (눌러서 해제)" : "내 배역으로 정하기 — 대본에서 강조돼요";
    star.textContent = isMe(id) ? "★" : "☆";
    star.onclick = () => toggleMe(id);
    const input = document.createElement("input");
    input.value = spkName(id);
    input.spellcheck = false;
    input.onfocus = () => snap();
    input.oninput = () => {
      S.project.speakers[id] = input.value.trim() || spkDefault(id);
      document.querySelectorAll(`[data-spk="${id}"]`).forEach((el) => (el.textContent = spkName(id)));
      setDirty(true);
    };
    input.onkeydown = (e) => { if (e.key === "Enter" || e.key === "Escape") input.blur(); };
    const gender = document.createElement("button");
    gender.className = "gender";
    gender.title = "성별 (눌러서 바꾸기)";
    gender.textContent = c.gender || "성별";
    gender.onclick = () => {
      snap();
      c.gender = { 남: "여", 여: "", "": "남" }[c.gender || ""];
      setDirty(true);
      renderSpeakers();
    };
    row.append(num, star, input, gender);
    if (S.project.schemes?.length) {  // 읽는 사람 기호 (구성마다 하나씩, 예: ㄱa)
      const codes = document.createElement("button");
      codes.className = "codes";
      codes.title = "읽는 사람 기호 · 눌러서 배역 나누기";
      codes.textContent = codesOf(id) ? codesOf(id) + ")" : "—";
      codes.onclick = openCast;
      row.append(codes);
    }
    const cnt = document.createElement("button");
    cnt.className = "cnt";
    cnt.textContent = `${n}줄 ▾`;
    cnt.title = "이 화자만 듣기 · 둘로 나누기 · 합치기 · 지우기";
    cnt.onclick = () => speakerMenu(id, cnt);
    const info = document.createElement("button");
    info.className = "info" + (c.desc ? " has" : "");
    info.title = "인물 소개 (대본 맨 앞 등장인물에 들어가요)";
    info.textContent = "소개";
    info.onclick = () => openCastInfo(id, info);
    row.append(cnt, info);
    row.dataset.pick = id;
    if (S.selSpk === id) row.classList.add("picked");
    row.title = "눌러서 고르기 · Delete: 화자 지우기";
    row.onclick = (e) => { if (!e.target.closest("input, button, select")) pickSpeaker(id); };
    box.append(row);
  }
  renderStatus();
  renderTracks();
}
// 배역 칸 "⋯ 더보기": 연습·정리 기능 (같은 것이 위쪽 메뉴 보기 · 재생 · 도구에도 있다)
const emptySpeakers = () => spkIds().filter((id) => !segs().some((s) => !s.kind && s.speaker === id));
async function toggleMeMute() {
  const me = S.project.me || [], on = me.length > 0 && me.every((id) => TK.mute.has(id));
  if (!me.length || (!on && !(await mrLoad()))) return;
  for (const id of me) on ? TK.mute.delete(id) : TK.mute.add(id);
  renderTracks();
  toast(on ? "내 배역 소리를 다시 켰어요" : "내 배역 목소리를 뺐어요 · 배경음은 그대로 · 화자 트랙의 M 과 같아요");
}
function dropEmptySpeakers() {
  const empty = emptySpeakers();
  if (!empty.length) return;
  snap();
  for (const id of empty) { delete S.project.speakers[id]; delete S.project.cast?.[id]; }
  S.project.me = (S.project.me || []).filter((x) => !empty.includes(x));
  setDirty(true);
  rerenderAll();
  toast(`${empty.length}명 지웠어요 · Ctrl+Z로 되돌리기`);
}
$("btnSpkMenu").onclick = () => {
  if (!S.project) return;
  const me = S.project.me || [];
  const empty = emptySpeakers(), meMuted = me.length > 0 && me.every((id) => TK.mute.has(id));
  const why = me.length ? "" : " (☆ 로 내 배역부터)";
  openMenu($("btnSpkMenu"), [
    { label: "+ 새 화자", fn: spkAdd },
    "hr",
    { label: (S.meOnly ? "✓ " : "") + "내 배역만 강조 · 나머지 대사 흐리게" + why, disabled: !me.length, fn: () => { S.meOnly = !S.meOnly; renderSpeakers(); } },
    { label: (meMuted ? "✓ " : "") + "내 배역 목소리 빼기 · 상대 대사만 들으며 연습" + why, disabled: !me.length, fn: toggleMeMute },
    { label: "화자 트랙 M·S 모두 풀기", disabled: !TK.mute.size && !TK.solo.size, fn: () => { TK.mute.clear(); TK.solo.clear(); renderTracks(); } },
    "hr",
    { label: "이름 붙인 목소리로 화자 다시 나누기" + (namedSpeakers().length < 2 ? " (화자 이름을 둘 이상 붙이면)" : ""), disabled: namedSpeakers().length < 2, fn: respeak },
    { label: `줄 없는 화자 지우기 (${empty.length})`, disabled: !empty.length, fn: dropEmptySpeakers },
  ]);
};

function renderScrubSegs() {
  const box = $("scrubSegs");
  box.textContent = "";
  const dur = video.duration || (segs().length ? segs()[segs().length - 1].end : 0);
  if (!dur) return;
  for (const s of segs()) {
    if (s.kind) continue;
    const i = document.createElement("i");
    i.style.left = (s.start / dur) * 100 + "%";
    i.style.width = Math.max(((s.end - s.start) / dur) * 100, 0.15) + "%";
    i.style.setProperty("--c", color(s.speaker));
    box.append(i);
  }
}

// 대본 목록 클릭: 화자 칩 → 화자 바꾸기, 그 외 → 그 줄부터 재생
$("lines").addEventListener("click", (e) => {
  const row = e.target.closest(".line:not(.draft)");
  if (!row) return;
  const i = +row.dataset.i;
  // Ctrl·Shift+클릭 = 여러 줄 고르기 (목록·대본 보기 둘 다. 번호 칸 동그라미도 — 대본 보기는 왼쪽 여백에)
  if ((e.ctrlKey || e.shiftKey) && !e.target.isContentEditable) { getSelection().removeAllRanges(); return toggleSel(i, e.shiftKey); }
  const chip = e.target.closest(".chip");
  if (chip) return openSpkMenu(i, chip);
  const act = e.target.closest(".acts button");
  if (act) {
    if (act.dataset.act === "del") return deleteRows([i]);
    act.disabled = true;
    shoot(i, act.dataset.act).finally(() => (act.disabled = false));
    return;
  }
  const dirEl = e.target.closest(".dir");
  if (dirEl) return dirPick(i);
  const sm = e.target.closest(".scn-meta");
  if (sm) return isDocView() ? editLine(i) : undefined;
  const sx = e.target.closest(".shot .x");
  if (sx) {
    snap();
    const seg = segs()[i];
    const k = (seg.shots || []).indexOf(sx.dataset.f);
    seg.shots = (seg.shots || []).filter((_, n) => n !== k);
    if (seg.shotT) seg.shotT = seg.shotT.filter((_, n) => n !== k);
    if (!seg.shots.length) { delete seg.shots; delete seg.shotT; }
    fillBody(rowBody(i), segs()[i]);
    return setDirty(true);
  }
  if (e.target.closest(".idx")) return toggleSel(i, e.shiftKey);
  if (e.target.isContentEditable) return;
  const ktxt = segs()[i].kind && e.target.closest(".txt");  // 장면·효과·음악·메모는 글자를 누르면 바로 고친다 (대본 보기는 장면 정보까지 카드로)
  if (ktxt) { holdKind(i); return isDocView() ? editLine(i) : startEdit(ktxt, i); }
  if (segs()[i].kind) return holdKind(i);  // 장면·효과·음악·메모 줄은 재생하지 않고 그 줄을 고른다 (Delete 가 이 줄을 지우게)
  playLine(i);
});
// 장면·효과 같은 줄을 지금 줄로: 멈추고 그 시간으로. 멈춰 있는 동안은 tick 이 옆 대사로 옮기지 않는다
function holdKind(i) {
  video.pause();
  video.currentTime = segs()[i].start;
  setActive(i);
}
$("lines").addEventListener("dblclick", (e) => {
  const txt = e.target.closest(".txt, .orig");
  if (!txt) return;
  const i = +txt.closest(".line").dataset.i;
  if (!segs()[i].kind) playOnce(i);  // 고치면서 그 대사를 한 번 듣고 끝에서 멈춘다
  startEdit(txt, i, txt.classList.contains("orig") ? "orig" : "text");
});
$("lines").addEventListener("wheel", () => (S.userScrollAt = Date.now()), { passive: true });

// field: "text" (대사) 또는 "orig" (번역한 줄의 원문)
function startEdit(p, i, field = "text") {
  if (p.isContentEditable) return;
  p.textContent = segs()[i][field];
  p.contentEditable = "true";
  p.focus();
  const r = document.createRange();
  r.selectNodeContents(p);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
  const done = (keep) => {
    p.removeEventListener("blur", onBlur);
    p.removeEventListener("keydown", onKey);
    p.contentEditable = "false";
    const seg = segs()[i];
    const t = p.textContent.replace(/\s+/g, " ").trim();
    if (field === "orig") {  // 원문을 고치면 번역은 그대로 두고 '다시 번역' 표시
      if (keep && t && t !== seg.orig) {
        snap();
        setSrc(seg, t);
        setDirty(true);
      }
      return fillBody(p.closest(".body"), seg);
    }
    if (keep && t && t !== seg.text) {
      snap();
      setShown(seg, t);
      p.closest(".line")?.classList.toggle("edited", isEdited(seg));  // 배역 맞추기 칸에서 고칠 땐 .line 이 없다
      setDirty(true);
      if (S.active === i) $("nowText").textContent = t;
      const o = document.querySelector(`.line[data-i="${i}"] .txt`);
      if (o && o !== p) fillTxt(o, t);  // 배역 맞추기 칸에서 고치면 대본 줄도
    }
    fillTxt(p, seg.text);
    if (typeof wizRefresh === "function") wizRefresh();
  };
  const onBlur = () => done(true);
  const onKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); done(true); }
    else if (e.key === "Escape") { e.preventDefault(); done(false); }
  };
  p.addEventListener("blur", onBlur);
  p.addEventListener("keydown", onKey);
}

function openSpkMenu(i, anchor) {
  const menu = $("spkMenu");
  menu.textContent = "";
  const seg = segs()[i];
  const ids = spkIds();
  // 선택한 줄들 중 하나를 눌렀으면 선택한 줄 전부 바꾼다
  const many = S.sel.has(i) && S.sel.size > 1 ? [...S.sel].filter((k) => !segs()[k].kind) : [i];
  const pick = (id) => {
    snap();
    for (const k of many) setSpeaker(segs()[k], id);  // ok: 사람이 정한 화자 (다시 나누기가 지킨다)
    menu.hidden = true;
    renderSpeakers();
    renderLines();
    renderScrubSegs();
    setActive(S.active);
    setDirty(true);
  };
  for (const id of ids) {
    const b = document.createElement("button");
    if (id === seg.speaker) b.className = "cur";
    const chip = document.createElement("span");
    chip.className = "chip";
    setChip(chip, id);
    b.append(chip);
    b.onclick = () => pick(id);
    menu.append(b);
  }
  menu.append(document.createElement("hr"));
  const add = document.createElement("button");
  add.textContent = "+ 새 화자로";
  add.onclick = () => {
    const n = Math.max(-1, ...ids.map(spkNum)) + 1;
    const id = `SPEAKER_${n}`;
    S.project.speakers[id] = `화자${ids.length + 1}`;
    pick(id);
  };
  menu.append(add);
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  const h = menu.offsetHeight;
  menu.style.left = Math.min(r.left, innerWidth - menu.offsetWidth - 8) + "px";
  menu.style.top = (r.bottom + 4 + h > innerHeight ? r.top - h - 4 : r.bottom + 4) + "px";
}

document.addEventListener("click", (e) => {
  // 메뉴를 여는 버튼들은 빼고, 다른 곳을 누르면 닫는다
  if (!e.target.closest("#spkMenu, .line .chip, .acts, .spk .info, .spk .cnt, #bulkSpk, #btnSpkMenu, #btnTrans, #mbar")) $("spkMenu").hidden = true;
});

/* ── 재생 ── */
async function loadMedia(path) {
  hideMsg();
  video.removeAttribute("src");
  $("audioOnly").hidden = true;
  $("mediaMeta").textContent = baseName(path);
  let r = await api.media_url(path);
  if (r.needs_preview) {
    S.triedPreview = true;
    showMsg("이 형식은 바로 재생이 안 돼서 재생용 파일을 만들고 있어요…");
    r = await api.make_preview(path);
  }
  if (r.error) return showMsg(r.error, !r.needs_preview && !S.triedPreview);
  hideMsg();
  video.src = r.url;
}

function showMsg(text, relink = false) {
  $("videoMsgText").textContent = text;
  $("btnRelink").hidden = !relink;
  $("videoMsg").hidden = false;
}
function hideMsg() { $("videoMsg").hidden = true; }

$("btnRelink").onclick = async () => {
  const p = await api.pick_media();
  if (!p) return;
  S.project.media_path = p;
  S.triedPreview = false;
  setDirty(true);
  loadMedia(p);
  loadPeaks(p);
};

video.addEventListener("error", async () => {
  if (!video.getAttribute("src") || S.triedPreview) {
    if (video.getAttribute("src")) showMsg("이 영상은 재생할 수 없어요. 대본은 그대로 볼 수 있어요.");
    return;
  }
  // 브라우저가 못 트는 형식 → 재생용 mp4를 만들어서 다시
  S.triedPreview = true;
  showMsg("이 형식은 바로 재생이 안 돼서 재생용 파일을 만들고 있어요…");
  const r = await api.make_preview(S.project.media_path);
  if (r.error) return showMsg(r.error);
  hideMsg();
  video.src = r.url;
});

video.addEventListener("loadedmetadata", () => {
  $("audioOnly").hidden = video.videoWidth > 0;
  $("tcDur").textContent = fmt(video.duration);
  renderScrubSegs();
});
video.addEventListener("play", () => $("playIcon").setAttribute("href", "#i-pause"));
video.addEventListener("pause", () => $("playIcon").setAttribute("href", "#i-play"));

function findIdx(t) {
  // 시작 시간이 t 이하인 마지막 줄 (이진 탐색)
  const a = segs();
  let lo = 0, hi = a.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid].start <= t + 0.02) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  while (ans > 0 && a[ans].kind) ans--;  // 장면·효과 줄이 아니라 대사 줄을 가리키게
  return ans;
}

function setActive(i, scroll = false) {
  const box = $("lines");
  box.querySelector(".line.active")?.classList.remove("active");
  S.active = i;
  const seg = segs()[i];
  const mine = !!seg && !seg.kind && isMe(seg.speaker);  // 내 대사 차례면 눈에 띄게
  $("now").classList.toggle("me", mine);
  if (!seg) {
    $("nowChip").textContent = "";
    $("nowText").textContent = "";
    return;
  }
  if (seg.kind) $("nowChip").textContent = KIND_NAMES[seg.kind]; else setChip($("nowChip"), seg.speaker);
  $("nowText").textContent = seg.text;
  const row = box.querySelector(`.line[data-i="${i}"]`);  // 순서로 찾으면 앞의 대본 머리(#docHead)·카드 때문에 한 줄씩 밀린다
  if (!row) return;
  row.classList.add("active");
  if (scroll && Date.now() - S.userScrollAt > 2500) {
    const r = row.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (r.top < b.top + 40 || r.bottom > b.bottom - 40) row.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}

function playLine(i) {
  const seg = segs()[i];
  if (!seg) return;
  S.only = null;  // 화자만 이어 듣기는 다른 줄을 누르면 풀린다
  S.loopIdx = i;
  S.stopAt = null;
  video.currentTime = S.playFrom = seg.start;
  setActive(i, true);
  video.play().catch(() => {});
}

// 대사를 어디까지 들을지. 라이트는 끝 시간을 맞추지 않으니 끝 뒤로 다음 대사 시작까지 (2초까지) 더 듣는다
function lineEnd(i) {
  const a = segs(), s = a[i];
  if (!isLite()) return s.end;
  const next = a.slice(i + 1).find((x) => !x.kind);
  return next && next.start > s.end ? Math.min(next.start, s.end + 2) : s.end;
}

// 한 대사만 듣고 그 끝에서 멈춘다 (반복이 켜져 있으면 반복이 먼저)
function playOnce(i) {
  playLine(i);
  if (!S.loop) S.stopAt = lineEnd(i);
}

function step(d) {
  if (!segs().length) return;
  let i = S.active >= 0 ? S.active : findIdx(video.currentTime);
  do i += d; while (segs()[i]?.kind);
  if (segs()[i]) playLine(i);
}

function togglePlay() {
  if (!video.getAttribute("src")) return;
  if (video.paused) {
    if (S.loop && S.loopIdx < 0 && S.active >= 0) S.loopIdx = S.active;
    S.playFrom = video.currentTime;
    S.stopAt = null;
    video.play().catch(() => {});
  } else {
    video.pause();
    if (S.returnOn && S.playFrom != null) video.currentTime = S.playFrom;  // 프리미어처럼: 멈추면 재생 시작한 곳으로 (↺ 켰을 때)
  }
}
function toggleLoop() {
  S.loop = !S.loop;
  if (S.loop) S.loopIdx = S.active >= 0 ? S.active : findIdx(video.currentTime);
  $("btnLoop").classList.toggle("on", S.loop);
  toast(S.loop ? "지금 대사를 반복해요" : "반복을 껐어요");
}
function toggleMute() {
  video.muted = !video.muted;
  $("btnMute").classList.toggle("on", video.muted);
  $("muteIcon").setAttribute("href", video.muted ? "#i-mute" : "#i-vol");
}

$("btnPlay").onclick = togglePlay;
$("btnPrev").onclick = () => step(-1);
$("btnNext").onclick = () => step(1);
$("btnLoop").onclick = toggleLoop;
$("btnMute").onclick = toggleMute;

// 진행 막대: 누르고 끌어서 이동
const scrub = $("scrub");
function scrubTo(e) {
  if (!video.duration) return;
  const r = scrub.getBoundingClientRect();
  video.currentTime = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * video.duration;
  S.loopIdx = findIdx(video.currentTime);
}
scrub.addEventListener("pointerdown", (e) => { scrub.setPointerCapture(e.pointerId); scrubTo(e); });
scrub.addEventListener("pointermove", (e) => { if (scrub.hasPointerCapture(e.pointerId)) scrubTo(e); });

// 화면 갱신: 재생 위치, 하이라이트, 구간 반복 (timeupdate는 초당 4번뿐이라 rAF 사용)
function tick() {
  if (S.project && !$("editor").hidden) {
    let t = video.currentTime;
    if (S.loop && S.loopIdx >= 0 && !video.paused) {
      const s = segs()[S.loopIdx];
      if (s && !s.kind && t >= lineEnd(S.loopIdx)) { video.currentTime = t = s.start; }
    }
    if (S.stopAt != null && !video.paused && t >= S.stopAt) { video.pause(); S.stopAt = null; }
    if (S.only && !video.paused) {  // 한 화자만 이어 듣기
      const k = nextOnly(t);
      if (k === -1) { video.pause(); toast("그 화자 줄을 다 들었어요"); }
      else if (k != null) video.currentTime = t = segs()[k].start;
    }
    const i = findIdx(t), cur = segs()[S.active];
    const held = video.paused && cur?.kind && Math.abs(t - cur.start) < 0.05;  // 고른 장면·효과 줄은 그대로 (holdKind)
    if (i !== S.active && !held) setActive(i, !video.paused);
    $("tcNow").textContent = fmt(t);
    updateCaption(t);
    const pct = video.duration ? (t / video.duration) * 100 + "%" : "0%";
    $("scrubHead").style.left = pct;
    $("scrubFill").style.width = pct;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

/* ── 단축키 ── */
document.addEventListener("keydown", (e) => {
  if (!$("overlay").hidden) return;  // 변환 중에는 뒤 화면을 건드리지 않게
  if (e.ctrlKey && e.code === "KeyS") { e.preventDefault(); save(); return; }
  if (e.key === "Escape" && REDO.on) redoEnd();
  if (e.key === "Escape") { $("spkMenu").hidden = true; closeNew(); clearSel(); closeCard(); S.only = null; if (S.selSpk) unpickSpeaker(); }
  if (document.querySelector(".modal:not([hidden])")) return;  // 대화상자가 떠 있으면 뒤 화면 단축키는 쉰다
  const editing = S.project && !$("editor").hidden;
  if (e.ctrlKey && e.code === "KeyZ" && !busy() && editing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (e.ctrlKey && e.code === "KeyY" && !busy() && editing) { e.preventDefault(); redo(); return; }
  if (e.ctrlKey && (e.code === "KeyF" || e.code === "KeyH") && editing) { e.preventDefault(); openFind(); return; }
  if (busy() || !editing) return;
  if (document.activeElement?.tagName === "BUTTON") document.activeElement.blur();
  // 한글 입력 상태에서도 되게 e.key 대신 e.code
  if ((e.altKey || e.ctrlKey) && (e.code === "ArrowLeft" || e.code === "ArrowRight")) {
    e.preventDefault();  // Alt+← 는 브라우저 뒤로 가기라 막는다
    if (e.ctrlKey && isLite()) return toast("끝 맞추기는 전문가 모드에서 돼요 (위쪽 오른쪽 모드 버튼)");
    nudgeEdge(e.altKey ? "start" : "end", e.code === "ArrowLeft" ? -0.05 : 0.05);
    return;
  }
  const dig = /^(Digit|Numpad)([0-9])$/.exec(e.code);
  if (dig && !e.ctrlKey && !e.altKey && !e.shiftKey) { e.preventDefault(); return speakerKey(+dig[2]); }
  if (e.code === "Delete") {  // 고른 화자, 아니면 고른 줄들, 없으면 지금 줄 (Ctrl+Z로 되돌림)
    e.preventDefault();
    if (S.selSpk && !S.sel.size) return deleteSpeaker(S.selSpk);
    return deleteRows(S.sel.size ? selList() : S.active >= 0 ? [S.active] : []);
  }
  const fine = e.shiftKey ? 1 : 0.1;  // ←→ 0.1초, Shift+←→ 1초
  const k = {
    Space: togglePlay, ArrowUp: () => (S.selSpk ? spkStep(-1) : step(-1)), ArrowDown: () => (S.selSpk ? spkStep(1) : step(1)), KeyL: toggleLoop, KeyM: toggleMute,
    ArrowLeft: () => nudge(-fine), ArrowRight: () => nudge(fine),
    KeyI: () => setEdge("start"), KeyO: () => setEdge("end"), Insert: addLineHere, KeyN: addLineHere, KeyC: toggleCaption, KeyS: cutAtPlayhead, Enter: confirmGuess, NumpadEnter: confirmGuess, KeyR: toggleReturn, KeyV: toggleVoiceOff,
  }[e.code];
  if (k && isLite() && ["KeyO", "KeyS"].includes(e.code)) return toast("끝 맞추기·자르기는 전문가 모드에서 돼요 (위쪽 오른쪽 모드 버튼)");
  if (k && !e.ctrlKey && !e.altKey) { e.preventDefault(); k(); }
});

/* ── 처음 실행 준비: 음성 인식 모델을 한 번에 받는다 ── */
const SETUP_GB = { 빠름: 0.48, 보통: 1.53, 정확: 3.09, speaker: 0.03 };  // 전체 진행률 가중치
let setupItems = [];

function renderSetup() {
  const ul = $("setupList");
  ul.textContent = "";
  let sum = 0, got = 0;
  for (const it of setupItems) {
    const f = it.ready ? 1 : it.frac || 0;
    const w = SETUP_GB[it.key] || 0.1;
    sum += w; got += w * f;
    const li = document.createElement("li");
    li.className = it.ready ? "done" : it.frac !== undefined ? "now" : "wait";
    const ico = document.createElement("span");
    ico.className = "ico";
    const name = document.createElement("b");
    name.textContent = it.label;
    const size = document.createElement("span");
    size.className = "size";
    size.textContent = it.size;
    name.append(size);
    const st = document.createElement("span");
    st.className = "st";
    st.textContent = it.ready ? "완료" : it.frac !== undefined ? `${Math.floor(f * 100)}%` : "대기";
    li.append(ico, name, st);
    if (li.className === "now") {
      const mini = document.createElement("div");
      mini.className = "mini";
      mini.innerHTML = `<i style="width:${(f * 100).toFixed(1)}%"></i>`;
      li.append(mini);
    }
    ul.append(li);
  }
  // 막대는 전체 하나, 문구는 지금 받는 항목
  const pct = (got / sum) * 100;
  $("setupBar").style.width = pct.toFixed(1) + "%";
  $("setupPct").textContent = `${Math.floor(pct)}%`;
  const now = setupItems.find((x) => !x.ready && x.frac !== undefined) || setupItems.find((x) => !x.ready);
  if (now) $("setupNow").textContent = `${now.label} 내려받는 중… (${setupItems.filter((x) => x.ready).length + 1}/${setupItems.length})`;
}
$("setupMore").onclick = () => {
  const ul = $("setupList");
  ul.hidden = !ul.hidden;
  $("setupMore").textContent = ul.hidden ? "자세히 보기" : "간단히 보기";
};

window.onSetupProgress = (key, f) => {
  const it = setupItems.find((x) => x.key === key);
  if (!it) return;
  it.frac = f;
  if (f >= 1) it.ready = true;
  renderSetup();
};

const wait = (ms) => new Promise((res) => setTimeout(res, ms));
function closeSplash() {
  window.stopSlides?.();  // 소개 슬라이드 (help.js)
  $("setup").classList.add("out");
  setTimeout(() => ($("setup").hidden = true), 400);
}

// 매번 켤 때 모델 파일을 검사하고, 빠진 것만 다시 받는다
async function runSetup() {
  const started = Date.now();
  $("setupRetry").hidden = true;
  $("setupFoot").classList.remove("err");
  $("setupNow").textContent = "구성 요소 확인 중…";
  $("setupFoot").textContent = "";
  setupItems = await api.setup_status();
  const missing = setupItems.filter((x) => !x.ready);
  if (!missing.length) {
    $("setupBar").style.width = "100%";
    $("setupNow").textContent = "준비 완료";
    await wait(Math.max(0, 1800 - (Date.now() - started)));  // 너무 번쩍 사라지지 않게
    return closeSplash();
  }
  const first = missing.length === setupItems.length;
  $("setupTitle").textContent = first ? "처음 한 번만 준비할게요" : "빠진 구성 요소를 다시 받을게요";
  $("setupDesc").textContent = first
    ? "음성 인식 모델을 내려받아요. 모두 약 5GB라 인터넷 속도에 따라 몇 분에서 수십 분 걸려요. 다 받고 나면 인터넷 없이도 쓸 수 있어요."
    : "일부 모델 파일이 없거나 손상돼서 그것만 다시 받아요.";
  $("setupNeed").hidden = false;
  $("setup").classList.add("need");
  $("setupMore").hidden = false;
  $("setupFoot").textContent = "창을 닫아도 받은 만큼은 남아서, 다음에 이어서 받아요.";
  renderSetup();
  const r = await api.setup_run();
  if (r.error) {
    $("setupFoot").textContent = r.error;
    $("setupFoot").classList.add("err");
    $("setupRetry").hidden = false;
    return;
  }
  setupItems.forEach((x) => (x.ready = true));
  renderSetup();
  $("setupNow").textContent = "준비가 끝났어요!";
  await wait(900);
  closeSplash();
}
$("setupRetry").onclick = runSetup;

// 창을 닫을 때 (window.py close_flow): 자식 프로세스까지 다 끌 때까지 보여 준다
// 닫을 때 저장 안 한 변경이 있으면 (window.py close_flow 가 부른다)
async function askClose() {
  if (!(await askSave())) return;
  showClosing();
  api.close_now();
}

// 켤 때: 지난번에 저장하지 않고 꺼진 작업이 있으면 되살릴지 묻는다 (최근 것 하나씩, 나머지는 다음에). 되살렸으면 true
async function offerRecover() {
  const r = (await api.recover_list())[0];
  if (!r) return false;
  const path = r.key.startsWith("media:") ? null : r.key;
  $("recName").textContent = baseName(path || r.project.media_path || "새 작업");
  $("recWhen").textContent = new Date(r.when * 1000).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
  $("recDlg").hidden = false;
  const pick = await new Promise((res) => {
    $("recYes").onclick = () => res("yes");
    $("recLater").onclick = () => res("later");
    $("recNo").onclick = () => res("no");
  });
  $("recDlg").hidden = true;
  if (pick === "no") api.recover_drop(r.key);
  if (pick !== "yes") return false;
  openProject(r.project, path);
  setDirty(true);  // 되살린 내용은 아직 원본에 없다: 저장해야 남는다
  toast("되살렸어요 · 저장(Ctrl+S)해야 작업 파일에 남아요");
  return true;
}

function showClosing() {
  const d = document.createElement("div");
  d.className = "closing";
  d.innerHTML = '<div class="closing-card"><span class="spin"></span>닫는 중이에요… 창이 사라질 때까지 기다려 주세요</div>';
  document.body.append(d);
}

/* ── 시작 ── */
// 파이썬 쪽 오류가 조용히 묻히지 않게
window.addEventListener("unhandledrejection", (e) => {
  console.error(e.reason);
  toast("문제가 생겼어요. 다시 시도해 주세요.", true);
});
// 켤 때 조용히 새 버전 확인 → 있으면 알림(누르면 받기·설치·재시작). 설치본에서만, 시작을 막지 않게 await 없이 부른다
async function checkUpdateOnStart() {
  try {
    if (!(await api.install_info()).installed) return;  // 개발 폴더·비설치본은 업데이트 못 함
    const r = await api.check_update();
    if (r.error || !r.newer) return;
    toast(`새 버전 ${r.version} 이 있어요`, false, {
      label: "지금 업데이트",
      fn: async () => {
        if (!(await askSave())) return;  // 프로그램이 닫히니 저장부터
        const h = await api.hand_off("update");
        if (h.error) toast(h.error, true);
        else showClosing();
      },
    });
  } catch {}
}
window.addEventListener("pywebviewready", async () => {
  showView("home");
  S.shotBase = await api.shot_base();
  await runSetup();  // 실패하면 시작 화면에 다시 시도 버튼이 남는다
  await loadSettings();
  const files = await api.initial_files();
  if (files.length) onDropFiles(files);
  else if (!(await offerRecover())) startupOpen();
  checkUpdateOnStart();  // 마지막에 조용히 (await 없이 — 시작을 막지 않게)
});
showView("home");
$("btnSaveQ").onclick = () => save();

// 자체 점검: 고침 상태 × 동작 경우의 수 (콘솔에 실패만 나온다)
(() => {
  const L = (o) => ({ start: 0, end: 1, speaker: "A", ...o });
  const t = (name, ok) => console.assert(ok, "줄 상태:", name);
  let s = L({ text: "あ" });
  t("안 고친 줄", !isEdited(s) && !needAlign(s) && needTr(s) && !keepText(s));
  setSrc(s, "い");
  t("원문 고침 → 고친 줄·시간 맞출 줄, 처음 글 기억", isEdited(s) && needAlign(s) && s.asr === "あ" && s.text === "い");
  s.al = "い";
  t("시간 맞춘 뒤엔 다시 안 맞춤", !needAlign(s));
  setSrc(s, "う");
  t("또 고치면 다시 맞춤", needAlign(s));
  setSrc(s, "あ");
  t("처음 글로 되돌리면 고친 줄 아님", !isEdited(s) && !needAlign(s));
  s = L({ text: "x", speaker: "A" });
  setSpeaker(s, "B");
  t("화자 바꾼 줄 → 손댄 줄, 원래 화자 기억 (시간 맞추기 대상은 아님)", isSpkEdited(s) && isTouched(s) && !needAlign(s) && s.ok === 1 && s.asrSpk === "A");
  setSpeaker(s, "A");
  t("화자 되돌리면 손댄 줄 아님", !isSpkEdited(s) && !isTouched(s));
  s = L({ text: "あ", fix: { start: true, end: true } });
  t("시간만 고친 줄: 글은 다시 인식해도 됨, 시간 맞출 것 없음", !isEdited(s) && !needAlign(s) && !keepText(s));
  s = L({ text: "あ" });
  applyTr(s, "あ", "아");
  t("번역 → 원문 남고 번역할 것 없음", s.orig === "あ" && s.text === "아" && !needTr(s) && !isEdited(s));
  t("손 안 댄 번역 줄은 다시 인식이 원문을 고칠 수 있음", !keepText(s));
  applyRecog(s, "あ");
  t("다시 인식이 같은 원문 → 번역 그대로", !s.stale && s.text === "아");
  applyRecog(s, "あい");
  t("다시 인식이 다른 원문 → 원문 바꾸고 번역 낡음", s.orig === "あい" && s.stale && needTr(s) && s.text === "아");
  applyTr(s, "あい", "아이");
  setShown(s, "아이야");
  t("한국어만 고침 → 고친 줄 아님, 시간 안 맞춤, 번역도 안 함, 원문 지킴", s.trEd && !isEdited(s) && !needAlign(s) && !needTr(s) && keepText(s) && s.orig === "あい");
  setSrc(s, "あいう");
  t("번역 줄 원문 고침 → 고친 줄·낡은 번역, 한국어 그대로", isEdited(s) && needAlign(s) && s.stale && s.text === "아이야" && s.asr === "あい");
  applyTr(s, "あいう", "아이우");
  t("다시 번역하면 낡음·손 고침 표시 지움", !s.stale && !s.trEd && s.text === "아이우");
  s = L({ text: "あ" });
  applyRecog(s, "か");
  t("번역 안 한 줄 다시 인식 → 글 바뀜", s.text === "か" && !s.orig);
  const sc = { kind: "scene", start: 0, end: 0, text: "" };
  setShown(sc, "밤");
  t("장면 줄은 고친 줄 표시 없음", sc.asr === undefined && !isEdited(sc) && !needTr(sc));
  t("빈 원문(나눈 뒷줄)은 번역 안 함", !needTr(L({ text: "x", orig: "", stale: true })));
  let a = L({ text: "아", orig: "あ" }), b = L({ text: "이", orig: "い", trEd: true });
  mergeLine(a, b);
  t("번역 줄끼리 합침 → 원문·한국어 잇고 손 고침 물려받음", a.orig === "あ い" && a.text === "아 이" && a.trEd && !a.stale);
  a = L({ text: "あ" }); b = L({ text: "이", orig: "い" });
  mergeLine(a, b);
  t("번역 안 한 줄 + 번역 줄 → 낡음 (다시 번역 필요)", a.orig === "あ い" && a.stale);
  a = L({ text: "あ" }); b = L({ text: "い" }); setSrc(b, "いい");
  mergeLine(a, b);
  t("고친 줄을 합치면 합친 줄도 고친 줄", isEdited(a) && a.asr === "あ い" && a.text === "あ いい");
  // 내보내기 언어
  const ex = [L({ kind: "scene", text: "밤" }), L({ text: "아", orig: "あ" }), L({ text: "가", orig: "" }), L({ text: "そう" }), L({ text: "L", orig: "L" })];
  const txt = (m) => langSegs(ex, m).map((s) => s.text + (s.sub ? "|" + s.sub : "")).join(",");
  t("번역문: 그대로", txt("tr") === "밤,아,가,そう,L" && langSegs(ex, "tr") === ex);
  t("원문: 원문으로, 빈 원문 줄 빼고, 번역 안 한 줄·장면은 그대로", txt("orig") === "밤,あ,そう,L");
  t("같이: 원문을 둘째 줄로, 같은 글·빈 원문은 한 줄", txt("both") === "밤,아|あ,가,そう,L");
  const plain = [L({ text: "あ" })];
  t("번역 안 한 대본은 어느 쪽이든 그대로", langSegs(plain, "orig")[0].text === "あ" && !langSegs(plain, "both")[0].sub);
  t("원본 줄은 안 바뀜", ex[1].text === "아" && ex[1].sub === undefined);
})();
