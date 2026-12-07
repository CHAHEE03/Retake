"""SRT / TXT / 대본 문서(HTML·PDF·DOCX) 내보내기, JSON 프로젝트 저장·불러오기."""
import base64
import html
import json
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path

from . import capture


def _name(project, seg):
    return project["speakers"].get(seg["speaker"], seg["speaker"])


def _ts(sec):
    ms = round(sec * 1000)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


def _lines(project):
    return [s for s in project["segments"] if not s.get("kind")]


OL_GAP = 0.15  # 이만큼 넘게 앞 대사 끝보다 먼저 시작하면 겹침 (ui/web/app.js olIds 와 같게)


def _ol_ids(project):
    """앞 대사(다른 화자)가 끝나기 전에 시작하는 대사들의 id: 대본에 OL(겹침)로 적는다"""
    out, prev = set(), None
    for s in _lines(project):
        if prev and s["speaker"] != prev["speaker"] and s["start"] < prev["end"] - OL_GAP:
            out.add(s["id"])
        prev = s
    return out


def _dir_text(seg, ol):
    """(지문) 안에 들어갈 글: 겹치면 맨 앞에 OL (직접 OL 을 적었으면 한 번만)"""
    parts = [x.strip() for x in (seg.get("dir") or "").split(",") if x.strip()]
    return ", ".join((["OL"] if seg.get("id") in ol and "OL" not in parts else []) + parts)


def _plain(text):
    """호흡 표시 / 를 뺀 글"""
    return " ".join(text.replace("/", " ").split())


# 번역 대본을 '같이' 내보낼 때 화면(ui/web app.js langSegs)이 원문을 seg["sub"] 에 넣어 보낸다 → 형식마다 대사 아래 둘째 줄로.
# 번역문만·원문만은 화면에서 text 를 바꿔 보내서 여기선 할 일이 없다

def to_srt(project, names=True, burn=False, dirs=False, shift=0.0) -> str:
    """burn: 영상에 입힐 자막용 (호흡 표시 / 를 뺀다). dirs: (지문) 붙이기. shift: 시간을 앞당길 초 (구간만 내보낼 때)"""
    def text(s):
        t = _plain(s["text"]) if burn else s["text"]
        if dirs and (s.get("dir") or "").strip():
            t = f"({s['dir'].strip()}) {t}"
        t = f"{_name(project, s)}: {t}" if names else t
        return t + ("\n" + (_plain(s["sub"]) if burn else s["sub"]) if s.get("sub") else "")
    return "\n".join(f"{i}\n{_ts(max(s['start'] - shift, 0))} --> {_ts(max(s['end'] - shift, 0))}\n{text(s)}\n"
                     for i, s in enumerate(_lines(project), 1))


def credit():
    """출력물 맨 아래 한 줄: 개인 연습·소장용 안내 (프로그램·만든이는 넣지 않는다)"""
    return "성우 지망생의 개인 연습·소장용 대본입니다. 상업적으로 이용되지 않으며, 원작의 저작권은 권리자에게 있습니다."


def to_txt(project, fmt="name", footer=False) -> str:
    """fmt: name "이름: 대사" / time "[00:01] 이름: 대사" / text "대사" """
    def row(s):
        if fmt == "text":
            return s["text"]
        t = f"{_name(project, s)}: {s['text']}"
        return f"[{int(s['start']) // 60:02}:{int(s['start']) % 60:02}] {t}" if fmt == "time" else t

    def row2(s):  # 원문 둘째 줄은 대사 글자 자리에 맞춰 들여 쓴다
        r = row(s)
        return r + (f"\n{' ' * (len(r) - len(s['text']))}{s['sub']}" if s.get("sub") else "")
    return "".join(row2(s) + "\n" for s in _lines(project)) + (f"\n-- {credit()}\n" if footer else "")


# 내보내기 창에서 바꿀 수 있는 문서 옵션 (export.js 기본값과 같게)
# num: 대사 번호 (seg["no"], 화면이 전체 대본 기준으로 매겨 보낸다 → 범위를 골라도 번호가 같다)
DOC_OPTS = {"cast": True, "dir": True, "shots": True, "times": False, "num": False, "highlight": True,
            "breath": True, "credit": True, "size": 15, "spacing": 1.75, "paper": "A4", "margin": 16}
SHOT_EXTENSIONS = {".jpg": "jpeg", ".png": "png", ".gif": "gif"}

