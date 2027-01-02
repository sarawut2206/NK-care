/**
 * กบข.นข. — ระบบทะเบียนสัญญาและรับชำระ
 * Code.gs — ฝั่งเซิร์ฟเวอร์บน Google Apps Script
 *
 * ทำ 3 อย่าง
 *   1. เสิร์ฟหน้าโปรแกรม (index.html) ให้เปิดจากลิงก์ /exec ได้เลย
 *   2. เก็บและอ่านข้อมูลจาก Google Sheets — เก็บทั้งก้อนเป็น JSON จึงไม่มีฟิลด์ไหนหล่นหาย
 *      แล้วแตกออกเป็นชีทอ่านง่ายให้กรรมการดูได้ (สั่งจากเมนู)
 *   3. ให้ Claude อ่านสลิป/สเตทเมนท์ที่เป็นรูปภาพหรือ PDF แล้วแปลงเป็นรายการรับโอน
 *
 * ── ติดตั้งครั้งแรก ────────────────────────────────────────────────
 *   1. เปิด Google Sheet ที่จะใช้เก็บข้อมูล → เมนู ส่วนขยาย → Apps Script
 *   2. วางไฟล์นี้ทับ Code.gs   แล้วสร้างไฟล์ HTML ชื่อ index วางเนื้อ index.html ลงไป
 *   3. ตั้งค่ารหัสและกุญแจ (ทำครั้งเดียว) — เมนู กบข.นข. → ตั้งค่ารหัสเชื่อมต่อ / ตั้งค่ากุญแจ AI
 *      หรือใส่ที่ ตั้งค่าโปรเจกต์ → Script properties  ชื่อ REMOTE_TOKEN และ AI_KEY
 *   4. Deploy → New deployment → Web app
 *        Execute as        : Me
 *        Who has access    : Anyone            ← ต้องเป็น Anyone หน้าเว็บภายนอกจึงจะเรียกได้
 *   5. ทุกครั้งที่แก้ไฟล์นี้ ต้อง Deploy → Manage deployments → ✏️ → New version → Deploy
 *
 * ── ความปลอดภัย ──────────────────────────────────────────────────
 *   ลิงก์ /exec เปิดให้ใครก็เรียกได้ตามการตั้งค่าข้อ 4  ตัวกันคือ REMOTE_TOKEN
 *   ทุกคำขอที่เข้ามาทาง doPost ต้องแนบรหัสนี้ ไม่ตรง = ปฏิเสธ
 *   จึงห้ามเอา REMOTE_TOKEN ไปใส่ในไฟล์ที่เปิดสาธารณะ เช่น GitHub
 */

/* ============ ตั้งค่า ============ */
var SHEET_DATA   = "_ข้อมูล";           // ชีทเก็บ JSON ก้อนใหญ่ (ซ่อนไว้ ห้ามลบ ห้ามแก้มือ)
var CHUNK        = 40000;               // ตัด JSON เป็นท่อน ๆ ละ 4 หมื่นตัวอักษร (ช่องละไม่เกิน 5 หมื่น)
var AI_MODEL     = "claude-opus-5";
var AI_MODEL_STD = "claude-opus-5-5";   // รุ่นมาตรฐาน — ใช้เมื่อรุ่น/ฟีเจอร์ทดลองข้างบนเรียกไม่ได้
var AI_DAILY_MAX = 40;                  // เรียก AI ได้วันละกี่ครั้ง กันเผลอกดรัว
var TZ           = "Asia/Bangkok";
/* รหัสเชื่อมต่อ — ถ้าใส่ตรงนี้ ใช้ค่านี้ก่อน (ไม่ต้องตั้ง Script properties)
   ⚠ ห้ามนำไฟล์ที่ใส่รหัสแล้วไปวางบน GitHub (repo เปิดสาธารณะ) — ฉบับใน repo เว้นว่างไว้ */
var REMOTE_TOKEN_DEFAULT = "";

function prop_(k){ return PropertiesService.getScriptProperties().getProperty(k) || ""; }
function setProp_(k, v){ PropertiesService.getScriptProperties().setProperty(k, v); }
function token_(){ return REMOTE_TOKEN_DEFAULT || prop_("REMOTE_TOKEN"); }
/* ทุกคำสั่งที่แตะข้อมูลหรือเรียก AI ต้องแนบรหัส — ทั้งที่หน้าเว็บบน /exec เรียกตรง (google.script.run) และที่เรียกผ่าน doPost
   ลิงก์ /exec เปิดหน้าโปรแกรมได้ทุกคน แต่ไม่ได้รหัส = อ่าน/เขียนข้อมูลไม่ได้ */
function auth_(tok){
  var want = token_();
  if(!want)                        throw new Error("ยังไม่ได้ตั้งรหัสเชื่อมต่อ (REMOTE_TOKEN) ใน Apps Script");
  if(String(tok || "") !== want)   throw new Error("รหัสเชื่อมต่อไม่ถูกต้อง");
}
function aiKey_(){ return prop_("AI_KEY"); }

function claude_(key, body){
  var call = function(b, beta){
    var h = {"x-api-key": key, "anthropic-version": "2023-06-01"};
    if(beta) h["anthropic-beta"] = beta;
    return UrlFetchApp.fetch("https://api.anthropic.com/v1/messages", {
      method: "post", contentType: "application/json", headers: h, payload: JSON.stringify(b), muteHttpExceptions: true});
  };
  var res = call(body, "server-side-fallback-2026-07-01"), code = res.getResponseCode();
  if(code === 400 || code === 404){
    var b2 = JSON.parse(JSON.stringify(body)); delete b2.fallbacks; b2.model = AI_MODEL_STD;
    return call(b2, null);
  }
  return res;
}

/* ============ 1) เสิร์ฟหน้าโปรแกรม ============ */
var PAGES_URL = "https://sarawut2206.github.io/NK-care/";   // ที่เปิดสำรอง ถ้ายังไม่ได้วางไฟล์ index

function doGet(e){
  if(e && e.parameter && e.parameter.form) return formPage_();          // ลิงก์ให้สมาชิกกรอกข้อมูลเอง (?form=1)
  if(e && e.parameter && e.parameter.portal) return portalPage_();      // ลิงก์ให้สมาชิกดูใบเสร็จ/ปันผลของตัวเอง (?portal=1)
  var TITLE = "กบข.นข. — ระบบทะเบียนสัญญาและรับชำระ", why = [];
  keepSecrets_();
  // 1) ดึงโปรแกรมล่าสุดจาก GitHub Pages — push เมื่อไหร่ ลิงก์ /exec ได้ของใหม่ทันที ไม่ต้องวางไฟล์ index เอง
  try{
    var r = UrlFetchApp.fetch(PAGES_URL + "index.html?t=" + Date.now(), {muteHttpExceptions:true, followRedirects:true});
    var t = r.getResponseCode() === 200 ? r.getContentText("UTF-8") : "";
    if(t.indexOf("google.script") >= 0)
      return HtmlService.createHtmlOutput(t).setTitle(TITLE).addMetaTag("viewport", "width=device-width, initial-scale=1");
    why.push("GitHub Pages ตอบ " + r.getResponseCode());
  }catch(err){ why.push("ดึงจาก GitHub Pages ไม่ได้: " + (err && err.message || err)); }
  // 2) สำรอง: ไฟล์ HTML ชื่อ index ในโปรเจกต์ (ถ้ามี)
  try{
    return HtmlService.createHtmlOutputFromFile("index").setTitle(TITLE)
      .addMetaTag("viewport", "width=device-width, initial-scale=1");
  }catch(err){
    why.push(String(err && err.message || err));
    // ทั้งสองทางไม่ได้ — บอกวิธีทำ ดีกว่าโยน error เปล่า ๆ ใส่หน้าผู้ใช้
    return HtmlService.createHtmlOutput(setupPage_(why.join(" · ")))
      .setTitle("กบข.นข. — ยังตั้งค่าไม่ครบ")
      .addMetaTag("viewport", "width=device-width, initial-scale=1");
  }
}

function setupPage_(msg){
  return '<!doctype html><meta charset="utf-8">'
    + '<style>body{font-family:"IBM Plex Sans Thai",system-ui,sans-serif;background:#F4F7FC;color:#0B2C6B;'
    + 'margin:0;padding:26px 18px;line-height:1.65}'
    + '.w{max-width:640px;margin:0 auto;background:#fff;border:1px solid #D3DEEF;border-radius:12px;padding:22px 24px}'
    + 'h1{font-size:19px;margin:0 0 4px}p{margin:8px 0}ol{margin:8px 0 8px 20px}li{margin-bottom:7px}'
    + 'code{background:#EAF1FB;padding:1px 6px;border-radius:5px;font-family:ui-monospace,monospace;font-size:13px}'
    + 'b{color:#0B2C6B}.e{background:#FDF3F3;border-left:4px solid #C0202E;padding:8px 11px;border-radius:0 6px 6px 0;'
    + 'font-size:13px;color:#8A1B24;margin:12px 0}'
    + 'a.btn{display:inline-block;background:#0B2C6B;color:#fff;text-decoration:none;padding:9px 16px;'
    + 'border-radius:9px;font-weight:600;margin-top:6px}</style>'
    + '<div class="w"><h1>ยังวางไฟล์หน้าโปรแกรมไม่ครบ</h1>'
    + '<p>ตัวเซิร์ฟเวอร์ทำงานได้แล้ว แต่ยังหา<b>ไฟล์ HTML ชื่อ index</b> ในโปรเจกต์ Apps Script ไม่เจอ</p>'
    + '<div class="e">' + msg + '</div>'
    + '<p><b>วิธีทำ</b></p><ol>'
    + '<li>ในหน้า Apps Script กด <b>+</b> ข้างคำว่า «ไฟล์» → เลือก <b>HTML</b></li>'
    + '<li>ตั้งชื่อว่า <code>index</code> (พิมพ์แค่นี้ ระบบเติม .html ให้เอง)</li>'
    + '<li>ลบข้อความตัวอย่างในไฟล์ให้หมด แล้ววางเนื้อ <code>index.html</code> ของโปรแกรมลงไปทั้งไฟล์</li>'
    + '<li>กด <b>บันทึก</b> แล้ว <b>การทำให้ใช้งานได้ → จัดการ → ✏️ → เวอร์ชันใหม่ → ทำให้ใช้งานได้</b></li>'
    + '<li>เปิดลิงก์นี้อีกครั้ง</li></ol>'
    + '<p>ระหว่างนี้เปิดโปรแกรมจากที่นี่ไปก่อนได้ แล้วกด «ต่อจากหน้านี้ ใช้รหัสเชื่อมต่อ»</p>'
    + '<a class="btn" href="' + PAGES_URL + '" target="_blank" rel="noopener">เปิดโปรแกรมจาก GitHub Pages</a>'
    + '</div>';
}

/* ============ 2) ทางเข้าสำหรับหน้าเว็บภายนอก (GitHub Pages / เปิดไฟล์ตรง) ============ */
function doPost(e){
  var out;
  try{
    var req = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if(req && req.action === "apply")  // ผู้สนใจสมัครจากเว็บไซต์ — ไม่ต้องใช้รหัส เขียนได้แค่ชีท «ผู้สมัครออนไลน์» ชีตเดียว
      return ContentService.createTextOutput(JSON.stringify(applySubmit_(req.payload))).setMimeType(ContentService.MimeType.JSON);
    if(req && req.action === "rpc")   // หน้าสมาชิกบน nk-care.online เรียกฟังก์ชันของพอร์ทัล — ไม่ใช้รหัสเชื่อมต่อ แต่ทุกฟังก์ชันตรวจรหัสสมาชิก+รหัสเข้าเองอยู่แล้ว
      return ContentService.createTextOutput(JSON.stringify(rpc_(req.fn, req.args))).setMimeType(ContentService.MimeType.JSON);
    if(!token_()) throw new Error("ยังไม่ได้ตั้ง REMOTE_TOKEN ใน Apps Script — เมนู กบข.นข. → ตั้งค่ารหัสเชื่อมต่อ");
    var who = who_(req.token);
    if(!who) throw new Error("รหัสเชื่อมต่อไม่ถูกต้อง");
    if(who.role !== "owner" && (HELPER_DO[who.role] || []).indexOf(String(req.action)) < 0) throw new Error("รหัสของผู้ช่วยไม่มีสิทธิ์ทำรายการนี้");

    switch(req.action){
      case "getData":   out = who.role === "owner" ? readAll_() : helperView_(who); break;
      case "saveState": out = {ok:true, saved: writeAll_(req.payload)}; break;
      case "ai":        out = JSON.parse(ai_(req.payload));      break;
      case "aiSchedule": out = JSON.parse(aiSchedule_(req.payload)); break;
      case "ping":      out = {ok:true, ai: !!aiKey_(), time: now_()}; break;
      case "listBackups": out = bkList_();                       break;
      case "backupNow":   out = bkNow_(req.payload);             break;
      case "getBackup":   out = bkGet_(req.payload);             break;
      case "saveHistory": out = who.role === "owner" ? logList_() : {ok:true, list:logList_().list.slice(0, 1).map(function(r){ return {time:r.time}; })}; break;
      case "helperList":  out = helperList_();                   break;
      case "helperAdd":   out = helperAdd_(req.payload);         break;
      case "helperDel":   out = helperDel_(req.payload);         break;
      case "checkList":   out = checkList_();                    break;
      case "checkPut":    out = checkPut_(req.payload, who);     break;
      case "memberInbox": out = memberInbox_();                  break;
      case "memberMark":  out = memberMark_(req.payload);        break;
      case "loanInbox":   out = loanInbox_();                    break;
      case "surveyInbox": out = surveyInbox_();                  break;
      case "loanMark":    out = loanMark_(req.payload);          break;
      case "portalStatus":  out = portalStatus_();               break;
      case "portalSetPins": out = portalSetPins_(req.payload);   break;
      case "portalRevoke":  out = portalRevoke_(req.payload);    break;
      case "portalPublish": out = portalPublish_(req.payload);   break;
      case "prImgPut":      out = prImgPut_(req.payload);        break;
      case "pushStatus":    out = pushStatus_();                 break;
      case "pushBroadcast": out = pushBroadcast_();              break;
      case "newsSet":     out = newsSet_(req.payload);           break;
      case "newsAdmin":   out = newsAdmin_();                    break;
      case "newsRemove":  out = newsRemove_();                   break;
      case "applyInbox":  out = applyInbox_();                   break;
      case "applyMark":   out = applyMark_(req.payload);         break;
      default: throw new Error("ไม่รู้จักคำสั่ง: " + req.action);
    }
  }catch(err){
    out = {error: String((err && err.message) || err)};
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

/* เรียกฟังก์ชันพอร์ทัลของสมาชิกผ่าน POST (ใช้เมื่อหน้าสมาชิกเปิดจาก nk-care.online ไม่ได้อยู่ในหน้า /exec) — เฉพาะรายการที่ระบุไว้ด้านล่างเท่านั้น */
function rpc_(fn, args){
  try{
    var a = (args && args.length) ? args : [], r;
    switch(String(fn)){
      case "portalLogin":      r = portalLogin(a[0], a[1]);          break;
      case "portalNewsOpen":   r = portalNewsOpen();                 break;
      case "portalNews":       r = portalNews(a[0], a[1]);           break;
      case "portalAck":        r = portalAck(a[0], a[1], a[2]);      break;
      case "portalLoan":       r = portalLoan(a[0], a[1], a[2]);     break;
      case "portalLoanCheck":  r = portalLoanCheck(a[0], a[1], a[2]); break;
      case "portalSurvey":     r = portalSurvey(a[0], a[1], a[2]);   break;
      case "portalSurveyOpen": r = portalSurveyOpen(a[0], a[1]);     break;
      case "portalPrImg":      r = portalPrImg(a[0], a[1], a[2]);    break;
      case "portalPushInfo":   r = portalPushInfo();                 break;
      case "portalPushSub":    r = portalPushSub(a[0], a[1], a[2]);  break;
      case "portalPushOff":    r = portalPushOff(a[0], a[1], a[2]);  break;
      case "memberFormInfo":   r = memberFormInfo();                 break;
      case "memberSubmit":     r = memberSubmit(a[0]);               break;
      case "siteStats":        r = siteStats();                      break;
      default: throw new Error("ไม่รู้จักคำสั่ง");
    }
    return {r: (r === undefined || r === null) ? "" : r};
  }catch(err){ return {error: String((err && err.message) || err)}; }
}

/* ============ 3) ฟังก์ชันที่หน้าเว็บเรียกตรง (ตอนเปิดจากลิงก์ /exec) ============ */
function getData(tok){ auth_(tok); return JSON.stringify(readAll_()); }          // ต้องคืนเป็นข้อความ
function saveState(payload, tok){ auth_(tok); return JSON.stringify({ok:true, saved: writeAll_(payload)}); }
function ai(payload, tok){ auth_(tok); return ai_(payload); }
function aiSchedule(payload, tok){ auth_(tok); return aiSchedule_(payload); }
function listBackups(payload, tok){ auth_(tok); return JSON.stringify(bkList_()); }
function backupNow(payload, tok){ auth_(tok); return JSON.stringify(bkNow_(payload)); }
function getBackup(payload, tok){ auth_(tok); return JSON.stringify(bkGet_(payload)); }
function saveHistory(payload, tok){ auth_(tok); return JSON.stringify(logList_()); }
function memberInbox(payload, tok){ auth_(tok); return JSON.stringify(memberInbox_()); }
function memberMark(payload, tok){ auth_(tok); return JSON.stringify(memberMark_(payload)); }
function surveyInbox(payload, tok){ auth_(tok); return JSON.stringify(surveyInbox_()); }
function loanInbox(payload, tok){ auth_(tok); return JSON.stringify(loanInbox_()); }
function loanMark(payload, tok){ auth_(tok); return JSON.stringify(loanMark_(payload)); }
function portalStatus(payload, tok){ auth_(tok); return JSON.stringify(portalStatus_()); }
function portalSetPins(payload, tok){ auth_(tok); return JSON.stringify(portalSetPins_(payload)); }
function portalRevoke(payload, tok){ auth_(tok); return JSON.stringify(portalRevoke_(payload)); }
function portalPublish(payload, tok){ auth_(tok); return JSON.stringify(portalPublish_(payload)); }
function newsSet(payload, tok){ auth_(tok); return JSON.stringify(newsSet_(payload)); }
function newsAdmin(payload, tok){ auth_(tok); return JSON.stringify(newsAdmin_()); }
function newsRemove(payload, tok){ auth_(tok); return JSON.stringify(newsRemove_()); }
function applyInbox(payload, tok){ auth_(tok); return JSON.stringify(applyInbox_()); }
function helperList(payload, tok){ auth_(tok); return JSON.stringify(helperList_()); }
function helperAdd(payload, tok){ auth_(tok); return JSON.stringify(helperAdd_(payload)); }
function helperDel(payload, tok){ auth_(tok); return JSON.stringify(helperDel_(payload)); }
function checkList(payload, tok){ auth_(tok); return JSON.stringify(checkList_()); }
function checkPut(payload, tok){ auth_(tok); return JSON.stringify(checkPut_(payload, {role:"owner", name:"ผู้ดูแลระบบ"})); }
function applyMark(payload, tok){ auth_(tok); return JSON.stringify(applyMark_(payload)); }

/* ============ ผู้ช่วย: รหัสแยกรายคน ทำได้เฉพาะงานที่มอบหมาย ============
   ผู้ช่วยแก้ข้อมูลของกลุ่มไม่ได้ ไม่ว่าจะเรียกจากหน้าไหน — ตรวจสิทธิ์ที่เซิร์ฟเวอร์ตาม HELPER_DO
   เก็บเฉพาะค่าแฮชของรหัส (Script Properties: HELPERS) ตัวรหัสแสดงครั้งเดียวตอนสร้าง */
var HELPER_DO = {
  check: ["ping", "getData", "saveHistory", "checkList", "checkPut"],      // ตรวจใบเสร็จ
  view:  ["ping", "getData", "saveHistory", "checkList"]                   // ดูอย่างเดียว
};
var SHEET_CHK = "ผลตรวจใบเสร็จ", HELPER_MAX = 20;
function helpers_(){ try{ return JSON.parse(prop_("HELPERS") || "[]"); }catch(err){ return []; } }
function helpersSet_(l){ PropertiesService.getScriptProperties().setProperty("HELPERS", JSON.stringify(l)); }
function helperHash_(code){
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, "kbk-helper|" + code, Utilities.Charset.UTF_8));
}
function today_(){ return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd"); }
/* รหัสนี้เป็นของใคร: เจ้าของระบบ / ผู้ช่วยที่ยังไม่หมดอายุ / ไม่รู้จัก (null) */
function who_(tok){
  tok = String(tok || "");
  if(!tok) return null;
  if(token_() && tok === token_()) return {role:"owner", name:"ผู้ดูแลระบบ"};
  var h = helperHash_(tok.trim().toUpperCase()), t = today_(), m = helpers_().filter(function(x){ return x.h === h && x.exp >= t; })[0];
  return m ? {role:m.role, name:m.name, id:m.id, exp:m.exp} : null;
}
function helperList_(){ return {ok:true, today:today_(), list:helpers_().map(function(x){ return {id:x.id, name:x.name, role:x.role, at:x.at, exp:x.exp}; })}; }
function helperAdd_(p){
  p = p || {};
  var name = fClean_(p.name, 60), role = String(p.role || ""), days = Math.min(365, Math.max(1, parseInt(p.days, 10) || 30));
  if(name.length < 2) throw new Error("ใส่ชื่อผู้ช่วยก่อน");
  if(!HELPER_DO[role]) throw new Error("เลือกงานที่มอบหมายก่อน");
  var lock = LockService.getScriptLock(); if(!lock.tryLock(10000)) throw new Error("ระบบกำลังทำรายการอื่น ลองใหม่อีกครั้ง");
  try{
    var t = today_(), l = helpers_().filter(function(x){ return x.exp >= t; });
    if(l.length >= HELPER_MAX) throw new Error("มีผู้ช่วยครบ " + HELPER_MAX + " คนแล้ว ยกเลิกคนที่ไม่ใช้ก่อน");
    var abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", raw = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ""), code = "";
    for(var i = 0; i < 12; i++) code += abc.charAt(parseInt(raw.substr(i * 4, 4), 16) % abc.length) + (i === 3 || i === 7 ? "-" : "");
    var d = new Date(); d.setDate(d.getDate() + days);
    var rec = {id:"h" + Date.now().toString(36), name:name, role:role, h:helperHash_(code), at:t, exp:Utilities.formatDate(d, TZ, "yyyy-MM-dd")};
    l.push(rec); helpersSet_(l);
    return {ok:true, code:code, id:rec.id, exp:rec.exp};
  }finally{ lock.releaseLock(); }
}
function helperDel_(p){ var id = String((p && p.id) || ""); helpersSet_(helpers_().filter(function(x){ return x.id !== id; })); return helperList_(); }
/* ข้อมูลที่ผู้ช่วยได้รับ = เท่าที่ต้องใช้แสดงใบเสร็จและภาพรวม
   ไม่ส่ง: เลขบัตรประชาชน ที่อยู่ เบอร์โทร บัญชีธนาคาร เงินเดือน รหัสสมาชิก ลายเซ็นประธาน สเตทเมนท์ ใบคำขอกู้ */
var HELPER_NW = ["asOf", "file", "at", "v", "people", "rows", "dash", "div", "cons", "exp", "cvRef", "cvFee", "eaPct", "nodep", "rcapv", "lock"];
function helperView_(who){
  var a = readAll_(), nw = a.state.nw || {}, o = {};
  HELPER_NW.forEach(function(k){ if(nw[k] !== undefined) o[k] = nw[k]; });
  o.people = (o.people || []).map(function(x){ var y = {}; ["no", "name", "join", "share0", "acc", "debtF", "hist", "out"].forEach(function(k){ if(x[k] !== undefined) y[k] = x[k]; }); return y; });
  o.cons = (o.cons || []).map(function(c){ var y = {}; Object.keys(c).forEach(function(k){ if(["g1", "g2", "ben", "want"].indexOf(k) < 0) y[k] = c[k]; }); return y; });
  o.portal = {rcOk:((nw.portal || {}).rcOk) || []};
  return {me:{role:who.role, name:who.name, exp:who.exp}, db:{members:[], anames:{}, wd:[]},
    state:{contracts:[], tx:[], acct:{}, assign:{}, profile:{}, per:{}, rule:{}, cut:a.state.cut, pdfg:{}, ledger:[], open:null, nw:o}, board:a.board, user:who.name, time:a.time};
}
/* ผลตรวจใบเสร็จ — เก็บแยกในชีทของตัวเอง ไม่แตะข้อมูลทะเบียน */
function chkText_(v, max){ v = fClean_(v, max); return /^[=+\-@]/.test(v) ? "'" + v : v; }
function checkPut_(p, who){
  p = p || {};
  if(!/^25\d\d-(0[1-9]|1[0-2])$/.test(String(p.p || ""))) throw new Error("งวดไม่ถูกต้อง");
  var ok = p.ok === true, note = chkText_(p.note, 500);
  if(!ok && !note) throw new Error("เขียนบอกด้วยว่าไม่ตรงตรงไหน");
  var lock = LockService.getScriptLock(); if(!lock.tryLock(10000)) throw new Error("ระบบกำลังทำรายการอื่น ลองใหม่อีกครั้ง");
  try{
    var sh = ss_().getSheetByName(SHEET_CHK);
    if(!sh){ sh = ss_().insertSheet(SHEET_CHK); sh.appendRow(["เวลา", "ผู้ตรวจ", "งวด", "ผล", "จำนวนใบ", "ยอดรวมรับ", "หมายเหตุ", "รหัสยอด"]); sh.setFrozenRows(1); sh.getRange(1, 1, 1, 8).setFontWeight("bold"); }
    var r = sh.getLastRow() + 1;
    sh.getRange(r, 1, 1, 8).setNumberFormat("@").setValues([[now_(), chkText_(who.name, 60), String(p.p), ok ? "ถูกต้อง" : "ไม่ตรง", String(parseInt(p.n, 10) || 0), String(Number(p.sum) || 0), note, String(p.fp || "").replace(/[^0-9a-z]/gi, "").slice(0, 24)]]);
  }finally{ lock.releaseLock(); }
  return checkList_();
}
function checkList_(){
  var sh = ss_().getSheetByName(SHEET_CHK); if(!sh || sh.getLastRow() < 2) return {ok:true, list:[]};
  var n = sh.getLastRow(), from = Math.max(2, n - 59), v = sh.getRange(from, 1, n - from + 1, 8).getDisplayValues();
  return {ok:true, list:v.reverse().map(function(r){ return {at:r[0], by:r[1], p:r[2], ok:r[3] === "ถูกต้อง", n:+r[4] || 0, sum:+r[5] || 0, note:r[6], fp:r[7]}; })};
}

/* ============ เก็บ/อ่านข้อมูล ============ */
function ss_(){ return SpreadsheetApp.getActiveSpreadsheet(); }

function dataSheet_(create){
  var sh = ss_().getSheetByName(SHEET_DATA);
  if(!sh && create){
    sh = ss_().insertSheet(SHEET_DATA);
    sh.getRange("A1").setNote("ข้อมูลทั้งหมดของโปรแกรม เก็บเป็น JSON — อย่าแก้ด้วยมือ");
    sh.hideSheet();
  }
  return sh;
}

/* อ่าน JSON ก้อนใหญ่ตามที่เก็บไว้ — รูปแบบเดียวกับไฟล์สำรองที่ปุ่ม «นำเข้า» ของโปรแกรมอ่านได้ */
function readText_(){
  var sh = dataSheet_(false);
  if(!sh) return "";
  var v = sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 1).getValues();
  return v.map(function(r){ return r[0] || ""; }).join("");
}
function readPacked_(){
  var txt = readText_();
  if(!txt) return {};
  try{ return JSON.parse(txt); }
  catch(err){ throw new Error("ข้อมูลในชีท " + SHEET_DATA + " เสียหาย อ่านไม่ออก — กู้จากไฟล์สำรองใน Drive"); }
}

