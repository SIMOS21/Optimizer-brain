"""Explicit fake hosted provider for the isolated E2E sandbox only, never production."""

import json
import os
from pathlib import Path

from fastapi import FastAPI
from sqlalchemy.engine import make_url

from brain.llm_gateway.provider import NvidiaSettings
from brain.platform.api import create_app as secure_app
from brain.platform.database import set_tenant
from brain.platform.models import User
from brain.platform.nvidia_governance import (
    NvidiaArtifactExportGrant,
    NvidiaPolicyUpdate,
    grant_export,
    update_policy,
)


class DeterministicProvider:
    def complete(self, context: str) -> str:
        data = json.loads(context)
        ids = [fact["id"] for fact in data["facts"]][:8]
        return json.dumps({"schema_version": "7A.1", "fact_ids": ids})


class DeterministicFormulator:
    def complete(self, context: str) -> str:
        data = json.loads(context)
        name = "course_mathematics" if "course_mathematics" in data["message"] else "qty_A"
        target = next(t for t in data["catalog"] if t["label"] == name)
        return json.dumps(
            {
                "schema_version": "7B.1",
                "operation": "ADD_HARD_BOUND",
                "target_alias": target["alias"],
                "department_alias": target["department_alias"],
                "operator": data["operators"][0],
                "number_alias": data["numbers"][0]["alias"],
                "missing_information": [],
            }
        )


def create_app() -> FastAPI:
    url = make_url(os.environ.get("BRAIN_DATABASE_URL", ""))
    if (
        url.database != "optimizer_brain_e2e"
        or url.host not in ("127.0.0.1", "localhost", "::1")
        or os.environ.get("STUDIO_E2E") != "1"
    ):
        raise ValueError("Faux fournisseur réservé à PostgreSQL E2E local")
    folder = Path(os.environ["STUDIO_E2E_FIXTURES_DIR"])
    fixtures = [
        json.loads((folder / f"{sector}.json").read_text(encoding="utf-8"))
        for sector in ("factory", "university")
    ]
    settings = NvidiaSettings(
        api_key="synthetic-fixture-no-network",
        calls_per_hour=100,
    )
    app = secure_app(nvidia_settings=settings, explanation_provider=DeterministicProvider())
    app.state.formulation_provider = DeterministicFormulator()
    for fixture in fixtures:
        org = fixture["organization"]["id"]
        actor_id = fixture["model"]["created_by"]
        with app.state.session_factory() as session:
            set_tenant(session, org)
            actor = session.get(User, actor_id)
            if actor is None:
                raise ValueError("Synthetic NVIDIA fixture admin is missing")
            update_policy(
                session,
                actor,
                org,
                NvidiaPolicyUpdate(
                    enabled=True,
                    model=settings.model,
                    calls_per_hour=100,
                    max_tokens=settings.max_tokens,
                    consent_version="1",
                ),
                settings,
            )
        with app.state.session_factory() as session:
            set_tenant(session, org)
            actor = session.get(User, actor_id)
            if actor is None:
                raise ValueError("Synthetic NVIDIA fixture admin is missing")
            grant_export(
                session,
                actor,
                org,
                NvidiaArtifactExportGrant(
                    artifact_type="MODEL",
                    artifact_id=fixture["model"]["id"],
                    content_hash=fixture["model"]["content_hash"],
                    purpose="BOTH",
                ),
            )
    return app
