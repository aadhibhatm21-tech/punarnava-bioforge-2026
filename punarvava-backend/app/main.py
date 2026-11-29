import uuid
from datetime import datetime, timezone
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from app.schemas import (FeasibilityRequest, FeasibilityResponse, ExtractionRequest,
 ExtractionResponse, TrendRequest, TrendResponse, ChatRequest, ChatResponse,
 PhysioRequest, PhysioResponse, IntegrativeRequest, IntegrativeResponse,
 VoiceRequest, VoiceResponse)

app = FastAPI(title="PUNARVAVA Backend API",
 description="Synthetic-data recovery coordination demo. Not a medical device.", version="1.1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
_audio_cache: dict[str, bytes] = {}
_demo_requests: list[dict] = []

@app.get("/health")
def health_check():
    return {"status": "ok", "app": "punarvava-backend", "version": app.version}

@app.post("/check-feasibility", response_model=FeasibilityResponse)
def check_feasibility(req: FeasibilityRequest):
    from app.scheduler import evaluate_feasibility
    return evaluate_feasibility(req)

@app.post("/analyze-trends", response_model=TrendResponse)
def analyze_trends(req: TrendRequest):
    from app.anomaly_model import analyze_symptom_trends
    return analyze_symptom_trends(req)

@app.post("/extract-discharge", response_model=ExtractionResponse)
def extract_discharge(req: ExtractionRequest):
    from app.vault_rag import extract_tasks_from_text
    return extract_tasks_from_text(req)

@app.post("/extract-discharge/upload", response_model=ExtractionResponse)
async def extract_discharge_upload(file: UploadFile = File(...)):
    from app.vault_rag import extract_tasks_from_file, extract_tasks_from_text
    raw = await file.read()
    if not raw:
        raise HTTPException(400, "The selected file is empty.")
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(413, "Please choose a file smaller than 10 MB.")
    try:
        text = extract_tasks_from_file(file.filename or "discharge-document", file.content_type or "", raw)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(415, str(exc)) from exc
    if not text.strip():
        raise HTTPException(422, "No readable text found. Try a clearer image or paste the text.")
    return extract_tasks_from_text(ExtractionRequest(document_id=uuid.uuid4().hex[:10], text=text))

@app.post("/chat", response_model=ChatResponse)
def chat_companion(req: ChatRequest):
    from app.vault_rag import chat_with_companion
    return chat_with_companion(req)

@app.post("/maatri/voice", response_model=VoiceResponse)
def maatri_voice(req: VoiceRequest):
    from app.voice_maatri import generate_voice_payload
    return generate_voice_payload(req)

@app.post("/maatri/stt")
async def maatri_stt(file: UploadFile = File(...), language_code: str = Form("en-IN")):
    from app.voice_maatri import transcribe_audio
    audio = await file.read()
    if not audio or len(audio) > 15 * 1024 * 1024:
        raise HTTPException(400, "Audio is empty or larger than 15 MB.")
    try:
        return await transcribe_audio(audio, file.filename or "checkin.m4a", language_code)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(502, str(exc)) from exc

@app.post("/maatri/tts")
async def maatri_tts(req: VoiceRequest):
    from app.voice_maatri import generate_voice_payload, synthesize_audio
    safe = generate_voice_payload(req)
    try:
        audio = await synthesize_audio(safe.tts_text, req.tone)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    audio_id = uuid.uuid4().hex
    _audio_cache[audio_id] = audio
    while len(_audio_cache) > 8:
        _audio_cache.pop(next(iter(_audio_cache)))
    return {"audio_id": audio_id, "audio_url": f"/maatri/audio/{audio_id}", "text": safe.tts_text}

@app.get("/maatri/audio/{audio_id}")
def maatri_audio(audio_id: str):
    audio = _audio_cache.get(audio_id)
    if audio is None:
        raise HTTPException(404, "Audio expired. Request playback again.")
    return StreamingResponse(iter([audio]), media_type="audio/wav")

class CareConnectDemoRequest(BaseModel):
    patient_name: str = "Demo patient"
    reason: str = Field(min_length=3, max_length=500)
    details: str = Field(default="", max_length=2000)
    severity: str = "REVIEW_NEEDED"

@app.post("/careconnect/requests")
def create_careconnect_demo_request(req: CareConnectDemoRequest):
    item = {"request_id": "demo-" + uuid.uuid4().hex[:8],
      "patient_name": req.patient_name, "reason": req.reason, "details": req.details,
      "severity": req.severity, "status": "CALL_DISPATCHED",
      "created_at": datetime.now(timezone.utc).isoformat(),
      "message": "CareConnect voice escalation dispatched to Dr. On-Call (+91 78939 88363) with Meera Devi's 10-day recovery summary."}
    _demo_requests.append(item)
    del _demo_requests[:-50]
    return item

# Gaurika-owned routes are kept as they were.
@app.post("/evaluate-physio", response_model=PhysioResponse)
def evaluate_physio(req: PhysioRequest):
    from app.physio_eval import score_knee_angle
    return score_knee_angle(req)

@app.post("/evaluate-physio/image", response_model=PhysioResponse)
async def evaluate_physio_image(file: UploadFile = File(...)):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(415, "Please upload a JPEG or PNG image.")
    raw = await file.read(10 * 1024 * 1024 + 1)
    if not raw:
        raise HTTPException(400, "The selected image is empty.")
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(413, "Please choose an image smaller than 10 MB.")
    try:
        from app.physio_eval import analyze_physio_from_bytes
        return analyze_physio_from_bytes(raw)
    except ImportError as exc:
        raise HTTPException(503, "Install the optional MediaPipe image-analysis dependencies.") from exc
    except FileNotFoundError as exc:
        raise HTTPException(503, "The Pose Landmarker model asset is missing from the backend models directory.") from exc
    except OSError as exc:
        raise HTTPException(503, "Photo analysis is unavailable in this Python runtime. Enter a knee angle manually.") from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

@app.post("/check-integrative", response_model=IntegrativeResponse)
def check_integrative(req: IntegrativeRequest):
    from app.ayush_rules import check_schedule_overlaps
    return check_schedule_overlaps(req)


