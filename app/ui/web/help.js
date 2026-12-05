/* ── 기능 둘러보기 (도움말 › 기능 둘러보기 · 홈 · F1) + 시작 화면 슬라이드 ──
   장면은 실제 화면으로 만든다: 홈·상단 바·재생 막대·패널 머리·넣기 탭·다시 인식 안내는 지금 화면에서 복제(real),
   대본 줄·화자 칸은 renderLines·renderSpeakers 와 같은 모양(hxLine·hxCards)이라 화면을 바꾸면 도움말도 따라간다.
   흉내만 내는 건 타임라인(캔버스)과 내보내기 창. HX_W×HX_H 화면을 무대에 맞춰 줄이고, run(h) 이 h.at(ms, fn) 으로 움직임을 건다.
   app.js(showSlide)·card.js(넣기 탭)·edit.js(PICK) 다음에 불러온다 */

const HX_W = 860, HX_H = 340;
// 지금 화면의 한 부분을 복제 (id·title 없이, 맨 위 숨김만 풀고). fn 으로 장면에 맞게 손본다
function real(sel, fn) {
  const n = [...document.querySelectorAll(sel)].find((e) => !e.closest(".hx")).cloneNode(true);  // 도움말 그림 속 복제본은 빼고
  fn?.(n);
  for (const e of [n, ...n.querySelectorAll("[id],[title]")]) { e.removeAttribute("id"); e.removeAttribute("title"); }
  n.hidden = false;
  return n.outerHTML;
}
const setOn = (box, i) => [...box.children].forEach((b, k) => b.classList.toggle("on", k === i));
const SPK = { 라: ["라이토", COLORS[0]], L: ["L", COLORS[1]] };
// 대본 줄 (renderLines 모양). o.cls 줄 클래스 · o.dir 감정 · o.more 대사 뒤 (원문·사진)
const hxLine = (n, t, d, sp, txt, o = {}) => `<div class="line ${o.cls || ""}"><span class="idx">${n}</span><span class="time">${t}<span class="dur">${d}초</span></span>`
  + `<span class="chip" style="--c:${SPK[sp][1]}">${SPK[sp][0]}</span><div class="body">${o.dir ? `<span class="dir">(${o.dir})</span>` : ""}<p class="txt">${txt}</p>${o.more || ""}</div></div>`;
const hxScene = `<div class="line k-scene"><span class="idx"></span><span class="time"></span><span class="kind">장면</span><div class="body"><p class="txt" data-when="밤">게임장 안</p></div></div>`;
const L3 = (o = []) => hxLine(1, "00:12.0", "2.2", "라", "이건 말이죠, 키라니까", o[0]) + hxLine(2, "00:15.0", "1.1", "L", "기다려!", o[1]) + hxLine(3, "00:19.0", "1.3", "라", "그럼 가자", o[2]);
const hxScript = (rows, fn) => `<section class="panel p-script">${real(".p-script > .panel-head", (n) => {
  setOn(n.querySelector(".seg.mini"), 0);
  n.querySelector("#viewLangs").style.gridTemplateColumns = "repeat(3, auto)";  // id 를 지우면 잃는 모양
  n.querySelector("#viewLangs").hidden = n.querySelector("#btnUnsure").hidden = true;  // 열린 작업 상태는 빼고
  n.querySelectorAll(".find-cnt, .ib.xs").forEach((e) => e.remove());
  fn?.(n);
})}`
  + `${real(".p-script > .cols")}<div class="lines">${rows}</div></section>`;
// 타임라인 (캔버스라 흉내): 일반 모드는 시작선, 전문가(pro)는 블록
const HX_TL = [[20, 18, "라", "이건 말이죠, 키라니까"], [46, 9, "L", "기다려!"], [66, 11, "라", "그럼 가자"]];
const hxTL = (pro) => `<div class="tl hx-tl${pro ? " pro" : ""}"><div class="hx-ruler">${["00:00", "00:05", "00:10", "00:15", "00:20"].map((t, k) => `<span style="left:${k * 24}%">${t}</span>`).join("")}</div>`
  + HX_TL.map(([x, w, sp, t]) => `<i class="hx-it" style="left:${x}%;--w:${w}%;--c:${SPK[sp][1]}"><b>${SPK[sp][0]}</b><span>${t}</span></i>`).join("") + '<b class="hx-ph"></b></div>';
const hxPlayer = (pro) => `<section class="panel p-player"><div class="stage hx-vid"></div>`
  + real(".p-player .scrub", (n) => {
    n.querySelectorAll("[style]").forEach((e) => e.removeAttribute("style"));
    n.querySelector(".scrub-segs").innerHTML = HX_TL.map(([x, w, sp]) => `<i style="left:${x}%;width:${w}%;--c:${SPK[sp][1]}"></i>`).join("");
    n.querySelector(".scrub-head").style.left = "46%";
  })
  + real(".p-player .transport", (n) => {
    n.querySelectorAll(".on").forEach((e) => e.classList.remove("on"));
    n.querySelector(".tc").innerHTML = '<span>00:15.0</span><span class="tc-sep">/</span><span>00:24.0</span>';
  }) + hxTL(pro) + "</section>";
