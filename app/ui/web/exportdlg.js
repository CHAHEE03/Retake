/* ── 내보내기 (Premiere 내보내기 창 방식): 왼쪽 미리보기, 오른쪽 형식·옵션, 아래 파일 이름·폴더 ──
   옵션은 형식 묶음(doc=pdf·html, video, srt, txt)마다 settings.json 의 exportOpts 에 남는다.
   newdlg.js(scrubby, esc), edit.js(withProgress), settings.js(SET) 다음에 불러온다. */
const EXP_DEFAULT = {
  doc: { scene: true, act: true, effect: true, music: true,  // 넣기 탭 줄 종류 (안 넣은 대본엔 없으니 기본은 켬). dir = 대사 앞 감정
         cast: true, roles: true, dir: true, shots: true, times: false, num: false, highlight: true, breath: false,
         size: 15, spacing: 1.75, paper: "A4", margin: 16, range: "all" },
  video: { size: 20, pos: "bottom", outline: 1.6, names: false, quality: "normal", height: 0, range: "all", audio: "orig" },
  srt: { names: true, dirs: false },
  txt: { fmt: "name" },
  pack: { media: true },
};
const EXP_GROUP = { pdf: "doc", docx: "doc", html: "doc", md: "doc", video: "video", mov: "video", mkv: "video", srt: "srt", txt: "txt", pack: "pack" };
const EXP_SUFFIX = { pdf: " 대본.pdf", docx: " 대본.docx", mov: " 자막.mov", mkv: " 자막.mkv", html: " 대본.html", md: " 대본.md", video: " 자막.mp4", srt: ".srt", txt: ".txt", pack: " 작업.zip" };
const LITE_KINDS = ["pdf", "docx", "html", "md", "txt", "pack"];
const expKindOk = (k) => (isLite() && !LITE_KINDS.includes(k) ? "pdf" : k || "pdf");  // 라이트에서 영상·자막이면 인쇄용으로
const EXP_NAME = { pdf: "인쇄용", docx: "워드", mov: "편집용 영상", mkv: "무손실 영상", html: "웹페이지 대본", md: "마크다운", video: "자막 영상", srt: "자막 파일", txt: "텍스트", pack: "작업 묶음" };

// 옵션 칸: [종류, 키, 이름, ...]. only: 그 형식에서만 보인다
const EXP_UI = {
  doc: [
    ["sec", "넣기"],  // 자주 켜고 끄는 것만 보이고 나머지는 '더 보기'에 접는다
    ["chk", "num", "줄 번호"], ["chk", "times", "시간"],
    ["chk", "shots", "장면 사진", null, "pdf docx html"], ["chk", "roles", "배역 나누기"],
    ["chk", "cast", "등장인물 소개"],
    ["more", "더 보기"],
    ["chk", "scene", "# 장면"], ["chk", "act", "( ) 지문"], ["chk", "dir", "감정 (웃으며)"],
    ["chk", "effect", "E. 효과"], ["chk", "music", "M. 음악"], ["chk", "breath", "호흡 표시 /"],
    ["chk", "highlight", "내 대사 색칠", null, "pdf docx html"],
    ["sec", "배경 음악", null, null, "html"], ["bgmbox", null, null, null, "html"],
    ["sec", "범위"],
    ["seg", "range", "", [["all", "전체"], ["sel", "고른 줄"], ["me", "내 배역 장면"]]],
    ["sec", "모양", null, null, "pdf docx html"],
    ["num", "size", "글자 크기", { min: 11, max: 24, show: (v) => v + "px" }, "pdf docx html"],
    ["num", "spacing", "줄 간격", { min: 24, max: 50, k: 20, show: (v) => (v / 20).toFixed(2) }, "pdf docx html"],
    ["sel", "paper", "용지", [["A4", "A4"], ["B5", "B5"], ["letter", "Letter"]], "pdf docx"],
    ["num", "margin", "좌우 여백", { min: 6, max: 30, show: (v) => v + "mm" }, "pdf docx"],
  ],
  video: [
    ["sec", "자막"],
    ["num", "size", "글자 크기", { min: 10, max: 48 }],
    ["seg", "pos", "위치", [["bottom", "아래"], ["top", "위"]]],
    ["num", "outline", "테두리", { min: 0, max: 20, k: 5, show: (v) => (v / 5).toFixed(1) }],
    ["chk", "names", "이름 붙이기 (이름: 대사)"],
    ["sec", "소리"],
    ["seg", "audio", "", [["orig", "원본"], ["mr", "목소리 뺀 소리 (MR)"]]],
    ["sec", "화질"],
    ["seg", "quality", "인코딩", [["fast", "빠름"], ["normal", "보통"], ["high", "고화질"]], "video"],
    ["seg", "height", "해상도", [[0, "원본"], [1080, "1080p"], [720, "720p"], [480, "480p"]]],
    ["sec", "범위"],
    ["seg", "range", "", [["all", "전체"], ["sel", "고른 줄 구간"]]],
  ],
  srt: [["sec", "자막"], ["chk", "names", "이름 붙이기"], ["chk", "dirs", "감정 (웃으며)"]],
  pack: [["sec", "넣을 것"], ["chk", "media", "영상 · 배경 음악도 넣기 (다른 PC에서 바로 재생, 용량이 커요)"]],
  txt: [["sec", "형식"], ["seg", "fmt", "", [["name", "이름: 대사"], ["time", "시간 이름: 대사"], ["text", "대사만"]]],
      ],
};

