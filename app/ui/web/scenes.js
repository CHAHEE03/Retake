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

let lineBox = null;
function closeLineBox() {
  stopBgm();
  lineBox?.remove();
  lineBox = null;
}
// 바깥을 누르면 닫는다. 펼치기 버튼은 다시 누르면 닫히도록 여기서 빼고 openLineBox 가 처리한다
document.addEventListener("mousedown", (e) => { if (lineBox && !e.target.closest('.scene-info, [data-act="edit"]')) closeLineBox(); }, true);

const isDocView = () => $("viewSeg").closest(".panel").classList.contains("doc");
function openLineBox(i) {
  const seg = segs()[i], open = lineBox?.closest(".line");
  closeDraft();  // 한 번에 한 작업만
  if (open && +open.dataset.i === i) return closeLineBox();  // 같은 버튼을 다시 누르면 닫기
  if (seg.kind === "scene") openSceneInfo(i);
  else if (seg.kind === "music" && seg.text.trim() !== "■") openMusicInfo(i);
  else if (!seg.kind) openDirInfo(i);
}

/* 음악 줄(▶M.): 배경 음악 파일을 붙이고 바로 들어 본다. 웹페이지 대본에서 줄 앞 ▶ 로 틀 수 있다 */
let bgmAudio = null;
function stopBgm() {
  bgmAudio?.pause();
  bgmAudio = null;
}
function openMusicInfo(i) {
  closeLineBox();
  const seg = segs()[i], body = rowBody(i);
  if (!body) return;
  const box = document.createElement("div");
  box.className = "scene-info music-info";
  const refresh = () => {  // 줄에 보이는 ♪ 파일 이름
    body.querySelector(".bgm-meta")?.remove();
    if (seg.bgm) body.querySelector(".acts").before(bgmMeta(seg));
    setDirty(true);
  };
  const pick = async () => {
    const r = await api.pick_audio();
    if (!r) return;
    if (r.error) return toast(r.error, true);
    stopBgm();
    snap();
    seg.bgm = r.path;
    refresh();
    draw();
  };
  const play = async () => {
    if (bgmAudio) { stopBgm(); return draw(); }
    const url = await api.bgm_url(seg.bgm);
    if (!url) return toast("음악 파일을 찾지 못했어요. 다시 골라 주세요", true);
    video.pause();
    bgmAudio = new Audio(url);
    bgmAudio.onended = () => { bgmAudio = null; draw(); };
    bgmAudio.play().catch(() => {});
    draw();
  };
  const draw = () => {
    box.innerHTML = '<div class="chips"><span class="si-label">배경 음악</span></div><p class="mi-hint"></p>';
    const c = box.firstChild;
    const btn = (label, fn, cls = "") => {
      const b = document.createElement("button");
      b.textContent = label;
      b.className = cls;
      b.onclick = fn;
      c.append(b);
    };
    if (seg.bgm) {
      btn(bgmAudio ? "❚❚ 멈춤" : "▶ 듣기", play, "on");
      c.append(Object.assign(document.createElement("span"), { className: "mi-f", textContent: baseName(seg.bgm) }));
      btn("바꾸기…", pick);
      btn("빼기", () => { stopBgm(); snap(); delete seg.bgm; refresh(); draw(); });
    } else btn("파일 넣기…", pick, "on");
    box.querySelector(".mi-hint").textContent = "웹페이지 대본으로 내보내면 이 줄 앞 ▶ 로 틀 수 있어요 (인쇄용에는 안 들어가요)";
  };
  draw();
  box.onclick = (e) => e.stopPropagation();
  body.querySelector(".acts").after(box);
  lineBox = box;
  box.scrollIntoView({ block: "nearest" });
}

/* 감정·지문 칩: 대사를 누르면 그 아래에 뜬다. 칩을 누르면 (웃으며) 가 붙고 다시 누르면 빠진다. 여러 개는 쉼표로 */
const DIR_PRESET = ["웃으며", "한숨", "울먹이며", "화나서", "속삭이듯", "놀라서", "다급하게", "비꼬듯", "혼잣말", "크게 숨 들이쉬고"];
const dirParts = (dir) => (dir || "").split(/\s*,\s*/).filter(Boolean);
function toggleDir(dir, v) {
  const p = dirParts(dir);
  return (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]).join(", ");
}
console.assert(toggleDir("", "한숨") === "한숨" && toggleDir("웃으며, 한숨", "웃으며") === "한숨"
  && toggleDir("한숨", "웃으며") === "한숨, 웃으며" && toggleDir("한숨", "한숨") === "", "toggleDir");

function openDirInfo(i) {
  closeLineBox();
  const seg = segs()[i], body = rowBody(i);
  if (!body) return;
  const box = document.createElement("div");
  box.className = "scene-info dir-info";
  box.innerHTML = '<div class="chips"></div>';
  const list = box.firstChild;
  let snapped = false;
  const set = (dir) => {
    if (!snapped) { snap(); snapped = true; }
    if (dir) seg.dir = dir; else delete seg.dir;
    setDirty(true);
    body.querySelector(".dir")?.remove();
    if (seg.dir) body.prepend(dirEl(seg));
    draw();
  };
  const draw = () => {
    list.textContent = "";
    const label = document.createElement("span");
    label.className = "si-label";
    label.textContent = "감정·지문";
    list.append(label);
    for (const v of new Set([...DIR_PRESET, ...dirParts(seg.dir)])) {
      const b = document.createElement("button");
      b.textContent = v;
      b.classList.toggle("on", dirParts(seg.dir).includes(v));
      b.onclick = () => set(toggleDir(seg.dir, v));
      list.append(b);
    }
    const add = document.createElement("input");
    add.className = "si-add";
    add.spellcheck = false;
    add.placeholder = "+ 직접 (Enter)";
    add.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Escape") return closeLineBox();
      const v = add.value.replace(/^\(|\)$/g, "").trim();
      if (e.key !== "Enter" || e.isComposing || !v) return;
      if (!dirParts(seg.dir).includes(v)) set(toggleDir(seg.dir, v));
      list.querySelector(".si-add").focus();
    };
    list.append(add);
  };
  draw();
  box.onclick = (e) => e.stopPropagation();
  body.querySelector(".acts").after(box);
  lineBox = box;
  box.scrollIntoView({ block: "nearest" });
}

// 장소는 제목(# 줄)을 눌러 고친다. 여기서는 상황 한 줄 + 고른 칩, + 를 누르면 나머지 칩이 펼쳐진다
function openSceneInfo(i) {
  closeLineBox();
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
    if (e.key === "Escape" || (e.key === "Enter" && !e.isComposing)) { e.preventDefault(); closeLineBox(); }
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
        if (e.key === "Escape") return closeLineBox();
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
  lineBox = box;
  box.scrollIntoView({ block: "nearest" });
  desc.focus();
}

/* ── 대본 보기 [목록 | 대본]: 같은 줄들을 인쇄용 모양으로 (CSS .p-script.doc). 고치기·단축키는 목록과 같다 ── */
function setLinesView(v) {
  closeLineBox();
  closeDraft();
  $("btnAddLine").textContent = v === "doc" ? "+ 추가" : "+ 대사";
  $("btnAddLine").title = v === "doc" ? "재생 위치에 대사 · 장면 · 효과 · 음악 · 메모 넣기 (N)" : "재생 위치의 앞뒤 대사 사이에 대사 넣기 (N)";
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
