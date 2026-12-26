"""Local ONNX worker for Nagi. Protocol: count, then length-prefixed images. One ordered JSON batch out.
Model sources and tensor contracts are recorded in docs/processamento.md.
"""
import io
import itertools
import json
import math
import os
import struct
import sys
from pathlib import Path

root = Path(sys.argv[1])
cuda = Path(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2] else None
if cuda:
    # Python's DLL search path is isolated from PATH on Windows.
    if cuda.name == "cuda13":
        sys.path.insert(0, str(cuda))
        nv = cuda / "nvidia"
    else:
        nv = cuda / "runtime/Lib/site-packages/nvidia"
    # Python extensions use AddDllDirectory. ONNX Runtime also uses the
    # Windows loader directly, so expose package directories to this worker only.
    cuda_bins = sorted({p.parent for p in nv.rglob("*.dll")})
    dll_dirs = [os.add_dll_directory(str(d)) for d in cuda_bins]
    if cuda_bins:
        os.environ["PATH"] = os.pathsep.join([*(str(d) for d in cuda_bins), os.environ.get("PATH", "")])

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

settings = ort.SessionOptions()
settings.intra_op_num_threads = 3
settings.inter_op_num_threads = 1
settings.add_session_config_entry("session.intra_op.allow_spinning", "0")
settings.enable_cpu_mem_arena = False
settings.log_severity_level = 3
settings.enable_profiling = os.environ.get("NAGI_OCR_PROFILE") == "1"


def model(path, budget_mb):
    if not cuda:
        return ort.InferenceSession(str(path), settings, providers=["CPUExecutionProvider"])
    if "CUDAExecutionProvider" not in ort.get_available_providers():
        raise RuntimeError("CUDA indisponível no ONNX Runtime")
    provider = ("CUDAExecutionProvider", {
        "device_id": 0, "gpu_mem_limit": budget_mb * 1024**2,
        "arena_extend_strategy": "kSameAsRequested",
        "cudnn_conv_algo_search": "HEURISTIC",
        "cudnn_conv_use_max_workspace": "0",
    })
    session = ort.InferenceSession(str(path), settings, providers=[provider, "CPUExecutionProvider"])
    if session.get_providers()[0] != "CUDAExecutionProvider":
        raise RuntimeError("Falha ao iniciar o provedor CUDA")
    # The parent process owns retries and reports the actual device.
    session.disable_fallback()
    return session


detect = model((cuda if cuda and cuda.name != "cuda13" else root) / "detector.onnx", 1792)
read = model(root / "model.onnx", 768)
vocab = json.loads((root / "vocab.json").read_text("utf8"))["characters"]
vocab += [""] * (6818 - len(vocab))
vocab += ["".join(t) for n in (2, 3) for t in itertools.product("!?", repeat=n)]


def intersection(a, b):
    return max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))


def area(r):
    return (r[2] - r[0]) * (r[3] - r[1])


def reading_order(items):
    # Split at empty gutters. Separate full rows first, columns from right to left.
    if len(items) <= 1:
        return items
    for axis in (1, 0):
        group = sorted(items, key=lambda r: r[axis])
        edge = group[0][axis + 2]
        for i, r in enumerate(group[1:], 1):
            if r[axis] >= edge:
                left, right = group[:i], group[i:]
                if axis == 0:
                    left, right = right, left
                return reading_order(left) + reading_order(right)
            edge = max(edge, r[axis + 2])
    return sorted(items, key=lambda r: (r[1], -r[2]))


# Some exports advertise dynamic input but bake a single page into a Reshape.
# Keep the warm worker and the ordered batch, including after the first failed run.
single_page = detect.get_inputs()[0].shape[0] == 1


def regions(images):
    global single_page
    if len(images) == 1:
        return detect_pages(images)
    if not single_page:
        try:
            return detect_pages(images)
        except Exception as error:
            if not any(k in str(error).lower() for k in ("reshape", "invalid dimensions", "invalid rank")):
                raise
            single_page = True
    return [detect_pages([image])[0] for image in images]


def detect_pages(images):
    tensor = np.stack([np.asarray(im.resize((640, 640), Image.Resampling.BILINEAR), dtype=np.float32)
                       for im in images])
    labels, boxes, scores = detect.run(["labels", "boxes", "scores"], {
        "images": tensor.transpose(0, 3, 1, 2) / 255.,
        "orig_target_sizes": np.full((len(images), 2), 640, dtype=np.int64)
    })
    return [extract(im, labels[i], boxes[i], scores[i]) for i, im in enumerate(images)]


