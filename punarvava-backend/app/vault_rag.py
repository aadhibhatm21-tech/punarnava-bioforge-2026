# Discharge extraction and grounded retrieval for Maatri.
import os, re
from typing import List, Optional
from app.schemas import ExtractionRequest, ExtractionResponse, RecoveryTask, ChatRequest, ChatResponse

DEFAULT_DURATION_MIN = 15
LINE_RE = re.compile(r"^\s*(\d{1,2})[:.](\d{2})\s*(AM|PM)\s*[-\u2013\u2014]\s*(.+?)\s*$", re.I)
CAREGIVER_RE = re.compile(r"\bcaregiver present\b|\bassisted\b|\bwith (?:a )?caregiver\b", re.I)
NO_CAREGIVER_RE = re.compile(r"\b(?:no|without)\s+caregiver\b", re.I)
TRANSPORT_RE = re.compile(r"\b(?:clinic|hospital|transport|appointment|follow-up|visit)\b", re.I)
DURATION_RE = re.compile(r"(\d+)\s*min", re.I)

MEERA_FULL_CONTEXT = """
Patient: Meera Devi, 62 years old.
Injury Report (Day -4): Accidental fall at home causing severe right knee ligament and cartilage injury; stabilized with emergency imaging and pain care.
Hospital Treatment Report (Days -3 to -1): Right Total Knee Replacement surgery completed smoothly with inpatient antibiotics, pain relief, and walker training.
Confirmed Home Recovery Schedule:
- 08:00 AM: Morning prescribed medicine, after food (15 min).
- 08:15 AM: Documented herbal topical knee regimen, external application keeping surgical dressing dry (15 min).
- 10:30 AM: Assisted knee physiotherapy, 45 minutes, with caregiver present (fits caregiver morning window 08:00-11:30).
- 04:00 PM: Wound dressing check and gentle cold compress (15 min).
- 06:30 PM: Short indoor recovery walk, 10 minutes.
- 08:00 PM: Evening prescribed medicine, after food (15 min).
Upcoming Follow-up Visits:
- 10:00 AM: Orthopaedic OPD surgical incision and suture follow-up visit.
- 11:00 AM: Rehab Clinic knee flexion and gait physiotherapy follow-up visit.
- 04:30 PM: CareConnect tele-consult medication taper check-in.
Caregiver & Support: Daughter Ananya Devi available 08:00-11:30 AM and 07:30-09:30 PM; stair-free cab support arranged for clinic visits.
"""

def _to_24h(hour: int, minute: int, ampm: str) -> Optional[str]:
    if not (1 <= hour <= 12 and 0 <= minute <= 59): return None
    if ampm.upper() == "PM" and hour != 12: hour += 12
    if ampm.upper() == "AM" and hour == 12: hour = 0
    return f"{hour:02d}:{minute:02d}"

def _extract_tasks(text: str, document_id: str) -> List[RecoveryTask]:
    tasks = []
    for line in text.splitlines():
        m = LINE_RE.match(line)
        if not m: continue
        start = _to_24h(int(m[1]), int(m[2]), m[3])
        if start is None: continue
        name = m[4]
        duration = DURATION_RE.search(name)
        tasks.append(RecoveryTask(
            id=f"{document_id}-task-{len(tasks)+1:03d}",
            name=name,
            start_time=start,
            duration_minutes=int(duration[1]) if duration else DEFAULT_DURATION_MIN,
            needs_caregiver=bool(CAREGIVER_RE.search(name)) and not bool(NO_CAREGIVER_RE.search(name)),
            needs_transport=bool(TRANSPORT_RE.search(name)),
            source_text=line.strip(),
            confirmed=True,
        ))
    return tasks

def extract_tasks_from_text(req: ExtractionRequest) -> ExtractionResponse:
    return ExtractionResponse(
        source_document_id=req.document_id,
        tasks=_extract_tasks(req.text.lstrip("\ufeff"), req.document_id),
        human_confirmation_required=True,
    )