/* แยกเป็น db / state / board ตามที่หน้าเว็บต้องการ */
function readAll_(){
  var packed = readPacked_();
  return {
    db: {
      members: packed.members || [],
      anames:  packed.anames  || {},
      wd:      packed.wd      || []
    },
    state: {
      contracts: packed.contracts || [],
      tx:        packed.tx        || [],
      acct:      packed.acct      || {},
      assign:    packed.assign    || {},
      profile:   packed.profile   || {},
      per:       packed.per       || {},
      rule:      packed.rule      || {},
      cut:       packed.cut       || 20,
      pdfg:      packed.pdfg      || {},
      ledger:    packed.ledger    || [],         // สมุดรับชำระที่กรรมการกรอกเอง
      open:      packed.open      || null,       // ข้อมูลการนำเข้ายอดยกมา
      nw:        packed.nw        || null        // เว็บใหม่: ทะเบียนผู้กู้ / ผู้ฝาก
    },
    board: packed.board || {},
    user:  userLabel_(),
    time:  now_()
  };
}

/* เขียนทับทั้งก้อน — ล็อกกันสองคนบันทึกชนกัน */
function writeAll_(payload){
  var obj = (typeof payload === "string") ? JSON.parse(payload) : payload;
  if(!obj || typeof obj !== "object") throw new Error("ข้อมูลที่ส่งมาไม่ถูกรูปแบบ");

  var lock = LockService.getScriptLock();
  if(!lock.tryLock(20000)) throw new Error("มีคนกำลังบันทึกอยู่ ลองใหม่อีกครั้ง");
  try{
    var txt = JSON.stringify(obj);
    var oldTxt = "", old = {};
    try{ oldTxt = readText_(); old = oldTxt ? JSON.parse(oldTxt) : {}; }catch(err){ old = {}; }
    try{ bkAuto_(oldTxt, old, obj); }catch(err){}            // สำรองไม่สำเร็จ ต้องไม่ขวางการบันทึก
    var sh  = dataSheet_(true);
    sh.clearContents();
    var rows = [], i;
    for(i = 0; i < txt.length; i += CHUNK) rows.push([txt.substr(i, CHUNK)]);
    if(!rows.length) rows = [[""]];
    sh.getRange(1, 1, rows.length, 1).setValues(rows);
    stamp_(obj, txt.length);
    try{ CacheService.getScriptCache().removeAll(["formMembers", "siteStats", "loanCov"]); }catch(err){}          // รายชื่อสมาชิกในแบบฟอร์ม/แอป เห็นคนที่เพิ่งเพิ่มทันทีหลังบันทึก
    try{ if(txt !== oldTxt) logSave_(old, obj, txt.length); }catch(err){}
    autoBuild_();
    return txt.length;
  } finally { lock.releaseLock(); }
}

/* ============ 4) แบบฟอร์มให้สมาชิกกรอกข้อมูลเอง ============
   • ลิงก์ /exec?form=1 เปิดแบบฟอร์ม (ไฟล์ member-form.html จาก GitHub Pages) — ไม่เห็นข้อมูลการเงินของใคร เห็นแค่รายชื่อสมาชิกให้เลือกชื่อตัวเอง
   • สมาชิกกดส่ง → เก็บเป็นแถวใหม่ในชีท «ข้อมูลสมาชิกกรอกเอง» สถานะ «รอตรวจ» (ยังไม่เข้าฐานข้อมูลสมาชิก)
   • เหรัญญิกกด «ดึงข้อมูลที่สมาชิกกรอก» ในโปรแกรม → ตรวจเทียบของเดิม → นำเข้า → สถานะเปลี่ยนเป็น «นำเข้าแล้ว» */
var SHEET_FORM = "ข้อมูลสมาชิกกรอกเอง";
var FORM_COLS = [["cid","เลขบัตรประชาชน"],["dob","วันเกิด"],["pos","ตำแหน่ง"],["svc","อายุราชการ (ปี)"],["sal","เงินเดือน"],
  ["addr","ที่อยู่ตามทะเบียนบ้าน"],["addr2","ที่อยู่ปัจจุบัน"],["tel","โทรศัพท์"],["line","LINE ID"],["email","อีเมล"],
  ["bank","ธนาคาร"],["bno","เลขที่บัญชี"],["bname","ชื่อบัญชี"],
  ["ben.name","ผู้รับผลประโยชน์"],["ben.rel","ความสัมพันธ์"],["ben.cid","เลขบัตรผู้รับผลประโยชน์"],["ben.tel","โทรผู้รับผลประโยชน์"],
  ["ec.name","ผู้ติดต่อฉุกเฉิน"],["ec.tel","โทรผู้ติดต่อฉุกเฉิน"],["note","หมายเหตุ"]];
var FORM_FIX = 4, FORM_ST = FORM_FIX + FORM_COLS.length;      // คอลัมน์: รหัส · เวลา · เลขสมาชิก · ชื่อ · (ข้อมูล…) · สถานะ · ผู้ส่ง · เวลานำเข้า

function formPage_(){
  var TITLE = "แบบฟอร์มข้อมูลสมาชิก กบข.นข.";
  try{
    var r = UrlFetchApp.fetch(PAGES_URL + "member-form.html?t=" + Date.now(), {muteHttpExceptions:true, followRedirects:true});
    var t = r.getResponseCode() === 200 ? r.getContentText("UTF-8") : "";
    if(t.indexOf("google.script") >= 0)
      return HtmlService.createHtmlOutput(t).setTitle(TITLE).addMetaTag("viewport", "width=device-width, initial-scale=1");
  }catch(err){}
  try{
    return HtmlService.createHtmlOutputFromFile("member-form").setTitle(TITLE).addMetaTag("viewport", "width=device-width, initial-scale=1");
  }catch(err){
    return HtmlService.createHtmlOutput('<meta charset="utf-8"><p style="font-family:sans-serif;padding:20px">เปิดแบบฟอร์มไม่ได้ในขณะนี้ ลองใหม่อีกครั้งภายหลัง หรือแจ้งเหรัญญิกกลุ่ม</p>').setTitle(TITLE);
  }
}

function formSheet_(create){
  var sh = ss_().getSheetByName(SHEET_FORM);
  if(!sh && create){
    sh = ss_().insertSheet(SHEET_FORM);
    var head = ["รหัส","เวลาที่ส่ง","เลขสมาชิก","ชื่อ"].concat(FORM_COLS.map(function(c){ return c[1]; })).concat(["สถานะ","ผู้ส่ง (อีเมลระบบ)","เวลานำเข้า"]);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold").setBackground("#EAF1FB");
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat("@");          // เก็บเป็นข้อความ — เลขศูนย์นำหน้าไม่หาย และไม่ถูกตีเป็นสูตร
  }
  return sh;
}

function formMembers_(){
  var cache = CacheService.getScriptCache(), hit = cache.get("formMembers");
  if(hit){ try{ return JSON.parse(hit); }catch(err){} }
  var nw = (readPacked_().nw || {}), out = (nw.people || []).filter(function(x){ return x && !x.out && x.no; })
    .map(function(x){ return {no:String(x.no), name:String(x.name || "")}; })
    .sort(function(a, b){ return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
  try{ cache.put("formMembers", JSON.stringify(out), 60); }catch(err){}
  return out;
}

/* ฟังก์ชันสาธารณะ — แบบฟอร์มเรียกโดยไม่ต้องใช้รหัส ส่งออกเฉพาะเลขสมาชิก+ชื่อ */
/* ฟังก์ชันสาธารณะ — หน้าแรกเว็บไซต์ nk-care.online ใช้แสดงจำนวนสมาชิก · ส่งออกเฉพาะ «จำนวนคน» ไม่มีชื่อ เลขสมาชิก หรือยอดเงิน */
function siteStats(){
  var cache = CacheService.getScriptCache(), hit = cache.get("siteStats"); if(hit) return hit;
  var P = ((readPacked_().nw || {}).people || []).filter(function(x){ return x && !x.out && x.no; });
  var d = new Date(); d.setFullYear(d.getFullYear() - 1);
  var from = Utilities.formatDate(d, TZ, "yyyy-MM-dd");
  var out = JSON.stringify({ok:true, n:P.length, nw:P.filter(function(x){ return String(x.join || "") > from; }).length, at:Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd")});
  try{ cache.put("siteStats", out, 600); }catch(err){}
  return out;
}
function memberFormInfo(){ return JSON.stringify({members: formMembers_()}); }

function fClean_(v, max){ return String(v == null ? "" : v).replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 200); }
function fCidOK_(c){
  c = String(c || "").replace(/\D/g, ""); if(c.length !== 13) return false;
  var s = 0, i; for(i = 0; i < 12; i++) s += +c.charAt(i) * (13 - i);
  return (11 - s % 11) % 10 === +c.charAt(12);
}

function memberSubmit(payload){
  var o = (typeof payload === "string") ? JSON.parse(payload) : payload;
  if(!o || typeof o !== "object") throw new Error("ข้อมูลที่ส่งมาไม่ถูกรูปแบบ");
  var isNew = o.isNew === true, refTxt = "", no, who;
  if(isNew){                                                     // ผู้สมัครสมาชิกใหม่ — ยังไม่มีเลขสมาชิก เก็บเป็น «ใหม่» + ชื่อที่พิมพ์เอง
    var pre = fClean_(o.pre, 12), nm = fClean_(o.newName, 80);
    no = "ใหม่"; who = {no:no, name:nm ? (pre ? pre + " " : "") + nm : "(ไม่ระบุชื่อ)"};          // สมัครใหม่: ขอแค่เลขบัตร 13 หลัก ชื่อไม่บังคับ
    var rf = fClean_(o.ref, 20);
    if(rf){ var rm = formMembers_().filter(function(m){ return m.no === rf; })[0]; if(!rm) throw new Error("ไม่พบผู้แนะนำเลขที่นี้ — เลือกใหม่อีกครั้ง"); refTxt = rm.no + " " + rm.name; }
  } else {
    no = fClean_(o.no, 20); who = formMembers_().filter(function(m){ return m.no === no; })[0];
    if(!who) throw new Error("ไม่พบสมาชิกเลขที่นี้ — เลือกชื่อใหม่อีกครั้ง");
  }
  var v = {};
  FORM_COLS.forEach(function(c){ v[c[0]] = fClean_(o[c[0]], (c[0] === "addr" || c[0] === "addr2") ? 400 : 120); });
  if(isNew){
    v.cid = v.cid.replace(/\D/g, ""); if(v.cid.length !== 13) throw new Error("กรอกเลขบัตรประชาชนให้ครบ 13 หลัก");
    if(v["ben.cid"]) v["ben.cid"] = v["ben.cid"].replace(/\D/g, "").slice(0, 13);
  } else {
    if(!fCidOK_(v.cid)) throw new Error("เลขบัตรประชาชนไม่ถูกต้อง");
    v.cid = v.cid.replace(/\D/g, "");
    if(v["ben.cid"]){ if(!fCidOK_(v["ben.cid"])) throw new Error("เลขบัตรผู้รับผลประโยชน์ไม่ถูกต้อง"); v["ben.cid"] = v["ben.cid"].replace(/\D/g, ""); }
  }
  if(v.dob && !/^\d{4}-\d{2}-\d{2}$/.test(v.dob)) v.dob = "";
  ["svc", "sal"].forEach(function(k){ if(v[k] !== "" && !(isFinite(+v[k]) && +v[k] >= 0)) v[k] = ""; });
  ["tel", "ben.tel", "ec.tel"].forEach(function(k){ v[k] = v[k].replace(/[^0-9+\-() ]/g, ""); });
  v.bno = v.bno.replace(/[^0-9\-]/g, "");
  if(isNew) v.note = "[ผู้สมัครใหม่" + (refTxt ? " · ผู้แนะนำ " + refTxt : " · ไม่มีผู้แนะนำ") + "]" + (v.note ? " " + v.note : "");
  var lock = LockService.getScriptLock();
  if(!lock.tryLock(20000)) throw new Error("ระบบกำลังรับข้อมูลคนอื่นอยู่ กดส่งอีกครั้ง");
  try{
    var sh = formSheet_(true), last = sh.getLastRow(), n = 0, today = now_().slice(0, 10);
    if(last > 1){ sh.getRange(2, 2, last - 1, 4).getValues().forEach(function(r){ if(String(r[1]) === no && String(r[0]).slice(0, 10) === today && (!isNew || String(r[3]) === v.cid)) n++; }); }
    if(n >= 10) throw new Error("ส่งข้อมูลซ้ำหลายครั้งในวันนี้แล้ว ถ้าต้องการแก้ไขอีก แจ้งเหรัญญิกกลุ่ม");
    var id = Utilities.getUuid().slice(0, 8), em = "";
    try{ em = Session.getActiveUser().getEmail() || ""; }catch(err){}
    var row = [id, now_(), no, who.name].concat(FORM_COLS.map(function(c){ return v[c[0]]; })).concat(["รอตรวจ", em, ""]);
    sh.getRange(last + 1, 1, 1, row.length).setValues([row]);
    SpreadsheetApp.flush();
    return JSON.stringify({ok:true, id:id});
  } finally { lock.releaseLock(); }
}

/* ฝั่งเหรัญญิก (ต้องมีรหัสเชื่อมต่อ) */
function memberInbox_(){
  var sh = formSheet_(false); if(!sh || sh.getLastRow() < 2) return {list:[]};
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, FORM_ST + 3).getValues(), list = [];
  vals.forEach(function(r){
    if(String(r[FORM_ST]) !== "รอตรวจ") return;
    var f = {}; FORM_COLS.forEach(function(c, i){ f[c[0]] = String(r[FORM_FIX + i] == null ? "" : r[FORM_FIX + i]); });
    list.push({id:String(r[0]), ts:String(r[1]), no:String(r[2]), name:String(r[3]), by:String(r[FORM_ST + 1] || ""), f:f});
  });
  return {list:list};
}
function memberMark_(payload){
  var o = (typeof payload === "string") ? JSON.parse(payload) : payload, ids = (o && o.ids) || [], st = (o && o.status === "ข้าม") ? "ข้าม" : "นำเข้าแล้ว";
  var sh = formSheet_(false); if(!sh || sh.getLastRow() < 2) return {ok:true, n:0};
  var lock = LockService.getScriptLock(); if(!lock.tryLock(20000)) throw new Error("ระบบกำลังรับข้อมูลอยู่ ลองใหม่อีกครั้ง");
  try{
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues(), n = 0;
    vals.forEach(function(r, i){ if(ids.indexOf(String(r[0])) >= 0){ sh.getRange(i + 2, FORM_ST + 1).setValue(st); sh.getRange(i + 2, FORM_ST + 3).setValue(now_()); n++; } });
    return {ok:true, n:n};
  } finally { lock.releaseLock(); }
}

/* ============ ผู้สนใจสมัครสมาชิกจากเว็บไซต์ nk-care.online ============
   • ฟอร์มสั้น ๆ บนเว็บไซต์ (ชื่อ · โทรศัพท์ · LINE) ส่งเข้ามาที่ doPost action "apply" — ไม่ต้องใช้รหัส
   • เขียนได้เฉพาะชีท «ผู้สมัครออนไลน์» (เพิ่มแถวเท่านั้น) ไม่แตะข้อมูลหลัก · กันสแปม: ช่องล่อบอท จำกัดจำนวนต่อวัน กันเบอร์ซ้ำ
   • ฝั่งเหรัญญิกเปิดดูในโปรแกรม แท็บ «สมัครสมาชิก» (ต้องมีรหัสเชื่อมต่อ) แล้วกด «ใช้ข้อมูลนี้» เพื่อกรอกใบสมัครต่อ */
var SHEET_APPLY = "ผู้สมัครออนไลน์";
var APPLY_HEAD = ["รหัส","เวลาที่ส่ง","คำนำหน้า","ชื่อ–สกุล","โทรศัพท์","LINE ID","ข้อความถึงกรรมการ","สถานะ","เวลาจัดการ"];
var APPLY_ST = 8, APPLY_DAY_MAX = 40;
var APPLY_PRE = ["นาย", "นาง", "นางสาว", "ว่าที่ ร.ต.", "อื่น ๆ"];

function applySheet_(create){
  var sh = ss_().getSheetByName(SHEET_APPLY);
  if(!sh && create){
    sh = ss_().insertSheet(SHEET_APPLY);
    sh.getRange(1, 1, 1, APPLY_HEAD.length).setValues([APPLY_HEAD]).setFontWeight("bold").setBackground("#EAF1FB");
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), APPLY_HEAD.length).setNumberFormat("@");     // เก็บเป็นข้อความ — เลขศูนย์นำหน้าไม่หาย และไม่ถูกตีเป็นสูตร
  }
  return sh;
}