// 화자 칸 (renderSpeakers 모양) · 배역 패널
const hxCards = () => '<div class="spk-list">' + [["라", 1, 2], ["L", 2, 1]].map(([sp, num, cnt]) => `<div class="spk" style="--c:${SPK[sp][1]}"><span class="num">${num}</span><button class="star">☆</button>`
  + `<input value="${SPK[sp][0]}" readonly><button class="gender">성별</button><button class="codes" hidden></button><button class="cnt">${cnt}줄 ▾</button><button class="info">소개</button></div>`).join("") + "</div>";
const hxSpk = (tab, body, pro) => `<section class="panel p-speakers">${real(".p-speakers > .panel-head", (n) => {
  setOn(n.querySelector(".spk-tabs"), tab);
  if (pro) n.querySelectorAll(".pro-only").forEach((e) => e.classList.remove("pro-only"));  // 전문가 장면은 일반 모드에서 봐도 탭이 보이게
})}${body}</section>`;
const hxTop = () => real("#topbar", (n) => {
  n.querySelector(".doc").textContent = "데스노트";
  n.querySelector("#btnMode").textContent = "전문가 모드로";
  n.querySelector(".save-state").textContent = "";
});
const hxHint = (mode, all) => real("#redoHint", (n) => {
  n.classList.add("hx-pop");
  n.querySelector("#redoMsg").textContent = PICK[mode].msg.split(" · ")[0];
  n.querySelector("#redoGo").textContent = PICK[mode].go;
  n.querySelector("#redoAll").textContent = all;
});
// 진행창 (withProgress 모양) · 넣기 탭 장면 카드 (toolInsert 가 만드는 모양) · 알림 (toast 모양)
const hxProg = (title) => `<div class="overlay soft hx-pop">${real(".progress-card", (n) => { n.querySelector("#pcFile").textContent = title; })}</div>`;
const HX_CARD = '<div class="card" data-kind="scene"><div class="cd-head"><span class="cd-time">00:15.0</span><span class="cd-title">장면</span><span class="grow"></span></div>'
  + '<div class="cd-row"><input class="cd-main" placeholder="장소 (예: 학교 옥상) · Enter"></div><div class="cd-row"><input class="cd-desc" placeholder="상황 (예: 비가 오는 밤)"></div>'
  + '<div class="chips cd-chips"><span class="cd-label">시간</span>' + ["아침", "낮", "저녁", "밤", "새벽"].map((t) => `<button>${t}</button>`).join("")
  + '<span class="cd-label sep">분위기</span><button class="cd-more">+ 고르기</button></div><div class="cd-foot"><span class="grow"></span><button>취소</button><button class="ok">완료 (Enter)</button></div></div>';
const hxToast = (html) => `<div class="toast hx-toast">${html}</div>`;
const SHOTS = (n) => `<div class="shots hx-grow">${'<div class="shot"><span class="hx-img"></span></div>'.repeat(n)}</div>`;
const PAGE = `<div class="hx-page"><h4>데스노트</h4><p class="sc"># 게임장 안 (밤)</p><p><i>00:12</i><b>라이토 :</b> 이건 말이죠, 키라니까</p><p><i>00:15</i><b>L :</b> <span class="dir">(놀라서)</span> 기다려!</p><p><i>00:19</i><b>라이토 :</b> 그럼 가자</p></div>`;