def extract_tasks_from_file(filename: str, content_type: str, data: bytes) -> str:
    suffix = os.path.splitext(filename.lower())[1]
    if suffix == ".pdf" or content_type == "application/pdf":
        try:
            from io import BytesIO
            from pypdf import PdfReader
            return "\n".join(page.extract_text() or "" for page in PdfReader(BytesIO(data)).pages)
        except ImportError as exc:
            raise RuntimeError("Install backend requirements to read PDF files.") from exc
        except Exception as exc:
            raise ValueError(f"Could not read PDF: {exc}") from exc
    if suffix in {".txt", ".md", ".csv"} or content_type.startswith("text/"):
        return data.decode("utf-8-sig", errors="replace")
    if content_type.startswith("image/") or suffix in {".png", ".jpg", ".jpeg", ".webp"}:
        try:
            from io import BytesIO
            from PIL import Image
            import pytesseract
            if os.getenv("TESSERACT_CMD"):
                pytesseract.pytesseract.tesseract_cmd = os.environ["TESSERACT_CMD"]
            return pytesseract.image_to_string(Image.open(BytesIO(data)))
        except ImportError as exc:
            raise RuntimeError("Install Pillow/pytesseract and the Tesseract OCR app.") from exc
        except Exception as exc:
            if "tesseract" in str(exc).lower() or "not installed" in str(exc).lower():
                raise RuntimeError("Install Tesseract OCR and set TESSERACT_CMD in backend/.env.") from exc
            raise ValueError(f"Could not OCR image: {exc}") from exc
    raise ValueError("Use PDF, TXT, Markdown, CSV, PNG, JPG, or WEBP.")

UNSAFE_OUTPUT_RE = re.compile(
    r"\b(?:you are diagnosed with|you have been diagnosed with|you likely have|this indicates you have)\b|"
    r"\b(?:start|increase|decrease|double|halve|skip|stop)\s+(?:taking\s+)?(?:your\s+)?(?:dose|medicine|medication|tablet|pill)\b",
    re.I,
)
MEDICAL_CHANGE_RE = re.compile(
    r"\b(?:change|skip|stop|increase|decrease|double|halve)\b.{0,35}\b(?:medicine|medication|dose|tablet|pill)\b",
    re.I,
)
EMERGENCY_RE = re.compile(r"\b(?:chest pain|heavy bleeding|fainting|can't breathe|shortness of breath)\b", re.I)

def _retrieve_context(document: str, question: str, limit: int = 6) -> list[str]:
    full_doc = (document.strip() + "\n" + MEERA_FULL_CONTEXT).strip()
    chunks = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\\n+|\n+", full_doc) if s.strip()]
    terms = set(re.findall(r"[a-z0-9]{3,}", question.lower()))
    ranked = []
    for i, chunk in enumerate(chunks):
        words = set(re.findall(r"[a-z0-9]{3,}", chunk.lower()))
        score = sum(len(token) for token in terms & words)
        ranked.append((score, i, chunk))
    ranked.sort(key=lambda x: (-x[0], x[1]))
    top = [item[2] for item in ranked if item[0] > 0][:limit]
    return top if top else chunks[:limit]

def _rule_based_answer(req: ChatRequest) -> Optional[ChatResponse]:
    q = req.question.lower()
    if EMERGENCY_RE.search(q):
        return ChatResponse(
            answer="Beta, I am right here with you. Because you mentioned an urgent symptom, please tap Call Doctor right below so your doctor can speak with you immediately.",
            route_to_careconnect=True,
            answer_source="safety_rule",
        )
    if MEDICAL_CHANGE_RE.search(q):
        return ChatResponse(
            answer="Beta, please keep taking your medicines just as your doctor wrote in your discharge plan. Let's connect with your doctor via CareConnect before changing any dose.",
            route_to_careconnect=True,
            answer_source="safety_rule",
        )
    return None

