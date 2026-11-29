# Punarvava · BioForge 2026

This branch integrates the core solver/LSTM and Vault/RAG/voice backend with an Expo Go demo based on the supplied Stitch design, plus Gaurikaa's physiotherapy and integrative timing features.

- Backend: FastAPI, OR-Tools CP-SAT feasibility, synthetic-data PyTorch LSTM plus review rules, discharge extraction, retrieved-plan Maatri, Gnani STT/TTS, and a local demo CareConnect request.
- Mobile: local demo sign-in, plan upload and human confirmation, schedule review, trend check-in, Maatri voice, prototype knee-angle/photo scoring, Allopathy/AYUSH timing log, care circle, recovery garden and support request.

See punarvava-mobile/README.md. Run backend with uvicorn app.main:app --host 0.0.0.0 --port 8000; set EXPO_PUBLIC_API_URL to laptop Wi-Fi IPv4; run npx expo start --lan.

Synthetic demo data only. CareConnect does not contact a clinician. Model outputs are unvalidated review signals, not diagnosis or clinical accuracy claims. Gemini free-tier prompts may be used to improve Google products, so never send real patient records. Do not commit populated .env files.

Work is on codex/punarvava-expo-e2e, based on integration/milestone-1. Origin: https://github.com/aadhibhatm21-tech/punarnava-bioforge-2026.git.