const HELP = [
  { id: "make", t: "대본 만들기", d: "영상을 넣으면 대사와 말한 사람을 알아서 나눠 대본을 만들어요. 영상 파일을 창에 끌어 놓아도 시작돼요.", keys: "Ctrl+N 새 대본",
    html: () => real("#home", (n) => {
      n.querySelector("#resume").hidden = true;
      n.querySelector("#first").hidden = false;
      n.querySelector("#homeTitle").textContent = "어서 오세요";
    }) + '<div class="hx-file">▶ 장면.mp4</div>'
      // 새 대본 만들기 창 (파일을 고른 모양)
      + real("#newDlg .nd", (n) => {
        n.classList.add("hx-dlg", "hx-pop");
        n.querySelector("#drop").hidden = true;
        n.querySelector("#src").hidden = false;
        n.querySelector("#srcWarn").hidden = true;
        n.querySelector("#srcName").textContent = "장면.mp4";
        n.querySelector("#srcInfo").innerHTML = "<dt>길이</dt><dd>2:14</dd><dt>소리</dt><dd>있음</dd><dt>크기</dt><dd>38 MB</dd>";
        n.querySelector("#ndPreset").innerHTML = "<option>기본</option>";
        n.querySelector("#ndSpeakers").textContent = "자동";
        n.querySelector("#ndReaders").innerHTML = "";
        setOn(n.querySelector("#ndQuality"), 2);
        n.querySelector("#btnConvert").disabled = false;
      })
      + hxProg("장면.mp4") + `<div class="hx-after">${hxScript(hxScene + L3())}</div>`,
    run(h) {
      h.at(0, () => h.pc("오디오 읽는 중", 0));
      h.at(300, () => h.to(".hx-file"));
      h.at(1000, () => h.click());
      h.at(1200, () => { h.to(".first-card"); h.follow(".hx-file"); });
      h.at(2000, () => { h.on(".hx-file", "in"); h.on(".hx-dlg"); });
      h.at(2600, () => h.to(".hx-dlg .btn.primary"));
      h.at(3300, () => { h.click(); h.off(".hx-dlg"); h.on(".overlay"); h.away(); });
      h.at(3600, () => h.pc("오디오 읽는 중", 8));
      h.at(4200, () => h.pc("대사 인식 중", 40));
      h.at(4900, () => h.pc("대사 인식 중", 85));
      h.at(5500, () => h.pc("화자 구분 중", 100));
      h.at(6100, () => { h.off(".overlay"); h.on(".hx-after"); });
      return 9200;
    } },
  { id: "listen", t: "듣고 따라 하기", d: "대사를 누르면 그 장면부터 재생해요. L 로 한 줄만 반복, R 로 멈추면 제자리, V 로 목소리를 뺀 소리(MR)로 연습해요.", keys: "Space 재생 · ↑↓ 대사 이동 · L 반복 · R 제자리 · V MR",
    lay: "grid-template-columns: 440px 1fr",
    html: () => hxPlayer(false) + hxScript(L3()),
    run(h) {
      const play = (t) => { h.at(t, () => h.off(".hx-ph", "play")); h.at(t + 60, () => h.on(".hx-ph", "play")); };
      h.at(300, () => h.to(".line:nth-child(2) .txt"));
      h.at(1000, () => { h.click(); h.on(".line:nth-child(2)", "active"); });
      play(1100);
      h.at(2300, () => { h.key("L"); h.on(".tp-side .ib:nth-child(4)"); });
      play(2500);
      play(3800);
      h.at(2400, () => h.away());
      return 6000;
    } },
  { id: "timeline", t: "타임라인", d: "빈 곳을 누르거나 끌면 그 자리로 가요. 일반 모드는 대사마다 시작선만 있어서 아래 손잡이를 끌어 시작을 맞춰요. 전문가 모드는 블록 끝을 끌어 길이를, 블록을 끌어 통째로 옮겨요. 휠로 확대·축소, 블록을 두 번 누르면 그 대사만 재생, 오른쪽 클릭은 메뉴예요.", keys: "I 시작 맞추기 · O 끝 (전문가) · Alt+←→ 시작 0.05초 · Ctrl+←→ 끝 0.05초 (전문가) · Shift+휠 좌우 · 끌 때 Alt: 안 붙음",
    lay: "grid-template-rows: auto 1fr",
    html: () => hxTop() + hxPlayer(false),
    run(h) {
      // 타임라인 위 자리 (가로 %, 세로 비율)로 커서를 옮긴다. 블록 2: 46~55%, 블록 3: 66~77%
      const tl = (x, y) => h.to(".hx-tl", x, y), it = (n) => h.all(".hx-it")[n];
      h.at(300, () => tl(0.3, 0.45));
      h.at(1000, () => { h.click(); h.css(".hx-ph", { left: "30%" }); });  // 빈 곳 누르기 = 그 자리로
      h.at(1600, () => tl(0.46, 0.9));  // 일반: 대사 2 시작선 손잡이
      h.at(2300, () => h.click());
      h.at(2400, () => { h.css(it(1), { left: "42%" }); tl(0.42, 0.9); });
      h.at(3300, () => h.to(h.btn("전문가 모드로")));
      h.at(4000, () => { h.click(); h.btn("전문가 모드로").textContent = "일반 모드로"; h.on(".hx-tl", "pro"); });
      h.at(4700, () => tl(0.51, 0.55));  // 전문가: 대사 2 블록 오른쪽 끝
      h.at(5400, () => h.click());
      h.at(5500, () => { it(1).style.setProperty("--w", "15%"); tl(0.57, 0.55); });
      h.at(6400, () => tl(0.72, 0.6));  // 대사 3 블록 가운데
      h.at(7100, () => h.click());
      h.at(7200, () => { h.css(it(2), { left: "70%" }); tl(0.76, 0.6); });
      h.at(8200, () => h.away());
      return 9800;
    } },
  { id: "fix", t: "대사 고치기", d: "대사를 두 번 눌러 고쳐요. 고친 줄엔 번호 옆에 점이 붙어요. Del 로 지우기, Ctrl+Z 로 되돌리기. 전문가 모드는 S 로 나누기도.", keys: "두 번 클릭 고치기 · Enter 완료 · Del 지우기 · Ctrl+Z · S 나누기 (전문가)",
    html: () => hxScript(hxScene + L3()),
    run(h) {
      const tx = () => h.q(".line:nth-child(4) .txt");
      h.at(300, () => h.to(tx()));
      h.at(1000, () => h.click());
      h.at(1180, () => { h.click(); tx().setAttribute("contenteditable", "true"); h.on(tx(), "hx-caret"); });
      h.at(1800, () => (tx().textContent = "그럼, 가자"));
      h.at(2200, () => (tx().textContent = "그럼, 가자!"));
      h.at(3000, () => { h.key("Enter"); tx().removeAttribute("contenteditable"); h.off(tx(), "hx-caret"); h.on(".line:nth-child(4)", "edited"); h.away(); });
      return 5600;
    } },
  { id: "speaker", t: "화자 바꾸기", d: "줄을 누르고 숫자 키를 누르면 배역 칸의 그 번호 화자로 바뀌어요 (0 은 새 화자). 헷갈리면 [배역 맞추기]가 들려주며 물어봐요. 이름을 둘 이상 붙였으면 배역 칸 [⋯ 더보기] 또는 위쪽 [도구] › '이름 붙인 목소리로 화자 다시 나누기'가 나머지 줄을 닮은 목소리 쪽으로 옮겨요 (손으로 정한 줄은 그대로). 전문가 모드는 화자 트랙에서 조각을 끌어 옮겨도 돼요.", keys: "1~9 화자 · Ctrl·Shift+클릭 여러 줄",
    lay: "grid-template-columns: 380px 1fr",
    html: () => hxSpk(0, hxCards()) + hxScript(L3()) + hxToast("L(으)로"),
    run(h) {
      h.at(300, () => h.to(".line:nth-child(3) .txt"));
      h.at(1000, () => { h.click(); h.on(".line:nth-child(3)", "active"); h.away(); });
      h.at(2000, () => { h.key("2"); h.on(".spk:nth-child(2) .num", "pop"); });  // 숫자 = 배역 칸 번호
      h.at(2100, () => {
        const c = h.q(".line:nth-child(3) .chip");
        c.style.setProperty("--c", SPK.L[1]);
        c.textContent = "L";
        h.on(c, "pop");
        h.all(".spk .cnt").forEach((b, k) => (b.textContent = `${[1, 2][k]}줄 ▾`));
        h.on(".hx-toast");
      });
      h.at(4300, () => h.off(".hx-toast"));
      return 5600;
    } },
  { id: "cast", t: "배역 나누기 · 등장인물", d: "읽는 사람 수에 맞춰 배역을 나눠요 (ㄱ) 라이토). 등장인물 사진·나이·소개는 [등장인물]에서 적고, 내보내면 대본 맨 앞에 들어가요.", keys: "배역 패널 › 배역 나누기 · 등장인물",
    lay: "grid-template-rows: 108px 1fr",
    // 배역 나누기 창 (renderCast 모양): 처음엔 [+ 읽는 사람 정하기]만, 누르면 사람마다 칸에 배역 카드
    html: () => hxSpk(0, hxCards()) + hxScript(L3()) + real("#castDlg > .cast-card", (n) => {
      n.classList.add("hx-dlg", "hx-pop");
      n.querySelector("#castTabs").innerHTML = '<button class="cast-tab add">+ 읽는 사람 정하기</button>';
      n.querySelector("#castBody").hidden = n.querySelector("#castStyleBox").hidden = n.querySelector("#castDel").hidden = true;
      n.querySelector("#castTitle").setAttribute("value", "데스노트");
      n.querySelector("#castStyle").innerHTML = "<option>ㄱ)</option>";
      n.querySelector("#castMenN").textContent = "2";
      n.querySelector("#castWomenN").textContent = "0";
      n.querySelector("#castCols").innerHTML = [["ㄱ", "라", 2, 100], ["ㄴ", "L", 1, 50]].map(([c, sp, k, w]) => `<div class="cast-col"><div class="cc-head"><b>${c}</b><span class="g">남</span><span class="n">${k}줄</span></div>`
        + `<div class="cc-load"><i style="width:${w}%"></i></div><div class="cc-card" style="--c:${SPK[sp][1]}"><span class="nm">${SPK[sp][0]}</span><span class="g">남</span><em>${k}</em></div></div>`).join("")
        + '<div class="cast-col none"><div class="cc-head"><b>안 정함</b><span class="g"></span><span class="n">0줄</span></div><div class="cc-empty">카드를 여기로 끌면 빼기</div></div>';
    }),
    run(h) {
      h.at(300, () => h.to(h.btn("배역 나누기")));
      h.at(1000, () => { h.click(); h.on(".hx-dlg"); });
      h.at(1600, () => h.to(".cast-tab.add"));
      h.at(2300, () => {
        h.click();
        h.q(".cast-tab.add").insertAdjacentHTML("beforebegin", '<button class="cast-tab on">2명 · 남2 여0</button>');
        h.q(".cast-tab.add").textContent = "+ 다른 인원으로";
        h.q(".cast-body").hidden = h.q(".cast-foot .danger").hidden = h.q(".cast-foot label:nth-of-type(2)").hidden = false;
        h.on(".cast-body", "pop");
      });
      h.at(3200, () => h.to(h.btn("적용")));
      h.at(3900, () => { h.click(); h.off(".hx-dlg"); });
      h.at(4200, () => h.all(".spk .codes").forEach((b, k) => { b.hidden = false; b.textContent = "ㄱㄴ"[k] + ")"; h.on(b, "pop"); }));
      h.at(4800, () => h.to(h.btn("대본")));
      h.at(5500, () => {
        h.click();
        h.all(".line .chip").forEach((c) => (c.dataset.code = c.textContent === "L" ? "ㄴ)" : "ㄱ)"));
        setOn(h.q(".p-script .seg.mini"), 1);
        h.on(".p-script", "doc");
      });
      h.at(5800, () => h.away());
      return 8800;
    } },
  { id: "insert", t: "넣기 (전문가)", d: "전문가 모드의 넣기 탭에서 장면·감정·지문·효과·음악·메모를 끌어 타임라인이나 대본에 놓아요. 가까운 대사에 착 붙어요. 메모는 나만 보고 출력물엔 안 나가요.", keys: "배역 패널 › 넣기 · 오른쪽 클릭 › 넣기",
    lay: "grid-template-columns: 470px 1fr",
    // 놓으면 그 줄이 '작성 중'이 되고 넣기 탭 아래에 쓰는 칸이 열린다 (장면: 카드 · 감정: 고르기)
    html: () => hxSpk(2, real(".p-speakers .tools", (n) => {
      n.querySelectorAll(":scope > :not(.tool-sec, .tool-how)").forEach((e) => e.remove());
      // 감정 고르기 (dirPick 모양: DIR_GROUPS 앞 DIR_SHOW 개씩)
      n.insertAdjacentHTML("beforeend", `<div class="popover dir-pop" hidden>${DIR_GROUPS.map(([g, l]) => `<span class="dl">${g}</span>` + l.slice(0, DIR_SHOW).map((d) => `<button>${d}</button>`).join("")).join("")}`
        + '<button class="more">+ 더 보기</button><input placeholder="+ 직접 쓰기 (Enter)"><div class="cd-foot"><span class="grow"></span><button>취소</button><button class="ok">완료 (Enter)</button></div></div>');
    }), true) + hxScript(hxLine(1, "00:12.0", "2.2", "라", "이건 말이죠, 키라니까") + `<div class="hx-grow">${hxScene.replace(">게임장 안<", "><")}</div>`
      + hxLine(2, "00:15.0", "1.1", "L", "기다려!") + hxLine(3, "00:19.0", "1.3", "라", "그럼 가자")) + '<span class="hx-ghost"></span>',
    run(h) {
      const drag = (from, label, to, t0, drop) => {
        h.at(t0, () => h.to(from));
        h.at(t0 + 700, () => { h.click(); h.q(".hx-ghost").textContent = label; h.on(".hx-ghost", "show"); h.follow(".hx-ghost"); });
        h.at(t0 + 900, () => { h.to(to()); h.follow(".hx-ghost"); });
        h.at(t0 + 1700, () => { h.off(".hx-ghost", "show"); drop(); });
      };
      const sc = () => h.q(".hx-grow .line"), d3 = () => h.q(".lines > .line:last-child");
      // 장면: 장소 쓰고 시간 고르고 완료
      drag('.tool-add[data-k="scene"]', "# 장면", () => h.q(".lines > .line:nth-child(3)"), 300, () => {
        h.on(".hx-grow");
        h.on(sc(), "writing");
        sc().querySelector(".txt").removeAttribute("data-when");
        h.q(".tools").insertAdjacentHTML("beforeend", HX_CARD);
      });
      h.at(2300, () => h.to(".tools .cd-main"));
      h.at(3000, () => h.click());
      h.at(3300, () => (h.q(".tools .cd-main").value = sc().querySelector(".txt").textContent = "게임장"));
      h.at(3600, () => (h.q(".tools .cd-main").value = sc().querySelector(".txt").textContent = "게임장 안"));
      h.at(4000, () => h.to(h.all(".tools .cd-chips button")[3]));
      h.at(4700, () => { h.click(); h.on(h.all(".tools .cd-chips button")[3]); sc().querySelector(".txt").dataset.when = "밤"; });
      h.at(5200, () => h.to(".tools .card .ok"));
      h.at(5900, () => { h.click(); h.q(".tools .card").remove(); h.off(sc(), "writing"); });
      // 감정: 대사에 놓고 골라서 완료
      drag('.tool-add[data-k="dir"]', "( ) 감정", () => d3().querySelector(".txt"), 6400, () => { h.on(d3(), "writing"); h.q(".tools .dir-pop").hidden = false; });
      h.at(8400, () => h.to(h.btn("웃으며")));
      h.at(9100, () => { h.click(); h.on(h.btn("웃으며")); });
      h.at(9500, () => h.to(".tools .dir-pop .ok"));
      h.at(10200, () => {
        h.click();
        h.q(".tools .dir-pop").hidden = true;
        h.off(d3(), "writing");
        d3().querySelector(".txt").insertAdjacentHTML("beforebegin", '<span class="dir pop">(웃으며)</span>');
      });
      h.at(10600, () => h.away());
      return 13000;
    } },
  { id: "redo", t: "다시 인식", d: "소리를 다시 들어 대사 글자와 시간을 새로 뽑아요. 줄을 고르거나 [고친 줄 전체]로. 손으로 고친 글은 그대로 두고 시간만 맞춰요.", keys: "대본 위 [다시 인식] · 도구 › 고친 줄 전체 시간 맞추기",
    // 고르기 모드: 줄을 누르면 고른 줄(.sel) · [다시 인식 (1줄)] → 진행창. 고친 줄이면 글은 두고 시간만
    html: () => hxScript(L3([{}, { cls: "edited" }, {}])) + hxHint("asr", "고친 줄 전체 (1줄)") + hxProg("00:15.0 ~ 00:16.1"),
    run(h) {
      const l2 = ".line:nth-child(2)";
      h.at(0, () => h.pc("고친 대사에 맞춰 시간 맞추는 중", 0));
      h.at(300, () => h.to(h.btn("다시 인식")));
      h.at(1000, () => { h.click(); h.on(".redo-hint"); });
      h.at(1600, () => h.to(l2 + " .txt"));
      h.at(2300, () => { h.click(); h.on(l2, "sel"); h.q(".redo-hint .primary").disabled = false; h.q(".redo-hint .primary").textContent = "다시 인식 (1줄)"; });
      h.at(2900, () => h.to(".redo-hint .primary"));
      h.at(3600, () => { h.click(); h.off(".redo-hint"); h.on(".overlay"); h.away(); });
      h.at(3900, () => h.pc("고친 대사에 맞춰 시간 맞추는 중", 45));
      h.at(4500, () => h.pc("고친 대사에 맞춰 시간 맞추는 중", 100));
      h.at(5000, () => {
        h.off(".overlay"); h.off(l2, "sel"); h.off(l2, "edited");
        h.q(l2 + " .time").firstChild.textContent = "00:15.2";
        h.on(l2 + " .time", "pop");
      });
      return 7600;
    } },
  { id: "tr", t: "번역", d: "외국어 대본을 한국어로 옮겨요. 원문은 그대로 남아서 [번역문 | 원문 | 같이]로 봐요. 원문을 고쳐 예전 번역이 된 줄엔 주황 점이 붙어요.", keys: "대본 위 [번역하기] · 오른쪽 클릭 › 다시 번역",
    html: () => hxScript(hxLine(1, "00:12.0", "2.2", "라", "これはですね、キラだから", { more: '<p class="orig">これはですね、キラだから</p>' })
      + hxLine(2, "00:15.0", "1.1", "L", "待って！", { more: '<p class="orig">待って！</p>' }) + hxLine(3, "00:19.0", "1.3", "라", "じゃあ行こう", { more: '<p class="orig">じゃあ行こう</p>' }))
      + hxHint("tr", "번역 안 된 줄 전체 (3줄)") + hxProg("대사 3줄"),
    run(h) {
      h.at(0, () => h.pc("번역 중", 0));
      h.at(300, () => h.to(h.btn("번역하기")));
      h.at(1000, () => { h.click(); h.on(".redo-hint"); });
      h.at(1600, () => h.to(h.btn("번역 안 된 줄 전체 (3줄)")));
      h.at(2300, () => { h.click(); h.off(".redo-hint"); h.on(".overlay"); h.away(); });
      h.at(2600, () => h.pc("번역 중", 30));
      h.at(3100, () => h.pc("번역 중", 70));
      h.at(3600, () => h.pc("번역 중", 100));
      h.at(4000, () => {
        h.off(".overlay");
        h.all(".line .txt").forEach((t, k) => (t.textContent = ["이건 말이죠, 키라니까", "기다려!", "그럼 가자"][k]));
        const v = h.all(".p-script .seg.mini")[1];
        v.hidden = false;
        setOn(v, 0);
      });
      h.at(4500, () => h.to(h.btn("같이")));
      h.at(5200, () => { h.click(); setOn(h.all(".p-script .seg.mini")[1], 2); h.on(".p-script", "show-orig"); });
      h.at(5500, () => h.away());
      return 8400;
    } },
  { id: "shot", t: "장면 캡처", d: "화면이 바뀌는 곳마다 대사 아래에 사진을 넣어요. 줄을 고르거나 [전체]로. 줄의 사진·GIF 버튼으로 직접 찍어도 돼요.", keys: "대본 위 [장면 캡처] · 도구 › 모든 대사 장면 캡처",
    html: () => hxScript(L3([{ more: SHOTS(3) }, { more: SHOTS(2) }, {}])) + hxHint("shot", "전체 (3줄)") + hxProg("데스노트") + '<div class="hx-flash"></div>',
    run(h) {
      h.at(0, () => h.pc("장면 바뀌는 곳 찾는 중", 0));
      h.at(300, () => h.to(h.btn("장면 캡처")));
      h.at(1000, () => { h.click(); h.on(".redo-hint"); });
      h.at(1600, () => h.to(h.btn("전체 (3줄)")));
      h.at(2300, () => { h.click(); h.off(".redo-hint"); h.on(".overlay"); h.away(); });
      h.at(2800, () => h.pc("장면 사진 넣는 중", 50));
      h.at(3300, () => h.pc("장면 사진 넣는 중", 100));
      h.at(3700, () => { h.off(".overlay"); h.on(".hx-flash", "go"); h.all(".hx-grow")[0].classList.add("on"); });
      h.at(4500, () => h.off(".hx-flash", "go"));
      h.at(4550, () => { h.on(".hx-flash", "go"); h.all(".hx-grow")[1].classList.add("on"); });
      return 7400;
    } },
  { id: "doc", t: "대본 보기", d: "[대본]은 출력물과 같은 모양으로 보여 줘요. 그대로 고칠 수 있고, 내보내기에서 고른 글자 크기·줄 번호 같은 옵션이 바로 보여요.", keys: "대본 위 [목록 | 대본]",
    html: () => hxScript(hxScene + hxLine(1, "00:12.0", "2.2", "라", '이건 말이죠<span class="br">/</span>키라니까') + hxLine(2, "00:15.0", "1.1", "L", "기다려!", { dir: "놀라서" }) + hxLine(3, "00:19.0", "1.3", "라", "그럼 가자")),
    run(h) {
      h.at(300, () => h.to(h.btn("대본")));
      h.at(1000, () => { h.click(); setOn(h.q(".p-script .seg.mini"), 1); h.on(".p-script", "doc"); });
      h.at(1300, () => h.away());
      return 5200;
    } },
  { id: "export", t: "내보내기", d: "인쇄용 PDF·워드·웹페이지·마크다운·TXT로 (전문가 모드는 자막 영상·SRT 도). 번역 대본은 번역문·원문·같이, 넣을 것·범위를 고르고 자주 쓰는 설정은 프리셋으로 남겨요.", keys: "Ctrl+E 바로 내보내기 · Ctrl+Shift+E 내보내기 창",
    lay: "grid-template-rows: auto 1fr",
    html: () => hxTop() + hxScript(hxScene + L3())
      + `<section class="nd exp hx-dlg hx-pop"><header class="nd-head"><h2>내보내기</h2></header><div class="nd-body"><div class="nd-src exp-prev"><div class="nd-pane-t">미리보기</div><div class="exp-view doc">${PAGE}</div></div>`
      + '<div class="nd-set"><div class="row exp-kind"><span class="k">형식</span><select><option>인쇄용 · PDF</option></select></div><details class="sec" open><summary>넣기</summary><div class="chk-grid">'
      + [["줄 번호"], ["시간"], ["장면 사진", 1], ["배역 나누기", 1], ["등장인물 소개", 1]].map(([t, c]) => `<label class="chk"><input type="checkbox"${c ? " checked" : ""}> ${t}</label>`).join("")
      + '</div></details></div></div><footer class="nd-foot exp-foot"><span class="grow"></span><button class="btn">취소</button><button class="btn primary">내보내기</button></footer></section>'
      + hxToast('데스노트.pdf 파일로 내보냈어요<button>폴더 열기</button>'),
    run(h) {
      h.at(300, () => h.to(".split .btn:last-child"));
      h.at(1000, () => { h.click(); h.on(".hx-dlg"); });
      h.at(1600, () => h.to(h.all(".hx-dlg .chk input")[1]));
      h.at(2300, () => { h.click(); h.all(".hx-dlg .chk input")[1].checked = true; h.on(".hx-page", "times"); });
      h.at(2900, () => h.to(".hx-dlg .btn.primary"));
      h.at(3600, () => { h.click(); h.off(".hx-dlg"); h.on(".hx-toast"); h.away(); });
      return 6400;
    } },
  { id: "mode", t: "일반 · 전문가 모드", d: "일반 모드는 대사 글자·화자 바로잡기에 집중해요 (시간은 시작만, 시작선을 끌어 맞춰요). 전문가 모드는 타임라인 블록·끝 맞추기·화자 트랙·넣기·자막 영상 내보내기까지.", keys: "위쪽 오른쪽 [전문가 모드로] · I 시작 맞추기 · O 끝 (전문가)",
    lay: "grid-template-rows: auto 1fr",
    // 바꾸면 타임라인이 블록으로, 배역 패널에 [화자 트랙]·[넣기] 탭이 생긴다
    html: () => hxTop() + `<div style="display:grid;grid-template-columns:1fr 330px;gap:4px;min-height:0">${hxPlayer(false)}${hxSpk(0, hxCards(), true)}</div>`,
    run(h) {
      const tabs = () => h.all(".spk-tabs button").slice(1);
      h.at(0, () => tabs().forEach((b) => (b.hidden = true)));
      h.at(400, () => h.to(h.btn("전문가 모드로")));
      h.at(1100, () => {
        h.click();
        h.btn("전문가 모드로").textContent = "일반 모드로";
        h.on(".hx-tl", "pro");
        tabs().forEach((b) => { b.hidden = false; h.on(b, "pop"); });
      });
      h.at(1900, () => h.to(h.btn("넣기")));
      h.at(2600, () => h.away());
      return 5600;
    } },
];

