/* ── 새 대본 만들기: 왼쪽 원본, 오른쪽 설정. 숫자는 Adobe식 끌어서 바꾸기 ── */

const NEW_DEFAULT = { lang: "ko", quality: "정확", speakers: 0, schemes: [] };
const loadJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
let NEW = { ...NEW_DEFAULT, ...loadJSON("newLast", {}), quality: "정확" };  // 정확도는 지난번 값 대신 늘 정확으로 시작
const saveNew = () => { try { localStorage.setItem("newLast", JSON.stringify(NEW)); } catch {} };

/* 끌어서 바꾸는 숫자: 좌우 끌기(8px당 1), 클릭하면 입력, 휠·↑↓로 1씩 */
function scrubby(el, { min, max, get, set, show = String }) {
  const put = (v) => { v = Math.max(min(), Math.min(max(), Math.round(v))); if (v !== get()) set(v); el.textContent = show(get()); };
  el.textContent = show(get());
  el.onpointerdown = (e) => {
    if (e.button || el.querySelector("input")) return;
    const x0 = e.clientX, v0 = get();
    let moved = false;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (m) => {
      const d = Math.round((m.clientX - x0) / 8);
      if (Math.abs(m.clientX - x0) > 3) moved = true;
      if (moved) put(v0 + d);
    };
    el.onpointerup = () => {
      el.onpointermove = el.onpointerup = null;
      if (!moved) edit();
    };
  };
  el.onwheel = (e) => { e.preventDefault(); put(get() + (e.deltaY < 0 ? 1 : -1)); };
  el.onkeydown = (e) => {
    if (e.target !== el) return;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") { e.preventDefault(); put(get() + 1); }
    if (e.key === "ArrowDown" || e.key === "ArrowLeft") { e.preventDefault(); put(get() - 1); }
    if (e.key === "Enter") { e.preventDefault(); edit(); }
  };
  function edit() {
    const inp = document.createElement("input");
    inp.value = get();
    inp.inputMode = "numeric";
    el.textContent = "";
    el.append(inp);
    inp.select();
    const done = (ok) => { const v = parseInt(inp.value, 10); inp.onblur = null; inp.remove(); if (ok && !isNaN(v)) put(v); else el.textContent = show(get()); el.focus(); };
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); };
    inp.onblur = () => inp.isConnected && done(true);
  }
  el.refresh = () => { el.textContent = show(get()); };
}

/* ── 열고 닫기 ── */
function openNew(path) {
  $("newDlg").hidden = false;
  renderNew();
  if (path) setFile(path);
}
function closeNew() { $("newDlg").hidden = true; }

async function setFile(path) {
  S.file = path;
  S.fileInfo = null;
  $("drop").hidden = true;
  $("src").hidden = false;
  $("srcName").textContent = baseName(path);
  $("srcName").title = path;
  $("srcInfo").innerHTML = "<dt>정보</dt><dd>읽는 중…</dd>";
  $("srcThumb").innerHTML = '<svg><use href="#i-wave"/></svg>';
  $("srcWarn").hidden = true;
  $("btnConvert").disabled = false;
  renderEst();
  const r = await api.media_info(path);
  if (S.file !== path) return;  // 그사이 다른 파일을 골랐다
  if (r.error) { $("srcInfo").innerHTML = ""; $("srcWarn").textContent = r.error; $("srcWarn").hidden = false; return; }
  S.fileInfo = r;
  if (r.thumb) $("srcThumb").innerHTML = `<img src="${r.thumb}" alt="">`;
  const rows = [
    ["길이", r.duration ? fmt(r.duration) : "알 수 없음"],
    r.width && ["화면", `${r.width}×${r.height}` + (r.fps ? ` · ${+r.fps.toFixed(2)}fps` : "")],
    ["소리", r.acodec ? `${r.acodec} · ${(r.rate / 1000).toFixed(1)}kHz · ${{ mono: "모노", stereo: "스테레오" }[r.channels] || r.channels}` : "없음"],
    ["크기", r.size >= 1e9 ? (r.size / 1e9).toFixed(2) + "GB" : Math.round(r.size / 1e6) + "MB"],
  ].filter(Boolean);
  $("srcInfo").innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("");
  const warn = !r.acodec ? "소리가 없는 파일 같아요. 대사를 인식할 수 없어요."
    : r.height && r.height < 480 ? "화질이 낮아요. 대본 사진이 흐릴 수 있지만 대사 인식에는 영향 없어요." : "";
  $("srcWarn").textContent = warn;
  $("srcWarn").hidden = !warn;
  $("btnConvert").disabled = !r.acodec;
  renderEst();
}
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

$("newClose").onclick = $("ndCancel").onclick = closeNew;
$("btnPick").onclick = $("btnRepick").onclick = async () => {
  const p = await api.pick_media();
  if (p) setFile(p);
};

/* ── 설정 ── */
function renderNew() {
  $("ndLang").value = NEW.lang;
  for (const b of $("ndQuality").children) b.classList.toggle("on", b.dataset.v === NEW.quality);
  $("ndSpeakers").refresh();
  renderReaders();
  renderPresets();
  renderEst();
}
function changed() { saveNew(); renderPresets(); renderEst(); }

$("ndLang").onchange = (e) => { NEW.lang = e.target.value; changed(); };
$("ndQuality").onclick = (e) => {
  const v = e.target.closest("button")?.dataset.v;
  if (!v) return;
  NEW.quality = v;
  for (const b of $("ndQuality").children) b.classList.toggle("on", b === e.target.closest("button"));
  changed();
};
scrubby($("ndSpeakers"), {
  min: () => 0, max: () => 20, get: () => NEW.speakers,
  set: (v) => { NEW.speakers = v; changed(); }, show: (v) => (v ? v + "명" : "자동"),
});