function applySubmit_(o){
  if(!o || typeof o !== "object") return {error:"ข้อมูลที่ส่งมาไม่ถูกรูปแบบ"};
  if(fClean_(o.website, 40)) return {ok:true};                       // ช่องล่อบอท: คนจริงมองไม่เห็นจึงไม่กรอก — ตอบว่าสำเร็จแต่ไม่บันทึก
  var pre = fClean_(o.pre, 20), name = fClean_(o.name, 100), line = fClean_(o.line, 60), note = fClean_(o.note, 300);
  var tel = fClean_(o.tel, 30).replace(/[^0-9+\-() ]/g, ""), dg = tel.replace(/\D/g, "");
  if(APPLY_PRE.indexOf(pre) < 0) pre = "";
  if(name.length < 4 || name.indexOf(" ") < 0) return {error:"กรอกชื่อและนามสกุล (เว้นวรรคระหว่างชื่อกับนามสกุล)"};
  if(dg.length < 9 || dg.length > 12) return {error:"กรอกเบอร์โทรศัพท์ให้ถูกต้อง"};
  if(o.ok !== true) return {error:"ติ๊กยินยอมให้ติดต่อกลับก่อนส่ง"};
  var lock = LockService.getScriptLock();
  if(!lock.tryLock(20000)) return {error:"ระบบกำลังรับข้อมูลคนอื่นอยู่ กดส่งอีกครั้ง"};
  try{
    var sh = applySheet_(true), last = sh.getLastRow(), today = now_().slice(0, 10), nDay = 0, dup = false;
    if(last > 1){
      sh.getRange(2, 1, last - 1, APPLY_ST).getValues().forEach(function(r){
        if(String(r[1]).slice(0, 10) === today) nDay++;
        if(String(r[4]).replace(/\D/g, "") === dg && String(r[APPLY_ST - 1]) === "รอติดต่อ") dup = true;
      });
    }
    if(dup) return {ok:true, dup:true};                              // เบอร์นี้ส่งมาแล้วและยังรอติดต่อ — ไม่เพิ่มแถวซ้ำ
    if(nDay >= APPLY_DAY_MAX) return {error:"วันนี้มีผู้ส่งข้อมูลจำนวนมาก ลองใหม่พรุ่งนี้ หรือติดต่อกรรมการฝ่ายการเงินโดยตรง"};
    var id = Utilities.getUuid().slice(0, 8);
    sh.getRange(last + 1, 1, 1, APPLY_HEAD.length).setValues([[id, now_(), pre, name, tel, line, note, "รอติดต่อ", ""]]);
    SpreadsheetApp.flush();
    return {ok:true, id:id};
  } finally { lock.releaseLock(); }
}

/* ฝั่งเหรัญญิก (ต้องมีรหัสเชื่อมต่อ) — แสดงที่ยังไม่นำเข้า/ไม่ข้าม */
function applyInbox_(){
  var sh = applySheet_(false); if(!sh || sh.getLastRow() < 2) return {list:[]};
  var list = [];
  sh.getRange(2, 1, sh.getLastRow() - 1, APPLY_HEAD.length).getValues().forEach(function(r){
    var st = String(r[APPLY_ST - 1]); if(st !== "รอติดต่อ" && st !== "ติดต่อแล้ว") return;
    list.push({id:String(r[0]), ts:String(r[1]), pre:String(r[2]), name:String(r[3]), tel:String(r[4]), line:String(r[5]), note:String(r[6]), st:st});
  });
  return {list:list};
}
function applyMark_(payload){
  var o = (typeof payload === "string") ? JSON.parse(payload) : payload, ids = (o && o.ids) || [];
  var st = (o && (o.status === "ติดต่อแล้ว" || o.status === "ข้าม")) ? o.status : "นำเข้าแล้ว";
  var sh = applySheet_(false); if(!sh || sh.getLastRow() < 2) return {ok:true, n:0};
  var lock = LockService.getScriptLock(); if(!lock.tryLock(20000)) throw new Error("ระบบกำลังรับข้อมูลอยู่ ลองใหม่อีกครั้ง");
  try{
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues(), n = 0;
    vals.forEach(function(r, i){ if(ids.indexOf(String(r[0])) >= 0){ sh.getRange(i + 2, APPLY_ST, 1, 2).setValues([[st, now_()]]); n++; } });
    return {ok:true, n:n};
  } finally { lock.releaseLock(); }
}

/* ============ พอร์ทัลสมาชิก — ให้สมาชิกดูใบเสร็จรายเดือน · ปันผล · สถานะ กบข.นข. ของตัวเอง ============
   • หน้าเว็บ member-portal.html ไม่มีข้อมูลใครอยู่ในตัว  ต้องกรอก «รหัสสมาชิก + รหัสเข้า 6 หลัก» ถึงจะได้ข้อมูล «ของคนนั้นคนเดียว»
   • เหรัญญิกกด «ส่งข้อมูลให้สมาชิก» ในโปรแกรม → ข้อมูลรายคนถูกเก็บในชีทซ่อน _พอร์ทัลสมาชิก (แยกจากข้อมูลหลักของโปรแกรม)
   • รหัสเข้าเก็บแบบแฮชพร้อมเกลือ (ย้อนดูไม่ได้)  ใส่ผิด 5 ครั้งล็อก 15 นาที
   • ทางเข้าของสมาชิกมีแค่ฟังก์ชัน portalLogin  — ไม่มีทางไปแตะข้อมูลหลักหรือคำสั่งของเหรัญญิก (ซึ่งต้องใช้ REMOTE_TOKEN) */
var SHEET_PTL = "_พอร์ทัลสมาชิก";
var PTL_FIX = 8, PTL_CH = 4, PTL_MAXFAIL = 5, PTL_LOCKMIN = 15;   // คอลัมน์: เลขสมาชิก · เกลือ · แฮชรหัส · ผิดติดกัน · ล็อกถึง · ออกรหัสเมื่อ · ส่งข้อมูลเมื่อ · เข้าล่าสุด · ข้อมูล×4 ท่อน

function portalPage_(){
  var TITLE = "กบข.นข. — ตรวจสอบยอดของสมาชิก";
  try{
    var r = UrlFetchApp.fetch(PAGES_URL + "member-portal.html?t=" + Date.now(), {muteHttpExceptions:true, followRedirects:true});
    var t = r.getResponseCode() === 200 ? r.getContentText("UTF-8") : "";
    if(t.indexOf("google.script") >= 0)
      return HtmlService.createHtmlOutput(t).setTitle(TITLE).addMetaTag("viewport", "width=device-width, initial-scale=1");
  }catch(err){}
  try{
    return HtmlService.createHtmlOutputFromFile("member-portal").setTitle(TITLE).addMetaTag("viewport", "width=device-width, initial-scale=1");
  }catch(err){
    return HtmlService.createHtmlOutput('<meta charset="utf-8"><p style="font-family:sans-serif;padding:20px">เปิดหน้านี้ไม่ได้ในขณะนี้ ลองใหม่อีกครั้งภายหลัง</p>').setTitle(TITLE);
  }
}

function ptlSheet_(create){
  var sh = ss_().getSheetByName(SHEET_PTL);
  if(!sh && create){
    sh = ss_().insertSheet(SHEET_PTL);
    sh.getRange(1, 1, 1, PTL_FIX).setValues([["เลขสมาชิก", "เกลือ", "แฮชรหัส", "ผิดติดกัน", "ล็อกถึง(ms)", "ออกรหัสเมื่อ", "ส่งข้อมูลเมื่อ", "เข้าล่าสุด"]]).setFontWeight("bold");
    sh.getRange("A1").setNote("ข้อมูลที่ให้สมาชิกดูผ่านพอร์ทัล — อย่าแก้ด้วยมือ ห้ามลบ (ลบแล้วต้องออกรหัสใหม่ทุกคน)");
    sh.getRange(1, 1, sh.getMaxRows(), PTL_FIX + PTL_CH).setNumberFormat("@");
    sh.setFrozenRows(1); sh.hideSheet();
  }
  return sh;
}
function ptlHash_(salt, no, pin){
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + "|" + no + "|" + pin, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(raw);
}
function ptlRows_(sh){        // { เลขสมาชิก: เลขแถว }
  var map = {}, n = sh.getLastRow(); if(n < 2) return map;
  sh.getRange(2, 1, n - 1, 1).getValues().forEach(function(r, i){ map[String(r[0])] = i + 2; });
  return map;
}
function ptlRowFor_(sh, map, no){
  if(map[no]) return map[no];
  var r = sh.getLastRow() + 1; sh.getRange(r, 1).setValue(no); map[no] = r; return r;
}

function portalStatus_(){
  var sh = ptlSheet_(false); if(!sh || sh.getLastRow() < 2) return {rows:[], group:false};
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, PTL_FIX + PTL_CH).getValues(), now = new Date().getTime(), rows = [], group = false;
  function cnt(t, k){ return t ? t.split(k).length - 1 : 0; }
  v.forEach(function(r){ var no = String(r[0]);
    if(no === "_group"){ group = true; return; }
    var d = r.slice(PTL_FIX).join("");
    rows.push({no:no, has:!!r[2], pinAt:String(r[5] || ""), pub:String(r[6] || ""), last:String(r[7] || ""), fails:+r[3] || 0, lock:(+r[4] || 0) > now,
      kb:Math.round(d.length / 1000), fmt:d.indexOf('"fmt":2') >= 0 ? 2 : (d ? 1 : 0), rcN:cnt(d, '"full":'), dvN:cnt(d, '"lbl":')}); });
  return {rows:rows, group:group};
}

function portalSetPins_(payload){
  var o = (typeof payload === "string") ? JSON.parse(payload) : payload, list = (o && o.pins) || [];
  var lock = LockService.getScriptLock(); if(!lock.tryLock(20000)) throw new Error("ระบบกำลังทำงานอยู่ ลองใหม่อีกครั้ง");
  try{
    var sh = ptlSheet_(true), map = ptlRows_(sh), n = 0, t = now_();
    list.forEach(function(q){
      var no = fClean_(q.no, 20), pin = String(q.pin || "");
      if(!no || no === "_group" || !/^\d{6}$/.test(pin)) return;
      var r = ptlRowFor_(sh, map, no), salt = Utilities.getUuid();
      sh.getRange(r, 2, 1, 5).setValues([[salt, ptlHash_(salt, no, pin), 0, "", t]]); n++;
    });
    SpreadsheetApp.flush(); return {ok:true, n:n};
  } finally { lock.releaseLock(); }
}
function portalRevoke_(payload){
  var o = (typeof payload === "string") ? JSON.parse(payload) : payload, no = fClean_(o && o.no, 20);
  var sh = ptlSheet_(false); if(!sh) return {ok:true, n:0};
  var map = ptlRows_(sh), r = map[no]; if(!r) return {ok:true, n:0};
  sh.getRange(r, 2, 1, 5).setValues([["", "", 0, "", ""]]); return {ok:true, n:1};
}
function portalPublish_(payload){
  var o = (typeof payload === "string") ? JSON.parse(payload) : payload, list = (o && o.members) || [], big = [];
  var lock = LockService.getScriptLock(); if(!lock.tryLock(30000)) throw new Error("ระบบกำลังทำงานอยู่ ลองใหม่อีกครั้ง");
  try{
    var sh = ptlSheet_(true), map = ptlRows_(sh), t = now_(), n = 0;
    function put(no, json, isGroup){
      json = String(json || ""); if(json.length > CHUNK * PTL_CH){ big.push(no); return; }
      var r = ptlRowFor_(sh, map, no), cells = [];
      for(var i = 0; i < PTL_CH; i++) cells.push(json.substr(i * CHUNK, CHUNK));
      sh.getRange(r, 7).setValue(t); sh.getRange(r, PTL_FIX + 1, 1, PTL_CH).setValues([cells]); n++;
    }
    list.forEach(function(m){ var no = fClean_(m.no, 20); if(no && no !== "_group") put(no, m.json); });
    if(o.group) put("_group", o.group, true);
    SpreadsheetApp.flush();
    var res = {ok:true, n:n, big:big, at:t};
    lock.releaseLock(); lock = null;
    res.push = pushNotify_(list);              // เด้งเตือนมือถือเฉพาะคนที่มีของใหม่ (ล้มเหลวไม่กระทบการส่งข้อมูล)
    return res;
  } finally { if(lock) lock.releaseLock(); }
}

/* ตรวจรหัสเข้าของสมาชิก (ใช้ทั้งตอนเข้าดูข้อมูลและตอนส่งคำขอกู้) · ผ่าน = คืนค่าว่าง */
function ptlCheck_(sh, r, row, no, pin){
  var BAD = "รหัสสมาชิกหรือรหัสเข้าไม่ถูกต้อง", now = new Date().getTime();
  if(!row[2]){ Utilities.sleep(900); return BAD; }
  if((+row[4] || 0) > now) return "ใส่รหัสผิดหลายครั้ง ระบบล็อกชั่วคราว ลองใหม่อีกครั้งในอีก " + Math.ceil(((+row[4]) - now) / 60000) + " นาที";
  if(ptlHash_(String(row[1]), no, pin) !== String(row[2])){
    var f = (+row[3] || 0) + 1, lk = "";
    if(f >= PTL_MAXFAIL){ lk = now + PTL_LOCKMIN * 60000; f = 0; }
    sh.getRange(r, 4, 1, 2).setValues([[f, lk]]); Utilities.sleep(900);
    return lk ? "ใส่รหัสผิดหลายครั้ง ระบบล็อก " + PTL_LOCKMIN + " นาที" : BAD;
  }
  sh.getRange(r, 4, 1, 2).setValues([[0, ""]]);
  return "";
}

/* ============ ประกาศถึงสมาชิก (รูปภาพ) + การกดรับทราบ ============
   • เหรัญญิกเลือกรูปในโปรแกรม → เก็บในชีทซ่อน «_ประกาศสมาชิก» (ไม่ขึ้นเว็บสาธารณะ) → สมาชิกเห็นหลังเข้าสู่ระบบเท่านั้น
   • สมาชิกกด «รับทราบ» → จดลงชีท «รับทราบประกาศ» คนละ 1 แถวต่อประกาศ */
var SHEET_NEWS = "_ประกาศสมาชิก", SHEET_ACK = "รับทราบประกาศ", NEWS_MAX = 900000;