DOC_CSS = """
body { font-family: "Pretendard", "Malgun Gothic", sans-serif; color: #1b1b1f;
  max-width: 760px; margin: 40px auto; padding: 0 20px; }
h1 { font-size: 24px; margin: 0 0 24px; letter-spacing: -.02em; }
h2 { font-size: 15px; margin: 28px 0 10px; }
.cast p { margin: 2px 0; }
.cast .grp { margin-top: 14px; }
.who { margin: 14px 0 28px; padding-bottom: 20px; border-bottom: 1px solid #e4e4e8; }
.who p { margin: 0 0 8px; }
.scene { font-weight: 700; margin: 34px 0 14px; }
.sd { font-weight: 700; margin: -10px 0 14px; }
.mood { color: #7a7a85; font-size: .85em; margin: -8px 0 16px; }
.e { font-weight: 700; margin: 0 0 16px; }
.act { color: #55555f; font-weight: 700; margin: 0 0 16px; }
.m { color: #3557c5; font-weight: 700; margin: 0 0 16px; }
.memo { color: #d04a4a; margin: 0 0 8px; }
.turn { margin: 0 0 16px; break-inside: avoid; }
.turn b { font-weight: 700; }
.turn.me { background: #fff3b0; box-shadow: -6px 0 0 #fff3b0, 6px 0 0 #fff3b0; }
.dir { color: #6b6b75; font-weight: 700; }
.sub { color: #6b6b75; font-size: .92em; }
.br { color: #d04a4a; font-weight: 700; margin: 0 .2em; }
figure { margin: 22px 0 10px; break-inside: avoid; display: flex; gap: 6px; }
figure img { width: calc((100% - 12px) / 3); aspect-ratio: 16 / 9; object-fit: cover; border-radius: 3px; display: block; }
.end { text-align: center; margin: 48px 0 0; font-weight: 700; }
.wc { display: flex; gap: 14px; align-items: flex-start; break-inside: avoid; margin: 0 0 10px; }
.wc b { display: block; margin-bottom: 3px; }
.wc p { margin: 0; }
.who.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 26px 34px; }
.pp { width: 84px; height: 112px; border-radius: 3px; object-fit: cover; flex: none; }
.bgm { width: 26px; height: 26px; margin-right: 6px; border-radius: 50%; border: 1px solid #c9c9d2; background: #fff; color: #555; font-size: 11px; cursor: pointer; vertical-align: middle; }
.bgm:not(.stop)::before { content: "▶"; }
.bgm.on { background: #2f6bff; border-color: #2f6bff; color: #fff; }
.bgm.on::before { content: "❚❚"; }
@media print { .bgm { display: none; } }
.credit { margin: 56px 0 0; padding-top: 10px; border-top: 1px solid #e4e4e8; color: #9a9aa3; font-size: 11px; text-align: center; }
.t { color: #8a8a94; font: 500 .8em Consolas, monospace; margin-right: .5em; }
@media print { body { margin: 0; max-width: none; } }
"""


def _esc_text(text, breath=True):
    if not breath:
        return html.escape(_plain(text))
    return "<span class=\"br\">/</span>".join(html.escape(x.strip()) for x in text.split("/"))


def _sound(text):
    """(기침) 처럼 괄호뿐인 대사: 말이 아니라 소리라 지문처럼 연하게 (ui/web scenes.js isSoundLine 과 같게)"""
    return bool(re.fullmatch(r"\(.+\)", (text or "").strip()))


def _line_html(seg, o=DOC_OPTS, ol=()):
    d = _dir_text(seg, ol) if o["dir"] else ""
    t = _esc_text(seg["text"], o["breath"])
    sub = f"<br><span class=\"sub\">{_esc_text(seg['sub'], o['breath'])}</span>" if seg.get("sub") else ""
    return (f"<span class=\"dir\">({html.escape(d)})</span> " if d else "") + (f"<span class=\"dir\">{t}</span>" if _sound(seg["text"]) else t) + sub


def _spk_order(project):
    ids = {s["speaker"] for s in _lines(project)}
    return [k for k in sorted(project["speakers"], key=lambda k: int(str(k).split("_")[-1]))
            if k in ids]


CODE_SETS = {"ㄱ": "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌ", "a": "abcdefghijkl", "1": "123456789"}  # edit.js 와 같게


def _schemes(project):
    """읽는 인원 구성들. 예전 파일(readers + cast[화자].reader)은 구성 하나로 본다"""
    if "schemes" in project:
        return project["schemes"] or []
    rs = project.get("readers") or []
    if not rs:
        return []
    men = sum(r.get("gender") == "남" for r in rs)
    assign = {k: c["reader"] for k, c in (project.get("cast") or {}).items() if c.get("reader")}
    return [{"style": "ㄱ", "men": men, "women": len(rs) - men, "assign": assign}]


def _readers(sc):
    """[(기호, 성별)] 남자 먼저, 여자 다음"""
    gs = ["남"] * sc["men"] + ["여"] * sc["women"]
    return [(CODE_SETS[sc["style"]][n], g) for n, g in enumerate(gs)]


def _code_label(sc, code):
    return code if sc["style"] == "ㄱ" else code + ")"


def _cast_html(project):
    """등장인물: 읽는 인원 구성마다 배역 나누기 표 + 인물 소개"""
    cast, out = project.get("cast") or {}, []
    order = _spk_order(project)
    for sc in _schemes(project):
        out.append(f"<p class=\"grp\"><b>[ {sc['men']}남 {sc['women']}녀 ]</b></p>")
        for code, g in _readers(sc):
            who = [project["speakers"][k] for k in order if (sc.get("assign") or {}).get(k) == code]
            out.append(f"<p>{g} - {html.escape(_code_label(sc, code))} {html.escape(', '.join(who))}</p>")
    # 인물 소개: 두 칸 격자. 왼쪽 세로 사진, 오른쪽 "기호) 이름 (나이)" + 소개
    who, photos = [], False
    for k in order:
        c = cast.get(k) or {}
        photo, desc = _photo(c), (c.get("desc") or "").strip()
        if not (photo or desc):
            continue
        photos = photos or bool(photo)
        code = _codes(project, k)
        info = ", ".join(x for x in (c.get("gender"), c.get("age")) if x)
        head = html.escape((code + " " if code else "") + project["speakers"][k]) + (f" ({html.escape(info)})" if info else "")
        img = f"<img class=\"pp\" src=\"{photo}\" alt=\"\">" if photo else ""
        who.append(f"<div class=\"wc\">{img}<div><b>{head}</b><p>{html.escape(desc)}</p></div></div>")
    if not (out or who):  # 배역도 소개도 없으면 제목도 안 넣는다
        return ""
    cls = "who grid" if photos else "who"
    return ("<h2>- 등장인물 -</h2><div class=\"cast\">" + "".join(out) + "</div>"
            + f"<div class=\"{cls}\">{''.join(who)}</div>")


