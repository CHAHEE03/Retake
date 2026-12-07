/* ── 설정 (Ctrl+,): app_dir/settings.json. 바꾸면 바로 저장 ──
   mode: lite|pro ('전문가 모드' 버튼. lite=끔: 대사 글자·화자 우선, 시간은 시작만 / pro=켬: 전부) · startup: home|last · recover: on|off · exportKind: pdf|docx|html|md|video|mov|mkv|srt|txt · exportDir: media|docs|last · credit: on|off (출력물 맨 아래 출처 한 줄) */
const SET_DEFAULT = { mode: "lite", startup: "home", exportKind: "pdf", exportDir: "media", recover: "on", credit: "on" };
let SET = { ...SET_DEFAULT };

async function loadSettings() {
  try { SET = { ...SET_DEFAULT, ...(await api.get_settings()) }; } catch {}
  window.renderExportBtn?.();
  window.setLinesView?.(SET.linesView || "list");
  applyMode();
}
async function saveSetting(key, value) {
  SET[key] = value;
  if (key === "exportKind") window.renderExportBtn?.();
  if (key === "mode") applyMode(true);
  if (key === "credit") window.renderDocParts?.();
  await api.set_settings({ [key]: value });
}

/* ── 일반 모드(lite) / 전문가 모드(pro): 데이터는 그대로, 화면과 몇몇 동작만 바뀐다. 바꾸면 그 자리에서 바로 ── */
const isLite = () => SET.mode !== "pro";
const TL_TITLE = $("tl").title;
function applyMode(announce) {
  const lite = isLite();
  document.body.classList.toggle("lite", lite);
  $("btnMode").textContent = lite ? "전문가 모드로" : "일반 모드로";  // 누르면 바뀔 모드를 보인다 (색 채우기 없음)
  for (const b of $("setMode").children) b.classList.toggle("on", b.dataset.v === SET.mode);
  $("tl").title = lite ? "세로선 = 대사 시작 · 세로선 끌기: 시작 맞추기 · 누르기: 그 자리로 · 두 번: 그 대사 재생 · 휠: 확대·축소 · 소리는 있는데 세로선이 없으면 놓친 대사예요" : TL_TITLE;
  window.renderExportBtn?.();
  window.renderTracks?.();
  if (!announce) return;
  const ed = $("editor");
  ed.classList.remove("mode-flip");
  void ed.offsetWidth;  // 애니메이션을 처음부터 다시
  ed.classList.add("mode-flip");
  toast(lite ? "일반 모드로 바꿨어요 · 대사 글자·화자 바로잡기에 집중해요 (시간은 시작만)"
             : "전문가 모드로 바꿨어요 · 타임라인 블록·끝 맞추기·영상 내보내기");
}
$("btnMode").onclick = () => { saveSetting("mode", isLite() ? "pro" : "lite"); $("btnMode").blur(); };  // blur: 스페이스가 재생 대신 버튼을 누르지 않게

function openSettings(page = "general") {
  $("setDlg").hidden = false;
  showPrefsPage(page);
  for (const el of $("setDlg").querySelectorAll("[data-key]")) {
    if (el.tagName === "SELECT" || el.tagName === "TEXTAREA") el.value = SET[el.dataset.key];
    else for (const b of el.children) b.classList.toggle("on", b.dataset.v === SET[el.dataset.key]);
  }
}
function closeSettings() { $("setDlg").hidden = true; }
function showPrefsPage(p) {
  for (const b of $("setNav").children) b.classList.toggle("on", b.dataset.p === p);
  for (const el of $("setDlg").querySelectorAll(".prefs-page")) el.hidden = el.dataset.p !== p;
  if (p === "about") window.renderAbout?.();
  if (p === "keys") renderKeys();
}

$("setNav").onclick = (e) => { const p = e.target.closest("button")?.dataset.p; if (p) showPrefsPage(p); };
$("setClose").onclick = closeSettings;
$("setDlg").onclick = (e) => { if (e.target === $("setDlg")) closeSettings(); };
$("homeSettings").onclick = () => openSettings();  // 대본 화면에선 위쪽 막대 [설정] (Ctrl+,)
for (const el of $("setDlg").querySelectorAll("[data-key]")) {
  if (el.tagName === "SELECT") el.onchange = () => saveSetting(el.dataset.key, el.value);
  else if (el.tagName === "TEXTAREA") { el.onchange = () => saveSetting(el.dataset.key, el.value.trim()); el.onkeydown = (e) => e.stopPropagation(); }
  else el.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    for (const x of el.children) x.classList.toggle("on", x === b);
    saveSetting(el.dataset.key, b.dataset.v);
  };
}
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.key === ",") { e.preventDefault(); openSettings(); }
  if (e.key === "Escape" && !$("setDlg").hidden) closeSettings();
});

// 시작할 때 '마지막 작업 열기'면 최근 목록 맨 위 작업을 연다
async function startupOpen() {
  if (SET.startup !== "last" || S.project) return;
  const top = (await api.recent_list()).find((r) => r.exists);
  if (top) openProjectPath(top.path);
}

