<div align="center">

# PUNARVAVA
### *Your Recovery. Your Companion.* — Because recovery should not stop at discharge.

![FastAPI](https://img.shields.io/badge/FastAPI-0.111-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![OR-Tools](https://img.shields.io/badge/OR--Tools-CP--SAT-4f46e5?style=for-the-badge)
![PyTorch](https://img.shields.io/badge/PyTorch-LSTM-ee4c2c?style=for-the-badge&logo=pytorch&logoColor=white)
![MediaPipe](https://img.shields.io/badge/MediaPipe-Pose-f59e0b?style=for-the-badge)

</div>

> **Clinical Safety Disclaimer:** All patient data in this repository is **100% synthetic** and exists solely for hackathon testing. This prototype is **not** a clinically validated medical device and never diagnoses conditions, prescribes treatments, or alters dosages.

---

## Overview

**PUNARVAVA** is an AI-assisted post-hospitalisation recovery coordination backend designed for older adult post-surgical and postnatal recovery pathways. It pairs deterministic mathematical feasibility checking with human-in-the-loop document extraction, symptom trend anomaly detection, physiotherapy movement-quality scoring, AYUSH–Allopathy schedule coordination, and a guardrailed voice/chat companion.

---

## Clinical Safety Rules (Non-Negotiable)

| Allowed | Strictly Prohibited |
| :--- | :--- |
| Extract text from discharge sheets as unconfirmed candidates | Diagnose any medical condition |
| Check schedule feasibility mathematically (OR-Tools CP-SAT) | Autonomously approve or reject medicines |
| Detect symptom trend anomalies as *"review signals"* | Alter doses, timings, or treatment durations |
| Flag AYUSH–Allopathy schedule timing overlaps | Claim pharmacological interchangeability of AYUSH |
| Route conflicts & warnings to **CareConnect** for review | Commit real patient data or API keys to the repo |

**Core Principle:** *The system assists, organises, and flags. The human clinician decides.*

---

## 4-Layer Architecture

```mermaid
flowchart TD
    A["<b>Layer 1: Document Understanding</b><br/>Tesseract OCR & Structured Extraction → Candidate Tasks<br/><i>Safety Gate: human_confirmation_required = true</i>"]
    B["<b>Layer 2: Mandatory Human Verification</b><br/>Every extracted task stays <code>confirmed = false</code><br/>until verified against the original source document"]

    subgraph L3 ["<b>Layer 3: Decision Brain (Deterministic + Prototype ML)</b>"]
        direction LR
        C1["<b>OR-Tools CP-SAT</b><br/>Schedule Feasibility<br/><i>app/scheduler.py</i>"]
        C2["<b>Red Flags + PyTorch LSTM</b><br/>Symptom Trend Anomalies<br/><i>app/anomaly_model.py</i>"]
        C3["<b>MediaPipe Physio Scorer</b><br/>Knee Angle Quality Signal<br/><i>app/physio_eval.py</i>"]
        C4["<b>AYUSH Overlap Rules</b><br/>Schedule Timing Checks<br/><i>app/ayush_rules.py</i>"]
    end

    D["<b>Layer 4: Controlled Companion & Voice Layer</b><br/>Guardrailed LLM Chat + Maatri TTS Read-Aloud<br/><i>app/vault_rag.py & app/voice_maatri.py</i>"]
    E(["<b>CareConnect Human Clinician Review</b><br/>Conflicts & alerts routed — tasks never deleted"])

    A --> B
    B --> L3
    L3 --> D
    D --> E

    style A fill:#0f766e,stroke:#14b8a6,color:#ffffff
    style B fill:#b45309,stroke:#f59e0b,color:#ffffff
    style L3 fill:#0f172a,stroke:#38bdf8,color:#ffffff
    style C1 fill:#1e293b,stroke:#38bdf8,color:#ffffff
    style C2 fill:#1e293b,stroke:#38bdf8,color:#ffffff
    style C3 fill:#1e293b,stroke:#38bdf8,color:#ffffff
    style C4 fill:#1e293b,stroke:#38bdf8,color:#ffffff
    style D fill:#3730a3,stroke:#818cf8,color:#ffffff
    style E fill:#881337,stroke:#fb7185,color:#ffffff
```

---

## Repository Structure

```text
punarvava-bioforge-2026/
└── punarvava-backend/
    ├── app/
    │   ├── __init__.py
    │   ├── main.py            # FastAPI server & route wiring
    │   ├── schemas.py         # Shared Pydantic contracts
    │   ├── scheduler.py       # OR-Tools CP-SAT feasibility engine
    │   ├── anomaly_model.py   # Red-flag rules + LSTM Autoencoder
    │   ├── vault_rag.py       # OCR extraction + guardrailed chat
    │   ├── voice_maatri.py    # Maatri TTS adapter
    │   ├── physio_eval.py     # Knee angle scorer + MediaPipe Pose
    │   └── ayush_rules.py     # AYUSH–Allopathy schedule overlap rules
    ├── data/
    │   ├── synthetic_scenarios.json
    │   └── checkin_timeseries.csv
    ├── tests/
    │   ├── test_scheduler.py
    │   ├── test_vault.py
    │   └── test_physio.py
    ├── .gitignore
    ├── generate_data.py       # Synthetic scenario & time-series generator
    ├── evaluate.py            # Feasibility solver benchmark runner
    ├── requirements.txt
    └── README.md
```

---

## API Endpoints

| Endpoint | Method | Purpose | Owner |
| :--- | :--- | :--- | :--- |
| `/health` | `GET` | Service health check | Aadhishree |
| `/extract-discharge` | `POST` | Extract candidate tasks (`confirmed=false`) | Adit |
| `/check-feasibility` | `POST` | Run CP-SAT feasibility check on schedule & constraints | Aadhishree |
| `/analyze-trends` | `POST` | Detect symptom red flags & LSTM anomalies | Aadhishree |
| `/evaluate-physio` | `POST` | Score knee angle (degrees) as prototype quality signal | Gaurikaa |
| `/evaluate-physio/image` | `POST` | Extract knee angle from uploaded image via MediaPipe | Gaurikaa |
| `/check-integrative` | `POST` | Flag Allopathy–AYUSH schedule overlaps & proximity | Gaurikaa |
| `/chat` | `POST` | Guardrailed Q&A grounded in confirmed discharge text | Adit |
| `/maatri/voice` | `POST` | Sanitized TTS-ready text + voice tone parameters | Adit |

---

## Quick Start

```bash
# 1. Clone the repository
git clone [https://github.com/aadhibhatm21-tech/punarvava-bioforge-2026.git](https://github.com/aadhibhatm21-tech/punarvava-bioforge-2026.git)
cd punarvava-bioforge-2026/punarvava-backend

# 2. Create and activate a virtual environment
python -m venv venv
.\venv\Scripts\Activate.ps1   # Windows PowerShell

# 3. Install dependencies
python -m pip install --upgrade pip
python -m pip install -r requirements.txt

# 4. Generate synthetic datasets & train the prototype LSTM
python generate_data.py
python app/anomaly_model.py

# 5. Start the FastAPI server
python -m uvicorn app.main:app --reload
```

Open interactive Swagger docs at `http://127.0.0.1:8000/docs`.

---

## Benchmarking & Testing

```bash
# Run feasibility solver benchmark across 30 synthetic scenarios
python evaluate.py

# Run regression tests
pytest -v
```

---

## Datasets & AI Disclosure

- **Synthetic Data (`generate_data.py`):** 100% team-authored synthetic data (30 post-surgical/postnatal recovery scenarios + 140 daily symptom check-in rows).
- **Optional Rehab Reference Dataset:** UI-PRMD (Zenodo) for physiotherapy joint-angle validation.
- **Solvers & Models:** Google OR-Tools CP-SAT (exact constraint solver, not ML), PyTorch LSTM Autoencoder (prototype anomaly detection), MediaPipe Pose (landmark extraction), Tesseract OCR, and Gemini 1.5 Flash (optional guardrailed chat layer; API key stored locally in `.env`, never committed).

---

## Team

- **Aadhishree** — FastAPI Server, Shared Schemas, CP-SAT Feasibility Solver, LSTM Anomaly Detection, Synthetic Data
- **Adit** — Vault OCR, Guardrailed LLM/RAG Chat, Maatri Voice Adapter
- **Gaurikaa** — Physio Evaluation (Joint Angle & MediaPipe), AYUSH Schedule Rules, Benchmarking (`evaluate.py`)
- **Sajida** — Frontend UI
````[cite: 1, 2, 3, 28, 31, 34]