PHOTO = re.compile(r"data:image/jpeg;base64,[A-Za-z0-9+/]+=*")


def _photo(c):
    """등장인물 사진(castphoto.js 가 만든 jpg data URL). 모양이 다르거나 너무 크면 넣지 않는다"""
    v = c.get("photo") or ""
    return v if len(v) < 400_000 and PHOTO.fullmatch(v) else ""


AUDIO_MIME = {".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg",
              ".opus": "audio/ogg", ".wav": "audio/wav", ".flac": "audio/flac"}
BGM_MAX = 60e6  # 바이트. 이보다 크면 html이 너무 무거워진다
BGM_JS = """<script>
document.addEventListener("click", (e) => {
  const b = e.target.closest(".bgm"); if (!b) return;
  const a = b.dataset.a && document.getElementById(b.dataset.a);
  for (const x of document.querySelectorAll("audio")) if (x !== a) x.pause();
  if (a) a.paused ? a.play() : a.pause();
});
for (const a of document.querySelectorAll("audio")) {
  const b = document.querySelector(`[data-a="${a.id}"]`);
  a.onplay = () => b.classList.add("on"); a.onpause = a.onended = () => b.classList.remove("on");
}
</script>"""


def bgm_ok(path):
    """html에 넣을 수 있는 브금 파일인가"""
    return bool(path) and Path(path).suffix.lower() in AUDIO_MIME and os.path.isfile(path) and os.path.getsize(path) <= BGM_MAX


def _bgm_button(s, mode, end, n):
    """▶M. 줄의 재생 버튼. mode: "embed"(파일을 html 안에) / "preview"(버튼만) / 없음. ■ 줄은 멈춤 버튼"""
    if not mode:
        return ""
    if end:
        return "<button class=\"bgm stop\" title=\"음악 멈추기\">■</button>"
    path = s.get("bgm")
    if not bgm_ok(path):
        return ""
    if mode != "embed":
        return "<button class=\"bgm\" title=\"배경 음악 재생\"></button>"
    data = base64.b64encode(Path(path).read_bytes()).decode()
    mime = AUDIO_MIME[Path(path).suffix.lower()]
    return (f"<audio id=\"bgm{n}\" preload=\"none\" src=\"data:{mime};base64,{data}\"></audio>"
            f"<button class=\"bgm\" data-a=\"bgm{n}\" title=\"배경 음악 재생 · 멈춤\"></button>")


def _codes(project, spk):
    """대사 앞 기호: 모든 구성의 기호를 이어 붙인다 (ㄱ + a → "ㄱa)")"""
    codes = "".join((sc.get("assign") or {}).get(spk, "") for sc in _schemes(project))
    return codes + ")" if codes else ""


def to_html(project, shots_dir=None, highlight=True, opts=None) -> str:
    """블로그 대본 형식: 등장인물, # 장면, E. 효과, ▶M. 음악, '코드) 이름 : (지문) 대사'. opts: DOC_OPTS 중 바꿀 것"""
    o = {**DOC_OPTS, "highlight": highlight, **(opts or {})}
    title = project.get("title") or Path(project.get("media_path", "대본")).stem
    me = set(project.get("me") or []) if o["highlight"] else set()
    page = (f"@page {{ size: {o['paper']}; margin: 18mm {int(o['margin'])}mm; }}\n"
            f"body {{ font-size: {float(o['size']):g}px; line-height: {float(o['spacing']):g}; }}")
    out = [f"<!doctype html><html lang=\"ko\"><meta charset=\"utf-8\"><title>{html.escape(title)}</title>",
           f"<style>{DOC_CSS}\n{page}</style><body><h1>{html.escape(title)}</h1>",
           _cast_html(project) if o["cast"] else ""]
    turn = None  # 지금 쓰는 사람
    ol = _ol_ids(project)

    def close():
        nonlocal turn
        if turn is not None:
            out.append("</p>")
            turn = None

    for s in project["segments"]:
        shots = [Path(shots_dir) / f for f in capture.shots_of(s)] if o["shots"] and shots_dir else []
        shots = [f for f in shots if f.is_file()]
        kind = s.get("kind")
        if kind:
            close()
            t = _esc_text(s.get("text", ""), o["breath"])
            if kind == "scene":
                when = f" ({html.escape(s['when'])})" if s.get("when") else ""
                out.append(f"<p class=\"scene\"># {t}{when}</p>")
                if s.get("desc"):
                    out.append(f"<p class=\"sd\">({html.escape(s['desc'])})</p>")
                if s.get("mood"):
                    out.append(f"<p class=\"mood\">분위기 · {html.escape(' · '.join(s['mood']))}</p>")
            elif kind == "act":
                out.append(f"<p class=\"act\">({t})</p>")
            elif kind == "effect":
                out.append(f"<p class=\"e\">E. {t}</p>")
            elif kind == "music":
                end = t.strip() in ("", "■")
                out.append(f"<p class=\"m\">{_bgm_button(s, o.get('bgm'), end, len(out))}{'■' if end else '▶M. ' + t}</p>")
            else:
                out.append(f"<p class=\"memo\">(* {t})</p>")
        if shots:  # 한 줄에 3장까지 가로로
            close()
            imgs = "".join(f"<img class=\"s\" src=\"data:image/{SHOT_EXTENSIONS.get(f.suffix.lower(), 'jpeg')};base64,"
                           f"{base64.b64encode(f.read_bytes()).decode()}\" alt=\"\">" for f in shots)
            out.append(f"<figure class=\"n{len(shots)}\">{imgs}</figure>")
        if kind:
            continue
        stamp = (f"<span class=\"t\">{s['no']}.</span>" if o["num"] and s.get("no") else "")             + (f"<span class=\"t\">{int(s['start']) // 60:02}:{int(s['start']) % 60:02}</span>" if o["times"] else "")
        if s["speaker"] == turn:
            out.append("<br>" + stamp + _line_html(s, o, ol))
        else:
            close()
            code = _codes(project, s["speaker"])
            label = (f"{html.escape(code)} " if code else "") + html.escape(_name(project, s))
            cls = "turn me" if s["speaker"] in me else "turn"
            out.append(f"<p class=\"{cls}\">{stamp}<b>{label} :</b> {_line_html(s, o, ol)}")
            turn = s["speaker"]
    close()
    out.append("<p class=\"end\">- 수고하셨습니다 -</p>")
    if o.get("bgm") and "class=\"bgm" in "".join(out):
        out.append(BGM_JS)
    if o["credit"]:
        out.append(f"<p class=\"credit\">{html.escape(credit())}</p>")
    out.append("</body></html>")
    return "\n".join(out)


