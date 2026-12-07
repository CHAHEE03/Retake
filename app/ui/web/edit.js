"use strict";
/* 대본 편집: 되돌리기, 내 배역, 줄 넣기·지우기, 여러 줄 일괄 수정, 검색, 배역 나누기.
   app.js 다음에 불러온다 (S, segs, api 등 app.js의 것을 그대로 쓴다). */

/* ── 되돌리기 (Ctrl+Z) ── */
S.redo = [];
function snap() {
  S.undo.push(JSON.stringify(S.project));
  if (S.undo.length > 60) S.undo.shift();
  S.redo = [];
  renderUndo();
}
function undo() {
  const prev = S.undo.pop();
  if (!prev) return toast("더 되돌릴 게 없어요");
  S.redo.push(JSON.stringify(S.project));
  S.project = JSON.parse(prev);
  rerenderAll();
  setDirty(true);
  renderUndo();
  toast("되돌렸어요 · 다시 하기 Ctrl+Y");
}
function redo() {
  const next = S.redo.pop();
  if (!next) return toast("다시 할 게 없어요");
  S.undo.push(JSON.stringify(S.project));
  S.project = JSON.parse(next);
  rerenderAll();
  setDirty(true);
  renderUndo();
}
function renderUndo() {
  $("btnUndo").disabled = !S.undo.length;
  $("btnRedo").disabled = !S.redo.length;
}
$("btnUndo").onclick = undo;
$("btnRedo").onclick = redo;

/* ── 세밀 편집: ←→ 로 멈춘 위치 조절, N 으로 그 자리에 대사 추가, I/O 로 시작·끝 맞추기 ── */
function nudge(d) {
  if (!video.getAttribute("src")) return;
  video.pause();
  video.currentTime = Math.min(Math.max(video.currentTime + d, 0), video.duration || 1e9);
}

// 지금 고른 대사 줄 (선택한 한 줄 → 재생 중인 줄)
function targetLine() {
  const one = S.sel.size === 1 ? [...S.sel][0] : -1;
  const i = one >= 0 ? one : S.active;
  return segs()[i] && !segs()[i].kind ? i : -1;
}

function setEdge(which) {
  const i = targetLine();
  if (i < 0) return toast("대사 줄을 먼저 골라 주세요");
  const s = segs()[i], t = +video.currentTime.toFixed(2);
  if (which === "start" ? t >= s.end - 0.1 : t <= s.start + 0.1) return toast("시작은 끝보다 앞이어야 해요");
  snap();
  s[which] = t;
  pin(s, which);
  commitLine(s);
  toast(`${which === "start" ? "시작" : "끝"}을 ${fmt(t)} 로 맞췄어요`);
}

// 사람이 손으로 맞춘 끝은 표시해 둔다 → 다시 인식해도 그 시간은 그대로 둔다
function pin(s, ...which) {
  s.fix = { ...s.fix };
  for (const w of which) s.fix[w] = true;
}

// 시간을 고친 줄을 반영: 시간 순으로 다시 세우고 그 줄을 선택해 둔다
function commitLine(s) {
  sortSegs();
  renderLines();
  renderScrubSegs();
  const i = segs().indexOf(s);
  S.sel.clear();
  toggleSel(i);
  setActive(i);
  setDirty(true);
  if (typeof wizEditing === "function") wizEditing(s);  // 배역 맞추기 중이면 Space 가 이 줄로
}

// Alt+←→ 시작, Ctrl+←→ 끝을 0.05초씩 (연달아 누른 건 되돌리기 한 번으로)
let edgeNudgeAt = 0;
function nudgeEdge(which, d) {
  const i = targetLine();
  if (i < 0) return toast("대사 줄을 먼저 골라 주세요");
  const s = segs()[i], t = +(s[which] + d).toFixed(2);
  if (which === "start" ? t < 0 || t > s.end - 0.1 : t < s.start + 0.1) return;
  if (Date.now() - edgeNudgeAt > 1500) snap();
  edgeNudgeAt = Date.now();
  s[which] = t;
  pin(s, which);
  video.pause();
  video.currentTime = which === "start" ? t : Math.max(t - 0.02, s.start);  // 그 끝의 화면을 보여준다
  commitLine(s);
}

// 재생 위치에서 한 줄을 둘로. 글은 시간 비율에 가까운 띄어쓰기에서 자른다
// 단어 시간(s.words)이 지금 글과 맞으면 재생 위치 앞뒤 단어로 정확히, 아니면 글 길이 비율로 나눈다
const sameText = (a, b) => a.replace(/\s/g, "") === b.replace(/\s/g, "");
function splitLine(i, t) {
  const s = segs()[i];
  const ws = s.words?.length && sameText(s.words.map((w) => w[2]).join(""), s.text) ? s.words : null;
  const wo = s.orig && s.words?.length && sameText(s.words.map((w) => w[2]).join(""), s.orig) ? s.words : null;  // 번역한 줄: 단어는 원문 것
  let head, rest;
  if (ws) {
    const cut = ws.filter((w) => (w[0] + w[1]) / 2 < t).length;
    head = ws.slice(0, cut);
    rest = ws.slice(cut);
  } else {
    const words = s.text.split(" ");
    const want = ((t - s.start) / (s.end - s.start)) * s.text.length;
    let cut = 0, best = Infinity, pos = 0;
    for (let k = 1; k < words.length; k++) {
      pos += words[k - 1].length + 1;
      if (Math.abs(pos - want) < best) { best = Math.abs(pos - want); cut = k; }
    }
    head = cut ? words.slice(0, cut).map((w) => " " + w) : null;
    rest = cut ? words.slice(cut).map((w) => " " + w) : [];
  }
  const join = (a) => a.map((w) => (Array.isArray(w) ? w[2] : w)).join("").trim();
  const was = isEdited(s);
  snap();
  const tail = { id: Math.max(-1, ...segs().map((x) => x.id)) + 1, start: +t.toFixed(2), end: s.end,
                 speaker: s.speaker, text: join(rest) };
  s.end = +t.toFixed(2);
  if (head) s.text = join(head);
  if (ws) { s.words = head; tail.words = rest; } else delete s.words;
  if (was) tail.asr = ""; else delete s.asr;
  tail.fix = { start: true, ...(s.fix?.end ? { end: true } : {}) };  // 나눈 자리는 사람이 고른 시간, 끝은 원래 줄 것을 물려받는다
  pin(s, "end");  // 고친 줄을 나누면 둘 다 고친 줄
  if (s.dir) tail.dir = s.dir;
  if (s.orig != null) {  // 번역한 줄: 단어 시간이 원문과 맞으면 원문도 그 자리에서 나누고 둘 다 '다시 번역'
    if (wo) {
      const cut = wo.filter((w) => (w[0] + w[1]) / 2 < t).length;
      s.orig = join(wo.slice(0, cut));
      tail.orig = join(wo.slice(cut));
      s.words = wo.slice(0, cut);
      tail.words = wo.slice(cut);
      s.stale = tail.stale = true;
    } else tail.orig = "";  // shortcut: 단어 시간이 없으면 원문은 어디서 자를지 몰라 앞줄에 통째로 둔다
  }
  segs().splice(i + 1, 0, tail);
  rerenderAll();
  setDirty(true);
  toast("둘로 나눴어요 · 글이 어긋나면 고친 뒤 [시간 맞추기]");
}