// 대략 걸리는 시간: 영상 길이 × 품질별 배수 (shortcut: 고정 배수, 실제 측정값이 쌓이면 PC별로 보정)
const EST = { 빠름: 0.15, 보통: 0.3, 정확: 0.7 };
function renderEst() {
  const d = S.fileInfo?.duration;
  if (!d) { $("ndEst").textContent = "대본은 문서\\Retake 에 자동 저장돼요"; return; }
  const m = Math.max(1, Math.round((d * EST[NEW.quality]) / 60));
  $("ndEst").textContent = `예상 ${m}분 안팎 · PC 성능에 따라 달라요`;
}

/* 배역 구성 줄: ① 남 [2] 여 [1] ㄱㄴㄷ▾ × */
const CIRCLED = "①②③";
function renderReaders() {
  const box = $("ndReaders");
  box.innerHTML = "";
  if (!NEW.schemes.length) box.innerHTML = '<p class="rd-empty">없음 · 대본만 만들어요</p>';
  NEW.schemes.forEach((sc, n) => {
    const row = document.createElement("div");
    row.className = "rd";
    row.innerHTML = `<span class="rd-n">${CIRCLED[n]}</span>
      <span class="k">남</span><span class="num" tabindex="0"></span>
      <span class="k">여</span><span class="num" tabindex="0"></span>
      <select title="대사 앞에 붙는 기호">${STYLES.map((s) => `<option value="${s}">${STYLE_NAMES[s]}</option>`).join("")}</select>
      <button class="ib sm" title="이 구성 빼기"><svg><use href="#i-x"/></svg></button>`;
    const [men, women] = row.querySelectorAll(".num");
    const cap = () => CODE_SETS[sc.style].length;
    scrubby(men, { min: () => (sc.women ? 0 : 1), max: () => cap() - sc.women, get: () => sc.men, set: (v) => { sc.men = v; changed(); } });
    scrubby(women, { min: () => (sc.men ? 0 : 1), max: () => cap() - sc.men, get: () => sc.women, set: (v) => { sc.women = v; changed(); } });
    const sel = row.querySelector("select");
    sel.value = sc.style;
    sel.onchange = () => {
      const other = NEW.schemes.find((x) => x !== sc && x.style === sel.value);
      if (other) other.style = sc.style;  // 기호가 겹치면 서로 바꾼다
      sc.style = sel.value;
      const over = sc.men + sc.women - cap();
      if (over > 0) sc.men = Math.max(0, sc.men - over);
      changed();
      renderReaders();
    };
    row.querySelector("button").onclick = () => { NEW.schemes.splice(n, 1); changed(); renderReaders(); };
    box.append(row);
  });
  $("ndAddReader").disabled = NEW.schemes.length >= STYLES.length;
}
$("ndAddReader").onclick = () => {
  const style = STYLES.find((s) => !NEW.schemes.some((x) => x.style === s));
  if (!style) return;
  NEW.schemes.push({ men: 2, women: 1, style });
  changed();
  renderReaders();
};

/* ── 프리셋: 지금 설정 묶음에 이름 붙여 두기 ── */
const presets = () => loadJSON("newPresets", {});
function renderPresets() {
  const ps = presets();
  const cur = JSON.stringify(pick(NEW));
  const name = Object.keys(ps).find((k) => JSON.stringify(pick(ps[k])) === cur);
  $("ndPreset").innerHTML = '<option value="">사용자 설정</option><option value="*">기본</option>'
    + Object.keys(ps).map((k) => `<option value="${esc(k)}">${esc(k)}</option>`).join("");
  $("ndPreset").value = name ?? (cur === JSON.stringify(pick(NEW_DEFAULT)) ? "*" : "");
  $("ndPresetDel").disabled = !name;
}
const pick = (x) => ({ lang: x.lang, quality: x.quality, speakers: x.speakers, schemes: x.schemes });
$("ndPreset").onchange = (e) => {
  const v = e.target.value;
  if (!v) return;
  NEW = structuredClone(pick(v === "*" ? NEW_DEFAULT : presets()[v]));
  saveNew();
  renderNew();
};
$("ndPresetSave").onclick = async () => {
  const name = await ask("프리셋 이름", { ok: "저장", value: $("ndPreset").value && $("ndPreset").value !== "*" ? $("ndPreset").value : "" });
  if (!name?.trim()) return;
  const ps = presets();
  ps[name.trim()] = structuredClone(pick(NEW));
  try { localStorage.setItem("newPresets", JSON.stringify(ps)); } catch {}
  renderPresets();
  toast(`프리셋 "${name.trim()}" 저장됨`);
};
$("ndPresetDel").onclick = () => {
  const ps = presets(), k = $("ndPreset").value;
  if (!(k in ps)) return;
  delete ps[k];
  try { localStorage.setItem("newPresets", JSON.stringify(ps)); } catch {}
  renderPresets();
};

// 자체 점검: 끌어서 바꾸기 범위
(() => {
  const el = document.createElement("span");
  let v = 3;
  scrubby(el, { min: () => 0, max: () => 5, get: () => v, set: (x) => { v = x; } });
  el.onwheel({ preventDefault() {}, deltaY: -1 }); el.onwheel({ preventDefault() {}, deltaY: -1 }); el.onwheel({ preventDefault() {}, deltaY: -1 });
  console.assert(v === 5 && el.textContent === "5", "scrubby clamp", v);
})();