const EXP = { kind: "pdf", opts: structuredClone(EXP_DEFAULT), dir: "", lang: null };
// 번역한 대본이면 어느 글로 내보낼지 (tr 번역문 / orig 원문 / both 같이). 처음엔 지금 대본 보기와 같게, 형식을 바꿔도 그대로
const expHasOrig = () => segs().some((s) => s.orig != null);
const expLang = () => (expHasOrig() ? EXP.lang || localStorage.getItem("origView") || "both" : "tr");
const expO = () => EXP.opts[EXP_GROUP[EXP.kind]];
const expBase = () => S.project.title || docName().replace(/\.[a-z0-9]{2,4}$/i, "");  // 저장 안 한 작업은 영상 이름에서 확장자를 뗀다

/* 범위: 고른 줄 / 내 배역 장면(내 대사 + 바로 앞 대사 = 신호) 만 남긴다. 장면 머리말은 남는 줄이 있을 때만 */
function expSegs(range) {
  const a = segs();
  if (range !== "sel" && range !== "me") return a;
  const keep = new Set();
  a.forEach((s, i) => {
    if (range === "sel" ? !S.sel.has(i) : s.kind || !isMe(s.speaker)) return;
    keep.add(i);
    if (range === "me") { let k = i - 1; while (k >= 0 && a[k].kind) k--; if (k >= 0) keep.add(k); }
  });
  let scene = -1;
  a.forEach((s, i) => { if (s.kind === "scene") scene = i; else if (keep.has(i) && scene >= 0) keep.add(scene); });
  return a.filter((_, i) => keep.has(i));
}
// 넣을 줄: 끈 종류(장면·지문·효과·음악)는 뺀다. 메모는 작업에서만 보이고 어떤 출력물에도 안 나간다
const keepKind = (s, o) => !s.kind || (s.kind !== "memo" && o[s.kind] !== false);
// 등장인물 칸 = 배역 나누기(구성표 + 이름 앞 기호 ㄱa) + 등장인물 소개(사진·소개). 끈 쪽만 비워서 보낸다
function castProj(o) {
  const p = { ...S.project };
  if (!o.roles) { p.schemes = []; p.readers = []; }
  if (!o.cast) p.cast = Object.fromEntries(Object.entries(p.cast || {}).map(([k, c]) => [k, { ...c, photo: "", desc: "" }]));
  return p;
}
// 파이썬에 보낼 작업과 옵션
function expJob(kind = EXP.kind, o = expO()) {
  // 줄 번호(no): 전체 대본에서 대사만 1, 2, 3 … (범위를 골라도 같은 번호)
  const no = new Map(segs().filter((s) => !s.kind).map((s, k) => [s.id, k + 1]));
  const proj = { ...castProj(o), segments: langSegs(expSegs(o.range), expLang()).filter((s) => keepKind(s, o)).map((s) => (s.kind ? s : { ...s, no: no.get(s.id) })) };
  const send = { ...o, cast: o.cast || o.roles, credit: SET.credit !== "off" };
  if (EXP_GROUP[kind] === "video") {
    send.duration = video.duration || 0;
    if (o.range === "sel") {
      const ls = proj.segments.filter((s) => !s.kind);
      if (ls.length) { send.start = Math.min(...ls.map((s) => s.start)); send.end = Math.max(...ls.map((s) => s.end)); }
    }
  }
  return { proj, send };
}

