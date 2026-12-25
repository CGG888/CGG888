#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
prepare-assets.py — build every image the site ships.

Sources are the *real* screenshots that already exist in the local repos, so the
portfolio shows the actual product instead of mockups. Everything is re-encoded
to WebP (quality 82) and capped at 1800px wide, which is 2x the largest size the
grid ever renders.

usage:  python tools/prepare-assets.py
"""
from __future__ import print_function
import os
import sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "docs")
GH = os.path.dirname(ROOT)          # D:\github  — sibling repo working copies

OUT_PROJ = os.path.join(DOCS, "assets", "img", "projects")
OUT_QR = os.path.join(DOCS, "assets", "img", "qr")
OUT_IMG = os.path.join(DOCS, "assets", "img")
BASE = OUT_IMG                     # every generated shot lives under this root

MAXW = 1800
Q = 82

# src  →  dst (relative to docs/)
SHOTS = [
    # OmniIPTV Engine — Rust IPTV gateway (web console screenshots)
    (r"OmniIPTV_Engine\site\assets\screens\overview.webp",  "projects/omni-01.webp"),
    (r"OmniIPTV_Engine\site\assets\screens\channels.webp",  "projects/omni-02.webp"),
    (r"OmniIPTV_Engine\site\assets\screens\status.webp",    "projects/omni-03.webp"),
    (r"OmniIPTV_Engine\site\assets\screens\settings.webp",  "projects/omni-04.webp"),
    # SrcBox — Windows IPTV player
    (r"SrcBox\docs\screenshots\main.png",                 "projects/srcbox-01.webp"),
    (r"SrcBox\docs\screenshots\epg.png",                  "projects/srcbox-02.webp"),
    (r"SrcBox\docs\screenshots\multiscreen.png",          "projects/srcbox-03.webp"),
    (r"SrcBox\docs\screenshots\settings.png",             "projects/srcbox-04.webp"),
    (r"SrcBox\docs\screenshots\web-remote-full-dark.png", "projects/srcbox-05.webp"),
]

# payment QRs live in the workspace root; they are PNG on purpose — a lossy
# re-encode is the one thing that could stop a phone from reading them.
QRS = [
    ("微信收款码.png",   "qr/wechat.png"),
    ("支付宝收款码.png", "qr/alipay.png"),
]


def ensure(p):
    d = os.path.dirname(p)
    if d and not os.path.isdir(d):
        os.makedirs(d)


def kb(path):
    return os.path.getsize(path) / 1024.0


def shoot(src, dst_rel):
    dst = os.path.join(BASE, dst_rel.replace("/", os.sep))
    ensure(dst)
    im = Image.open(src)
    im = im.convert("RGB")
    w, h = im.size
    if w > MAXW:
        im = im.resize((MAXW, max(1, round(h * MAXW / float(w)))), Image.LANCZOS)
    im.save(dst, "WEBP", quality=Q, method=6)
    print("  %-42s %5dx%-5d -> %5dx%-5d  %7.1f KB  (%s)"
          % (os.path.basename(dst_rel), w, h, im.size[0], im.size[1], kb(dst), dst_rel))


def qr(src, dst_rel):
    dst = os.path.join(BASE, dst_rel.replace("/", os.sep))
    ensure(dst)
    im = Image.open(src)
    if im.mode != "RGB":
        im = im.convert("RGB")
    w, h = im.size
    cap = 1000
    if max(w, h) > cap:
        s = cap / float(max(w, h))
        im = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
    im.save(dst, "PNG", optimize=True)
    print("  %-42s %5dx%-5d -> %5dx%-5d  %7.1f KB  (%s)"
          % (os.path.basename(dst_rel), w, h, im.size[0], im.size[1], kb(dst), dst_rel))
    return dst


def og_card(dst):
    """1200x630 Open Graph card in the Liquid Glass key: warm paper ground, ink
    type, and a deep-sea panel carrying a glass capsule so the style reads at a
    glance."""
    from PIL import ImageDraw, ImageFont

    W, H = 1200, 630
    PAPER = (243, 242, 237)     # --paper  #f3f2ed
    INK = (32, 41, 41)          # --ink    #202929
    SCENE = (37, 65, 74)        # --scene  #25414a
    MIST = (228, 239, 235)      # --mist   #e4efeb
    FOCUS = (85, 123, 121)      # --focus  #557b79
    MUTED = (85, 96, 95)

    im = Image.new("RGB", (W, H), PAPER)
    d = ImageDraw.Draw(im)

    def pick(*cands):
        for c in cands:
            if c and os.path.isfile(c):
                return c
        raise SystemExit("no usable font among %s" % (cands,))

    WINFONTS = r"C:\Windows\Fonts"
    han = ImageFont.truetype(pick(os.path.join(WINFONTS, "msyhbd.ttc"),
                                 os.path.join(WINFONTS, "simhei.ttf"),
                                 os.path.join(WINFONTS, "simsun.ttc")), 64)
    han_s = ImageFont.truetype(pick(os.path.join(WINFONTS, "msyh.ttc"),
                                   os.path.join(WINFONTS, "simsun.ttc")), 26)
    mono = ImageFont.truetype(pick(os.path.join(WINFONTS, "consola.ttf"),
                                  os.path.join(WINFONTS, "cour.ttf")), 18)

    M = 72
    d.text((M, 62), "MTOO.VIP", font=mono, fill=FOCUS)
    d.text((M, 96), "CGG888", font=mono, fill=MUTED)

    d.text((M - 2, 168), "把信号，", font=han, fill=INK)
    d.text((M - 2, 248), "搬回自己家。", font=han, fill=INK)
    d.text((M, 356), "IPTV 网关 · 播放器 · 自托管工具", font=han_s, fill=MUTED)

    d.line([(M, 470), (M + 380, 470)], fill=(32, 41, 41, 40), width=1)
    d.text((M, 492), "两个开源项目 · 代码全部公开", font=han_s, fill=INK)
    d.text((M, 536), "OPEN SOURCE · NO ADS · NO ACCOUNTS", font=mono, fill=MUTED)

    # deep-sea panel with contour lines and a glass capsule on top
    px, py, pw, ph = 660, 72, 468, 486
    d.rounded_rectangle([px, py, px + pw, py + ph], radius=36, fill=SCENE)
    for i in range(7):
        y0 = py + 60 + i * 62
        d.line([(px + 24, y0), (px + pw - 24, y0 - 18 + (i % 3) * 12)], fill=(199, 228, 229), width=1)
    d.rounded_rectangle([px + 96, py + 208, px + pw - 96, py + 268], radius=30,
                        fill=(255, 255, 255), outline=(255, 255, 255), width=1)
    d.rounded_rectangle([px + 96, py + 208, px + pw - 96, py + 268], radius=30,
                        fill=(243, 242, 237))
    d.rounded_rectangle([px + 96, py + 208, px + pw - 96, py + 268], radius=30,
                        outline=(255, 255, 255), width=2)
    d.text((px + pw / 2, py + 238), "LIQUID GLASS", font=mono, fill=SCENE, anchor="mm")

    ensure(dst)
    im.save(dst, "PNG", optimize=True)
    print("  %-42s %5dx%-5d -> %5dx%-5d  %7.1f KB  (og card)"
          % ("(generated)", W, H, W, H, kb(dst)))


def main():
    print("· project shots")
    for rel, dst in SHOTS:
        src = os.path.join(GH, rel)
        if not os.path.isfile(src):
            print("  ! missing source: %s" % src)
            continue
        shoot(src, dst)

    print("· payment QRs")
    for rel, dst in QRS:
        src = os.path.join(ROOT, rel)
        if not os.path.isfile(src):
            print("  ! missing source: %s" % src)
            continue
        qr(src, dst)

    print("· open graph")
    og_card(os.path.join(OUT_IMG, "og.png"))

    contact_sheet()
    print("· done")


def contact_sheet():
    """One labelled overview of every shot, for a fast human eyeball.
       Written to tools/ so it never ships with the site."""
    from PIL import ImageDraw, ImageFont
    files = sorted(os.listdir(OUT_PROJ))
    if not files:
        return
    cols, cw, ch, pad, cap = 4, 420, 250, 14, 22
    rows = (len(files) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * (cw + pad) + pad, rows * (ch + cap + pad) + pad), (11, 13, 16))
    d = ImageDraw.Draw(sheet)
    f = ImageFont.truetype(os.path.join(r"C:\Windows\Fonts", "consola.ttf"), 17)
    for i, name in enumerate(files):
        im = Image.open(os.path.join(OUT_PROJ, name)).convert("RGB")
        im.thumbnail((cw, ch), Image.LANCZOS)
        x = pad + (i % cols) * (cw + pad)
        y = pad + (i // cols) * (ch + cap + pad)
        sheet.paste(im, (x, y + (ch - im.size[1]) // 2))
        d.text((x, y + ch + 4), name, font=f, fill=(86, 200, 216))
    out = os.path.join(ROOT, "tools", "_contact-sheet.png")
    sheet.save(out, "PNG", optimize=True)
    print("  contact sheet -> %s (%d shots)" % (os.path.relpath(out, ROOT), len(files)))


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--og-only":
        # redraw just the share card; project shots are left exactly as published
        og_card(os.path.join(OUT_IMG, "og.png"))
    else:
        main()
