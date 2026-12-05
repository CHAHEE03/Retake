/* ── 줄 카드: 줄 하나를 넣고 고치는 곳. 새 줄이든 있는 줄이든 같은 모양 ──
   상단 "+ 대사"(목록) / "+ 추가"(대본) · N → 재생 위치에 새 줄 카드. 장면·효과 등 줄을 누르면 그 줄 카드.
   목록 보기는 대사만 빠르게 (화자 + 대사 한 줄). 카드는 한 번에 한 장, 완료(Enter)를 눌러야 줄에 들어간다.
   edit.js(draftAt · draftKind · guessEnd), scenes.js 의 것(SCENE_* · DIR_PRESET · stopBgm · isDocView)은 함수 안에서만 쓴다 (edit.js 다음에 불러온다) */
const CARD = { el: null, i: -1, t: 0, at: 0 };  // i: 고치는 줄 번호 (새 줄이면 -1)
// 카드는 늘 대본의 그 줄 바로 아래에 열린다 (타임라인·트랙에서 넣거나 고쳐도). 카드 밖을 누르면: 쓴 게 있으면 넣고(완료), 없으면 닫는다 (넣기로 막 만든 줄은 그대로 둔다)
addEventListener("pointerdown", (e) => { if (CARD.el && !CARD.el.contains(e.target) && !e.target.closest?.(".popover")) CARD.out?.(); }, true);
// 음악 끝(■)은 따로 넣지 않는다: 음악을 넣으면 끝도 같이 생기고 타임라인 막대 끝을 끌어 옮긴다 (맨 앞에 ■ 를 쳐서 넣을 수는 있다)
const CARD_KINDS = [["", "대사"], ["scene", "# 장면"], ["act", "( ) 지문"], ["effect", "E. 효과"], ["music", "M. 음악"], ["memo", "메모"]];
const CARD_HINT = { "": "대사 입력…", scene: "장소 (예: 학교 옥상)", act: "장면 설명이나 행동 (예: 기훈이 천천히 일어난다)", effect: "효과음이나 상황 (예: 문 닫히는 소리)", music: "음악 제목", memo: "메모", stop: "Enter 로 넣기" };
const CARD_TITLE = { "": "대사", scene: "장면", act: "지문", effect: "효과", music: "음악", stop: "음악 끝", memo: "메모", dir: "감정" };
// 종류마다 색 · 표시 글자 · 한 줄 설명 (넣기 탭 카드, 끌 때 표시, 타임라인 막대가 같이 쓴다)
const KIND_LOOK = { "": ["#4b8bff", "“", "말하는 대사"], scene: ["#e0b341", "#", "장소 · 시간이 바뀌는 곳"], act: ["#8fa6c8", "¶", "대사 없이 설명 한 줄"], effect: ["#3fbf9b", "E", "효과음 · 상황"],
  music: ["#a78bfa", "♪", "배경 음악 · 끝은 막대를 끌어"], stop: ["#a78bfa", "■", "배경 음악 끝"], memo: ["#ff8a8a", "✎", "나만 보는 메모"],
  dir: ["#c9a86a", "( )", "대사 위에 놓아 감정·말투"] };

// kind: 도구 탭에서 누른 종류 (N 키 등에서 오면 이벤트라 무시하고 대사)
function addLineHere(kind) {
  if (!S.project) return;
  video.pause();
  const t = +video.currentTime.toFixed(2);
  if (video.duration && t >= video.duration - 0.05) return toast("영상이 끝난 자리예요. 넣을 곳으로 옮겨 주세요");
  if (CARD.el && CARD.i < 0) {  // 새 줄 카드가 열려 있으면 쓰던 것은 두고 지금 재생 위치로 옮긴다
    CARD.t = t;
    CARD.at = draftAt(t);
    CARD.el.querySelector(".cd-time").textContent = fmt(t);
    return CARD.el.querySelector(".cd-main")?.focus();
  }
  openCard(-1, t, { kind: typeof kind === "string" ? kind : "" });
}
/* ── 도구 탭 "넣기": 종류를 타임라인·화자 트랙·대본으로 끌어 놓으면 그 자리에, 누르면 재생 위치에 ──
   놓이는 자리 규칙이 같은 것끼리 묶는다: 말하는 줄(그 시간에, 화자 트랙이면 그 화자) · 대사에 붙는 것(장면은 그 대사 위, 감정은 그 대사에) · 그 시간 그대로(지문·효과·음악·메모) */
