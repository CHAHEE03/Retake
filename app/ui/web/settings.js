/* ── 설정 (Ctrl+,): app_dir/settings.json. 바꾸면 바로 저장 ──
   startup: home|last · recover: on|off · exportKind: pdf|html|video|srt|txt · exportDir: media|docs|last */
// 기본 Tip: Tip을 아직 안 적은 작업의 대본 맨 앞에 들어간다 (설정 → 내보내기에서 고친다)
const TIPS_DEFAULT = [
  "먼저 영상을 끝까지 보고 인물의 상황과 감정을 파악한 뒤 연기해 보세요.",
  "( ) 안의 지문은 감정과 행동, / 는 끊어 읽는 곳이에요.",
  "내 배역 기호를 찾아 대사에 표시해 두면 따라가기 편해요.",
].join("\n");
const SET_DEFAULT = { startup: "home", exportKind: "pdf", exportDir: "media", tips: TIPS_DEFAULT, recover: "on" };
let SET = { ...SET_DEFAULT };

async function loadSettings() {
  try { SET = { ...SET_DEFAULT, ...(await api.get_settings()) }; } catch {}
  window.renderExportBtn?.();
  window.setLinesView?.(SET.linesView || "list");
}
async function saveSetting(key, value) {
  SET[key] = value;
  if (key === "exportKind") window.renderExportBtn?.();
  await api.set_settings({ [key]: value });
}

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
$("homeSettings").onclick = () => openSettings();  // 대본 화면에선 편집 → 설정… (Ctrl+,)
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
    ${a.github ? `<div class="row"><span class="k">GitHub</span><button class="btn sm" id="abGit">GitHub 열기 · 새 버전 받기</button></div>` : ""}
    <details class="sec" open><summary>면책 고지</summary>
      <p class="ab-legal">이 프로그램은 있는 그대로 제공되며, 어떤 보증도 하지 않아요. 사용으로 생긴 손해에 대해 개발자는 책임지지 않아요.<br>
      불러온 영상과 만든 대본·자막의 저작권은 원래 권리자에게 있어요. 개인 연습 용도로 쓰고, 공개·배포할 때는 권리자의 허락을 받으세요.<br>
      음성 인식과 화자 구분은 자동이라 틀릴 수 있어요.</p></details>
    <details class="sec" open><summary>오픈소스 라이선스 <span class="note">눌러서 전문 보기</span></summary>
      <ul class="ab-list">${a.items.map((it, n) => `<li data-n="${n}"><span class="nm">${esc(it.name)}</span><span class="vr">${esc(it.version || "")}</span><span class="lc">${esc(it.license)}</span>${it.url ? `<button class="ib xs" data-url="${esc(it.url)}" title="${esc(it.url)}"><svg><use href="#i-link"/></svg></button>` : "<span></span>"}</li>`).join("")}</ul>
    </details>
    <div class="ab-text" id="abText" hidden><div class="ab-text-head"><b></b><button class="btn ghost sm" id="abBack">← 목록</button></div><pre></pre></div>`;
  if (a.github) $("abGit").onclick = () => api.open_url(a.github);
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
$("setTipsReset").onclick = () => { $("setTips").value = TIPS_DEFAULT; saveSetting("tips", TIPS_DEFAULT); };
