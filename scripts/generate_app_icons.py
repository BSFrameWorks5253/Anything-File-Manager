import math
import os
from PIL import Image, ImageDraw, ImageFilter

SIZE = 2048  # Render at 2x (2048x2048) and downsample with LANCZOS to 1024x1024 for razor-sharp AA


def lerp(a, b, t):
    return a + (b - a) * t


def lerp_color(c1, c2, t):
    return tuple(int(lerp(c1[i], c2[i], t)) for i in range(len(c1)))


def make_linear_gradient(width, height, top_color, bottom_color, horizontal_bias=0.0):
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    px = img.load()
    for y in range(height):
        ty = y / max(1, height - 1)
        for x in range(width):
            tx = x / max(1, width - 1)
            t = max(0.0, min(1.0, ty * (1.0 - horizontal_bias) + tx * horizontal_bias))
            px[x, y] = lerp_color(top_color, bottom_color, t)
    return img


def make_radial_glow(size, center, radius, color_rgba):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = center
    r, g, b, max_a = color_rgba
    steps = 40
    for i in range(steps, 0, -1):
        frac = i / steps
        rad = radius * frac
        alpha = int(max_a * ((1.0 - frac) ** 2.2))
        draw.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=(r, g, b, alpha))
    return img


def rounded_rect_mask(size, box, radius):
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle(box, radius=radius, fill=255)
    return mask


def apply_masked_gradient(canvas, box, radius, top_color, bottom_color, h_bias=0.2):
    x0, y0, x1, y1 = [int(v) for v in box]
    w, h = x1 - x0, y1 - y0
    grad = make_linear_gradient(w, h, top_color, bottom_color, h_bias)
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    layer.paste(grad, (x0, y0))
    mask = rounded_rect_mask(canvas.size[0], (x0, y0, x1, y1), int(radius))
    canvas.paste(layer, (0, 0), mask)


