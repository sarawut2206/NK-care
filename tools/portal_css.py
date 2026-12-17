# -*- coding: utf-8 -*-
"""สร้าง CSS ของเอกสาร (ใบเสร็จ/ใบสรุป/สรุปสถานะ) สำหรับหน้า member-portal.html จาก CSS ของ index.html
   รันใหม่ทุกครั้งที่แก้หน้าตาเอกสารใน index.html:  python tools/portal_css.py
   ผลลัพธ์ใส่ระหว่าง /*DOC-CSS-BEGIN*/ และ /*DOC-CSS-END*/ ใน member-portal.html"""
import io, re, sys, os
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
html = io.open(os.path.join(root, "index.html"), encoding="utf-8").read()
css = "\n".join(re.findall(r"<style[^>]*>(.*?)</style>", html, re.S))
css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)

def rules(t):
    i, n, out = 0, len(t), []
    while i < n:
        j = t.find("{", i)
        if j < 0: break
        sel = t[i:j].strip(); d = 1; k = j + 1
        while k < n and d:
            d += (t[k] == "{") - (t[k] == "}"); k += 1
        out.append((sel, t[j + 1:k - 1])); i = k
    return out

R = rules(css)
TAG = re.compile(r"^(\*|[a-z][a-z0-9]*)(\s*[>+ ]\s*[a-z][a-z0-9]*)*$")
OKTAG = {"*", "table", "th", "td", "tr", "img", "b", "strong", "small", "em", "i", "p", "svg", "text"}
DOC = re.compile(r"\.(nwr|nwrc|nwrg|ovp|receipt)\b")
out, root_decl, body_decl = [], "", ""
for sel, body in R:
    if sel.startswith("@"): continue
    if sel == ":root" and not root_decl: root_decl = body; continue
    if sel == "body" and not body_decl: body_decl = body; continue
    keep = []
    for s in [x.strip() for x in sel.split(",")]:
        if not s or s.startswith(("body", "html", ".nwdoc", ".nwstage", ":root")): continue
        if DOC.search(s) or (TAG.match(s) and set(re.split(r"[\s>+]+", s)) <= OKTAG): keep.append(".pdoc " + s)
    if keep: out.append(",".join(keep) + "{" + body.strip() + "}")
vars_ = ";".join(x.strip() for x in root_decl.split(";") if x.strip().startswith("--"))
font = "".join(x.strip() + ";" for x in body_decl.split(";") if re.match(r"\s*(font-family|font-size|line-height|color)\s*:", x))
base = ".pdoc{" + vars_ + ";" + font + "}"
stage = """.pdoc>*{box-sizing:border-box;margin:0!important;border-radius:0!important;box-shadow:none!important;background:#fff}
.pdoc>.receipt{border:0!important;padding:8mm 6mm 8mm 16mm!important}.pdoc>.ovp{padding:8mm 6mm 8mm 16mm!important}
.pdoc .ovp .ov-stack span{color:#fff!important}"""
block = "/*DOC-CSS-BEGIN*/\n" + base + "\n" + "\n".join(out) + "\n" + stage + "\n/*DOC-CSS-END*/"
p = os.path.join(root, "member-portal.html"); s = io.open(p, encoding="utf-8").read()
if "/*DOC-CSS-BEGIN*/" in s:
    s = re.sub(r"/\*DOC-CSS-BEGIN\*/.*?/\*DOC-CSS-END\*/", lambda m: block, s, flags=re.S)
else:
    s = s.replace("</style>", block + "\n</style>", 1)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("rules:", len(out), "bytes:", len(block))