// 장면 하나를 처음부터 돌린다 (끝나면 다시). 다른 장면으로 바꾸거나 닫으면 hxStop
// shortcut: 크기는 시작할 때 한 번 맞춘다, 창 크기가 바뀌면 다음 바퀴부터
function hxPlay(stage, sc) {
  hxStop(stage);
  const once = () => {
    stage.innerHTML = `<div class="hx-scr" inert aria-hidden="true" style="${sc.lay || ""}">${sc.html()}<kbd class="hx-key"></kbd><i class="hcur"></i></div>`;
    // 무대가 더 길쭉하면 화면도 그만큼 키가 커진다 (빈 띠 없이). 줄이는 비율은 가로로
    const scr = stage.firstChild, H = Math.max(HX_H, Math.round(HX_W * stage.clientHeight / stage.clientWidth) || 0),
      k = Math.min(stage.clientWidth / HX_W, stage.clientHeight / H) || 1;
    Object.assign(scr.style, { height: H + "px", transform: `scale(${k})`, left: (stage.clientWidth - HX_W * k) / 2 + "px", top: (stage.clientHeight - H * k) / 2 + "px" });
    const q = (s) => scr.querySelector(s), el = (s) => (typeof s === "string" ? q(s) : s), cur = q(".hcur"), T = (stage._t = []);
    const h = {
      q, all: (s) => [...scr.querySelectorAll(s)],
      at: (ms, fn) => T.push(setTimeout(fn, ms)),
      move: (x, y) => Object.assign(cur.style, { left: x, top: y }),
      // 요소 가운데로 (화면 px)
      to: (s, fx = 0.5, fy = 0.5) => {
        const r = el(s).getBoundingClientRect(), b = scr.getBoundingClientRect();
        h.move((r.left - b.left + r.width * fx) / k + "px", (r.top - b.top + r.height * fy) / k + "px");
      },
      follow: (s) => Object.assign(el(s).style, { left: cur.style.left, top: cur.style.top }),
      away: () => h.move("104%", "112%"),
      btn: (txt) => h.all("button").find((b) => b.textContent.trim() === txt),
      click: () => { cur.classList.remove("clk"); void cur.offsetWidth; cur.classList.add("clk"); },
      key: (t) => { const kb = q(".hx-key"); kb.textContent = t; kb.classList.remove("show"); void kb.offsetWidth; kb.classList.add("show"); },
      on: (s, c = "on") => el(s)?.classList.add(c), off: (s, c = "on") => el(s)?.classList.remove(c),
      css: (s, st) => Object.assign(el(s).style, st),
      pc: (stage, pct) => { q(".pc-stage").textContent = stage; q(".pc-pct").textContent = pct + "%"; q(".bar-fill").style.width = pct + "%"; },  // 진행창
    };
    const len = sc.run(h);
    h.at(len, once);
    return len;
  };
  return once();  // 한 바퀴 길이 (ms)
}
function hxStop(stage) { (stage?._t || []).forEach(clearTimeout); }
/* ── 도움말 창 ── */
let helpAt = 0;
function openHelp(i = helpAt) {
  $("helpNav").innerHTML = HELP.map((c, k) => `<button data-i="${k}"><span>${k + 1}</span>${c.t}</button>`).join("");
  $("helpDlg").hidden = false;
  showHelp(i);
}
function showHelp(i) {
  helpAt = (i + HELP.length) % HELP.length;
  const c = HELP[helpAt];
  for (const b of $("helpNav").children) b.classList.toggle("on", +b.dataset.i === helpAt);
  $("helpTitle2").textContent = c.t;
  $("helpDesc").textContent = c.d;
  $("helpKeys").textContent = c.keys;
  $("helpNum").textContent = `${helpAt + 1} / ${HELP.length}`;
  hxPlay($("helpStage"), c);
}
function closeHelp() {
  $("helpDlg").hidden = true;
  hxStop($("helpStage"));
}
$("helpNav").onclick = (e) => { const b = e.target.closest("button"); if (b) showHelp(+b.dataset.i); };
$("helpPrev").onclick = () => showHelp(helpAt - 1);
$("helpNext").onclick = () => showHelp(helpAt + 1);
$("helpClose").onclick = closeHelp;
$("helpDlg").onclick = (e) => { if (e.target === $("helpDlg")) closeHelp(); };
$("homeHelp").onclick = () => openHelp(0);
document.addEventListener("keydown", (e) => {
  if (e.key === "F1") { e.preventDefault(); return $("helpDlg").hidden ? openHelp() : closeHelp(); }
  if ($("helpDlg").hidden) return;
  if (e.key === "Escape") { e.stopImmediatePropagation(); closeHelp(); }
  if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); e.stopImmediatePropagation(); showHelp(helpAt + 1); }
  if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); e.stopImmediatePropagation(); showHelp(helpAt - 1); }
}, true);