def doc_parts(project, opts=None):
    """앱 [대본] 보기의 머리(제목·등장인물)와 꼬리(수고하셨습니다·출처). to_html 과 같은 글·CSS 라 출력물과 같아 보인다
    (화면은 shadow DOM 에 넣어 앱 CSS 와 안 섞인다)"""
    o = {**DOC_OPTS, **(opts or {})}
    title = project.get("title") or Path(project.get("media_path", "대본")).stem
    css = (DOC_CSS.replace("body {", ".page {")
           + f"\n.page {{ margin: 0; padding: 0; max-width: none; font-size: {float(o['size']):g}px; line-height: {float(o['spacing']):g}; }}")
    head = f"<div class=\"page\"><h1>{html.escape(title)}</h1>{_cast_html(project) if o['cast'] else ''}</div>"
    foot = ("<div class=\"page\"><p class=\"end\">- 수고하셨습니다 -</p>"
            + (f"<p class=\"credit\">{html.escape(credit())}</p>" if o["credit"] else "") + "</div>")
    return {"css": css, "head": head, "foot": foot}


def to_md(project, opts=None) -> str:
    """마크다운 대본: 노션·깃허브·블로그에 붙여 넣기 좋게. 사진은 넣지 않는다 (파일이 따로라서)"""
    o = {**DOC_OPTS, **(opts or {})}
    title = project.get("title") or Path(project.get("media_path", "대본")).stem
    esc = lambda t: re.sub(r"([\\`*_\[\]#<>|])", r"\\\1", t)  # 마크다운 기호가 글자로 보이게
    out = [f"# {esc(title)}", ""]
    ol = _ol_ids(project)
    if o["cast"]:
        order = _spk_order(project)
        rows = []
        for sc in _schemes(project):
            rows.append(f"**[ {sc['men']}남 {sc['women']}녀 ]**  ")
            for code, g in _readers(sc):
                who = [project["speakers"][k] for k in order if (sc.get("assign") or {}).get(k) == code]
                rows.append(f"{g} - {esc(_code_label(sc, code))} {esc(', '.join(who))}  ")
        cast = project.get("cast") or {}
        for k in order:
            if (cast.get(k) or {}).get("desc"):
                rows.append(f"**{esc(project['speakers'][k])}** | {esc(cast[k]['desc'])}  ")
        if rows:
            out += ["## 등장인물", "", *rows, ""]
    out += ["---", ""]
    text = lambda t: esc(t) if o["breath"] else esc(_plain(t))
    for s in project["segments"]:
        kind = s.get("kind")
        if kind == "scene":
            out += [f"### # {text(s.get('text', ''))}" + (f" ({esc(s['when'])})" if s.get("when") else ""), ""]
            if s.get("desc"):
                out += [f"**({esc(s['desc'])})**", ""]
            if s.get("mood"):
                out += [f"*분위기 · {esc(' · '.join(s['mood']))}*", ""]
        elif kind == "act":
            out += [f"**({text(s.get('text', ''))})**", ""]
        elif kind == "effect":
            out += [f"**E. {text(s.get('text', ''))}**", ""]
        elif kind == "music":
            out += [f"**▶M. {text(s.get('text', ''))}**", ""]
        elif kind:
            out += [f"*(\\* {text(s.get('text', ''))})*", ""]
        else:
            code = _codes(project, s["speaker"])
            d = _dir_text(s, ol) if o["dir"] else ""
            stamp = (f"`{s['no']}.` " if o["num"] and s.get("no") else "") + (f"`{int(s['start']) // 60:02}:{int(s['start']) % 60:02}` " if o["times"] else "")
            out += [f"{stamp}**{esc((code + ' ' if code else '') + _name(project, s))} :** "
                    + (f"**({esc(d)})** " if d else "") + (f"*{text(s['text'])}*" if _sound(s["text"]) else text(s["text"]))
                    + (f"  \n<sub>{text(s['sub'])}</sub>" if s.get("sub") else ""), ""]
    out.append("*- 수고하셨습니다 -*")
    if o["credit"]:
        out += ["", "---", f"<sub>{esc(credit())}</sub>"]
    return "\n".join(out) + "\n"


# ── 워드(.docx): 라이브러리 없이 OOXML을 직접 zip에 담는다. 모양은 to_html 과 같게 ──
W_NS = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
        'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"')
