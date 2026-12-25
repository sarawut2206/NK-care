/* น้องฮูกแคร์ — มาสคอต กบข.นข. ลอยมุมขวาล่าง วิ่งเป็นระยะ แตะแล้วขึ้นช่องทางแอดไลน์
   ใช้: <script src=".../nkcare-mascot.js" defer data-bottom="16"></script>
   data-bottom = ระยะจากขอบล่าง (px) · data-line = ลิงก์ไลน์ (ไม่ใส่ = ลิงก์ของกลุ่ม) */
(function(){
  if(window.__nkc) return; window.__nkc = 1;
  var cs = document.currentScript, base = cs && cs.src ? cs.src.replace(/[^\/]*$/, "") : "";
  var LINE = (cs && cs.getAttribute("data-line")) || "https://line.me/ti/p/aHzcqfpVU6";
  var BOT = parseInt((cs && cs.getAttribute("data-bottom")) || "16", 10) || 16;
  var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  var css = [
    "#nkc{--nkc-navy:var(--color-navy,#0B2C6B);--nkc-ink:var(--color-ink,#12264F);--nkc-soft:var(--color-ink-2,#5A6B8C);--nkc-line:var(--color-line,#D7E1F2);--nkc-paper:var(--color-paper,#fff);--nkc-gold:var(--color-gold,#F2B01E);--nkc-focus:var(--color-focus,#1E5BC6);--nkc-chat:#06C755;--nkc-chat-ink:#04702F;",
    "position:fixed;right:max(10px,env(safe-area-inset-right));bottom:calc(" + BOT + "px + env(safe-area-inset-bottom));z-index:28;display:flex;flex-direction:column;align-items:flex-end;gap:10px;max-width:calc(100vw - 20px);font-family:'IBM Plex Sans Thai',system-ui,sans-serif;font-size:15px;line-height:1.5;color:var(--nkc-ink);-webkit-tap-highlight-color:transparent}",
    "#nkc *{box-sizing:border-box}",
    "#nkc[hidden]{display:none}",
    "#nkc .nkc-row{display:flex;align-items:flex-end;gap:6px;position:relative}",
    "#nkc .nkc-owl{position:relative;display:flex;flex-direction:column;align-items:center;width:132px;padding:0;border:0;background:none;cursor:pointer;border-radius:18px}",
    "#nkc .nkc-hop{width:132px;height:142px}",
    "#nkc .nkc-name{position:relative;margin-top:-12px;padding:3px 12px;border-radius:999px;background:var(--nkc-navy);color:#fff;font-weight:700;font-size:13.5px;line-height:1.4;white-space:nowrap;box-shadow:0 3px 8px rgba(11,44,107,.3);border:2px solid #fff}",
    "#nkc .nkc-hop{display:block}",
    "#nkc .nkc-hop img{display:block;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 6px 8px rgba(11,44,107,.28));animation:nkcBob 3.2s ease-in-out infinite;transform-origin:50% 100%}",
    "#nkc .nkc-chat{flex:none;width:44px;height:44px;border-radius:50%;border:0;background:var(--nkc-chat);color:#fff;display:grid;place-items:center;cursor:pointer;box-shadow:0 4px 12px rgba(4,112,47,.35);margin-bottom:34px}",
    "#nkc .nkc-chat svg{width:22px;height:22px;display:block}",
    "#nkc .nkc-chat .x{display:none}#nkc.open .nkc-chat .c{display:none}#nkc.open .nkc-chat .x{display:block}",
    "#nkc button:focus-visible,#nkc a:focus-visible{outline:3px solid var(--nkc-focus);outline-offset:2px}",
    "#nkc .nkc-tip{position:absolute;right:56px;bottom:172px;width:max-content;max-width:min(240px,calc(100vw - 150px));background:var(--nkc-paper);color:var(--nkc-ink);border:1px solid var(--nkc-line);border-radius:14px 14px 4px 14px;padding:8px 12px;box-shadow:0 8px 22px rgba(11,44,107,.16);font-weight:500;font-size:14px;line-height:1.4;opacity:0;transform:translateY(6px);pointer-events:none;transition:opacity .25s,transform .25s}",
    "#nkc .nkc-tip.on{opacity:1;transform:none;pointer-events:auto}",
    "#nkc .nkc-p{width:min(320px,calc(100vw - 20px));background:var(--nkc-paper);border:1px solid var(--nkc-line);border-radius:18px;box-shadow:0 16px 40px rgba(11,44,107,.22);overflow:hidden}",
    "#nkc .nkc-p[hidden]{display:none}",
    "#nkc .nkc-h{display:flex;align-items:center;gap:10px;padding:12px 14px;background:var(--nkc-navy);color:#fff}",
    "#nkc .nkc-h .pair{display:flex;flex:none}#nkc .nkc-h .pair img{width:40px;height:40px;object-fit:contain;background:#fff;border-radius:50%;padding:3px}#nkc .nkc-h .pair img+img{margin-left:-10px}",
    "#nkc .nkc-h .t{min-width:0;flex:1}#nkc .nkc-h b{display:block;font-size:16px;font-weight:700;line-height:1.25}#nkc .nkc-h span{display:block;font-size:12.5px;opacity:.85}",
    "#nkc .nkc-h button{flex:none;width:36px;height:36px;border-radius:50%;border:0;background:rgba(255,255,255,.16);color:#fff;font-size:22px;line-height:1;cursor:pointer}",
    "#nkc .nkc-b{padding:14px}",
    "#nkc .nkc-b p{margin:0 0 12px}",
    "#nkc .nkc-go{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:48px;padding:0 14px;border-radius:12px;background:var(--nkc-chat);color:#fff;font-weight:700;font-size:16px;text-decoration:none;white-space:nowrap}",
    "#nkc .nkc-go:hover{background:var(--nkc-chat-ink)}",
    "#nkc .nkc-qr{display:flex;align-items:center;gap:12px;margin-top:12px;padding:10px;border:1px solid var(--nkc-line);border-radius:12px}",
    "#nkc .nkc-qr img{flex:none;width:92px;height:92px;display:block;border-radius:6px}",
    "#nkc .nkc-qr span{font-size:13px;color:var(--nkc-soft);line-height:1.45}",
    "#nkc .nkc-v{margin:12px 0 0!important;text-align:center;font-weight:700;font-size:13px;letter-spacing:.02em;color:var(--nkc-navy)}",
    "@keyframes nkcBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}",
    "@media (max-width:420px){#nkc .nkc-owl,#nkc .nkc-hop{width:108px}#nkc .nkc-hop{height:116px}#nkc .nkc-tip{bottom:146px;right:50px}#nkc .nkc-chat{margin-bottom:30px}}",
    "@media (prefers-reduced-motion:reduce){#nkc .nkc-hop img{animation:none}#nkc .nkc-tip{transition:none}}",
    "@media print{#nkc{display:none!important}}"
  ].join("\n");

  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  var root = document.createElement("div"); root.id = "nkc";
  root.innerHTML =
    '<div class="nkc-p" id="nkc_p" role="dialog" aria-label="ติดต่อ กบข.นข." hidden>' +
      '<div class="nkc-h"><div class="pair"><img src="' + base + 'nkcare-owl.webp" alt=""><img src="' + base + 'nkcare-owl2.webp" alt=""></div>' +
        '<div class="t"><b>น้องฮูกแคร์</b><span>ผู้ช่วย กบข.นข.</span></div>' +
        '<button type="button" id="nkc_x" aria-label="ปิด">×</button></div>' +
      '<div class="nkc-b"><p>สวัสดี มีคำถามเรื่องการสมัคร เงินกู้ หรือทุนเรือนหุ้นไหม แอดไลน์คุยกับเจ้าหน้าที่ได้เลย</p>' +
        '<a class="nkc-go" href="' + LINE + '" target="_blank" rel="noopener">' +
          '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.5 2 2 5.6 2 10.1c0 4 3.6 7.4 8.4 8 .3.1.8.2.9.5.1.3.1.7 0 1l-.1.9c0 .3-.2 1 .9.6s5.8-3.4 7.9-5.8C21.4 13.8 22 12 22 10.1 22 5.6 17.5 2 12 2z"/></svg>' +
          'แอดไลน์ กบข.นข.</a>' +
        '<div class="nkc-qr"><img src="' + base + 'nkcare-line-qr.png" alt="คิวอาร์โค้ดแอดไลน์ กบข.นข." width="92" height="92" loading="lazy"><span>เปิดหน้านี้ในคอมพิวเตอร์ ให้สแกนคิวอาร์ด้วยแอปไลน์ในมือถือ</span></div>' +
        '<p class="nkc-v">ช่วยเหลือ · ดูแล · มั่นคง</p></div></div>' +
    '<div class="nkc-row">' +
      '<div class="nkc-tip" id="nkc_tip" role="status">สวัสดี ฉันชื่อน้องฮูกแคร์ ผู้ช่วยของ กบข.นข. มีอะไรให้ช่วยไหม</div>' +
      '<button type="button" class="nkc-owl" id="nkc_o" aria-label="น้องฮูกแคร์ ผู้ช่วย กบข.นข. แตะเพื่อดูช่องทางติดต่อ" aria-expanded="false" aria-controls="nkc_p"><span class="nkc-hop" id="nkc_hop"><img src="' + base + 'nkcare-owl.webp" alt="" width="132" height="142"></span><span class="nkc-name">น้องฮูกแคร์</span></button>' +
      '<button type="button" class="nkc-chat" id="nkc_c" aria-label="ติดต่อ กบข.นข. ทางไลน์" aria-expanded="false" aria-controls="nkc_p">' +
        '<svg class="c" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/></svg>' +
        '<svg class="x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
    '</div>';
  document.body.appendChild(root);

  var $ = function(id){ return document.getElementById(id); };
  var panel = $("nkc_p"), tip = $("nkc_tip"), owl = $("nkc_o"), chat = $("nkc_c"), hop = $("nkc_hop"), img = hop.firstChild;
  var running = false, timer = 0, tipTimer = 0;

  function setOpen(on){
    panel.hidden = !on; root.classList.toggle("open", on);
    owl.setAttribute("aria-expanded", on ? "true" : "false"); chat.setAttribute("aria-expanded", on ? "true" : "false");
    if(on){ hideTip(); if(running) stopRun(); }
    try{ sessionStorage.setItem("nkcSeen", "1"); }catch(e){}
  }
  function toggle(){ setOpen(panel.hidden); }
  owl.addEventListener("click", toggle); chat.addEventListener("click", toggle); $("nkc_x").addEventListener("click", function(){ setOpen(false); owl.focus(); });
  document.addEventListener("keydown", function(e){ if(e.key === "Escape" && !panel.hidden) setOpen(false); });

  function showTip(){ tip.classList.add("on"); clearTimeout(tipTimer); tipTimer = setTimeout(hideTip, 7000); }
  function hideTip(){ tip.classList.remove("on"); clearTimeout(tipTimer); }
  tip.addEventListener("click", function(){ setOpen(true); });

  /* วิ่งไปทางซ้ายแล้ววิ่งกลับ พร้อมกระโดดเป็นจังหวะ — เมื่อหน้าจอเปิดอยู่และแผงปิดอยู่เท่านั้น */
  var anims = [];
  function stopRun(){ anims.forEach(function(a){ try{ a.cancel(); }catch(e){} }); anims = []; running = false; img.style.scale = ""; }
  function run(){
    if(still || running || !panel.hidden || document.hidden || !owl.animate) return schedule();
    running = true; hideTip();
    var d = Math.max(60, Math.min(260, window.innerWidth - 230)), t = Math.round(d * 13);
    var go = owl.animate([{transform:"translateX(0)"}, {transform:"translateX(" + (-d) + "px)"}], {duration:t, easing:"linear", fill:"forwards"});
    var h1 = hop.animate([{transform:"translateY(0)"}, {transform:"translateY(-9px)"}, {transform:"translateY(0)"}], {duration:380, iterations:Math.ceil(t / 380)});
    anims = [go, h1];
    go.onfinish = function(){
      img.style.scale = "-1 1"; go.cancel();
      var back = owl.animate([{transform:"translateX(" + (-d) + "px)"}, {transform:"translateX(0)"}], {duration:t, easing:"linear", fill:"forwards", delay:900});
      var h2 = hop.animate([{transform:"translateY(0)"}, {transform:"translateY(-9px)"}, {transform:"translateY(0)"}], {duration:380, iterations:Math.ceil(t / 380), delay:900});
      anims = [back, h2];
      back.onfinish = function(){ stopRun(); showTip(); schedule(); };
    };
  }
  function schedule(){ clearTimeout(timer); timer = setTimeout(run, 40000 + Math.random() * 20000); }

  var seen = false; try{ seen = !!sessionStorage.getItem("nkcSeen"); }catch(e){}
  if(!seen){ setTimeout(function(){ if(panel.hidden) showTip(); }, 1800); }
  timer = setTimeout(run, seen ? 20000 : 9000);
  document.addEventListener("visibilitychange", function(){ if(document.hidden) stopRun(); });
})();