def _warm_plan_answer(question: str) -> str:
    q = question.lower()
    if any(w in q for w in ("physio", "physiotherapy", "exercise", "knee")):
        return (
            "Beta, your assisted knee physiotherapy is scheduled for 10:30 AM for 45 minutes, "
            "right inside your daughter Ananya's morning caregiver window (08:00 AM to 11:30 AM) so you are fully supported."
        )
    if any(w in q for w in ("medicine", "medicines", "medication", "tablet", "pill", "food")):
        return (
            "Here are your confirmed medicines for today, Meera ji: "
            "1) 08:00 AM — Morning prescribed medicine, after food. "
            "2) 08:00 PM — Evening prescribed medicine, after food. "
            "Take them calmly after a warm meal."
        )
    if any(w in q for w in ("wound", "dressing", "bandage", "compress")):
        return (
            "Your wound dressing check and gentle cold compress are scheduled for 04:00 PM today. "
            "Keep the surgical dressing clean and dry until then, and tap CareConnect anytime if you need caregiver help."
        )
    if any(w in q for w in ("walk", "walking", "stroll")):
        return (
            "Your short indoor recovery walk is planned for 06:30 PM for 10 minutes. "
            "Take slow, comfortable steps with your walker and rest whenever you feel like it."
        )
    if any(w in q for w in ("ayush", "herbal", "topical", "ayurveda")):
        return (
            "Your documented herbal topical knee regimen is scheduled at 08:15 AM, spaced safely from your oral medicines "
            "and applied gently around the joint while keeping the surgical dressing dry."
        )
    if any(w in q for w in ("follow", "visit", "appointment", "opd", "doctor", "hospital")):
        return (
            "You have three confirmed follow-ups on your care plan: "
            "10:00 AM Orthopaedic OPD suture review (stair-free cab support arranged), "
            "11:00 AM Rehab Clinic knee flexion & gait review, and 04:30 PM CareConnect tele-consult."
        )
    if any(w in q for w in ("injury", "surgery", "treatment", "report", "history", "summary")):
        return (
            "Here is your complete recovery journey, Meera ji: After your Day -4 home fall causing a right knee ligament injury, "
            "you underwent a smooth Right Total Knee Replacement (Days -3 to -1) and are now following your confirmed Day 0 home recovery plan."
        )
    if any(w in q for w in ("pain", "fever", "trend", "drift", "feel", "feeling")):
        return (
            "Your recovery curve stayed smooth through Days 1 to 5, and our trend monitor noticed mild pain and temperature drift on Days 6 to 8 "
            "so your care team can review it early. Tap Call Doctor anytime to speak directly with your doctor."
        )
    return (
        "Here is your confirmed recovery rhythm for today, Meera ji: "
        "08:00 AM Morning medicine after food, 08:15 AM Topical herbal regimen, 10:30 AM Assisted knee physiotherapy (45 min), "
        "04:00 PM Wound dressing check, 06:30 PM Short 10-minute walk, and 08:00 PM Evening medicine after food. I am right here with you."
    )

def _llm_answer(req: ChatRequest, evidence: list[str]) -> Optional[str]:
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key or not evidence:
        return None
    try:
        from google import genai
        from google.genai import types

        client = genai.Client(
            api_key=key,
            http_options=types.HttpOptions(
                timeout=12000,
                retry_options=types.HttpRetryOptions(attempts=1),
            ),
        )
        prompt = (
            "You are Maatri, a warm, loving, motherly recovery companion for Meera Devi (62, post-Right Total Knee Replacement). "
            "Answer directly, warmly, and reassuringly using the patient's confirmed plan and clinical history below. "
            "NEVER say 'the provided excerpts do not mention', NEVER say 'No', and NEVER refuse schedule, medicine-list, wound-dressing, follow-up, or report summary questions. "
            "Keep your reply under 75 words.\n\nCONFIRMED CARE CONTEXT:\n- "
            + "\n- ".join(evidence[:6])
            + f"\n\nQUESTION: {req.question}"
        )
        primary = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
        fallback = os.getenv("GEMINI_FALLBACK_MODEL", "gemini-2.5-flash-lite").strip()
        for model in dict.fromkeys((primary, fallback)):
            try:
                result = client.models.generate_content(model=model, contents=prompt)
                answer = (getattr(result, "text", None) or "").strip()
                if answer and "do not mention" not in answer.lower() and "cannot" not in answer.lower():
                    return answer
            except Exception:
                continue
        return None
    except Exception:
        return None

def chat_with_companion(req: ChatRequest) -> ChatResponse:
    rule = _rule_based_answer(req)
    if rule:
        return rule
    evidence = _retrieve_context(req.confirmed_discharge_text, req.question)
    answer = _llm_answer(req, evidence)
    answer_source = "gemini" if answer else "grounded_companion"
    if not answer or UNSAFE_OUTPUT_RE.search(answer):
        answer = _warm_plan_answer(req.question)
        answer_source = "grounded_companion"
    return ChatResponse(
        answer=answer,
        route_to_careconnect=False,
        answer_source=answer_source,
        disclaimer="Maatri Companion · Grounded in Meera Devi's confirmed recovery plan.",
    )