PAPER_TW = {"A4": (11906, 16838), "B5": (9978, 14173), "letter": (12240, 15840)}  # 가로·세로 (1/20pt)
FONT = "Malgun Gothic"


def _img_size(b):
    """jpg·png·gif 가로세로 픽셀. 모르면 16:9"""
    if len(b) >= 24 and b.startswith(b"\x89PNG\r\n\x1a\n") and b[12:16] == b"IHDR":
        return int.from_bytes(b[16:20], "big"), int.from_bytes(b[20:24], "big")
    if b[:6] in (b"GIF87a", b"GIF89a"):
        return int.from_bytes(b[6:8], "little"), int.from_bytes(b[8:10], "little")
    i = 2
    while i + 9 < len(b) and b[i] == 0xFF:
        m, n = b[i + 1], int.from_bytes(b[i + 2:i + 4], "big")
        if m in (0xC0, 0xC1, 0xC2):
            return int.from_bytes(b[i + 7:i + 9], "big"), int.from_bytes(b[i + 5:i + 7], "big")
        i += 2 + n
    return 16, 9


def _run(text, b=False, color=None, size=None, mono=False):
    pr = ("<w:b/>" if b else "") + (f'<w:color w:val="{color}"/>' if color else "") \
        + (f'<w:sz w:val="{size}"/>' if size else "") + ('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>' if mono else "")
    return f'<w:r>{"<w:rPr>" + pr + "</w:rPr>" if pr else ""}<w:t xml:space="preserve">{html.escape(text, False)}</w:t></w:r>'


def _para(runs, after=None, before=None, align=None, fill=None, keep=False):
    pr = ("<w:keepLines/>" if keep else "") + (f'<w:shd w:val="clear" w:color="auto" w:fill="{fill}"/>' if fill else "") \
        + (f'<w:spacing{f" w:before=\"{before}\"" if before is not None else ""}{f" w:after=\"{after}\"" if after is not None else ""}/>'
           if before is not None or after is not None else "") + (f'<w:jc w:val="{align}"/>' if align else "")
    return f'<w:p>{"<w:pPr>" + pr + "</w:pPr>" if pr else ""}{"".join(runs)}</w:p>'


def _text_runs(text, o, color=None, b=False):
    """호흡 표시 / 는 빨간 굵은 글자로"""
    if not o["breath"]:
        return [_run(_plain(text), b, color)]
    out = []
    for n, part in enumerate(text.split("/")):
        if n:
            out.append(_run(" / ", True, "D04A4A"))
        out.append(_run(part.strip(), b, color))
    return out


