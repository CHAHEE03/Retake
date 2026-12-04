"use strict";
/* 화자 트랙: 배역 칸의 "화자 트랙" 탭. 화자마다 한 줄씩 대사 조각을 그린다 (ElevenLabs 더빙 스튜디오 방식).
   - 위 고정: ? (화자가 애매한 줄) / 아래 스크롤: 주연 · 단역(가장 많은 화자의 30% 이하 묶음, 펼치기) · 새 화자
   - 가로 시간은 영상 아래 타임라인("전체")과 똑같이 맞춘다 (TL.left, TL.view 공유)
   - 조각 누르기: 선택 + 화자 목록 / 끌기: 다른 트랙에 놓으면 그 화자로 (고른 줄 전부) / 더블클릭: 재생
   - 전체 타임라인 블록도 위아래로 끌면 여기 트랙에 놓을 수 있다 (timeline.js 가 tkStartDrag 를 부른다)
   - 트랙 머리: 번호를 끌어 다른 트랙 머리에 놓으면 합치기, 🔊 가장 긴 줄 듣기, N줄 ▾ 화자 메뉴
   timeline.js 다음에 불러온다. */
const TK = { on: false, open: false, drag: null };
// 단역: 대사가 가장 많은 화자의 30% 이하 (적어도 2줄 이하는 단역). diarize.suggest 와 같은 기준
const tkMinorMax = () => { const c = {}; for (const s of segs()) if (!s.kind) c[s.speaker] = (c[s.speaker] || 0) + 1; return Math.max(2, Math.max(0, ...Object.values(c)) * 0.3); };
// 아래 칸 탭: cast 배역 · tracks 화자 트랙 · tools 도구
try { TK.view = localStorage.getItem("tkView") || (localStorage.getItem("tkOn") === "1" ? "tracks" : "cast"); } catch { TK.view = "cast"; }
TK.on = TK.view === "tracks";

const tkLines = (id) => segs().filter((s) => !s.kind && s.speaker === id);

// 트랙 목록: [{key, label, kind, spk, has(seg)}]
function tkRows() {
  const cnt = {};
  for (const s of segs()) if (!s.kind) cnt[s.speaker] = (cnt[s.speaker] || 0) + 1;
  const ids = spkIds();
  const mx = tkMinorMax(), minor = ids.filter((id) => cnt[id] && cnt[id] <= mx);
  const rows = ids.filter((id) => !minor.includes(id)).map((id) => ({ key: id, kind: "spk", spk: id, has: (s) => s.speaker === id }));
  if (minor.length) {
    rows.push({ key: "minor", kind: "minor", has: (s) => minor.includes(s.speaker), n: minor.length });
    if (TK.open) for (const id of minor) rows.push({ key: id, kind: "spk", spk: id, sub: true, has: (s) => s.speaker === id });
  }
  rows.push({ key: "new", kind: "new", has: () => false });
  return rows;
}

function renderTracks() {
  $("pSpk").classList.toggle("tk", TK.on);
  $("tl").classList.toggle("tk", TK.on);
  for (const b of $("spkTabs").children) b.classList.toggle("on", b.dataset.v === TK.view);
  $("spkList").hidden = TK.view !== "cast";
  $("tools").hidden = TK.view !== "tools";
  $("tracks").hidden = !TK.on;
  if (!TK.on || !S.project) return;
  const nq = segs().filter((s) => s.unsure && !s.kind).length;
  $("tkFixed").replaceChildren(...(nq ? [tkRow({ key: "unsure", kind: "unsure", has: (s) => s.unsure, n: nq })] : []));
  $("tkScroll").replaceChildren(...tkRows().map(tkRow));
}

