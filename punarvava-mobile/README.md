# Expo Go demo

The app follows the supplied Stitch mockup's cream, forest-green, sage and lavender palette.

1. Copy .env.example to .env in this folder.
2. Keep your phone and laptop on the same Wi-Fi. Expo Go automatically uses the laptop IP from Expo LAN mode for the backend. Set EXPO_PUBLIC_API_URL in .env only if the backend is on a different host.
3. Backend terminal: cd punarvava-backend, copy .env.example to .env, activate the venv, then run: uvicorn app.main:app --host 0.0.0.0 --port 8000.
4. Mobile terminal: cd punarvava-mobile, run npm install once, then npx expo start --lan. Scan with Expo Go and choose Use synthetic Meera demo.
5. Open Plan, load the synthetic plan, tap each row to confirm it, then check feasibility. Change caregiver availability to 08:00–09:00 to show CareConnect conflict routing.
6. On Home, open Movement check to score a synthetic angle or capture a side-view demo image. Open Integrative log and keep the default 08:00/08:15 entries to show a timing-review flag.

Only put Gemini/Gnani keys in backend .env. Selectable-text PDFs work without OCR; scanned document images need Tesseract installed separately. Physio photo scoring uses MediaPipe on the backend and is a rough, unvalidated 2D demo signal; it must not guide exercise changes. Integrative checks flag schedule overlap/proximity only, not herb–drug interactions. Gnani STT requires a backend key; phone speech is the TTS fallback.

Use synthetic data only. Sign-in is local. CareConnect writes an in-memory demo request and contacts no clinician. The LSTM and rules are not clinically validated.
