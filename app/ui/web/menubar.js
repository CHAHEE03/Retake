/* ── 위쪽 메뉴 막대: 파일 · 보기 · 재생 · 도구 · 도움말 (+ 설정 버튼) ──
   메뉴가 하나 열려 있으면 다른 이름 위로 마우스만 옮겨도 그 메뉴로 바뀐다. 다른 스크립트 다음에 불러온다. */
const MB = { open: null };
const noProj = () => !S.project || $("editor").hidden;

async function saveAs() {
  if (!S.project) return;
  const r = await api.save_project(S.project, null);
  if (r.error) return toast(r.error, true);
  if (!r.path) return;
  S.projectPath = r.path;
  setDirty(false);
  setSaveState("저장됨");
  renderTitle();
  toast(`${baseName(r.path)} 로 저장했어요`);
}
async function openProjectPick() {
  const p = await api.pick_project();
  if (p) openProjectPath(p);
}

/* 메뉴는 켜고 끄는 옵션 · 파일 · 대본 전체에 한 번에 하는 일만. 화면 버튼·단축키로 하는 일(재생, 대사 추가 등)은 넣지 않는다
   (단축키는 설정 › 단축키 목록 KEYS). 일반 모드에선 전문가 기능을 회색 대신 아예 뺀다 (pro: true), hide: 이 대본엔 없는 기능 */
const ck = (on, label) => (on ? "✓ " : "") + label;
function menuItems(name) {
  const np = noProj(), lite = isLite();
  const a = np ? [] : segs(), hasOrig = a.some((s) => s.orig != null), view = localStorage.getItem("origView") || "both";
  const me = np ? [] : S.project.me || [], ko = np || (S.project.language || "ko") === "ko";  // 한국어 대본은 번역 항목을 뺀다
  const items = {
    file: [
      { label: "새 대본 만들기…", key: "Ctrl+N", fn: () => openNew() },
      { label: "작업 열기…", key: "Ctrl+O", fn: openProjectPick },
      ...(MB.recent || []).filter((r) => r.exists).slice(0, 5).map((r) => ({ label: r.name, cls: "sub", fn: () => openProjectPath(r.path), disabled: r.path === S.projectPath })),
      { label: "작업 관리…", fn: () => openProjects() },
      "hr",
      { label: "저장", key: "Ctrl+S", fn: () => save(), disabled: np },
      { label: "다른 이름으로 저장…", key: "Ctrl+Shift+S", fn: saveAs, disabled: np },
      "hr",
      { label: `빠른 내보내기 (${EXP_NAME[expKindOk(SET.exportKind)] || "인쇄용"})`, key: "Ctrl+E", fn: quickExport, disabled: np },
      { label: "내보내기…", key: "Ctrl+Shift+E", fn: openExport, disabled: np },
      { label: "작업 묶음 내보내기 (다른 PC로)…", fn: () => openExport("pack"), disabled: np },
    ],
    view: [
      { label: ck(lite, "일반 모드"), fn: () => lite || $("btnMode").click() },
      { label: ck(!lite, "전문가 모드"), fn: () => lite && $("btnMode").click() },
      "hr",
      { label: ck(captionOn, "영상 위 자막"), key: "C", fn: toggleCaption, disabled: np },
      { label: ck(S.meOnly, "내 배역만 강조 · 나머지 대사 흐리게") + (me.length ? "" : " (☆ 로 내 배역부터)"), disabled: np || !me.length, fn: () => { S.meOnly = !S.meOnly; renderSpeakers(); } },
      ...(hasOrig ? ["hr", ...[["tr", "번역문"], ["orig", "원문"], ["both", "번역문 · 원문 같이"]].map(([v, t]) => ({ label: ck(view === v, t), fn: () => setOrigView(v) }))] : []),
    ],
    play: [
      { label: ck(S.loop, "한 줄 반복"), key: "L", fn: toggleLoop, disabled: np },
      { label: ck(S.returnOn, "멈추면 제자리로"), key: "R", fn: toggleReturn, disabled: np },
      "hr",
      { label: ck(S.voiceOff, "목소리 빼고 듣기 (MR)"), key: "V", fn: toggleVoiceOff, disabled: np },
      { label: ck(me.length > 0 && me.every((id) => TK.mute.has(id)), "내 배역 목소리 빼기 · 상대 대사만 들으며 연습") + (me.length ? "" : " (☆ 로 내 배역부터)"), disabled: np || !me.length, fn: toggleMeMute },
      { label: ck(video.muted, "소리 끄기"), key: "M", fn: toggleMute, disabled: np },
      { label: "화자 트랙 M·S 모두 풀기", pro: true, disabled: np || (!TK.mute.size && !TK.solo.size), fn: () => { TK.mute.clear(); TK.solo.clear(); renderTracks(); } },
    ],
    tools: [
      { label: `고친 줄 전체 시간 맞추기 (${a.filter(needAlign).length}줄)`, disabled: np || !a.some(needAlign), fn: redoChanged },
      { label: `번역 안 된 줄 전체 번역 (${a.filter(needTr).length}줄)`, hide: ko, disabled: np || !a.some(needTr), fn: () => translateRun(a.flatMap((s, k) => needTr(s) ? [k] : [])) },
      { label: "원문으로 모두 되돌리기…", hide: ko, disabled: np || !hasOrig, fn: () => { clearSel(); revertOrig(); } },
      { label: "모든 대사 장면 캡처", disabled: np, fn: () => autoShot() },
      { label: "장면 번호 다시 매기기", disabled: np || !a.some((s) => s.kind === "scene"), fn: renumberScenes },
      "hr",
      { label: "이름 붙인 목소리로 화자 다시 나누기…" + (np || namedSpeakers().length >= 2 ? "" : " (화자 이름을 둘 이상 붙이면)"), disabled: np || namedSpeakers().length < 2, fn: respeak },
      { label: "줄 없는 화자 지우기", disabled: np || !emptySpeakers().length, fn: dropEmptySpeakers },
      { label: "배역 맞추기 처음부터 다시…", disabled: np || !a.some((s) => s.ok), fn: () => { wizStart(); $("wizReset").click(); } },
    ],
    help: [
      { label: "기능 둘러보기", key: "F1", fn: () => openHelp() },
      { label: "단축키 목록", fn: () => openSettings("keys") },
      "hr",
      { label: "업데이트 확인 · Retake 정보", fn: () => openSettings("about") },
      { label: "기록 파일(log.txt) 보기 · 문제 알릴 때", fn: () => api.open_log() },
    ],
  }[name];
  return items.filter((it) => !it.hide && !(lite && it.pro)).filter((it, k, l) => !(it === "hr" && (k === 0 || l[k - 1] === "hr")));
}

