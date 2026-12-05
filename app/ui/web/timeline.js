"use strict";
/* 파형 타임라인: 영상 아래에 소리 파형과 대사 블록을 그린다. 프리미어 타임라인 방식을 따른다.
   - 바늘(재생 위치) 머리: 잡고 끌면 재생 위치 이동. 대사 끝에 붙고, 가장자리로 가면 화면이 따라 넘어간다
   - 눈금 줄: 끌면 좌우로 넘기기, 누르면 재생 위치 이동 / 빈 곳: 누르고 끌면 재생 위치 이동, 선택 해제
   - 손으로 맞춘 끝은 흰 손잡이로 보이고, 다시 인식해도 그 시간은 그대로다
   - 블록: 누르면 선택하고 그 자리로 재생 위치 이동, 끌면 통째로 이동 / 블록 끝: 끌면 시간 맞추기 (맞닿은 곳은 고른 쪽만, 둘 다 고르면 같이)
   - 끌 때 재생 위치·다른 대사 끝에 자석처럼 붙는다 (Alt: 안 붙음)
   - 더블클릭: 그 대사 재생 / 우클릭: 다시 인식·나누기·합치기·지우기
   - 휠: 확대·축소, Shift+휠: 좌우 이동. app.js, edit.js 다음에 불러온다. */
const TL = { peaks: null, rate: 100, view: 20, left: 0, drag: null, userAt: 0 };
const tlBox = $("tl"), tlCv = $("tlCanvas"), tlCtx = tlCv.getContext("2d");
const TL_RULER = 16, TL_EDGE = 6, TL_SNAP = 8, TL_TOUCH = 0.05, TL_HEAD = 8;
// 바늘 잡기: 눈금 줄의 머리는 넉넉히, 아래 블록 위에서는 선 근처만
const tlOnHead = (e) => Math.abs(tlTime(e) - video.currentTime) * tlPx() <= (e.offsetY <= TL_RULER ? TL_HEAD : 4);

async function loadPeaks(path) {
  TL.peaks = null;
  if (!window.pywebview || !path) return;
  const r = await api.peaks(path);
  if (!r.data || S.project?.media_path !== path) return;  // 그 사이 다른 작업을 열었으면 버린다
  const b = atob(r.data);
  TL.peaks = Uint8Array.from(b, (c) => c.charCodeAt(0));
  TL.rate = r.rate;
}

const tlDur = () => video.duration || (segs().length ? Math.max(...segs().map((s) => s.end)) : 0);
const tlPx = () => tlCv.width / devicePixelRatio / TL.view;  // 1초당 화면 픽셀
const tlTime = (e) => TL.left + (e.clientX - tlCv.getBoundingClientRect().left) / tlPx();

// 화면 x 근처의 블록 끝 (지금 고른 줄을 먼저)
function tlEdgeAt(e) {
  const t = tlTime(e), tol = (isLite() ? TL_EDGE * 2 : TL_EDGE) / tlPx();  // 라이트는 시작선이 얇아 잡는 폭을 넓게
  let best = null;
  segs().forEach((s, i) => {
    if (s.kind) return;
    for (const which of isLite() ? ["start"] : ["start", "end"]) {
      const d = Math.abs(s[which] - t);
      const pref = S.sel.has(i) || i === S.active;
      if (d <= tol && (!best || d < best.d - 1e-6 || (pref && d <= best.d + 1e-6))) best = { s, which, d };
    }
  });
  return best;
}
// 화면 x 아래 블록 번호 (겹치면 짧은 쪽)
function tlBlockAt(e) {
  const t = tlTime(e), a = segs();
  let best = -1;
  a.forEach((s, i) => {
    if (!s.kind && s.start <= t && t <= s.end && (best < 0 || s.end - s.start < a[best].end - a[best].start)) best = i;
  });
  return best;
}
// s의 which 끝과 맞닿은 옆 대사. 둘 다 골라 둔 때만 같이 움직인다 (아니면 먼저 고른 쪽 하나만)
function tlPartner(s, which) {
  const a = segs(), p = a.find((p) => p !== s && !p.kind &&
    Math.abs((which === "end" ? p.start : p.end) - s[which]) <= TL_TOUCH);
  return p && S.sel.has(a.indexOf(s)) && S.sel.has(a.indexOf(p)) ? p : null;
}
// 재생 위치·다른 대사 끝 가까이면 그 시간으로 붙인다. {t, hit}
function tlSnap(t, skip, e) {
  if (e.altKey) return { t, hit: false };
  let best = t, bd = TL_SNAP / tlPx();
  const pts = TL.drag?.seek ? [] : [TL.drag?.play0 ?? video.currentTime];  // 바늘을 끌 때는 자기 자신에 안 붙게
  for (const s of segs()) if (!s.kind && !skip.includes(s)) pts.push(s.start, s.end);
  for (const p of pts) { const d = Math.abs(p - t); if (d < bd) { bd = d; best = p; } }
  return { t: best, hit: best !== t };
}

