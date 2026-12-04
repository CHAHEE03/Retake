"use strict";
/* 배역 맞추기: 대사 순서대로 한 줄씩 들으며 답한다.
   - 기계가 나눈 화자(목소리 묶음)를 처음 들으면 "누구인가요?" → 이름 적기 / 이미 정한 인물
   - 그 뒤 같은 묶음 줄은 "기훈인가요?" → 예(Enter) / 아니요(N) / 인물 버튼을 눌러 바로 다른 인물
   답한 줄은 s.ok, 묶음 → 인물은 S.project.wiz, 인물 순서(숫자키 1, 2…)는 S.project.order */
const WZ = { k: -1, ask: false, marks: [] };  // marks: 답할 때마다 남긴 되돌리기 칸 (Backspace 가 답만 되돌리게)
const wzMap = () => (S.project.wiz ??= {});
const wzOn = () => !$("wiz").hidden;

function wizStart() {
  if (!segs().some((s) => !s.kind)) return toast("대사 줄이 없어요");
  S.project.order ??= [];
  WZ.marks = [];
  WZ.k = -1;
  $("wiz").hidden = false;
  $("editor").classList.add("wiz-on");
  wizShow();
}

function wizStop() {
  $("wiz").hidden = true;
  $("editor").classList.remove("wiz-on");
  video.pause();
  // 다 옮겨져 빈 목소리 묶음은 지운다
  const sp = S.project.speakers, o = S.project.order || [];
  for (const id of Object.keys(wzMap())) if (id in sp && !o.includes(id) && !segs().some((s) => s.speaker === id)) { delete sp[id]; delete S.project.cast?.[id]; }
  rerenderAll();
}