/* ── 열기 ── */
async function openExport(kind) {  // kind: 이 형식으로 열기 (메뉴 '작업 묶음 내보내기'). 버튼에서 부르면 이벤트가 와서 무시
  if (!S.project) return;
  const saved = SET.exportOpts || {};
  for (const g in EXP_DEFAULT) EXP.opts[g] = { ...EXP_DEFAULT[g], ...saved[g] };
  EXP.kind = expKindOk(typeof kind === "string" ? kind : SET.exportKind);
  for (const o of $("expKind").options) o.disabled = !!expKindOk(o.value) && expKindOk(o.value) !== o.value;
  EXP.dir = await api.export_dir(S.project.media_path);
  EXP.lang = null;  // 열 때마다 지금 대본 보기에서 시작
  $("expDlg").hidden = false;
  renderExpPresets();
  renderExp(true);
}
function closeExport() { $("expDlg").hidden = true; }

function renderExp(rename) {
  EXP.kind = expKindOk(EXP.kind);  // 프리셋이 영상·자막이어도 라이트에선 문서로
  $("expKind").value = EXP.kind;
  if (rename || !$("expName").value) $("expName").value = expBase() + EXP_SUFFIX[EXP.kind];
  else $("expName").value = $("expName").value.replace(/( 대본| 자막| 작업)?\.(pdf|docx|html|md|mp4|mov|mkv|srt|txt|zip)$/i, "") + EXP_SUFFIX[EXP.kind];
  $("expDir").textContent = "📁 " + EXP.dir;
  $("expDir").title = EXP.dir + " · 눌러서 바꾸기";
  renderExpOpts();
  expPreview();
}