def generate_icon(is_open=True):
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))

    # 1. Outer macOS Squircle Container
    pad = 136
    sq_box = (pad, pad, SIZE - pad, SIZE - pad)
    sq_rad = 410

    # Deep obsidian-navy studio background
    apply_masked_gradient(
        canvas,
        sq_box,
        sq_rad,
        (14, 22, 42, 255),     # #0E162A
        (20, 42, 82, 255),     # #142A52
        h_bias=0.25,
    )

    # Subtle ambient cyan/violet studio glow clipped inside squircle
    sq_mask = rounded_rect_mask(SIZE, sq_box, sq_rad)
    glow1 = make_radial_glow(SIZE, (int(SIZE * 0.32), int(SIZE * 0.25)), 900, (56, 189, 248, 85))
    glow2 = make_radial_glow(SIZE, (int(SIZE * 0.72), int(SIZE * 0.78)), 850, (124, 58, 237, 80))
    glow_layer = Image.alpha_composite(glow1, glow2)
    # Clip glow_layer to squircle mask and alpha-composite onto canvas
    clipped_glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    clipped_glow.paste(glow_layer, (0, 0), sq_mask)
    canvas = Image.alpha_composite(canvas, clipped_glow)

    # Crisp 1px-equivalent inner glass rim on squircle
    rim = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    rim_draw = ImageDraw.Draw(rim)
    rim_draw.rounded_rectangle(
        (pad + 4, pad + 4, SIZE - pad - 4, SIZE - pad - 4),
        radius=sq_rad - 4,
        outline=(255, 255, 255, 48),
        width=8,
    )
    canvas = Image.alpha_composite(canvas, rim)

    # 2. Folder Back Plate + Tab
    fx0, fy0 = 320, 430
    fx1, fy1 = SIZE - 320, SIZE - 330

    # Folder tab (top-left)
    tab_box = (fx0, fy0, fx0 + 540, fy0 + 260)
    apply_masked_gradient(canvas, tab_box, 95, (37, 99, 235, 255), (29, 78, 216, 255), 0.1)

    # Folder back body
    back_box = (fx0, fy0 + 110, fx1, fy1)
    apply_masked_gradient(canvas, back_box, 120, (30, 88, 214, 255), (19, 55, 145, 255), 0.15)

    # 3. Peeking Frosted Media Card (for "open" variant)
    if is_open:
        cx0, cy0 = fx0 + 110, fy0 + 160
        cx1, cy1 = fx1 - 110, fy1 - 240
        card_shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        cs_draw = ImageDraw.Draw(card_shadow)
        cs_draw.rounded_rectangle((cx0, cy0 - 8, cx1, cy1), radius=76, fill=(0, 0, 0, 90))
        card_shadow = card_shadow.filter(ImageFilter.GaussianBlur(28))
        canvas = Image.alpha_composite(canvas, card_shadow)

        apply_masked_gradient(
            canvas,
            (cx0, cy0, cx1, cy1),
            76,
            (255, 255, 255, 248),
            (224, 240, 255, 248),
            0.1,
        )

        # Subtle media bars on peeking card
        card_draw = ImageDraw.Draw(canvas)
        card_draw.rounded_rectangle((cx0 + 88, cy0 + 84, cx0 + 560, cy0 + 128), radius=22, fill=(56, 189, 248, 220))
        card_draw.rounded_rectangle((cx0 + 88, cy0 + 164, cx0 + 390, cy0 + 196), radius=16, fill=(148, 163, 184, 160))

    # 4. Folder Front Pocket (Luminous Sapphire-Cyan Glass Gradient)
    front_top = fy0 + (345 if is_open else 235)
    front_box = (fx0, front_top, fx1, fy1)

    # Drop shadow above front pocket for 3D depth
    pocket_shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ps_draw = ImageDraw.Draw(pocket_shadow)
    ps_draw.rounded_rectangle((fx0, front_top - 16, fx1, fy1), radius=120, fill=(4, 12, 30, 120))
    pocket_shadow = pocket_shadow.filter(ImageFilter.GaussianBlur(30))
    canvas = Image.alpha_composite(canvas, pocket_shadow)

    apply_masked_gradient(
        canvas,
        front_box,
        120,
        (56, 189, 248, 255),   # Luminous Sky-Cyan top
        (37, 99, 235, 255),    # Deep Sapphire bottom
        h_bias=0.25,
    )

    # Top specular edge highlight on front pocket
    spec = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    spec_draw = ImageDraw.Draw(spec)
    spec_draw.rounded_rectangle(
        (fx0 + 6, front_top + 6, fx1 - 6, fy1 - 6),
        radius=116,
        outline=(255, 255, 255, 95),
        width=8,
    )
    canvas = Image.alpha_composite(canvas, spec)

    # 5. Centered Optical Media Prism / Play Aperture Emblem on Front Pocket
    em_cx = SIZE // 2
    em_cy = (front_top + fy1) // 2 + 8

    # Soft dark glass badge behind play prism for contrast at 16x16
    badge_r = 210
    badge_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    b_draw = ImageDraw.Draw(badge_layer)
    b_draw.ellipse(
        [em_cx - badge_r, em_cy - badge_r, em_cx + badge_r, em_cy + badge_r],
        fill=(10, 25, 58, 95),
        outline=(255, 255, 255, 110),
        width=10,
    )
    canvas = Image.alpha_composite(canvas, badge_layer)

    # Crisp rounded Play Triangle inside badge
    tri_r = 104
    # Offset slightly right for optical centering of a play triangle
    tri_cx = em_cx + 16
    pts = [
        (tri_cx - int(tri_r * 0.72), em_cy - int(tri_r * 0.88)),
        (tri_cx + int(tri_r * 0.96), em_cy),
        (tri_cx - int(tri_r * 0.72), em_cy + int(tri_r * 0.88)),
    ]
    tri_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    t_draw = ImageDraw.Draw(tri_layer)
    t_draw.polygon(pts, fill=(255, 255, 255, 245))
    # Round corners softly via slight blur + alpha threshold or keep crisp vector
    canvas = Image.alpha_composite(canvas, tri_layer)

    return canvas.resize((1024, 1024), Image.Resampling.LANCZOS)


def main():
    os.makedirs("build", exist_ok=True)
    os.makedirs("public", exist_ok=True)

    open_1024 = generate_icon(is_open=True)
    closed_1024 = generate_icon(is_open=False)

    # Save 1024px masters
    open_1024.save("build/icon-1024.png", "PNG")
    open_1024.save("build/icon-open-1024.png", "PNG")
    closed_1024.save("build/icon-closed-1024.png", "PNG")

    # Save 256px PNGs
    open_256 = open_1024.resize((256, 256), Image.Resampling.LANCZOS)
    closed_256 = closed_1024.resize((256, 256), Image.Resampling.LANCZOS)
    open_256.save("build/icon.png", "PNG")
    open_256.save("build/icon-open.png", "PNG")
    closed_256.save("build/icon-closed.png", "PNG")

    # Save multi-resolution Windows ICOs
    ico_sizes = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)]
    open_1024.save("build/icon.ico", format="ICO", sizes=ico_sizes)
    open_1024.save("build/icon-open.ico", format="ICO", sizes=ico_sizes)
    closed_1024.save("build/icon-closed.ico", format="ICO", sizes=ico_sizes)

    # Save web favicons
    open_1024.save("public/favicon.ico", format="ICO", sizes=[(64, 64), (32, 32), (16, 16)])
    open_1024.resize((64, 64), Image.Resampling.LANCZOS).save("public/favicon.png", "PNG")

    print("Successfully generated all flagship icons!")


if __name__ == "__main__":
    main()