// 음악 구간: 음악 줄과 그 뒤 첫 ■ 줄이 한 쌍 (저장·내보내기는 예전 그대로 ■ 줄).
// 타임라인 아래 보라 막대 끝 손잡이를 끌면 ■ 줄이 그 시간 뒤 첫 대사 앞으로 옮겨 간다 (대본은 줄 단위라 대사 사이에 붙는다)
const isStop = (s) => s?.kind === "music" && s.text.trim() === "■";
function musicEndOf(i) {
  const a = segs();
  for (let k = i + 1; k < a.length; k++) if (a[k].kind === "music") return isStop(a[k]) ? k : -1;
  return -1;
}
// 장면·효과·음악·메모 딱지 (tlDraw 가 그린 자리) · ■ 음악 끝 손잡이
function tlKindAt(e) {
  const r = (TL.tagRects || []).findLast((q) => e.offsetX >= q.x0 - 2 && e.offsetX <= q.x1 + 2 && e.offsetY >= q.y0 && e.offsetY <= q.y1);  // 위아래는 딱 그 칸만 (■ 손잡이와 위 딱지가 붙어 있다)
  return r && segs().includes(r.s) ? r.s : null;
}
// 딱지(타임라인)나 세로줄(화자 트랙)을 끄는 중: { s, t, x0, moved }. 놓으면 moveKind, 누르기만 하면 그 줄로
let KD = null;
const kindT = (s) => (KD?.s === s && KD.moved ? KD.t : s.start);
function kindGrab(s, e) { KD = { s, t: s.start, x0: e.clientX, moved: false }; }
addEventListener("pointermove", (e) => {
  if (!KD || (!KD.moved && Math.abs(e.clientX - KD.x0) < 4)) return;
  KD.moved = true;
  KD.t = +Math.min(Math.max(tlTime(e), 0), tlDur() || Infinity).toFixed(2);
  document.body.style.cursor = "grabbing";
});
addEventListener("pointerup", () => {
  const d = KD;
  if (!d) return;
  KD = null;
  document.body.style.cursor = "";
  if (d.moved) return moveKind(d.s, d.t);
  const i = segs().indexOf(d.s);
  holdKind(i);
  document.querySelector(`.line[data-i="${i}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
});
// 장면은 그 시간 뒤 첫 대사 앞으로 (대사에 붙는다), 효과·음악·메모는 그 시간 그대로.
// 음악과 그 끝(■)은 앞뒤 음악을 넘지 않게 (넘으면 짝이 바뀐다)
function moveKind(s, t) {
  snap();
  let a = segs();
  if (s.kind === "scene") {
    a = a.filter((x) => x !== s);
    const at = a.findIndex((x) => !x.kind && x.start >= t - 0.01);
    a.splice(at < 0 ? a.length : at, 0, s);
    S.project.segments = a;
  } else {
    if (s.kind === "music") {
      const ms = a.filter((x) => x.kind === "music"), k = ms.indexOf(s);
      if (ms[k - 1]) t = Math.max(t, ms[k - 1].start + 0.05);
      if (ms[k + 1]) t = Math.min(t, ms[k + 1].start - 0.05);
    }
    s.start = s.end = +t.toFixed(2);
  }
  sortSegs();
  rerenderAll();
  setDirty(true);
  holdKind(segs().indexOf(s));
  toast(`${isStop(s) ? "음악 끝" : CARD_TITLE[s.kind]}을(를) ${fmt(s.start)}(으)로 옮겼어요 · Ctrl+Z로 되돌리기`);
}

tlCv.addEventListener("pointerdown", (e) => {
  if (!S.project || e.button !== 0) return;
  tlCv.setPointerCapture(e.pointerId);
  const play0 = video.currentTime;
  if (e.offsetY <= TL_RULER && tlOnHead(e)) return tlScrub(e);
  if (e.offsetY <= TL_RULER) {
    TL.drag = { pan: true, x0: e.clientX, left0: TL.left, moved: false };
    return;
  }
  const ks = !REDO.on && tlKindAt(e);
  if (ks) return kindGrab(ks, e);
  if (REDO.on) {  // 다시 인식 고르기: 클립 위든 빈 곳이든 끌어 구간 고르기
    TL.drag = { range: true, t0: tlTime(e), moved: false };
    return selectTime(TL.drag.t0, TL.drag.t0);
  }
  const edge = tlEdgeAt(e);
  if (!edge && tlOnHead(e)) return tlScrub(e);
  if (edge) {
    video.pause();
    const partner = isLite() ? null : tlPartner(edge.s, edge.which);
    TL.drag = { edge: true, s: edge.s, which: edge.which, partner, play0, len0: edge.s.end - edge.s.start, moved: false };
    return;
  }
  const i = tlBlockAt(e);
  if (i >= 0) {
    const s = segs()[i];
    TL.drag = { body: true, i, s, x0: e.clientX, y0: e.clientY, t0: tlTime(e), s0: s.start, e0: s.end, play0, add: e.ctrlKey || e.shiftKey, moved: false };
    return;
  }
  clearSel();
  tlScrub(e);
});
// 바늘 끌기: 끄는 동안은 멈추고, 놓으면 재생 중이었으면 이어서
function tlScrub(e) {
  TL.drag = { seek: true, playing: !video.paused, x: e.clientX, alt: e.altKey, moved: false };
  video.pause();
  tlSeek(e);
}

tlCv.addEventListener("pointermove", (e) => {
  const d = TL.drag;
  if (!d) {
    if (!S.project) return;
    const edge = e.offsetY > TL_RULER && tlEdgeAt(e);
    TL.hoverHead = !edge && tlOnHead(e);
    TL.hoverStart = isLite() && edge ? edge.s : null;
    tlCv.style.cursor = tlKindAt(e) ? "grab" : TL.hoverHead ? "ew-resize" : e.offsetY <= TL_RULER ? "grab"
      : edge ? (tlPartner(edge.s, edge.which) ? "col-resize" : "ew-resize")
      : tlBlockAt(e) >= 0 && !isLite() ? "grab" : "default";
    return;
  }
  if (d.seek) { d.x = e.clientX; d.alt = e.altKey; d.moved = true; return tlSeek(e); }
  if (d.range) { d.moved = true; d.t1 = tlTime(e); return selectTime(d.t0, d.t1); }
  if (d.pan) {
    const dx = e.clientX - d.x0;
    if (Math.abs(dx) > 3) { d.moved = true; tlCv.style.cursor = "grabbing"; }
    if (d.moved) {
      TL.left = Math.min(Math.max(d.left0 - dx / tlPx(), 0), Math.max(tlDur() - TL.view, 0));
      TL.userAt = Date.now();
    }
    return;
  }
  if (d.edge) {
    const { s, which, partner } = d;
    const sn = tlSnap(tlTime(e), [s, partner], e);
    let t = sn.t;
    if (which === "start") t = Math.min(Math.max(t, partner ? partner.start + 0.1 : 0), isLite() ? Infinity : s.end - 0.1);
    else t = Math.max(Math.min(t, partner ? partner.end - 0.1 : tlDur() || t), s.start + 0.1);
    t = +t.toFixed(2);
    d.snapT = sn.hit && t === +sn.t.toFixed(2) ? t : null;
    if (t === s[which]) return;
    if (!d.moved) { snap(); d.moved = true; }
    s[which] = t;
    if (s.end < s.start + 0.1) s.end = +(t + Math.max(d.len0, 0.3)).toFixed(2);  // 라이트: 시작을 끝 뒤로 끌면 길이째 옮긴다 (끝은 안 맞춘다)
    pin(s, which);
    if (partner) { partner[which === "start" ? "end" : "start"] = t; pin(partner, which === "start" ? "end" : "start"); }
    video.currentTime = t;  // 끄는 자리의 화면을 보면서 맞추게
    return;
  }
  // 위아래로 끌면 화자 트랙에 놓기 (tracks.js), 옆으로 끌면 블록 통째로 옮기기
  if (!d.moved && TK.on && Math.abs(e.clientY - d.y0) > 10 && Math.abs(e.clientY - d.y0) > Math.abs(e.clientX - d.x0) * 1.5) {
    TL.drag = null;
    return tkStartDrag(d.i, { clientX: d.x0, clientY: d.y0 });
  }
  if (!d.moved && Math.abs(e.clientX - d.x0) <= 4) return;
  if (isLite()) return;  // 라이트: 블록 통째로 옮기기 없음 (누르기만: 그 줄 고르고 그 자리로)
  if (!d.moved) { snap(); d.moved = true; video.pause(); tlCv.style.cursor = "grabbing"; }
  const len = d.e0 - d.s0, raw = d.s0 + tlTime(e) - d.t0;
  const a = tlSnap(raw, [d.s], e), b = tlSnap(raw + len, [d.s], e);
  let ns = a.hit && (!b.hit || Math.abs(a.t - raw) <= Math.abs(b.t - raw - len)) ? a.t : b.hit ? b.t - len : raw;
  d.snapT = a.hit && ns === a.t ? a.t : b.hit && ns === b.t - len ? b.t : null;
  ns = Math.min(Math.max(ns, 0), Math.max((tlDur() || ns + len) - len, 0));
  d.s.start = +ns.toFixed(2);
  d.s.end = +(ns + len).toFixed(2);
  pin(d.s, "start", "end");
});

tlCv.addEventListener("pointerup", (e) => {
  const d = TL.drag;
  TL.drag = null;
  if (!d) return;
  if (d.seek) { if (d.playing) video.play(); return; }
  if (d.range) return;
  if (d.pan) { tlCv.style.cursor = "grab"; if (!d.moved) tlSeek(e); return; }
  if (d.body && !d.moved) {  // 블록 클릭: 그 줄 선택 + 누른 자리로 재생 위치 (Ctrl·Shift로 더 고를 때는 그대로)
    if (wzOn() && !d.add && !segs()[d.i].kind) return wizShow(d.i, false, true);  // 배역 맞추기 중: 박스를 누르면 그 줄 다시 맞추기
    if (!d.add) { S.sel.clear(); tlSeek(e); }
    toggleSel(d.i);
    document.querySelector(`.line[data-i="${d.i}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    S.userScrollAt = Date.now();
    return;
  }
  if (!d.moved) return;
  commitLine(d.s);
  if (d.body) video.currentTime = d.s.start;
});
tlCv.addEventListener("pointerleave", () => { TL.hoverHead = false; TL.hoverStart = null; });
tlCv.addEventListener("lostpointercapture", () => { if (TL.drag && !TL.drag.moved) TL.drag = null; });
function tlSeek(e) {
  const sn = tlSnap(tlTime(e), [], e);
  if (TL.drag?.seek) TL.drag.snapT = sn.hit ? sn.t : null;
  video.currentTime = Math.min(Math.max(sn.t, 0), tlDur());
  S.loopIdx = findIdx(video.currentTime);
}

tlCv.addEventListener("dblclick", (e) => {
  const ks = tlKindAt(e);
  if (ks) return editLine(segs().indexOf(ks));  // 딱지 두 번: 그 줄 고치기
  const i = e.offsetY > TL_RULER ? tlBlockAt(e) : -1;
  if (i >= 0) playOnce(i);
});

// 우클릭: 막대·딱지는 줄 메뉴 (edit.js lineMenu), 빈 곳은 그 시간에 넣기
tlCv.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (e.offsetY <= TL_RULER) return;
  const ks = tlKindAt(e), i = ks ? segs().indexOf(ks) : tlBlockAt(e);
  if (i >= 0) return lineMenu(i, menuAt(e));
  const t = Math.min(Math.max(tlTime(e), 0), tlDur());
  insertMenu(menuAt(e), t, draftAt(t));
});

