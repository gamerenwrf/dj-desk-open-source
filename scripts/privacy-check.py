#!/usr/bin/env python3
"""Check tracked release files for common privacy hazards; never print secret values."""
import os
import re
import struct
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKIP = {".git", "node_modules", "dist", ".wrangler", "__pycache__", "test-results", "playwright-report"}
ALLOWED_IMAGES = {"docs/screenshots/desktop.png", "docs/screenshots/mobile.png"}
FIXTURE = "tests/fixtures/traktor-synthetic.nml"
PATTERNS = {
    "email address": re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
    "private key": re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
    "provider credential": re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|sk-[A-Za-z0-9_-]{25,}|AKIA[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{15,})"),
    "local user path": re.compile(r"(?:[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s]+|/(?:Users|home)/[^/\s]+)",re.I),
    "phone number": re.compile(r"(?<!\d)(?:\+7|\+1)\s*\(?\d{3}\)?[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}(?!\d)"),
}
def files():
    r=subprocess.run(["git","-C",str(ROOT),"rev-parse","--show-toplevel"],capture_output=True,text=True)
    if r.returncode==0 and Path(r.stdout.strip()).resolve()==ROOT:
        out=subprocess.check_output(["git","-C",str(ROOT),"ls-files","-z"])
        return [ROOT/os.fsdecode(x) for x in out.split(b"\0") if x]
    result=[]
    for base,dirs,names in os.walk(ROOT):
        dirs[:]=[d for d in dirs if d not in SKIP]
        result.extend(Path(base)/n for n in names)
    return result
def validate_png(data):
    if data[:8]!=b"\x89PNG\r\n\x1a\n": return False
    pos=8
    while pos+12<=len(data):
        size,kind=struct.unpack(">I4s",data[pos:pos+8])
        if kind not in {b"IHDR",b"PLTE",b"IDAT",b"IEND",b"tRNS"} or pos+size+12>len(data): return False
        pos+=size+12
        if kind==b"IEND": return pos==len(data)
    return False
def main():
    issues=[]; count=0
    for p in files():
        name=p.relative_to(ROOT).as_posix()
        if p.is_symlink() or not p.is_file():
            issues.append((name,"not a regular file"));continue
        count+=1
        if name in ALLOWED_IMAGES:
            if not validate_png(p.read_bytes()): issues.append((name,"unexpected PNG metadata or invalid structure"))
            continue
        if name==FIXTURE:
            pass
        elif p.name.startswith((".env",".dev.vars")) or p.suffix.lower() not in {".md",".ts",".tsx",".css",".html",".json",".jsonc",".mjs",".py",".sql",".yml",".yaml"} and p.name not in {".gitignore","LICENSE"}:
            issues.append((name,"unapproved file type or secret file"));continue
        if p.suffix.lower()==".json" and p.name not in {"package.json","package-lock.json","tsconfig.json","tsconfig.worker.json"}:
            issues.append((name,"unexpected JSON (possible export)"));continue
        try: text=p.read_text(encoding="utf-8")
        except UnicodeError: issues.append((name,"binary content"));continue
        # The scanner includes regular expression syntax rather than actual identity data.
        if name=="scripts/privacy-check.py":continue
        for label,pat in PATTERNS.items():
            if pat.search(text):issues.append((name,label))
    if issues:
        for name,label in issues: print(f"BLOCK: {name}: {label}")
        print(f"Privacy check failed: {len(issues)} finding(s). Inspect locally; do not post values.")
        return 1
    print(f"Privacy check passed for {count} files. Manual review is still required.")
    return 0
if __name__=="__main__": raise SystemExit(main())
