# evaluate.py
# Owner: Gaurikaa

import json
import sys
import time

sys.path.insert(0, ".")

from app.schemas import FeasibilityRequest, PatientConstraints, RecoveryTask
from app.scheduler import evaluate_feasibility


def run_benchmark():
    print("=" * 60)
    print("PUNARVAVA Feasibility Solver Benchmark")
    print("Synthetic scenarios only - no real patient data")
    print("=" * 60)

    with open("data/synthetic_scenarios.json") as f:
        scenarios = json.load(f)

    tp = tn = fp = fn = 0
    latencies = []

    for s in scenarios:
        req = FeasibilityRequest(
            tasks=[RecoveryTask(**t) for t in s["tasks"]],
            constraints=PatientConstraints(**s["constraints"]),
        )
        expected_conflict = s["has_planted_conflict"]

        t0 = time.time()
        result = evaluate_feasibility(req)
        latencies.append((time.time() - t0) * 1000)

        got_conflict = result.status == "INFEASIBLE"

        if expected_conflict and got_conflict:
            tp += 1
        elif not expected_conflict and not got_conflict:
            tn += 1
        elif not expected_conflict and got_conflict:
            fp += 1
        else:
            fn += 1

        # Safety check: tasks must NEVER be deleted
        assert len(result.preserved_tasks) == len(s["tasks"]), (
            f"SAFETY VIOLATION: Tasks deleted in {s['scenario_id']}!"
        )

    total = len(scenarios)
    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (
        2 * precision * recall / (precision + recall)
        if (precision + recall) > 0
        else 0.0
    )
    accuracy = (tp + tn) / total if total > 0 else 0.0

    print(f"\nTotal scenarios: {total}")
    print(f"True Positives:  {tp} (conflicts correctly detected)")
    print(f"True Negatives:  {tn} (feasible correctly identified)")
    print(f"False Positives: {fp}")
    print(f"False Negatives: {fn}")
    print(f"\nAccuracy:  {accuracy:.1%}")
    print(f"Precision: {precision:.1%}")
    print(f"Recall:    {recall:.1%}")
    print(f"F1 Score:  {f1:.1%}")
    print(f"\nAvg latency: {sum(latencies) / len(latencies):.1f} ms")
    print(f"Max latency: {max(latencies):.1f} ms")
    print("\nSafety: All tasks preserved PASSED")
    print("\nNote: Metrics on synthetic planted-conflict scenarios.")
    print("They demonstrate constraint detection, not clinical efficacy.")


if __name__ == "__main__":
    run_benchmark()
```[cite: 20, 21]