function renderExpOpts() {
  const box = $("expOpts"), o = expO();
  box.innerHTML = "";
  if (expHasOrig()) box.append(expLangBox());
  let sec = null;
  for (const item of EXP_UI[EXP_GROUP[EXP.kind]]) {
    const [type, key, label, arg, only] = item;
    if (only && !only.split(" ").includes(EXP.kind)) continue;  // 그 형식에서만 보이는 칸
    if (type === "sec") {
      sec = document.createElement("details");
      sec.className = "sec";
      sec.open = true;
      sec.innerHTML = `<summary>${key}</summary>`;
      box.append(sec);
      continue;
    }
    if (type === "bgmbox") { sec.append(expBgmBox()); continue; }
    if (type === "more") {  // 접는 칸: 다음 칸들은 이 안으로. 꺼 둔 게 있으면 제목에 수를 보인다 (접혀 있어도 알게)
      const more = document.createElement("details"), keys = EXP_UI.doc.slice(EXP_UI.doc.indexOf(item) + 1).filter((x) => x[0] === "chk" && (!x[4] || x[4].split(" ").includes(EXP.kind))).map((x) => x[1]);
      const off = keys.filter((k) => k in o && !o[k] && (k !== "highlight" || (S.project.me || []).length)).length;
      more.className = "more";
      more.open = !!EXP.more;
      more.ontoggle = () => (EXP.more = more.open);
      more.innerHTML = `<summary>${key}${off ? ` <span class="note">${off}개 끔</span>` : ""}</summary>`;
      sec.append(more);
      sec = more;
      continue;
    }
    if (type === "chk") {  // 켜고 끄는 칸은 두 칸 격자로 모은다
      if (key === "highlight" && !(S.project.me || []).length) continue;  // 내 배역이 없으면 칠할 게 없다
      let grid = sec.lastElementChild;
      if (!grid?.classList.contains("chk-grid")) {
        grid = document.createElement("div");
        grid.className = "chk-grid";
        sec.append(grid);
      }
      grid.insertAdjacentHTML("beforeend", `<label class="chk"><input type="checkbox"> ${esc(label)}</label>`);
      const c = grid.lastElementChild.querySelector("input");
      c.checked = !!o[key];
      c.onchange = () => expSet(key, c.checked);
      continue;
    }
    const row = document.createElement("div");
    row.className = "row";
    if (type === "seg") {
      row.innerHTML = (label ? `<span class="k">${label}</span>` : "") + `<div class="seg">${arg.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join("")}</div>`;
      const seg = row.querySelector(".seg");
      seg.style.gridTemplateColumns = `repeat(${arg.length}, 1fr)`;
      for (const b of seg.children) {
        b.classList.toggle("on", String(o[key]) === b.dataset.v);
        b.onclick = () => {
          for (const x of seg.children) x.classList.toggle("on", x === b);
          expSet(key, typeof EXP_DEFAULT[EXP_GROUP[EXP.kind]][key] === "number" ? +b.dataset.v : b.dataset.v);
        };
      }
      if (key === "range") row.append(expRangeNote(o[key]));
    } else if (type === "sel") {
      row.innerHTML = `<span class="k">${label}</span><select>${arg.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select>`;
      const sel = row.querySelector("select");
      sel.value = o[key];
      sel.onchange = () => expSet(key, sel.value);
    } else if (type === "num") {
      row.innerHTML = `<span class="k">${label}</span><span class="num" tabindex="0"></span>`;
      const k = arg.k || 1;
      scrubby(row.querySelector(".num"), {
        min: () => arg.min, max: () => arg.max, get: () => Math.round(o[key] * k),
        set: (v) => expSet(key, v / k, true), show: arg.show || String,
      });
    }
    sec.append(row);
  }
}
// 번역한 대본: [번역문 | 원문 | 같이] + 알아 둘 것 (번역 안 된 줄 · 예전 번역 · 원문 칸이 빈 줄)
function expLangBox() {
  const sec = document.createElement("details"), v = expLang(), a = segs().filter((s) => !s.kind);
  sec.className = "sec";
  sec.open = true;
  sec.innerHTML = '<summary>글</summary><div class="row"><div class="seg" style="grid-template-columns:repeat(3,1fr)">'
    + [["tr", "번역문"], ["orig", "원문"], ["both", "같이"]].map(([k, t]) => `<button data-v="${k}"${k === v ? ' class="on"' : ""}>${t}</button>`).join("")
    + '</div></div><span class="note"></span>';
  sec.querySelector(".seg").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    EXP.lang = b.dataset.v;
    $("expPreset").value = "";
    renderExpOpts();
    expPreview();
  };
  const none = a.filter((s) => s.orig == null).length, stale = a.filter((s) => s.stale).length, cut = a.filter((s) => s.orig === "").length;
  sec.querySelector(".note").textContent = [
    v === "orig" ? "" : none && `번역 안 된 ${none}줄은 원문 그대로 나가요`,
    v === "orig" ? "" : stale && `원문이 바뀐 ${stale}줄은 예전 번역이에요 (주황 점)`,
    v === "orig" && cut ? `나눈 줄 ${cut}개는 원문이 앞줄에 있어 빠져요` : "",
  ].filter(Boolean).join(" · ");
  return sec;
}
// 범위 아래 한 줄: 지금 고른 줄 수 / 내 배역 수
function expRangeNote(range) {
  const n = expSegs(range).filter((s) => !s.kind).length;
  const p = document.createElement("span");
  p.className = "note";
  p.textContent = range === "all" ? "" : n ? `대사 ${n}줄` : range === "sel" ? "대본에서 줄을 먼저 골라 주세요" : "배역 패널에서 ☆로 내 배역을 정해 주세요";
  return p;
}

function expSet(key, value, keepOpts) {
  expO()[key] = value;
  expSave();
  if (!keepOpts) renderExpOpts();
  $("expPreset").value = "";
  expPreview();
}
function expSave() { saveSetting("exportOpts", EXP.opts); renderDocParts(); }

