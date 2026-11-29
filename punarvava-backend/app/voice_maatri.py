# Gnani Prisma STT and Timbre TTS adapters; credentials stay server-side.
import base64
import io
import json
import os
import re
import wave

import httpx
from app.schemas import VoiceRequest, VoiceResponse

TONE_CONFIGS = {
    "gentle": {"rate": 0.85, "pitch": 1.0, "language": "en-IN"},
    "neutral": {"rate": 1.0, "pitch": 1.0, "language": "en-IN"},
    "cheerful": {"rate": 1.05, "pitch": 1.08, "language": "en-IN"},
    "clear": {"rate": 1.0, "pitch": 1.0, "language": "en-IN"},
    "calm": {"rate": 0.8, "pitch": 0.9, "language": "en-IN"},
}
FORBIDDEN_RE = re.compile(
    r"\byou (?:are diagnosed|have (?:an?|the) (?!appointment|session|visit|dose|check))\b|"
    r"\byour condition is\b|\bthis (?:indicates|means you have)\b",
    re.I,
)
SAFE_REPLACEMENT = "Please consult your doctor for any clinical assessment."
DISCLAIMER = " For any medical questions, please consult your doctor."


def generate_voice_payload(req: VoiceRequest) -> VoiceResponse:
    tone = req.tone if req.tone in TONE_CONFIGS else "gentle"
    text = SAFE_REPLACEMENT if FORBIDDEN_RE.search(req.text) else req.text.strip()
    return VoiceResponse(tts_text=text + DISCLAIMER, voice_params=TONE_CONFIGS[tone])


def _decode_tts_sse(content: bytes, sample_rate: int = 24000) -> bytes:
    """Decode Gnani's SSE audio events into one playable WAV byte stream."""
    if content.startswith(b"RIFF"):
        return content

    text = content.decode("utf-8", errors="replace")
    indexed_chunks: list[tuple[int, bytes]] = []
    unindexed_chunks: list[bytes] = []
    for block in re.split(r"\r?\n\r?\n", text):
        event = "message"
        data_lines = []
        for line in block.splitlines():
            if line.startswith("event:"):
                event = line.partition(":")[2].strip()
            elif line.startswith("data:"):
                data_lines.append(line.partition(":")[2].strip())
        if not data_lines:
            continue
        payload = "\n".join(data_lines)
        if event == "error":
            raise RuntimeError("Gnani TTS reported an audio-generation error.")
        if event in {"completed", "complete"}:
            try:
                result = json.loads(payload)
            except json.JSONDecodeError as exc:
                raise RuntimeError("Gnani TTS returned an unreadable completion event.") from exc
            if result.get("status") not in (None, "success"):
                raise RuntimeError("Gnani TTS did not complete successfully.")
        elif event == "audio_chunk":
            try:
                unindexed_chunks.append(base64.b64decode(payload, validate=True))
            except (ValueError, base64.binascii.Error) as exc:
                raise RuntimeError("Gnani TTS returned an invalid audio chunk.") from exc
        elif event == "chunk":
            try:
                item = json.loads(payload)
                encoded_audio = item.get("audio", "")
                if encoded_audio:
                    audio = base64.b64decode(encoded_audio, validate=True)
                    index = item.get("chunk_index")
                    if isinstance(index, int):
                        indexed_chunks.append((index, audio))
                    else:
                        unindexed_chunks.append(audio)
            except (json.JSONDecodeError, ValueError, base64.binascii.Error) as exc:
                raise RuntimeError("Gnani TTS returned an invalid audio chunk.") from exc

    chunks = [chunk for _, chunk in sorted(indexed_chunks)] + unindexed_chunks
    if not chunks:
        raise RuntimeError("Gnani TTS returned no audio chunks.")
    if len(chunks) == 1 and chunks[0].startswith(b"RIFF"):
        return chunks[0]

    channels, sample_width, frame_rate = 1, 2, sample_rate
    pcm = bytearray()
    for chunk in chunks:
        if chunk.startswith(b"RIFF"):
            try:
                with wave.open(io.BytesIO(chunk), "rb") as wav:
                    channels = wav.getnchannels()
                    sample_width = wav.getsampwidth()
                    frame_rate = wav.getframerate()
                    pcm.extend(wav.readframes(wav.getnframes()))
            except (wave.Error, EOFError) as exc:
                raise RuntimeError("Gnani TTS returned a malformed WAV chunk.") from exc
        else:
            pcm.extend(chunk)
    if not pcm:
        raise RuntimeError("Gnani TTS returned empty audio.")

    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setnchannels(channels)
        wav.setsampwidth(sample_width)
        wav.setframerate(frame_rate)
        wav.writeframes(pcm)
    return output.getvalue()