function newsSheet_(create){
  var sh = ss_().getSheetByName(SHEET_NEWS);
  if(!sh && create){ sh = ss_().insertSheet(SHEET_NEWS); sh.hideSheet(); }
  return sh;
}
function newsMeta_(){
  var sh = newsSheet_(false); if(!sh || sh.getLastRow() < 2) return null;
  var h = sh.getRange(1, 1, 1, 3).getValues()[0];
  return h[0] ? {id:String(h[0]), title:String(h[1]).trim(), at:String(h[2])} : null;
}
function newsImg_(){          // ท่อนรูปขึ้นต้นด้วย | กันชีตอ่านเป็นสูตร
  var sh = newsSheet_(false);
  return sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function(r){ return String(r[0]).slice(1); }).join("");
}
function ackSheet_(create){
  var sh = ss_().getSheetByName(SHEET_ACK);
  if(!sh && create){
    sh = ss_().insertSheet(SHEET_ACK);
    sh.getRange(1, 1, sh.getMaxRows(), 5).setNumberFormat("@");
    sh.getRange(1, 1, 1, 5).setValues([["เวลาที่กดรับทราบ", "เลขสมาชิก", "ชื่อ", "รหัสประกาศ", "หัวข้อ"]]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}
function ackList_(id){
  var sh = ackSheet_(false); if(!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues()
    .filter(function(r){ return String(r[3]) === String(id); })
    .map(function(r){ return {ts:String(r[0]), no:String(r[1]), name:String(r[2])}; });
}
/* เลขสมาชิกเทียบแบบตัวเลขด้วย กันกรณีชีทแปลง 001 เป็น 1 */
function ackNoEq_(a, b){ a = String(a); b = String(b); return a === b || (/^\d+$/.test(a) && /^\d+$/.test(b) && Number(a) === Number(b)); }
function ackOf_(id, no){
  var hit = ackList_(id).filter(function(a){ return ackNoEq_(a.no, no); })[0];
  return hit ? hit.ts : "";
}

/* ฝั่งเหรัญญิก */
function newsSet_(payload){
  var o = (typeof payload === "string") ? JSON.parse(payload) : payload;
  var img = String((o && o.img) || ""), title = fClean_(o && o.title, 120);
  if(!title) throw new Error("กรุณาใส่หัวข้อประกาศ");
  if(!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+\/=]+$/.test(img)) throw new Error("ไฟล์รูปไม่ถูกต้อง");
  if(img.length > NEWS_MAX) throw new Error("รูปใหญ่เกินไป");
  if(/^[=+\-@]/.test(title)) title = " " + title;
  var lock = LockService.getScriptLock(); if(!lock.tryLock(30000)) throw new Error("ระบบกำลังทำงานอยู่ ลองใหม่อีกครั้ง");
  try{
    var sh = newsSheet_(true), rows = [], i;
    sh.clearContents();
    sh.getRange(1, 1, sh.getMaxRows(), 3).setNumberFormat("@");
    sh.getRange(1, 1, 1, 3).setValues([["N" + new Date().getTime(), title, now_()]]);
    for(i = 0; i < img.length; i += CHUNK) rows.push(["|" + img.substr(i, CHUNK)]);
    sh.getRange(2, 1, rows.length, 1).setValues(rows);
    SpreadsheetApp.flush();
    return {ok:true, news:newsMeta_()};
  } finally { lock.releaseLock(); }
}
function newsAdmin_(){
  var m = newsMeta_(); if(!m) return {ok:true, news:null, acks:[]};
  var acks = ackList_(m.id); m.img = newsImg_();
  return {ok:true, news:m, acks:acks};
}
function newsRemove_(){
  var sh = newsSheet_(false); if(sh) sh.clearContents();
  return {ok:true};
}

/* ฝั่งสมาชิก — ต้องมีรหัสเข้าของคนนั้น */
function newsMember_(no, pin, fn){
  no = fClean_(no, 20); pin = String(pin || "").replace(/\D/g, "");
  var psh = ptlSheet_(false);
  if(!psh || !no || no === "_group" || pin.length !== 6) return JSON.stringify({error:"ข้อมูลไม่ครบ ลองเข้าสู่ระบบใหม่"});
  var lock = LockService.getScriptLock(); if(!lock.tryLock(30000)) return JSON.stringify({error:"ระบบกำลังยุ่ง ลองใหม่อีกครั้ง"});
  try{
    var map = ptlRows_(psh), r = map[no]; if(!r) return JSON.stringify({error:"ไม่พบสมาชิก ลองเข้าสู่ระบบใหม่"});
    var bad = ptlCheck_(psh, r, psh.getRange(r, 1, 1, PTL_FIX).getValues()[0], no, pin); if(bad) return JSON.stringify({error:bad});
    var m = newsMeta_(); if(!m) return JSON.stringify({error:"ประกาศนี้ถูกถอนแล้ว"});
    return JSON.stringify(fn(no, m));
  } finally { lock.releaseLock(); }
}
/* ก่อนเข้าสู่ระบบ: ใครเปิดลิงก์สมาชิกได้ก็เห็นรูปนี้ — ห้ามส่งรูปที่มีชื่อหรือยอดรายคน */
function portalNewsOpen(){
  var m = newsMeta_(); if(m) m.img = newsImg_();
  return JSON.stringify({ok:true, news:m});
}
function portalNews(no, pin){
  return newsMember_(no, pin, function(no, m){ m.ack = ackOf_(m.id, no); m.img = newsImg_(); return {ok:true, news:m}; });
}
function portalAck(no, pin, id){
  return newsMember_(no, pin, function(no, m){
    if(m.id !== String(id)) return {error:"ประกาศถูกเปลี่ยนแล้ว ออกจากระบบแล้วเข้าใหม่"};
    var ts = ackOf_(m.id, no); if(ts) return {ok:true, at:ts};
    var me = formMembers_().filter(function(x){ return x.no === no; })[0];
    var sh = ackSheet_(true); ts = now_();
    var rg = sh.getRange(sh.getLastRow() + 1, 1, 1, 5); rg.setNumberFormat("@"); rg.setValues([[ts, no, me ? me.name : "", m.id, m.title]]);
    SpreadsheetApp.flush();
    return {ok:true, at:ts};
  });
}

/* ============ แจ้งเตือนมือถือ (Web Push) ============
   • สมาชิกที่ติดตั้งแอปและกด «เปิดแจ้งเตือน» จะถูกจดไว้ในชีท «แจ้งเตือนมือถือ» (เก็บเฉพาะเลขสมาชิกกับที่อยู่ปลายทางของเครื่อง ไม่มีชื่อหรือรหัส)
   • เมื่อเหรัญญิกกดอนุมัติ/ส่งข้อมูลขึ้นแอป ระบบเทียบกับสิ่งที่สมาชิกคนนั้นเคยเห็น ถ้ามีประกาศ ข่าว ใบเสร็จ หรือปันผลใหม่ จะเด้งเตือนเฉพาะคนนั้น
   • ข้อความที่เด้งเป็นข้อความกลาง ๆ (ไม่ส่งตัวเลขหรือรายละเอียดผ่านบริการแจ้งเตือนของ Google/Apple) · แตะแล้วเปิดแอปอ่านรายละเอียด
   • ต้องมีกุญแจส่วนตัว VAPID_PRIV_DEFAULT (อยู่ในไฟล์ส่วนตัวที่วางใน Apps Script เท่านั้น ห้ามใส่ในไฟล์ที่ขึ้น GitHub) */
var SHEET_PUSH = "แจ้งเตือนมือถือ";
var VAPID_PUB = "BFZ14_-39IDHwnbya8aKv6JV24pgBxtgYk34vxT9RXmpoBy9EPIJhdHqGO3WH1zIlEonvUX08yCllgiAbmn1jMc";
var VAPID_PRIV_DEFAULT = "";
var PUSH_SUBJ = "https://nk-care.online";
var PUSH_MAXSEND = 80;
function vapidPriv_(){ return VAPID_PRIV_DEFAULT || prop_("VAPID_PRIV"); }
function pushReady_(){ return typeof BigInt !== "undefined" && !!vapidPriv_() && !!VAPID_PUB; }
function pushSheet_(create){
  var sh = ss_().getSheetByName(SHEET_PUSH);
  if(!sh && create){
    sh = ss_().insertSheet(SHEET_PUSH);
    sh.getRange(1, 1, sh.getMaxRows(), 6).setNumberFormat("@");
    sh.getRange(1, 1, 1, 6).setValues([["เวลาที่เปิดรับ", "เลขสมาชิก", "ปลายทางเครื่อง", "รายการที่เห็นแล้ว", "ส่งล่าสุด", "หมายเหตุ"]]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}
function pushOkHost_(u){ return /^https:\/\/([a-z0-9\-]+\.)*(googleapis\.com|mozilla\.com|push\.apple\.com|notify\.windows\.com)\//i.test(String(u || "")) && String(u).length < 700; }
/* รายการที่สมาชิกคนหนึ่ง "มี" ในแอป — ต้องตรงกับที่หน้าสมาชิกใช้นับตัวเลข */
function ptlKeys_(json){
  var o; try{ o = JSON.parse(json); }catch(err){ return []; }
  var k = [];
  (o.an || []).forEach(function(a){ if(a && a.k) k.push("an:" + a.k); });
  var nowMs = new Date().getTime();
  (o.nt || []).forEach(function(a){ if(a && a.id && !(a.from && a.from > nowMs)) k.push("nt:" + a.id); });       // ตั้งเวลาไว้ ยังไม่ถึง → ยังไม่เด้งมือถือ
  (o.pr || []).forEach(function(a){ if(a && a.id && !(a.from && a.from > nowMs)) k.push("pr:" + a.id); });
  (o.rc || []).forEach(function(a){ if(a && a.p) k.push("rc:" + a.p + (a.at ? "@" + a.at : "")); });
  (o.dv || []).forEach(function(a){ if(a && a.id) k.push("dv:" + a.id + (a.at ? "@" + a.at : "")); });
  return k;
}
function portalPushInfo(){ return JSON.stringify({ok:true, on:pushReady_(), key:VAPID_PUB}); }
function portalPushSub(no, pin, sub){
  no = fClean_(no, 20); pin = String(pin || "").replace(/\D/g, "");
  var o; try{ o = (typeof sub === "string") ? JSON.parse(sub) : sub; }catch(err){ o = null; }
  var ep = o && String(o.endpoint || "");
  var sh = ptlSheet_(false);
  if(!pushReady_()) return JSON.stringify({error:"ระบบแจ้งเตือนยังไม่เปิดใช้งาน"});
  if(!ep || !pushOkHost_(ep) || !sh || !no || no === "_group" || pin.length !== 6) return JSON.stringify({error:"ข้อมูลไม่ครบ ลองเข้าสู่ระบบใหม่"});
  var lock = LockService.getScriptLock(); if(!lock.tryLock(20000)) return JSON.stringify({error:"ระบบกำลังยุ่ง ลองใหม่อีกครั้ง"});
  try{
    var map = ptlRows_(sh), r = map[no]; if(!r) return JSON.stringify({error:"ไม่พบสมาชิก ลองเข้าสู่ระบบใหม่"});
    var row = sh.getRange(r, 1, 1, PTL_FIX + PTL_CH).getValues()[0];
    var bad = ptlCheck_(sh, r, row, no, pin); if(bad) return JSON.stringify({error:bad});
    var ps = pushSheet_(true), last = ps.getLastRow(), mine = [], hit = 0;
    if(last > 1){ var v = ps.getRange(2, 1, last - 1, 3).getValues(); for(var i = 0; i < v.length; i++){ if(String(v[i][1]) === no){ mine.push(i + 2); if(String(v[i][2]) === ep) hit = i + 2; } } }
    if(hit){ ps.getRange(hit, 1).setValue(now_()); return JSON.stringify({ok:true, n:mine.length}); }
    if(mine.length >= 5){ ps.deleteRow(mine[0]); }
    var keys = ptlKeys_(row.slice(PTL_FIX).join(""));          // เริ่มนับจาก ณ ตอนที่เปิดรับ — ของเก่าไม่เด้งซ้ำ
    var rg = ps.getRange(ps.getLastRow() + 1, 1, 1, 6); rg.setNumberFormat("@"); rg.setValues([[now_(), no, ep, JSON.stringify(keys), "", ""]]);
    SpreadsheetApp.flush();
    return JSON.stringify({ok:true, n:Math.min(5, mine.length + 1)});
  } finally { lock.releaseLock(); }
}
function portalPushOff(no, pin, endpoint){
  no = fClean_(no, 20); pin = String(pin || "").replace(/\D/g, ""); var ep = String(endpoint || "");
  var sh = ptlSheet_(false), ps = pushSheet_(false);
  if(!sh || !ps || !no || pin.length !== 6) return JSON.stringify({ok:true});
  var lock = LockService.getScriptLock(); if(!lock.tryLock(20000)) return JSON.stringify({error:"ระบบกำลังยุ่ง ลองใหม่อีกครั้ง"});
  try{
    var map = ptlRows_(sh), r = map[no]; if(!r) return JSON.stringify({ok:true});
    var bad = ptlCheck_(sh, r, sh.getRange(r, 1, 1, PTL_FIX).getValues()[0], no, pin); if(bad) return JSON.stringify({error:bad});
    var last = ps.getLastRow(); if(last > 1){ var v = ps.getRange(2, 1, last - 1, 3).getValues(); for(var i = v.length - 1; i >= 0; i--){ if(String(v[i][1]) === no && (!ep || String(v[i][2]) === ep)) ps.deleteRow(i + 2); } }
    return JSON.stringify({ok:true});
  } finally { lock.releaseLock(); }
}
/* --- ลายเซ็น VAPID (ES256 / P-256) เขียนเองด้วย BigInt เพราะ Apps Script ไม่มีฟังก์ชันเซ็นแบบ ECDSA --- */
var P256_ = null;
function p256_(){
  if(P256_) return P256_;
  var B = BigInt, Z = B(0), p = B("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff"),
      n = B("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551"),
      G = [B("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"), B("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")];
  function md(a, m){ var r = a % m; return r >= Z ? r : r + m; }
  function inv(a, m){ var t = Z, nt = B(1), r = m, nr = md(a, m); while(nr !== Z){ var q = r / nr, x = t - q * nt; t = nt; nt = x; x = r - q * nr; r = nr; nr = x; } return md(t, m); }
  function dbl(P){ if(!P || P[1] === Z) return null; var l = md((B(3) * P[0] * P[0] + p - B(3)) * inv(B(2) * P[1], p), p), x = md(l * l - B(2) * P[0], p); return [x, md(l * (P[0] - x) - P[1], p)]; }
  function add(P, Q){ if(!P) return Q; if(!Q) return P; if(P[0] === Q[0]){ return P[1] === Q[1] ? dbl(P) : null; } var l = md((Q[1] - P[1]) * inv(Q[0] - P[0], p), p), x = md(l * l - P[0] - Q[0], p); return [x, md(l * (P[0] - x) - P[1], p)]; }
  function mul(k, P){ var R = null, A = P; while(k > Z){ if(k % B(2) === B(1)) R = add(R, A); A = dbl(A); k = k / B(2); } return R; }
  P256_ = {B:B, Z:Z, n:n, G:G, md:md, inv:inv, mul:mul};
  return P256_;
}
function bytesBig_(b){ var B = BigInt, v = B(0); for(var i = 0; i < b.length; i++) v = v * B(256) + B(b[i] & 255); return v; }
function bigBytes_(v, len){ var B = BigInt, out = []; for(var i = 0; i < len; i++){ out.unshift(Number(v % B(256))); v = v / B(256); } return out; }
function b64u_(bytes){ return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ""); }
function b64uBytes_(s){ return Utilities.base64DecodeWebSafe(String(s) + "===".slice((String(s).length + 3) % 4)); }
function es256_(text, privB64u){
  var c = p256_(), d = bytesBig_(b64uBytes_(privB64u)), hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8), z = bytesBig_(hash);
  for(var tries = 0; tries < 8; tries++){
    var rnd = Utilities.computeHmacSha256Signature(Utilities.getUuid() + Utilities.getUuid() + String(z), b64uBytes_(privB64u));
    var k = c.md(bytesBig_(rnd), c.n); if(k === c.Z) continue;
    var R = c.mul(k, c.G), r = c.md(R[0], c.n); if(r === c.Z) continue;
    var s = c.md(c.inv(k, c.n) * (z + r * d), c.n); if(s === c.Z) continue;
    return bigBytes_(r, 32).concat(bigBytes_(s, 32));
  }
  throw new Error("เซ็นไม่สำเร็จ");
}
function vapidJwt_(aud){
  var h = b64u_(Utilities.newBlob('{"typ":"JWT","alg":"ES256"}').getBytes()),
      c = b64u_(Utilities.newBlob(JSON.stringify({aud:aud, exp:Math.floor(Date.now() / 1000) + 12 * 3600, sub:PUSH_SUBJ})).getBytes()),
      sig = es256_(h + "." + c, vapidPriv_());
  return h + "." + c + "." + b64u_(sig);
}
/* ส่งสัญญาณปลุกไปที่เครื่องหนึ่งเครื่อง (ไม่มีข้อความ) → รหัสตอบกลับ · 404/410 = เครื่องนั้นยกเลิกแล้ว */
function pushSend_(endpoint, jwts){
  var m = /^(https:\/\/[^\/]+)/.exec(endpoint); if(!m) return 400;
  var jwt = jwts[m[1]] || (jwts[m[1]] = vapidJwt_(m[1]));
  var res = UrlFetchApp.fetch(endpoint, {method:"post", muteHttpExceptions:true, payload:"", headers:{Authorization:"vapid t=" + jwt + ", k=" + VAPID_PUB, TTL:"86400", Urgency:"high"}});
  return res.getResponseCode();
}
/* หลังเหรัญญิกส่งข้อมูลขึ้นแอป: เทียบกับที่สมาชิกแต่ละคนเคยเห็น แล้วเด้งเตือนเฉพาะคนที่มีของใหม่ */
function pushNotify_(members){
  var out = {sent:0, fail:0};
  try{
    if(!pushReady_()) return out;
    var ps = pushSheet_(false); if(!ps || ps.getLastRow() < 2) return out;
    var by = {}; (members || []).forEach(function(m){ var no = fClean_(m.no, 20); if(no) by[no] = ptlKeys_(m.json); });
    var v = ps.getRange(2, 1, ps.getLastRow() - 1, 6).getValues(), jwts = {}, drop = [], now = now_();
    for(var i = 0; i < v.length && out.sent < PUSH_MAXSEND; i++){
      var no = String(v[i][1]), keys = by[no]; if(!keys) continue;
      var old; try{ old = JSON.parse(v[i][3] || "[]"); }catch(err){ old = []; }
      var fresh = keys.filter(function(k){ return old.indexOf(k) < 0; }); if(!fresh.length) continue;
      var code; try{ code = pushSend_(String(v[i][2]), jwts); }catch(err){ code = 0; }
      if(code === 404 || code === 410){ drop.push(i + 2); continue; }
      if(code >= 200 && code < 300){ out.sent++; ps.getRange(i + 2, 4, 1, 2).setValues([[JSON.stringify(keys), now]]); } else out.fail++;
    }
    drop.reverse().forEach(function(r){ ps.deleteRow(r); });
  }catch(err){ out.err = String((err && err.message) || err).slice(0, 120); }
  return out;
}
function pushStatus_(){
  var ps = pushSheet_(false), n = 0, who = {};
  if(ps && ps.getLastRow() > 1){ ps.getRange(2, 2, ps.getLastRow() - 1, 1).getValues().forEach(function(r){ n++; who[String(r[0])] = 1; }); }
  return {ok:true, on:pushReady_(), devices:n, members:Object.keys(who).length};
}
/* ส่งแจ้งเตือนด่วนถึงทุกเครื่องที่เปิดรับ (เหรัญญิกกดเอง) */
function pushBroadcast_(){
  if(!pushReady_()) throw new Error("ระบบแจ้งเตือนยังไม่เปิดใช้งาน — วางโค้ด Apps Script ฉบับใหม่ที่มีกุญแจแจ้งเตือน แล้ว Deploy เวอร์ชันใหม่");
  var ps = pushSheet_(false); if(!ps || ps.getLastRow() < 2) return {ok:true, sent:0, fail:0, removed:0};
  var v = ps.getRange(2, 1, ps.getLastRow() - 1, 6).getValues(), jwts = {}, drop = [], sent = 0, fail = 0, now = now_();
  for(var i = 0; i < v.length && sent < PUSH_MAXSEND; i++){
    var code; try{ code = pushSend_(String(v[i][2]), jwts); }catch(err){ code = 0; }
    if(code === 404 || code === 410) drop.push(i + 2);
    else if(code >= 200 && code < 300){ sent++; ps.getRange(i + 2, 5).setValue(now); } else fail++;
  }
  drop.reverse().forEach(function(r){ ps.deleteRow(r); });
  return {ok:true, sent:sent, fail:fail, removed:drop.length, more:v.length > PUSH_MAXSEND};
}
function pushStatus(payload, tok){ auth_(tok); return JSON.stringify(pushStatus_()); }
function pushBroadcast(payload, tok){ auth_(tok); return JSON.stringify(pushBroadcast_()); }

/* ============ รูปประชาสัมพันธ์ (โปสเตอร์) ============
   • เหรัญญิกอัปโหลดรูปจากโปรแกรม เก็บในชีท «_รูปประชาสัมพันธ์» ท่อนละไม่เกิน CHUNK ตัวอักษร (แถวละท่อน: รหัสรูป · ลำดับ · ข้อมูล)
   • ข้อมูลของสมาชิกแต่ละคนอ้างรูปด้วยรหัส srv:... เท่านั้น (ไม่ฝังรูปซ้ำทุกคน) · สมาชิกที่เข้าสู่ระบบแล้วจึงดึงรูปไปแสดง */
var SHEET_PRIMG = "_รูปประชาสัมพันธ์", PRIMG_MAX = 900000;
function prImgSheet_(create){
  var sh = ss_().getSheetByName(SHEET_PRIMG);
  if(!sh && create){
    sh = ss_().insertSheet(SHEET_PRIMG);
    sh.getRange(1, 1, sh.getMaxRows(), 3).setNumberFormat("@");
    sh.getRange(1, 1, 1, 3).setValues([["รหัสรูป", "ลำดับท่อน", "ข้อมูลรูป (ห้ามแก้)"]]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}
function prImgPut_(payload){
  var o = (typeof payload === "string") ? JSON.parse(payload) : payload;
  var id = String((o && o.id) || ""), img = String((o && o.img) || "");
  if(!/^[A-Za-z0-9]{3,24}$/.test(id)) throw new Error("รหัสรูปไม่ถูกต้อง");
  if(!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+\/=]+$/.test(img)) throw new Error("ไฟล์รูปไม่ถูกต้อง");
  if(img.length > PRIMG_MAX) throw new Error("รูปใหญ่เกินไป");
  var lock = LockService.getScriptLock(); if(!lock.tryLock(30000)) throw new Error("ระบบกำลังทำงานอยู่ ลองใหม่อีกครั้ง");
  try{
    var sh = prImgSheet_(true), last = sh.getLastRow(), i;
    if(last > 1){ var ids = sh.getRange(2, 1, last - 1, 1).getValues(); for(i = ids.length - 1; i >= 0; i--) if(String(ids[i][0]) === id) sh.deleteRow(i + 2); }
    var rows = [], k = 0; for(i = 0; i < img.length; i += CHUNK) rows.push([id, String(k++), "|" + img.substr(i, CHUNK)]);
    var rg = sh.getRange(sh.getLastRow() + 1, 1, rows.length, 3); rg.setNumberFormat("@"); rg.setValues(rows);
    SpreadsheetApp.flush();
    return {ok:true, id:id, n:rows.length};
  } finally { lock.releaseLock(); }
}
function prImgGet_(id){
  var sh = prImgSheet_(false); id = String(id || ""); if(!sh || sh.getLastRow() < 2 || !/^[A-Za-z0-9]{3,24}$/.test(id)) return "";
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues(), parts = [];
  v.forEach(function(r){ if(String(r[0]) === id) parts[+r[1]] = String(r[2]).slice(1); });
  return parts.join("");
}
function prImgPut(payload, tok){ auth_(tok); return JSON.stringify(prImgPut_(payload)); }
function portalPrImg(no, pin, id){
  no = fClean_(no, 20); pin = String(pin || "").replace(/\D/g, "");
  var sh = ptlSheet_(false); if(!sh || !no || no === "_group" || pin.length !== 6) return JSON.stringify({error:"ข้อมูลไม่ครบ ลองเข้าสู่ระบบใหม่"});
  var map = ptlRows_(sh), r = map[no]; if(!r) return JSON.stringify({error:"ไม่พบสมาชิก"});
  var bad = ptlCheck_(sh, r, sh.getRange(r, 1, 1, PTL_FIX).getValues()[0], no, pin); if(bad) return JSON.stringify({error:bad});
  return JSON.stringify({ok:true, img:prImgGet_(id)});
}

/* ============ คำขอกู้ออนไลน์จากหน้าสมาชิก ============
   • เป็นเพียงคำขอ — คณะกรรมการเป็นผู้อนุมัติ · เก็บในชีท «คำขอกู้ออนไลน์» และสำรองเป็นไฟล์ลง Google Drive
   • รหัสโฟลเดอร์ Drive อยู่ในไฟล์ส่วนตัวที่วางใน Apps Script เท่านั้น ห้ามใส่ในไฟล์ที่ขึ้น GitHub */
var LOAN_FOLDER_DEFAULT = "";
var SHEET_LOAN = "คำขอกู้ออนไลน์";
var LOAN_HEAD = ["รหัส","เวลาที่ส่ง","เลขสมาชิก","ชื่อ","ประเภทสินเชื่อ","ยอดขอกู้","เงินคงเหลือต่อเดือน","เลขผู้ค้ำ 1","ผู้ค้ำ 1","เลขผู้ค้ำ 2","ผู้ค้ำ 2","สถานะ","เวลาดำเนินการ","ไฟล์สำรอง","จำนวนงวด","เลขผู้ค้ำ 3","ผู้ค้ำ 3","เลขผู้ค้ำ 4","ผู้ค้ำ 4","หุ้นค้ำประกัน"];      // ช่องใหม่ต่อท้ายเท่านั้น
var LOAN_TYPE = {sam:"สินเชื่อสามัญ", dk:"สินเชื่อดูแลกัน"};
var LOAN_NEED = {sam:2, dk:1}, LOAN_TERMS = {sam:72, dk:36}, LOAN_GMAX = {sam:4, dk:2}, LOAN_CHK = 20;      // ผู้ค้ำขั้นต่ำ · งวดสูงสุด · ผู้ค้ำสูงสุด · จำนวนครั้งที่ให้ตรวจต่อคน

function loanSheet_(create){
  var sh = ss_().getSheetByName(SHEET_LOAN);
  if(!sh && create){
    sh = ss_().insertSheet(SHEET_LOAN);
    sh.getRange(1, 1, 1, LOAN_HEAD.length).setValues([LOAN_HEAD]).setFontWeight("bold").setBackground("#EAF1FB");
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), LOAN_HEAD.length).setNumberFormat("@");
  }
  if(sh && create && sh.getLastColumn() < LOAN_HEAD.length){          // ชีทเดิม 14 ช่อง → เติมหัวช่องใหม่ต่อท้าย
    if(sh.getMaxColumns() < LOAN_HEAD.length) sh.insertColumnsAfter(sh.getMaxColumns(), LOAN_HEAD.length - sh.getMaxColumns());
    sh.getRange(1, 1, 1, LOAN_HEAD.length).setValues([LOAN_HEAD]).setFontWeight("bold").setBackground("#EAF1FB");
    sh.getRange(1, 15, sh.getMaxRows(), LOAN_HEAD.length - 14).setNumberFormat("@");
  }
  return sh;
}
function loanRows_(){
  var sh = loanSheet_(false); if(!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(LOAN_HEAD.length, sh.getMaxColumns())).getValues().map(function(r, i){
    while(r.length < LOAN_HEAD.length) r.push("");
    return {row:i + 2, id:String(r[0]), ts:String(r[1]), no:String(r[2]), name:String(r[3]), type:String(r[4]), k:String(r[4]) === LOAN_TYPE.dk ? "dk" : "sam",
      amt:n_(r[5]), left:n_(r[6]), g1:String(r[7]), g1n:String(r[8]), g2:String(r[9]), g2n:String(r[10]), st:String(r[11]),
      n:n_(r[14]), g3:String(r[15]), g3n:String(r[16]), g4:String(r[17]), g4n:String(r[18]), cov:String(r[19])};
  });
}
function loanInfo_(no){
  var mine = loanRows_().filter(function(q){ return q.no === no; }), last = mine.length ? mine[mine.length - 1] : null;
  return {on:true, v:2, members:formMembers_().filter(function(m){ return m.no !== no; }),
    last:last ? {ts:last.ts, type:last.type, amt:last.amt, st:last.st} : null};
}
function loanFolder_(){
  var id = LOAN_FOLDER_DEFAULT || prop_("LOAN_FOLDER"), base = null;
  if(id){ try{ base = DriveApp.getFolderById(id); }catch(err){ base = null; } }
  if(!base) base = bkFolder_();
  var it = base.getFoldersByName(SHEET_LOAN);
  return it.hasNext() ? it.next() : base.createFolder(SHEET_LOAN);
}

/* เกณฑ์หุ้นค้ำประกัน: หุ้นผู้กู้ + หุ้นว่างของผู้ค้ำ (แบ่งรับเท่า ๆ กัน) ต้องครอบคลุมเงินกู้ — สูตรเดียวกับ nwCover ในโปรแกรมหลังบ้าน
   ข้อมูลหุ้น/หนี้มาจาก cov ที่โปรแกรมส่งมาตอนบันทึก ใช้ภายในเซิร์ฟเวอร์เท่านั้น ห้ามส่งตัวเลขของคนอื่นกลับไปให้สมาชิก */
function loanCov_(){
  var cache = CacheService.getScriptCache(), hit = cache.get("loanCov");
  if(hit){ try{ return JSON.parse(hit); }catch(err){} }
  var c = (readPacked_().cov || {}).m || null;
  if(c){ try{ cache.put("loanCov", JSON.stringify(c), 600); }catch(err){} }
  return c;
}
function loanCover_(m, no, k, amt, gs){          // คืน true / false / null (ยังไม่มีข้อมูลให้ตรวจ)
  if(!m || !m[no]) return null;
  var key = no + "|" + (k === "dk" ? "ดูแลกัน" : "สามัญ"), r2 = function(v){ return Math.round(v * 100) / 100; };
  var sum = function(l){ return (l || []).reduce(function(u, q){ return u + (q[0] === key ? 0 : n_(q[1])); }, 0); };
  var ng = Math.max(LOAN_NEED[k], gs.length), S0 = n_(m[no].s), part = r2(Math.max(0, amt - S0) / ng), tot = S0;
  gs.forEach(function(g){ var q = m[g]; if(q) tot += Math.min(part, r2(Math.max(0, n_(q.s) - n_(q.d) - sum(q.p) - sum(q.l)))); });
  return r2(tot) >= amt - (ng > 2 ? 0.05 : 0.005);
}
/* จำกัดจำนวนครั้งที่ตรวจ กันการไล่เดายอดหุ้นของคนอื่น */
function loanChkLeft_(no, max){
  var cache = CacheService.getScriptCache(), key = "loanChk" + max + "_" + no, n = (+cache.get(key) || 0) + 1;
  if(n > max) return false;
  cache.put(key, String(n), 21600); return true;
}
function loanPick_(o, k, no){          // ตรวจรายชื่อผู้ค้ำที่ส่งมา
  var all = formMembers_(), by = {}, seen = {}, out = [], need = LOAN_NEED[k], i;
  all.forEach(function(m){ by[m.no] = m; });
  for(i = 1; i <= LOAN_GMAX[k]; i++){
    var g = String(o["g" + i] || ""); if(!g) continue;
    if(!by[g] || g === no || seen[g]) return {error:"ผู้ค้ำต้องเป็นสมาชิก ไม่ใช่ผู้กู้ และไม่ซ้ำกัน"};
    seen[g] = 1; out.push(by[g]);
  }
  if(out.length < need) return {error:"เลือกผู้ค้ำประกันให้ครบ " + need + " คน"};
  return {me:by[no], gs:out};
}
function loanMore_(n, k){ return "หุ้นค้ำประกันยังไม่ครอบคลุมเงินกู้ " + (n < LOAN_GMAX[k] ? "กรุณาเพิ่มผู้ค้ำคนที่ " + (n + 1) + " หรือลดยอดกู้" : "กรุณาเปลี่ยนผู้ค้ำ หรือลดยอดกู้"); }

/* ตรวจก่อนส่ง — ตอบแค่ ครอบคลุม / ไม่ครอบคลุม */
function portalLoanCheck(no, pin, payload){
  no = fClean_(no, 20); pin = String(pin || "").replace(/\D/g, "");
  var o; try{ o = (typeof payload === "string") ? JSON.parse(payload) : payload; }catch(err){ o = null; }
  var sh = ptlSheet_(false);
  if(!o || !sh || !no || no === "_group" || pin.length !== 6) return JSON.stringify({error:"ข้อมูลไม่ครบ ลองเข้าสู่ระบบใหม่"});
  var map = ptlRows_(sh), r = map[no]; if(!r) return JSON.stringify({error:"ไม่พบสมาชิก ลองเข้าสู่ระบบใหม่"});
  var bad = ptlCheck_(sh, r, sh.getRange(r, 1, 1, PTL_FIX).getValues()[0], no, pin); if(bad) return JSON.stringify({error:bad});
  var k = o.type === "dk" ? "dk" : "sam", amt = Math.round(n_(o.amt)), w = loanPick_(o, k, no);
  if(amt < 1 || amt > 5000000) return JSON.stringify({error:"กรอกยอดเงินที่ขอกู้ให้ถูกต้อง"});
  if(w.error) return JSON.stringify({error:w.error});
  if(!loanChkLeft_(no, LOAN_CHK)) return JSON.stringify({ok:true, st:"lim"});
  var c = loanCover_(loanCov_(), no, k, amt, w.gs.map(function(g){ return g.no; }));
  return JSON.stringify({ok:true, st:c === null ? "na" : c ? "ok" : "no"});
}

/* ทางเข้าสาธารณะ — ต้องมีรหัสเข้าของสมาชิกคนนั้น */
function portalLoan(no, pin, payload){
  no = fClean_(no, 20); pin = String(pin || "").replace(/\D/g, "");
  var o; try{ o = (typeof payload === "string") ? JSON.parse(payload) : payload; }catch(err){ o = null; }
  var sh = ptlSheet_(false);
  if(!o || !sh || !no || no === "_group" || pin.length !== 6) return JSON.stringify({error:"ข้อมูลไม่ครบ ลองเข้าสู่ระบบใหม่"});
  var lock = LockService.getScriptLock(); if(!lock.tryLock(20000)) return JSON.stringify({error:"ระบบกำลังยุ่ง กดส่งอีกครั้ง"});
  try{
    var map = ptlRows_(sh), r = map[no]; if(!r) return JSON.stringify({error:"ไม่พบสมาชิก ลองเข้าสู่ระบบใหม่"});
    var bad = ptlCheck_(sh, r, sh.getRange(r, 1, 1, PTL_FIX).getValues()[0], no, pin); if(bad) return JSON.stringify({error:bad});
    var k = o.type === "dk" ? "dk" : "sam", amt = Math.round(n_(o.amt)), left = Math.round(n_(o.left)), N = Math.floor(n_(o.n));
    if(amt < 1 || amt > 5000000) return JSON.stringify({error:"กรอกยอดเงินที่ขอกู้ให้ถูกต้อง"});
    if(left < 1 || left > 1000000) return JSON.stringify({error:"กรอกเงินคงเหลือต่อเดือนให้ถูกต้อง"});
    if(N < 0 || N > LOAN_TERMS[k]) return JSON.stringify({error:"จำนวนงวดต้องไม่เกิน " + LOAN_TERMS[k] + " งวด"});
    var w = loanPick_(o, k, no); if(w.error) return JSON.stringify({error:w.error});
    var me = w.me, gs = w.gs; if(!me) return JSON.stringify({error:"ไม่พบชื่อของท่านในทะเบียนสมาชิก"});
    var rows = loanRows_(), ts = now_(), today = ts.slice(0, 10);
    if(rows.filter(function(q){ return q.no === no && q.ts.slice(0, 10) === today; }).length >= 5) return JSON.stringify({error:"วันนี้ส่งคำขอหลายครั้งแล้ว กรุณาติดต่อฝ่ายการเงิน"});
    if(!loanChkLeft_(no, 10)) return JSON.stringify({error:"ส่งหลายครั้งแล้ว กรุณารอสักครู่ หรือติดต่อฝ่ายการเงิน"});
    var cov = loanCover_(loanCov_(), no, k, amt, gs.map(function(g){ return g.no; }));
    if(cov === false) return JSON.stringify({error:loanMore_(gs.length, k), st:"no"});
    var ws = loanSheet_(true), id = Utilities.getUuid().slice(0, 8), url = "";
    rows.forEach(function(q){ if(q.no === no && q.k === k && q.st === "รอพิจารณา") ws.getRange(q.row, 12, 1, 2).setValues([["ส่งใหม่แทน", ts]]); });
    try{
      var text = ["คำขอกู้ออนไลน์ กบข.นข. (ยังไม่ใช่การอนุมัติ)", "รหัสคำขอ: " + id, "เวลาที่ส่ง: " + ts, "สมาชิก: " + no + " " + me.name, "ประเภท: " + LOAN_TYPE[k],
        "ยอดเงินที่ขอกู้: " + amt + " บาท", N ? "จำนวนงวดที่ขอผ่อน: " + N + " งวด" : "", "เงินคงเหลือต่อเดือนตามสลิป: " + left + " บาท"]
        .concat(gs.map(function(g, i){ return "ผู้ค้ำคนที่ " + (i + 1) + ": " + g.no + " " + g.name; })).concat([cov ? "หุ้นค้ำประกัน: ครอบคลุมเงินกู้" : ""]).filter(String).join("\n");
      url = loanFolder_().createFile("คำขอกู้_" + ts.slice(0, 16).replace(/[: ]/g, "-") + "_" + no + ".txt", text, MimeType.PLAIN_TEXT).getUrl();
    }catch(err){ url = "สำรองไม่สำเร็จ: " + err.message; }
    var rec = [id, ts, no, me.name, LOAN_TYPE[k], String(amt), String(left), gs[0].no, gs[0].name, gs[1] ? gs[1].no : "", gs[1] ? gs[1].name : "", "รอพิจารณา", "", url,
      N ? String(N) : "", gs[2] ? gs[2].no : "", gs[2] ? gs[2].name : "", gs[3] ? gs[3].no : "", gs[3] ? gs[3].name : "", cov ? "ครอบคลุม" : ""];
    ws.getRange(ws.getLastRow() + 1, 1, 1, rec.length).setValues([rec]);
    SpreadsheetApp.flush();
    return JSON.stringify({ok:true, last:{ts:ts, type:LOAN_TYPE[k], amt:amt, st:"รอพิจารณา"}});
  } finally { lock.releaseLock(); }
}

/* ============ แบบสำรวจประชุมสามัญ จากหน้าสมาชิก — ชีต «แบบสำรวจสมาชิก» + «สรุปสำรวจ» ============ */
var SHEET_SURVEY = "แบบสำรวจสมาชิก", SHEET_SURVEY_SUM = "สรุปสำรวจ";
var SURVEY_Q = [
  ["st", "สถานะ", ["ผู้ฝากอย่างเดียว", "ผู้กู้อย่างเดียว", "ผู้ฝากและเป็นผู้ค้ำ", "ผู้กู้และเป็นผู้ค้ำ"]],
  ["wd", "การถอนทุนคืน", ["ไม่ได้ขอถอนทุนคืน", "อยู่ระหว่างขอถอนทุนคืน"]],
  ["keep", "ยังขอถอนต่อหรือไม่", ["ยังคงขอถอนทุนคืน", "ขอยกเลิก อยู่เป็นสมาชิกต่อ", "ยังไม่ตัดสินใจ"]],
  ["wait", "สะสมระหว่างรอถอน", ["สะสมต่อจนถึงวันถอนทุน", "ไม่สะสมเพิ่ม"]],
  ["full", "หุ้นครบ 60,000", ["ครบ 60,000 บาทแล้ว", "ยังไม่ครบ", "ไม่แน่ใจ"]],
  ["more", "ฝากสะสมเพิ่ม", ["ต้องการฝากเพิ่ม", "ฝากเท่าเดิม", "ยังไม่ตัดสินใจ"]]];

function surveySheet_(){
  var sh = ss_().getSheetByName(SHEET_SURVEY);
  if(sh) return sh;
  var head = ["เวลาที่ส่ง","เลขสมาชิก","ชื่อ"].concat(SURVEY_Q.map(function(q){ return q[1]; })).concat(["เพิ่มเดือนละ (บาท)","ข้อเสนอแนะ"]);
  sh = ss_().insertSheet(SHEET_SURVEY);
  sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat("@");
  sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold").setBackground("#EAF1FB");
  sh.setFrozenRows(1);
  var sum = ss_().getSheetByName(SHEET_SURVEY_SUM) || ss_().insertSheet(SHEET_SURVEY_SUM);
  var rows = [["หัวข้อ","คำตอบ","จำนวน (คน)"], ["ผู้ตอบทั้งหมด", "", "=COUNTA('" + SHEET_SURVEY + "'!B2:B)"]];
  SURVEY_Q.forEach(function(q, i){
    var col = String.fromCharCode(68 + i);
    q[2].forEach(function(o){ rows.push([q[1], o, "=COUNTIF('" + SHEET_SURVEY + "'!" + col + "2:" + col + ",\"" + o + "\")"]); });
  });
  sum.clear();
  sum.getRange(1, 1, rows.length, 3).setValues(rows);
  sum.getRange(1, 1, 1, 3).setFontWeight("bold").setBackground("#EAF1FB");
  sum.setFrozenRows(1); sum.setColumnWidth(1, 200); sum.setColumnWidth(2, 260);
  return sh;
}

/* ทางเข้าสาธารณะ — ต้องมีรหัสเข้าของสมาชิกคนนั้น · ส่งซ้ำ = แก้คำตอบเดิม */
function portalSurvey(no, pin, payload){
  no = fClean_(no, 20); pin = String(pin || "").replace(/\D/g, "");
  var o; try{ o = (typeof payload === "string") ? JSON.parse(payload) : payload; }catch(err){ o = null; }
  var psh = ptlSheet_(false);
  if(!o || !psh || !no || no === "_group" || pin.length !== 6) return JSON.stringify({error:"ข้อมูลไม่ครบ ลองเข้าสู่ระบบใหม่"});
  var lock = LockService.getScriptLock(); if(!lock.tryLock(30000)) return JSON.stringify({error:"ระบบกำลังรับคำตอบคนอื่นอยู่ กดส่งอีกครั้ง"});
  try{
    var map = ptlRows_(psh), r = map[no]; if(!r) return JSON.stringify({error:"ไม่พบสมาชิก ลองเข้าสู่ระบบใหม่"});
    var bad = ptlCheck_(psh, r, psh.getRange(r, 1, 1, PTL_FIX).getValues()[0], no, pin); if(bad) return JSON.stringify({error:bad});
    return JSON.stringify(surveySave_(no, o));
  } finally { lock.releaseLock(); }
}

/* เขียนคำตอบลงชีต — ผู้เรียกต้องถือ lock แล้ว · ส่งซ้ำ = แก้คำตอบเดิมของสมาชิกคนนั้น */
function surveySave_(no, o){
  var me = formMembers_().filter(function(m){ return m.no === no; })[0];
  var safe = function(v){ return /^[=+\-@]/.test(v) ? " " + v : v; };
  var ans = SURVEY_Q.map(function(q){ return q[2].indexOf(o[q[0]]) >= 0 ? o[q[0]] : ""; });
  if(!ans[0] || !ans[1]) return {error:"กรุณาตอบคำถามให้ครบ"};
  var add = String(o.add || "").replace(/\D/g, "").slice(0, 7);
  var rec = [now_(), no, me ? me.name : ""].concat(ans).concat([add, safe(fClean_(o.note, 500))]);
  var sh = surveySheet_(), last = sh.getLastRow(), at = last + 1;
  if(last > 1){ sh.getRange(2, 2, last - 1, 1).getValues().forEach(function(v, i){ if(String(v[0]) === no) at = i + 2; }); }
  sh.getRange(at, 1, 1, rec.length).setValues([rec]);
  SpreadsheetApp.flush();
  return {ok:true};
}

/* ทางเข้าสาธารณะแบบไม่ใช้รหัสเข้า — เลือกชื่อสมาชิกจากรายชื่อแล้วตอบได้เลย (ใช้กับป๊อปอัปแบบสำรวจก่อนเข้าสู่ระบบ) */
function portalSurveyOpen(no, payload){
  no = fClean_(no, 20);
  var o; try{ o = (typeof payload === "string") ? JSON.parse(payload) : payload; }catch(err){ o = null; }
  var me = formMembers_().filter(function(m){ return m.no === no; })[0];
  if(!o || !me || no === "_group") return JSON.stringify({error:"ไม่พบสมาชิก เลือกชื่อใหม่อีกครั้ง"});
  var lock = LockService.getScriptLock(); if(!lock.tryLock(30000)) return JSON.stringify({error:"ระบบกำลังรับคำตอบคนอื่นอยู่ กดส่งอีกครั้ง"});
  try{ return JSON.stringify(surveySave_(no, o)); } finally { lock.releaseLock(); }
}

/* ฝั่งเหรัญญิก: อ่านคำตอบแบบสำรวจไปแสดงในโปรแกรม */
function surveyInbox_(){
  var sh = ss_().getSheetByName(SHEET_SURVEY); if(!sh || sh.getLastRow() < 2) return {list:[]};
  var keys = ["ts","no","name"].concat(SURVEY_Q.map(function(q){ return q[0]; })).concat(["add","note"]);
  return {list: sh.getRange(2, 1, sh.getLastRow() - 1, keys.length).getValues().map(function(r){
    var o = {}; keys.forEach(function(k, i){ o[k] = String(r[i] == null ? "" : r[i]).trim(); }); return o;
  }).filter(function(q){ return q.no; })};
}

/* ฝั่งเหรัญญิก (ต้องมีรหัสเชื่อมต่อ) */
function loanInbox_(){ return {list:loanRows_().filter(function(q){ return q.st === "รอพิจารณา"; })}; }
function loanMark_(payload){
  var o = (typeof payload === "string") ? JSON.parse(payload) : payload, st = String((o && o.status) || "");
  if(["รับเรื่องแล้ว", "อนุมัติ", "ไม่อนุมัติ"].indexOf(st) < 0) throw new Error("สถานะไม่ถูกต้อง");
  var hit = loanRows_().filter(function(q){ return q.id === String(o.id); })[0];
  if(!hit) return {ok:true, n:0};
  loanSheet_(false).getRange(hit.row, 12, 1, 2).setValues([[st, now_()]]);
  return {ok:true, n:1};
}

/* ทางเข้าสาธารณะของสมาชิก — ไม่ต้องมีรหัสเชื่อมต่อ แต่ต้องมีรหัสเข้าของคนนั้น */
function portalLogin(no, pin){
  var BAD = "รหัสสมาชิกหรือรหัสเข้าไม่ถูกต้อง";
  no = fClean_(no, 20); pin = String(pin || "").replace(/\D/g, "");
  var sh = ptlSheet_(false);
  if(!no || no === "_group" || pin.length !== 6 || !sh){ Utilities.sleep(900); return JSON.stringify({error:BAD}); }
  var lock = LockService.getScriptLock(); if(!lock.tryLock(15000)) return JSON.stringify({error:"ระบบกำลังยุ่ง ลองใหม่อีกครั้ง"});
  try{
    var map = ptlRows_(sh), r = map[no];
    if(!r){ Utilities.sleep(900); return JSON.stringify({error:BAD}); }
    var row = sh.getRange(r, 1, 1, PTL_FIX + PTL_CH).getValues()[0];
    var bad = ptlCheck_(sh, r, row, no, pin); if(bad) return JSON.stringify({error:bad});
    sh.getRange(r, 8).setValue(now_());
    var data = row.slice(PTL_FIX).join(""); if(!data) return JSON.stringify({error:"ยังไม่มีข้อมูลของท่านในระบบ — แจ้งเหรัญญิกกลุ่ม"});
    var g = map["_group"] ? sh.getRange(map["_group"], PTL_FIX + 1, 1, PTL_CH).getValues()[0].join("") : "";
    var loan = null; try{ loan = loanInfo_(no); }catch(err){}
    var news = null; try{ news = newsMeta_(); if(news) news.ack = ackOf_(news.id, no); }catch(err){}
    return '{"ok":true,"me":' + data + ',"group":' + (g || "null") + ',"loan":' + JSON.stringify(loan) + ',"news":' + JSON.stringify(news) + '}';
  } finally { lock.releaseLock(); }
}

/* ============ สำรองข้อมูลอัตโนมัติลง Google Drive + ประวัติการบันทึก ============
   • สำรอง 1 ไฟล์ต่อวัน (ตอนบันทึกครั้งแรกของวัน เก็บสถานะก่อนบันทึก) และสำรองทันทีถ้าข้อมูลลดลงเกิน 10%
   • เก็บล่าสุด BK_KEEP ไฟล์ ที่เก่ากว่าย้ายลงถังขยะ Drive (กู้ได้อีก 30 วัน)
   • ประวัติการบันทึก: ทุกครั้งที่ข้อมูลเปลี่ยน จดเวลา ผู้บันทึก และรายการที่แก้ไว้ในชีท «ประวัติการบันทึก»
   ใช้สิทธิ์ Drive — หลังวางไฟล์นี้ ให้เลือกฟังก์ชัน setupBackup ในหน้า Apps Script แล้วกด ▶ เรียกใช้ 1 ครั้ง เพื่ออนุญาตสิทธิ์ */
var BK_FOLDER = "กบข.นข. — สำรองข้อมูลอัตโนมัติ";
var BK_KEEP   = 45;
var SHEET_LOG = "ประวัติการบันทึก";
var LOG_KEEP  = 1000;

/* โฟลเดอร์สำรองหลายแห่ง: BK_MIRROR ใส่รหัสโฟลเดอร์ได้หลายแห่ง คั่นด้วยจุลภาค
   แห่งแรกในรายการ (ที่ 2) เชื่อมสองทางกับโฟลเดอร์หลัก · แห่งถัดไป (ที่ 3 เป็นต้นไป) รับสำเนาทางเดียว ของที่อยู่ในนั้นไม่ย้อนมาโฟลเดอร์หลัก
   รหัสโฟลเดอร์ใส่ในไฟล์ส่วนตัวที่วางใน Apps Script เท่านั้น (หรือในคุณสมบัติสคริปต์ BK_FOLDER / BK_MIRROR) ห้ามใส่ในไฟล์ที่ขึ้น GitHub */
var BK_FOLDER_DEFAULT = "";
var BK_MIRROR_DEFAULT = "";
var BK_SYNC_MAX = 60;
var BK_SYNC_AUTO = 6;      // สำรองเองตอนบันทึก: คัดลอกไปแห่งที่ 3 ขึ้นไปได้ครั้งละเท่านี้ กันการบันทึกช้า ที่เหลือต่อครั้งถัดไป
function setupBackup(){
  keepSecrets_();
  var msg = "พร้อมแล้ว — โฟลเดอร์สำรองใน Drive: " + bkFolder_().getUrl();
  if(bkMirrorIds_().length) msg += " · " + syncBackupFolders();
  return msg;
}
function syncBackupFolders(){
  bkMirror_(BK_SYNC_MAX); var l = bkMirrorSt_();
  if(!l.length) return "ยังไม่ได้ตั้งโฟลเดอร์สำรองที่ 2";
  return l.map(function(st, i){ return "โฟลเดอร์สำรองที่ " + (i + 2) + ": " + (st.ok ? "เชื่อมแล้ว คัดลอกเพิ่ม " + st.copied + " ไฟล์" + (st.more ? " (ยังไม่ครบ สั่งซ้ำได้)" : "") : "เชื่อมไม่ได้ — " + st.msg); }).join(" · ");
}
function bkFolder_(){
  var id = BK_FOLDER_DEFAULT || prop_("BK_FOLDER");
  if(id){ try{ return DriveApp.getFolderById(id); }catch(err){} }
  var it = DriveApp.getFoldersByName(BK_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(BK_FOLDER);
}
function bkMirrorIds_(){ return String(BK_MIRROR_DEFAULT || prop_("BK_MIRROR")).split(/[\s,]+/).filter(function(x, i, a){ return x && a.indexOf(x) === i; }); }
function bkMirrorSt_(){ try{ var v = JSON.parse(prop_("BK_MIRROR_ST") || "[]"); return Array.isArray(v) ? v : v ? [v] : []; }catch(err){ return []; } }
function bkIsBk_(name){ return /^kbk-.*\.json$/.test(name); }
function bkFilesBy_(folder){ var m = {}, it = folder.getFiles(); while(it.hasNext()){ var x = it.next(); if(!(x.getName() in m)) m[x.getName()] = x; } return m; }
function bkSubsBy_(folder){ var m = {}, it = folder.getFolders(); while(it.hasNext()){ var x = it.next(); if(!(x.getName() in m)) m[x.getName()] = x; } return m; }
/* คัดลอกไฟล์ที่ขาดไปมาให้ครบทั้งสองฝั่ง · ไฟล์สำรอง kbk-*.json นับเฉพาะ BK_KEEP ไฟล์ล่าสุด (เรียงตามชื่อซึ่งมีวันเวลา) กันไฟล์เก่าที่ลบแล้วกลับมา */
function bkSyncDir_(a, b, depth, st, top, oneWay){
  var fa = bkFilesBy_(a), fb = bkFilesBy_(b), keep = null, n;
  if(top){ var names = []; for(n in fa) if(bkIsBk_(n)) names.push(n); for(n in fb) if(bkIsBk_(n) && names.indexOf(n) < 0) names.push(n);
    names.sort(); names.reverse(); keep = {}; names.slice(0, BK_KEEP).forEach(function(x){ keep[x] = 1; }); }
  var okName = function(nm){ return !(top && bkIsBk_(nm)) || !!keep[nm]; };
  (oneWay ? [[fa, fb, b]] : [[fa, fb, b], [fb, fa, a]]).forEach(function(p){
    var l = Object.keys(p[0]).sort().reverse(), i;                    // ไฟล์สำรองใหม่สุดก่อน
    for(i = 0; i < l.length; i++){ if(l[i] in p[1] || !okName(l[i])) continue; if(st.n >= st.max){ st.more = true; return; } p[0][l[i]].makeCopy(l[i], p[2]); st.n++; }
  });
  if(depth < 2){
    var sa = bkSubsBy_(a), sb = bkSubsBy_(b), nm2;
    for(nm2 in sa) if(!(nm2 in sb)) sb[nm2] = b.createFolder(nm2);
    if(!oneWay) for(nm2 in sb) if(!(nm2 in sa)) sa[nm2] = a.createFolder(nm2);
    for(nm2 in sa) bkSyncDir_(sa[nm2], sb[nm2], depth + 1, st, false, oneWay);
  }
}
function bkPrune_(f){
  var all = [], it = f.getFiles();
  while(it.hasNext()){ var x = it.next(); if(bkIsBk_(x.getName())) all.push(x); }
  all.sort(function(a, b){ return a.getName() < b.getName() ? 1 : a.getName() > b.getName() ? -1 : 0; });
  for(var i = BK_KEEP; i < all.length; i++) all[i].setTrashed(true);
}
function bkMirror_(max){
  var ids = bkMirrorIds_(); if(!ids.length) return;
  var out = ids.map(function(id, i){
    var st = {n:0, more:false, max:i === 0 ? BK_SYNC_MAX : (max || BK_SYNC_AUTO)};
    try{
      var m = DriveApp.getFolderById(id), p = bkFolder_();
      if(m.getId() === p.getId()) throw new Error("เป็นโฟลเดอร์เดียวกับโฟลเดอร์หลัก");
      bkSyncDir_(p, m, 0, st, true, i > 0); if(i === 0) bkPrune_(p); bkPrune_(m);
      return {ok:true, at:now_(), copied:st.n, more:st.more, url:m.getUrl()};
    }catch(err){ return {ok:false, at:now_(), msg:String((err && err.message) || err).slice(0, 220)}; }
  });
  setProp_("BK_MIRROR_ST", JSON.stringify(out));
}
/* จำค่าส่วนตัวที่ใส่ไว้ในไฟล์ลงคุณสมบัติสคริปต์ให้เอง — วางไฟล์ฉบับที่เว้นว่างทับทีหลัง ค่าจะไม่หาย */
function keepSecrets_(){
  try{
    var v = {REMOTE_TOKEN:REMOTE_TOKEN_DEFAULT, VAPID_PRIV:VAPID_PRIV_DEFAULT, LOAN_FOLDER:LOAN_FOLDER_DEFAULT, BK_FOLDER:BK_FOLDER_DEFAULT, BK_MIRROR:BK_MIRROR_DEFAULT};
    Object.keys(v).forEach(function(k){ if(v[k] && prop_(k) !== v[k]) setProp_(k, v[k]); });
  }catch(err){}
}
function counts_(o){
  var nw = (o && o.nw) || {};
  return {mem:((o && o.members) || []).length, nwp:(nw.people || []).length, rows:(nw.rows || []).length, cons:(nw.cons || []).length,
          tx:((o && o.tx) || []).length, apps:(nw.apps || []).length, fines:(nw.fines || []).length};
}
function bkSave_(txt, tag, max){
  var f = bkFolder_();
  var name = "kbk-" + Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd-HHmm") + (tag ? "-" + tag : "") + ".json";
  f.createFile(name, txt, MimeType.PLAIN_TEXT);
  bkPrune_(f);
  bkMirror_(max);                    // สำเนาลงโฟลเดอร์สำรองทุกแห่งทุกครั้งที่สำรอง (ถ้าตั้งไว้) · ล้มเหลวไม่ทำให้การสำรองหลักล้ม
  return name;
}
function bkAuto_(oldTxt, old, nu){
  if(!oldTxt || oldTxt.length < 50) return;
  var today = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd"), done = prop_("BK_DAY") === today;
  var a = counts_(old), b = counts_(nu), sa = a.rows + a.tx + a.mem + a.cons, sb = b.rows + b.tx + b.mem + b.cons;
  var shrink = sa >= 20 && sb < sa * 0.9;
  if(done && !shrink) return;
  bkSave_(oldTxt, shrink ? "ก่อนข้อมูลลด" : "รายวัน");
  if(!done) setProp_("BK_DAY", today);
}
function bkNow_(tag){
  var txt = readText_();
  if(!txt) throw new Error("ยังไม่มีข้อมูลให้สำรอง");
  return {ok:true, name:bkSave_(txt, String(tag || "กดเอง").replace(/[^\u0E00-\u0E7Fa-zA-Z0-9_-]/g, "").slice(0, 20), BK_SYNC_MAX)};
}
function bkList_(){
  var f = bkFolder_(), out = [], it = f.getFiles();
  while(it.hasNext()){ var x = it.next(), t = /^kbk-(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)/.exec(x.getName());
    out.push({id:x.getId(), name:x.getName(), time:t ? t[1] + "-" + t[2] + "-" + t[3] + " " + t[4] + ":" + t[5] : Utilities.formatDate(x.getDateCreated(), TZ, "yyyy-MM-dd HH:mm"), ts:t ? Date.UTC(+t[1], +t[2] - 1, +t[3], +t[4], +t[5]) : x.getDateCreated().getTime(), size:x.getSize()}); }
  out.sort(function(a, b){ return b.ts - a.ts; });
  var sts = bkMirrorSt_(), ms = bkMirrorIds_().map(function(id, i){ return sts[i] || {ok:false, msg:"ยังไม่เคยเชื่อม — กดสำรองลง Drive ตอนนี้ 1 ครั้ง"}; });
  return {ok:true, list:out.slice(0, BK_KEEP), folder:f.getUrl(), mirror:ms[0] || null, mirrors:ms};
}
function bkGet_(id){
  var f = DriveApp.getFileById(String(id));
  var folder = bkFolder_(), ok = false, ps = f.getParents();
  while(ps.hasNext()){ if(ps.next().getId() === folder.getId()) ok = true; }
  if(!ok) throw new Error("ไฟล์นี้ไม่ได้อยู่ในโฟลเดอร์สำรอง");
  return {ok:true, text:f.getBlob().getDataAsString("UTF-8")};
}
/* เปรียบเทียบข้อมูลก่อน/หลังบันทึก → รายการที่เพิ่ม/ลบ/แก้ (ใช้คีย์ของแต่ละชนิด) */
function diffKeys_(a, b, keyFn){
  var ma = {}, mb = {}, add = [], del = [], chg = [], k;
  (a || []).forEach(function(r){ ma[keyFn(r)] = JSON.stringify(r); });
  (b || []).forEach(function(r){ mb[keyFn(r)] = JSON.stringify(r); });
  for(k in mb){ if(!(k in ma)) add.push(k); else if(ma[k] !== mb[k]) chg.push(k); }
  for(k in ma){ if(!(k in mb)) del.push(k); }
  return {add:add, del:del, chg:chg};
}
function logSave_(old, nu, size){
  var sh = ss_().getSheetByName(SHEET_LOG);
  if(!sh){
    sh = ss_().insertSheet(SHEET_LOG);
    sh.appendRow(["เวลา", "ผู้บันทึก", "สมาชิก", "รายการทะเบียน", "สัญญา", "รายการโอน", "ขนาด", "สิ่งที่เปลี่ยน"]);
    sh.setFrozenRows(1); sh.getRange(1, 1, 1, 8).setFontWeight("bold");
  }
  var nwo = (old && old.nw) || {}, nwn = (nu && nu.nw) || {}, parts = [];
  var short_ = function(l){ return l.slice(0, 6).join(", ") + (l.length > 6 ? " …+" + (l.length - 6) : ""); };
  var push = function(label, d){
    if(d.add.length) parts.push(label + "เพิ่ม " + d.add.length + " (" + short_(d.add) + ")");
    if(d.del.length) parts.push(label + "ลบ " + d.del.length + " (" + short_(d.del) + ")");
    if(d.chg.length) parts.push(label + "แก้ " + d.chg.length + " (" + short_(d.chg) + ")");
  };
  push("ทะเบียน ", diffKeys_(nwo.rows, nwn.rows, function(r){ return r.no + " " + r.p + " " + r.prod; }));
  push("สมาชิกใหม่ ", diffKeys_(nwo.people, nwn.people, function(r){ return String(r.no); }));
  push("สัญญา ", diffKeys_(nwo.cons, nwn.cons, function(r){ return String(r.code || r.id); }));
  push("คำขอกู้ ", diffKeys_(nwo.apps, nwn.apps, function(r){ return String(r.code || r.id); }));
  push("โอน ", diffKeys_(old.tx, nu.tx, function(r){ return r.a + " " + r.d + " " + r.t + " " + r.m; }));
  var c = counts_(nu);
  sh.appendRow([now_(), userLabel_(), c.mem, c.rows, c.cons, c.tx, size, parts.join(" · ").slice(0, 1500) || "แก้ค่าอื่นๆ (ไม่เปลี่ยนจำนวนรายการ)"]);
  var n = sh.getLastRow();
  if(n > LOG_KEEP + 1) sh.deleteRows(2, n - LOG_KEEP - 1);
}
function logList_(){
  var sh = ss_().getSheetByName(SHEET_LOG);
  if(!sh || sh.getLastRow() < 2) return {ok:true, list:[]};
  var n = sh.getLastRow(), from = Math.max(2, n - 59), v = sh.getRange(from, 1, n - from + 1, 8).getValues();
  return {ok:true, list:v.reverse().map(function(r){ return {time:String(r[0]), by:String(r[1]), mem:r[2], rows:r[3], cons:r[4], tx:r[5], size:r[6], what:String(r[7])}; })};
}

/* บันทึกร่องรอยการบันทึกไว้ดูย้อนหลัง */
function stamp_(obj, size){
  var name = "บันทึกล่าสุด";
  var sh = ss_().getSheetByName(name) || ss_().insertSheet(name);
  sh.clear();
  sh.getRange(1, 1, 6, 2).setValues([
    ["บันทึกเมื่อ",   now_()],
    ["โดย",           userLabel_()],
    ["สมาชิก",        (obj.members   || []).length],
    ["สัญญา",         (obj.contracts || []).length],
    ["รายการรับชำระ", (obj.tx        || []).length],
    ["ขนาดข้อมูล",    size + " ตัวอักษร"]
  ]);
  sh.getRange(1, 1, 6, 1).setFontWeight("bold");
  sh.autoResizeColumns(1, 2);
}

function now_(){ return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd HH:mm:ss"); }
function userLabel_(){
  try{ return Session.getActiveUser().getEmail() || "ผ่านลิงก์"; }
  catch(err){ return "ผ่านลิงก์"; }
}

/* ============ ชีทอ่านง่าย — สร้างจากข้อมูลล่าสุด (สั่งจากเมนู) ============ */
function buildSheets(){
  var d = readAll_(), db = d.db, st = d.state;
  var mName = {};
  (db.members || []).forEach(function(m){ mName[m.no] = m.name || ""; });

  sheetOut_("สมาชิก",
    ["เลขสมาชิก","ชื่อ-สกุล","ทุนเรือนหุ้นยกมา","เลขบัตรประชาชน","ตำแหน่ง","โทร","ที่อยู่"],
    (db.members || []).map(function(m){
      var p = (st.profile || {})[m.no] || {};
      return [m.no, m.name || "", m.share || 0, p.cid || "", p.pos || "", p.tel || "", p.addr || ""];
    }));

  sheetOut_("บัญชีธนาคาร",
    ["บัญชีท้าย 4 หลัก","ชื่อในสเตทเมนท์","เลขสมาชิก","ชื่อสมาชิก"],
    Object.keys(db.anames || {}).sort().map(function(a){
      var no = (st.acct || {})[a] || "";
      return [a, db.anames[a], no, mName[no] || ""];
    }));

  sheetOut_("สัญญา",
    ["รหัสสัญญา","เลขทะเบียน","ผลิตภัณฑ์","เลขสมาชิก","ชื่อสมาชิก","วันที่ทำสัญญา","ชำระงวดแรก",
     "วงเงิน","จำนวนงวด","งวดละ","หุ้นประจำ","วิธีคิดหุ้น","ผู้ค้ำ 1","ผู้ค้ำ 2","สัญญาเก่า","ชำระแล้ว (งวด)","หนี้ยกมา ธ.ค.68"],
    (st.contracts || []).map(function(c){
      return [c.id, c.code || "", c.prod || "", c.no || "", mName[c.no] || "", c.d || "", c.p1 || "",
              c.amt || 0, c.terms || 0, c.inst || 0, c.shareM || 0, c.mode || "",
              c.g1 || "", c.g2 || "", c.legacy ? "ใช่" : "", c.t0 || 0, has_(c.bal0) ? +c.bal0 : ""];
    }));

  sheetOut_("เงินโอนจากสเตทเมนท์",
    ["วันที่","เวลา","บัญชีท้าย 4 หลัก","ชื่อในสเตทเมนท์","ยอดเงิน","เลขสมาชิก","ชื่อสมาชิก","ที่มา","หมายเหตุ"],
    (st.tx || []).slice().sort(function(a, b){ return (a.d || "") < (b.d || "") ? -1 : 1; }).map(function(t){
      var no = t.fixNo || t.no || (st.acct || {})[t.a] || "";
      return [t.d || "", t.t || "", t.a || "", (db.anames || {})[t.a] || "", t.m || 0,
              no, mName[no] || "", t.man ? "บันทึกมือ" : "สเตทเมนท์", t.note || t.part || ""];
    }));

  // ---- สมุดรับชำระ (กรอกเอง) ----
  var cMap = {};
  (st.contracts || []).forEach(function(c){ cMap[c.id] = c; });
  var L = (st.ledger || []).slice().sort(function(a, b){
    return a.p < b.p ? -1 : a.p > b.p ? 1 : (String(a.no) < String(b.no) ? -1 : 1); });

  sheetOut_("สมุดรับชำระ",
    ["งวด","เลขสมาชิก","ชื่อสมาชิก","สัญญา","วันที่รับ","ยอดรับ","ดอกเบี้ย","เงินต้น","หุ้นประจำ","หุ้นเพิ่ม",
     "ค่าทวงถาม","หนี้คงเหลือ","ยอดรับ − ยอดแยก","ผ่อนผัน","หมายเหตุ"],
    L.map(function(e){
      var c = cMap[e.cid];
      var parts = n_(e.int) + n_(e.pri) + n_(e.shB) + n_(e.shE) + n_(e.fee);
      return [perLabel_(e.p), e.no, mName[e.no] || "",
              (c && c.prod !== "ฝากหุ้น") ? c.prod + (c.code ? " · " + c.code : "") : "ฝากหุ้น",
              e.d || "", n_(e.m), n_(e.int), n_(e.pri), n_(e.shB), n_(e.shE), n_(e.fee),
              has_(e.bal) ? +e.bal : "", r2_(n_(e.m) - parts), e.relief ? "ใช่" : "", e.note || ""];
    }));

  var pm = {}, lastBal = {};
  L.forEach(function(e){
    var a = pm[e.no] = pm[e.no] || {n:{}, m:0, int:0, pri:0, sh:0, fee:0};
    a.n[e.p] = 1; a.m += n_(e.m); a.int += n_(e.int); a.pri += n_(e.pri);
    a.sh += n_(e.shB) + n_(e.shE); a.fee += n_(e.fee);
    if(e.cid && has_(e.bal)) lastBal[e.cid] = +e.bal;          // เรียงตามงวดแล้ว ตัวท้ายคือล่าสุด
  });
  sheetOut_("สรุปรายคน",
    ["เลขสมาชิก","ชื่อสมาชิก","งวดที่บันทึก","รับรวม","ดอกเบี้ย","เงินต้น","หุ้นที่ฝาก","ค่าทวงถาม",
     "ทุนเรือนหุ้นยกมา","ทุนเรือนหุ้นสะสม","หนี้คงเหลือล่าสุด"],
    (db.members || []).map(function(m){
      var a = pm[m.no] || {n:{}, m:0, int:0, pri:0, sh:0, fee:0}, debt = 0, any = false;
      (st.contracts || []).forEach(function(c){
        if(c.no === m.no && lastBal[c.id] != null){ debt += lastBal[c.id]; any = true; } });
      return [m.no, m.name || "", Object.keys(a.n).length, r2_(a.m), r2_(a.int), r2_(a.pri), r2_(a.sh), r2_(a.fee),
              n_(m.share), r2_(n_(m.share) + a.sh), any ? r2_(debt) : ""];
    }));

  var pp = {};
  L.forEach(function(e){
    var a = pp[e.p] = pp[e.p] || {n:0, m:0, int:0, pri:0, shB:0, shE:0, fee:0};
    a.n++; a.m += n_(e.m); a.int += n_(e.int); a.pri += n_(e.pri);
    a.shB += n_(e.shB); a.shE += n_(e.shE); a.fee += n_(e.fee);
  });
  sheetOut_("สรุปรายงวด",
    ["งวด","จำนวนรายการ","รับรวม","ดอกเบี้ย","เงินต้น","หุ้นประจำ","หุ้นเพิ่ม","ค่าทวงถาม"],
    Object.keys(pp).sort().map(function(k){ var a = pp[k];
      return [perLabel_(k), a.n, r2_(a.m), r2_(a.int), r2_(a.pri), r2_(a.shB), r2_(a.shE), r2_(a.fee)]; }));

  // ---- เว็บใหม่: ทะเบียนผู้กู้ / ทะเบียนผู้ฝาก — แยกสินเชื่อสามัญ / ดูแลกัน / ฝากหุ้นอื่น แล้วรวมเป็นยอดของคนเดียวกัน ----
  var nw = st.nw;
  if(nw && nw.people && nw.people.length){
    var PN = {sam:"สินเชื่อสามัญ", dk:"สินเชื่อดูแลกัน", free:"ฝากหุ้น (ไม่ผูกสัญญา)"}, KS = ["sam", "dk", "free"];
    var accOf = function(x, k){                       // รองรับข้อมูลรุ่นเก่าที่ยังไม่แยกสัญญา
      if(x.acc){
        var A = x.acc[k] || {}, ac = x.acc, used = n_((ac.sam || {}).share0) + n_((ac.dk || {}).share0);
        return {debt0: k === "free" ? 0 : n_(A.debt0), share0: k === "free" ? Math.max(0, r2_(n_(x.share0) - used)) : n_(A.share0),
                inst: k === "free" ? 0 : n_(A.inst), shM: n_(A.shM), starts: A.starts || []};
      }
      var loan = n_(x.debt0) > 0;
      if(k === "sam")  return {debt0: loan ? n_(x.debt0) : 0, share0: loan ? n_(x.share0) : 0, inst: n_(x.inst), shM: loan ? n_(x.shM) : 0};
      if(k === "free") return {debt0: 0, share0: loan ? 0 : n_(x.share0), inst: 0, shM: loan ? 0 : n_(x.shM)};
      return {debt0: 0, share0: 0, inst: 0, shM: 0};
    };
    var prodOf = function(r, x){ return r.prod || (((x && n_(x.debtF || x.debt0) > 0) || n_(r.int) || n_(r.pri) || n_(r.loan)) ? "sam" : "free"); };
    var people = nw.people.filter(function(x){ return !x.out; }), pmap = {}, byNo = {};       // ไม่รวมคนที่ลาออก
    people.forEach(function(x){ pmap[x.no] = x; });
    (nw.rows || []).forEach(function(r){ if(pmap[r.no]) (byNo[r.no] = byNo[r.no] || []).push(r); });
    var reg = people.map(function(x){
      var rs = (byNo[x.no] || []).slice().sort(function(a, b){ return a.p < b.p ? -1 : a.p > b.p ? 1 : 0; });
      var o = {x:x, rs:rs, by:{}, debt:0, sh:0, paid:0, it:0, dep:0, shM:0, last: rs.length ? perLabel_(rs[rs.length - 1].p) : ""};
      KS.forEach(function(k){
        var a = accOf(x, k), debt = a.debt0, sh = a.share0, paid = 0, it = 0, dep = 0;
        rs.filter(function(r){ return prodOf(r, x) === k; }).forEach(function(r){
          debt = has_(r.bal) ? +r.bal : r2_(debt - n_(r.pri) + n_(r.loan));
          var s2 = n_(r.sh) + n_(r.shx) + n_(r.sv);           // หุ้นประจำ + หุ้นเพิ่ม + สะสมเพิ่ม
          sh = r2_(sh + s2 - n_(r.cv)); paid += n_(r.m); it += n_(r.int); dep += s2; });       // cv = ส่วนที่หักจากทุนเรือนหุ้นชำระส่วนที่ขาด
        o.by[k] = {a:a, debt:r2_(debt), sh:r2_(sh), paid:r2_(paid), it:r2_(it), dep:r2_(dep)};
        o.debt += debt; o.sh += sh; o.paid += paid; o.it += it; o.dep += dep; o.shM += a.shM; });
      ["debt", "sh", "paid", "it", "dep", "shM"].forEach(function(k){ o[k] = r2_(o[k]); });
      return o;
    });

    // ทะเบียนผู้กู้ — หนึ่งแถวต่อสัญญา (สามัญ / ดูแลกัน)
    var loanRows = [];
    reg.forEach(function(o){ ["sam", "dk"].forEach(function(k){ var b = o.by[k];
      if(b.debt > 0.005) loanRows.push([o.x.no, o.x.name, PN[k], b.a.starts && b.a.starts.length ? perLabel_(b.a.starts[0]) : "", b.a.debt0, b.a.inst, b.paid, b.it, b.debt, b.a.share0, b.sh, o.last]); }); });
    sheetOut_("ทะเบียนผู้กู้",
      ["เลขสมาชิก","ชื่อ","ประเภทสินเชื่อ","งวดที่ 1 เริ่มเดือน","หนี้ยกมา ธ.ค.68","งวดละ","ชำระรวมตั้งแต่ ม.ค.69","ดอกเบี้ย","หนี้คงเหลือ","หุ้นยกมา (ประเภทนี้)","หุ้นสะสม (ประเภทนี้)","บันทึกล่าสุด"], loanRows);
    sheetOut_("ทะเบียนผู้ฝาก",
      ["เลขสมาชิก","ชื่อ","หุ้นยกมา ธ.ค.68","หุ้นประจำเดือนละ","ฝากตั้งแต่ ม.ค.69","หุ้นสะสมรวม","บันทึกล่าสุด"],
      reg.filter(function(o){ return o.debt <= 0.005; }).map(function(o){
        return [o.x.no, o.x.name, n_(o.x.share0), o.shM, o.dep, o.sh, o.last]; }));
    // สรุปรายคน — ยอดรวมทุกสัญญา ใช้คิดเงินคืนดอกเบี้ยและปันผลสิ้นปี
    sheetOut_("สรุปรายคน (เว็บใหม่)",
      ["เลขสมาชิก","ชื่อ","หนี้คงเหลือรวม","หนี้สามัญ","หนี้ดูแลกัน","หุ้นสะสมรวม","หุ้นสามัญ","หุ้นดูแลกัน","หุ้นอื่น (ไม่ผูกสัญญา)",
       "ชำระรวมตั้งแต่ ม.ค.69","ดอกเบี้ยรวมตั้งแต่ ม.ค.69","บันทึกล่าสุด"],
      reg.map(function(o){ return [o.x.no, o.x.name, o.debt, o.by.sam.debt, o.by.dk.debt, o.sh, o.by.sam.sh, o.by.dk.sh, o.by.free.sh, o.paid, o.it, o.last]; }));
    var allRows = [];
    reg.forEach(function(o){ o.rs.forEach(function(r){
      allRows.push([r.p, o.x.no, o.x.name, PN[prodOf(r, o.x)], r.d || "", n_(r.m), n_(r.int), n_(r.pri), n_(r.sh), n_(r.shx), n_(r.sv),
                    n_(r.loan), has_(r.bal) ? +r.bal : "", r.note || ""]); }); });
    allRows.sort(function(a, b){ return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0); });
    // งวดที่ 1 = พ.ค.68 · โอนได้ 25 ของเดือนก่อน – 5 ของเดือนนั้น
    allRows.forEach(function(r){ var a = String(r[0]).split("-");
      r.unshift((+a[0])*12 + (+a[1]) - (2568*12 + 5) + 1); r[1] = perLabel_(r[1]); });
    sheetOut_("บันทึกรายเดือน (เว็บใหม่)",
      ["งวดที่","เดือน","เลขสมาชิก","ชื่อ","ประเภท","วันที่รับ","ชำระรวม","ดอกเบี้ย","เงินต้น","หุ้นประจำ","หุ้นเพิ่ม","สะสมเพิ่ม","กู้เพิ่ม","หนี้คงเหลือ","หมายเหตุ"], allRows);
  }

  return "สร้างชีทอ่านง่ายเรียบร้อย";
}

function n_(v){ return (v === "" || v == null || isNaN(+v)) ? 0 : +v; }
function has_(v){ return !(v === "" || v == null); }
function r2_(v){ return Math.round(v * 100) / 100; }
var MTH_ = ["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
function perLabel_(p){ var a = String(p || "").split("-");
  return a.length === 2 ? MTH_[(+a[1] || 1) - 1] + String(a[0]).slice(2) : String(p || ""); }

/* อัปเดตชีทอ่านง่ายให้เองหลังบันทึก — เว้นอย่างน้อย 3 นาทีต่อครั้ง การบันทึกจะได้ไม่ช้า */
function autoBuild_(){
  try{
    var last = +prop_("SHEETS_BUILT_AT") || 0;
    if(Date.now() - last < 3 * 60 * 1000) return;
    buildSheets();
    setProp_("SHEETS_BUILT_AT", String(Date.now()));
  }catch(err){ /* ชีทอ่านง่ายเป็นของแถม ห้ามทำให้การบันทึกล้ม */ }
}

function sheetOut_(name, head, rows){
  var sh = ss_().getSheetByName(name) || ss_().insertSheet(name);
  sh.clear();
  sh.getRange(1, 1, 1, head.length).setValues([head])
    .setFontWeight("bold").setBackground("#0B2C6B").setFontColor("#ffffff");
  if(rows.length) sh.getRange(2, 1, rows.length, head.length).setValues(rows);
  sh.setFrozenRows(1);
  sh.autoResizeColumns(1, head.length);
}

/* ============ 4) ให้ Claude อ่านสลิป / สเตทเมนท์ ============ */
var AI_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["rows"],
  properties: {
    rows: {
      type: "array",
      description: "รายการเงินเข้าทุกบรรทัดที่อ่านได้ เรียงตามที่ปรากฏในเอกสาร",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["d", "t", "m", "a", "nm", "no"],
        properties: {
          d:  {type: "string", description: "วันที่โอน รูปแบบ YYYY-MM-DD ปี ค.ศ."},
          t:  {type: "string", description: "เวลา รูปแบบ HH:MM ไม่มีให้ใส่ 00:00"},
          m:  {type: "number", description: "ยอดเงินที่เข้าบัญชี หน่วยบาท"},
          a:  {type: "string", description: "เลขบัญชีผู้โอน 4 หลักท้าย เช่น X1366 ไม่มีให้ใส่ค่าว่าง"},
          nm: {type: "string", description: "ชื่อผู้โอนตามที่พิมพ์ในเอกสาร"},
          no: {type: "string", description: "เลขสมาชิกที่ตรงกับชื่อผู้โอน ถ้าไม่มั่นใจให้ใส่ค่าว่าง"}
        }
      }
    }
  }
};

function aiPrompt_(members, hint){
  var list = (members || []).map(function(m){ return m.no + " " + m.name; }).join("\n");
  return "นี่คือสลิปโอนเงินหรือสเตทเมนท์บัญชีธนาคารของกลุ่มบุคคล อ่านเฉพาะ«เงินที่เข้าบัญชี»ทุกบรรทัด "
       + "แล้วส่งกลับตามโครงสร้างที่กำหนด\n\n"
       + "กติกา\n"
       + "• คัดตัวเลขให้ตรงตามเอกสารทุกหลัก ทศนิยม 2 ตำแหน่ง ห้ามปัด ห้ามเดา\n"
       + "• วันที่ในเอกสารมักเป็น DD-MM-YY ปี พ.ศ. สองหลัก เช่น 05-07-69 ให้แปลงเป็น ค.ศ. 2026-07-05\n"
       + "• ข้ามรายการถอนเงิน โอนออก ค่าธรรมเนียม และยอดยกมา เอาเฉพาะเงินเข้า\n"
       + "• ถ้าชื่อผู้โอนตรงกับสมาชิกในรายชื่อข้างล่างให้ใส่เลขสมาชิกในช่อง no "
       + "ชื่อในสลิปมักเป็นอังกฤษพิมพ์ใหญ่ ให้เทียบทั้งชื่อต้นและนามสกุล "
       + "ถ้าไม่มั่นใจหรือมีคนชื่อซ้ำ ให้เว้นว่างไว้ ดีกว่าจับผิดคน\n"
       + "• บรรทัดไหนอ่านตัวเลขไม่ชัด ให้ข้ามไป อย่าเดา\n\n"
       + (list ? "รายชื่อสมาชิก (เลขสมาชิก ชื่อ-สกุล)\n" + list + "\n\n" : "")
       + (hint ? "คำสั่งเพิ่มเติมจากผู้ใช้: " + hint + "\n" : "");
}

/**
 * payload = JSON string {kind:"pdf"|"image", mime, data(base64), hint, members:[{no,name}]}
 * คืน JSON string {rows:[...], used, limit} หรือ {error}
 */
function ai_(payload){
  try{
    var key = aiKey_();
    if(!key) throw new Error("ยังไม่ได้ตั้ง AI_KEY — เมนู กบข.นข. → ตั้งค่ากุญแจ AI");

    var p = (typeof payload === "string") ? JSON.parse(payload) : payload;
    if(!p || !p.data) throw new Error("ไม่มีไฟล์ส่งมา");

    var used = bumpQuota_();
    if(used > AI_DAILY_MAX) throw new Error("วันนี้ใช้ AI ครบ " + AI_DAILY_MAX + " ครั้งแล้ว พรุ่งนี้ค่อยใช้ใหม่");

    var isPdf = (p.kind === "pdf") || /pdf/i.test(p.mime || "");
    var media = isPdf
      ? {type: "document", source: {type: "base64", media_type: "application/pdf", data: p.data}}
      : {type: "image",    source: {type: "base64", media_type: p.mime || "image/png", data: p.data}};

    var body = {
      model: AI_MODEL,
      max_tokens: 16000,
      fallbacks: "default",
      output_config: {
        effort: "high",
        format: {type: "json_schema", schema: AI_SCHEMA}
      },
      messages: [{
        role: "user",
        content: [media, {type: "text", text: aiPrompt_(p.members, p.hint)}]
      }]
    };

    var res = claude_(key, body);

    var code = res.getResponseCode(), txt = res.getContentText();
    if(code !== 200){
      var detail = "";
      try{ detail = JSON.parse(txt).error.message; }catch(err){ detail = txt.slice(0, 200); }
      throw new Error("Claude ตอบกลับรหัส " + code + " — " + detail);
    }

    var msg = JSON.parse(txt);
    if(msg.stop_reason === "refusal") throw new Error("AI ปฏิเสธการอ่านไฟล์นี้");

    var out = "";
    (msg.content || []).forEach(function(b){ if(b.type === "text") out += b.text; });
    var parsed;
    try{ parsed = JSON.parse(out); }
    catch(err){ throw new Error("AI ตอบกลับไม่เป็นรูปแบบที่ตกลงไว้"); }

    var rows = (parsed.rows || []).filter(function(r){ return r && r.d && +r.m > 0; })
      .map(function(r){
        return {d: String(r.d), t: String(r.t || "00:00").slice(0, 5),
                m: +(+r.m).toFixed(2), a: String(r.a || ""),
                nm: String(r.nm || ""), no: String(r.no || "")};
      });

    return JSON.stringify({rows: rows, used: used, limit: AI_DAILY_MAX});
  }catch(err){
    return JSON.stringify({error: String((err && err.message) || err)});
  }
}

/* ============ AI อ่านรูปตารางผ่อน (เว็บใหม่) ============
   ตัวเลขที่อ่านไม่ได้ให้ส่ง -1 → ฝั่งหน้าเว็บเว้นว่างให้ผู้ใช้ใส่เอง                    */
var AI_SCHED_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["meta", "rows"],
  properties: {
    meta: {
      type: "object",
      additionalProperties: false,
      required: ["no", "name", "terms", "rate", "sh", "shx", "inst", "loan"],
      properties: {
        no:    {type: "string", description: "เลขที่สมาชิกที่พิมพ์อยู่ส่วนหัว เช่น 001 ไม่มีส่วนหัวให้ใส่ค่าว่าง"},
        name:  {type: "string", description: "ชื่อสมาชิกที่พิมพ์อยู่ส่วนหัว ไม่มีให้ใส่ค่าว่าง"},
        loan:  {type: "number", description: "วงเงินกู้สูงสุด (ยอดกู้ตั้งต้น) ไม่มีให้ใส่ -1"},
        terms: {type: "number", description: "จำนวนงวดทั้งหมด ไม่มีให้ใส่ -1"},
        rate:  {type: "number", description: "อัตราดอกเบี้ยต่อเดือน หน่วย % เช่น 1.00 ไม่มีให้ใส่ -1"},
        sh:    {type: "number", description: "ฝากหุ้นประจำต่อเดือน ไม่มีให้ใส่ -1"},
        shx:   {type: "number", description: "ฝากหุ้นเพิ่มต่อเดือน ไม่มีให้ใส่ -1"},
        inst:  {type: "number", description: "รวมยอดชำระต่อเดือน ไม่มีให้ใส่ -1"}
      }
    },
    rows: {
      type: "array",
      description: "ทุกแถวของตารางผ่อนที่เห็นในรูป เรียงตามงวด",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["n", "m", "pri", "int", "sh", "shx", "bal"],
        properties: {
          n:   {type: "number", description: "งวดที่"},
          m:   {type: "number", description: "ยอดส่งต่อเดือน อ่านไม่ได้ให้ใส่ -1"},
          pri: {type: "number", description: "เงินต้น อ่านไม่ได้ให้ใส่ -1"},
          int: {type: "number", description: "ดอกเบี้ย อ่านไม่ได้ให้ใส่ -1"},
          sh:  {type: "number", description: "ฝากหุ้น อ่านไม่ได้หรือไม่มีคอลัมน์ให้ใส่ -1"},
          shx: {type: "number", description: "ฝากเพิ่ม อ่านไม่ได้หรือไม่มีคอลัมน์ให้ใส่ -1"},
          bal: {type: "number", description: "ยอดคงเหลือหลังงวดนี้ อ่านไม่ได้ให้ใส่ -1"}
        }
      }
    }
  }
};

