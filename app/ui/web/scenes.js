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
    m.innerHTML = '<span class="sm-list">' + (bits ? `<span class="sm-tag">${esc(bits)}</span>` : "") + (seg.desc ? `<span class="sm-desc">(${esc(seg.desc)})</span>` : "") + "</span>"
      // 대본 보기: 출력물처럼 '(상황)' 굵게, 다음 줄 '분위기 · …' (시간은 장소 옆에)
      + '<span class="sm-doc">' + (seg.desc ? `<span class="sm-desc">(${esc(seg.desc)})</span>` : "")
      + ((seg.mood || []).length ? `<span class="sm-mood">분위기 · ${esc(seg.mood.join(" · "))}</span>` : "") + "</span>";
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
// 감정·지문 (감정 칸): 누르면 (웃으며) 가 붙고 다시 누르면 빠진다. 여러 개는 쉼표로.
// 묶음마다 앞 DIR_SHOW 개만 먼저 보이고 나머지는 "+ 더 보기" (자주 쓰는 순서로 둔다)
const DIR_GROUPS = [
  ["감정", ["웃으며", "울먹이며", "화나서", "놀라서", "비웃으며", "비꼬듯", "슬프게", "들떠서", "겁먹고", "당황해서", "짜증 내며", "애원하듯", "단호하게", "담담하게", "머뭇거리며", "부끄러워하며"]],
  ["말투·소리", ["속삭이듯", "외치며", "다급하게", "혼잣말", "작게", "한숨", "크게 숨 들이쉬고", "중얼중얼", "떨리는 목소리", "숨차게", "느리게", "졸린 듯", "취해서"]],
  ["상황·기호", ["멀리서", "동시에", "회상", "N", "E", "F", "OL", "뒤돌아", "먹으면서", "달리면서", "힘쓰며"]],
];
const DIR_SHOW = 6;
const DIR_TIP = { N: "내레이션", E: "화면 밖 · 입이 안 보여요", F: "필터 · 전화·무전·TV 소리", OL: "겹침 · 앞 대사가 끝나기 전에 (시간이 겹치면 자동)",
  뒤돌아: "입이 안 보여요 · 길이가 자유로워요", 동시에: "다른 사람과 같이", 회상: "지난 장면의 목소리" };
// 효과 기본 목록 (효과 카드에서 누르면 그 글로 바로 넣는다). 소리 파일은 없다 (대본 표시용)
const EFFECT_GROUPS = [
  ["생활", ["문 열림", "문 닫힘", "노크", "발소리", "초인종", "전화벨", "진동", "알람", "시계 째깍", "TV 소리"]],
  ["사람", ["웅성웅성", "박수", "환호", "비명", "군중 발소리"]],
  ["바깥·날씨", ["차 소리", "경적", "브레이크", "사이렌", "비", "천둥", "바람", "새소리", "파도"]],
  ["사건", ["총소리", "폭발", "유리 깨짐", "쿵", "때리는 소리"]],
];
// 대사 없는 사람 소리: 그 화자의 대사 "(기침)" 으로 넣는다 (성우가 내는 소리라 효과가 아니라 대사)
const SOUND_LINES = ["기침", "웃음", "비웃음", "한숨", "숨", "헉"];
const isSoundLine = (text) => /^\(.+\)$/.test((text || "").trim());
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
  clearSel();  // 대본 보기는 읽고 고치는 곳이라 여러 줄 선택 막대를 안 쓴다
  $("viewSeg").closest(".panel").classList.toggle("doc", v === "doc");
  for (const b of $("viewSeg").children) b.classList.toggle("on", b.dataset.v === v);
  window.renderDocParts?.();  // 제목·등장인물·맺음말 (exportdlg.js)
}
$("viewSeg").onclick = (e) => {
  const v = e.target.closest("button")?.dataset.v;
  if (!v) return;
  setLinesView(v);
  saveSetting("linesView", v);
  if (S.active >= 0) document.querySelector(`.line[data-i="${S.active}"]`)?.scrollIntoView({ block: "center" });
};
setLinesView("list");