/* 줄 카드(card.js)가 쓰는 것: 새 줄이 들어갈 자리, 맨 앞 글자로 종류 (# 장면, E. 효과, M. 음악, ■ 음악 끝, // 메모), 말 끝 짐작 */
const draftAt = (t) => { const i = segs().findIndex((s) => s.start > t + 0.001); return i < 0 ? segs().length : i; };
const KIND_PREFIX = [[/^#\s*/, "scene"], [/^E\.\s*/i, "effect"], [/^(▶\s*)?M\.\s*/i, "music"], [/^\/\/\s*/, "memo"]];
function draftKind(v) {
  v = v.trim();
  if (v.startsWith("■")) return { kind: "music", text: "■" };
  for (const [re, kind] of KIND_PREFIX) if (re.test(v)) return { kind, text: v.replace(re, "").trim() };
  return { kind: "", text: v };
}
console.assert(draftKind("# 학교 옥상").kind === "scene" && draftKind("# 학교 옥상").text === "학교 옥상"
  && draftKind("e. 문 소리").kind === "effect" && draftKind("▶M. 피아노").text === "피아노"
  && draftKind("// 다시 듣기").kind === "memo" && draftKind("■").text === "■"
  && draftKind("안녕 #1").kind === "" && draftKind("Me. 뭐야").kind === "", "draftKind");

// 말이 끝나는 곳: 파형에서 0.25초 넘게 조용해지는 첫 자리. 다음 대사 앞, 3초 안으로
function guessEnd(t, limit, peaks = TL.peaks, rate = TL.rate) {
  const cap = Math.min(limit, t + 3);
  if (!peaks) return Math.max(Math.min(t + 2, cap), t + 0.3);
  const at = (x) => peaks[Math.floor(x * rate)] ?? 0;
  let loud = 0;
  for (let x = t; x < cap; x += 1 / rate) loud = Math.max(loud, at(x));
  const quiet = Math.max(10, loud * 0.15), run = 0.25 * rate;
  let calm = 0;
  for (let k = Math.ceil((t + 0.4) * rate); k < cap * rate; k++) {
    calm = (peaks[k] ?? 0) < quiet ? calm + 1 : 0;
    if (calm >= run) return Math.max((k - run + 1) / rate + 0.1, t + 0.3);
  }
  return Math.max(cap, t + 0.3);
}

{  // guessEnd 자체검사: 1초부터 말소리, 2초에 끝 → 2.1초 근처
  const pk = new Uint8Array(600);
  pk.fill(80, 100, 200);
  console.assert(Math.abs(guessEnd(1, 9, pk, 100) - 2.1) < 0.02, "guessEnd", guessEnd(1, 9, pk, 100));
  console.assert(guessEnd(1, 1.5, pk, 100) === 1.5 && guessEnd(1, 9, null, 100) === 3, "guessEnd cap");
}

/* ── 영상 위 자막 (C 로 켜고 끄기) ── */
let captionOn = false;  // 처음엔 끔 (켜 두면 그대로 기억)
try { captionOn = localStorage.getItem("caption") === "1"; } catch {}
function toggleCaption() {
  captionOn = !captionOn;
  try { localStorage.setItem("caption", captionOn ? "1" : "0"); } catch {}
  $("btnCaption").classList.toggle("on", captionOn);
  toast(captionOn ? "영상 위 자막을 켰어요" : "영상 위 자막을 껐어요");
}
$("btnCaption").onclick = toggleCaption;

// ↺ (R): 켜 두면 Space로 멈출 때 재생을 시작한 곳으로 돌아간다 (오디션·프리미어의 설정과 같은 방식)
try { S.returnOn = localStorage.getItem("return") === "1"; } catch {}
function toggleReturn() {
  S.returnOn = !S.returnOn;
  try { localStorage.setItem("return", S.returnOn ? "1" : "0"); } catch {}
  $("btnReturn").classList.toggle("on", S.returnOn);
  toast(S.returnOn ? "멈추면 재생을 시작한 곳으로 돌아가요" : "멈춘 자리에 그대로 있어요");
}
$("btnReturn").onclick = toggleReturn;
$("btnReturn").classList.toggle("on", !!S.returnOn);
$("btnCaption").classList.toggle("on", captionOn);
function updateCaption(t) {
  const s = segs()[S.active];
  const show = captionOn && s && !s.kind && s.text && t >= s.start - 0.05 && t <= s.end + 0.3;
  const el = $("caption");
  if (!show) { el.hidden = true; return; }
  if (el.dataset.id !== String(s.id) || el.dataset.t !== s.text) {
    el.textContent = s.text.replace(/\s*\/\s*/g, " ");
    el.dataset.id = s.id;
    el.dataset.t = s.text;
  }
  el.hidden = false;
}
function rerenderAll() {
  renderSpeakers();
  renderLines();
  renderScrubSegs();
  setActive(Math.min(S.active, segs().length - 1));
}

/* ── 시간 순서 유지 ──
   재생 위치 → 줄 찾기는 줄들이 시작 시간 순이어야 맞다. 시간을 고친 뒤에는 다시 줄 세운다.
   장면 줄은 바로 뒤 대사에 붙어서 같이 움직이고, 효과·음악·메모(■ 음악 끝 포함)는 자기 시간대로 그 사이에 낀다 */
function sortSegs() {
  const units = [];
  let pending = [];  // 아직 대사를 못 만난 장면 줄
  for (const s of segs()) {
    if (s.kind === "scene") pending.push(s);
    else if (s.kind) units.push({ t: s.start, rows: [s] });
    else {
      for (const r of pending) r.start = r.end = s.start;
      units.push({ t: s.start, rows: [...pending, s] });
      pending = [];
    }
  }
  if (!units.some((u, k) => k && u.t < units[k - 1].t)) return false;
  units.sort((a, b) => a.t - b.t);  // 같은 시간이면 원래 순서 유지 (안정 정렬)
  S.project.segments = [...units.flatMap((u) => u.rows), ...pending];
  return true;
}

/* ── 장면 번호 다시 매기기: 제목 앞 번호(1, S#1, #1, 1., 1)…)를 순서대로. 번호 없는 장면은 그대로 (도구 메뉴) ──
   shortcut: 번호 뒤에 공백·./) 가 있어야 번호로 본다 ('1. 교실', 'S#1 옥상'). '1교실'·'101호' 는 안 건드림 */
function renumberSceneTexts(texts) {
  const re = /^(\s*(?:s\s*#?\s*|#\s*|씬\s*|장면\s*)?)(\d+)(\s*[.)]\s*|\s+|\s*$)/i;
  let n = 0;
  return texts.map((t) => { const m = t.match(re); return m ? m[1] + ++n + m[3] + t.slice(m[0].length) : t; });
}
console.assert(JSON.stringify(renumberSceneTexts(["1. 교실", "102호", "S#5 옥상", "복도", "3) 운동장"]))
  === JSON.stringify(["1. 교실", "102호", "S#2 옥상", "복도", "3) 운동장"]), "renumberSceneTexts");
function renumberScenes() {
  const scenes = segs().filter((s) => s.kind === "scene");
  const next = renumberSceneTexts(scenes.map((s) => s.text));
  if (!scenes.length || next.every((t, i) => t === scenes[i].text))
    return toast(scenes.length ? "장면 번호가 이미 순서대로예요 (제목 앞 번호 기준)" : "장면이 없어요");
  snap();
  scenes.forEach((s, i) => (s.text = next[i]));
  renderLines();
  renderScrubSegs();
  setDirty(true);
  toast("장면 번호를 다시 매겼어요 · Ctrl+Z로 되돌리기");
}

/* ── 배역 정보 ── */
function castOf(id) {
  S.project.cast ??= {};
  return (S.project.cast[id] ??= {});
}
const isMe = (id) => (S.project.me || []).includes(id);
function toggleMe(id) {
  snap();
  const me = new Set(S.project.me || []);
  me.has(id) ? me.delete(id) : me.add(id);
  S.project.me = [...me];
  setDirty(true);
  renderSpeakers();
  renderLines();
  setActive(S.active);
}

// 화면에 붙는 작은 메뉴. items: [{label, fn, cls}] 또는 "hr"
function openMenu(anchor, items) {
  const menu = $("spkMenu");
  menu.textContent = "";
  for (const it of items) {
    if (it === "hr") { menu.append(document.createElement("hr")); continue; }
    const b = document.createElement("button");
    b.textContent = it.label;
    if (it.key) { const k = document.createElement("kbd"); k.textContent = it.key; b.append(k); }  // 메뉴 막대: 단축키
    b.disabled = !!it.disabled;
    if (it.cls) b.className = it.cls;
    b.onclick = (e) => { e.stopPropagation(); menu.hidden = true; it.fn(); };
    menu.append(b);
  }
  placeMenu(menu, anchor);
}
// 줄 오른쪽 클릭: 대본 · 타임라인 · 화자 트랙이 같은 메뉴. 여러 줄을 골라 둔 채 그중 하나면 고른 줄 전체에
function lineMenu(i, at) {
  if (!S.sel.has(i)) { S.sel.clear(); toggleSel(i); }
  const a = segs(), s = a[i], t = video.currentTime, n = S.sel.size;
  if (n > 1) return openMenu(at, [
    { label: `화자 바꾸기… (${n}줄)`, fn: () => openSpkMenu(i, at) },
    { label: "한 줄로 합치기", fn: () => $("bulkMerge").click() },
    { label: `다시 인식 (${n}줄)`, fn: () => $("bulkRedo").click() },
    "hr",
    { label: `${n}줄 지우기`, key: "Del", fn: () => deleteRows(selList()), cls: "danger" },
  ]);
  const near = (d) => { let k = i + d; while (a[k]?.kind) k += d; return a[k]; };
  const prev = near(-1), next = near(1);
  const merge = (o) => () => { S.sel = new Set([i, a.indexOf(o)]); renderBulk(); $("bulkMerge").click(); };
  const line = !s.kind;
  openMenu(at, [
    ...(line ? [{ label: "▶ 이 줄 듣기", fn: () => playOnce(i) }] : []),
    { label: "편집…", fn: () => editLine(i) },
    ...(line ? [{ label: "화자 바꾸기…", key: "1~9", fn: () => openSpkMenu(i, at) }, { label: "감정·지시…", fn: () => dirPick(i) }] : []),
    "hr",
    ...(line ? [
      isEdited(s) ? { label: "고친 대사에 맞춰 시간 맞추기", fn: () => $("bulkRedo").click() } : { label: "이 구간 다시 인식", fn: () => $("bulkRedo").click() },
      ...(s.orig != null ? [{ label: s.stale ? "다시 번역 (원문이 바뀜)" : "다시 번역", fn: () => translateRun([i]) }] : []),
      { label: "시작을 재생 위치로", key: "I", fn: () => setEdge("start") },
      { label: "끝을 재생 위치로", key: "O", fn: () => setEdge("end"), disabled: isLite() },
      { label: "재생 위치에서 나누기", key: "S", fn: cutAtPlayhead, disabled: isLite() || t <= s.start + 0.1 || t >= s.end - 0.1 },
      ...(prev && prev.speaker === s.speaker ? [{ label: "앞 대사와 합치기", fn: merge(prev) }] : []),
      ...(next && next.speaker === s.speaker ? [{ label: "뒤 대사와 합치기", fn: merge(next) }] : []),
      ...(s.fix?.start || s.fix?.end ? [{ label: "손으로 맞춘 시간 고정 풀기", fn: () => {
        snap(); delete s.fix; setDirty(true); toast("이제 다시 인식하면 이 대사 시간도 새로 맞춰요");
      } }] : []),
      "hr",
    ] : []),
    { label: "사진 넣기 (지금 화면)", fn: () => shoot(i, "jpg") },
    ...(line || s.kind === "scene" ? [{ label: "GIF 넣기", fn: () => shoot(i, "gif") }] : []),
    ...(isLite() ? [] : [{ label: "뒤에 넣기…", fn: () => insertMenu(at, Math.max(s.end ?? s.start, s.start), i + 1, line ? s.speaker : undefined) }]),  // 일반 모드는 넣기 없음
    "hr",
    { label: "이 줄 지우기", key: "Del", fn: () => deleteRows([i]), cls: "danger" },
  ]);
}
// 빈 곳 오른쪽 클릭 · "뒤에 넣기…": 넣기 탭에 가지 않고 그 자리(t, 대본 순서 idx)에 종류를 골라 넣는다
function insertMenu(at, t, idx, spk) {
  if (isLite()) return;  // 일반 모드: 빈 곳 오른쪽 클릭으로 넣기 없음
  openMenu(at, CARD_KINDS.map(([k]) => ({ label: `${KIND_LOOK[k][1]}  ${CARD_TITLE[k]} 넣기`, fn: () => toolInsert(k, +t.toFixed(2), idx, k ? undefined : spk) })));
}
const menuAt = (e) => ({ getBoundingClientRect: () => ({ left: e.clientX, top: e.clientY, bottom: e.clientY }) });
// 대본: 줄은 줄 메뉴, 줄 아래 빈 곳은 맨 끝에 넣기
$("lines").addEventListener("contextmenu", (e) => {
  if (e.target.closest("input, textarea, [contenteditable=true], .card, .dir-pop")) return;  // 글 쓰는 중엔 브라우저 메뉴 (붙여넣기 등)
  e.preventDefault();
  const row = e.target.closest(".line:not(.draft)");
  if (row) return lineMenu(+row.dataset.i, menuAt(e));
  const a = segs();
  insertMenu(menuAt(e), a.at(-1)?.end ?? 0, a.length);
});
function openCastInfo(id, anchor) {
  const c = castOf(id);
  const menu = $("spkMenu");
  menu.textContent = "";
  const box = document.createElement("div");
  box.className = "cast-info";
  box.innerHTML = `<div class="ci-head"><button class="ec-ph" title="사진 넣기 · 바꾸기"></button><b></b></div><input placeholder="나이 (예: 47세)"><textarea rows="4" placeholder="인물 소개 (대본 맨 앞 등장인물에 들어가요)"></textarea>`;
  box.querySelector("b").textContent = spkName(id);
  const ph = box.querySelector(".ec-ph");
  if (c.photo) ph.style.backgroundImage = `url('${c.photo}')`; else ph.textContent = "+";
  ph.onclick = () => { menu.hidden = true; openPhoto(id); };
  const [age, desc] = [box.querySelector("input"), box.querySelector("textarea")];
  age.value = c.age || "";
  desc.value = c.desc || "";
  let snapped = false;
  const save = () => {
    if (!snapped) { snap(); snapped = true; }
    c.age = age.value.trim();
    c.desc = desc.value.trim();
    anchor.classList.toggle("has", !!c.desc);
    setDirty(true);
  };
  age.oninput = desc.oninput = save;
  box.onclick = (e) => e.stopPropagation();
  menu.append(box);
  placeMenu(menu, anchor);
  desc.focus();
}

/* ── 줄 넣기 · 지우기 ── */

async function deleteRows(idx) {
  if (!idx.length) return;
  idx = [...idx];
  for (const k of [...idx]) if (segs()[k]?.kind === "music" && !isStop(segs()[k])) {  // 음악을 지우면 그 끝(■)도
    const e = musicEndOf(k);
    if (e >= 0 && !idx.includes(e)) idx.push(e);
  }
  const lines = idx.filter((k) => !segs()[k].kind).length;
  if (lines > 1 && !(await ask(`대사 ${lines}줄을 지울까요?`, { text: "Ctrl+Z로 되돌릴 수 있어요.", ok: "지우기", danger: true }))) return;
  snap();
  const drop = new Set(idx);
  S.project.segments = segs().filter((_, k) => !drop.has(k));
  rerenderAll();
  setDirty(true);
  toast(`${idx.length}줄을 지웠어요 · Ctrl+Z로 되돌리기`);
}

/* ── 여러 줄 선택 → 일괄 수정 ── */
let selAnchor = -1;
// 화자 고르기: 트랙 머리나 배역 카드를 누르면 고르고, 대본엔 그 화자 줄만 (↑↓ 로 하나씩). 줄을 안 고른 채 Delete 면 화자 지우기
function pickSpeaker(id) {
  S.selSpk = S.selSpk === id ? null : id;
  clearSel();
  document.querySelectorAll(".picked").forEach((el) => el.classList.remove("picked"));
  if (S.selSpk) document.querySelectorAll(`[data-pick="${id}"]`).forEach((el) => el.classList.add("picked"));
  spkOnly();
}
function unpickSpeaker() {
  S.selSpk = null;
  document.querySelectorAll(".picked").forEach((el) => el.classList.remove("picked"));
  spkOnly();
}
// 고른 화자 줄만 대본에 보인다 (줄 화자 칩의 data-spk 로 거른다)
function spkOnly() {
  const id = S.selSpk;
  $("spkOnlyCss").textContent = id ? `#lines .line:not(:has(.chip[data-spk="${CSS.escape(id)}"])) { display: none; }` : "";
  $("onlyNote").hidden = !id;
  if (id) $("onlyNote").textContent = `${spkName(id)} 줄만 (${segs().filter((s) => !s.kind && s.speaker === id).length}) · ↑↓ 하나씩 · Esc 전체`;
}
// 화자를 지운다. 대사가 있으면 그 대사도 같이 지운다 (확인 후, Ctrl+Z 로 되돌리기)
async function deleteSpeaker(id) {
  const n = segs().filter((s) => !s.kind && s.speaker === id).length;
  if (n && !(await ask(`${spkName(id)} 화자와 대사 ${n}줄을 지울까요?`, { ok: "지우기", danger: true,
    text: `대사를 남기려면 취소하고 "${n}줄 ▾ → 다른 화자에 합치기"를 쓰세요.\nCtrl+Z로 되돌릴 수 있어요.` }))) return;
  const name = spkName(id);
  snap();
  S.project.segments = segs().filter((s) => s.kind || s.speaker !== id);
  delete S.project.speakers[id];
  delete S.project.cast?.[id];
  if (S.project.me) S.project.me = S.project.me.filter((x) => x !== id);
  S.selSpk = null;
  S.sel.clear();
  $("spkMenu").hidden = true;
  rerenderAll();
  renderBulk();
  setDirty(true);
  toast(`${name}${n ? `와(과) 대사 ${n}줄을` : "을(를)"} 지웠어요 · Ctrl+Z로 되돌리기`);
}

function toggleSel(i, range) {
  if (range && selAnchor >= 0) {
    const [a, b] = [Math.min(selAnchor, i), Math.max(selAnchor, i)];
    for (let k = a; k <= b; k++) S.sel.add(k);
  } else {
    S.sel.has(i) ? S.sel.delete(i) : S.sel.add(i);
    selAnchor = i;
  }
  renderBulk();
}
/* ── 다시 인식 · 번역 고르기: 버튼을 누르면 고른 줄이 있으면 바로, 없으면 고르기 모드 (+ [전체] 버튼) ──
   대본에서 줄을 누르면 고르기(Shift 범위), 타임라인·화자 트랙을 끌면 그 시간 (timeline.js · tracks.js)
   [전체]: 다시 인식 = 글을 고친 뒤 시간을 아직 안 맞춘 줄(needAlign), 번역 = 번역이 없거나 낡은 줄(needTr), 장면 캡처 = 모든 대사 */
const REDO = { on: false, mode: "asr" };
const PICK = {
  asr: { msg: "다시 인식할 줄을 고르세요 · 대본에서 줄 누르기 (Shift: 범위) · 타임라인·트랙에서 끌기", go: "다시 인식", all: "고친 줄 전체", need: needAlign },
  tr: { msg: "번역할 줄을 고르세요 · 대본에서 줄 누르기 (Shift: 범위) · 타임라인·트랙에서 끌기", go: "번역", all: "번역 안 된 줄 전체", need: needTr },
  shot: { msg: "장면 사진을 넣을 줄을 고르세요 · 대본에서 줄 누르기 (Shift: 범위) · 타임라인·트랙에서 끌기", go: "장면 캡처", all: "전체", need: (s) => !s.kind },
};
function redoStart(mode = "asr") {
  if (!S.project) return;
  if (S.sel.size) return mode === "tr" ? translateRun() : mode === "shot" ? autoShot(selList()) : $("bulkRedo").click();
  REDO.on = true;
  REDO.mode = mode;
  REDO.range = null;
  const p = PICK[mode], n = segs().filter(p.need).length;
  $("redoMsg").textContent = p.msg;
  $("redoAll").textContent = `${p.all} (${n}줄)`;
  $("redoAll").disabled = !n;
  $("redoHint").hidden = false;
  renderBulk();
}
function redoEnd() {
  REDO.on = false;
  REDO.range = null;
  $("redoHint").hidden = true;
}
$("redoCancel").onclick = () => { redoEnd(); clearSel(); };
// 다시 인식 전체: 글을 고친 뒤 아직 시간을 안 맞춘 줄만 (붙어 있는 줄끼리 한 번에)
async function redoChanged() {
  const groups = [];
  segs().forEach((s) => {
    if (s.kind) return;
    if (!needAlign(s)) return groups.at(-1)?.push(null);  // 고치지 않은 줄이 끼면 끊는다
    const g = groups.at(-1);
    g && g.at(-1) ? g.push(s) : groups.push([s]);
  });
  const runs = groups.map((g) => g.filter(Boolean)).filter((g) => g.length);
  if (!runs.length) return toast("새로 고친 줄이 없어요");
  for (const g of runs) await redoRun(g, ...padSpan(g[0].start, g.at(-1).end, g));
}
$("btnAsr").onclick = () => redoStart("asr");
$("btnTrans").onclick = () => redoStart("tr");
$("btnAutoShot").onclick = () => redoStart("shot");
$("redoAll").onclick = () => { const m = REDO.mode; redoEnd(); clearSel(); m === "tr" ? translateRun() : m === "shot" ? autoShot() : redoChanged(); };
$("redoGo").onclick = () => {
  const span = redoSpan();
  if (REDO.mode === "asr") return span ? redoRange(span) : $("bulkRedo").click();
  const a = segs(), ks = span ? a.map((s, k) => k).filter((k) => !a[k].kind && a[k].end > span[0] && a[k].start < span[1]) : selList();
  redoEnd();
  clearSel();
  REDO.mode === "shot" ? autoShot(ks) : translateRun(ks);
};
// 고르기 모드에선 대본 줄을 누르면 재생 대신 고르기
$("lines").addEventListener("click", (e) => {
  const row = REDO.on && e.target.closest(".line:not(.draft)");
  if (!row || segs()[+row.dataset.i]?.kind) return;
  e.stopPropagation();
  REDO.range = null;  // 줄을 누르면 줄 고르기로
  toggleSel(+row.dataset.i, e.shiftKey);
}, true);
// 타임라인·화자 트랙에서 끈 구간 = 마우스가 실제로 지나간 시간 그대로 (줄 고르기는 푼다)
function selectTime(a, b) {
  REDO.range = (a < b ? [a, b] : [b, a]).map((t) => +Math.max(t, 0).toFixed(2));
  S.sel.clear();
  renderBulk();
}
const redoSpan = () => (REDO.range && REDO.range[1] - REDO.range[0] >= 0.2 ? REDO.range : null);

function clearSel() {
  if (!S.sel.size) return;
  S.sel.clear();
  renderBulk();
}
function renderBulk() {
  document.querySelectorAll(".line.sel").forEach((r) => r.classList.remove("sel"));
  for (const k of S.sel) document.querySelector(`.line[data-i="${k}"]`)?.classList.add("sel");
  $("bulkBar").hidden = !S.sel.size;
  $("bulkCnt").textContent = `${S.sel.size}줄 선택`;
  const span = redoSpan();
  $("redoGo").disabled = !S.sel.size && !span;
  const go = PICK[REDO.mode].go;
  $("redoGo").textContent = span ? `${go} (${fmt(span[0])} ~ ${fmt(span[1])})` : S.sel.size ? `${go} (${S.sel.size}줄)` : go;
  const ls = [...S.sel].map((k) => segs()[k]).filter((s) => s && !s.kind);
  const nEd = ls.filter(isEdited).length;
  const allEd = ls.length && nEd === ls.length;
  $("bulkRedo").textContent = allEd ? "시간 맞추기" : "다시 인식";
  $("bulkRedo").title = allEd ? "고친 대사는 그대로 두고, 소리에 맞춰 시작·끝 시간만 다시 잘라요"
    : nEd ? `안 고친 줄은 다시 인식하고, 고친 ${nEd}줄은 글을 그대로 두고 시간만 맞춰요`
    : "이 구간을 정확 모드로 다시 인식해요";
  if (ls.some((s) => s.fix?.start || s.fix?.end)) $("bulkRedo").title += " · 손으로 맞춘 시간(흰 손잡이)은 그대로 둬요";
}
const selList = () => [...S.sel].sort((a, b) => a - b);

$("bulkClear").onclick = clearSel;
$("bulkDel").onclick = () => deleteRows(selList());
$("bulkSpk").onclick = (e) => {
  const first = selList().find((k) => !segs()[k].kind);
  if (first === undefined) return toast("대사 줄을 골라 주세요");
  openSpkMenu(first, e.currentTarget);
};
// 같은 화자가 이어 말한 줄들을 한 줄로 (인식이 잘게 끊었을 때)
$("bulkMerge").onclick = () => {
  const ks = selList().filter((k) => !segs()[k].kind);
  if (ks.length < 2) return toast("두 줄 이상 골라 주세요");
  if (new Set(ks.map((k) => segs()[k].speaker)).size > 1) return toast("같은 화자 줄만 합칠 수 있어요");
  snap();
  const a = segs();
  const first = a[ks[0]];
  for (const k of ks.slice(1)) {
    mergeLine(first, a[k]);
    if (a[k].end >= first.end) { first.end = a[k].end; first.fix = { ...first.fix, end: a[k].fix?.end }; }
  }
  if (ks.some((k) => !a[k].ok)) delete first.ok;  // 배역 맞추기: 안 답한 줄이 섞이면 합친 줄도 다시 묻는다
  const drop = new Set(ks.slice(1));
  S.project.segments = a.filter((_, k) => !drop.has(k));
  rerenderAll();
  setDirty(true);
};

/* ── 검색 (Ctrl+F): 대사·지문·이름에서 찾아 칠하고, Enter로 그 줄로 간다 ── */
let hits = [], hitAt = -1;
function openFind() { $("findIn").focus(); $("findIn").select(); }
// 화면에 보이는 글자에서 찾는다 (그래야 칠한 곳과 센 곳이 맞다). renderLines가 다시 그릴 때마다 부른다
function markFind() {
  const q = $("findIn").value.trim().toLowerCase(), ranges = [];
  hits = [];
  document.querySelectorAll(".line.hit").forEach((r) => r.classList.remove("hit", "hit-now"));
  if (q) for (const row of document.querySelectorAll(".line:not(.draft)")) {
    const w = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let found = false;
    for (let n; (n = w.nextNode());) {
      if (n.parentElement.closest(".acts, .idx, .time")) continue;
      const t = n.data.toLowerCase();
      for (let k = t.indexOf(q); k >= 0; k = t.indexOf(q, k + q.length)) {
        const r = new Range();
        r.setStart(n, k); r.setEnd(n, k + q.length);
        ranges.push(r);
        found = true;
      }
    }
    if (found) { row.classList.add("hit"); hits.push(+row.dataset.i); }
  }
  if (window.Highlight) CSS.highlights.set("find", new Highlight(...ranges));
  if (hitAt >= hits.length) hitAt = -1;
  if (hitAt >= 0) document.querySelector(`.line[data-i="${hits[hitAt]}"]`)?.classList.add("hit-now");
  $("findCnt").textContent = !q ? "" : hits.length ? `${hitAt >= 0 ? hitAt + 1 : "-"}/${hits.length}` : "없음";
  for (const id of ["findPrev", "findNext", "findClose"]) $(id).hidden = !q;
}
// 다음·이전 찾은 줄로: 대본을 그 줄로 넘기고 재생 위치도 그 대사 처음으로
function goHit(d) {
  if (!hits.length) return;
  hitAt = hitAt < 0 ? (d > 0 ? 0 : hits.length - 1) : (hitAt + d + hits.length) % hits.length;
  const i = hits[hitAt];
  video.currentTime = segs()[i].start;
  S.loopIdx = i;
  S.userScrollAt = Date.now();
  markFind();
  document.querySelector(`.line[data-i="${i}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
}
function clearFind() { $("findIn").value = ""; hitAt = -1; markFind(); $("findIn").blur(); }
$("findIn").oninput = () => { hitAt = -1; markFind(); };
$("findIn").onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); goHit(e.shiftKey ? -1 : 1); }
  if (e.key === "ArrowUp") { e.preventDefault(); goHit(-1); }
  if (e.key === "Escape") { e.preventDefault(); clearFind(); }
};
$("findNext").onclick = (e) => { e.preventDefault(); goHit(1); };
$("findPrev").onclick = (e) => { e.preventDefault(); goHit(-1); };
$("findClose").onclick = (e) => { e.preventDefault(); clearFind(); };

/* ── 배역 나누기: 읽는 인원 구성(여러 개, 예: 2남 1녀 · 3남 1녀) → 구성마다 기호, 자동 배정 ──
   project.schemes = [{ style: "ㄱ"|"a"|"1", men, women, solo, assign: { 화자: 기호 } }]
   기호는 남자 먼저, 여자 다음 순서로 붙는다 (2남 1녀 ㄱ: 남 ㄱ·ㄴ, 여 ㄷ). 대본에는 모든 구성의 기호를 이어 "ㄱa)" 로 쓴다. */
const CODE_SETS = { "ㄱ": "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌ", a: "abcdefghijkl", 1: "123456789" };
const STYLES = ["ㄱ", "a", "1"];
const STYLE_NAMES = { "ㄱ": "ㄱ ㄴ ㄷ", a: "a) b) c)", 1: "1) 2) 3)" };
const readersOf = (sc) => [...Array(sc.men).fill("남"), ...Array(sc.women).fill("여")]
  .map((g, n) => ({ code: CODE_SETS[sc.style][n], gender: g }));
const codeLabel = (sc, code) => (sc.style === "ㄱ" ? code : code + ")");
const schemeName = (sc) => `${sc.men}남 ${sc.women}녀`;
const codesOf = (id) => (S.project.schemes || []).map((sc) => sc.assign?.[id]).filter(Boolean).join("");

// 예전 작업 파일(readers + cast[화자].reader 한 벌)을 구성 하나로 옮긴다
function migrateCast(p) {
  if (!p.schemes && p.readers?.length) {
    const men = p.readers.filter((r) => r.gender === "남").length;
    p.schemes = [{ style: "ㄱ", men, women: p.readers.length - men, solo: false,
      assign: Object.fromEntries(Object.entries(p.cast || {}).filter(([, c]) => c.reader).map(([k, c]) => [k, c.reader])) }];
  }
  for (const c of Object.values(p.cast || {})) delete c.reader;
  delete p.readers;
  p.schemes ??= [];
}

function lineCount(id) {
  return segs().filter((s) => !s.kind && s.speaker === id).length;
}
// 바로 주고받는 횟수 (3초 안에 화자가 바뀌면 한 번): 같은 사람이 양쪽을 읽지 않게
function exchanges() {
  const adj = {};
  let prev = null;
  for (const s of segs()) {
    if (s.kind) continue;
    if (prev && prev.speaker !== s.speaker && s.start - prev.end < 3) {
      const k = [prev.speaker, s.speaker].sort().join("|");
      adj[k] = (adj[k] || 0) + 1;
    }
    prev = s;
  }
  return (a, b) => adj[[a, b].sort().join("|")] || 0;
}

// 대사가 많은 인물부터: 성별이 맞는 사람 중 ① 주고받는 상대와 겹치지 않고 ② 지금까지 맡은 대사가 적은 사람에게.
// solo: 대사가 가장 많은 인물을 맡은 사람은 다른 배역을 안 맡는다 (같은 성별 읽는 사람이 둘 이상일 때)
function autoAssign(rs, ids, gender, count, solo = false, talk = () => 0) {
  const load = Object.fromEntries(rs.map((r) => [r.code, 0]));
  const out = {}, closed = new Set();
  [...ids].sort((a, b) => count(b) - count(a)).forEach((id, n) => {
    const open = rs.filter((r) => !closed.has(r.code));
    const same = open.filter((r) => r.gender === gender(id));
    const pool = same.length ? same : open.length ? open : rs;
    const clash = (r) => Object.keys(out).reduce((t, o) => t + (out[o] === r.code ? talk(id, o) : 0), 0);
    const best = pool.reduce((m, r) => {
      const d = clash(r) - clash(m);
      return d < 0 || (d === 0 && load[r.code] < load[m.code]) ? r : m;
    }, pool[0]);
    out[id] = best.code;
    load[best.code] += count(id);
    if (solo && n === 0 && rs.filter((r) => r.gender === best.gender).length > 1) closed.add(best.code);
  });
  return out;
}
function autoScheme(sc) {
  const ids = Object.keys(S.project.speakers).filter((k) => lineCount(k));
  sc.assign = autoAssign(readersOf(sc), ids, (k) => castOf(k).gender, lineCount, sc.solo, exchanges());
}

// 인원·기호 방식을 바꿀 때: 같은 성별의 몇 번째 사람이었는지로 기호를 옮긴다
function remapScheme(sc, change) {
  const before = readersOf(sc);
  const slot = (rs, code) => { const r = rs.find((x) => x.code === code); return r && [r.gender, rs.filter((x) => x.gender === r.gender).indexOf(r)]; };
  change(sc);
  const after = readersOf(sc);
  for (const [k, code] of Object.entries(sc.assign)) {
    const [g, n] = slot(before, code) || [];
    const r = after.filter((x) => x.gender === g)[n];
    if (r) sc.assign[k] = r.code; else delete sc.assign[k];
  }
}

let castDraft = null, castTab = 0;
// 배역 나누기: 위 알약 = 읽는 인원 구성, "몇 명이서 읽나요?" −/+ 를 바꾸면 바로 자동 배정, 사람마다 칸에 배역 카드 (끌어서 옮기기)
function openCast() {
  const p = S.project;
  castDraft = structuredClone(p.schemes || []);
  castTab = 0;
  $("castStyle").innerHTML = STYLES.map((st) => `<option value="${st}">${STYLE_NAMES[st]}</option>`).join("");
  $("castTitle").value = p.title || docName();
  renderCast();
  $("castDlg").hidden = false;
}
function renderCast() {
  const tabs = $("castTabs");
  tabs.textContent = "";
  castDraft.forEach((sc, n) => {
    const b = document.createElement("button");
    b.className = "cast-tab" + (n === castTab ? " on" : "");
    b.textContent = `${sc.men + sc.women}명 · 남${sc.men} 여${sc.women}`;
    b.onclick = () => { castTab = n; renderCast(); };
    tabs.append(b);
  });
  const add = document.createElement("button");
  add.className = "cast-tab add";
  add.textContent = castDraft.length ? "+ 다른 인원으로" : "+ 읽는 사람 정하기";
  add.onclick = () => {
    const style = STYLES.find((st) => !castDraft.some((sc) => sc.style === st)) || "ㄱ";
    const sc = { style, men: 2, women: 1, solo: false, assign: {} };
    autoScheme(sc);
    castDraft.push(sc);
    castTab = castDraft.length - 1;
    renderCast();
  };
  tabs.append(add);
  const sc = castDraft[castTab];
  $("castBody").hidden = $("castDel").hidden = $("castStyleBox").hidden = !sc;
  if (!sc) return;
  $("castStyle").value = sc.style;
  renderCastCols();
}
// 사람마다 칸 (+ 안 정함): 맡은 배역 카드 · 대사 양 막대 · 바로 주고받는 두 배역을 같은 사람이 맡으면 경고
function renderCastCols() {
  const sc = castDraft[castTab], rs = readersOf(sc), talk = exchanges();
  $("castMenN").textContent = sc.men;
  $("castWomenN").textContent = sc.women;
  const ids = Object.keys(S.project.speakers).filter((k) => lineCount(k)).sort((a, b) => lineCount(b) - lineCount(a));
  const mine = (r) => ids.filter((k) => (r ? sc.assign[k] === r.code : !rs.some((x) => x.code === sc.assign[k])));
  const sum = (ks) => ks.reduce((t, k) => t + lineCount(k), 0);
  const max = Math.max(1, ...rs.map((r) => sum(mine(r))));
  const box = $("castCols");
  box.textContent = "";
  for (const r of [...rs, null]) {
    const who = mine(r), col = document.createElement("div");
    col.className = "cast-col" + (r ? "" : " none");
    col.innerHTML = `<div class="cc-head"><b></b><span class="g"></span><span class="n"></span></div>`;
    col.querySelector("b").textContent = r ? codeLabel(sc, r.code) : "안 정함";
    col.querySelector(".g").textContent = r ? r.gender : "";
    col.querySelector(".n").textContent = `${sum(who)}줄`;
    if (r) {
      const bar = document.createElement("div");
      bar.className = "cc-load";
      bar.innerHTML = `<i style="width:${Math.round((sum(who) / max) * 100)}%"></i>`;
      col.append(bar);
    }
    for (const id of who) {
      const c = document.createElement("div");
      c.className = "cc-card";
      c.draggable = true;
      c.style.setProperty("--c", color(id));
      c.title = "끌어서 다른 사람에게";
      c.innerHTML = `<span class="nm"></span><span class="g"></span><em></em>`;
      c.querySelector(".nm").textContent = spkName(id);
      c.querySelector(".g").textContent = castOf(id).gender || "";
      c.querySelector("em").textContent = lineCount(id);
      c.ondragstart = (e) => { e.dataTransfer.setData("text/cast", id); c.classList.add("lift"); };
      c.ondragend = () => c.classList.remove("lift");
      col.append(c);
    }
    if (!r && !who.length) col.insertAdjacentHTML("beforeend", `<div class="cc-empty">카드를 여기로 끌면 빼기</div>`);
    const clash = r && who.flatMap((a, i) => who.slice(i + 1).filter((b) => talk(a, b)).map((b) => [a, b]))[0];
    if (clash) {
      const w = document.createElement("div");
      w.className = "cc-warn";
      w.textContent = `${spkName(clash[0])} · ${spkName(clash[1])}가 바로 주고받아요`;
      col.append(w);
    }
    col.ondragover = (e) => { if (e.dataTransfer.types.includes("text/cast")) { e.preventDefault(); col.classList.add("over"); } };
    col.ondragleave = () => col.classList.remove("over");
    col.ondrop = (e) => {
      const id = e.dataTransfer.getData("text/cast");
      if (!id) return;
      if (r) sc.assign[id] = r.code; else delete sc.assign[id];
      renderCastCols();
    };
    box.append(col);
  }
}

$("btnCast").onclick = openCast;
$("castClose").onclick = () => ($("castDlg").hidden = true);
// 남 · 여 −/+ : 같은 성별의 몇 번째 사람이었는지로 기호를 옮기고 바로 다시 나눈다
$("castQ").onclick = (e) => {
  const b = e.target.closest("button[data-d]");
  if (!b) return;
  const sc = castDraft[castTab], g = b.closest("[data-g]").dataset.g;
  const v = Math.max(0, Math.min(6, sc[g] + +b.dataset.d));
  if (v === sc[g] || sc.men + sc.women - sc[g] + v > CODE_SETS[sc.style].length) return;
  remapScheme(sc, (x) => { x[g] = v; });
  if (sc.men + sc.women) autoScheme(sc);
  renderCast();
};
$("castStyle").onchange = () => {
  if (castDraft.some((sc, n) => n !== castTab && sc.style === $("castStyle").value)) {
    $("castStyle").value = castDraft[castTab].style;
    return toast("다른 구성이 이미 쓰는 기호예요. 구성마다 기호가 달라야 대본에서 구분돼요");
  }
  remapScheme(castDraft[castTab], (sc) => { sc.style = $("castStyle").value; });
  renderCast();
};
$("castDel").onclick = () => {
  castDraft.splice(castTab, 1);
  castTab = Math.max(0, castTab - 1);
  renderCast();
};
$("castOk").onclick = () => {
  snap();
  const p = S.project;
  p.title = $("castTitle").value.trim() || docName();
  p.schemes = castDraft;
  $("castDlg").hidden = true;
  setDirty(true);
  renderSpeakers();
  renderLines();
};
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("castDlg").hidden = true; });

/* ── 대본 만들기 전에 고른 읽는 인원 구성 → 대본이 나오면 바로 자동 배정 (newdlg.js 에서 넘겨준다) ── */
function applyNewSchemes(list) {
  const p = S.project;
  if (!list?.length || p.schemes?.length) return false;
  p.schemes = list.map((x) => {
    const sc = { style: x.style, men: x.men, women: x.women, solo: !!x.solo, assign: {} };
    autoScheme(sc);
    return sc;
  });
  renderSpeakers();
  return true;
}

// 자체 점검: 자동 배정이 성별을 맞추고 양을 나누는지, 주인공 혼자 맡기, 주고받는 배역 떼어 놓기
(() => {
  const rs = [{ code: "ㄱ", gender: "남" }, { code: "ㄴ", gender: "남" }, { code: "ㄷ", gender: "여" }];
  const cnt = { A: 50, B: 30, C: 25, D: 10, E: 5, F: 8 };
  const g = { A: "남", B: "남", C: "여", D: "남", E: "여", F: "남" };
  const ids = ["A", "B", "C", "D", "E"];
  let r = autoAssign(rs, ids, (k) => g[k], (k) => cnt[k]);
  console.assert(r.A === "ㄱ" && r.B === "ㄴ" && r.C === "ㄷ" && r.D === "ㄴ" && r.E === "ㄷ", "autoAssign", r);
  const rs4 = readersOf({ style: "a", men: 3, women: 1 });
  console.assert(rs4.map((x) => x.code + x.gender).join() === "a남,b남,c남,d여", "readersOf", rs4);
  r = autoAssign(rs4, ["A", "B", "C", "D", "F"], (k) => g[k], (k) => cnt[k], true);
  console.assert(r.A === "a" && !["B", "D", "F"].some((k) => r[k] === "a") && r.C === "d", "solo", r);
  r = autoAssign(rs, ["A", "B", "D"], (k) => g[k], (k) => cnt[k], false, (x, y) => ([x, y].sort().join() === "B,D" ? 5 : 0));
  console.assert(r.D === "ㄱ", "talk", r);
  const sc = { style: "ㄱ", men: 2, women: 1, assign: { A: "ㄱ", C: "ㄷ" } };
  remapScheme(sc, (x) => { x.men = 3; });
  console.assert(sc.assign.A === "ㄱ" && sc.assign.C === "ㄹ", "remap", sc.assign);
})();

/* ── 오래 걸리는 작업: 작업 화면 위에 흐린 막 + 진행률 ── */
async function withProgress(title, stage, job) {
  $("pcFile").textContent = title;
  onProgress(stage, 0);
  // 짧게 끝나면 진행창 없이: 처음엔 투명한 막으로 입력만 막고 커서만 바꾸다가, 0.8초 넘으면 보여 준다
  $("overlay").classList.add("soft", "wait");
  $("overlay").hidden = false;
  const show = setTimeout(() => $("overlay").classList.remove("wait"), 800);
  try {
    return await job();
  } finally {
    clearTimeout(show);
    $("overlay").hidden = true;
    $("overlay").classList.remove("soft", "wait");
    setTimeout(recoverNow, 1500);  // 큰 작업 결과가 들어간 뒤 복구 사본 한 번
  }
}

/* ── 번역 (app/core/translate.py): 원문은 orig 에 남기고 text 를 한국어로.
   고른 줄이 있으면 그 줄을 (번역한 줄도 원문에서 다시), 없으면 번역이 없거나 낡은 줄만 (needTr). 손으로 고친 번역(trEd)을 덮을 땐 묻는다 ── */
async function translateRun(only, quiet) {  // only: 이 줄들만 ('다시 번역' 버튼, 다시 인식 뒤), quiet: 손 고친 줄은 묻지 않고 건너뜀
  const lang = S.project.language || "ko";
  if (lang === "ko") return toast("이미 한국어 대본이에요");
  const a = segs();
  let ks = (Array.isArray(only) ? only : S.sel.size ? selList() : a.map((_, k) => k).filter((k) => needTr(a[k])))
    .filter((k) => !a[k].kind && srcOf(a[k]).trim());
  if (quiet) ks = ks.filter((k) => !a[k].trEd);
  if (!ks.length) return quiet || toast(S.sel.size ? "고른 줄에 대사가 없어요" : "번역할 대사가 없어요 (모두 번역했어요)");
  const hand = ks.filter((k) => a[k].trEd).length;  // 손으로 고친 한국어를 새 번역으로 덮는다
  if (hand && !(await ask(`손으로 고친 번역 ${hand}줄도 새로 번역할까요?`,
    { text: "고친 한국어가 새 번역으로 바뀌어요. Ctrl+Z로 되돌릴 수 있어요.", ok: "새로 번역", danger: true }))) return;
  const st = await api.translate_ready();
  if (!st.ready && !(await ask("번역 모델을 받을까요?", { text: `처음 한 번만 ${st.size}를 받아요. 받은 뒤에는 인터넷 없이 번역해요.`, ok: "받고 번역" }))) return;
  const src = ks.map((k) => srcOf(a[k]));
  const r = await withProgress(`대사 ${ks.length}줄`, "번역 중", () => api.translate(src, lang));
  if (r.error) return toast(r.error, true);
  snap();
  ks.forEach((k, j) => applyTr(a[k], src[j], r.texts[j]));
  if (!localStorage.getItem("origView")) localStorage.setItem("origView", "both");  // 처음엔 원문을 같이 보여 준다
  rerenderAll();
  setDirty(true);
  toast(`${ks.length}줄을 번역했어요 · 보기는 [번역문 | 원문 | 같이] · Ctrl+Z로 되돌리기`);
}
// 번역을 버리고 원문으로 (고른 줄, 없으면 모두). 원문을 고친 뒤 다시 번역할 때
async function revertOrig() {
  const a = segs(), ks = (S.sel.size ? selList() : a.map((_, k) => k)).filter((k) => a[k].orig != null);
  if (!ks.length) return toast("번역한 줄이 없어요");
  if (!(await ask(`${S.sel.size ? "고른 " : ""}${ks.length}줄의 번역을 지우고 원문으로 되돌릴까요?`,
    { text: "한국어 번역(손으로 고친 것도)이 없어져요. Ctrl+Z로 되돌릴 수 있어요.", ok: "되돌리기", danger: true }))) return;
  snap();
  for (const k of ks) { if (a[k].orig) a[k].text = a[k].orig; delete a[k].orig; delete a[k].stale; delete a[k].trEd; }
  rerenderAll();
  setDirty(true);
  toast(`${ks.length}줄을 원문으로 되돌렸어요 · Ctrl+Z로 되돌리기`);
}
// 번역한 줄 보기 [번역문 | 원문 | 같이] (tr / orig / both). 번역 전엔 숨김 (원문만 보인다)
function setOrigView(v) { localStorage.setItem("origView", v); renderOrigBtns(); }
function renderOrigBtns() {
  const has = segs().some((s) => s.orig != null), v = has ? localStorage.getItem("origView") || "both" : "tr";
  $("viewLangs").hidden = !has;
  for (const b of $("viewLangs").children) b.classList.toggle("on", b.dataset.v === v);
  const panel = $("viewLangs").closest(".panel");
  panel.classList.toggle("show-orig", v === "both");
  panel.classList.toggle("orig-only", v === "orig");
  $("btnTrans").hidden = (S.project.language || "ko") === "ko";
}
$("viewLangs").onclick = (e) => { const b = e.target.closest("button"); if (b) { setOrigView(b.dataset.v); b.blur(); } };

// 고른 줄 다시 인식. 원칙: 사람이 한 것은 절대 덮어쓰지 않는다.
//  - 고친 글: 글은 그대로, 소리에서 그 글이 나오는 곳을 찾아 시간만 맞춘다
//  - 손으로 맞춘 시간(fix): 그 끝은 그대로. 글을 안 고쳤으면 그 시간 안의 말소리로 글만 새로
//  - 나머지 줄: 새로 인식한 줄로 바꾼다 (남는 줄이 차지한 말소리는 빼고, 화자는 원래 시간으로 가장 많이 겹친 줄을 따른다)
$("bulkRedo").onclick = () => {
  redoEnd();
  const ks = selList().filter((k) => !segs()[k].kind);
  if (!ks.length) return toast("대사 줄을 골라 주세요");
  const old = ks.map((k) => segs()[k]);
  redoRun(old, ...padSpan(Math.min(...old.map((s) => s.start)), Math.max(...old.map((s) => s.end)), old));
};
// 대본에서 고른 줄은 시작·끝이 딱 붙어 인식이 약하다. 앞뒤로 여유를 주되 이웃 대사·영상 경계는 넘지 않는다
// shortcut: 여유 0.4초 고정, 더 세밀히 필요하면 설정으로
const REDO_PAD = 0.4;
function padSpan(start, end, group) {
  const a = segs().filter((s) => !s.kind && !group.includes(s));
  const prev = Math.max(0, ...a.filter((s) => s.end <= start + 0.01).map((s) => s.end));
  const next = Math.min(tlDur() || end + REDO_PAD, ...a.filter((s) => s.start >= end - 0.01).map((s) => s.start));
  return [Math.min(start, Math.max(start - REDO_PAD, prev)), Math.max(end, Math.min(end + REDO_PAD, next))];
}
// 끈 구간 그대로 다시 인식 (줄 단위로 넓히지 않는다): 구간에 절반 넘게 든 줄은 위와 같이 다시 인식,
// 조금만 걸친 줄은 구간 밖으로 잘라 내고 남는 게 0.2초도 안 되면 지운다
function redoRange([t0, t1]) {
  redoEnd();
  const hit = segs().filter((s) => !s.kind && s.end > t0 && s.start < t1);
  const inside = hit.filter((s) => Math.min(s.end, t1) - Math.max(s.start, t0) >= (s.end - s.start) / 2);
  redoRun(inside, t0, t1, hit.filter((s) => !inside.includes(s)));
}
async function redoRun(old, start, end, edge = []) {
  const lines = old.map((s) => ({ text: srcOf(s), edited: keepText(s), start: s.start, end: s.end, fix: s.fix || {} }));
  const nEd = lines.filter((l) => l.edited).length, translated = segs().some((s) => s.orig != null);
  const r = await withProgress(`${fmt(start)} ~ ${fmt(end)}`, old.length && nEd === old.length ? "고친 대사에 맞춰 시간 맞추는 중" : "다시 인식 중",
    () => api.redo(S.project.media_path, start, end, lines, S.project.language || "ko"));
  if (r.error) return toast(r.error, true);
  const plain = old.filter((_, k) => !r.times[k]);
  if (plain.length === old.length && !r.fresh.length && !edge.length) return toast("이 구간에서 대사를 찾지 못했어요");
  snap();
  // 화자 고르기는 원래 시간으로 (걸친 줄도 후보). 아무 줄도 없던 곳이면 바로 앞 대사의 화자
  const orig = [...old, ...edge].map((s) => ({ start: s.start, end: s.end, speaker: s.speaker, dir: s.dir }));
  if (!orig.length) orig.push({ start, end, speaker: segs().findLast((s) => !s.kind && s.start < start)?.speaker ?? spkIds()[0] });
  let retext = 0;
  old.forEach((s, k) => {
    if (r.times[k]) { [s.start, s.end] = r.times[k]; s.al = srcOf(s); }  // 이 글로 시간을 맞췄다 (전체 다시 인식 때 건너뜀)
    if (r.texts[k] != null) { applyRecog(s, r.texts[k]); retext++; }
  });
  const drop = new Set(plain);
  for (const s of edge) {  // shortcut: 구간을 통째로 품은 줄은 앞쪽만 남긴다. 많으면 둘로 나누기로
    if (s.start < start) s.end = start; else s.start = end;
    if (s.end - s.start < 0.2) drop.add(s);
  }
  let fresh = [];
  if (r.fresh.length) {
    const overlap = (a, b) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
    const gap = (a, b) => Math.abs((a.start + a.end) / 2 - (b.start + b.end) / 2);
    let id = Math.max(-1, ...segs().map((s) => s.id)) + 1;
    fresh = r.fresh.map((n) => {
      const best = orig.reduce((m, o) => (overlap(n, o) > overlap(n, m) || (!overlap(n, m) && gap(n, o) < gap(n, m)) ? o : m), orig[0]);
      return { id: id++, start: n.start, end: n.end, speaker: best.speaker, text: n.text, ...(best.dir ? { dir: best.dir } : {}),
               ...(translated ? { orig: n.text, stale: true } : {}) };  // 번역한 대본이면 새 줄도 원문 칸에 (아래에서 번역)
    });
    const a = segs();
    let at = plain.length ? a.indexOf(plain[0]) : a.findIndex((s) => !s.kind && s.start >= start);
    if (at < 0) at = a.length;
    else if (!plain.length) while (a[at - 1]?.kind) at--;  // 다음 대사 앞의 장면·효과 줄보다 앞에
    S.project.segments = [...a.slice(0, at), ...fresh, ...a.slice(at)];
  }
  S.project.segments = segs().filter((s) => !drop.has(s));
  sortSegs();
  rerenderAll();
  setDirty(true);
  const msg = [];
  if (plain.length || fresh.length) msg.push(`${plain.length}줄을 다시 인식해서 ${fresh.length}줄로`);
  if (edge.length) msg.push(`걸친 ${edge.length}줄은 구간 밖으로 잘라 냄`);
  if (nEd) msg.push(`고친 ${nEd}줄은 글 그대로`);
  if (old.some((s) => s.fix?.start || s.fix?.end)) msg.push(`손으로 맞춘 시간은 그대로${retext ? ` (${retext}줄은 글만 새로)` : ""}`);
  toast(msg.join(" · ") + " · Ctrl+Z로 되돌리기");
  // 번역한 대본: 원문이 바뀐 줄·새 줄을 바로 번역 (손으로 고친 번역은 건너뛰고 '다시 번역' 표시로 남긴다)
  const a = segs(), tr = [...old, ...fresh].map((s) => a.indexOf(s)).filter((k) => k >= 0 && a[k].stale);
  if (translated && tr.length) await translateRun(tr, true);
}

// 자체 점검: 시작을 앞으로 옮긴 줄이 앞줄 앞으로 가고, 장면 줄은 따라간다
(() => {
  const keep = S.project;
  S.project = { segments: [
    { kind: "scene", start: 0, end: 0 }, { id: "a", start: 0, end: 2 },
    { kind: "effect", start: 5, end: 5 }, { id: "b", start: 1, end: 6 }, { kind: "scene", start: 9, end: 9 }, { id: "c", start: 7, end: 8 }] };
  sortSegs();
  const order = S.project.segments.map((s) => s.id || s.kind).join(",");
  console.assert(order === "scene,a,b,effect,scene,c", "sortSegs", order);  // 효과는 자기 시간(5)대로, 장면은 c 에 붙어서
  console.assert(S.project.segments[3].start === 5 && S.project.segments[4].start === 7, "sortSegs kind time");
  S.project = keep;
})();

/* ── 화자 더하기 · 지우기 · 다시 나누기 (배역 칸) ── */
// 배역 칸은 화면 아래쪽이라, 아래 자리가 모자라면 단추 위로 띄운다
function placeMenu(menu, anchor) {
  menu.hidden = false;
  const r = anchor.getBoundingClientRect(), h = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + "px";
  menu.style.top = Math.max(8, r.bottom + 4 + h > innerHeight - 8 ? r.top - h - 4 : r.bottom + 4) + "px";
}
function newSpeaker(gender) {
  const ids = Object.keys(S.project.speakers);
  const id = `SPEAKER_${Math.max(-1, ...ids.map(spkNum)) + 1}`;
  let k = ids.length + 1;
  const names = new Set(Object.values(S.project.speakers));
  while (names.has(`화자${k}`)) k++;
  S.project.speakers[id] = `화자${k}`;
  if (gender) castOf(id).gender = gender;
  return id;
}
// 새 화자: 바로 만들지 않고 이름·성별 칸을 띄운다 (넣기 탭이면 넣기 버튼 밑, 아니면 배역 칸 맨 위)
function spkAdd() {
  if (!S.project) return;
  closeCard();
  $("spkNew")?.remove();
  const box = document.createElement("div"), names = new Set(Object.values(S.project.speakers));
  let k = Object.keys(S.project.speakers).length + 1, gender = "";
  while (names.has(`화자${k}`)) k++;
  box.id = "spkNew";
  box.className = "card";
  box.innerHTML = `<div class="cd-head"><span class="cd-title">새 화자</span><input class="cd-main" spellcheck="false"><span class="chips cd-gender"></span></div>
    <div class="cd-foot"><span class="grow"></span><button type="button">취소</button><button type="button" class="ok">만들기</button></div>`;
  const inp = box.querySelector("input"), gbox = box.querySelector(".cd-gender"), [no, ok] = box.querySelectorAll(".cd-foot button");
  inp.value = `화자${k}`;
  inp.placeholder = "이름 · Enter";
  const drawG = () => {
    gbox.textContent = "";
    for (const g of ["남", "여"]) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = g;
      b.className = gender === g ? "on" : "";
      b.onclick = () => { gender = gender === g ? "" : g; drawG(); inp.focus(); };
      gbox.append(b);
    }
  };
  drawG();
  const done = () => {
    snap();
    const id = newSpeaker(gender);
    if (inp.value.trim()) S.project.speakers[id] = inp.value.trim();
    close();
    setDirty(true);
    renderSpeakers();
    toast(`${spkName(id)}을(를) 만들었어요 · 배역 칸에서 끌어 놓거나 줄의 화자 칸에서 골라요`);
  };
  const close = () => box.remove();
  no.onclick = close;
  ok.onclick = done;
  inp.onkeydown = (e) => {
    e.stopPropagation();  // 입력 중 단축키가 먹지 않게
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter") done();
    if (e.key === "Escape") close();
  };
  if (TK.view === "tools") $("tools").append(box); else $("spkList").prepend(box);
  inp.select();
  box.scrollIntoView({ block: "nearest" });
}

// 화자 순서 = 번호(숫자키) 순서: 대사 많은 순, 같으면 먼저 생긴 순
function spkIds() {
  const n = {};
  for (const s of segs()) if (!s.kind) n[s.speaker] = (n[s.speaker] || 0) + 1;
  return Object.keys(S.project.speakers).sort((a, b) => (n[b] || 0) - (n[a] || 0) || spkNum(a) - spkNum(b));  // 언제나 (배역 맞추기 중에도)
}

// 속 번호(SPEAKER_n)를 대사 많은 순으로 0, 1, 2… 다시 매긴다. 색 · 내보내기 배역 순서가 이 번호를 따른다.
// 이름이 "화자N" 그대로면 새 번호로. 바뀐 게 있으면 true
function renumberSpeakers() {
  const p = S.project, ids = Object.keys(p.speakers);
  const n = {};
  for (const s of segs()) if (!s.kind) n[s.speaker] = (n[s.speaker] || 0) + 1;
  ids.sort((a, b) => (n[b] || 0) - (n[a] || 0) || spkNum(a) - spkNum(b));
  const to = Object.fromEntries(ids.map((id, k) => [id, `SPEAKER_${k}`]));
  if (ids.every((id) => to[id] === id)) return false;
  snap();
  const m = (id) => to[id] ?? id, keys = (o) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [m(k), v]));
  for (const s of segs()) if (s.speaker != null) s.speaker = m(s.speaker);
  p.speakers = Object.fromEntries(ids.map((id, k) => [to[id], /^화자\d+$/.test(p.speakers[id] || "") ? `화자${k + 1}` : p.speakers[id]]));
  if (p.cast) p.cast = keys(p.cast);
  if (p.me) p.me = p.me.map(m);
  if (p.order) p.order = p.order.map(m);
  // 배역 맞추기 묶음 → 인물: 없어진 묶음은 새 번호와 겹칠 수 있어 뺀다
  if (p.wiz) p.wiz = Object.fromEntries(Object.entries(p.wiz).filter(([k]) => k in to).map(([k, v]) => [m(k), m(v)]));
  for (const sc of p.schemes || []) if (sc.assign) sc.assign = keys(sc.assign);
  S.selSpk = S.selSpk && m(S.selSpk);
  S.only = null;
  setDirty(true);
  rerenderAll();
  spkOnly();
  return true;
}

// id 화자를 to 에게 합친다 (줄을 넘기고 id 는 지운다). to 가 없으면 줄 없는 화자 지우기
function mergeSpeaker(id, to) {
  const mine = segs().filter((s) => !s.kind && s.speaker === id);
  if (mine.length && !to) return;
  snap();
  for (const s of mine) s.speaker = to;
  delete S.project.speakers[id];
  delete S.project.cast?.[id];
  if (S.project.me) S.project.me = S.project.me.filter((x) => x !== id);
  $("spkMenu").hidden = true;
  rerenderAll();
  setDirty(true);
  toast(mine.length ? `${mine.length}줄을 ${spkName(to)}에게 합쳤어요 · Ctrl+Z로 되돌리기` : "지웠어요");
}

// 화자 카드의 "N줄 ▾": 이 화자만 듣기 · 둘로 나누기 · 다른 화자에 합치기 · 지우기
function speakerMenu(id, anchor) {
  const n = segs().filter((s) => !s.kind && s.speaker === id).length;
  const menu = $("spkMenu");
  menu.textContent = "";
  const item = (label, fn, cls) => {
    const b = document.createElement("button");
    b.textContent = label;
    if (cls) b.className = cls;
    b.onclick = () => { menu.hidden = true; fn(); };
    menu.append(b);
    return b;
  };
  const note = (t) => {
    const h = document.createElement("div");
    h.className = "menu-note";
    h.textContent = t;
    menu.append(h);
  };
  if (n) {
    item("▶ 이 화자만 이어 듣기", () => playOnly(id));
  }
  if (n >= 2) {
    menu.append(document.createElement("hr"));
    note("목소리로 다시 나누기 (두 사람이 섞였을 때)");
    const grid = document.createElement("div");
    grid.className = "menu-grid";
    for (const k of [2, 3, 4]) {
      if (k > n) break;
      const b = document.createElement("button");
      b.textContent = `${k}명으로`;
      b.onclick = () => { menu.hidden = true; rediarize(k, id); };
      grid.append(b);
    }
    menu.append(grid);
  }
  const others = spkIds().filter((x) => x !== id);
  if (n && others.length) {
    menu.append(document.createElement("hr"));
    note("다른 화자에 합치기");
    for (const o of others) {
      const b = document.createElement("button");
      const chip = document.createElement("span");
      chip.className = "chip";
      setChip(chip, o);
      b.append(chip);
      b.onclick = () => mergeSpeaker(id, o);
      menu.append(b);
    }
  }
  menu.append(document.createElement("hr"));
  item(n ? `이 화자 지우기 (대사 ${n}줄도)` : "이 화자 지우기", () => deleteSpeaker(id), "danger");
  placeMenu(menu, anchor);
}

// 숫자키 1~9: 지금 줄(고른 줄이 있으면 그 줄들)을 배역 칸 n번째 화자로, 0 은 새 화자로
function speakerKey(n) {
  const ks = (S.sel.size ? selList() : S.active >= 0 ? [S.active] : []).filter((k) => !segs()[k].kind);
  if (!ks.length) return toast("화자를 바꿀 대사 줄을 골라 주세요");
  const ids = spkIds();
  if (n > ids.length) return toast(`${n}번 화자가 없어요 · 0 은 새 화자`);
  snap();
  const id = n ? ids[n - 1] : newSpeaker();
  const wasUnsure = ks.some((k) => segs()[k].unsure);
  for (const k of ks) setSpeaker(segs()[k], id);  // 같은 번호를 눌러도 "?" 는 확인한 것으로 (손댄 줄로)
  rerenderAll();
  setDirty(true);
  toast(`${ks.length > 1 ? ks.length + "줄을 " : ""}${spkName(id)}(으)로`);
  if (S.selSpk && !S.sel.size) spkStep(1);  // 화자를 골라 하나씩 확인 중이면 그 화자 다음 줄로
  else if (wasUnsure && TK.on) nextUnsure();  // 화자 트랙에서 ? 줄을 처리 중이면 다음 ? 줄로
}

// 그 화자 줄만 이어서 재생 (tick 이 줄 끝에서 다음 같은 화자 줄로 건너뛴다). 다른 줄을 누르면 풀린다
function playOnly(id) {
  const t = video.currentTime;
  const ks = segs().map((s, k) => k).filter((k) => !segs()[k].kind && segs()[k].speaker === id);
  if (!ks.length) return;
  const k = ks.find((k) => segs()[k].end > t + 0.05) ?? ks[0];
  playLine(k);
  S.only = { id, k };
  toast(`${spkName(id)} 줄만 이어서 들어요 · 멈추려면 Space`);
}
function nextOnly(t) {
  const o = S.only, s = segs()[o.k];
  if (!s || s.speaker !== o.id || t < s.end) return null;
  const k = segs().findIndex((x, j) => j > o.k && !x.kind && x.speaker === o.id);
  if (k < 0) { S.only = null; return -1; }
  o.k = k;
  return k;
}

/* 다시 나눈 묶음 → 화자: 줄이 가장 많이 겹치는 원래 화자 이름·배역을 이어받는다 (한 화자는 한 묶음에만).
   old: 줄마다 원래 화자, labels: 줄마다 새 묶음 번호. returns {묶음: 원래 화자 또는 undefined} */
function mapClusters(old, labels) {
  const pairs = {};
  labels.forEach((l, k) => { const key = l + "\u0000" + old[k]; pairs[key] = (pairs[key] || 0) + 1; });
  const out = {}, used = new Set();
  for (const [key] of Object.entries(pairs).sort((a, b) => b[1] - a[1])) {
    const [l, o] = key.split("\u0000");
    if (l in out || used.has(o)) continue;
    out[l] = o;
    used.add(o);
  }
  return out;
}
{
  const m = mapClusters(["A", "A", "B", "B", "B"], [1, 1, 0, 0, 2]);
  console.assert(m[1] === "A" && m[0] === "B" && m[2] === undefined, "mapClusters", m);
}


// 고친 글은 그대로 두고, 목소리로 화자만 다시 나눈다 (Ctrl+Z로 되돌리기)

// 그 화자의 줄만 다시 나눈다 (가장 큰 묶음이 그 화자로 남고 나머지는 새 화자).
// 배역 맞추기로 확인한 줄(✓)은 사람이 답한 것이라 건드리지 않는다. (전체 다시 나누기는 그 답을 덮어써서 뺐다)
async function rediarize(count, only) {
  const ds = segs().filter((s) => !s.kind && s.speaker === only && !s.ok);
  if (ds.length < count) return toast(`확인 안 한 줄이 ${ds.length}줄뿐이라 나눌 수 없어요 (✓ 줄은 그대로 둬요)`);
  const r = await withProgress(baseName(S.project.media_path), "화자 구분 중",
    () => api.rediarize(S.project.media_path, ds.map((s) => [s.start, s.end]), count));
  if (r.error) return toast(r.error, true);
  snap();
  const map = mapClusters(ds.map((s) => s.speaker), r.labels.map(String));
  for (const l of new Set(r.labels.map(String))) map[l] ??= newSpeaker(r.genders[l]);
  let moved = 0;
  ds.forEach((s, k) => {
    const to = map[r.labels[k]];
    if (s.speaker !== to) moved++;
    s.speaker = to;
    if (r.unsure?.[k]) s.unsure = true; else delete s.unsure;
  });
  rerenderAll();
  setDirty(true);
  toast(`${spkName(only)}을(를) ${new Set(r.labels).size}명으로 나눴어요 · ${moved}줄이 새 화자로` + (segs().some((s) => s.ok && s.speaker === only) ? " · ✓ 줄은 그대로" : "") + " · Ctrl+Z로 되돌리기");
}

// 이름 붙인 목소리로 화자 다시 나누기 (배역 칸 ⋯ 더보기): 사람이 정한 줄(s.ok: 손으로 바꾼 줄 · 배역 맞추기 ✓)을
// 견본으로 화자마다 목소리를 잡고, 나머지 줄을 가장 닮은 화자로 옮긴다. 사람이 정한 줄은 그대로
const namedSpeakers = () => spkIds().filter((id) => !/^화자\d+$/.test(spkName(id)) && segs().some((s) => !s.kind && s.speaker === id));
async function respeak() {
  const ds = segs().filter((s) => !s.kind);
  const r = await withProgress(baseName(S.project.media_path), "목소리 비교 중",
    () => api.respeak(S.project.media_path, ds.map((s) => [s.start, s.end]), ds.map((s) => s.speaker), ds.map((s) => !!s.ok)));
  if (r.error) return toast(r.error, true);
  const moved = ds.filter((s, k) => r.speakers[k] !== s.speaker).length;
  if (!moved) return toast("바뀔 줄이 없어요 · 지금 화자가 목소리와 잘 맞아요");
  const kept = ds.filter((s) => s.ok).length;
  if (!(await ask(`${moved}줄의 화자가 바뀌어요`, { text: `목소리가 더 닮은 화자로 옮겨요.${kept ? ` 손으로 정한 ${kept}줄은 그대로 둬요.` : ""} Ctrl+Z로 되돌릴 수 있어요.`, ok: "바꾸기" }))) return;
  snap();
  ds.forEach((s, k) => {
    if (s.ok) return;
    s.speaker = r.speakers[k];
    if (r.unsure[k]) s.unsure = true; else delete s.unsure;
  });
  rerenderAll();
  setDirty(true);
  toast(`${moved}줄의 화자를 바꿨어요 · 애매한 줄은 ? 로 표시 · Ctrl+Z로 되돌리기`);
}

/* ── "?" 애매한 줄: 개수 표시, 누르면 다음 "?" 줄로 가서 한 번 들려준다 ── */
const unsureList = () => segs().map((s, k) => (s.unsure && !s.kind ? k : -1)).filter((k) => k >= 0);
function renderUnsure() {
  const n = unsureList().length;
  $("btnUnsure").hidden = !n;
  $("btnUnsure").textContent = `? ${n}줄`;
}
$("btnUnsure").onclick = () => {
  const ks = unsureList();
  if (!ks.length) return;
  const k = ks.find((k) => k > S.active) ?? ks[0];
  clearSel();
  playOnce(k);
};