async def transcribe_audio(audio: bytes, filename: str, language_code: str) -> dict:
    key = os.getenv("GNANI_API_KEY", "").strip()
    if not key:
        raise RuntimeError("Set GNANI_API_KEY in punarvava-backend/.env to enable Gnani STT.")
    supported = {"en-IN", "hi-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "mr-IN", "bn-IN", "gu-IN", "pa-IN"}
    if language_code not in supported:
        language_code = "en-IN"
    payload = {
        "language_code": language_code,
        "preferred_language": language_code,
        "format": "transcribe",
        "itn_native_numerals": "true",
        "model": os.getenv("GNANI_STT_MODEL", "prisma-v3.0"),
    }
    try:
        async with httpx.AsyncClient(timeout=35) as client:
            response = await client.post(
                "https://api.vachana.ai/stt/v3",
                headers={"X-API-Key-ID": key},
                data=payload,
                files={"audio_file": (filename, audio, "application/octet-stream")},
            )
        response.raise_for_status()
        result = response.json()
        transcript = result.get("transcript", "").strip()
        if not result.get("success", True) or not transcript:
            raise ValueError("Gnani returned no transcript; try a supported audio recording.")
        return {
            "transcript": transcript,
            "language_code": result.get("detected_language_code", language_code),
        }
    except httpx.HTTPStatusError as exc:
        raise ValueError(f"Gnani STT HTTP {exc.response.status_code}. Check key, audio format and quota.") from exc
    except httpx.RequestError as exc:
        raise ValueError("Could not reach Gnani STT; check backend internet.") from exc


async def synthesize_audio(text: str, tone: str = "gentle") -> bytes:
    key = os.getenv("GNANI_API_KEY", "").strip()
    if not key:
        raise RuntimeError("Set GNANI_API_KEY in punarvava-backend/.env to enable Gnani TTS.")
    voice = os.getenv("GNANI_TTS_VOICE", "Kaveri")
    language = os.getenv("GNANI_TTS_LANGUAGE", "en-IN")
    speed = {"gentle": 0.9, "neutral": 1.0, "cheerful": 1.05, "clear": 1.0, "calm": 0.85}.get(tone, 0.9)
    payload = {
        "text": text[:1800],
        "voice": voice,
        "model": os.getenv("GNANI_TTS_MODEL", "timbre-v2.5"),
        "language": language,
        "speed": speed,
        "audio_config": {
            "sample_rate": 24000,
            "num_channels": 1,
            "sample_width": 2,
            "encoding": "linear_pcm",
            "container": "wav",
        },
    }
    try:
        async with httpx.AsyncClient(timeout=45) as client:
            response = await client.post(
                "https://api.vachana.ai/api/v1/tts/sse",
                headers={"X-API-Key-ID": key, "Content-Type": "application/json"},
                json=payload,
            )
        response.raise_for_status()
        return _decode_tts_sse(response.content, sample_rate=payload["audio_config"]["sample_rate"])
    except httpx.HTTPStatusError as exc:
        raise RuntimeError(f"Gnani TTS HTTP {exc.response.status_code}; check key, voice and quota.") from exc
    except httpx.RequestError as exc:
        raise RuntimeError("Could not reach Gnani TTS; check backend internet.") from exc





