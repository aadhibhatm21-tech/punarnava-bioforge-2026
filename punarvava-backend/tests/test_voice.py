# test_voice.py
from app.schemas import VoiceRequest
from app.voice_maatri import generate_voice_payload

def test_disclaimer_appended():
    r = generate_voice_payload(VoiceRequest(text="Time for your medicine."))
    assert r.tts_text.endswith("please consult your doctor.")

def test_diagnostic_text_is_replaced():
    r = generate_voice_payload(VoiceRequest(text="You have an infection."))
    assert "infection" not in r.tts_text

def test_harmless_you_have_is_kept():
    r = generate_voice_payload(VoiceRequest(text="You have an appointment at 10."))
    assert "appointment" in r.tts_text

def test_unknown_tone_falls_back():
    r = generate_voice_payload(VoiceRequest(text="Hi", tone="angry"))
    assert r.voice_params["rate"] == 0.85

def test_tts_sse_audio_chunks_become_playable_wav():
    import base64
    import io
    import wave
    from app.voice_maatri import _decode_tts_sse

    header = base64.b64decode("UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=")
    pcm = b"\x00\x00" * 8
    event_stream = (
        "event: audio_chunk\ndata: " + base64.b64encode(header).decode() + "\n\n"
        "event: audio_chunk\ndata: " + base64.b64encode(pcm).decode() + "\n\n"
        'event: completed\ndata: {"status":"success"}\n\n'
    ).encode()
    audio = _decode_tts_sse(event_stream)
    with wave.open(io.BytesIO(audio), "rb") as wav:
        assert wav.getframerate() == 8000
        assert wav.getnframes() == 16




def test_tts_json_chunk_events_are_ordered():
    import base64
    import io
    import wave
    from app.voice_maatri import _decode_tts_sse

    first = b"\x01\x00" * 2
    second = b"\x02\x00" * 2
    event_stream = (
        'event: chunk\ndata: {"audio":"' + base64.b64encode(second).decode() + '","chunk_index":2,"is_final":false}\n\n'
        'event: chunk\ndata: {"audio":"' + base64.b64encode(first).decode() + '","chunk_index":1,"is_final":false}\n\n'
        'event: complete\ndata: {"audio":"","chunk_index":3,"is_final":true}\n\n'
    ).encode()
    audio = _decode_tts_sse(event_stream, sample_rate=24000)
    with wave.open(io.BytesIO(audio), "rb") as wav:
        assert wav.getframerate() == 24000
        assert wav.readframes(wav.getnframes()) == first + second