/* ── [대본] 보기를 출력물처럼: 문서 내보내기 옵션(글자 크기·줄 간격·지문·호흡·시간·강조·등장인물·출처)을 그대로 쓴다 ── */
const docOpts = () => ({ ...EXP_DEFAULT.doc, ...(SET.exportOpts || {}).doc, credit: SET.credit !== "off" });
let docSeq = 0;
async function renderDocParts() {
  const panel = $("lines").closest(".panel"), o = docOpts();
  panel.style.setProperty("--doc-fs", o.size + "px");
  panel.style.setProperty("--doc-lh", o.spacing);
  panel.classList.toggle("doc-no-dir", !o.dir);
  panel.classList.toggle("doc-no-br", !o.breath);
  panel.classList.toggle("doc-no-hl", !o.highlight);
  panel.classList.toggle("doc-times", !!o.times);
  for (const k of ["scene", "act", "effect", "music"]) panel.classList.toggle("doc-no-" + k, o[k] === false);  // 안 나가는 줄은 흐리게
  panel.classList.toggle("doc-num", !!o.num);
  if (!S.project || !isDocView() || !$("docHead")) return;
  const seq = ++docSeq, r = await api.doc_parts(castProj(o), { ...o, cast: o.cast || o.roles });
  if (seq !== docSeq || !r?.css) return;  // 오류면 머리·꼬리 없이
  for (const [id, part] of [["docHead", r.head], ["docFoot", r.foot]]) {
    const el = $(id);
    if (el) (el.shadowRoot || el.attachShadow({ mode: "open" })).innerHTML = `<style>${r.css}</style>${part}`;
  }
}

$("expKind").onchange = () => { EXP.kind = $("expKind").value; renderExp(false); };
$("expDir").onclick = async () => {
  const d = await api.pick_folder(EXP.dir);
  if (d) { EXP.dir = d; renderExp(false); }
};
$("expClose").onclick = $("expCancel").onclick = closeExport;
$("btnExport").onclick = quickExport;
$("btnExportMore").onclick = openExport;
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("expDlg").hidden) closeExport();
  if (e.ctrlKey && e.code === "KeyE" && S.project && !$("editor").hidden) { e.preventDefault(); e.shiftKey ? openExport() : quickExport(); }
});

/* ── 미리보기 ── */
let expTimer = 0, expSeq = 0;
function expPreview() {
  clearTimeout(expTimer);
  expTimer = setTimeout(drawExpPreview, 200);  // 숫자를 끄는 동안 너무 자주 만들지 않게
}
async function drawExpPreview() {
  const view = $("expView"), seq = ++expSeq, kind = EXP.kind, o = expO();
  const { proj, send } = expJob();
  const lines = proj.segments.filter((s) => !s.kind);
  if (EXP_GROUP[kind] === "video") {
    view.className = "exp-view vid";
    view.innerHTML = '<canvas></canvas><div class="sub"></div>';
    const cv = view.querySelector("canvas"), w = video.videoWidth || 16, h = video.videoHeight || 9;
    cv.width = 640; cv.height = Math.round(640 * h / w);
    try { cv.getContext("2d").drawImage(video, 0, 0, cv.width, cv.height); } catch {}
    const at = lines.find((s) => s.end >= video.currentTime) || lines[0];
    const sub = view.querySelector(".sub");
    sub.textContent = at ? (o.names ? spkName(at.speaker) + ": " : "") + at.text.replace(/\s*\/\s*/g, " ") + (at.sub ? "\n" + at.sub.replace(/\s*\/\s*/g, " ") : "") : "자막 예시";
    // 자막 크기는 영상 높이 288을 기준으로 한 값이라 미리보기 높이에 맞춰 줄인다
    requestAnimationFrame(() => {
      const ph = cv.getBoundingClientRect().height;
      sub.style.fontSize = (o.size * ph / 288).toFixed(1) + "px";
      sub.style.webkitTextStroke = `${(o.outline * ph / 288).toFixed(2)}px #000`;
      sub.style[o.pos === "top" ? "top" : "bottom"] = (24 * ph / 288).toFixed(1) + "px";
    });
    const len = send.end ? send.end - (send.start || 0) : video.duration || 0;
    $("expSum").textContent = `길이 ${fmt(len)} · ${o.height && video.videoHeight > o.height ? o.height + "p" : (video.videoHeight || "?") + "p"} · 자막 ${lines.length}줄`
      + (kind === "video" ? "" : " · 편집용 원본이라 파일이 아주 커요")
      + (video.videoWidth ? "" : " · 영상이 없는 파일은 만들 수 없어요");
    return;
  }
  const r = kind === "pack" ? await api.export_preview(kind, S.project, S.projectPath, o) : await api.export_preview(kind, proj, S.projectPath, send);
  if (seq !== expSeq) return;  // 그사이 옵션이 또 바뀌었다
  if (r.error) { view.className = "exp-view"; view.textContent = r.error; return; }
  if (r.html) {
    view.className = "exp-view doc";
    view.innerHTML = "<iframe sandbox title=\"미리보기\"></iframe>";
    view.querySelector("iframe").srcdoc = r.html;
    const shots = (r.html.match(/<img class="s"/g) || []).length;
    $("expSum").textContent = `대사 ${lines.length}줄 · 사진 ${shots}장 · 약 ${Math.max(1, Math.round(r.html.length / 1024))}KB`;
  } else {
    view.className = "exp-view text";
    view.innerHTML = "<pre></pre>";
    view.firstChild.textContent = r.text.split("\n").slice(0, 80).join("\n");
    $("expSum").textContent = `${lines.length}줄`;
  }
}

