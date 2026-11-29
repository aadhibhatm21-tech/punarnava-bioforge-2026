# app/anomaly_model.py — Owner: Aadhishree
# Dual-Layer Symptom Trend Analyzer:
#   Layer 1: Deterministic red-flag rules route synthetic examples for review
#   Layer 2: PyTorch LSTM Autoencoder (catches subtle multi-variable recovery drift)
# SAFETY: Outputs a "review needed" signal for CareConnect, NEVER a diagnosis.

import os
import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from app.schemas import TrendRequest, TrendResponse

FEATURE_COLS = [
    "pain",
    "temperature",
    "sleep_hours",
    "mobility_score",
    "vomiting_flag",
    "headache_flag",
]
SEQ_LEN = 3
_LSTM_CACHE: dict = {}


class RecoveryLSTMAutoencoder(nn.Module):
    def __init__(self, n_features: int = 6, hidden_dim: int = 16):
        super().__init__()
        self.encoder = nn.LSTM(
            input_size=n_features, hidden_size=hidden_dim, batch_first=True
        )
        self.decoder = nn.LSTM(
            input_size=hidden_dim, hidden_size=hidden_dim, batch_first=True
        )
        self.output_layer = nn.Linear(hidden_dim, n_features)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        _, (h_n, _) = self.encoder(x)
        latent = h_n[-1].unsqueeze(1).repeat(1, x.size(1), 1)
        decoded, _ = self.decoder(latent)
        return self.output_layer(decoded)


def _build_windows(sequences: list[np.ndarray], seq_len: int = SEQ_LEN) -> np.ndarray:
    windows = []
    for seq in sequences:
        if len(seq) >= seq_len:
            for i in range(len(seq) - seq_len + 1):
                windows.append(seq[i : i + seq_len])
    return np.array(windows, dtype=np.float32)


def _load_healthy_sequences(patient_ids: list[str]) -> list[np.ndarray]:
    csv_path = os.path.join(
        os.path.dirname(__file__), "..", "data", "checkin_timeseries.csv"
    )
    if os.path.exists(csv_path):
        df = pd.read_csv(csv_path)
        healthy_df = df[df["patient_id"].isin(patient_ids)]
        seqs = []
        for _, grp in healthy_df.groupby("patient_id"):
            grp_sorted = grp.sort_values("day")
            seqs.append(grp_sorted[FEATURE_COLS].to_numpy(dtype=np.float32))
        if seqs:
            return seqs

    # Deterministic fallback healthy recovery curves
    rng = np.random.default_rng(42)
    seqs = []
    for _ in range(max(1, len(patient_ids))):
        days = np.arange(1, 15)
        pain = np.clip(3.0 - days * 0.1 + rng.normal(0, 0.3, size=14), 0.5, 10.0)
        temp = rng.uniform(36.5, 37.2, size=14)
        sleep = rng.uniform(6.8, 8.4, size=14)
        mobility = np.clip(4.0 + days * 0.3 + rng.normal(0, 0.3, size=14), 0.0, 10.0)
        zeros = np.zeros(14)
        seqs.append(
            np.column_stack([pain, temp, sleep, mobility, zeros, zeros]).astype(np.float32)
        )
    return seqs


def get_trained_lstm() -> dict:
    if _LSTM_CACHE:
        return _LSTM_CACHE

    # Small CPU batches train faster without excessive BLAS thread overhead.
    if torch.get_num_threads() > 1:
        torch.set_num_threads(1)

    torch.manual_seed(42)
    # Fit/calibrate at patient level to avoid reusing calibration data for training.
    healthy_seqs = _load_healthy_sequences([f"patient-{i:03d}" for i in range(6, 16)])
    calibration_seqs = _load_healthy_sequences([f"patient-{i:03d}" for i in range(16, 21)])
    windows = _build_windows(healthy_seqs, SEQ_LEN)

    mean = windows.mean(axis=(0, 1))
    std = np.maximum(windows.std(axis=(0, 1)), 0.25)
    norm_windows = (windows - mean) / std

    x_tensor = torch.tensor(norm_windows, dtype=torch.float32)
    model = RecoveryLSTMAutoencoder(n_features=len(FEATURE_COLS), hidden_dim=16)
    optimizer = torch.optim.Adam(model.parameters(), lr=0.02)
    criterion = nn.MSELoss()

    model.train()
    for _ in range(60):
        optimizer.zero_grad()
        recon = model(x_tensor)
        loss = criterion(recon, x_tensor)
        loss.backward()
        optimizer.step()

    model.eval()
    with torch.no_grad():
        recon = model(x_tensor)
        per_window_mse = ((recon - x_tensor) ** 2).mean(dim=(1, 2)).numpy()

    threshold = float(np.max(per_window_mse) * 1.25)
    if calibration_seqs:
        calibration_windows = _build_windows(calibration_seqs, SEQ_LEN)
        calibration_tensor = torch.tensor((calibration_windows - mean) / std, dtype=torch.float32)
        with torch.no_grad():
            calibration_recon = model(calibration_tensor)
            calibration_mse = ((calibration_recon - calibration_tensor) ** 2).mean(dim=(1, 2)).numpy()
        threshold = float(np.max(calibration_mse) * 1.25)
    _LSTM_CACHE.update(
        {"model": model, "mean": mean, "std": std, "threshold": threshold, "threshold_source": "synthetic patient-016..020 calibration"}
    )
    return _LSTM_CACHE


