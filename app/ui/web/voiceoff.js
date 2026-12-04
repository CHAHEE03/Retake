/* ── 목소리 빼고 듣기 (MR): 영상 소리 대신 목소리를 뺀 소리를 영상에 맞춰 튼다 ──
   목소리 뺀 소리는 처음 쓸 때 한 번 만든다 (window.py voice_off). 영상은 그대로 두고 소리만 바꾼다.
   화자 트랙 M·S 도 이걸 쓴다: 끈 화자의 대사 시간에만 목소리 뺀 소리로 바꿔서, 배경음·효과는 남는다 (mrMix) */
const mr = new Audio();
mr.preload = "auto";
let mrFor = "";  // mr 에 불러 둔 영상

// 목소리 뺀 소리를 준비한다 (이미 있으면 바로)
async function mrLoad() {
  const m = S.project?.media_path;
  if (!m) { toast("영상이 있어야 목소리를 뺄 수 있어요", true); return false; }
  if (mrFor === m && mr.src) return true;
  const ready = await api.voice_off_ready(m);
  const r = await withProgress(docName(), ready ? "준비 중" : "목소리 빼는 중 (처음 한 번만)", () => api.voice_off(m, video.duration || 0));
  if (!r || r.error) { if (r?.error) toast(r.error, true); return false; }
  mr.src = r.url;
  mrFor = m;
  mr.muted = video.muted;
  mr.playbackRate = video.playbackRate;
  mrSync(true);
  return true;
}
const mrNeed = () => !!mr.src && (S.voiceOff || TK.mute.size > 0 || TK.solo.size > 0);

async function setVoiceOff(on) {
  if (on === S.voiceOff) return;
  if (on && !(await mrLoad())) return;
  S.voiceOff = on;
  $("btnVoice").classList.toggle("on", on);
  mrMix(false);
  toast(on ? "목소리를 빼고 들려줘요" : "원래 소리로 들려줘요");
}
const toggleVoiceOff = () => setVoiceOff(!S.voiceOff);

// 지금 어느 소리를 낼지: MR 이 켜졌거나 voiceOff(M·S 로 지금 목소리를 뺄 때)면 목소리 뺀 소리, 아니면 영상 소리. 매 프레임 (tkGate)
function mrMix(voiceOff) {
  const need = mrNeed(), useMr = need && (S.voiceOff || voiceOff);
  if (useMr && video.volume) mrSync(true);  // 바꾸는 순간 맞춘다 (어긋나면 메아리처럼 들린다)
  video.volume = useMr ? 0 : 1;  // 볼륨 조절은 따로 없다
  mr.volume = useMr ? 1 : 0;
  if (!need && !mr.paused) mr.pause();
  else if (need && mr.paused && !video.paused) { mrSync(true); mr.play().catch(() => {}); }
}

// 영상과 어긋나면 맞춘다 (재생 중 0.15초 넘게 벌어질 때만, 자꾸 건드리면 소리가 끊긴다)
function mrSync(force) {
  if (!mr.src || (!mrNeed() && !force)) return;
  if (force ? Math.abs(mr.currentTime - video.currentTime) > 0.04 : Math.abs(mr.currentTime - video.currentTime) > 0.15) mr.currentTime = video.currentTime;
}
video.addEventListener("play", () => { if (mrNeed()) { mrSync(true); mr.play().catch(() => {}); } });
video.addEventListener("pause", () => { mr.pause(); mrSync(true); });
video.addEventListener("seeked", () => mrSync(true));
video.addEventListener("timeupdate", () => mrSync(false));
video.addEventListener("ratechange", () => { mr.playbackRate = video.playbackRate; });
video.addEventListener("volumechange", () => { mr.muted = video.muted; });
video.addEventListener("emptied", () => {  // 다른 영상을 열면 끈다
  if (S.voiceOff) { S.voiceOff = false; $("btnVoice").classList.remove("on"); }
  mr.pause();
  mr.removeAttribute("src");
  mr.load();
  mrFor = "";
  video.volume = 1;
});
$("btnVoice").onclick = toggleVoiceOff;