function tkRow(r) {
  const row = document.createElement("div");
  row.className = `tk-row ${r.kind}` + (r.sub ? " sub" : "") + (r.spk && isMe(r.spk) ? " me" : "");
  row.dataset.key = r.key;
  if (r.spk) row.style.setProperty("--c", color(r.spk));
  row.tk = r;
  const head = document.createElement("div");
  head.className = "tk-head";
  if (r.kind === "spk") tkSpkHead(head, r.spk, row);
  else if (r.kind === "unsure") head.innerHTML = `<b class="q">?</b><span class="nm">확인할 줄</span><span class="cnt">${r.n}줄</span>`;
  else if (r.kind === "minor") {
    const b = document.createElement("button");
    b.className = "nm fold";
    b.textContent = `${TK.open ? "▾" : "▸"} 단역 ${r.n}명`;
    b.title = `대사가 가장 많은 화자의 30% 이하인 화자 묶음 · 눌러서 펼치기`;
    b.onclick = () => { TK.open = !TK.open; renderTracks(); };
    const f = document.createElement("button");
    f.className = "find";
    f.textContent = "주연 찾기";
    f.title = "단역마다 목소리가 비슷한 주연을 찾아요 · 들어 보고 같은 사람이면 합치기";
    f.onclick = () => findMajors(f);
    head.append(b, f);
  } else head.innerHTML = `<span class="nm muted">+ 새 화자</span>`;
  const cv = document.createElement("canvas");
  if (r.kind === "new") cv.title = "조각을 여기에 놓으면 새 화자가 돼요";
  row.append(head, cv);
  return row;
}

function tkSpkHead(head, id, row) {
  const ids = spkIds(), k = ids.indexOf(id), n = tkLines(id).length, c = castOf(id);
  const num = document.createElement("span");
  num.className = "num";
  num.textContent = k < 9 ? k + 1 : "·";
  num.title = "숫자키로 고른 줄을 이 화자로 · 끌어다 다른 트랙 머리에 놓으면 합치기";
  num.draggable = true;
  num.ondragstart = (e) => { e.dataTransfer.setData("text/spk", id); row.classList.add("dragging"); };
  num.ondragend = () => row.classList.remove("dragging");
  head.ondragover = (e) => { if (e.dataTransfer.types.includes("text/spk")) { e.preventDefault(); row.classList.add("drop"); } };
  head.ondragleave = () => row.classList.remove("drop");
  head.ondrop = (e) => {
    row.classList.remove("drop");
    const from = e.dataTransfer.getData("text/spk");
    if (from && from !== id) mergeSpeaker(from, id);
  };
  const name = document.createElement("input");
  name.className = "nm";
  name.value = spkName(id);
  name.spellcheck = false;
  name.onfocus = () => snap();
  name.oninput = () => {
    S.project.speakers[id] = name.value.trim() || spkDefault(id);
    document.querySelectorAll(`[data-spk="${id}"]`).forEach((el) => (el.textContent = spkName(id)));
    setDirty(true);
  };
  name.onkeydown = (e) => { if (e.key === "Enter" || e.key === "Escape") name.blur(); };
  // 한 번 누르면 화자 고르기, 두 번 누르면 이름 고치기
  name.readOnly = true;
  name.title = "두 번 눌러 이름 고치기";
  name.onmousedown = (e) => { if (name.readOnly) e.preventDefault(); };
  name.ondblclick = () => { name.readOnly = false; name.focus(); name.select(); };
  name.onblur = () => { name.readOnly = true; };
  name.onchange = () => renderSpeakers();
  const g = document.createElement("button");
  g.className = "gender";
  g.title = "성별 (눌러서 바꾸기)";
  g.textContent = c.gender || "성별";
  g.onclick = () => { snap(); c.gender = { 남: "여", 여: "", "": "남" }[c.gender || ""]; setDirty(true); renderSpeakers(); };
  const say = document.createElement("button");
  say.className = "say";
  say.textContent = "🔊";
  say.title = "이 화자의 가장 긴 줄 듣기";
  say.disabled = !n;
  say.onclick = () => playLongest(id);
  const cnt = document.createElement("button");
  cnt.className = "cnt";
  cnt.textContent = `${n}줄 ▾`;
  cnt.title = "이 화자만 듣기 · 둘로 나누기 · 합치기 · 지우기";
  cnt.onclick = () => speakerMenu(id, cnt);
  head.append(num, name, g, say, cnt);
  head.dataset.pick = id;
  if (S.selSpk === id) head.classList.add("picked");
  head.title = "눌러서 고르기 · Delete: 화자 지우기";
  head.onclick = (e) => { if (!e.target.closest("button, select") && !(e.target === name && !name.readOnly)) pickSpeaker(id); };
}

