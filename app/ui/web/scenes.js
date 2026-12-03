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

let sceneBox = null;
function closeSceneInfo() {
  sceneBox?.remove();
  sceneBox = null;
}
document.addEventListener("mousedown", (e) => { if (sceneBox && !e.target.closest(".scene-info")) closeSceneInfo(); }, true);

function openSceneInfo(i) {
  closeSceneInfo();
  const seg = segs()[i], body = rowBody(i);
  if (!body) return;
  const box = document.createElement("div");
  box.className = "scene-info";
  box.innerHTML = `
    <label class="si-row"><span>장소</span><input class="si-place" placeholder="예: 아스트레아의 유스티티아 지역"></label>
    <div class="si-row"><span>시간</span><div class="chips si-when"></div></div>
    <label class="si-row top"><span>상황</span><textarea class="si-desc" rows="3" placeholder="예: 많은 자동 수기 인형 여성들이 오고 있다."></textarea></label>
    <div class="si-row top"><span>분위기</span><div><div class="chips si-mood"></div>
      <input class="si-add" placeholder="직접 넣기 (Enter)"></div></div>
    <p class="hint">Esc 또는 바깥을 누르면 닫혀요 · 대본 문서에는 "# 장소 (시간)" 아래 (상황)과 분위기가 들어가요</p>`;
  const place = box.querySelector(".si-place"), desc = box.querySelector(".si-desc");
  place.value = seg.text === NEW_TEXT.scene ? "" : seg.text;
  desc.value = seg.desc || "";
  let snapped = false;
  const changed = () => {
    if (!snapped) { snap(); snapped = true; }
    setDirty(true);
    fillTxt(body.querySelector(".txt"), seg.text);
    body.querySelector(".scn-meta").replaceWith(sceneMeta(seg));
  };
  place.oninput = () => { seg.text = place.value.trim() || NEW_TEXT.scene; changed(); };
  desc.oninput = () => {
    const v = desc.value.trim().replace(/^\((.*)\)$/s, "$1");  // 괄호는 대본에서 붙인다
    if (v) seg.desc = v; else delete seg.desc;
    changed();
  };
  const chips = (el, list, on, toggle) => {
    el.textContent = "";
    for (const v of list) {
      const b = document.createElement("button");
      b.textContent = v;
      b.classList.toggle("on", on(v));
      b.onclick = () => { toggle(v); changed(); chips(el, list, on, toggle); };
      el.append(b);
    }
  };
  const drawWhen = () => chips(box.querySelector(".si-when"), SCENE_WHEN, (v) => seg.when === v,
    (v) => { if (seg.when === v) delete seg.when; else seg.when = v; });
  const drawMood = () => chips(box.querySelector(".si-mood"), [...new Set([...SCENE_MOOD, ...(seg.mood || [])])],
    (v) => (seg.mood || []).includes(v),
    (v) => { const m = new Set(seg.mood || []); m.has(v) ? m.delete(v) : m.add(v); seg.mood = [...m]; if (!m.size) delete seg.mood; });
  drawWhen();
  drawMood();
  const add = box.querySelector(".si-add");
  add.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Escape") return closeSceneInfo();
    if (e.key !== "Enter" || e.isComposing || !add.value.trim()) return;
    seg.mood = [...new Set([...(seg.mood || []), add.value.trim()])];
    add.value = "";
    changed();
    drawMood();
  };
  for (const el of [place, desc]) el.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Escape") closeSceneInfo();
    else if (e.key === "Enter" && el === place && !e.isComposing) { e.preventDefault(); desc.focus(); }
  };
  box.onclick = (e) => e.stopPropagation();
  body.append(box);
  sceneBox = box;
  box.scrollIntoView({ block: "nearest" });
  (place.value ? desc : place).focus();
}

/* ── 대본 보기 [목록 | 대본]: 같은 줄들을 인쇄용 모양으로 (CSS .p-script.doc). 고치기·단축키는 목록과 같다 ── */
function setLinesView(v) {
  if (v === "doc") clearSel();  // 대본 보기는 읽고 고치는 곳이라 여러 줄 선택 막대를 안 쓴다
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