def extract(im, labels, boxes, scores):
    bubbles, found = [], []
    for idx in np.argsort(-scores):
        score = scores[idx]
        if score < .32:
            break
        x1, y1, x2, y2 = np.clip(boxes[idx] / 640, 0., 1.)
        box = [round(float(x1)*im.width), round(float(y1)*im.height),
               round(float(x2)*im.width), round(float(y2)*im.height)]
        if box[2]-box[0] < 6 or box[3]-box[1] < 6:
            continue
        # Class 0 is the balloon silhouette. Prefer actual text, including captions.
        if labels[idx] == 0:
            if score >= .65:
                bubbles.append(box)
        elif labels[idx] in (1, 2) and not any(
            intersection(box, prev) > .65 * min(area(box), area(prev)) for prev in found
        ):
            found.append(box)
    for box in bubbles:
        if not any(intersection(box, r) > .4 * min(area(box), area(r)) for r in found):
            found.append(box)
    return reading_order(found)


def recognize(im, box):
    # Maximize the aspect-preserving scale within CharSpot Small's 256 patch budget.
    a, b, c, d = box
    pad = max(3, round(min(c-a, d-b) * .06))
    x, y = max(0, a-pad), max(0, b-pad)
    crop = im.crop((x, y, min(im.width, c+pad), min(im.height, d+pad)))
    w, h = crop.size
    scale = max(min(16*n/w, 16*(256//n)/h) for n in range(1, 257))
    rw, rh = max(1, round(w*scale)), max(1, round(h*scale))
    pixels = np.asarray(crop.resize((rw, rh), Image.Resampling.BICUBIC))
    border = np.vstack([pixels[0], pixels[-1], pixels[:, 0], pixels[:, -1]])
    tensor = np.empty((16*math.ceil(rh/16), 16*math.ceil(rw/16), 3), np.float32)
    tensor[:] = np.median(border, axis=0)
    tensor[:rh, :rw] = pixels
    boxes, scores, ids, order = read.run(["boxes", "scores", "ids", "order"],
                                         {"img": tensor.transpose(2, 0, 1)[None]})
    text, glyphs, confidence = "", [], []
    offset = 0
    for i in order:
        token = vocab[ids[i]]
        if not token:
            continue
        left, top, right, bottom = boxes[i]
        rect = [x + round(float(np.clip(v, 0, rw))*w/rw) if j % 2 == 0
                else y + round(float(np.clip(v, 0, rh))*h/rh)
                for j, v in enumerate((left, top, right, bottom))]
        glyphs.append([*rect, offset])
        text += token
        offset += len(token.encode("utf-16-le")) // 2
        confidence.append(float(scores[i]))
    if not text.strip():
        return None
    return dict(text=text, box=box, glyphs=glyphs, confidence=round(sum(confidence)/len(confidence), 3))


def decode(data):
    with Image.open(io.BytesIO(data)) as im:
        if im.width * im.height > 32_000_000:
            raise ValueError("page too large")
        return ImageOps.exif_transpose(im).convert("RGB")


def process(batch, region=False):
    images = [decode(data) for data in batch]
    result = []
    boxes_by_page = [[(0, 0, im.width, im.height)] for im in images] if region else regions(images)
    for im, boxes in zip(images, boxes_by_page):
        items = [recognize(im, r) for r in boxes]
        result.append(dict(width=im.width, height=im.height, bubbles=[r for r in items if r],
                           device="CUDA" if cuda else "CPU"))
    return result


if __name__ == "__main__":
    if sys.argv[3:] == ["test"]:
        sample = Image.new("RGB", (384, 512), "white")
        list(regions([sample]))
        recognize(sample, (10, 10, 90, 210))
        print("CUDA")
        sys.exit()
    while header := sys.stdin.buffer.read(4):
        count, = struct.unpack("<I", header)
        region = bool(count & 0x80000000)
        count &= 0x7fffffff
        if not 1 <= count <= 4:
            break
        batch = []
        for _ in range(count):
            size, = struct.unpack("<I", sys.stdin.buffer.read(4))
            if size > 32_000_000:
                raise ValueError("invalid image length")
            batch.append(sys.stdin.buffer.read(size))
        try:
            print(json.dumps(process(batch, region), allow_nan=False), flush=True)
        except Exception as e:
            print(json.dumps({"error": str(e)[:300]}), flush=True)
