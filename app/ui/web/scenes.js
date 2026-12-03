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

// 장소는 제목(# 줄)을 눌러 고친다. 여기서는 상황 한 줄 + 고른 칩, + 를 누르면 나머지 칩이 펼쳐진다
function openSceneInfo(i) {
  closeSceneInfo();
  const seg = segs()[i], body = rowBody(i);
  if (!body) return;
  const box = document.createElement("div");
  box.className = "scene-info";
  box.innerHTML = `<input class="si-desc" spellcheck="false" placeholder="상황 (예: 많은 자동 수기 인형 여성들이 오고 있다.)"><div class="chips si-chips"></div>`;
  const desc = box.querySelector(".si-desc"), list = box.querySelector(".si-chips");
  desc.value = seg.desc || "";
  let snapped = false, more = false;
  const changed = () => {
    if (!snapped) { snap(); snapped = true; }
    setDirty(true);
    body.querySelector(".scn-meta").replaceWith(sceneMeta(seg));
  };
  desc.oninput = () => {
    const v = desc.value.trim().replace(/^\((.*)\)$/s, "$1");  // 괄호는 대본에서 붙인다
    if (v) seg.desc = v; else delete seg.desc;
    changed();
  };
  desc.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Escape" || (e.key === "Enter" && !e.isComposing)) { e.preventDefault(); closeSceneInfo(); }
  };
  const chip = (v, on, toggle) => {
    const b = document.createElement("button");
    b.textContent = v;
    b.classList.toggle("on", on);
    b.onclick = () => { toggle(); changed(); draw(); };
    list.append(b);
  };
  const draw = () => {
    list.textContent = "";
    for (const v of SCENE_WHEN) if (more || seg.when === v) chip(v, seg.when === v, () => { if (seg.when === v) delete seg.when; else seg.when = v; });
    if (more) list.append(Object.assign(document.createElement("i"), { className: "si-sep" }));
    for (const v of new Set([...SCENE_MOOD, ...(seg.mood || [])])) {
      const on = (seg.mood || []).includes(v);
      if (more || on) chip(v, on, () => { const m = new Set(seg.mood || []); m.has(v) ? m.delete(v) : m.add(v); seg.mood = [...m]; if (!m.size) delete seg.mood; });
    }
    if (more) {
      const add = document.createElement("input");
      add.className = "si-add";
      add.spellcheck = false;
      add.placeholder = "직접 넣기 (Enter)";
      add.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === "Escape") return closeSceneInfo();
        if (e.key !== "Enter" || e.isComposing || !add.value.trim()) return;
        seg.mood = [...new Set([...(seg.mood || []), add.value.trim()])];
        changed();
        draw();
        list.querySelector(".si-add").focus();
      };
      list.append(add);
    }
    const t = document.createElement("button");
    t.className = "si-more";
    t.textContent = more ? "접기" : seg.when || seg.mood?.length ? "+" : "+ 시간 · 분위기";
    t.onclick = () => { more = !more; draw(); };
    list.append(t);
  };
  draw();
  box.onclick = (e) => e.stopPropagation();
  body.querySelector(".scn-meta").after(box);
  sceneBox = box;
  box.scrollIntoView({ block: "nearest" });
  desc.focus();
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
