#!/usr/bin/env python3
# [INPUT]: 依赖 assets/icon-source.png（imagegen 生成的 B 版 1254 像素母版）；依赖 numpy、pillow
# [OUTPUT]: 写出 assets/icon-macos.png、assets/icon-windows.png 与 .nsh/icon-preview.png 尺寸预览
# [POS]: scripts 的图标构建器。nsh.json 的 icon 引用它的两张产物，NSH 打包时再转 icns 与 ico。
#        macOS 版用 n=5 超椭圆，主体 824 像素居中并带阴影；Windows 版主体 960 像素，加粗线条以适配 16～64 像素。
# [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
# 运行：uv run --no-project --script scripts/build-icons.py
# /// script
# requires-python = ">=3.10"
# dependencies = [
#   "numpy>=1.26",
#   "pillow>=10.4",
# ]
# ///
"""Build the BlueAT app icons and actual-size preview from icon-source.png."""

import argparse
import json
from math import isqrt
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

CANVAS = 1024
MAC_BODY = 824
MAC_EXPONENT = 5
MAC_SHADOW_OFFSET = 10
MAC_SHADOW_RADIUS = 20
MAC_SHADOW_OPACITY = 0.30
WINDOWS_BODY = 960
WINDOWS_RADIUS = round(WINDOWS_BODY * 0.08)
PREVIEW_SIZES = (16, 32, 64, 128, 256)

REFERENCE_SIZE = (1254, 1254)
REFERENCE_CENTER = (625.0, 623.5)
REFERENCE_BODY = 980
REFERENCE_LED = (950, 297)
REFERENCE_PINS = (
    (458, 647), (544, 647), (625, 647), (708, 647), (793, 647),
    (504, 727), (586, 727), (668, 727), (750, 727),
)


def pixel_grid():
    axis = np.arange(CANVAS, dtype=np.float32) + 0.5 - CANVAS / 2
    return np.meshgrid(axis, axis)


def squircle_distance(x, y):
    half = MAC_BODY / 2
    u = np.abs(x) / half
    v = np.abs(y) / half
    level = u**MAC_EXPONENT + v**MAC_EXPONENT - 1
    gradient = MAC_EXPONENT * np.hypot(u ** (MAC_EXPONENT - 1), v ** (MAC_EXPONENT - 1))
    return half * level / np.maximum(gradient, 1e-3)


def windows_distance(x, y):
    straight = WINDOWS_BODY / 2 - WINDOWS_RADIUS
    u = np.abs(x) - straight
    v = np.abs(y) - straight
    return np.hypot(np.maximum(u, 0), np.maximum(v, 0)) + np.minimum(
        np.maximum(u, v), 0
    ) - WINDOWS_RADIUS


def coverage(x, y, distance):
    center = distance(x, y)
    edge = np.abs(center) < 1
    result = (center <= 0).astype(np.float32)
    # 只对穿过轮廓的像素做八倍面积采样。
    counts = np.zeros(np.count_nonzero(edge), dtype=np.int16)
    edge_x, edge_y = x[edge], y[edge]
    offsets = (np.arange(8, dtype=np.float32) + 0.5) / 8 - 0.5
    for dy in offsets:
        for dx in offsets:
            counts += distance(edge_x + dx, edge_y + dy) <= 0
    result[edge] = counts / offsets.size**2
    return center, result


def pixels(values):
    return np.clip(np.rint(values), 0, 255).astype(np.uint8)


def mix(background, foreground, weight):
    return background + (foreground - background) * weight[..., None]


def reference_coordinates(x, y, scale):
    return x / scale + REFERENCE_CENTER[0], y / scale + REFERENCE_CENTER[1]


def sample(reference, u, v):
    ix = np.floor(u).astype(np.int32)
    iy = np.floor(v).astype(np.int32)
    fx = (u - ix).astype(np.float32)[..., None]
    fy = (v - iy).astype(np.float32)[..., None]
    top = reference[iy, ix] * (1 - fx) + reference[iy, ix + 1] * fx
    bottom = reference[iy + 1, ix] * (1 - fx) + reference[iy + 1, ix + 1] * fx
    return top * (1 - fy) + bottom * fy