tlCv.addEventListener("wheel", (e) => {
  e.preventDefault();
  TL.userAt = Date.now();
  if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
    TL.left += ((e.deltaX || e.deltaY) / 100) * TL.view * 0.15;
  } else {
    const at = tlTime(e), f = e.deltaY > 0 ? 1.25 : 0.8;
    TL.view = Math.min(Math.max(TL.view * f, 2), Math.max(tlDur(), 10));
    TL.left = at - (at - TL.left) * f;  // 마우스 아래 시간은 그대로
  }
  TL.left = Math.min(Math.max(TL.left, 0), Math.max(tlDur() - TL.view, 0));
}, { passive: false });

function tlDraw() {
  const w = tlCv.clientWidth, h = tlCv.clientHeight, dpr = devicePixelRatio;
  if (!w || !h) return;
  if (tlCv.width !== Math.round(w * dpr) || tlCv.height !== Math.round(h * dpr)) {
    tlCv.width = Math.round(w * dpr);
    tlCv.height = Math.round(h * dpr);
  }
  const g = tlCtx, px = w / TL.view, now = video.currentTime, dur = tlDur();
  // 재생 위치가 움직이다 화면 밖으로 나가면 따라간다. 멈춰 있을 때 넘겨 본 화면은 그대로 둔다
  const moving = now !== TL.lastNow;
  TL.lastNow = now;
  if (moving && !TL.drag && Date.now() - TL.userAt > 1500 && (now < TL.left || now > TL.left + TL.view * 0.92)) {
    TL.left = Math.min(Math.max(now - TL.view * 0.1, 0), Math.max(dur - TL.view, 0));
  }
  // 바늘을 가장자리까지 끌면 화면이 그쪽으로 넘어간다
  const sd = TL.drag;
  if (sd?.seek) {
    const r = tlCv.getBoundingClientRect(), dir = sd.x < r.left + 24 ? -1 : sd.x > r.right - 24 ? 1 : 0;
    if (dir) {
      TL.left = Math.min(Math.max(TL.left + dir * TL.view * 0.02, 0), Math.max(dur - TL.view, 0));
      TL.userAt = Date.now();
      tlSeek({ clientX: Math.min(Math.max(sd.x, r.left), r.right), altKey: sd.alt });
    }
  }
  const x = (t) => (t - TL.left) * px;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = "#16161a";
  g.fillRect(0, 0, w, h);

  // 눈금
  const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => s * px >= 70) || 1200;
  g.fillStyle = "#212125";
  g.fillRect(0, 0, w, TL_RULER);
  g.font = "10px Consolas, monospace";
  g.textBaseline = "middle";
  for (let t = Math.floor(TL.left / step) * step; t < TL.left + TL.view; t += step) {
    const X = Math.round(x(t)) + 0.5;
    g.fillStyle = "#36363c";
    g.fillRect(X, TL_RULER - 5, 1, 5);
    g.fillStyle = "#7d7d87";
    g.fillText(fmt(t).replace(/\.0$/, ""), X + 3, TL_RULER / 2);
  }

  // 파형
  const mid = (TL_RULER + h) / 2, amp = (h - TL_RULER) / 2 - 3;
  if (TL.peaks) {
    g.fillStyle = "#4a4a54";
    const n = TL.peaks.length;
    for (let X = 0; X < w; X++) {
      const a = Math.floor((TL.left + X / px) * TL.rate), b = Math.max(Math.floor((TL.left + (X + 1) / px) * TL.rate), a + 1);
      let m = 0;
      for (let k = Math.max(a, 0); k < Math.min(b, n); k++) if (TL.peaks[k] > m) m = TL.peaks[k];
      const hh = (m / 255) * amp;
      if (hh > 0.3) g.fillRect(X, mid - hh, 1, hh * 2);
    }
  }

  // 대사 블록 (라이트는 시작선)
  const top = TL_RULER + 4, bh = h - TL_RULER - 8;
  g.font = "11px 'Malgun Gothic', sans-serif";
  g.textBaseline = "top";
  if (isLite()) tlStarts(g, x, top, bh);
  else segs().forEach((s, i) => {
    if (s.kind || s.end < TL.left || s.start > TL.left + TL.view) return;
    const X0 = x(s.start), X1 = x(s.end), c = color(s.speaker), sel = S.sel.has(i);
    const on = sel || i === S.active || (TL.drag && (TL.drag.s === s || TL.drag.partner === s));
    g.globalAlpha = sel ? 0.42 : on ? 0.32 : 0.18;
    g.fillStyle = c;
    g.fillRect(X0, top, X1 - X0, bh);
    g.globalAlpha = 1;
    g.fillRect(X0, top, 2, bh);  // 시작·끝 손잡이
    g.fillRect(X1 - 2, top, 2, bh);
    g.fillStyle = "#fff";  // 손으로 맞춘 끝: 흰 굵은 손잡이 (다시 인식해도 그대로)
    if (s.fix?.start) g.fillRect(X0, top, 3, bh);
    if (s.fix?.end) g.fillRect(X1 - 3, top, 3, bh);
    if (isMe(s.speaker)) { g.fillStyle = "#f5c542"; g.fillRect(X0, top, X1 - X0, 3); }  // 내 대사
    if (on) { g.strokeStyle = sel ? "#fff" : c; g.lineWidth = sel ? 1.5 : 1; g.strokeRect(X0 + 0.5, top + 0.5, X1 - X0 - 1, bh - 1); }
    if (X1 - X0 > 30) {
      g.save();
      g.beginPath();
      g.rect(X0 + 4, top, X1 - X0 - 8, bh);
      g.clip();
      g.fillStyle = c;
      g.fillText(spkName(s.speaker), Math.max(X0, 0) + 6, top + 4);
      segText(g, s, Math.max(X0, 0) + 6, top + 19);
      g.restore();
    }
  });

  // 장면·효과·음악·메모: 넣기 탭과 같은 종류 색. 그 시간에 옅은 세로줄 + 아래쪽 표시 딱지,
  // 장면은 다음 장면까지 · 음악은 그 끝(■, 손잡이로 끌기)이나 다음 음악까지 아래쪽에 막대
  const a = segs(), endT = tlDur(), tags = {};
  g.font = "bold 10px 'Malgun Gothic', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const kt = kindT;  // 끄는 중이면 그 시간
  TL.tagRects = [];  // 누르기·끌기용 딱지 자리 (tlKindAt)
  a.forEach((s, i) => {
    if (!s.kind) return;
    const k = isStop(s) ? "stop" : s.kind, [c, ic] = KIND_LOOK[k] || KIND_LOOK.memo;
    const nx = k === "scene" || k === "music" ? a.slice(i + 1).find((n) => n.kind === s.kind) : null;
    const t1 = nx ? kt(nx) : k === "scene" || k === "music" ? endT : kt(s);
    if (t1 < TL.left || kt(s) > TL.left + TL.view) return;
    const X0 = Math.round(x(kt(s))), X1 = Math.round(x(t1));
    g.fillStyle = c;
    if (k === "stop") { g.fillRect(X0 - 2, h - 15, 4, 13); TL.tagRects.push({ s, x0: X0 - 4, x1: X0 + 4, y0: h - 11, y1: h }); return; }  // 음악 끝 손잡이
    if (X1 > X0) { g.globalAlpha = 0.6; g.fillRect(X0, k === "scene" ? h - 4 : h - 9, X1 - X0, 3); }
    g.globalAlpha = 0.45;
    g.fillRect(X0, TL_RULER, 1, h - TL_RULER);
    g.globalAlpha = 1;
    const n = (tags[X0] = (tags[X0] || 0) + 1) - 1, ty = h - 26 - n * 16;  // 같은 자리 여럿이면 위로 쌓는다
    g.beginPath();
    g.roundRect(X0 + 1, ty, 14, 14, 3);
    g.fill();
    TL.tagRects.push({ s, x0: X0 + 1, x1: X0 + 15, y0: ty, y1: ty + 14 });
    g.fillStyle = "#16161a";
    g.fillText(ic, X0 + 8, ty + 7.5);
  });
  g.textAlign = "left";
  if (KD?.moved) {  // 딱지를 끄는 중: 놓을 시간
    const label = fmt(KD.t), lx = Math.min(Math.max(x(KD.t) + 18, 2), w - 60);
    g.font = "11px Consolas, monospace";
    g.fillStyle = "rgba(0,0,0,.8)";
    g.fillRect(lx - 4, TL_RULER + 2, g.measureText(label).width + 8, 16);
    g.fillStyle = "#fff";
    g.textBaseline = "middle";
    g.fillText(label, lx, TL_RULER + 10);
  }

  // 끄는 중: 붙은 자리 표시 + 시간
  const d = TL.drag;
  if (d && d.moved && (d.edge || d.body || d.seek)) {
    if (d.snapT != null) { g.fillStyle = "#f5c542"; g.fillRect(Math.round(x(d.snapT)), TL_RULER, 1, h - TL_RULER); }
    const label = d.seek ? fmt(now) : d.edge ? fmt(d.s[d.which]) : `${fmt(d.s.start)} ~ ${fmt(d.s.end)}`;
    const lx = Math.min(Math.max(x(d.seek ? now : d.edge ? d.s[d.which] : d.s.start) + 6, 2), w - g.measureText(label).width - 10);
    g.font = "11px Consolas, monospace";
    g.fillStyle = "rgba(0,0,0,.8)";
    g.fillRect(lx - 4, h - 20, g.measureText(label).width + 8, 16);
    g.fillStyle = "#fff";
    g.textBaseline = "middle";
    g.fillText(label, lx, h - 12);
  }

  if (REDO.range) {  // 다시 인식할 구간 (끈 그대로)
    const [a, b] = REDO.range.map((t) => Math.round(x(t)));
    g.fillStyle = "rgba(75,139,255,.22)";
    g.fillRect(a, TL_RULER, b - a, h - TL_RULER);
    g.fillStyle = "#4b8bff";
    g.fillRect(a, TL_RULER, 1, h - TL_RULER);
    g.fillRect(b, TL_RULER, 1, h - TL_RULER);
  }
  if (toolDrag?.drop?.tl) {  // 넣기 탭에서 끄는 중: 놓을 시간에 종류 색 세로줄 (시간은 따라다니는 표시에)
    const X = Math.round(x(toolDrag.drop.t)), c = KIND_LOOK[toolDrag.k][0];
    g.fillStyle = c;
    g.fillRect(X - 1, TL_RULER, 2, h - TL_RULER);
  }
  // 재생 위치: 눈금 줄에 잡을 수 있는 머리 (잡을 때·올렸을 때 밝게)
  const P = Math.round(x(now)) + 0.5, hot = TL.hoverHead || d?.seek;
  g.fillStyle = hot ? "#8fb6ff" : "#4b8bff";
  g.fillRect(P - 1, 0, 2, h);
  g.beginPath();
  g.moveTo(P - 6, 0); g.lineTo(P + 6, 0); g.lineTo(P + 6, TL_RULER - 6); g.lineTo(P, TL_RULER); g.lineTo(P - 6, TL_RULER - 6);
  g.fill();
}

