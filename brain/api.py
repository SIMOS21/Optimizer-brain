"""Optional REST API. LLM clients may supply JSON but cannot bypass validation."""
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .models import Scenario
from .optimizer import solve
from .solvers.api import router as generic_router

app = FastAPI(title='Optimization Brain API', version='0.1.0')
app.include_router(generic_router)


class OptimizationRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    scenario: dict[str, Any]
    time_limit_seconds: float = Field(default=20, gt=0, le=300)


@app.post('/optimize')
def optimize(req: OptimizationRequest) -> dict[str, Any]:
    try:
        scenario = Scenario.from_dict(req.scenario)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    solution = solve(scenario, time_limit_seconds=req.time_limit_seconds)
    return solution.to_dict()


@app.get('/health')
def health() -> dict[str, str | bool]:
    return {'status': 'ok', 'brain': 'milp-highs', 'llm_required': False}