const TOOL_GROUPS = [
  ["말하는 줄", [["", "놓은 시간에 · 트랙이면 그 화자"], ["new", "새 화자를 만들어 그 대사로"]]],
  ["대사에 붙는 것", [["scene", "놓은 대사 위에서 시작"], ["dir", "놓은 대사에 감정·말투"]]],
  ["그 시간 그대로", [["act", "그 자리에 설명 한 줄"], ["effect", "효과음·상황"], ["music", "배경 음악 · 끝은 막대를 끌어"], ["memo", "나만 보는 메모"]]],
];
$("toolAdd").append(...TOOL_GROUPS.map(([name, items]) => {
  const g = document.createElement("div"), row = document.createElement("div"), lb = document.createElement("span");
  g.className = "tool-grp";
  g.style.flex = `${items.length} 1 ${items.length * 96}px`;
  lb.className = "tool-glbl";
  lb.textContent = name;
  row.className = "tool-row";
  row.append(...items.map(([k, ds]) => {
    const b = document.createElement("button"), isNew = k === "new", [c, ic] = isNew ? ["#9aa0aa", "+"] : KIND_LOOK[k], nm = isNew ? "새 화자" : CARD_TITLE[k];
    b.className = "tool-add";
    b.dataset.k = isNew ? "" : k;
    if (isNew) b.dataset.spk = "new";  // 누르면 화자만 만들고, 끌어 놓으면 새 화자의 대사로
    b.style.setProperty("--c", c);
    b.title = `${nm}: ${ds} · ${isNew ? "누르면 화자만 만들고, 끌어 놓으면 그 자리에 새 화자 대사로" : "끌어 놓으면 그 자리에, 누르면 재생 위치에"}`;
    b.innerHTML = `<span class="ic"></span><span class="nm"></span><span class="ds"></span>`;
    b.querySelector(".ic").textContent = ic;
    b.querySelector(".nm").textContent = nm;
    b.querySelector(".ds").textContent = ds;
    return b;
  }));
  g.append(lb, row);
  return g;
}));
let toolDrag = null;
// spk: 그 화자의 대사로 ("new" 면 새 화자) · tap: 끌지 않고 눌렀을 때 (없으면 재생 위치에 넣기, null 이면 아무것도)
function toolGrab(e, k, spk, tap) {
  toolDrag = { k, spk, tap, label: spk && spk !== "new" ? `“ ${spkName(spk)}` : spk ? "“ 새 화자" : `${KIND_LOOK[k][1]} ${CARD_TITLE[k]}`, x0: e.clientX, y0: e.clientY, moved: false, drop: null };
}
$("toolAdd").addEventListener("pointerdown", (e) => {
  const b = e.button === 0 && e.target.closest(".tool-add");
  if (!b || !S.project) return;
  e.preventDefault();
  toolGrab(e, b.dataset.k, b.dataset.spk, b.dataset.spk === "new" ? spkAdd : undefined);
});
// 배역 칸의 화자를 끌어 타임라인·트랙·대본에 놓으면 그 화자 대사 (누르기는 원래대로 고르기)
$("spkList").addEventListener("pointerdown", (e) => {
  const row = e.button === 0 && !e.target.closest("input, button") && e.target.closest(".spk[data-pick]");
  if (row && S.project) toolGrab(e, "", row.dataset.pick, null);
});
addEventListener("pointermove", (e) => {
  const d = toolDrag;
  if (!d || (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6)) return;
  d.moved = true;
  d.drop = d.k === "dir" ? dirTarget(e) : toolDropAt(e, d.k);
  if (!d.k) $("tracks").classList.add("dragging");  // 대사는 "새 화자로" 줄에도 놓을 수 있다
  const gh = $("tkGhost"), who = d.drop?.spk && !d.spk ? ` · ${d.drop.spk === "new" ? "새 화자" : spkName(d.drop.spk)}` : "";
  gh.textContent = d.drop ? `${d.label}${who} · ${fmt(d.drop.t)}${d.drop.snap ? ` · 대사 ${d.drop.snap}에 붙음` : ""}` : d.label;
  gh.hidden = false;
  gh.style.setProperty("--c", KIND_LOOK[d.k][0]);
  gh.classList.add("kind");
  gh.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 10}px)`;
  document.body.style.cursor = d.drop ? "copy" : "no-drop";
  toolMark(d);
});
// 대본에 놓을 자리: 그 줄 위나 아래에 종류 색 줄 (타임라인·트랙은 tlDraw · tkDraw 가 toolDrag.drop 을 그린다)
function toolMark(d) {
  document.querySelectorAll(".line.drop-before, .line.drop-after, .line.drop-on").forEach((r) => r.classList.remove("drop-before", "drop-after", "drop-on"));
  const p = d?.drop;
  if (!p?.row) return;
  $("lines").style.setProperty("--dc", KIND_LOOK[d.k][0]);
  p.row.classList.add(d.k === "dir" ? "drop-on" : p.below ? "drop-after" : "drop-before");
}
addEventListener("pointerup", (e) => {
  const d = toolDrag;
  if (!d) return;
  toolDrag = null;
  const p = d.moved && (d.k === "dir" ? dirTarget(e) : toolDropAt(e, d.k));  // "새 화자로" 줄이 숨기 전에 놓은 자리를 읽는다
  toolMark(null);
  $("tracks").classList.remove("dragging");
  $("tkGhost").hidden = true;
  $("tkGhost").classList.remove("kind");
  document.body.style.cursor = "";
  if (!d.moved && d.tap !== undefined) return d.tap?.();  // 누르기만: 배역 칸은 고르기, 새 화자는 만들기 (재생은 그대로)
  video.pause();
  if (d.k === "dir") {  // 감정은 줄을 만들지 않고 그 대사에 붙인다: 놓은 대사 (누르기만 했으면 지금 대사)
    const a = segs(), t = video.currentTime;
    const i = d.moved ? p?.i ?? -1 : a[S.active] && !a[S.active].kind ? S.active : a.findIndex((s) => !s.kind && s.end >= t);
    if (i < 0) return toast("대사 위에 놓아 주세요");
    setActive(i);
    return dirPick(i, true);
  }
  if (!d.moved) { const t = +video.currentTime.toFixed(2); return toolInsert(d.k, t, draftAt(t)); }
  if (!p) return toast("타임라인이나 대본 위에 놓아 주세요");
  toolInsert(d.k, p.t, p.at, d.spk || p.spk);
});
// 놓자마자 그 자리에 줄을 만든다 (타임라인·트랙에 바로 보인다). 글은 이어서 열리는 칸에 쓰고, 안 쓰고 닫으면 지운다.
// 음악은 먼저 파일을 고르게 하고, 고르면 파일 이름이 제목이 된다
// spk: 대사의 화자 (배역 칸에서 끈 화자나 놓은 화자 트랙. "new" 면 새 화자)
async function toolInsert(k, t, at, spk) {
  closeCard();
  let bgm = "";
  if (k === "music") {
    const r = await api.pick_audio();
    if (r?.error) toast(r.error, true); else if (r?.path) bgm = r.path;
  }
  snap();
  if (!k && spk === "new") spk = newSpeaker();
  const a = segs(), id = Math.max(-1, ...a.map((x) => x.id)) + 1, kind = k === "stop" ? "music" : k;
  at = Math.min(at, a.length);
  if (k === "scene") {  // 장면은 그 대사 위에서 시작한다 (지문은 효과처럼 놓은 시간 그대로): 말하는 중인 대사 한가운데면 그 대사 앞으로 (뒤로 가면 다음 대사에 붙는다)
    const j = a.findIndex((x) => !x.kind && x.start <= t && t < x.end);
    if (j >= 0 && j < at) { at = j; t = a[j].start; }
  }
  let s;
  if (kind) s = { id, kind, start: t, end: t, text: k === "stop" ? "■" : baseName(bgm).replace(/\.[^.]+$/, ""), ...(bgm ? { bgm } : {}) };
  else {
    const prev = a.slice(0, at).findLast((x) => !x.kind), nx = a.slice(at).find((x) => !x.kind);
    const limit = Math.min(nx ? nx.start - 0.05 : Infinity, video.duration || Infinity);
    s = { id, start: t, end: +guessEnd(t, limit).toFixed(2), speaker: spk || prev?.speaker || nx?.speaker || spkIds()[0] || "SPEAKER_0", text: "", asr: "", fix: { start: true } };
    S.project.speakers[s.speaker] ??= "화자1";
  }
  a.splice(at, 0, s);
  if (k === "music") {  // 음악 구간: 끝(■)도 같이. 다음 장면·음악 앞, 없으면 맨 끝
    const j = a.findIndex((x, n) => n > at && (x.kind === "scene" || x.kind === "music"));
    const t1 = j < 0 ? video.duration || Math.max(t, ...a.map((x) => x.end)) : a[j].start;
    a.splice(j < 0 ? a.length : j, 0, { id: id + 1, kind: "music", start: t1, end: t1, text: "■" });
  }
  sortSegs();
  rerenderAll();
  setDirty(true);
  const i = segs().indexOf(s);
  if (kind) holdKind(i);  // 넣은 줄이 지금 줄이 되게 (Delete 가 옆 대사를 지우지 않게)
  if (s.text) { setActive(i); return toast(k === "music" ? "음악을 넣었어요 · 끝은 타임라인 아래 보라 막대 끝을 끌어 맞춰요" : `${CARD_TITLE[k]}을(를) 넣었어요 · Ctrl+Z 되돌리기`); }
  if (!kind) setActive(i);
  document.querySelector(`.line[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" });
  openCard(i);  // 대사든 장면이든 대본의 그 줄 아래 카드에 쓴다 (대사는 화자도 거기서)
  CARD.fresh = s;
  CARD.freshSnap = S.undo.at(-1);
  placeCard();  // 넣기 탭이면 넣기 버튼 밑으로 옮긴다
  CARD.el?.querySelector(".cd-main")?.focus();
}
// 감정을 붙일 대사: 대본은 놓은 줄, 타임라인·트랙은 그 시간에 말하는 대사
// 감정 놓을 대사: 타임라인·트랙은 대사 사이에 놓아도 좌우 중 더 가까운 대사로 (트랙은 그 화자 대사만), 그 대사 시작에 막대
function dirTarget(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY), a = segs(), tk = el?.closest("#tracks .tk-row");
  const near = (ok) => {
    const t = tlTime(e);
    let best = -1, bd = Infinity;
    a.forEach((s, i) => {
      const d = s.kind || !ok(s) ? Infinity : t < s.start ? s.start - t : t > s.end ? t - s.end : 0;
      if (d < bd) { bd = d; best = i; }
    });
    return best < 0 ? null : { i: best, t: a[best].start, tl: true };
  };
  if (tk) return near((s) => tk.tk.has(s));  // 새 화자 줄은 대사가 없어 null
  if (el === tlCv) return near(() => true);
  const row = el?.closest("#lines .line:not(.draft)");
  if (!row) return null;
  let i = +row.dataset.i;  // 장면·효과 줄 위면 위쪽 반은 앞 대사, 아래쪽 반은 뒤 대사
  if (a[i].kind) {
    const up = e.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2;
    const order = up ? [...a.keys()].slice(0, i).reverse() : [...a.keys()].slice(i + 1);
    i = order.find((k) => !a[k].kind) ?? -1;
  }
  return i < 0 ? null : { i, t: a[i].start, row: document.querySelector(`.line[data-i="${i}"]`) };
}
// 놓을 자리: 타임라인이면 그 시간, 대본이면 놓은 줄의 위쪽 반은 앞에 · 아래쪽 반은 뒤에.
// 화자 트랙: 대사 조각 위면 그 조각 자리 (대사는 바로 뒤에 같은 화자로, 장면·효과 등은 바로 앞에), 빈 곳이면 그 시간에 그 줄 화자로
function toolDropAt(e, k = "") {
  const el = document.elementFromPoint(e.clientX, e.clientY), a = segs();
  // 그 시간 그대로 놓는 것(지문·효과·음악·메모)도 대사 시작·끝 가까이(10px)면 거기에 붙인다: 시작이면 그 대사 앞, 끝이면 뒤
  const free = (t) => {
    if (k === "scene") {  // 장면은 늘 대사 앞에 붙는다: 대사 위면 그 대사, 빈 곳이면 좌우 중 시작이 가까운 대사 (막대도 거기에)
      let best = -1, bd = Infinity;
      a.forEach((s, i) => {
        const d = s.kind ? Infinity : s.start <= t && t <= s.end ? 0 : Math.abs(t - s.start);
        if (d < bd) { bd = d; best = i; }
      });
      if (best >= 0) return { t: a[best].start, at: best, snap: "앞" };
    }
    if (!["act", "effect", "music", "memo"].includes(k)) return { t, at: draftAt(t) };
    const tol = 10 / tlPx();
    let best = null;
    a.forEach((s, i) => {
      if (s.kind) return;
      for (const [tt, at, snap] of [[s.start, i, "앞"], [s.end, i + 1, "뒤"]]) {
        const d = Math.abs(tt - t);
        if (d <= tol && (!best || d < best.d)) best = { d, t: tt, at, snap };
      }
    });
    return best ? { t: best.t, at: best.at, snap: best.snap } : { t, at: draftAt(t) };
  };
  const tk = el?.closest("#tracks .tk-row");
  if (tk && tk.tk.kind !== "unsure") {
    const b = tkHit(tk, e), spk = k ? undefined : tk.tk.kind === "new" ? "new" : tk.tk.spk;
    if (b >= 0) return k ? { t: a[b].start, at: b, tl: true } : { t: a[b].end, at: b + 1, tl: true, spk };
    const t = +Math.min(Math.max(tlTime(e), 0), video.duration || Infinity).toFixed(2);
    return { ...free(t), tl: true, spk };
  }
  if (el === tlCv || el?.closest("#tracks canvas")) {
    const t = +Math.min(Math.max(tlTime(e), 0), video.duration || Infinity).toFixed(2);
    return { ...free(t), tl: true };
  }
  const row = el?.closest("#lines .line:not(.draft)");
  if (!row) {
    const last = el?.closest("#lines") && [...$("lines").querySelectorAll(".line:not(.draft)")].filter((r) => r.offsetParent).at(-1);
    return last ? { t: a.at(-1)?.end ?? 0, at: a.length, row: last, below: true } : null;
  }
  const j = +row.dataset.i, r = row.getBoundingClientRect();
  if (e.clientY > r.top + r.height / 2 && k !== "scene") return { t: a[j].end, at: j + 1, row, below: true };
  return { t: Math.min(a[j].start, a[j - 1]?.end ?? a[j].start), at: j, row };
}

