#!/usr/bin/env python3
"""
Generador de portadas virales HD (1280x720) con Pillow para DiarioPH.
Adaptado del plugin WordPress tg-video-news-poster.
"""

import io
import json
import os
import re
import sys
import urllib.request

try:
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
except ImportError:
    Image = None


COVER_PALETTES = {
    "viral_red": {
        "badge_bg": (255, 46, 76),
        "badge_fg": (255, 255, 255),
        "accent": (255, 214, 0),
    },
    "curious_yellow": {
        "badge_bg": (255, 184, 0),
        "badge_fg": (17, 24, 39),
        "accent": (255, 224, 102),
    },
    "science_cyan": {
        "badge_bg": (0, 212, 255),
        "badge_fg": (15, 23, 42),
        "accent": (103, 232, 249),
    },
    "neon_purple": {
        "badge_bg": (139, 92, 246),
        "badge_fg": (255, 255, 255),
        "accent": (244, 114, 182),
    },
}


def _find_pillow_font(size: int):
    candidates = [
        "C:/Windows/Fonts/impact.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/segoeuib.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                continue
    return ImageFont.load_default()


def _strip_emojis_for_ttf(text: str) -> str:
    cleaned = re.sub(r"[\U00010000-\U0010ffff\u2600-\u27bf\ufe00-\ufe0f]", "", text or "")
    return re.sub(r"\s+", " ", cleaned).strip()


def _cover_crop_resize(src_img, target_w: int, target_h: int):
    sw, sh = src_img.size
    src_ratio = sw / max(1, sh)
    dst_ratio = target_w / max(1, target_h)
    if src_ratio > dst_ratio:
        bg_h = target_h
        bg_w = max(target_w, int(target_h * src_ratio))
    else:
        bg_w = target_w
        bg_h = max(target_h, int(target_w / src_ratio))
    resized = src_img.resize((bg_w, bg_h), Image.Resampling.LANCZOS)
    left = max(0, (bg_w - target_w) // 2)
    top = max(0, (bg_h - target_h) // 2)
    return resized.crop((left, top, left + target_w, top + target_h))


def _load_source_image(thumb_source: str):
    if not thumb_source:
        return None
    if os.path.exists(thumb_source):
        return Image.open(thumb_source).convert("RGB")
    if thumb_source.startswith("http://") or thumb_source.startswith("https://"):
        req = urllib.request.Request(
            thumb_source,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36"
            },
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            return Image.open(io.BytesIO(resp.read())).convert("RGB")
    return None


def generate_viral_cover_pillow(
    thumb_source: str,
    output_path: str,
    hook_text: str,
    badge_text: str,
    style: str = "viral_red",
    duration: str = "",
    show_play: bool = True,
) -> str:
    """Genera portada HD 1280x720 en Pillow adaptando videos verticales, cuadrados u horizontales."""
    if Image is None:
        raise RuntimeError("Pillow (PIL) no está instalado en Python.")

    width, height = 1280, 720
    palette = COVER_PALETTES.get(style, COVER_PALETTES["viral_red"])

    src_img = None
    try:
        src_img = _load_source_image(thumb_source)
    except Exception:
        src_img = None

    if src_img is not None:
        sw, sh = src_img.size
        src_ratio = sw / max(1, sh)

        # Fondo cover desenfocado
        bg_cropped = _cover_crop_resize(src_img, width, height).filter(ImageFilter.GaussianBlur(radius=22))
        dark_layer = Image.new("RGBA", (width, height), (8, 12, 22, 110))
        canvas = Image.alpha_composite(bg_cropped.convert("RGBA"), dark_layer)

        # Primer plano nítido adaptado si es vertical/cuadrado o cover limpio si es panorámico
        if src_ratio < 1.35:
            fg_h = int(height * 0.90)
            fg_w = max(1, int(fg_h * src_ratio))
            fg = src_img.resize((fg_w, fg_h), Image.Resampling.LANCZOS)
            fx = (width - fg_w) // 2
            fy = (height - fg_h) // 2

            shadow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
            sdraw = ImageDraw.Draw(shadow)
            sdraw.rounded_rectangle([fx - 8, fy - 8, fx + fg_w + 8, fy + fg_h + 8], radius=22, fill=(0, 0, 0, 150))
            canvas = Image.alpha_composite(canvas, shadow.filter(ImageFilter.GaussianBlur(radius=8)))
            canvas.paste(fg, (fx, fy))

            bdraw = ImageDraw.Draw(canvas)
            bdraw.rectangle([fx, fy, fx + fg_w, fy + fg_h], outline=(255, 255, 255, 110), width=3)
        else:
            canvas = _cover_crop_resize(src_img, width, height).convert("RGBA")
    else:
        # Degradado elegante si no hay fotograma disponible
        canvas = Image.new("RGBA", (width, height), (15, 23, 42, 255))
        gbg = ImageDraw.Draw(canvas)
        accent = palette["badge_bg"]
        for y in range(height):
            t = y / height
            r = int(16 + accent[0] * 0.16 * (1 - t))
            g = int(20 + accent[1] * 0.16 * (1 - t))
            b = int(38 + accent[2] * 0.20 * (1 - t))
            gbg.line([(0, y), (width, y)], fill=(r, g, b, 255))

    # Degradado inferior oscuro para contraste del titular
    grad = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(grad)
    start_y = int(height * 0.44)
    for y in range(start_y, height):
        p = (y - start_y) / (height - start_y)
        alpha = int(min(232, (p ** 1.25) * 232))
        gdraw.line([(0, y), (width, y)], fill=(6, 9, 18, alpha))
    canvas = Image.alpha_composite(canvas, grad)

    draw = ImageDraw.Draw(canvas)

    # Botón Play central semitransparente
    if show_play:
        cx, cy, r = width // 2, int(height * 0.41), 40
        draw.ellipse([cx - r - 4, cy - r - 4, cx + r + 4, cy + r + 4], fill=(*palette["badge_bg"], 125))
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(15, 23, 42, 130))
        off = 15
        draw.polygon([(cx - 6, cy - off), (cx - 6, cy + off), (cx + 18, cy)], fill=(255, 255, 255, 220))

    # Cintillo superior izquierdo con icono rayo
    clean_badge = _strip_emojis_for_ttf(badge_text).upper() or "CURIOSIDADES"
    badge_font = _find_pillow_font(28)
    bbox = draw.textbbox((0, 0), clean_badge, font=badge_font)
    bw = (bbox[2] - bbox[0]) + 76
    bh = (bbox[3] - bbox[1]) + 28
    bx, by = 44, 36
    draw.rounded_rectangle([bx + 4, by + 6, bx + bw + 4, by + bh + 6], radius=14, fill=(0, 0, 0, 140))
    draw.rounded_rectangle([bx, by, bx + bw, by + bh], radius=14, fill=(*palette["badge_bg"], 255))
    ix, iy = bx + 26, by + bh // 2
    draw.polygon(
        [(ix + 4, iy - 12), (ix - 6, iy + 1), (ix + 1, iy + 1), (ix - 3, iy + 12), (ix + 8, iy - 2), (ix + 2, iy - 2)],
        fill=(*palette["badge_fg"], 255),
    )
    draw.text((bx + 48, by + 11), clean_badge, font=badge_font, fill=(*palette["badge_fg"], 255))

    # Chip de duración arriba a la derecha
    if duration:
        dur_label = f"VIDEO {duration}"
        dfont = _find_pillow_font(22)
        db = draw.textbbox((0, 0), dur_label, font=dfont)
        dw = (db[2] - db[0]) + 36
        dh = 46
        dx = width - dw - 44
        draw.rounded_rectangle([dx, by, dx + dw, by + dh], radius=12, fill=(15, 23, 42, 200))
        draw.text((dx + 18, by + 10), dur_label, font=dfont, fill=(255, 255, 255, 255))

    # Titular gancho inferior con contorno negro grueso
    clean_hook = _strip_emojis_for_ttf(hook_text).upper() or "MIRA ESTE VIDEO VIRAL"
    hfont = _find_pillow_font(56)
    words = clean_hook.split()
    lines, cur = [], ""
    for w in words:
        cand = f"{cur} {w}".strip()
        if draw.textlength(cand, font=hfont) > width - 130 and cur:
            lines.append(cur)
            cur = w
        else:
            cur = cand
    if cur:
        lines.append(cur)
    lines = lines[:2]

    line_h = 70
    start_hy = height - 48 - len(lines) * line_h
    for idx, line in enumerate(lines):
        lw = draw.textlength(line, font=hfont)
        lx = (width - lw) / 2
        ly = start_hy + idx * line_h
        fill = (*palette["accent"], 255) if (len(lines) > 1 and idx == 0) else (255, 255, 255, 255)
        draw.text((lx, ly), line, font=hfont, fill=fill, stroke_width=6, stroke_fill=(0, 0, 0, 255))

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    canvas.convert("RGB").save(output_path, format="JPEG", quality=92)
    return output_path


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "Se requiere la ruta del archivo JSON de configuración."}))
        sys.exit(1)

    cfg_path = sys.argv[1]
    try:
        with open(cfg_path, "r", encoding="utf-8-sig") as f:
            cfg = json.load(f)

        out = generate_viral_cover_pillow(
            thumb_source=cfg.get("thumb_source", ""),
            output_path=cfg["output_path"],
            hook_text=cfg.get("hook_text", "MIRA ESTE VIDEO VIRAL"),
            badge_text=cfg.get("badge_text", "CURIOSIDADES"),
            style=cfg.get("style", "viral_red"),
            duration=cfg.get("duration", ""),
            show_play=bool(cfg.get("show_play", True)),
        )
        print(json.dumps({"ok": True, "output_path": out}, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        sys.exit(1)


if __name__ == "__main__":
    main()