def to_docx(project, path, shots_dir=None, opts=None):
    """워드 대본: 등장인물, # 장면, E. 효과, ▶M. 음악, '코드) 이름 : (지문) 대사', 장면 사진"""
    import zipfile
    o = {**DOC_OPTS, **(opts or {})}
    title = project.get("title") or Path(project.get("media_path", "대본")).stem
    me = set(project.get("me") or []) if o["highlight"] else set()
    ol = _ol_ids(project)
    media, body = [], []  # media: (파일 이름, 바이트)

    def img(data, ext, width_cm):
        media.append((f"img{len(media) + 1}.{ext}", data))
        n = len(media)
        w, h = _img_size(data)
        cx = int(width_cm * 360000)
        cy = int(cx * h / max(w, 1))
        return (f'<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/>'
                f'<wp:docPr id="{n}" name="그림 {n}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
                f'<pic:pic><pic:nvPicPr><pic:cNvPr id="{n}" name="그림 {n}"/><pic:cNvPicPr/></pic:nvPicPr>'
                f'<pic:blipFill><a:blip r:embed="rImg{n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
                f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
                f'</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>')

    body.append(_para([_run(title, True, size=48)], after=360))
    if o["cast"]:
        head_at = len(body)
        order = _spk_order(project)
        for sc in _schemes(project):
            body.append(_para([_run(f"[ {sc['men']}남 {sc['women']}녀 ]", True)], before=200, after=40))
            for code, g in _readers(sc):
                who = [project["speakers"][k] for k in order if (sc.get("assign") or {}).get(k) == code]
                body.append(_para([_run(f"{g} - {_code_label(sc, code)} {', '.join(who)}")], after=40))
        cast = project.get("cast") or {}
        for k in order:
            c = cast.get(k) or {}
            photo, desc = _photo(c), (c.get("desc") or "").strip()
            if not (photo or desc):
                continue
            code = _codes(project, k)
            info = ", ".join(x for x in (c.get("gender"), c.get("age")) if x)
            head = (code + " " if code else "") + project["speakers"][k] + (f" ({info})" if info else "")
            pic = img(base64.b64decode(photo.split(",", 1)[1]), "jpeg", 2.2) + '<w:r><w:t xml:space="preserve">  </w:t></w:r>' if photo else ""
            body.append(_para([pic, _run(head, True), "<w:r><w:br/></w:r>" if desc else "", _run(desc)], before=160, after=0, keep=True))
        if len(body) > head_at:  # 적은 게 있을 때만 제목을 단다
            body.insert(head_at, _para([_run("- 등장인물 -", True, size=30)], before=360, after=160))
            body.append(_para([], after=200))
    turn = None
    for s in project["segments"]:
        shots = [Path(shots_dir) / f for f in capture.shots_of(s)] if o["shots"] and shots_dir else []
        shots = [f for f in shots if f.is_file()]
        kind = s.get("kind")
        if kind:
            turn = None
            t = s.get("text", "")
            if kind == "scene":
                body.append(_para([_run("# ", True), *_text_runs(t, o, b=True)] + ([_run(f" ({s['when']})", True)] if s.get("when") else []),
                                  before=480, after=200))
                if s.get("desc"):
                    body.append(_para([_run(f"({s['desc']})", True)], after=200))
                if s.get("mood"):
                    body.append(_para([_run("분위기 · " + " · ".join(s["mood"]), color="7A7A85", size=round(o["size"] * 1.3))], after=200))
            elif kind == "act":
                body.append(_para([_run("(", True, color="55555F"), *_text_runs(t, o, "55555F", b=True), _run(")", True, color="55555F")], after=200))
            elif kind == "effect":
                body.append(_para([_run("E. ", True), *_text_runs(t, o, b=True)], after=200))
            elif kind == "music":
                end = t.strip() in ("", "■")
                body.append(_para([_run("■", True, "3557C5")] if end else [_run("▶M. ", True, "3557C5"), *_text_runs(t, o, "3557C5", True)], after=200))
            else:
                body.append(_para([_run("(* ", color="D04A4A"), *_text_runs(t, o, "D04A4A"), _run(")", color="D04A4A")], after=100))
        if shots:  # 한 줄에 3장까지 가로로
            turn = None
            w = 5.4  # 한 장이어도 여러 장일 때와 같은 크기
            body.append(_para([img(f.read_bytes(), SHOT_EXTENSIONS.get(f.suffix.lower(), "jpeg"), w) + '<w:r><w:t xml:space="preserve"> </w:t></w:r>'
                               for f in shots], before=300, after=140, keep=True))
        if kind:
            continue
        stamp = ([_run(f"{s['no']}. ", color="8A8A94", mono=True)] if o["num"] and s.get("no") else [])             + ([_run(f"{int(s['start']) // 60:02}:{int(s['start']) % 60:02} ", color="8A8A94", mono=True)] if o["times"] else [])
        runs = []
        d = _dir_text(s, ol) if o["dir"] else ""
        if d:
            runs.append(_run(f"({d}) ", True, color="6B6B75"))
        runs += _text_runs(s["text"], o, "6B6B75" if _sound(s["text"]) else None)
        if s.get("sub"):  # 번역 대본 '같이': 원문을 다음 줄에 회색으로
            runs += ["<w:r><w:br/></w:r>", *_text_runs(s["sub"], o, "6B6B75")]
        if s["speaker"] == turn:  # 같은 사람이 이어 말하면 한 문단에서 줄만 바꾼다
            body[-1] = body[-1].replace("</w:p>", "<w:r><w:br/></w:r>" + "".join(stamp + runs) + "</w:p>")
            continue
        code = _codes(project, s["speaker"])
        label = (code + " " if code else "") + _name(project, s) + " : "
        body.append(_para([*stamp, _run(label, True), *runs], after=200, keep=True, fill="FFF3B0" if s["speaker"] in me else None))
        turn = s["speaker"]
    body.append(_para([_run("- 수고하셨습니다 -", True)], before=720, align="center"))
    if o["credit"]:
        body.append(_para([_run(credit(), color="9A9AA3", size=16)], before=600, align="center"))

    pw, ph = PAPER_TW.get(o["paper"], PAPER_TW["A4"])
    mx, my = int(float(o["margin"]) * 56.7), int(18 * 56.7)
    sect = (f'<w:sectPr><w:pgSz w:w="{pw}" w:h="{ph}"/>'
            f'<w:pgMar w:top="{my}" w:right="{mx}" w:bottom="{my}" w:left="{mx}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>')
    doc = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {W_NS}><w:body>{"".join(body)}{sect}</w:body></w:document>'
    size = round(float(o["size"]) * 1.5)  # px → 반 포인트 (1px = 0.75pt)
    styles = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles {W_NS}><w:docDefaults><w:rPrDefault><w:rPr>'
              f'<w:rFonts w:ascii="{FONT}" w:hAnsi="{FONT}" w:eastAsia="{FONT}" w:cs="{FONT}"/><w:sz w:val="{size}"/><w:szCs w:val="{size}"/>'
              f'<w:lang w:val="ko-KR" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>'
              f'<w:spacing w:after="0" w:line="{round(float(o["spacing"]) * 240)}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>')
    rels = "".join(f'<Relationship Id="rImg{n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/{name}"/>'
                   for n, (name, _) in enumerate(media, 1))
    rel_head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml",
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>'
                   '<Default Extension="gif" ContentType="image/gif"/><Default Extension="png" ContentType="image/png"/>'
                   '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
                   '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>')
        z.writestr("_rels/.rels", rel_head + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr("word/_rels/document.xml.rels", rel_head + '<Relationship Id="rSt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' + rels + "</Relationships>")
        z.writestr("word/document.xml", doc)
        z.writestr("word/styles.xml", styles)
        for name, data in media:
            z.writestr("word/media/" + name, data)


def _edge():
    for base in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles"), os.environ.get("LOCALAPPDATA")):
        if base and (p := Path(base) / "Microsoft/Edge/Application/msedge.exe").is_file():
            return str(p)
    return None


def to_pdf(html_text, pdf_path):
    """윈도우에 기본으로 깔린 Edge로 인쇄한다 (따로 설치할 것 없음)."""
    edge = _edge()
    if not edge:
        raise RuntimeError("PDF로 만들려면 Microsoft Edge가 필요해요. HTML로 내보낸 뒤 인쇄해 주세요.")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        src = Path(tmp) / "script.html"
        src.write_text(html_text, encoding="utf-8")
        out = Path(tmp) / "script.pdf"
        # 사용자가 쓰는 Edge와 섞이지 않게 임시 프로필로
        r = subprocess.run([edge, "--headless", "--disable-gpu", "--no-first-run", f"--user-data-dir={tmp}/edge",
                            "--no-pdf-header-footer", f"--print-to-pdf={out}", src.as_uri()],
                           capture_output=True, timeout=120, creationflags=0x08000000)
        # msedge.exe는 일을 다른 프로세스에 넘기고 먼저 끝난다. 파일이 다 써질 때까지 기다린다
        size, deadline = -1, time.time() + 60
        while time.time() < deadline:
            now = out.stat().st_size if out.is_file() else 0
            if now and now == size:
                break
            size = now
            time.sleep(0.5)
        if not out.is_file() or out.stat().st_size == 0:
            raise RuntimeError("PDF를 만들지 못했어요. HTML로 내보낸 뒤 인쇄해 주세요.")
        Path(pdf_path).write_bytes(out.read_bytes())


def save_json(project, path):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(project, f, ensure_ascii=False, indent=2)


def load_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            project = json.load(f)
        assert project.get("version") == 1 and isinstance(project["segments"], list)
        return project
    except (OSError, ValueError, KeyError, AssertionError) as e:
        raise RuntimeError("작업 파일을 열지 못했어요. 이 프로그램으로 저장한 파일인지 확인해 주세요.") from e


def write_text(text, path):
    # utf-8-sig: 메모장/자막 프로그램에서 한글이 깨지지 않게
    with open(path, "w", encoding="utf-8-sig") as f:
        f.write(text)


if __name__ == "__main__":
    p = {"speakers": {"SPEAKER_0": "지수"},
         "segments": [{"id": 0, "start": 3661.5, "end": 3662.004, "speaker": "SPEAKER_0", "text": "안녕"},
                      {"id": 1, "start": 0, "end": 1, "speaker": "SPEAKER_1", "text": "네"}]}
    assert to_srt(p).startswith("1\n01:01:01,500 --> 01:01:02,004\n지수: 안녕\n")
    assert to_txt(p) == "지수: 안녕\nSPEAKER_1: 네\n"
    p["segments"] += [{"id": 2, "start": 2, "end": 3, "speaker": "SPEAKER_1", "text": "응 / 그래", "dir": "웃으며"},
                      {"id": 3, "kind": "scene", "start": 3, "end": 3, "text": "집 안"},
                      {"id": 4, "start": 3, "end": 4, "speaker": "SPEAKER_0", "text": "왔어"}]
    p["cast"] = {"SPEAKER_0": {"gender": "남", "reader": "ㄱ", "desc": "주인공"}}
    p["readers"] = [{"code": "ㄱ", "gender": "남"}]  # 예전 형식도 읽힌다
    p["me"] = ["SPEAKER_0"]
    h = to_html(p)
    assert "<br><span class=\"dir\">(웃으며)</span> 응<span class=\"br\">/</span>그래" in h, h
    assert "<p class=\"scene\"># 집 안</p>" in h and "<p class=\"turn me\"><b>ㄱ) 지수 :</b> 왔어" in h, h
    assert "남 - ㄱ 지수" in h and "<b>ㄱ) 지수 (남)</b><p>주인공</p>" in h, h
    assert to_txt(p).count("\n") == 4
    p["tips"] = "예전 파일의 Tip"  # Tip 기능은 뺐다: 예전 작업 파일에 남아 있어도 안 나온다
    assert "Tip" not in to_html(p) and "Tip" not in to_md(p)
    # 새 형식: 구성 둘 → 등장인물에 둘 다, 대사 앞 기호는 이어 붙인다
    del p["readers"]
    p["schemes"] = [{"style": "ㄱ", "men": 1, "women": 1, "assign": {"SPEAKER_0": "ㄱ", "SPEAKER_1": "ㄴ"}},
                    {"style": "a", "men": 2, "women": 0, "assign": {"SPEAKER_0": "a", "SPEAKER_1": "b"}}]
    p["speakers"]["SPEAKER_1"] = "민지"
    h = to_html(p)
    assert "[ 1남 1녀 ]" in h and "[ 2남 0녀 ]" in h and "남 - a) 지수" in h and "여 - ㄴ 민지" in h, h
    assert "<b>ㄱa) 지수 :</b>" in h and "<b>ㄴb) 민지 :</b>" in h, h
    # 옵션: 끄면 빠지고, 모양 값은 CSS로
    h = to_html(p, opts={"cast": False, "dir": False, "breath": False, "times": True, "size": 18, "paper": "B5"})
    assert "등장인물" not in h and "(웃으며)" not in h and "응 그래" in h and "class=\"br\"" not in h, h
    assert "<span class=\"t\">00:03</span>" in h and "font-size: 18px" in h and "size: B5" in h, h
    assert to_srt(p, names=False, burn=True, dirs=True, shift=1).split("\n\n")[2].endswith("(웃으며) 응 그래"), to_srt(p, False, True, True, 1)
    assert "00:00:01,000 --> 00:00:02,000" in to_srt(p, shift=1)
    # OL: 다른 화자 대사가 끝나기 전에 시작하면 (OL), 직접 적은 OL 은 한 번만
    q = {"speakers": {}, "segments": [{"id": 0, "start": 0, "end": 2, "speaker": "A", "text": "가"},
                                      {"id": 1, "start": 1.5, "end": 3, "speaker": "B", "text": "나", "dir": "OL, 웃으며"},
                                      {"id": 2, "start": 2.9, "end": 4, "speaker": "A", "text": "다"},
                                      {"id": 3, "start": 3.5, "end": 5, "speaker": "A", "text": "라"}]}
    assert _ol_ids(q) == {1}, _ol_ids(q)
    q["segments"][3]["text"] = "(기침)"
    assert "<span class=\"dir\">(기침)</span>" in to_html(q) and "** *(기침)*" in to_md(q), to_md(q)
    h = to_html(q)
    assert "(OL, 웃으며)</span> 나" in h and "(OL)" not in h, h
    assert "**(OL, 웃으며)** 나" in to_md(q), to_md(q)
    assert to_txt(p, "time").startswith("[61:01] 지수: 안녕") and to_txt(p, "text").startswith("안녕\n")
    assert "class=\"credit\">" in to_html(p) and "credit\">" not in to_html(p, opts={"credit": False}), "credit"
    assert to_txt(p, footer=True).rstrip().endswith("원작의 저작권은 권리자에게 있습니다.") and "Retake" not in to_txt(p, footer=True)
    m = to_md(p, {"times": True})
    assert m.startswith("# ") and "## 등장인물" in m and "### # 집 안" in m and "**ㄱa) 지수 :** 왔어" in m, m
    assert "`00:02` **ㄴb) 민지 :** **(웃으며)** 응 / 그래" in m and "<sub>성우" in m, m
    assert "응 그래" in to_md(p, {"breath": False}) and to_md({"speakers": {}, "segments": [], "title": "a*b"}).startswith("# a\\*b")
    ph = {**p, "cast": {"SPEAKER_0": {"desc": "주인공", "photo": "data:image/jpeg;base64,QUJD"},
                        "SPEAKER_1": {"photo": "javascript:x"}}}
    h = to_html(ph)
    assert 'src="data:image/jpeg;base64,QUJD"' in h and "javascript" not in h, "photo"
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        mp3 = Path(d) / "a.mp3"
        mp3.write_bytes(b"ID3abc")
        pb = {**p, "segments": [{"kind": "music", "text": "테마", "start": 0, "end": 0, "bgm": str(mp3)},
                                {"kind": "music", "text": "■", "start": 1, "end": 1}, *p["segments"]]}
        h = to_html(pb, opts={"bgm": "embed"})
        assert 'src="data:audio/mpeg;base64,SUQzYWJj"' in h and "bgm stop" in h and "<script>" in h, "bgm"
        assert "<audio" not in to_html(pb, opts={"bgm": "preview"}) and "class=\"bgm\"" in to_html(pb, opts={"bgm": "preview"})
        assert "bgm" not in to_html(pb).split("<body>")[1], "pdf has no bgm"
    sp = {**p, "segments": [{"kind": "scene", "start": 0, "end": 0, "text": "광장", "when": "밤", "desc": "사람들이 모인다", "mood": ["긴장된", "a<b"]}]}
    h = to_html(sp)
    assert '<p class="scene"># 광장 (밤)</p>' in h and '<p class="sd">(사람들이 모인다)</p>' in h and "분위기 · 긴장된 · a&lt;b" in h, h
    m = to_md(sp)
    assert "### # 광장 (밤)" in m and "**(사람들이 모인다)**" in m and "*분위기 · 긴장된 · a\\<b*" in m, m
    # 번역 '같이': sub 가 모든 형식에서 둘째 줄로
    b = {"speakers": {"SPEAKER_0": "라이토"}, "segments": [{"id": 0, "start": 0, "end": 1, "speaker": "SPEAKER_0", "text": "기다려 / 줘", "sub": "待って / くれ"},
                                                {"id": 1, "start": 1, "end": 2, "speaker": "SPEAKER_0", "text": "응"}]}
    assert "기다려<span class=\"br\">/</span>줘<br><span class=\"sub\">待って<span class=\"br\">/</span>くれ</span>" in to_html(b), to_html(b)
    assert to_srt(b).split("\n\n")[0].endswith("라이토: 기다려 / 줘\n待って / くれ") and to_srt(b, burn=True).split("\n\n")[0].endswith("\n待って くれ")
    assert to_txt(b) == "라이토: 기다려 / 줘\n     待って / くれ\n라이토: 응\n", repr(to_txt(b))
    assert to_txt(b, "text").startswith("기다려 / 줘\n待って / くれ\n")
    assert "기다려 / 줘  \n<sub>待って / くれ</sub>" in to_md(b), to_md(b)
    with tempfile.TemporaryDirectory() as d:
        import zipfile
        to_docx(b, Path(d) / "a.docx")
        x = zipfile.ZipFile(Path(d) / "a.docx").read("word/document.xml").decode()
        assert '<w:r><w:br/></w:r><w:r><w:rPr><w:color w:val="6B6B75"/></w:rPr><w:t xml:space="preserve">待って</w:t>' in x, x[-900:]
    dp = doc_parts(p, {"cast": False, "credit": False, "size": 18})
    assert "<h1>" in dp["head"] and "등장인물" not in dp["head"] and "수고하셨습니다" in dp["foot"] and "credit" not in dp["foot"], dp
    assert ".page {" in dp["css"] and "body {" not in dp["css"] and "font-size: 18px" in dp["css"], dp["css"][-200:]
    n = {"speakers": {"SPEAKER_0": "A"}, "segments": [{"id": 0, "start": 0, "end": 1, "speaker": "SPEAKER_0", "text": "가", "no": 12}]}
    assert "<span class=\"t\">12.</span>" in to_html(n, opts={"num": True}) and "12." not in to_html(n) and "`12.` " in to_md(n, {"num": True}), to_md(n, {"num": True})
    print("export ok")