/* ── 설정 › 정보: 버전 · 개발자 · GitHub · 오픈소스 라이선스 · 면책 ── */
let ABOUT = null;
async function renderAbout() {
  const box = $("about");
  ABOUT ??= await api.about();
  const a = ABOUT;
  box.innerHTML = `
    <div class="ab-head"><b>Retake</b><span>버전 ${esc(a.version || "?")}</span></div>
    <p class="ab-desc">영상에서 화자별 대본을 만들어 따라 읽기 연습을 돕는 프로그램이에요.</p>
    ${a.author ? `<div class="row"><span class="k">개발자</span><span>${esc(a.author)}</span></div>` : ""}
    ${a.github ? `<div class="row"><span class="k">GitHub</span><button class="btn sm" id="abGit">GitHub 열기</button></div>` : ""}
    <div class="row"><span class="k">업데이트</span><span class="ab-upd" id="abUpd"></span></div>
    <div class="row"><span class="k">지우기</span><span class="ab-upd" id="abDel"></span></div>
    <details class="sec" open><summary>면책 고지</summary>
      <p class="ab-legal">Retake 는 성우·배우 지망생의 <b>개인 연습·소장</b>을 돕는 도구예요.<br>
      불러온 영상·음성과 거기서 만든 대본·자막의 저작권은 각 원저작자·권리자에게 있고, 제작자는 그 콘텐츠에 어떤 권리도 갖지 않아요.<br>
      결과물의 무단 복제·온라인 업로드·재배포·영리적 이용 등 저작권법 위반에 대한 책임은 전적으로 사용자에게 있으며, 제작자는 이에 대해 책임지지 않아요. 개인 연습·소장 범위에서만 쓰고, 공개·배포할 땐 권리자의 허락을 받으세요.<br>
      이 프로그램은 있는 그대로 제공되며 어떤 보증도 하지 않고, 사용으로 생긴 손해에 대해 제작자는 책임지지 않아요. 음성 인식·화자 구분은 자동이라 틀릴 수 있어요.</p></details>
    <details class="sec" open><summary>사용 허락</summary>
      <p class="ab-legal">Retake 는 누구나 무료로 개인 용도로 쓸 수 있어요. 프로그램·소스의 재배포·수정·판매는 개발자의 허락이 필요해요 (프로그램 폴더의 LICENSE).<br>
      아래 오픈소스는 각자의 라이선스를 따라요. 번역 모델 NLLB-200 은 비상업 용도로만 쓸 수 있어요.</p></details>
    <details class="sec" open><summary>오픈소스 라이선스 <span class="note">눌러서 전문 보기</span></summary>
      <ul class="ab-list">${a.items.map((it, n) => `<li data-n="${n}"><span class="nm">${esc(it.name)}</span><span class="vr">${esc(it.version || "")}</span><span class="lc">${esc(it.license)}</span>${it.url ? `<button class="ib xs" data-url="${esc(it.url)}" title="${esc(it.url)}"><svg><use href="#i-link"/></svg></button>` : "<span></span>"}</li>`).join("")}</ul>
    </details>
    <div class="ab-text" id="abText" hidden><div class="ab-text-head"><b></b><button class="btn ghost sm" id="abBack">← 목록</button></div><pre></pre></div>`;
  if (a.github) $("abGit").onclick = () => api.open_url(a.github);
  renderInstall();
  box.querySelector(".ab-list").onclick = async (e) => {
    const u = e.target.closest("[data-url]");
    if (u) return api.open_url(u.dataset.url);
    const li = e.target.closest("li");
    if (!li) return;
    const it = a.items[+li.dataset.n];
    $("abText").hidden = false;
    $("abText").querySelector("b").textContent = `${it.name} · ${it.license}`;
    $("abText").querySelector("pre").textContent = (it.note ? it.note + "\n\n" : "") + ((await api.license_text(it.name)) || "전문이 들어 있지 않아요. 위 링크에서 확인해 주세요.");
    $("abText").scrollIntoView();
  };
  $("abBack").onclick = () => { $("abText").hidden = true; };
}

// 설정 › 정보: 업데이트 · 지우기. 설치기로 깐 Retake 에서만 (개발 폴더는 안내만). 하는 일은 실행기·제어판 지우기에 넘기고 이 창은 닫는다
async function renderInstall() {
  const inf = await api.install_info(), upd = $("abUpd"), del = $("abDel");
  if (!inf.installed) {
    upd.innerHTML = del.innerHTML = '<span class="note">설치한 Retake 에서만 돼요 (지금은 개발 폴더에서 실행 중)</span>';
    return;
  }
  const handOff = async (kind) => {
    if (!(await askSave())) return;  // 프로그램이 닫히니 저장부터
    const r = await api.hand_off(kind);
    if (r.error) return toast(r.error, true);
    $("setDlg").hidden = true;
    showClosing();
  };
  upd.innerHTML = '<button class="btn sm">업데이트 확인</button><span class="note"></span>';
  upd.firstChild.onclick = async () => {
    const note = upd.querySelector(".note");
    note.textContent = "확인 중…";
    const r = await api.check_update();
    if (r.error) return (note.textContent = r.error);
    if (!r.newer) return (note.textContent = `최신 버전이에요 (${inf.version})`);
    note.textContent = "";
    upd.firstChild.textContent = `새 버전 ${r.version} 로 업데이트`;
    upd.firstChild.classList.add("primary");
    upd.firstChild.onclick = () => handOff("update");  // 실행기가 받고 · 해시 확인하고 · 설치한 뒤 다시 띄운다
  };
  del.innerHTML = '<button class="btn sm ghost danger">Retake 지우기…</button><span class="note">윈도우 설정 › 앱에서도 지울 수 있어요. 만든 대본은 남아요</span>';
  del.firstChild.onclick = () => handOff("uninstall");
}