/* ── 내보내기 ── */
async function doExport(kind, o, path) {
  // 작업 묶음은 고른 범위·옵션 없이 지금 작업 그대로 (다른 PC에서 이어서 작업)
  const { proj, send } = kind === "pack" ? { proj: S.project, send: o } : expJob(kind, o);
  if (!proj.segments.some((s) => !s.kind)) return toast(o.range === "me" ? "내 배역 대사가 없어요" : "내보낼 대사가 없어요", true);
  const run = (overwrite) => api.export_to(kind, proj, S.projectPath, send, path, overwrite);
  const stage = EXP_GROUP[kind] === "video" ? "자막 입히는 중" : { pdf: "PDF 만드는 중", pack: "작업 묶는 중" }[kind];
  const wrap = (overwrite) => stage ? withProgress(baseName(path), stage, () => run(overwrite)) : run(overwrite);
  let r = await wrap(false);
  if (r.exists) {
    if (!(await ask("같은 이름의 파일이 있어요. 바꿀까요?", { text: baseName(path), ok: "바꾸기", danger: true }))) return;
    r = await wrap(true);
  }
  if (r.error) return toast(r.error, true);
  closeExport();
  toast(`${baseName(r.path)} 파일로 내보냈어요`, false, { label: "폴더 열기", fn: () => api.open_folder(r.path) });
}
$("expGo").onclick = () => {
  let name = $("expName").value.trim().replace(/[\\/:*?"<>|]/g, "");
  const ext = EXP_SUFFIX[EXP.kind].split(".").pop();
  if (!name) return toast("파일 이름을 적어 주세요", true);
  if (!name.toLowerCase().endsWith("." + ext)) name += "." + ext;
  saveSetting("exportKind", EXP.kind);  // 창에서 고른 형식이 다음 빠른 내보내기의 기본이 된다
  doExport(EXP.kind, expO(), EXP.dir.replace(/[\\/]$/, "") + "\\" + name);
};
$("expName").onkeydown = (e) => { if (e.key === "Enter") $("expGo").click(); e.stopPropagation(); };

// 빠른 내보내기: 창 없이 설정의 기본 형식 + 마지막 옵션으로
async function quickExport() {
  if (!S.project) return;
  const kind = expKindOk(SET.exportKind), g = EXP_GROUP[kind];
  const o = { ...EXP_DEFAULT[g], ...(SET.exportOpts || {})[g] };
  const dir = await api.export_dir(S.project.media_path);
  doExport(kind, o, dir.replace(/[\\/]$/, "") + "\\" + expBase() + EXP_SUFFIX[kind]);
}
// 버튼 글자에 기본 형식을 보여 준다
function renderExportBtn() { $("btnExport").textContent = `${EXP_NAME[expKindOk(SET.exportKind)] || "인쇄용"} 내보내기`; }
renderExportBtn();

/* ── 프리셋: settings.json 의 exportPresets {이름: {kind, o}} ── */
function renderExpPresets() {
  const ps = SET.exportPresets || {};
  $("expPreset").innerHTML = '<option value="">사용자 설정</option>'
    + Object.keys(ps).map((k) => `<option value="${esc(k)}">${esc(k)} · ${EXP_NAME[ps[k].kind]}</option>`).join("");
  const cur = JSON.stringify([EXP.kind, expO()]);
  $("expPreset").value = Object.keys(ps).find((k) => JSON.stringify([ps[k].kind, ps[k].o]) === cur) ?? "";
  $("expPresetDel").disabled = !$("expPreset").value;
}
$("expPreset").onchange = () => {
  const p = (SET.exportPresets || {})[$("expPreset").value];
  if (!p) return;
  EXP.kind = p.kind;
  EXP.opts[EXP_GROUP[p.kind]] = { ...EXP_DEFAULT[EXP_GROUP[p.kind]], ...structuredClone(p.o) };
  expSave();
  renderExp(false);
  $("expPreset").value = Object.keys(SET.exportPresets).find((k) => SET.exportPresets[k] === p);
  $("expPresetDel").disabled = false;
};
$("expPresetSave").onclick = async () => {
  const name = await ask("프리셋 이름", { text: "예: 연습용 PDF 큰 글씨", ok: "저장", value: $("expPreset").value });
  if (!name?.trim()) return;
  await saveSetting("exportPresets", { ...(SET.exportPresets || {}), [name.trim()]: { kind: EXP.kind, o: structuredClone(expO()) } });
  renderExpPresets();
  toast(`프리셋 "${name.trim()}" 저장됨`);
};
$("expPresetDel").onclick = async () => {
  const ps = { ...(SET.exportPresets || {}) };
  delete ps[$("expPreset").value];
  await saveSetting("exportPresets", ps);
  renderExpPresets();
};

// 자체 점검: 범위 거르기
(() => {
  const keep = S.project, sel = S.sel;
  S.project = { me: ["A"], segments: [{ kind: "scene", text: "1" }, { speaker: "B", text: "b" }, { speaker: "A", text: "a" },
    { kind: "scene", text: "2" }, { speaker: "B", text: "c" }] };
  S.sel = new Set([4]);
  console.assert(expSegs("me").map((s) => s.text).join() === "1,b,a", "expSegs me", expSegs("me"));
  console.assert(expSegs("sel").map((s) => s.text).join() === "2,c", "expSegs sel");
  S.project = keep; S.sel = sel;
})();

// 배경 음악: ▶M. 줄마다 음악 파일을 붙인다. 웹페이지 대본 안에 같이 담겨서, 줄 앞 ▶ 를 누르면 뒤에서 재생된다
function expBgmBox() {
  const box = document.createElement("div");
  box.className = "exp-bgm";
  const ms = segs().filter((s) => s.kind === "music" && !["", "■"].includes((s.text || "").trim()));
  if (!ms.length) box.innerHTML = `<p class="hint">대본에 ▶M. 줄이 없어요. 대본 보기의 "+ 추가"에서 M. 음악으로 먼저 넣어 주세요.</p>`;
  for (const s of ms) {
    const row = document.createElement("div");
    row.className = "eb-row";
    row.innerHTML = `<span class="eb-t"></span><span class="eb-f"></span><button class="btn sm"></button>`;
    row.querySelector(".eb-t").textContent = "▶M. " + s.text;
    row.querySelector(".eb-f").textContent = s.bgm ? baseName(s.bgm) : "";
    const b = row.querySelector("button");
    b.textContent = s.bgm ? "빼기" : "파일 넣기…";
    b.onclick = async () => {
      if (s.bgm) { snap(); delete s.bgm; }
      else {
        const r = await api.pick_audio();
        if (!r) return;
        if (r.error) return toast(r.error, true);
        snap();
        s.bgm = r.path;
      }
      setDirty(true);
      renderExpOpts();
      expPreview();
    };
    box.append(row);
  }
  if (ms.length) box.insertAdjacentHTML("beforeend", `<p class="hint">파일이 웹페이지 안에 같이 담겨요 (용량이 그만큼 커져요). 인쇄용에는 들어가지 않아요.</p>`);
  return box;
}
