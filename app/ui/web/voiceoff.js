/* ── 목소리 빼고 듣기 (MR): 영상 소리 대신 목소리를 뺀 소리를 영상에 맞춰 튼다 ──
   목소리 뺀 소리는 처음 켤 때 한 번 만든다 (window.py voice_off). 영상은 그대로 두고 소리만 바꾼다 */
const mr = new Audio();
mr.preload = "auto";
let mrVol = 1;  // 끄기 전 영상 볼륨

async function setVoiceOff(on) {
  if (on === S.voiceOff) return;
  if (on) {
    if (!S.project?.media_path) return;
    const ready = await api.voice_off_ready(S.project.media_path);
    const r = await withProgress(docName(), ready ? "준비 중" : "목소리 빼는 중 (처음 한 번만)", () => api.voice_off(S.project.media_path, video.duration || 0));
    if (r.error) return toast(r.error, true);
    mr.src = r.url;
    mrVol = video.volume;
    video.volume = 0;
    mr.muted = video.muted;
    mrSync(true);
    if (!video.paused) mr.play().catch(() => {});
  } else {
    mr.pause();
    mr.removeAttribute("src");
    video.volume = mrVol;
  }
  S.voiceOff = on;
  $("btnVoice").classList.toggle("on", on);
  toast(on ? "목소리를 빼고 들려줘요" : "원래 소리로 들려줘요");
}
const toggleVoiceOff = () => setVoiceOff(!S.voiceOff);

// 영상과 어긋나면 맞춘다 (재생 중 0.15초 넘게 벌어질 때만, 자꾸 건드리면 소리가 끊긴다)
function mrSync(force) {
  if (!S.voiceOff && !force) return;
  if (force || Math.abs(mr.currentTime - video.currentTime) > 0.15) mr.currentTime = video.currentTime;
}
video.addEventListener("play", () => { if (S.voiceOff) { mrSync(true); mr.play().catch(() => {}); } });
video.addEventListener("pause", () => { if (S.voiceOff) { mr.pause(); mrSync(true); } });
video.addEventListener("seeked", () => mrSync(S.voiceOff));
video.addEventListener("timeupdate", () => mrSync(false));
video.addEventListener("ratechange", () => { mr.playbackRate = video.playbackRate; });
video.addEventListener("volumechange", () => { mr.muted = video.muted; });
video.addEventListener("emptied", () => { if (S.voiceOff) setVoiceOff(false); });  // 다른 영상을 열면 끈다
$("btnVoice").onclick = toggleVoiceOff;