def mac_face(reference, x, y):
    u, v = reference_coordinates(x, y, MAC_BODY / REFERENCE_BODY)
    u -= REFERENCE_CENTER[0]
    v -= REFERENCE_CENTER[1]
    # 平滑延展原图的面板内区，使新轮廓取样只经过深色金属。
    radial = (np.abs(u / 438) ** 4 + np.abs(v / 438) ** 4) ** 0.25
    stretch = np.maximum(radial - 0.92, 0)
    capped = 0.92 + 0.08 * (1 - np.exp(-stretch / 0.08))
    ratio = np.minimum(capped / np.maximum(radial, 1e-6), 1)
    face = sample(reference, u * ratio + REFERENCE_CENTER[0], v * ratio + REFERENCE_CENTER[1])
    softened = Image.fromarray(pixels(face)).filter(ImageFilter.GaussianBlur(2.8))
    return mix(face, np.asarray(softened), np.clip((radial - 0.94) / 0.18, 0, 1))


def housing(face, x, y, distance, width, grain_strength):
    depth = np.maximum(-distance, 0)
    position = np.clip(depth / width, 0, 1)
    profile = np.interp(
        position,
        (0, 0.08, 0.24, 0.66, 0.84, 0.92, 1),
        (51, 65, 88, 77, 90, 99, 49),
    )
    light = np.clip(0.49 - (0.30 * x + 0.77 * y) / CANVAS, 0, 1)
    rim = profile + 34 * light * np.sin(position * np.pi)
    if grain_strength:
        rng = np.random.default_rng(578)
        rim += grain_strength * rng.standard_normal(x.shape)
    rim_rgb = rim[..., None] + np.array((-1, 2, 8))
    falloff = np.exp(-np.maximum(depth - width, 0) / 7)
    face = face * (1 - 0.19 * falloff[..., None])
    return mix(rim_rgb, face, np.clip((depth - width + 0.9) / 1.8, 0, 1))


def body_image(rgb, coverage_map):
    alpha = pixels(255 * coverage_map)
    rgb = pixels(rgb)
    rgb[alpha == 0] = 0
    return Image.fromarray(np.dstack((rgb, alpha)))


def shifted_mask(mask, y_offset):
    shifted = Image.new("L", mask.size)
    shifted.paste(mask, (0, y_offset))
    return shifted


def mac_icon(reference, x, y):
    distance, area = coverage(x, y, squircle_distance)
    face = mac_face(reference, x, y)
    body = body_image(housing(face, x, y, distance, width=16, grain_strength=1.35), area)
    shadow_mask = shifted_mask(body.getchannel("A"), MAC_SHADOW_OFFSET)
    shadow_mask = shadow_mask.filter(ImageFilter.GaussianBlur(MAC_SHADOW_RADIUS))
    shadow = Image.new("RGBA", body.size)
    shadow.putalpha(shadow_mask.point(lambda opacity: round(opacity * MAC_SHADOW_OPACITY)))
    return Image.alpha_composite(shadow, body)


def spread_line(mask, radius):
    # 沿各方向等距加粗，保留信号弧的圆端。
    height, width = mask.shape
    padded = np.pad(mask, radius)
    grown = np.zeros_like(mask)
    for dy in range(-radius, radius + 1):
        reach = isqrt(radius**2 - dy**2)
        top = radius + dy
        for dx in range(-reach, reach + 1):
            left = radius + dx
            np.maximum(grown, padded[top:top + height, left:left + width], out=grown)
    return grown


