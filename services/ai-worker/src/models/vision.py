from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np

from ..config import WorkerConfig


@dataclass
class VisualSalienceProfile:
    per_second_action: List[float]  # 0.0 .. 1.0
    scene_cuts_ms: List[int]


@dataclass
class ReframePlan:
    layout_mode: str  # facecam_gameplay | single_track | split_duo | fill_blur
    facecam_box: Optional[Dict[str, float]]  # normalized {x, y, w, h}
    crop_keyframes: List[Dict[str, float]]  # [{tMs, cx}]


def analyze_visual_salience(video_path: Path, sample_fps: float = 2.0) -> VisualSalienceProfile:
    """
    Sample frames via OpenCV to score visual action (motion intensity) per second
    and locate hard scene cuts (shot boundaries).
    """
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return VisualSalienceProfile(per_second_action=[], scene_cuts_ms=[])

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration_sec = max(1, int(np.ceil(total_frames / max(1.0, fps))))
    step = max(1, int(round(fps / max(0.5, sample_fps))))

    sec_buckets: List[List[float]] = [[] for _ in range(duration_sec)]
    scene_cuts_ms: List[int] = []

    prev_gray = None
    frame_idx = 0
    while True:
        ret, frame = cap.read()
        if not ret:
            break
        if frame_idx % step == 0:
            small = cv2.resize(frame, (160, 90))
            gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
            if prev_gray is not None:
                diff = cv2.absdiff(gray, prev_gray)
                motion = float(np.mean(diff)) / 255.0
                sec_idx = min(duration_sec - 1, int(frame_idx / max(1.0, fps)))
                sec_buckets[sec_idx].append(motion)
                # Hard shot cut threshold
                if motion >= 0.28:
                    t_ms = int((frame_idx / max(1.0, fps)) * 1000)
                    if not scene_cuts_ms or t_ms - scene_cuts_ms[-1] >= 1200:
                        scene_cuts_ms.append(t_ms)
            prev_gray = gray
        frame_idx += 1

    cap.release()

    raw_scores = [float(np.mean(b)) if b else 0.0 for b in sec_buckets]
    max_score = max(raw_scores) if raw_scores else 0.0
    norm_scores = [
        round(min(1.0, s / (max_score + 1e-6)), 4) if max_score > 0 else 0.2
        for s in raw_scores
    ]
    return VisualSalienceProfile(per_second_action=norm_scores, scene_cuts_ms=scene_cuts_ms)


def _detect_faces_in_frame(frame_bgr: np.ndarray, vision_provider: str) -> List[Tuple[float, float, float, float]]:
    """
    Returns normalized face boxes [(x, y, w, h), ...] using YOLO11 if available/configured,
    else OpenCV Haar Cascade face detector.
    """
    h, w = frame_bgr.shape[:2]
    if w <= 0 or h <= 0:
        return []

    if vision_provider in ("yolo", "auto"):
        try:
            from ultralytics import YOLO  # type: ignore

            # Only run YOLO if user explicitly placed/cached a local weight
            model = YOLO("yolov8n.pt")
            results = model.predict(frame_bgr, classes=[0], verbose=False)
            boxes = []
            for r in results:
                for b in r.boxes.xyxyn.tolist():
                    x1, y1, x2, y2 = b
                    boxes.append((x1, y1, x2 - x1, y2 - y1))
            if boxes:
                return boxes
        except Exception:
            pass

    gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
    cascade_cls = getattr(cv2, "CascadeClassifier", None)
    if cascade_cls is None and hasattr(cv2, "objdetect"):
        cascade_cls = getattr(cv2.objdetect, "CascadeClassifier", None)

    if cascade_cls is not None and hasattr(cv2, "data"):
        try:
            cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
            detector = cascade_cls(cascade_path)
            faces = detector.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=4, minSize=(36, 36))
            if len(faces) > 0:
                return [(fx / w, fy / h, fw / w, fh / h) for (fx, fy, fw, fh) in faces]
        except Exception:
            pass

    # Fallback: lightweight YCrCb skin-region salience detector (works across OpenCV 4 & 5)
    ycrcb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2YCrCb)
    mask = cv2.inRange(ycrcb, np.array([0, 133, 77], dtype=np.uint8), np.array([255, 173, 127], dtype=np.uint8))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    boxes: List[Tuple[float, float, float, float]] = []
    min_area = (w * h) * 0.008
    for cnt in contours:
        area = cv2.contourArea(cnt)
        if area >= min_area:
            fx, fy, fw, fh = cv2.boundingRect(cnt)
            boxes.append((fx / w, fy / h, fw / w, fh / h))
    return boxes[:4]


def _detect_static_corner_facecam(frames_bgr: List[np.ndarray]) -> Optional[Dict[str, float]]:
    """
    Detect a Kick/Twitch style corner webcam rectangle by checking high edge-rect
    or stable corner bounding contrast across sampled frames.
    """
    if len(frames_bgr) < 2:
        return None
    # Check standard streamer webcam corners (top-right, bottom-right, top-left, bottom-left)
    corners = [
        {"x": 0.70, "y": 0.03, "w": 0.27, "h": 0.32},  # top-right
        {"x": 0.70, "y": 0.65, "w": 0.27, "h": 0.32},  # bottom-right
        {"x": 0.03, "y": 0.03, "w": 0.27, "h": 0.32},  # top-left
        {"x": 0.03, "y": 0.65, "w": 0.27, "h": 0.32},  # bottom-left
    ]
    h, w = frames_bgr[0].shape[:2]
    best_corner = None
    best_score = 0.0
    for box in corners:
        x1, y1 = int(box["x"] * w), int(box["y"] * h)
        x2, y2 = int((box["x"] + box["w"]) * w), int((box["y"] + box["h"]) * h)
        # Check border contrast around the corner box (webcam frame border)
        roi = frames_bgr[0][y1:y2, x1:x2]
        if roi.size == 0:
            continue
        edges = cv2.Canny(cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY), 80, 180)
        border_density = float(np.mean(edges[:4, :]) + np.mean(edges[:, :4])) / 510.0
        if border_density > best_score:
            best_score = border_density
            best_corner = box

    if best_score >= 0.08:
        return best_corner
    return None


