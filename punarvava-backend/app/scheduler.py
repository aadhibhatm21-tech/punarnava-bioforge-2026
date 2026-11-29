# CP-SAT feasibility check for fixed-time recovery tasks.
from ortools.sat.python import cp_model
from app.schemas import FeasibilityRequest, FeasibilityResponse, ConflictDetail

def _time_to_minutes(value: str) -> int:
    try:
        hour, minute = (int(part) for part in value.split(":"))
    except (ValueError, AttributeError) as exc:
        raise ValueError(f"Invalid time '{value}'; expected HH:MM.") from exc
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        raise ValueError(f"Invalid time '{value}'; expected valid 24-hour time.")
    return hour * 60 + minute

def evaluate_feasibility(req: FeasibilityRequest) -> FeasibilityResponse:
    c = req.constraints
    cg_start, cg_end = _time_to_minutes(c.caregiver_start), _time_to_minutes(c.caregiver_end)
    conflicts, starts, ends = [], {}, {}
    for task in req.tasks:
        start = _time_to_minutes(task.start_time)
        if task.duration_minutes <= 0:
            raise ValueError(f"Task '{task.id}' must have a positive duration.")
        starts[task.id], ends[task.id] = start, start + task.duration_minutes
        if task.needs_caregiver and not (start >= cg_start and ends[task.id] <= cg_end):
            conflicts.append(ConflictDetail(task_id=task.id, task_name=task.name,
                reason=(f"Task requires caregiver assistance. Task runs {task.start_time} for "
                f"{task.duration_minutes} min, but caregiver is only available "
                f"{c.caregiver_start}-{c.caregiver_end}."), action="ROUTE_TO_CARECONNECT"))
        if task.needs_transport and not c.can_travel_alone:
            conflicts.append(ConflictDetail(task_id=task.id, task_name=task.name,
                reason=f"Task requires transport, but patient mobility is '{c.mobility}' and cannot travel alone.",
                action="ROUTE_TO_CARECONNECT"))
    model = cp_model.CpModel()
    intervals = [model.NewFixedSizeIntervalVar(starts[t.id], t.duration_minutes, f"task_{i}")
                 for i, t in enumerate(req.tasks)]
    if intervals:
        model.AddNoOverlap(intervals)
    for i, left in enumerate(req.tasks):
        for right in req.tasks[i + 1:]:
            if max(starts[left.id], starts[right.id]) < min(ends[left.id], ends[right.id]):
                for task, other in ((left, right), (right, left)):
                    conflicts.append(ConflictDetail(task_id=task.id, task_name=task.name,
                        reason=f"Overlaps with '{other.name}' at its fixed time; both tasks are preserved.",
                        action="ROUTE_TO_CARECONNECT"))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 2.0
    code = solver.Solve(model)
    feasible = code in (cp_model.OPTIMAL, cp_model.FEASIBLE) and not conflicts
    status = "FEASIBLE" if feasible else ("INFEASIBLE" if conflicts or code == cp_model.INFEASIBLE else "UNKNOWN")
    return FeasibilityResponse(status=status, conflicts=conflicts, preserved_tasks=req.tasks)