// t: 이 줄을 묻는다 (방금 넣은 줄). 없으면 아직 안 답한 첫 줄
// quiet: 대본·타임라인에서 고친 걸 칸에 다시 그리기만 (재생 · 포커스 · 쓰던 이름 그대로)
// re: 이미 답한 줄을 다시 맞추기 (대본에서 그 줄의 화자를 눌렀을 때). 아직 안 답한 줄이면 그 줄로 건너가 평소처럼 묻는다
function wizShow(t, quiet, re) {
  const k = t ?? segs().findIndex((s) => !s.kind && !s.ok);
  if (!quiet) WZ.jump = !!re && k >= 0 && !segs()[k].ok;
  if (WZ.jump) re = false;
  if (k < 0) return wizDone(quiet);
  if (!quiet || segs()[k] !== WZ.seg) WZ.no = false;  // 다른 줄로 넘어가면 "아니요" 상태는 풀린다
  if (!quiet) WZ.editSeg = null;
  WZ.k = k;
  WZ.seg = segs()[k];
  WZ.added = t != null;
  if (!quiet) WZ.re = !!re && t != null;
  const s = segs()[k], all = segs().filter((x) => !x.kind), sp = S.project.speakers;
  // 바로 앞 대사가 같은 목소리 묶음(vc: 답하기 전 화자)이고 이미 답했으면 그 답을 짐작으로:
  // 기계가 2 2 2 로 붙인 이어진 줄은 첫 줄을 1로 고치면 뒤 줄도 1인 경우가 많다
  const prev = segs().slice(0, k).reverse().find((x) => !x.kind);
  const run = prev?.ok && (prev.vc ?? prev.speaker) === (s.vc ?? s.speaker) && prev.speaker in sp ? prev.speaker : null;
  // 짐작: 다시 맞추기면 지금 화자, 아니면 이어진 줄 → 목소리 묶음의 답 → 이미 정한 인물로 바뀌어 있으면 그 인물
  const to = (WZ.guess = WZ.re ? s.speaker : run ?? wzMap()[s.speaker] ?? ((S.project.order || []).includes(s.speaker) ? s.speaker : undefined));
  $("wizProg").textContent = `${all.filter((x) => x.ok).length + 1} / ${all.length}`;
  // 지금 줄만 크게 (앞뒤 흐름은 아래 대본에서 보인다)
  const ctx = $("wizCtx"), ls = segs().map((x, j) => j).filter((j) => !segs()[j].kind), at = ls.indexOf(k);
  ctx.textContent = "";
  for (const j of ls.slice(at, at + 1)) {
    const li = document.createElement("li"), c = document.createElement("span"), x = segs()[j];
    li.className = j === k ? "cur" : "";
    c.className = "chip";
    if (x.ok) setChip(c, x.speaker); else c.textContent = "";
    const t = document.createElement("span");
    t.className = "txt";
    t.textContent = x.text;
    t.title = "눌러서 대사 쓰기 (Enter 끝, Esc 취소)";
    t.onclick = () => startEdit(t, j);
    li.append(c, t);
    ctx.append(li);
  }
  const added = t != null && !WZ.re && !WZ.jump;  // 넣기로 막 넣은 줄
  WZ.ask = added || WZ.no || !(to in S.project.speakers);  // 처음 듣는 목소리면 바로 "누구인가요?"
  // 이름은 글씨 대신 대본·타임라인과 같은 색 배역 표시로
  const chip = (id) => { const c = document.createElement("span"); c.className = "chip"; setChip(c, id); if (castOf(id).gender) c.append(` · ${castOf(id).gender}`); return c; };
  const q = $("wizQ");
  q.textContent = "";
  if (WZ.re && !WZ.no) q.append("다시 맞추기 · ", chip(to), " 맞나요?");
  else if (added) q.append("넣은 대사예요. 누구인가요?");
  else if (WZ.no) q.append("그럼 누구인가요?");
  else if (WZ.ask) q.append(chip(s.speaker), " 처음 듣는 목소리예요. 누구인가요?");
  else q.append(chip(to), " 인가요?");
  wizRender(quiet);
  if (quiet) return;
  playOnce(k);
  document.querySelector(`.line[data-i="${k}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
}

// 다 맞춘 뒤: 닫지 않고 이 상태가 기본. 대본에서 화자를 눌러 다시 맞추기 · 넣은 줄 묻기 · 처음부터는 그대로 된다
function wizDone(quiet) {
  const n = segs().filter((x) => !x.kind).length;
  // 다 맞추면 화자 번호를 대사 많은 순으로 다시 매긴다 (1번 = 주인공). 다시 맞추기로 분량이 바뀌어도 따라간다
  const re = renumberSpeakers();
  if (!quiet && WZ.k >= 0 && !WZ.re) toast("모든 줄의 배역을 맞췄어요" + (re ? " · 화자 번호를 대사 많은 순으로 다시 매겼어요" : ""));
  Object.assign(WZ, { k: -1, seg: null, ask: false, no: false, re: false, added: false, editSeg: null });
  $("wizProg").textContent = `${n} / ${n} ✓`;
  $("wizCtx").textContent = "";
  $("wizQ").textContent = "모든 줄을 맞췄어요 · 대본에서 줄의 화자를 누르면 그 줄을 다시 맞춰요";
  wizRender(true);
  $("wizYN").hidden = true;
  if (!quiet) document.activeElement?.blur();
}

// Space: 질문 줄을 듣고 그 줄 끝에서 멈춘다 (줄 밖이면 줄 처음부터).
// 다른 줄의 시간을 고치는 중이면 그 줄로. Esc(또는 답하기)로 고치기를 끝내면 다시 질문 줄로
function wizPlay() {
  const s = WZ.editSeg && segs().includes(WZ.editSeg) ? WZ.editSeg : WZ.seg;
  if (!video.paused || !s || !segs().includes(s)) return togglePlay();
  if (video.currentTime < s.start || video.currentTime >= s.end - 0.05) video.currentTime = s.start;
  togglePlay();
  S.stopAt = s.end;
}

// 타임라인 · I/O · Alt/Ctrl+←→ 로 시간을 고친 줄 (edit.js commitLine 이 부른다)
function wizEditing(s) {
  if (!wzOn() || s === WZ.seg) return;
  if (WZ.editSeg !== s) toast("이 줄을 고치는 중이에요 · Space 는 이 줄만 · 다 고치면 Esc 로 질문 줄로");
  WZ.editSeg = s;
}

// 대본·타임라인·화자 칸에서 고치면 바로 따라 그린다 (renderLines · startEdit 끝에서 부른다)
function wizRefresh() {
  if (!wzOn()) return;
  const k = segs().indexOf(WZ.seg);  // 줄을 넣고 지우면 번호가 밀리니 줄 자체로 찾는다
  wizShow(WZ.added && k >= 0 && (WZ.re || !segs()[k].ok) ? k : undefined, true);
}

// 다시 맞추기: 배역 맞추기 중 대본에서 줄의 화자를 누르면 그 줄을 다시 묻는다. 답하면 하던 곳으로 돌아간다
document.addEventListener("click", (e) => {
  const chip = wzOn() && e.target.closest("#lines .line .chip");
  if (!chip) return;
  e.stopPropagation();
  e.preventDefault();
  wizShow(+chip.closest(".line").dataset.i, false, true);
}, true);

function wizRender(quiet) {
  $("wizYN").hidden = WZ.ask;
  $("wizAsk").hidden = !WZ.ask;
  const box = $("wizPick");
  box.textContent = "";
  spkIds().filter((id) => (S.project.order || []).includes(id)).forEach((id) => {  // 정한 인물을 번호(대사 많은) 순으로
    const b = document.createElement("button");
    b.className = "btn sm";
    b.style.setProperty("--c", color(id));
    const n = document.createElement("span");
    n.className = "n";
    n.textContent = segs().filter((x) => x.ok && x.speaker === id).length + "줄";
    // 성별: 보이기만 한다. 바꾸는 곳은 배역 칸 하나
    const c = castOf(id), g = document.createElement("span");
    g.className = "g";
    g.textContent = c.gender || "성별?";
    b.title = "눌러서 이 사람으로";
    b.append(spkName(id), g, n);
    b.onclick = () => wizAnswer(id);
    box.append(b);
  });
  if (quiet) return;  // 대본에서 고치는 중이면 포커스를 뺏지 않는다
  $("wizName").value = "";
  if (WZ.ask) $("wizName").focus(); else document.activeElement?.blur();
}

// to: 인물 id | { name } (새 인물). 단역도 따로 몰지 않고 한 사람씩 나눈다
function wizAnswer(to) {
  const s = segs()[WZ.k];
  if (!s) return;
  snap();
  const sp = S.project.speakers, map = wzMap(), order = S.project.order;
  const first = !(map[s.speaker] in sp);
  if (typeof to === "object") {
    // 처음 듣는 묶음이면 그 묶음 자체가 이 인물이 된다 (색·성별 유지), 아니면 새 화자
    const id = first && !order.includes(s.speaker) ? s.speaker : newSpeaker();
    sp[id] = to.name;
    order.push(id);
    to = id;
  }
  if (first) map[s.speaker] = to;
  s.vc ??= s.speaker;  // 기계가 붙였던 화자 (이어진 줄 짐작에 쓴다)
  s.speaker = to;
  s.ok = 1;
  delete s.unsure;
  WZ.marks.push(S.undo.at(-1));
  rerenderAll();
  setDirty(true);
  wizShow();
}

function wizNo() {
  WZ.ask = WZ.no = true;
  $("wizQ").textContent = "그럼 누구인가요?";
  wizRender();
}

// 바로 앞 답만 되돌린다. 그 뒤에 다른 걸 고쳤으면 (Ctrl+Z 로 이미 되돌렸거나) 엉뚱한 걸 되돌리지 않게 멈춘다
function wizBack() {
  while (WZ.marks.length && !S.undo.includes(WZ.marks.at(-1))) WZ.marks.pop();  // Ctrl+Z 로 이미 되돌린 답
  if (!WZ.marks.length) return toast("이번에 답한 줄이 없어요");
  if (WZ.marks.at(-1) !== S.undo.at(-1)) return toast("답한 뒤에 다른 걸 고쳤어요 · Ctrl+Z 로 하나씩 되돌려 주세요");
  WZ.marks.pop();
  undo();
  wizShow();
}

$("btnWiz").onclick = wizStart;
$("wizClose").onclick = wizStop;
$("wizYes").onclick = () => wizAnswer(WZ.guess);
$("wizNo").onclick = wizNo;
$("wizAgain").onclick = () => playOnce(WZ.k);
$("wizBack").onclick = wizBack;
// 처음부터 다시: 답한 표시(s.ok)와 목소리 묶음 → 인물 짝만 지운다. 정한 인물과 바뀐 화자는 그대로
$("wizReset").onclick = async () => {
  const n = segs().filter((s) => s.ok).length;
  if (n && !(await ask("배역 맞추기를 처음부터 다시 할까요?", { ok: "다시 하기",
    text: `답한 ${n}줄의 확인 표시가 지워지고 첫 줄부터 다시 물어요.\n정한 인물과 지금 화자는 그대로예요. Ctrl+Z로 되돌릴 수 있어요.` }))) return;
  snap();
  for (const s of segs()) delete s.ok;
  S.project.wiz = {};
  WZ.marks = [];
  rerenderAll();
  setDirty(true);
  wizShow();
};

// 떠 있는 동안 키는 여기서 먼저 받는다 (뒤 화면의 숫자키·Enter 와 겹치지 않게)
addEventListener("keydown", (e) => {
  if (!wzOn() || document.querySelector(".modal:not([hidden])")) return;
  if (e.target.isContentEditable || (e.target.matches?.("input, textarea, select") && e.target !== $("wizName"))) return;  // 대사 고치는 중
  const inp = e.target === $("wizName"), typed = inp && $("wizName").value.trim();
  let f = null;
  if (e.key === "Escape" && WZ.re) f = () => wizShow();  // 다시 맞추기 그만두고 하던 곳으로
  else if (e.key === "Escape") f = WZ.editSeg ? () => { WZ.editSeg = null; clearSel(); toast("질문 줄로 돌아왔어요"); playOnce(WZ.k); } : wizStop;
  else if (WZ.k < 0 && e.code !== "Space" && e.key !== "Backspace") return;  // 다 맞춘 상태: 물을 줄이 없다
  else if (e.key === "Enter" && typed) f = () => wizAnswer({ name: typed });
  else if (typed || (e.target.matches?.("input, textarea, [contenteditable]") && !inp)) return;  // 이름 적는 중
  else if (e.key === "Enter" && !WZ.ask) f = $("wizYes").onclick;
  else if (e.code === "KeyN" && !WZ.ask) f = wizNo;
  else if (/^(Digit|Numpad)[0-9]$/.test(e.code) && !inp) f = () => {};  // 숫자로는 고르지 않는다 (뒤 화면 숫자키 = 화자 바꾸기로도 안 새게)
  else if (e.code === "Space") f = wizPlay;
  else if (e.code === "KeyR" && !inp) f = $("wizAgain").onclick;  // 이름 칸에선 R 자리가 한글 ㄱ 이라 안 가로챈다
  else if (e.key === "Backspace") f = wizBack;  // ←→ 는 평소처럼 0.1초 옮기기
  if (!f) return;
  e.preventDefault();
  e.stopPropagation();
  f();
}, true);