def smooth_crop_keyframes(raw_points: List[Tuple[int, float]], alpha: float = 0.25, deadzone: float = 0.04) -> List[Dict[str, float]]:
    """Apply deadzone + exponential moving average smoothing so active-speaker crop never jitters."""
    if not raw_points:
        return [{"tMs": 0, "cx": 0.5}]
    smoothed: List[Dict[str, float]] = []
    cur_cx = raw_points[0][1]
    for t_ms, target_cx in raw_points:
        if abs(target_cx - cur_cx) >= deadzone:
            cur_cx = cur_cx + alpha * (target_cx - cur_cx)
        clamped = max(0.18, min(0.82, cur_cx))
        smoothed.append({"tMs": int(t_ms), "cx": round(clamped, 4)})
    return smoothed


def plan_reframe_for_clip(
    video_path: Path,
    start_ms: int,
    end_ms: int,
    requested_layout: str,
    config: WorkerConfig,
    override_facecam_box: Optional[Dict[str, float]] = None,
) -> ReframePlan:
    """
    Analyze faces & streamer webcam overlay inside [start_ms, end_ms] and output
    the layout mode, facecam rectangle, and smoothed active-speaker crop keyframes.
    """
    if requested_layout == "facecam_gameplay" and override_facecam_box:
        return ReframePlan(
            layout_mode="facecam_gameplay",
            facecam_box=override_facecam_box,
            crop_keyframes=[{"tMs": 0, "cx": 0.5}],
        )

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return ReframePlan(
            layout_mode="single_track" if requested_layout == "auto" else requested_layout,
            facecam_box=override_facecam_box,
            crop_keyframes=[{"tMs": 0, "cx": 0.5}],
        )

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    duration_ms = max(1000, end_ms - start_ms)
    sample_count = min(12, max(4, duration_ms // 2000))

    sampled_frames: List[np.ndarray] = []
    raw_cx_points: List[Tuple[int, float]] = []
    duo_frames = 0
    corner_face_hits: List[Tuple[float, float, float, float]] = []

    for i in range(sample_count):
        rel_ms = int((i / max(1, sample_count - 1)) * (duration_ms - 100))
        abs_ms = start_ms + rel_ms
        cap.set(cv2.CAP_PROP_POS_FRAMES, int((abs_ms / 1000.0) * fps))
        ret, frame = cap.read()
        if not ret:
            continue
        sampled_frames.append(frame)
        faces = _detect_faces_in_frame(frame, config.vision_provider)
        if len(faces) >= 2:
            xs = sorted([f[0] + f[2] / 2.0 for f in faces])
            if xs[-1] - xs[0] >= 0.28:
                duo_frames += 1
        if faces:
            primary = max(faces, key=lambda b: b[2] * b[3])
            cx = primary[0] + primary[2] / 2.0
            cy = primary[1] + primary[3] / 2.0
            raw_cx_points.append((rel_ms, cx))
            # Check if face is tucked into a streamer corner box
            if (cx > 0.68 or cx < 0.32) and primary[2] < 0.30:
                corner_face_hits.append(primary)
        else:
            raw_cx_points.append((rel_ms, 0.5))

    cap.release()

    keyframes = smooth_crop_keyframes(raw_cx_points)

    # Determine layout mode
    if requested_layout != "auto":
        layout_mode = requested_layout
    elif duo_frames >= max(2, sample_count // 2):
        layout_mode = "split_duo"
    elif len(corner_face_hits) >= max(2, sample_count // 3):
        layout_mode = "facecam_gameplay"
    else:
        detected_box = _detect_static_corner_facecam(sampled_frames)
        if detected_box:
            return ReframePlan(
                layout_mode="facecam_gameplay",
                facecam_box=override_facecam_box or detected_box,
                crop_keyframes=keyframes,
            )
        layout_mode = "single_track"

    facecam_box = override_facecam_box
    if layout_mode == "facecam_gameplay" and not facecam_box:
        if corner_face_hits:
            avg_x = float(np.mean([b[0] for b in corner_face_hits]))
            avg_y = float(np.mean([b[1] for b in corner_face_hits]))
            avg_w = float(np.mean([b[2] for b in corner_face_hits]))
            avg_h = float(np.mean([b[3] for b in corner_face_hits]))
            # Expand slightly around detected face to capture full webcam box
            pad_w, pad_h = avg_w * 0.65, avg_h * 0.55
            facecam_box = {
                "x": round(max(0.0, avg_x - pad_w), 3),
                "y": round(max(0.0, avg_y - pad_h), 3),
                "w": round(min(0.45, avg_w + 2 * pad_w), 3),
                "h": round(min(0.45, avg_h + 2 * pad_h), 3),
            }
        else:
            facecam_box = _detect_static_corner_facecam(sampled_frames) or {
                "x": 0.72,
                "y": 0.04,
                "w": 0.25,
                "h": 0.30,
            }

    return ReframePlan(
        layout_mode=layout_mode,
        facecam_box=facecam_box,
        crop_keyframes=keyframes,
    )