/* ── 시작 화면 슬라이드: 검사·다운로드 동안 기능 둘러보기 장면을 차례로 (app.js closeSplash 가 stopSlides) ── */
$("slides").innerHTML = HELP.map((c) => `<figure class="slide"><div class="art hx"></div><figcaption><b>${c.t}</b><span>${c.d.split(". ")[0].replace(/\.$/, "")}.</span></figcaption></figure>`).join("");
const slides = [...$("slides").children];
$("dots").innerHTML = slides.map(() => "<i></i>").join("");
let slideAt = 0;
function showSlide(n) {
  slides.forEach((el, i) => { el.classList.toggle("on", i === n); el.classList.toggle("past", i < n); hxStop(el.firstChild); });
  [...$("dots").children].forEach((d, i) => d.classList.toggle("on", i === n));
  slideAt = n;
  const len = !$("setup").hidden && hxPlay(slides[n].firstChild, HELP[n]);
  clearTimeout(slideTimer);
  slideTimer = setTimeout(() => showSlide((slideAt + 1) % slides.length), Math.max(7000, (len || 0) + 400));  // 장면 한 바퀴가 끝날 만큼
}
let slideTimer;
showSlide(0);
function stopSlides() {
  clearTimeout(slideTimer);
  slides.forEach((el) => hxStop(el.firstChild));
}