function playLongest(id) {
  const a = segs();
  let best = -1;
  a.forEach((s, j) => { if (!s.kind && s.speaker === id && (best < 0 || s.end - s.start > a[best].end - a[best].start)) best = j; });
  if (best >= 0) playOnce(best);
}

/* ── 단역 → 주연 찾기: 목소리가 비슷한 순으로 보여 주고, 들어 보고 직접 합친다 (자동 제안은 자주 틀려서 고르지 않는다) ── */
async function findMajors(anchor) {
  const ds = segs().filter((s) => !s.kind);
  const r = await withProgress(baseName(S.project.media_path), "목소리 비교 중",
    () => api.suggest_speakers(S.project.media_path, ds.map((s) => [s.start, s.end]), ds.map((s) => s.speaker)));
  if (r.error) return toast(r.error, true);
  TK.sug = r.items;
  if (!TK.sug.length) return toast("합쳐 볼 단역이 없어요");
  showMajors(anchor);
}
function showMajors(anchor) {
  const menu = $("spkMenu");
  menu.textContent = "";
  const ids = spkIds(), n = (id) => tkLines(id).length, mx = tkMinorMax();
  const items = TK.sug.filter((x) => ids.includes(x.id) && n(x.id) && n(x.id) <= mx);
  const majors = ids.filter((id) => n(id) > mx);
  if (!items.length || !majors.length) { menu.hidden = true; return toast("단역을 다 살펴봤어요"); }
  const box = document.createElement("div");
  box.className = "majors";
  const note = document.createElement("div");
  note.className = "menu-note";
  note.textContent = "목소리가 비슷한 순서예요. 둘 다 들어 보고 같은 사람이면 합치세요 (짐작은 자주 틀려요)";
  box.append(note);
  const chip = (id) => { const c = document.createElement("span"); c.className = "chip"; setChip(c, id); return c; };
  const play = (id) => { const b = document.createElement("button"); b.className = "say"; b.textContent = "▶"; b.title = "가장 긴 줄 듣기"; b.onclick = () => playLongest(id); return b; };
  for (const x of items) {
    const row = document.createElement("div");
    row.className = "mj-row";
    const sel = document.createElement("select");
    for (const m of majors) sel.add(new Option(spkName(m), m, false, m === x.to));
    const p2 = play(sel.value);
    sel.onchange = () => { p2.onclick = () => playLongest(sel.value); };
    const like = document.createElement("span");
    like.className = "like";
    like.textContent = x.sim >= 0.45 ? "꽤 비슷" : x.sim >= 0.3 ? "조금 비슷" : "안 비슷";
    const go = document.createElement("button");
    go.className = "btn sm";
    go.textContent = "합치기";
    go.onclick = () => { mergeSpeaker(x.id, sel.value); showMajors(anchor); };
    row.append(chip(x.id), play(x.id), document.createTextNode("→"), sel, p2, like, go);
    box.append(row);
  }
  box.onclick = (e) => e.stopPropagation();
  menu.append(box);
  placeMenu(menu, anchor);
}