def windows_emblem(reference, x, y):
    # 按原图金属明度提取接头与信号弧，按原触点中心绘制干净的圆。
    scale = WINDOWS_BODY / REFERENCE_BODY * 1.045
    u, v = reference_coordinates(x, y, scale)
    brightness = sample(reference, u, v).mean(axis=2)
    mark_area = (u > 335) & (u < 913) & (v > 390) & (v < 837)
    silver = np.clip((brightness - 76) / 64, 0, 1) * mark_area
    pin_area = np.zeros_like(mark_area)
    pins = np.zeros_like(silver)
    for pin_x, pin_y in REFERENCE_PINS:
        pin_distance = np.hypot(u - pin_x, v - pin_y)
        pin_area |= pin_distance <= 29
        np.maximum(pins, np.clip((21 - pin_distance) * scale + 0.5, 0, 1), out=pins)

    line = silver * ~pin_area * 255
    arcs = spread_line(pixels(line * (v < 546)), radius=7)
    # 加大波纹与接头间距，防止两部分在 16 px 连成一块。
    arcs = np.asarray(shifted_mask(Image.fromarray(arcs), -28))
    connector = spread_line(pixels(line * (v >= 546)), radius=11)
    outline = Image.fromarray(np.maximum(arcs, connector)).filter(ImageFilter.GaussianBlur(0.8))
    combined = Image.fromarray(np.maximum(np.asarray(outline), pixels(pins * 255)))
    shadow = shifted_mask(combined, 4).filter(ImageFilter.GaussianBlur(4))
    return np.asarray(outline) / 255, pins, np.asarray(shadow) / 255


def windows_led(face, x, y):
    led_x = (REFERENCE_LED[0] - REFERENCE_CENTER[0]) * WINDOWS_BODY / REFERENCE_BODY
    led_y = (REFERENCE_LED[1] - REFERENCE_CENTER[1]) * WINDOWS_BODY / REFERENCE_BODY
    dx, dy = x - led_x, y - led_y
    distance = np.hypot(dx, dy)
    glow = 0.36 * np.exp(-0.5 * (distance / 29) ** 2)
    face = mix(face, np.array((1, 82, 205)), glow)
    socket = np.clip((34 - distance) / 1.5 + 0.5, 0, 1)
    face = mix(face, np.array((9, 30, 67)), socket)
    aperture = np.clip((26 - distance) + 0.5, 0, 1)
    highlight = np.exp(-0.5 * (((dx + 5) / 13) ** 2 + ((dy + 6) / 13) ** 2))
    emitter = mix(np.array((7, 119, 250)), np.array((168, 250, 255)), highlight)
    return mix(face, emitter, aperture)


def windows_icon(reference, x, y):
    distance, area = coverage(x, y, windows_distance)
    grade = np.clip(0.61 - y / CANVAS * 0.48 - (x / CANVAS) ** 2 * 0.52, 0, 1)
    face = mix(np.array((25, 27, 32)), np.array((58, 61, 68)), grade)
    line, pins, shadow = windows_emblem(reference, x, y)
    face *= 1 - 0.34 * shadow[..., None]
    silver_grade = np.clip(0.65 - y / 1800 + 0.085 * np.cos(x / 100), 0, 1)
    silver = mix(np.array((178, 182, 188)), np.array((239, 241, 244)), silver_grade)
    contacts = mix(np.array((117, 122, 130)), np.array((186, 191, 200)), silver_grade)
    face = mix(face, silver, line)
    face = mix(face, contacts, pins)
    face = windows_led(face, x, y)
    return body_image(housing(face, x, y, distance, width=12, grain_strength=0), area)


def render_at(icon, size):
    return icon.resize((size, size), Image.Resampling.LANCZOS)