// 줄의 "고치기": 같은 줄을 다시 누르면 닫는다
function editLine(i) {
  if (CARD.el && CARD.i === i) return closeCard();
  openCard(i);
}
function closeCard() {
  stopBgm();
  document.querySelectorAll(".line.writing").forEach((r) => r.classList.remove("writing"));
  CARD.el?.remove();
  CARD.el = null;
  CARD.i = -1;
  // 넣기로 막 만든 줄을 글 없이 닫으면 없던 일로 (만들 때 남긴 되돌리기도 뺀다)
  const f = CARD.fresh;
  CARD.fresh = null;
  if (f && segs().includes(f)) {  // 완료 없이 닫으면 (Esc · 취소 · 다른 줄 열기) 넣기 전으로
    if (S.undo.at(-1) === CARD.freshSnap) S.project = JSON.parse(S.undo.pop());  // 넣기 전으로 (같이 만든 새 화자도 없어진다)
    else segs().splice(segs().indexOf(f), 1);  // 그 사이 다른 걸 고쳤으면 (박스 끌기 등) 그건 두고 이 줄만 뺀다
    renderUndo();
    rerenderAll();
    toast("완료하지 않아서 넣은 줄을 뺐어요");
  }
}
// 줄들을 다시 그려도 카드는 제자리에 (새 줄은 그 시간의 앞뒤 사이, 고치는 줄은 그 줄 바로 아래)
function placeCard() {
  if (!CARD.el) return;
  const box = $("lines");
  if (CARD.fresh) CARD.i = segs().indexOf(CARD.fresh);  // 열어 둔 채 박스를 끌면 순서가 바뀔 수 있다 (없어졌으면 -1 → 닫기)
  if (CARD.fresh && CARD.i < 0) return closeCard();
  if (CARD.fresh && TK.view === "tools") {  // 넣기 탭에서 만든 줄: 쓰는 칸은 넣기 버튼 밑, 대본·트랙엔 쓰는 대로 바로 보인다 (live)
    box.querySelectorAll(".line.writing").forEach((r) => r.classList.remove("writing"));
    box.querySelector(`.line[data-i="${CARD.i}"]`)?.classList.add("writing");
    $("spkNew")?.remove();
    if (CARD.el.parentNode !== $("tools")) $("tools").append(CARD.el);
    return;
  }
  if (CARD.i < 0) return box.insertBefore(CARD.el, box.querySelector(`.line[data-i="${Math.min(CARD.at, segs().length)}"]`));
  const row = box.querySelector(`.line[data-i="${CARD.i}"]`);
  if (row) row.after(CARD.el); else closeCard();
}