async function openMbar(btn) {
  MB.open = btn.dataset.m;
  for (const b of $("mbar").children) b.classList.toggle("on", b === btn);
  openMenu(btn, menuItems(MB.open));
  $("spkMenu").classList.add("mb");
  if (MB.open === "file" && window.pywebview) {
    MB.recent = await api.recent_list();
    if (MB.open === "file" && !$("spkMenu").hidden) openMenu(btn, menuItems("file"));
  }
}
function closeMbar() {
  MB.open = null;
  for (const b of $("mbar").children) b.classList.remove("on");
  $("spkMenu").classList.remove("mb");
}
$("mbar").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  e.stopPropagation();
  if (b.dataset.m === "settings") { $("spkMenu").hidden = true; return openSettings(); }  // 설정은 메뉴 없이 바로
  if (MB.open === b.dataset.m && !$("spkMenu").hidden) { $("spkMenu").hidden = true; return closeMbar(); }
  openMbar(b);
};
$("mbar").onmouseover = (e) => {
  const b = e.target.closest("button");
  if (b && b.dataset.m !== "settings" && MB.open && MB.open !== b.dataset.m && !$("spkMenu").hidden) openMbar(b);
};
// 메뉴가 닫히면(항목 클릭·바깥 클릭·Esc) 막대 강조도 끈다
new MutationObserver(() => { if ($("spkMenu").hidden && MB.open) closeMbar(); })
  .observe($("spkMenu"), { attributes: true, attributeFilter: ["hidden"] });

document.addEventListener("keydown", (e) => {
  if (!e.ctrlKey || document.querySelector(".modal:not([hidden])") || !$("overlay").hidden) return;
  if (e.code === "KeyN") { e.preventDefault(); openNew(); }
  if (e.code === "KeyO") { e.preventDefault(); openProjectPick(); }
  if (e.code === "KeyS" && e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); saveAs(); }
}, true);

// 설정 › 단축키: 모든 단축키 (메뉴에는 옵션만 있어서 여기가 단축키를 찾는 곳). [이름, 키, 전문가만]
const KEYS = [
  ["새 대본 만들기", "Ctrl+N"], ["작업 열기", "Ctrl+O"], ["저장", "Ctrl+S"], ["다른 이름으로 저장", "Ctrl+Shift+S"],
  ["빠른 내보내기", "Ctrl+E"], ["내보내기", "Ctrl+Shift+E"],
  ["되돌리기", "Ctrl+Z"], ["다시 하기", "Ctrl+Y"], ["검색", "Ctrl+F"],
  ["재생 / 멈춤", "Space"], ["이전 대사 / 다음 대사", "↑ ↓"], ["0.1초 뒤로 / 앞으로", "← →"], ["1초 뒤로 / 앞으로", "Shift + ← →"],
  ["한 줄 반복", "L"], ["멈추면 제자리로", "R"], ["영상 위 자막", "C"], ["소리 끄기", "M"], ["목소리 빼고 듣기 (MR)", "V"],
  ["대사 추가", "N"], ["화자 바꾸기 (0: 새 화자)", "0~9"], ["지우기", "Del"], ["? 줄 화자 맞음 (다음 ? 줄로)", "Enter"],
  ["시작을 재생 위치로", "I"], ["대사 시작 0.05초 조정", "Alt + ← →"],
  ["끝을 재생 위치로", "O", 1], ["대사 끝 0.05초 조정", "Ctrl + ← →", 1], ["재생 위치에서 나누기", "S", 1],
  ["기능 둘러보기", "F1"], ["설정", "Ctrl+,"],
];
function renderKeys() {
  $("keysList").innerHTML = KEYS.map(([t, k, pro]) => `<li><span>${t}${pro ? " (전문가)" : ""}</span><kbd>${k}</kbd></li>`).join("");
}
