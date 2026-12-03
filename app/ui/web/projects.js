/* ── 작업 관리: 작업 파일을 한눈에 보고 열기 · 이름 바꾸기 · 폴더에서 보기 · 휴지통으로 ──
   목록은 문서\Retake 의 작업 + 최근 목록에 있는 다른 곳의 작업 (window.py projects_list) */
const PJ = { items: [], sel: new Set() };

async function openProjects() {
  $("projDlg").hidden = false;
  $("projQ").value = "";
  PJ.sel.clear();
  await loadProjects();
  $("projQ").focus();
}
function closeProjects() {
  $("projDlg").hidden = true;
  if (!$("home").hidden) loadRecent();  // 지우거나 이름을 바꿨으면 홈 목록도 새로
}
async function loadProjects() {
  PJ.items = await api.projects_list();
  for (const p of [...PJ.sel]) if (!PJ.items.some((x) => x.path === p)) PJ.sel.delete(p);
  renderProjects();
}
const sizeText = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1) + "GB" : b >= 1e6 ? (b / 1e6).toFixed(1) + "MB" : Math.max(1, Math.round(b / 1e3)) + "KB");

function shownProjects() {
  const q = $("projQ").value.trim().toLowerCase(), by = $("projSort").value;
  const a = PJ.items.filter((x) => !q || x.name.toLowerCase().includes(q));
  return by === "name" ? a.sort((x, y) => x.name.localeCompare(y.name, "ko")) : by === "size" ? a.sort((x, y) => y.size - x.size) : a;
}

function renderProjects() {
  const box = $("projList"), list = shownProjects();
  box.textContent = "";
  if (!list.length) box.innerHTML = `<p class="proj-empty">${PJ.items.length ? "찾는 작업이 없어요" : "아직 만든 작업이 없어요"}</p>`;
  for (const it of list) {
    const row = document.createElement("div");
    row.className = "proj" + (PJ.sel.has(it.path) ? " on" : "") + (S.projectPath === it.path ? " cur" : "");
    row.title = it.path;
    row.innerHTML = `<input type="checkbox" aria-label="고르기">
      <span class="proj-th"${it.thumb ? ` style="background-image:url('${it.thumb}')"` : ""}></span>
      <span class="proj-main"><b></b><span class="proj-meta"></span></span>
      <span class="proj-when">${ago(it.updated)}</span>
      <span class="proj-size">${sizeText(it.size)}</span>
      <span class="proj-acts">
        <button class="btn ghost sm" data-a="open">열기</button>
        <button class="ib sm" data-a="rename" title="이름 바꾸기"><svg><use href="#i-pen"/></svg></button>
        <button class="ib sm" data-a="reveal" title="폴더에서 보기"><svg><use href="#i-folder"/></svg></button>
        <button class="ib sm danger" data-a="del" title="휴지통으로"><svg><use href="#i-trash"/></svg></button>
      </span>`;
    row.querySelector("b").textContent = it.name + (S.projectPath === it.path ? " · 지금 연 작업" : "");
    row.querySelector(".proj-meta").textContent = `대사 ${it.lines}줄 · 화자 ${it.speakers}명 · `
      + (it.mediaExists ? baseName(it.media) : "영상 없음 (옮겨졌거나 지워짐)");
    const chk = row.querySelector("input");
    chk.checked = PJ.sel.has(it.path);
    chk.onclick = (e) => { e.stopPropagation(); chk.checked ? PJ.sel.add(it.path) : PJ.sel.delete(it.path); renderProjSum(); row.classList.toggle("on", chk.checked); };
    row.onclick = (e) => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (a === "open" || (!a && e.detail === 2)) return openFromProjects(it);
      if (a === "rename") return renameProject(it, row);
      if (a === "reveal") return api.open_folder(it.path);
      if (a === "del") return deleteProjects([it.path]);
      if (!a) chk.click();
    };
    box.append(row);
  }
  renderProjSum();
}
function renderProjSum() {
  const n = PJ.sel.size, list = shownProjects();
  const total = PJ.items.reduce((t, x) => t + x.size, 0);
  $("projSum").textContent = n ? `${n}개 고름` : `작업 ${PJ.items.length}개 · ${sizeText(total)}`;
  $("projDel").disabled = !n;
  $("projDel").textContent = n ? `${n}개 휴지통으로` : "휴지통으로";
  $("projAll").checked = list.length > 0 && list.every((x) => PJ.sel.has(x.path));
}