/* ── 그리기 (timeline.js 의 loop 가 매 프레임 부른다) ── */
function tkDraw() {
  if (!TK.on) return;
  const main = tlCv.getBoundingClientRect();
  if (!main.width) return;
  const px = tlPx(), now = video.currentTime, dpr = devicePixelRatio;
  for (const row of document.querySelectorAll("#tracks .tk-row")) {
    const cv = row.lastChild, w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) continue;
    const box = cv.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) continue;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext("2d"), off = main.left - box.left, x = (t) => (t - TL.left) * px + off;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const r = row.tk;
    if (TK.drag?.over === row) { g.fillStyle = "rgba(75,139,255,.18)"; g.fillRect(0, 0, w, h); }
    g.font = "11px 'Malgun Gothic', sans-serif";
    g.textBaseline = "middle";
    segs().forEach((s, i) => {
      if (s.kind || !r.has(s) || s.end < TL.left || s.start > TL.left + TL.view + 1) return;
      const X0 = x(s.start), X1 = Math.max(x(s.end), X0 + 3), c = color(s.speaker), sel = S.sel.has(i);
      const lift = TK.drag?.moved && TK.drag.ks.includes(i);
      g.globalAlpha = lift ? 0.15 : r.kind === "unsure" ? 0.22 : sel ? 0.6 : i === S.active ? 0.5 : 0.36;
      g.fillStyle = c;
      g.fillRect(X0, 3, X1 - X0, h - 6);
      g.globalAlpha = 1;
      g.fillRect(X0, 3, 2, h - 6);
      if (s.unsure && r.kind !== "unsure") { g.strokeStyle = "#f5c542"; g.lineWidth = 1; g.strokeRect(X0 + 0.5, 3.5, X1 - X0 - 1, h - 7); }
      if (sel || i === S.active) { g.strokeStyle = sel ? "#fff" : c; g.lineWidth = sel ? 1.5 : 1; g.strokeRect(X0 + 0.5, 3.5, X1 - X0 - 1, h - 7); }
      if (X1 - X0 > 26) {
        g.save();
        g.beginPath();
        g.rect(X0 + 4, 0, X1 - X0 - 8, h);
        g.clip();
        let tx = Math.max(X0, 0) + 6;
        if (r.kind !== "spk") {  // 여러 화자가 섞인 트랙은 이름을 먼저
          const nm = spkName(s.speaker) + (r.kind === "unsure" ? "?" : "");
          g.fillStyle = color(s.speaker);
          g.fillText(nm, tx, h / 2);
          tx += g.measureText(nm).width + 6;
        }
        g.fillStyle = "#ececef";
        g.fillText(s.text, tx, h / 2);
        g.restore();
      }
    });
    if (REDO.range) {  // 다시 인식할 구간 (끈 그대로)
      const [a, b] = REDO.range.map((t) => Math.round(x(t)));
      g.fillStyle = "rgba(75,139,255,.22)";
      g.fillRect(a, 0, b - a, h);
      g.fillStyle = "#4b8bff";
      g.fillRect(a, 0, 1, h);
      g.fillRect(b, 0, 1, h);
    }
    const P = Math.round(x(now)) + 0.5;
    g.fillStyle = "#4b8bff";
    g.fillRect(P - 1, 0, 2, h);
  }
  const d = TK.drag;
  if (d?.moved) {  // 끄는 동안 트랙 위·아래 끝에 가면 스크롤
    const sc = $("tkScroll").getBoundingClientRect();
    if (d.y > sc.top - 4 && d.y < sc.top + 18) $("tkScroll").scrollTop -= 6;
    else if (d.y > sc.bottom - 18 && d.y < sc.bottom + 30) $("tkScroll").scrollTop += 6;
  }
}

/* ── 조각 고르기 · 끌기 ── */
function tkHit(row, e) {
  const cv = row.lastChild, box = cv.getBoundingClientRect(), main = tlCv.getBoundingClientRect();
  const t = TL.left + (e.clientX - main.left) / tlPx(), tol = 3 / tlPx();
  let best = -1;
  segs().forEach((s, i) => {
    if (!s.kind && row.tk.has(s) && s.start - tol <= t && t <= s.end + tol &&
        (best < 0 || s.end - s.start < segs()[best].end - segs()[best].start)) best = i;
  });
  return e.clientY >= box.top && e.clientY <= box.bottom ? best : -1;
}

// 끌기 시작: 고른 줄 중 하나면 고른 줄 전부, 아니면 그 줄만
function tkStartDrag(i, e) {
  const ks = S.sel.has(i) ? selList().filter((k) => !segs()[k].kind) : [i];
  TK.drag = { i, ks, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: false, over: null };
}

$("tracks").addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || e.target.tagName !== "CANVAS") return;
  if (REDO.on) {  // 다시 인식 고르기: 조각 위든 빈 곳이든 끌면 그 시간에 걸친 줄을 고른다
    e.target.setPointerCapture(e.pointerId);
    TK.drag = { range: true, t0: tlTime(e) };
    return selectTime(TK.drag.t0, TK.drag.t0);
  }
  const row = e.target.parentElement, i = tkHit(row, e);
  if (i < 0) return;
  e.target.setPointerCapture(e.pointerId);
  tkStartDrag(i, e);
  TK.drag.add = e.ctrlKey || e.shiftKey;
});
// 조각을 눌러(또는 끌어 놓아) 메뉴를 연 바로 그 클릭만 막는다. 그 뒤 아무 데나 누르면 document 의 click 이 메뉴를 닫는다
addEventListener("click", (e) => { if (Date.now() - (TK.menuAt || 0) < 400) { TK.menuAt = 0; e.stopPropagation(); } }, true);
$("tracks").addEventListener("dblclick", (e) => {
  if (e.target.tagName !== "CANVAS") return;
  const i = tkHit(e.target.parentElement, e);
  if (i >= 0) { $("spkMenu").hidden = true; playOnce(i); }
});