/**
 * payload = JSON string {kind:"pdf"|"image", mime, data(base64), no, name}
 * คืน JSON string {meta, rows:[{n,m,pri,int,sh,shx,bal}], used, limit} หรือ {error}
 */
function aiSchedule_(payload){
  try{
    var key = aiKey_();
    if(!key) throw new Error("ยังไม่ได้ตั้ง AI_KEY — เมนู กบข.นข. → ตั้งค่ากุญแจ AI");
    var p = (typeof payload === "string") ? JSON.parse(payload) : payload;
    if(!p || !p.data) throw new Error("ไม่มีไฟล์ส่งมา");
    var used = bumpQuota_();
    if(used > AI_DAILY_MAX) throw new Error("วันนี้ใช้ AI ครบ " + AI_DAILY_MAX + " ครั้งแล้ว พรุ่งนี้ค่อยใช้ใหม่");

    var isPdf = (p.kind === "pdf") || /pdf/i.test(p.mime || "");
    var media = isPdf
      ? {type: "document", source: {type: "base64", media_type: "application/pdf", data: p.data}}
      : {type: "image",    source: {type: "base64", media_type: p.mime || "image/png", data: p.data}};
    var prompt = "นี่คือรูปตารางผ่อนชำระเงินกู้ของสมาชิกกลุ่มบุคคล (มักเป็นหน้าพิมพ์ของ «เครื่องคำนวณวงเงินกู้สูงสุด») "
      + "อ่านส่วนหัวและทุกแถวของตารางแล้วส่งกลับตามโครงสร้างที่กำหนด\n\n"
      + "ส่วนหัวอยู่เหนือตาราง มีบรรทัดประมาณ: เลขที่สมาชิก · ชื่อ · จำนวนงวด · อัตราดอกเบี้ย/เดือน · ฝากเงินหุ้นประจำ · ฝากหุ้นเพิ่ม · "
      + "ยอดชำระ (เงินต้น + ดอกเบี้ย) · รวมยอดชำระต่อเดือน · วงเงินกู้สูงสุด\n"
      + "• no = เลขที่สมาชิก, name = ชื่อ (ตัดคำนำหน้า «คุณ» ออกได้), loan = วงเงินกู้สูงสุด, inst = รวมยอดชำระต่อเดือน (ไม่ใช่ยอดชำระเงินต้น+ดอกเบี้ย)\n"
      + "• sh = ฝากเงินหุ้นประจำ, shx = ฝากหุ้นเพิ่ม (เอาจำนวนเงิน ไม่เอาตัวเลขเปอร์เซ็นต์ในวงเล็บ)\n"
      + "• รูปที่เป็นหน้าถัดไปของตารางเดิมจะไม่มีส่วนหัว ให้ใส่ no และ name เป็นค่าว่าง\n\n"
      + "กติกา\n"
      + "• คอลัมน์ทั่วไป: งวดที่ · ยอดส่งต่อเดือน · เงินต้น · ดอกเบี้ย · ฝากหุ้น · ฝากเพิ่ม · ยอดคงเหลือ\n"
      + "• คัดตัวเลขให้ตรงตามรูปทุกหลัก ทศนิยม 2 ตำแหน่ง ห้ามปัด ห้ามคำนวณเติมเอง ห้ามเดา\n"
      + "• ช่องที่อ่านไม่ชัด ว่าง หรือไม่มีคอลัมน์นั้น ให้ใส่ -1\n"
      + "• ยอดคงเหลือ 0 ให้ใส่ 0 (ไม่ใช่ -1)\n"
      + "• meta อ่านจากส่วนหัวเหนือตาราง (จำนวนงวด อัตราดอกเบี้ย ฝากหุ้นประจำ ฝากหุ้นเพิ่ม รวมยอดชำระต่อเดือน) ไม่มีให้ใส่ -1\n";

    var res = claude_(key, {
      model: AI_MODEL, max_tokens: 16000, fallbacks: "default",
      output_config: {effort: "high", format: {type: "json_schema", schema: AI_SCHED_SCHEMA}},
      messages: [{role: "user", content: [media, {type: "text", text: prompt}]}]
    });
    var code = res.getResponseCode(), txt = res.getContentText();
    if(code !== 200){
      var detail = "";
      try{ detail = JSON.parse(txt).error.message; }catch(err){ detail = txt.slice(0, 200); }
      throw new Error("Claude ตอบกลับรหัส " + code + " — " + detail);
    }
    var msg = JSON.parse(txt);
    if(msg.stop_reason === "refusal") throw new Error("AI ปฏิเสธการอ่านไฟล์นี้");
    var out = "";
    (msg.content || []).forEach(function(b){ if(b.type === "text") out += b.text; });
    var parsed;
    try{ parsed = JSON.parse(out); }catch(err){ throw new Error("AI ตอบกลับไม่เป็นรูปแบบที่ตกลงไว้"); }

    var v = function(x){ x = +x; return (isFinite(x) && x >= 0) ? Math.round(x * 100) / 100 : null; };   // -1 = ว่าง
    var meta = {}, M = parsed.meta || {};
    ["terms", "rate", "sh", "shx", "inst", "loan"].forEach(function(k){ var x = v(M[k]); if(x !== null) meta[k] = x; });
    var no = String(M.no || "").replace(/[^0-9]/g, ""), nm = String(M.name || "").replace(/\s+/g, " ").trim();
    if(no) meta.no = no;
    if(nm) meta.name = nm;
    var rows = (parsed.rows || []).filter(function(r){ return r && +r.n >= 1; }).map(function(r){
      var o = {n: Math.round(+r.n)};
      ["m", "pri", "int", "sh", "shx", "bal"].forEach(function(k){ var x = v(r[k]); if(x !== null) o[k] = x; });
      return o;
    });
    return JSON.stringify({meta: meta, rows: rows, used: used, limit: AI_DAILY_MAX});
  }catch(err){
    return JSON.stringify({error: String((err && err.message) || err)});
  }
}

