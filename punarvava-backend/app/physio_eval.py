# app/physio_eval.py
# Owner: Gaurikaa
# Pure numeric angle scorer + MediaPipe Pose image integration

import math
from app.schemas import PhysioRequest, PhysioResponse

# Prototype knee angle scoring (not medical grades)
ANGLE_THRESHOLDS = [
    (90, "PERFECT", 100.0),
    (100, "PERFECT", 95.0),
    (115, "GOOD", 80.0),
    (130, "OKAY", 60.0),
    (145, "LOW", 40.0),
    (180, "LOW", 20.0),
]


def _angle_to_score_and_label(angle: float) -> tuple:
    for threshold, label, score in ANGLE_THRESHOLDS:
        if angle <= threshold:
            return score, label
    return 10.0, "LOW"


def calculate_angle_from_landmarks(hip: tuple, knee: tuple, ankle: tuple) -> float:
    """
    Calculate joint angle in degrees from three 2D landmark points.
    Uses dot product angle at the knee between hip-knee and ankle-knee vectors.
    """
    v1 = (hip[0] - knee[0], hip[1] - knee[1])
    v2 = (ankle[0] - knee[0], ankle[1] - knee[1])

    dot = v1[0] * v2[0] + v1[1] * v2[1]
    mag1 = math.sqrt(v1[0] ** 2 + v1[1] ** 2)
    mag2 = math.sqrt(v2[0] ** 2 + v2[1] ** 2)

    if mag1 == 0 or mag2 == 0:
        return 180.0

    cos_angle = max(-1.0, min(1.0, dot / (mag1 * mag2)))
    return math.degrees(math.acos(cos_angle))


def score_knee_angle(req: PhysioRequest) -> PhysioResponse:
    """
    Score knee angle as a prototype movement quality label.
    SAFETY: Output is explicitly labelled as a prototype signal, NOT a diagnosis.
    """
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
    """
    Extract hip, knee, and ankle landmarks from an image using MediaPipe Pose
    and return a movement quality score.
    """
    import cv2
    import mediapipe as mp

    mp_pose = mp.solutions.pose
    with mp_pose.Pose(static_image_mode=True) as pose:
        image = cv2.imread(image_path)
        if image is None:
            raise ValueError("Could not read image file.")

        results = pose.process(cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
        if not results.pose_landmarks:
            raise ValueError("No pose landmarks detected.")

        lm = results.pose_landmarks.landmark
        hip = (lm[24].x, lm[24].y)
        knee = (lm[26].x, lm[26].y)
        ankle = (lm[28].x, lm[28].y)

        angle = calculate_angle_from_landmarks(hip, knee, ankle)
        return score_knee_angle(PhysioRequest(knee_angle_degrees=angle))
