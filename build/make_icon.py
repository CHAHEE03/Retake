# 실행: python build/make_icon.py app/resources/app.ico logo256.png
# 로고(둥근 사각형 그라데이션 + 흰 재생 삼각형)를 numpy로 그려 여러 크기 PNG를 담은 .ico로 저장
import struct, zlib, sys
import numpy as np

def render(size, ss=4):
    n = size * ss
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n  # 0..1
    # 둥근 사각형 (여백 3%, 모서리 반지름 24%)
    m, r = 0.03, 0.24
    qx = np.abs(x - 0.5) - (0.5 - m - r); qy = np.abs(y - 0.5) - (0.5 - m - r)
    d = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r
    inside = (d <= 0).astype(np.float32)
    t = np.clip((x + y) / 2, 0, 1)[..., None]
    c0, c1, c2 = np.array([110, 162, 255]), np.array([75, 139, 255]), np.array([123, 92, 255])
    grad = np.where(t < .45, c0 + (c1 - c0) * (t / .45), c1 + (c2 - c1) * ((t - .45) / .55))
    def rrect(x0, y0, x1, y1, rad):
        cx_, cy_, hx, hy = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 - rad, (y1 - y0) / 2 - rad
        qx_, qy_ = np.abs(x - cx_) - hx, np.abs(y - cy_) - hy
        return np.hypot(np.maximum(qx_, 0), np.maximum(qy_, 0)) + np.minimum(np.maximum(qx_, qy_), 0) - rad <= 0

    def tri(ax, ay, bx, by, cx, cy):
        s1 = (x - bx) * (ay - by) - (ax - bx) * (y - by)
        s2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy)
        s3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay)
        return ((s1 <= 0) & (s2 <= 0) & (s3 <= 0)) | ((s1 >= 0) & (s2 >= 0) & (s3 >= 0))

    # 흰 말풍선(대사) + 왼쪽 아래 꼬리, 그 안에 그라데이션 색 재생 버튼
    bubble = rrect(0.20, 0.22, 0.80, 0.68, 0.13) | tri(0.29, 0.62, 0.25, 0.82, 0.45, 0.66)
    play = tri(0.43, 0.335, 0.43, 0.565, 0.625, 0.45)
    rgb = np.where((bubble & ~play)[..., None], 255, grad)
    rgba = np.concatenate([rgb, inside[..., None] * 255], -1)
    # 다운샘플 (알파 가중 평균)
    rgba = rgba.reshape(size, ss, size, ss, 4).astype(np.float32)
    a = rgba[..., 3:].mean((1, 3))
    col = (rgba[..., :3] * rgba[..., 3:]).sum((1, 3)) / np.maximum(rgba[..., 3:].sum((1, 3)), 1e-6)
    return np.concatenate([col, a], -1).round().clip(0, 255).astype(np.uint8)

def png(img):
    h, w, _ = img.shape
    raw = b"".join(b"\0" + img[i].tobytes() for i in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")

sizes = [16, 24, 32, 48, 64, 256]
pngs = [png(render(s)) for s in sizes]
off = 6 + 16 * len(sizes)
head = struct.pack("<HHH", 0, 1, len(sizes))
for s, p in zip(sizes, pngs):
    head += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(p), off); off += len(p)
open(sys.argv[1], "wb").write(head + b"".join(pngs))
open(sys.argv[2], "wb").write(pngs[-1])
