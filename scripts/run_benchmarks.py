"""Run reproducible synthetic benchmarks through the real Brain solver."""

import json
from pathlib import Path

from brain.organization.project import load_organization_file
from brain.organization.runtime import solve_organization
from brain.solvers.contracts import SolveSettings


ROOT = Path(__file__).resolve().parents[1]
PROJECTS = (
    ("industry", ROOT / "examples/organizations/factory/project.json"),
    ("university", ROOT / "examples/organizations/university/project.json"),
    ("hospital", ROOT / "templates/hospital/project.json"),
    ("project", ROOT / "templates/project/project.json"),
)


def main() -> int:
    results = []
    for template_id, path in PROJECTS:
        model = load_organization_file(path).model_dump(mode="json")
        solved = solve_organization(model, SolveSettings()).solve
        result = {
            "template": template_id,
            "status": solved.status,
            "public_status": solved.public_status,
            "objective": str(solved.objective_value)
            if solved.objective_value is not None
            else None,
            "verified_plan": solved.validation_report.valid if solved.validation_report else False,
            "certificate_scope": solved.certificate_scope,
        }
        results.append(result)
        print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