/* นับโควตารายวัน */
function bumpQuota_(){
  var k = "AI_USED_" + Utilities.formatDate(new Date(), TZ, "yyyyMMdd");
  var n = (+prop_(k) || 0) + 1;
  setProp_(k, String(n));
  return n;
}

/* ============ เมนูในหน้า Sheet ============ */
function onOpen(){
  SpreadsheetApp.getUi().createMenu("กบข.นข.")
    .addItem("1) สร้างชีททั้งหมด", "menuInit")
    .addItem("2) อัปเดตชีทอ่านง่ายจากข้อมูลล่าสุด", "menuBuild")
    .addItem("3) เช็คว่าระบบพร้อมใช้หรือยัง", "menuCheck")
    .addSeparator()
    .addItem("ตั้งค่ารหัสเชื่อมต่อ (REMOTE_TOKEN)", "menuToken")
    .addItem("ตั้งค่ากุญแจ AI (AI_KEY)", "menuKey")
    .addSeparator()
    .addItem("สำรองข้อมูลเป็นไฟล์ JSON ใน Drive", "menuBackup")
    .addItem("คัดลอกไฟล์สำรองไปทุกโฟลเดอร์ให้ครบ", "menuBkSync")
    .addToUi();
}

function menuInit(){
  dataSheet_(true);
  buildSheets();
  SpreadsheetApp.getUi().alert("สร้างชีทเรียบร้อย\n\nขั้นต่อไป: ตั้งรหัสเชื่อมต่อและกุญแจ AI ในเมนูเดียวกัน "
    + "แล้วกลับไปที่หน้าโปรแกรม กด «นำเข้า» ไฟล์ JSON สำรอง เพื่อยัดข้อมูลเข้า Sheets ครั้งแรก");
}