// o: 새 줄일 때 { kind: 종류, at: 넣을 자리 (없으면 시간 순서대로) }
function openCard(i, t = 0, o = {}) {
  closeCard();
  const isNew = i < 0, a = segs(), seg = a[i], doc = true;  // 늘 같은 모양의 뜨는 창 (예전엔 목록 보기에서 한 줄짜리)
  const at = isNew ? o.at ?? draftAt(t) : i;
  const prev = a.slice(0, at).findLast((s) => !s.kind), next = a.slice(isNew ? at : at + 1).find((s) => !s.kind);
  const ids = spkIds();  // 번호 = 숫자키 순서 (대사 많은 순)
  // 고치는 값들. 완료를 눌러야 줄에 들어간다
  const v = isNew
    ? { kind: o.kind || "", text: "", speaker: prev?.speaker || next?.speaker || ids[0] || "SPEAKER_0", dir: "", when: "", mood: [], desc: "", bgm: "" }
    : { kind: seg.kind === "music" && seg.text.trim() === "■" ? "stop" : seg.kind || "", text: seg.text, speaker: seg.speaker, dir: seg.dir || "",
        when: seg.when || "", mood: [...(seg.mood || [])], desc: seg.desc || "", bgm: seg.bgm || "" };
  let moreMood = false;
  const card = document.createElement("div");
  card.className = "card";
  const mk = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (tag === "button") e.type = "button";
    return e;
  };
  const btn = (label, fn, cls = "") => { const b = mk("button", cls, label); b.onclick = fn; return b; };
  const chip = (label, on, fn) => { const b = btn(label, () => { fn(); draw(); }); b.classList.toggle("on", on); return b; };

  const draw = () => {
    card.textContent = "";
    card.dataset.kind = v.kind;
    // 머리: 시간 · 종류 (새 줄은 고르기) · ×
    const head = mk("div", "cd-head");
    head.append(mk("span", "cd-time", fmt(isNew ? CARD.t : seg.start)));
    if (doc && isNew) {
      const tabs = mk("span", "chips cd-kinds");
      for (const [k, label] of CARD_KINDS) tabs.append(chip(label, v.kind === k, () => { v.kind = k; }));
      head.append(tabs);
    } else if (doc) head.append(mk("span", "cd-title", CARD_TITLE[v.kind]));
    if (!doc && !v.kind) head.append(speakerSel());
    else if (!doc) head.append(mk("span", "cd-title", CARD_TITLE[v.kind]));
    if (!doc) head.append(mainInput());
    head.append(mk("span", "grow"));  // 닫기는 아래 '취소' (Esc) 하나로
    card.append(head);
    if (!doc) return;
    // 종류마다 필요한 칸
    const row = (...kids) => { const r = mk("div", "cd-row"); r.append(...kids); card.append(r); return r; };
    if (v.kind === "") {
      row(speakerSel());
      row(mainInput());  // 감정은 붙은 (지문)을 누르거나 넣기 탭 감정으로
      const c = mk("div", "chips cd-chips");  // 대사 없는 소리: 누르면 "(기침)" 대사로 바로
      c.append(mk("span", "cd-label", "소리"));
      for (const x of SOUND_LINES) c.append(btn(x, () => { v.text = `(${x})`; commit(); }));
      card.append(c);
    } else if (v.kind === "scene") {
      row(mainInput());
      const desc = mk("input", "cd-desc");
      desc.placeholder = "상황 (예: 많은 자동 수기 인형 여성들이 오고 있다.)";
      desc.spellcheck = false;
      desc.value = v.desc;
      desc.oninput = () => (v.desc = desc.value);
      row(desc);
      const c = mk("div", "chips cd-chips");
      c.append(mk("span", "cd-label", "시간"));
      for (const w of SCENE_WHEN) c.append(chip(w, v.when === w, () => { v.when = v.when === w ? "" : w; }));
      c.append(mk("span", "cd-label sep", "분위기"));
      for (const m of new Set([...SCENE_MOOD, ...v.mood])) {
        const on = v.mood.includes(m);
        if (moreMood || on) c.append(chip(m, on, () => { v.mood = on ? v.mood.filter((x) => x !== m) : [...v.mood, m]; }));
      }
      if (moreMood) c.append(addInput("+ 직접 (Enter)", (x) => { if (!v.mood.includes(x)) v.mood = [...v.mood, x]; }));
      c.append(btn(moreMood ? "접기" : "+ 고르기", () => { moreMood = !moreMood; draw(); }, "cd-more"));
      card.append(c);
    } else if (v.kind === "music") {
      row(mainInput());
      const r = row(mk("span", "cd-label", "배경 음악"));
      if (v.bgm) {
        r.append(btn(bgmAudio ? "❚❚ 멈춤" : "▶ 듣기", playBgm, "on"), mk("span", "cd-file", baseName(v.bgm)),
          btn("바꾸기…", pickBgm), btn("×", () => { stopBgm(); v.bgm = ""; draw(); }, "x"));
      } else r.append(btn("파일 넣기…", pickBgm, "on"), mk("span", "cd-file", "웹페이지 대본에서 이 줄 앞 ▶ 로 틀 수 있어요"));
    } else if (v.kind === "stop") row(mk("span", "cd-label", "여기서 배경 음악이 끝나요 (■)"));
    else if (v.kind === "effect") {
      row(mainInput());
      for (const [name, list] of EFFECT_GROUPS) {  // 누르면 그 글로 바로 넣는다
        const c = mk("div", "chips cd-chips");
        c.append(mk("span", "cd-label", name));
        for (const x of list) c.append(btn(x, () => { v.text = x; commit(); }, v.text === x ? "on" : ""));
        card.append(c);
      }
    }
    else row(mainInput());
    // 발: 지우기 (있는 줄) ··· 취소 · 완료. 사진 · GIF 는 줄 옆에 늘 있다
    const foot = mk("div", "cd-foot");
    foot.append(mk("span", "grow"), btn("취소", closeCard), btn(isNew ? "넣기 (Enter)" : "완료 (Enter)", commit, "ok"));
    card.append(foot);
  };
  // 화자: 펼치는 목록 대신 색 버튼을 다 펼쳐 둔다 (눈에 바로 보이게). Alt+1~9 도 된다
  function speakerSel() {
    const box = mk("span", "chips cd-spks");
    box.title = "화자 (Alt+1~9)";
    (ids.length ? ids : ["SPEAKER_0"]).forEach((id, n) => {
      const b = btn(`${n + 1} ${spkName(id)}`, () => { v.speaker = id; live(); draw(); focusMain(); }, id === v.speaker ? "on" : "");
      b.style.setProperty("--c", color(id));
      box.append(b);
    });
    return box;
  }
  // 넣기로 막 만든 줄: 쓰는 글 · 고른 화자를 바로 대본 줄과 타임라인에 (닫으면 closeCard 가 되돌린다)
  function live() {
    if (!seg || CARD.fresh !== seg) return;
    seg.text = v.text;
    if (!seg.kind) seg.speaker = v.speaker;
    const k = segs().indexOf(seg), row = document.querySelector(`#lines .line[data-i="${k}"]`), body = rowBody(k);
    if (body) fillBody(body, seg);
    const ch = row?.querySelector(".chip");
    if (ch && !seg.kind) setChip(ch, seg.speaker);
    tlDraw();
    if (TK.view === "tracks") tkDraw();
  }
  function mainInput() {
    const inp = mk("input", "cd-main");
    inp.spellcheck = false;
    inp.placeholder = (doc || v.kind ? CARD_HINT[v.kind] : "대사 입력…") + " · Enter";
    inp.value = v.text;
    inp.oninput = (e) => {
      v.text = inp.value;
      live();
      if (!doc || !isNew || e.isComposing) return;
      const { kind, text } = draftKind(inp.value);  // 맨 앞에 # · E. · M. · ■ · // 를 쳐도 종류가 바뀐다
      if (!kind) return;
      v.kind = text === "■" ? "stop" : kind;
      v.text = text === "■" ? "" : text;
      draw();
      focusMain();
    };
    return inp;
  }
  function addInput(ph, add) {
    const inp = mk("input", "cd-add");
    inp.placeholder = ph;
    inp.spellcheck = false;
    inp.onkeydown = (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      const x = inp.value.replace(/^\(|\)$/g, "").trim();
      if (!x) return;
      add(x);
      draw();
      card.querySelector(".cd-add")?.focus();
    };
    return inp;
  }
  const focusMain = () => {
    const m = card.querySelector(".cd-main");
    if (!m) return;
    m.focus();
    m.setSelectionRange(m.value.length, m.value.length);
  };
  async function pickBgm() {
    const r = await api.pick_audio();
    if (!r) return;
    if (r.error) return toast(r.error, true);
    stopBgm();
    v.bgm = r.path;
    draw();
  }
  async function playBgm() {
    if (bgmAudio) { stopBgm(); return draw(); }
    const url = await api.bgm_url(v.bgm);
    if (!url) return toast("음악 파일을 찾지 못했어요. 다시 골라 주세요", true);
    video.pause();
    bgmAudio = new Audio(url);
    bgmAudio.onended = () => { bgmAudio = null; draw(); };
    bgmAudio.play().catch(() => {});
    draw();
  }
  function commit() {
    const stop = v.kind === "stop", kind = stop ? "music" : v.kind;
    const text = stop ? "■" : v.text.replace(/\s+/g, " ").trim();
    if (!text) return focusMain();
    snap();
    let s, idx;
    if (isNew) {
      const a2 = segs();
      idx = Math.min(CARD.at, a2.length);
      const t0 = CARD.t, id = Math.max(-1, ...a2.map((x) => x.id)) + 1;
      if (kind) s = { id, kind, start: t0, end: t0, text };
      else {
        const nx = a2.slice(idx).find((x) => !x.kind);
        const limit = Math.min(nx ? nx.start - 0.05 : Infinity, video.duration || Infinity);
        // 직접 쓴 줄 = 고친 줄(asr ""), 시작은 사람이 고른 자리
        s = { id, start: t0, end: +guessEnd(t0, limit).toFixed(2), speaker: v.speaker, text, asr: "", fix: { start: true } };
      }
      a2.splice(idx, 0, s);
    } else {
      idx = CARD.fresh && CARD.fresh === seg ? segs().indexOf(seg) : CARD.i;
      s = segs()[idx];
      if (text !== s.text) setShown(s, text);
      if (!kind && s.speaker !== v.speaker) { s.speaker = v.speaker; s.ok = 1; delete s.unsure; }
    }
    const put = (k, x) => { if (Array.isArray(x) ? x.length : x) s[k] = x; else delete s[k]; };
    if (!kind) put("dir", v.dir);
    if (kind === "scene") { put("when", v.when); put("mood", v.mood); put("desc", v.desc.trim().replace(/^\((.*)\)$/s, "$1")); }
    if (kind === "music" && !stop) put("bgm", v.bgm);
    if (!kind) S.project.speakers[v.speaker] ??= "화자1";
    const added = isNew || CARD.fresh === s;  // 넣기로 끌어다 놓아 먼저 생긴 줄도 새 줄 (배역 맞추기가 누구인지 묻게)
    CARD.fresh = null;
    closeCard();
    if (S.undo.at(-1) === JSON.stringify(S.project)) { S.undo.pop(); renderUndo(); return; }  // 바뀐 게 없으면 되돌리기에 안 남긴다
    renderSpeakers();
    renderLines();
    renderScrubSegs();
    setActive(idx, isNew);
    setDirty(true);
    if (added && !kind && wzOn()) return wizShow(idx);  // 배역 맞추기 중이면 넣은 줄이 누구인지 바로 묻는다
    if (isNew && !kind) toast(`${fmt(CARD.t)}에 대사를 넣었어요 · 끝 시간은 타임라인에서 맞출 수 있어요`);
  }

  card.onclick = (e) => e.stopPropagation();  // 줄 클릭(재생)으로 번지지 않게
  card.onkeydown = (e) => {
    e.stopPropagation();  // 입력 중에는 재생 단축키가 먹지 않게
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") { e.preventDefault(); closeCard(); }
    else if (e.key === "Enter" && !e.shiftKey && e.target.tagName === "INPUT") { e.preventDefault(); commit(); }
    else if (e.altKey && /^Digit[1-9]$/.test(e.code) && !v.kind) {
      e.preventDefault();
      const id = ids[+e.code.slice(5) - 1];
      if (id) { v.speaker = id; draw(); focusMain(); }
    }
  };
  CARD.el = card;
  CARD.i = i;
  CARD.t = isNew ? t : seg.start;
  CARD.at = at;
  // 넣기로 막 만든 줄은 비어 있어도 밖을 누르거나 재생해도 그대로 (박스를 끌어 맞춘 뒤 쓸 수 있게). 빼기는 Esc · 취소
  CARD.out = () => (v.kind === "stop" || v.text.trim() ? commit() : CARD.fresh === seg && seg ? null : closeCard());
  draw();
  placeCard();
  card.scrollIntoView({ block: "nearest" });
  focusMain();
}
