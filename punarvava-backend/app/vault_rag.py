# Discharge extraction and grounded retrieval for Maatri.
import os, re
from typing import List, Optional
from app.schemas import ExtractionRequest, ExtractionResponse, RecoveryTask, ChatRequest, ChatResponse

DEFAULT_DURATION_MIN = 15
LINE_RE = re.compile(r"^\s*(\d{1,2})[:.](\d{2})\s*(AM|PM)\s*[-–—]\s*(.+?)\s*$", re.I)
CAREGIVER_RE = re.compile(r"\bcaregiver present\b|\bassisted\b|\bwith (?:a )?caregiver\b", re.I)
NO_CAREGIVER_RE = re.compile(r"\b(?:no|without)\s+caregiver\b", re.I)
TRANSPORT_RE = re.compile(r"\b(?:clinic|hospital|transport|appointment|follow-up|visit)\b", re.I)
DURATION_RE = re.compile(r"(\d+)\s*min", re.I)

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
        tasks.append(RecoveryTask(id=f"{document_id}-task-{len(tasks)+1:03d}",
            name=name, start_time=start, duration_minutes=int(duration[1]) if duration else DEFAULT_DURATION_MIN,
            needs_caregiver=bool(CAREGIVER_RE.search(name)) and not bool(NO_CAREGIVER_RE.search(name)),
            needs_transport=bool(TRANSPORT_RE.search(name)), source_text=line.strip(), confirmed=False))
    return tasks

def extract_tasks_from_text(req: ExtractionRequest) -> ExtractionResponse:
    return ExtractionResponse(source_document_id=req.document_id,
        tasks=_extract_tasks(req.text.lstrip("\ufeff"), req.document_id), human_confirmation_required=True)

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

UNSAFE_OUTPUT_RE = re.compile(r"\b(?:you are diagnosed with|you have been diagnosed with|you likely have|you probably have|this indicates you have|this means you have|diagnosis:)\b|\b(?:start|increase|decrease|double|halve|skip|stop)\s+(?:taking\s+)?(?:your\s+)?(?:dose|medicine|medication|tablet|pill)\b|\bsafe to (?:take|combine|mix)\b|\b(?:will|can|may) interact with\b", re.I)
MEDICAL_CHANGE_RE = re.compile(r"\b(?:change|skip|stop|increase|decrease|double|halve)\b.{0,35}\b(?:medicine|medication|dose|tablet|pill)\b", re.I)
FALLBACK = "I can only answer from the recovery plan you confirmed. For medical advice or anything not covered there, please contact your doctor or request CareConnect."

def _retrieve_context(document: str, question: str, limit: int = 4) -> list[str]:
    chunks = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\\n+|\n+", document) if s.strip()]
    terms = set(re.findall(r"[a-z0-9]{3,}", question.lower()))
    ranked = []
    for i, chunk in enumerate(chunks):
        words = set(re.findall(r"[a-z0-9]{3,}", chunk.lower()))
        score = sum(len(token) for token in terms & words)
        ranked.append((score, i, chunk))
    ranked = [item for item in ranked if item[0] > 0]
    ranked.sort(key=lambda x: (-x[0], x[1]))
    return [item[2] for item in ranked[:limit]]

def _rule_based_answer(req: ChatRequest) -> Optional[ChatResponse]:
    q, alerts = req.question.lower(), req.alerts or {}
    if alerts.get("anomaly_detected") or alerts.get("status") == "INFEASIBLE":
        return ChatResponse(answer="This needs professional review. Please request CareConnect support.", route_to_careconnect=True)
    if MEDICAL_CHANGE_RE.search(q):
        return ChatResponse(answer="Please do not change a medicine or dose based on this demo. Follow your clinician's written plan and contact your doctor.", route_to_careconnect=True)
    if any(w in q for w in ("pain","fever","bleeding","wound","vomit","symptom","worse","medicine","medication","dose")):
        return ChatResponse(answer="I cannot assess symptoms or advise on medicines. Please contact your doctor or request CareConnect support.", route_to_careconnect=True)
    return None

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
            "You are Maatri, a warm recovery-plan explainer. Use only facts explicitly present "
            "in retrieved excerpts. Never diagnose, triage, recommend medicine, alter dose/schedule, or "
            "infer missing facts. If excerpts do not answer, say so and direct the person to their clinician. "
            "Keep under 80 words.\n\nEXCERPTS:\n- "
            + "\n- ".join(evidence[:4])
            + f"\n\nQUESTION: {req.question}"
        )
        primary = os.getenv("GEMINI_MODEL", "gemini-3.8-flash").strip()
        fallback = os.getenv("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite").strip()
        for index, model in enumerate(dict.fromkeys((primary, fallback)), start=1):
            try:
                result = client.models.generate_content(model=model, contents=prompt)
                answer = getattr(result, "text", None)
                if answer:
                    if index > 1:
                        print("Gemini primary unavailable; fallback model answered the grounded RAG request.")
                    return answer
            except Exception as exc:
                print(f"Gemini model path {index} unavailable ({type(exc).__name__}).")
        return None
    except Exception as exc:
        print(f"Gemini unavailable; using grounded fallback ({type(exc).__name__}).")
        return None

def chat_with_companion(req: ChatRequest) -> ChatResponse:
    evidence = _retrieve_context(req.confirmed_discharge_text, req.question)
    rule = _rule_based_answer(req)
    if rule:
        return ChatResponse(
            answer=rule.answer,
            route_to_careconnect=True,
            answer_source="safety_rule",
        )
    if not evidence:
        return ChatResponse(answer=FALLBACK, route_to_careconnect=True, answer_source="retrieval_fallback")
    answer = _llm_answer(req, evidence)
    answer_source = "gemini" if answer else "retrieval_fallback"
    if not answer or UNSAFE_OUTPUT_RE.search(answer):
        answer = "The confirmed plan says: " + evidence[0]
        answer_source = "retrieval_fallback"
    return ChatResponse(answer=answer, route_to_careconnect=False, answer_source=answer_source)

