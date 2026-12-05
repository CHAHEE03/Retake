/* ── 등장인물 사진: 영상에서 고르기 · 이미지 파일 · 붙여넣기 · 끌어놓기 → 세로 3:4 로 잘라 cast[id].photo 에 ──
   사진은 240×320 jpg data URL 로 작업 파일 안에 들어간다 (따로 관리할 파일이 없다). edit.js(castOf, snap) 다음에 불러온다 */
const PH = { id: null, done: null, box: { x: 0, y: 0, s: 0 } };  // s: 자르는 칸의 높이
const PHOTO_W = 240, PHOTO_H = 320, PHOTO_R = PHOTO_W / PHOTO_H;  // 대본 등장인물 칸과 같은 세로 사진

function speakerTimes(id, n = 8) {
  const ls = segs().filter((s) => !s.kind && s.speaker === id);
  const step = Math.max(1, ls.length / n);
  const out = [];
  for (let k = 0; k < ls.length && out.length < n; k += step) { const s = ls[Math.floor(k)]; out.push((s.start + s.end) / 2); }
  return out;
}

async function openPhoto(id, done) {
  PH.id = id;
  PH.done = done;
  $("photoTitle").textContent = `${spkName(id)} 사진`;
  $("photoDel").hidden = !castOf(id).photo;
  $("photoDlg").hidden = false;
  photoShow(castOf(id).photo || null);
  const strip = $("photoStrip");
  strip.innerHTML = `<p class="hint">영상에서 ${esc(spkName(id))}의 장면을 찾는 중…</p>`;
  const frames = await api.cast_frames(S.project.media_path, speakerTimes(id));
  if (PH.id !== id || $("photoDlg").hidden) return;
  strip.textContent = "";
  if (!frames.length) strip.innerHTML = `<p class="hint">영상 장면이 없어요. 이미지 파일을 고르거나 붙여 넣어 주세요.</p>`;
  for (const f of frames) {
    const b = document.createElement("button");
    b.style.backgroundImage = `url('${f}')`;
    b.title = "이 장면에서 자르기";
    b.onclick = () => { for (const x of strip.children) x.classList.toggle("on", x === b); photoShow(f); };
    strip.append(b);
  }
  if (frames.length && !castOf(id).photo) strip.firstChild.click();
}
function closePhoto() { $("photoDlg").hidden = true; PH.id = null; }

// 큰 그림에 자를 칸을 올린다. 끌어서 옮기고, 휠·막대로 크기를 바꾼다
function photoShow(src) {
  const img = $("photoImg");
  $("photoStage").classList.toggle("empty", !src);
  $("photoOk").disabled = !src;
  if (!src) { img.removeAttribute("src"); return; }
  img.onload = () => {
    const w = img.clientWidth, h = img.clientHeight, s = Math.min(h, w / PHOTO_R) * 0.6;
    PH.box = { x: (w - s * PHOTO_R) / 2, y: (h - s) / 2, s };
    $("photoSize").value = 60;
    photoBox();
  };
  img.src = src;
}
function photoBox() {
  const img = $("photoImg"), b = PH.box, w = img.clientWidth, h = img.clientHeight;
  b.s = Math.max(32, Math.min(b.s, h, w / PHOTO_R));
  b.x = Math.max(0, Math.min(b.x, w - b.s * PHOTO_R));
  b.y = Math.max(0, Math.min(b.y, h - b.s));
  Object.assign($("photoBox").style, { left: img.offsetLeft + b.x + "px", top: img.offsetTop + b.y + "px", width: b.s * PHOTO_R + "px", height: b.s + "px" });
}
function photoResize(pct) {
  const img = $("photoImg"), b = PH.box, cx = b.x + (b.s * PHOTO_R) / 2, cy = b.y + b.s / 2;
  b.s = (Math.min(img.clientHeight, img.clientWidth / PHOTO_R) * pct) / 100;
  b.x = cx - (b.s * PHOTO_R) / 2;
  b.y = cy - b.s / 2;
  photoBox();
}
$("photoBox").onpointerdown = (e) => {
  e.preventDefault();
  const b = PH.box, x0 = e.clientX - b.x, y0 = e.clientY - b.y;
  const move = (ev) => { b.x = ev.clientX - x0; b.y = ev.clientY - y0; photoBox(); };
  const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
};
$("photoStage").onwheel = (e) => {
  if ($("photoStage").classList.contains("empty")) return;
  e.preventDefault();
  const r = $("photoSize");
  r.value = Math.max(+r.min, Math.min(+r.max, +r.value - Math.sign(e.deltaY) * 5));
  photoResize(+r.value);
};
$("photoSize").oninput = () => photoResize(+$("photoSize").value);