async function openFromProjects(it) {
  closeProjects();
  if (S.projectPath === it.path && !$("editor").hidden) return;
  openProjectPath(it.path);
}

// 이름 바꾸기: 그 자리에서 칸을 열어 Enter로 확정
function renameProject(it, row) {
  const b = row.querySelector("b"), inp = document.createElement("input");
  inp.className = "proj-rename";
  inp.value = it.name;
  b.replaceWith(inp);
  inp.select();
  let done = false;
  const finish = async (ok) => {
    if (done) return;
    done = true;
    const name = inp.value.trim();
    if (ok && name && name !== it.name) {
      if (S.projectPath === it.path && S.dirty) await save(true);  // 지금 연 작업은 저장 뒤에
      const r = await api.project_rename(it.path, name);
      if (r.error) toast(r.error, true);
      else {
        if (S.projectPath === it.path) { S.projectPath = r.path; renderTitle(); }
        toast(`"${name}"(으)로 바꿨어요`);
      }
    }
    loadProjects();
  };
  inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); };
  inp.onblur = () => finish(true);
  inp.onclick = (e) => e.stopPropagation();
}

// 휴지통으로: 작업 파일 + 캡처 사진 폴더. 원본 영상은 그대로. 휴지통에서 되살릴 수 있다
async function deleteProjects(paths) {
  const names = paths.map((p) => baseName(p).replace(/\.json$/i, ""));
  const open = paths.includes(S.projectPath);
  const msg = (paths.length === 1 ? `"${names[0]}"` : `작업 ${paths.length}개`) + "를 휴지통으로 옮길까요?\n\n"
    + "작업 파일과 캡처한 사진이 같이 옮겨져요. 원본 영상은 지우지 않아요.\n휴지통에서 되살릴 수 있어요."
    + (open ? "\n\n지금 열려 있는 작업도 포함돼 있어서, 홈 화면으로 돌아가요." : "");
  if (!confirm(msg)) return;
  if (open) clearTimeout(saveTimer);
  const r = await api.projects_delete(paths);
  if (r.error) return toast(r.error, true);
  if (open) {  // 자동 저장이 지운 파일을 되살리지 않게 먼저 끊는다
    clearTimeout(saveTimer);
    S.projectPath = null;
    setDirty(false);
    showView("home");
  }
  for (const p of paths) PJ.sel.delete(p);
  toast(`${r.deleted}개를 휴지통으로 옮겼어요`);
  loadProjects();
}

$("projQ").oninput = renderProjects;
$("projQ").onkeydown = (e) => { e.stopPropagation(); if (e.key === "Escape") closeProjects(); };
$("projSort").onchange = renderProjects;
$("projAll").onchange = () => {
  for (const x of shownProjects()) $("projAll").checked ? PJ.sel.add(x.path) : PJ.sel.delete(x.path);
  renderProjects();
};
$("projDel").onclick = () => deleteProjects([...PJ.sel]);
$("projFolder").onclick = () => api.open_folder();
$("projClose").onclick = closeProjects;
$("homeProjects").onclick = $("recentAll").onclick = () => openProjects();
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("projDlg").hidden) closeProjects();
  if (e.key === "Delete" && !$("projDlg").hidden && PJ.sel.size && document.activeElement?.tagName !== "INPUT") deleteProjects([...PJ.sel]);
});
