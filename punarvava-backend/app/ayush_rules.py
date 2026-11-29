# app/ayush_rules.py
# Owner: Gaurikaa
# SAFETY: This module flags SCHEDULE overlaps ONLY.
# It does NOT make pharmacological claims.
# It does NOT prescribe, contraindicate, or approve AYUSH remedies.
# ALL overlaps are routed to qualified doctor review.

from app.schemas import IntegrativeRequest, IntegrativeResponse, OverlapDetail


def _time_to_minutes(t: str) -> int:
    h, m = t.split(":")
    return int(h) * 60 + int(m)


def _intervals_overlap(s1: int, d1: int, s2: int, d2: int) -> bool:
    return s1 < s2 + d2 and s2 < s1 + d1


def _intervals_too_close(s1: int, d1: int, s2: int, d2: int, gap: int = 30) -> bool:
    e1, e2 = s1 + d1, s2 + d2
    return abs(s2 - e1) < gap or abs(s1 - e2) < gap


def check_schedule_overlaps(req: IntegrativeRequest) -> IntegrativeResponse:
    """
    Check for time overlaps between allopathic and AYUSH schedule entries.
    SAFETY: Schedule coordination only. All overlaps route to doctor review.
    """
    overlaps = []

    for a_med in req.allopathy:
        a_start = _time_to_minutes(a_med.time)
        for y_med in req.ayush:
            y_start = _time_to_minutes(y_med.time)

            if _intervals_overlap(
                a_start, a_med.duration_minutes, y_start, y_med.duration_minutes
            ):
                overlaps.append(
                    OverlapDetail(
                        item1=f"{a_med.name} ({a_med.system}) at {a_med.time}",
                        item2=f"{y_med.name} ({y_med.system}) at {y_med.time}",
                        overlap_type="time_overlap",
                        recommendation=(
                            f"Schedule overlap between {a_med.name} and {y_med.name}. "
                            "Please consult your doctor to confirm timing is appropriate."
                        ),
                    )
                )
            elif _intervals_too_close(
                a_start, a_med.duration_minutes, y_start, y_med.duration_minutes
            ):
                overlaps.append(
                    OverlapDetail(
                        item1=f"{a_med.name} ({a_med.system}) at {a_med.time}",
                        item2=f"{y_med.name} ({y_med.system}) at {y_med.time}",
                        overlap_type="proximity_flag",
                        recommendation=(
                            f"{a_med.name} and {y_med.name} are within 30 minutes of each other. "
                            "Check with your doctor whether this timing is appropriate."
                        ),
                    )
                )

    return IntegrativeResponse(
        overlaps=overlaps,
        review_flag=bool(overlaps),
        note=(
            "AYUSH-Allopathy schedule coordination only. "
            "This tool does not evaluate pharmacological interactions "
            "and does not claim clinical interchangeability. "
            "All flagged overlaps must be reviewed by a qualified practitioner."
        ),
    )