addEventListener("pointermove", (e) => {
  const d = TK.drag;
  if (!d) return;
  if (d.range) return selectTime(d.t0, tlTime(e));
  d.x = e.clientX; d.y = e.clientY;
  if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6) return;
  if (!d.moved) {
    d.moved = true;
    const gh = $("tkGhost");
    gh.textContent = d.ks.length > 1 ? `${d.ks.length}줄` : segs()[d.i].text || spkName(segs()[d.i].speaker);
    gh.hidden = false;
  }
  $("tkGhost").style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 10}px)`;
  const row = document.elementFromPoint(e.clientX, e.clientY)?.closest("#tkScroll .tk-row");
  d.over = row && row.tk.kind !== "unsure" ? row : null;
});

addEventListener("pointerup", (e) => {
  const d = TK.drag;
  if (!d) return;
  TK.drag = null;
  if (d.range) return;
  $("tkGhost").hidden = true;
  if (d.moved) return d.over && tkDrop(d.ks, d.over.tk, e);
  // 누르기: 그 줄 고르고 재생 위치를 옮긴 뒤 화자 목록 (Ctrl·Shift: 더 고르기만)
  if (d.add) return toggleSel(d.i);
  if (!S.sel.has(d.i) || S.sel.size === 1) { S.sel.clear(); toggleSel(d.i); }
  video.currentTime = segs()[d.i].start;
  document.querySelector(`.line[data-i="${d.i}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  TK.menuAt = Date.now();  // 바로 뒤따르는 click 이 메뉴를 닫지 않게 (아래 click 처리)
  openSpkMenu(d.i, { getBoundingClientRect: () => ({ left: e.clientX, top: e.clientY, bottom: e.clientY }) });
});

function tkDrop(ks, r, e) {
  if (r.kind === "spk") return tkAssign(ks, r.spk);
  if (r.kind === "new") { snap(); return tkAssign(ks, newSpeaker(), true); }
  if (r.kind === "minor") {  // 단역 묶음: 누구로 할지 고르기
    const mx = tkMinorMax(), minor = spkIds().filter((id) => { const n = tkLines(id).length; return n && n <= mx; });
    const at = { getBoundingClientRect: () => ({ left: e.clientX, top: e.clientY, bottom: e.clientY }) };
    TK.menuAt = Date.now();
    openMenu(at, [
      { label: "+ 새 단역", fn: () => { snap(); tkAssign(ks, newSpeaker(), true); } },
      "hr",
      ...minor.map((id) => ({ label: spkName(id), fn: () => tkAssign(ks, id) })),
    ]);
  }
}

// ks 줄들을 id 화자로 (Ctrl+Z 로 되돌리기). snapped: 이미 snap() 했으면 true
function tkAssign(ks, id, snapped) {
  ks = ks.filter((k) => segs()[k] && !segs()[k].kind && (segs()[k].speaker !== id || segs()[k].unsure));
  if (!ks.length) return;
  if (!snapped) snap();
  for (const k of ks) { segs()[k].speaker = id; delete segs()[k].unsure; }
  rerenderAll();
  setDirty(true);
  toast(`${ks.length > 1 ? ks.length + "줄을 " : ""}${spkName(id)}(으)로`);
}