def _check_lstm_drift(check_ins) -> tuple[bool, list[str]]:
    sorted_cins = sorted(check_ins, key=lambda c: c.day)
    if len(sorted_cins) < SEQ_LEN:
        return False, []

    state = get_trained_lstm()
    model = state["model"]
    mean = state["mean"]
    std = state["std"]
    threshold = state["threshold"]

    arr = np.array(
        [[getattr(c, col) for col in FEATURE_COLS] for c in sorted_cins],
        dtype=np.float32,
    )
    windows = _build_windows([arr], SEQ_LEN)
    norm_windows = (windows - mean) / std
    x_tensor = torch.tensor(norm_windows, dtype=torch.float32)

    with torch.no_grad():
        recon = model(x_tensor)
        sq_err = ((recon - x_tensor) ** 2).numpy()

    window_mses = sq_err.mean(axis=(1, 2))
    max_idx = int(np.argmax(window_mses))
    max_mse = float(window_mses[max_idx])

    if max_mse > threshold:
        feat_errors = sq_err[max_idx].mean(axis=0)
        top_indices = np.argsort(feat_errors)[::-1][:2]
        drivers = [FEATURE_COLS[i] for i in top_indices if feat_errors[i] > 0.5]
        driver_str = ", ".join(drivers) if drivers else "multi-symptom pattern"
        start_day = sorted_cins[max_idx].day
        end_day = sorted_cins[max_idx + SEQ_LEN - 1].day
        return True, [
            f"LSTM Autoencoder flagged multi-day recovery drift (days {start_day}-{end_day}, "
            f"reconstruction MSE={max_mse:.2f} > threshold={threshold:.2f}) "
            f"driven by {driver_str} — clinician review recommended."
        ]

    return False, []


def _check_deterministic_red_flags(check_ins) -> tuple:
    reasons = []
    max_severity = "NORMAL"
    sorted_cins = sorted(check_ins, key=lambda c: c.day)

    # Rule 1: Post-anesthesia red flag — headache + vomiting same day
    for c in sorted_cins:
        if c.headache_flag == 1 and c.vomiting_flag == 1:
            reasons.append(
                f"Day {c.day}: Headache and vomiting co-occurring — "
                "route to CareConnect for professional review."
            )
            max_severity = "URGENT_ESCALATE"

    # Rule 2: Fever — temperature > 38.5°C for 2+ consecutive days
    high_temp_days = [c.day for c in sorted_cins if c.temperature > 38.5]
    if len(high_temp_days) >= 2:
        for i in range(len(high_temp_days) - 1):
            if high_temp_days[i + 1] - high_temp_days[i] == 1:
                reasons.append(
                    f"Temperature above 38.5°C on days "
                    f"{high_temp_days[i]} and {high_temp_days[i+1]}."
                )
                if max_severity == "NORMAL":
                    max_severity = "REVIEW_NEEDED"

    # Rule 3: Meaningful pain rise across three consecutive daily reports.
    pains = [(c.day, c.pain) for c in sorted_cins]
    for i in range(2, len(pains)):
        window = pains[i - 2:i + 1]
        consecutive = window[1][0] == window[0][0] + 1 and window[2][0] == window[1][0] + 1
        if consecutive and window[0][1] < window[1][1] < window[2][1] and window[2][1] - window[0][1] >= 2.0 and window[2][1] >= 6.0:
            reasons.append(
                f"Pain rose by at least 2 points across three consecutive days "
                f"(ending day {window[2][0]}) — review needed."
            )
            if max_severity == "NORMAL":
                max_severity = "REVIEW_NEEDED"
            break

    # Rule 4: Meaningful mobility decline across three consecutive daily reports.
    mobilities = [(c.day, c.mobility_score) for c in sorted_cins]
    for i in range(2, len(mobilities)):
        window = mobilities[i - 2:i + 1]
        consecutive = window[1][0] == window[0][0] + 1 and window[2][0] == window[1][0] + 1
        if consecutive and window[0][1] > window[1][1] > window[2][1] and window[0][1] - window[2][1] >= 2.0 and window[2][1] <= 4.0:
            reasons.append(
                f"Mobility fell by at least 2 points across three consecutive days "
                f"(ending day {window[2][0]}) — physiotherapy review needed."
            )
            if max_severity == "NORMAL":
                max_severity = "REVIEW_NEEDED"
            break

    return bool(reasons), reasons, max_severity


def analyze_symptom_trends(req: TrendRequest) -> TrendResponse:
    """
    Dual-layer symptom check-in analyzer (Deterministic Rules + LSTM Autoencoder).
    SAFETY: Output is a "review needed" signal, NEVER a diagnosis.
    """
    rule_anomaly, reasons, severity = _check_deterministic_red_flags(req.check_ins)
    lstm_anomaly, lstm_reasons = _check_lstm_drift(req.check_ins)

    combined_reasons = reasons + lstm_reasons
    is_anomaly = rule_anomaly or lstm_anomaly
    if is_anomaly and severity == "NORMAL":
        severity = "REVIEW_NEEDED"

    return TrendResponse(
        patient_id=req.patient_id,
        anomaly_detected=is_anomaly,
        changed_features=combined_reasons,
        severity=severity,
    )


if __name__ == "__main__":
    state = get_trained_lstm()
    print(f"LSTM Autoencoder trained successfully | Anomaly MSE threshold: {state['threshold']:.4f}")
