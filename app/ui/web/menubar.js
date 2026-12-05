/* ── 위쪽 메뉴 막대 (Adobe식): 파일 · 편집 · 재생 · 도움말. 모든 기능을 단축키와 함께 여기서 찾는다 ──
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

function menuItems(name) {
  const np = noProj();
  if (name === "file") return [
    { label: "새 대본 만들기…", key: "Ctrl+N", fn: () => openNew() },
    { label: "작업 열기…", key: "Ctrl+O", fn: openProjectPick },
    { label: "작업 관리…", fn: () => openProjects() },
    "hr",
    { label: "저장", key: "Ctrl+S", fn: () => save(), disabled: np },
    { label: "다른 이름으로 저장…", key: "Ctrl+Shift+S", fn: saveAs, disabled: np },
    "hr",
    { label: `빠른 내보내기 (${EXP_NAME[expKindOk(SET.exportKind)] || "인쇄용"})`, key: "Ctrl+E", fn: quickExport, disabled: np },
    { label: "내보내기…", key: "Ctrl+Shift+E", fn: openExport, disabled: np },
    "hr",
    { label: "홈으로", fn: () => $("btnHome").click(), disabled: np },
  ];
  if (name === "edit") return [
    { label: "되돌리기", key: "Ctrl+Z", fn: undo, disabled: np || !S.undo.length },
    { label: "다시 하기", key: "Ctrl+Y", fn: redo, disabled: np || !S.redo.length },
    "hr",
    { label: "검색", key: "Ctrl+F", fn: openFind, disabled: np },
    { label: "대사 추가", key: "N", fn: addLineHere, disabled: np },
    { label: "시작을 재생 위치로", key: "I", fn: () => setEdge("start"), disabled: np },
    { label: "끝을 재생 위치로" + (isLite() ? " (전문가)" : ""), key: "O", fn: () => setEdge("end"), disabled: np || isLite() },
    "hr",
    { label: S.sel.size ? `다시 인식 (고른 ${S.sel.size}줄)` : "다시 인식…", fn: () => redoStart("asr"), disabled: np },
    { label: S.sel.size ? `번역하기 (고른 ${S.sel.size}줄)` : "번역하기…", fn: () => redoStart("tr"), disabled: np },
    { label: S.sel.size ? `원문으로 되돌리기 (고른 ${S.sel.size}줄)` : "원문으로 되돌리기", fn: revertOrig, disabled: np || !S.project.segments.some((s) => s.orig != null) },
    { label: "배역 나누기…", fn: openCast, disabled: np },
    { label: "등장인물…", fn: () => $("btnRoles").click(), disabled: np },
    { label: S.sel.size ? `장면 캡처 (고른 ${S.sel.size}줄)` : "장면 캡처…", fn: () => $("btnAutoShot").click(), disabled: np },
  ];
  if (name === "play") return [
    { label: "재생 / 멈춤", key: "Space", fn: togglePlay, disabled: np },
    { label: "이전 대사", key: "↑", fn: () => step(-1), disabled: np },
    { label: "다음 대사", key: "↓", fn: () => step(1), disabled: np },
    { label: "0.1초 뒤로 / 앞으로", key: "← →", fn: () => {}, disabled: true },
    "hr",
    { label: "한 줄 반복", key: "L", fn: toggleLoop, disabled: np },
    { label: "멈추면 제자리로", key: "R", fn: toggleReturn, disabled: np },
    { label: (captionOn ? "✓ " : "") + "영상 위 자막", key: "C", fn: toggleCaption, disabled: np },
    { label: "소리 끄기", key: "M", fn: toggleMute, disabled: np },
    { label: S.voiceOff ? "목소리 빼고 듣기 끄기" : "목소리 빼고 듣기 (MR)", key: "V", fn: toggleVoiceOff, disabled: np },
  ];
  return [
    { label: "기능 둘러보기", key: "F1", fn: () => openHelp() },
    { label: "단축키 목록", fn: () => openSettings("keys") },
    { label: "Retake 정보", fn: () => openSettings("about") },
  ];
}

function openMbar(btn) {
  MB.open = btn.dataset.m;
  for (const b of $("mbar").children) b.classList.toggle("on", b === btn);
  openMenu(btn, menuItems(MB.open));
  $("spkMenu").classList.add("mb");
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

// 설정 › 단축키: 메뉴에 적힌 단축키를 그대로 표로
function renderKeys() {
  const rows = ["file", "edit", "play"].flatMap((m) => menuItems(m)).filter((it) => it.key);
  $("keysList").innerHTML = rows.map((it) => `<li><span>${esc(it.label.replace(/^✓ /, "").replace("…", ""))}</span><kbd>${esc(it.key)}</kbd></li>`).join("")
    + [["화자 바꾸기 (0: 새 화자)", "0~9"], ["지우기", "Del"], ["? 줄 화자 맞음 (다음 ? 줄로)", "Enter"], ["1초 뒤로 / 앞으로", "Shift + ← →"],
      ["대사 시작 0.05초 조정", "Alt + ← →"], ["대사 끝 0.05초 조정 (전문가)", "Ctrl + ← →"], ["재생 위치에서 나누기 (전문가)", "S"],
      ["기능 둘러보기", "F1"], ["설정", "Ctrl+,"]].map(([t, k]) => `<li><span>${t}</span><kbd>${k}</kbd></li>`).join("");
}