// S: 고른 줄(없으면 지금 줄)을 재생 위치에서 자르고 뒷부분을 고른다 → 숫자키나 트랙으로 옮기면 된다
function cutAtPlayhead() {
  const i = S.sel.size === 1 ? [...S.sel][0] : S.active, s = segs()[i], t = video.currentTime;
  if (!s || s.kind || t <= s.start + 0.1 || t >= s.end - 0.1) return toast("자를 대사 안에 재생 위치를 두세요");
  video.pause();
  splitLine(i, t);
  S.sel.clear();
  toggleSel(i + 1);
  toast("잘랐어요 · 뒷부분을 숫자키나 다른 트랙으로 옮기세요 · Ctrl+Z로 되돌리기");
}
$("tracks").addEventListener("contextmenu", (e) => {
  if (e.target.tagName !== "CANVAS") return;
  const i = tkHit(e.target.parentElement, e);
  if (i < 0) return;
  e.preventDefault();
  S.sel.clear();
  toggleSel(i);
  const s = segs()[i], t = video.currentTime, at = { getBoundingClientRect: () => ({ left: e.clientX, top: e.clientY, bottom: e.clientY }) };
  openMenu(at, [
    { label: "▶ 이 줄 듣기", fn: () => playOnce(i) },
    { label: "재생 위치에서 자르기", key: "S", fn: cutAtPlayhead, disabled: t <= s.start + 0.1 || t >= s.end - 0.1 },
    { label: "화자 바꾸기…", fn: () => openSpkMenu(i, at) },
  ]);
});

/* ── ? 줄 처리: Enter 는 짐작이 맞음, 숫자키는 그 화자로. 그다음 ? 줄로 넘어간다 ── */
function confirmGuess() {
  if (S.selSpk && !S.sel.size) return spkStep(1);  // 화자 확인 중: Enter 는 맞음 → 다음 줄
  const ks = (S.sel.size ? selList() : S.active >= 0 ? [S.active] : []).filter((k) => segs()[k]?.unsure);
  if (!ks.length) return;
  snap();
  for (const k of ks) delete segs()[k].unsure;
  rerenderAll();
  setDirty(true);
  nextUnsure();
}
function nextUnsure() {
  const ks = unsureList();
  if (!ks.length) return toast("? 줄을 다 확인했어요");
  const k = ks.find((k) => k > S.active) ?? ks[0];
  S.sel.clear();
  toggleSel(k);
  playOnce(k);
}

/* ── 탭 · 높이 ── */
$("spkTabs").onclick = (e) => {
  const v = e.target.dataset?.v;
  if (!v) return;
  TK.view = v;
  TK.on = v === "tracks";
  try { localStorage.setItem("tkView", v); } catch {}
  renderTracks();
};
$("tkGrip").addEventListener("pointerdown", (e) => {
  const p = $("pSpk"), h0 = p.offsetHeight, y0 = e.clientY;
  $("tkGrip").setPointerCapture(e.pointerId);
  const move = (ev) => {
    const max = $("editor").clientHeight - 260;
    p.style.setProperty("--tk-h", Math.round(Math.min(Math.max(h0 - (ev.clientY - y0), 120), max)) + "px");
  };
  const up = () => {
    $("tkGrip").removeEventListener("pointermove", move);
    try { localStorage.setItem("tkH", p.style.getPropertyValue("--tk-h")); } catch {}
  };
  $("tkGrip").addEventListener("pointermove", move);
  $("tkGrip").addEventListener("pointerup", up, { once: true });
});
try { const h = localStorage.getItem("tkH"); if (h) $("pSpk").style.setProperty("--tk-h", h); } catch {}

// 고른 화자는 다른 곳을 누르면 풀린다 (그 뒤 Delete 가 줄 지우기로 돌아가게)
document.addEventListener("pointerdown", (e) => { if (S.selSpk && !e.target.closest("[data-pick], #spkMenu")) unpickSpeaker(); });

// 화자를 고른 상태에서 ↑↓: 그 화자 줄만 하나씩 들려준다. 숫자키로 옮기거나 Enter(맞음)면 다음 줄로
function spkStep(d) {
  const id = S.selSpk, ks = segs().map((s, k) => (!s.kind && s.speaker === id ? k : -1)).filter((k) => k >= 0);
  if (!ks.length) return toast(`${spkName(id)} 대사가 없어요`);
  const cur = S.active;
  const k = d > 0 ? ks.find((k) => k > cur) : [...ks].reverse().find((k) => k < cur);
  if (k == null) return toast(d > 0 ? `${spkName(id)} 마지막 줄이에요` : `${spkName(id)} 첫 줄이에요`);
  playOnce(k);
  document.querySelector(`.line[data-i="${k}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  toast(`${spkName(id)} ${ks.indexOf(k) + 1}/${ks.length} · Enter 맞음 · 숫자키 옮기기 · S 자르기 · Esc 끝`);
}