function menuBuild(){ SpreadsheetApp.getUi().alert(buildSheets()); }

function menuCheck(){
  var d, n = 0, err = "";
  try{ d = readAll_(); n = d.db.members.length; }catch(e){ err = String(e.message || e); }
  SpreadsheetApp.getUi().alert(
    "สถานะระบบ\n\n"
    + "• ชีทข้อมูล: " + (dataSheet_(false) ? "มีแล้ว" : "ยังไม่มี — กด «1) สร้างชีททั้งหมด»") + "\n"
    + "• ข้อมูลในชีท: " + (err ? "อ่านไม่ได้ (" + err + ")" : n + " สมาชิก") + "\n"
    + "• รหัสเชื่อมต่อ: " + (token_() ? "ตั้งแล้ว" : "ยังไม่ได้ตั้ง") + "\n"
    + "• AI: " + (aiKey_() ? "พร้อมใช้" : "ยังไม่ได้ใส่กุญแจ") + "\n"
    + "• ใช้ AI วันนี้: " + (+prop_("AI_USED_" + Utilities.formatDate(new Date(), TZ, "yyyyMMdd")) || 0)
    + " / " + AI_DAILY_MAX + " ครั้ง\n\n"
    + "อย่าลืม: ทุกครั้งที่แก้ Code.gs ต้อง Deploy → Manage deployments → ✏️ → New version → Deploy");
}