def preview_sheet(icons):
    panel_width, panel_height = 620, 344
    sheet = Image.new("RGB", (panel_width * 2, panel_height * 2))
    draw = ImageDraw.Draw(sheet)
    title_font = ImageFont.load_default(size=18)
    size_font = ImageFont.load_default(size=13)
    slot_widths = [max(54, size + 16) for size in PREVIEW_SIZES]
    thumb_sets = [[render_at(icon, size) for size in PREVIEW_SIZES] for _, icon in icons]
    backgrounds = (("White", "#ffffff", "#22262c"), ("#1e1e1e", "#1e1e1e", "#f0f0f0"))

    for row, (backdrop, background, foreground) in enumerate(backgrounds):
        top = row * panel_height
        for col, ((name, _), thumbs) in enumerate(zip(icons, thumb_sets)):
            left = col * panel_width
            draw.rectangle((left, top, left + panel_width - 1, top + panel_height - 1), fill=background)
            draw.text((left + 20, top + 15), name, fill=foreground, font=title_font)
            draw.text(
                (left + panel_width - 20, top + 18), backdrop,
                fill=foreground, font=size_font, anchor="ra",
            )
            edge = left + (panel_width - sum(slot_widths)) // 2
            for size, slot, thumb in zip(PREVIEW_SIZES, slot_widths, thumbs):
                center = edge + slot // 2
                sheet.paste(thumb, (center - size // 2, top + 174 - size // 2), thumb)
                draw.text((center, top + 319), f"{size} px", fill=foreground, font=size_font, anchor="mt")
                edge += slot
        draw.line(
            (panel_width, top + 12, panel_width, top + panel_height - 13),
            fill="#e4e7ea" if row == 0 else "#404040",
        )
    return sheet


def verify(icon, width, has_shadow):
    rgba = np.asarray(icon)
    alpha = rgba[:, :, 3]
    rgb = rgba[:, :, :3].astype(np.int16)
    corners = alpha[np.ix_([0, -1], [0, -1])].ravel().tolist()
    partial = (alpha > 0) & (alpha < 255)
    gray = (rgb.min(axis=2) >= 128) & (np.ptp(rgb, axis=2) <= 20)
    fringe_count = int(np.count_nonzero(partial & gray))
    body = Image.fromarray(pixels((alpha == 255) * 255)).getbbox()
    visible = icon.getchannel("A").getbbox()
    margin = (CANVAS - width) // 2
    expected = (margin, margin, CANVAS - margin, CANVAS - margin)
    thumb = np.asarray(render_at(icon, 32), dtype=np.int16)
    red, green, blue, thumb_alpha = np.moveaxis(thumb, 2, 0)
    led_pixels = int(np.count_nonzero((blue >= 150) & (blue - red >= 65) & (blue - green >= 25) & (thumb_alpha >= 224)))

    if icon.mode != "RGBA" or icon.size != (CANVAS, CANVAS):
        raise ValueError("Expected a 1024 × 1024 RGBA icon")
    if any(corners) or fringe_count or body != expected or not partial.any():
        raise ValueError(f"Alpha or silhouette check failed: {corners=}, {fringe_count=}, {body=}")
    if has_shadow and (not visible or visible == body or min(visible[:2]) <= 0 or max(visible[2:]) >= CANVAS):
        raise ValueError(f"Expected a visible shadow contained inside the canvas: {visible=}")
    if not has_shadow and visible != body:
        raise ValueError(f"Expected alpha confined to the Windows housing bounds: {visible=}")
    if not has_shadow and led_pixels == 0:
        raise ValueError("Windows LED vanished at 32 px")
    return {
        "body_bbox_xyxy_exclusive": body,
        "nonzero_alpha_bbox_xyxy_exclusive": visible,
        "corner_alphas_tl_tr_bl_br": corners,
        "partially_transparent_pixels": int(partial.sum()),
        "light_gray_fringe_pixels": fringe_count,
        "electric_blue_led_pixels_at_32px": led_pixels,
    }


def main():
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=root / "assets" / "icon-source.png")
    parser.add_argument("--output-dir", type=Path, default=root / "assets")
    parser.add_argument("--preview", type=Path, default=root / ".nsh" / "icon-preview.png")
    args = parser.parse_args()
    with Image.open(args.source) as image:
        if image.size != REFERENCE_SIZE:
            raise ValueError(f"Expected the original {REFERENCE_SIZE} icon-source.png")
        reference = np.asarray(image.convert("RGB"))
    x, y = pixel_grid()
    macos = mac_icon(reference, x, y)
    windows = windows_icon(reference, x, y)
    metrics = {
        "icon-macos.png": verify(macos, MAC_BODY, has_shadow=True),
        "icon-windows.png": verify(windows, WINDOWS_BODY, has_shadow=False),
    }
    args.output_dir.mkdir(parents=True, exist_ok=True)
    args.preview.parent.mkdir(parents=True, exist_ok=True)
    macos.save(args.output_dir / "icon-macos.png")
    windows.save(args.output_dir / "icon-windows.png")
    preview_sheet((("macOS", macos), ("Windows 11", windows))).save(
        args.preview
    )
    print(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()
