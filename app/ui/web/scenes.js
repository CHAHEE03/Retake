/* ── 장면 정보: '# 장소' 줄에 시간 · 상황 · 분위기를 붙인다 ──
   seg.text 장소, seg.when 시간, seg.desc 상황 설명, seg.mood 분위기[]. 대본 문서에는
   '# 장소 (시간)' 아래 '(상황)' 과 '분위기 · …' 로 들어간다 (export.py _scene_html). app.js, edit.js 다음에 불러온다 */
const SCENE_WHEN = ["아침", "낮", "저녁", "밤", "새벽"];
const SCENE_MOOD = ["잔잔한", "따뜻한", "설레는", "유쾌한", "긴장된", "급박한", "슬픈", "쓸쓸한", "비장한", "몽환적인", "무서운", "화난"];

// 대본 목록의 장면 줄 아래 한 줄 요약. 아무것도 없으면 넣으라는 안내
function sceneMeta(seg) {
  const m = document.createElement("button");
  m.className = "scn-meta";
  m.title = "장면 정보 (시간 · 상황 · 분위기)";
  const bits = [seg.when, (seg.mood || []).join(", ")].filter(Boolean).join(" · ");
  if (bits || seg.desc) {
    m.innerHTML = (bits ? `<span class="sm-tag">${esc(bits)}</span>` : "") + (seg.desc ? `<span class="sm-desc">(${esc(seg.desc)})</span>` : "");
  } else {
    m.classList.add("empty");
    m.textContent = "+ 시간 · 상황 · 분위기";
  }
  return m;
}

const isDocView = () => $("viewSeg").closest(".panel").classList.contains("doc");
// 음악 줄(▶M.)의 배경 음악 들어보기 (카드에서)
let bgmAudio = null;
function stopBgm() {
  bgmAudio?.pause();
  bgmAudio = null;
}
// 감정·지문 칩 (카드에서): 누르면 (웃으며) 가 붙고 다시 누르면 빠진다. 여러 개는 쉼표로
const DIR_PRESET = ["웃으며", "한숨", "울먹이며", "화나서", "속삭이듯", "놀라서", "다급하게", "비꼬듯", "혼잣말", "크게 숨 들이쉬고"];
const dirParts = (dir) => (dir || "").split(/\s*,\s*/).filter(Boolean);
function toggleDir(dir, v) {
  const p = dirParts(dir);
  return (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]).join(", ");
}
console.assert(toggleDir("", "한숨") === "한숨" && toggleDir("웃으며, 한숨", "웃으며") === "한숨"
  && toggleDir("한숨", "웃으며") === "한숨, 웃으며" && toggleDir("한숨", "한숨") === "", "toggleDir");

/* ── 대본 보기 [목록 | 대본]: 같은 줄들을 인쇄용 모양으로 (CSS .p-script.doc). 고치기·단축키는 목록과 같다 ── */
function setLinesView(v) {
  closeCard();
  $("btnAddLine").textContent = v === "doc" ? "+ 추가" : "+ 대사";
  $("btnAddLine").title = v === "doc" ? "재생 위치에 대사 · 장면 · 효과 · 음악 · 메모 넣기 (N)" : "재생 위치의 앞뒤 대사 사이에 대사 넣기 (N)";
  clearSel();  // 대본 보기는 읽고 고치는 곳이라 여러 줄 선택 막대를 안 쓴다
  $("viewSeg").closest(".panel").classList.toggle("doc", v === "doc");
  for (const b of $("viewSeg").children) b.classList.toggle("on", b.dataset.v === v);
}
$("viewSeg").onclick = (e) => {
  const v = e.target.closest("button")?.dataset.v;
  if (!v) return;
  setLinesView(v);
  saveSetting("linesView", v);
  if (S.active >= 0) document.querySelector(`.line[data-i="${S.active}"]`)?.scrollIntoView({ block: "center" });
};
setLinesView("list");
