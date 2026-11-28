from pathlib import Path
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)
DATA = Path(__file__).resolve().parent.parent / "data"

MEERA = {"caregiver_start": "08:00", "caregiver_end": "11:30",
         "can_travel_alone": False, "mobility": "walker_assisted"}

def pipeline(text, constraints):
    ex = client.post("/extract-discharge", json={"document_id": "doc1", "text": text})
    assert ex.status_code == 200
    body = ex.json()
    assert body["human_confirmation_required"] is True
    tasks = body["tasks"]
    assert tasks and all(t["confirmed"] is False for t in tasks)
    for t in tasks:
        t["confirmed"] = True           # simulates the human confirmation gate
    r = client.post("/check-feasibility", json={"tasks": tasks, "constraints": constraints})
    assert r.status_code == 200
    return tasks, r.json()

def test_health():
    assert client.get("/health").json()["status"] == "ok"

def test_meera_original_is_feasible():
    text = (DATA / "synthetic_discharge_meera.txt").read_text(encoding="utf-8-sig")
    _, res = pipeline(text, MEERA)
    assert res["status"] == "FEASIBLE"

def test_meera_afternoon_physio_conflict_routes_to_careconnect():
    text = ("08:00 AM - Morning prescribed medicine, after food.\n"
            "03:00 PM - Assisted knee physiotherapy, 45 minutes, caregiver present.\n"
            "04:00 PM - Wound dressing check.\n")
    tasks, res = pipeline(text, MEERA)
    assert res["status"] == "INFEASIBLE"
    assert res["conflicts"][0]["action"] == "ROUTE_TO_CARECONNECT"
    assert len(res["preserved_tasks"]) == len(tasks)          # nothing silently deleted
    chat = client.post("/chat", json={"confirmed_discharge_text": text,
                                      "alerts": {"status": "INFEASIBLE"},
                                      "question": "What should I do?"}).json()
    assert chat["route_to_careconnect"] is True

def test_postnatal_transport_conflict():
    text = (DATA / "synthetic_discharge_postnatal.txt").read_text(encoding="utf-8-sig")
    c = {"caregiver_start": "09:00", "caregiver_end": "13:00",
         "can_travel_alone": False, "mobility": "walker_assisted"}
    _, res = pipeline(text, c)
    assert res["status"] == "INFEASIBLE"
    assert any("transport" in x["reason"].lower() for x in res["conflicts"])

def test_red_flag_trend_urgent():
    days = [{"day": d, "pain": 3.0, "temperature": 37.0, "sleep_hours": 7.0,
             "mobility_score": 5.0, "vomiting_flag": 0, "headache_flag": 0} for d in (1, 2)]
    days.append({"day": 3, "pain": 7.0, "temperature": 37.2, "sleep_hours": 4.0,
                 "mobility_score": 3.0, "vomiting_flag": 1, "headache_flag": 1})
    r = client.post("/analyze-trends", json={"patient_id": "patient-x", "check_ins": days}).json()
    assert r["severity"] == "URGENT_ESCALATE"
    assert r["anomaly_detected"] is True