# evaluate.py - synthetic-only demo benchmark for CP-SAT and the trend detector.
import json
import pandas as pd
from app.schemas import (
    RecoveryTask,
    PatientConstraints,
    FeasibilityRequest,
    SymptomCheckin,
    TrendRequest,
)
from app.scheduler import evaluate_feasibility
from app.anomaly_model import (
    analyze_symptom_trends,
    _check_deterministic_red_flags,
    _check_lstm_drift,
)


def _record(cm: dict, actual_positive: bool, predicted_positive: bool) -> None:
    if actual_positive:
        cm["tp" if predicted_positive else "fn"] += 1
    else:
        cm["fp" if predicted_positive else "tn"] += 1


def _print_rates(name: str, cm: dict) -> None:
    recall_den = cm["tp"] + cm["fn"]
    spec_den = cm["tn"] + cm["fp"]
    recall = 100 * cm["tp"] / recall_den if recall_den else 0.0
    specificity = 100 * cm["tn"] / spec_den if spec_den else 0.0
    print(f"{name} recall              : {cm['tp']}/{recall_den} ({recall:.1f}%)")
    print(f"{name} specificity         : {cm['tn']}/{spec_den} ({specificity:.1f}%)")


def evaluate_scheduler() -> None:
    with open("data/synthetic_scenarios.json", "r", encoding="utf-8") as f:
        scenarios = json.load(f)

    infeasible_count = feasible_count = 0
    total_tasks_in = total_tasks_preserved = careconnect_routes = 0
    for scenario in scenarios:
        tasks = [RecoveryTask(**task) for task in scenario["tasks"]]
        constraints = PatientConstraints(**scenario["constraints"])
        result = evaluate_feasibility(FeasibilityRequest(tasks=tasks, constraints=constraints))
        total_tasks_in += len(tasks)
        total_tasks_preserved += len(result.preserved_tasks)
        if result.status == "INFEASIBLE":
            infeasible_count += 1
            careconnect_routes += sum(
                conflict.action == "ROUTE_TO_CARECONNECT" for conflict in result.conflicts
            )
        else:
            feasible_count += 1

    preservation_rate = 100 * total_tasks_preserved / total_tasks_in if total_tasks_in else 0.0
    print("=== CP-SAT FEASIBILITY SOLVER (SYNTHETIC) ===")
    print(f"Scenarios evaluated        : {len(scenarios)} (15 older-adult + 15 postnatal)")
    print(f"Feasible schedules         : {feasible_count}")
    print(f"Infeasible schedules caught: {infeasible_count} ({careconnect_routes} conflict items routed)")
    print(f"Tasks preserved            : {total_tasks_preserved}/{total_tasks_in} ({preservation_rate:.1f}%)")


def evaluate_trend_detector() -> None:
    df = pd.read_csv("data/checkin_timeseries.csv")
    deteriorating_ids = {f"patient-{i:03d}" for i in range(1, 6)}
    evaluation_ids = deteriorating_ids | {f"patient-{i:03d}" for i in range(21, 31)}
    matrices = {name: {key: 0 for key in ("tp", "fn", "tn", "fp")}
                for name in ("Combined", "LSTM-only", "Rules-only")}

    for patient_id, group in df[df["patient_id"].isin(evaluation_ids)].groupby("patient_id"):
        check_ins = [
            SymptomCheckin(
                day=int(row["day"]),
                pain=float(row["pain"]),
                temperature=float(row["temperature"]),
                sleep_hours=float(row["sleep_hours"]),
                mobility_score=float(row["mobility_score"]),
                vomiting_flag=int(row["vomiting_flag"]),
                headache_flag=int(row["headache_flag"]),
            )
            for _, row in group.sort_values("day").iterrows()
        ]
        actual_positive = patient_id in deteriorating_ids
        combined = analyze_symptom_trends(
            TrendRequest(patient_id=str(patient_id), check_ins=check_ins)
        ).anomaly_detected
        lstm, _ = _check_lstm_drift(check_ins)
        rules, _, _ = _check_deterministic_red_flags(check_ins)
        for name, detected in (("Combined", combined), ("LSTM-only", lstm), ("Rules-only", rules)):
            _record(matrices[name], actual_positive, detected)

    print("=== TREND DETECTOR (SYNTHETIC, PATIENT-LEVEL SPLIT) ===")
    print("Patients evaluated         : 15 (5 planted trajectories + 10 healthy holdouts)")
    _print_rates("Combined", matrices["Combined"])
    _print_rates("LSTM-only", matrices["LSTM-only"])
    _print_rates("Rules-only", matrices["Rules-only"])
    print("Interpretation             : smoke benchmark only; not clinical validation")
    print("Clinical safety check      : review routing only; no diagnoses issued")


if __name__ == "__main__":
    evaluate_scheduler()
    evaluate_trend_detector()