// 라이트 타임라인: 대사마다 시작에 화자 색 세로선 + 이름. 박스·끝은 그리지 않는다 (끝은 맞추지 않으니까)
function tlStarts(g, x, top, bh) {
  const a = segs();
  a.forEach((s, i) => {
    if (s.kind || s.start < TL.left - 2 || s.start > TL.left + TL.view) return;
    const X = Math.round(x(s.start)), c = color(s.speaker), sel = S.sel.has(i);
    const on = sel || i === S.active || TL.drag?.s === s, hot = on || TL.hoverStart === s;
    g.fillStyle = sel ? "#fff" : c;
    g.globalAlpha = hot ? 1 : 0.75;
    g.fillRect(X - (hot ? 1 : 0), top, hot ? 3 : 2, bh);
    g.beginPath();  // 아래 손잡이: 끌어서 시작을 맞추는 곳이라는 표시 (마우스를 올리면 커진다)
    g.roundRect(X - (hot ? 5 : 3), top + bh - (hot ? 16 : 12), hot ? 11 : 7, hot ? 16 : 12, 3);
    g.fill();
    g.globalAlpha = 1;
    if (isMe(s.speaker)) { g.fillStyle = "#f5c542"; g.fillRect(X, top, 8, 3); }  // 내 대사
    const nx = a.slice(i + 1).find((n) => !n.kind), room = (nx ? x(nx.start) : Infinity) - X - 8;
    if (room > 24) {  // 다음 시작선까지 자리가 있으면 이름
      g.save();
      g.beginPath();
      g.rect(X + 4, top, room, 16);
      g.clip();
      g.fillStyle = on ? "#fff" : c;
      g.fillText(spkName(s.speaker), X + 5, top + 2);
      g.restore();
    }
  });
}

// 조각 안의 글: 감정·지문이 있으면 (웃으며) 를 대본과 같은 색으로 앞에 (화자 트랙도 쓴다)
function segText(g, s, x, y) {
  if (s.dir) {
    const d = `(${s.dir}) `;
    g.fillStyle = "#c9a86a";
    g.fillText(d, x, y);
    x += g.measureText(d).width;
  }
  g.fillStyle = "#ececef";
  g.fillText(s.text, x, y);
}

(function loop() {
  if (S.project && !$("editor").hidden) { tlDraw(); tkDraw(); tkGate(); }
  requestAnimationFrame(loop);
})();