function menuToken(){
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt("รหัสเชื่อมต่อ (REMOTE_TOKEN)",
    "ตั้งรหัสยาว ๆ เดาไม่ได้ แล้วบอกเฉพาะกรรมการที่ต้องใช้\nรหัสปัจจุบัน: " + (token_() ? "ตั้งไว้แล้ว" : "ยังไม่ได้ตั้ง"),
    ui.ButtonSet.OK_CANCEL);
  if(r.getSelectedButton() !== ui.Button.OK) return;
  var v = r.getResponseText().trim();
  if(v.length < 12){ ui.alert("สั้นเกินไป ควรยาวอย่างน้อย 12 ตัวอักษร"); return; }
  setProp_("REMOTE_TOKEN", v);
  ui.alert("ตั้งรหัสแล้ว — ห้ามนำรหัสนี้ไปใส่ในไฟล์ที่เปิดสาธารณะ เช่น GitHub");
}

function menuKey(){
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt("กุญแจ AI (AI_KEY)",
    "วาง API key ของ Anthropic ขึ้นต้นด้วย sk-ant-\nสถานะ: " + (aiKey_() ? "ใส่ไว้แล้ว" : "ยังไม่ได้ใส่"),
    ui.ButtonSet.OK_CANCEL);
  if(r.getSelectedButton() !== ui.Button.OK) return;
  var v = r.getResponseText().trim();
  if(!v){ ui.alert("ไม่ได้ใส่อะไรมา"); return; }
  setProp_("AI_KEY", v);
  ui.alert("ใส่กุญแจแล้ว ลองกด «3) เช็คว่าระบบพร้อมใช้หรือยัง» อีกครั้ง");
}

function menuBkSync(){ SpreadsheetApp.getUi().alert(syncBackupFolders()); }
function menuBackup(){
  var txt = JSON.stringify(readPacked_());
  var name = "kbk-backup-" + Utilities.formatDate(new Date(), TZ, "yyyyMMdd-HHmm") + ".json";
  var f = DriveApp.createFile(name, txt, MimeType.PLAIN_TEXT);
  SpreadsheetApp.getUi().alert("สำรองแล้ว\n\nไฟล์: " + name + "\nอยู่ใน Drive ของคุณ\n\n" + f.getUrl());
}