function photoApply() {
  const img = $("photoImg"), b = PH.box, k = img.naturalWidth / img.clientWidth;
  const c = document.createElement("canvas");
  c.width = PHOTO_W;
  c.height = PHOTO_H;
  c.getContext("2d").drawImage(img, b.x * k, b.y * k, b.s * PHOTO_R * k, b.s * k, 0, 0, PHOTO_W, PHOTO_H);
  photoSet(c.toDataURL("image/jpeg", 0.85));
}
function photoSet(v) {
  snap();
  const c = castOf(PH.id);
  if (v) c.photo = v; else delete c.photo;
  setDirty(true);
  const done = PH.done;
  closePhoto();
  done?.();
}

function photoLoadFile(file) {
  if (!file?.type.startsWith("image/")) return false;
  const r = new FileReader();
  r.onload = () => { for (const x of $("photoStrip").children) x.classList?.remove("on"); photoShow(r.result); };
  r.readAsDataURL(file);
  return true;
}
// 끌어놓기: 경로는 파이썬이 받아 onDropFiles 로 넘긴다 (app.js 에서 먼저 여기로)
window.photoDrop = (path) => {
  if ($("photoDlg").hidden) return false;
  api.image_data(path).then((d) => (d ? photoShow(d) : toast("이미지 파일만 넣을 수 있어요", true)));
  return true;
};
document.addEventListener("paste", (e) => {
  if ($("photoDlg").hidden) return;
  const it = [...(e.clipboardData?.items || [])].find((x) => x.type.startsWith("image/"));
  if (it) { e.preventDefault(); photoLoadFile(it.getAsFile()); }
  else toast("복사한 것 중에 이미지가 없어요. 이미지에서 오른쪽 클릭 → '이미지 복사' 해 주세요", true);
});
$("photoFile").onclick = async () => { const d = await api.pick_image(); if (d) photoShow(d); };
$("photoWeb").onclick = () => {
  const q = [S.project.title || "", spkName(PH.id)].filter(Boolean).join(" ");
  api.open_url("https://www.google.com/search?tbm=isch&q=" + encodeURIComponent(q));
  toast("마음에 드는 이미지를 '이미지 복사' 한 뒤 여기서 Ctrl+V 하세요");
};
$("photoOk").onclick = photoApply;
$("photoDel").onclick = () => photoSet(null);
$("photoCancel").onclick = $("photoClose").onclick = closePhoto;
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("photoDlg").hidden) { e.stopImmediatePropagation(); closePhoto(); } }, true);
addEventListener("resize", () => { if (!$("photoDlg").hidden && $("photoImg").src) photoResize(+$("photoSize").value); });

// 등장인물 · 배역표 창 (배역 나누기 오른쪽 버튼): 대사가 있는 화자마다 사진 · 나이 · 소개 (배역 패널 소개와 같은 값)
let rolesSnapped = false;
function openRoles() {
  rolesSnapped = false;
  renderRoles();
  $("rolesDlg").hidden = false;
}
function renderRoles() {
  const box = $("rolesList");
  box.textContent = "";
  const used = new Set(segs().filter((s) => !s.kind).map((s) => s.speaker));
  const ids = Object.keys(S.project.speakers).filter((k) => used.has(k));
  if (!ids.length) box.innerHTML = `<p class="hint">대사가 있는 화자가 없어요</p>`;
  for (const id of ids) {
    const c = castOf(id), row = document.createElement("div");
    row.className = "ec-row";
    row.innerHTML = `<button class="ec-ph" title="사진 넣기 · 바꾸기"></button><div><b></b><input placeholder="나이 (예: 47세)" spellcheck="false"><textarea rows="2" spellcheck="false" placeholder="인물 소개 (예: 무뚝뚝하지만 정 많은 아버지)"></textarea></div>`;
    const ph = row.querySelector(".ec-ph");
    if (c.photo) ph.style.backgroundImage = `url('${c.photo}')`; else ph.textContent = "+";
    ph.onclick = () => openPhoto(id, renderRoles);
    row.querySelector("b").textContent = spkName(id);
    const [age, desc] = [row.querySelector("input"), row.querySelector("textarea")];
    age.value = c.age || "";
    desc.value = c.desc || "";
    age.oninput = desc.oninput = () => {
      if (!rolesSnapped) { snap(); rolesSnapped = true; }  // 창 한 번 열 때 되돌리기 한 칸
      c.age = age.value.trim();
      c.desc = desc.value.trim();
      setDirty(true);
    };
    age.onkeydown = desc.onkeydown = (e) => { if (e.key !== "Escape") e.stopPropagation(); };
    box.append(row);
  }
}
function closeRoles() { $("rolesDlg").hidden = true; renderSpeakers(); }
$("btnRoles").onclick = openRoles;
$("rolesClose").onclick = $("rolesOk").onclick = closeRoles;
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("rolesDlg").hidden && $("photoDlg").hidden) closeRoles(); });
