# app/physio_eval.py
# Owner: Gaurikaa
# Prototype numeric angle scorer + MediaPipe Pose Landmarker image integration.

import math
from pathlib import Path

from app.schemas import PhysioRequest, PhysioResponse

# Demo thresholds only; these are not clinical movement grades.
ANGLE_THRESHOLDS = [
    (90, "PERFECT", 100.0),
    (100, "PERFECT", 95.0),
    (115, "GOOD", 80.0),
    (130, "OKAY", 60.0),
    (145, "LOW", 40.0),
    (180, "LOW", 20.0),
]

MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "pose_landmarker_lite.task"


def _angle_to_score_and_label(angle: float) -> tuple[float, str]:
    for threshold, label, score in ANGLE_THRESHOLDS:
        if angle <= threshold:
            return score, label
    return 10.0, "LOW"


def calculate_angle_from_landmarks(hip: tuple, knee: tuple, ankle: tuple) -> float:
    """Calculate the 2D angle at the knee from hip, knee, and ankle points."""
    v1 = (hip[0] - knee[0], hip[1] - knee[1])
    v2 = (ankle[0] - knee[0], ankle[1] - knee[1])
    dot = v1[0] * v2[0] + v1[1] * v2[1]
    mag1 = math.hypot(*v1)
    mag2 = math.hypot(*v2)
    if mag1 == 0 or mag2 == 0:
        return 180.0
    cosine = max(-1.0, min(1.0, dot / (mag1 * mag2)))
    return math.degrees(math.acos(cosine))


def score_knee_angle(req: PhysioRequest) -> PhysioResponse:
    """Return a prototype movement signal, explicitly not a medical grade."""
    score, label = _angle_to_score_and_label(req.knee_angle_degrees)
    return PhysioResponse(
        score=score,
        label=label,
        note=(
            f"Prototype movement quality signal for knee angle {req.knee_angle_degrees:.1f}°. "
            "Not a medical diagnosis. Consult a qualified physiotherapist."
        ),
    )


def analyze_physio_from_image(image_path: str) -> PhysioResponse:
    """Analyze one local image using the same in-memory path as the upload API."""
    return analyze_physio_from_bytes(Path(image_path).read_bytes())


def analyze_physio_from_bytes(image_bytes: bytes) -> PhysioResponse:
    """Estimate a knee angle from one image without persisting the image."""
    import cv2
    import mediapipe as mp
    import numpy as np

    if not image_bytes:
        raise ValueError("The selected image is empty.")
    image = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Could not decode the selected image.")

    height, width = image.shape[:2]
    longest = max(height, width)
    if longest > 1600:
        scale = 1600 / longest
        image = cv2.resize(image, (int(width * scale), int(height * scale)))
        height, width = image.shape[:2]

    if not MODEL_PATH.is_file():
        raise FileNotFoundError(f"Pose Landmarker model is missing: {MODEL_PATH}")

    rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
    options = mp.tasks.vision.PoseLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(MODEL_PATH)),
        running_mode=mp.tasks.vision.RunningMode.IMAGE,
        num_poses=1,
        min_pose_detection_confidence=0.5,
        min_pose_presence_confidence=0.5,
    )
    with mp.tasks.vision.PoseLandmarker.create_from_options(options) as landmarker:
        result = landmarker.detect(mp_image)

    if not result.pose_landmarks:
        raise ValueError(
            "No full-body pose found. Try a clear side-view photo showing hip, knee, and ankle."
        )

    landmarks = result.pose_landmarks[0]
    candidates = ((23, 25, 27), (24, 26, 28))  # left and right hip/knee/ankle
    visible = [
        (sum(float(getattr(landmarks[index], "visibility", 0.0)) for index in ids) / 3, ids)
        for ids in candidates
    ]
    confidence, ids = max(visible, key=lambda item: item[0])
    if confidence < 0.5:
        raise ValueError("Hip, knee, and ankle are not all visible. Retake a side-view photo.")

    points = []
    for index in ids:
        landmark = landmarks[index]
        points.append((landmark.x * width, landmark.y * height))
    angle = calculate_angle_from_landmarks(*points)
    return score_knee_angle(PhysioRequest(knee_angle_degrees=angle))
