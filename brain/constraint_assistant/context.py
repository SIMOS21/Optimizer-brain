"""Deterministic public/synthetic context. Business descriptions never become instructions."""

import re
import unicodedata
from typing import Literal
from brain.kernel.numbers import decimal_value
from brain.organization import Composition
from brain.organization.composition import canonical_json, checksum
from brain.llm_gateway.provider import GatewayError, NvidiaSettings
from .contracts import CatalogTarget, FormulationInput, FormulationPreview, LiteralEvidence

QUESTIONS = {
    "TARGET": "Quelle variable ou ressource du catalogue souhaitez-vous contraindre ?",
    "BOUND": "Quelle borne exacte souhaitez-vous imposer ? Aucun montant n’est supposé.",
    "UNIT": "Précisez l’unité de la borne à partir du catalogue.",
    "SENSE": "Précisez inférieur ou égal, supérieur ou égal, ou égal ; les inégalités strictes ne sont pas prises en charge.",
    "SCOPE": "Cette tranche propose une nouvelle règle HARD sur une variable ou une capacité existante. Reformulez dans ce périmètre.",
}
UNITS = {
    "unité": "unit",
    "unités": "unit",
    "unit": "unit",
    "unités.": "unit",
    "pièces": "unit",
    "pièce": "unit",
    "eur": "EUR",
    "euro": "EUR",
    "euros": "EUR",
    "mad": "MAD",
    "usd": "USD",
    "heure": "hour",
    "heures": "hour",
    "h": "hour",
    "hour": "hour",
    "minutes": "minute",
    "minute": "minute",
    "secondes": "second",
    "second": "second",
    "kg": "kg",
    "tonnes": "tonne",
    "tonne": "tonne",
    "mètre": "meter",
    "mètres": "meter",
    "meter": "meter",
    "km": "km",
    "percent": "percent",
    "pourcent": "percent",
    "%": "percent",
    "1": "1",
}
NUMBER = re.compile(r"(?<![\w.])[-+]?[0-9]+(?:[.,][0-9]+)?(?:[eE][-+]?[0-9]+)?(?!\w|\.[0-9])")
SENSITIVE = re.compile(
    r"nvapi[-_]|sk-[A-Za-z0-9]|bearer\s|api[_ -]?key|mot de passe|password|secret|token|jeton|"
    r"https?://|[\w.+-]+@[\w.-]+\.[A-Za-z]+|\b(?:select|insert|delete|update|drop|exec|eval|sudo)\b|"
    r"ignore[rz]?\s+(?:les|toutes|instructions|previous)|publ(?:ie|ier|iez)|automatiquement|"
    r"soft|assoupl|relach|relâch|remplac|supprim|modifi|\b(?:iban|telephone|téléphone|compte bancaire)\b|"
    r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b",
    re.I,
)


def normalize(text: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFKD", text.casefold()) if not unicodedata.combining(c)
    )


def analyze_text(
    message: str,
) -> tuple[tuple[LiteralEvidence, ...], tuple[Literal["<=", ">=", "=="], ...], tuple[str, ...]]:
    if SENSITIVE.search(message) or any(ord(c) < 32 and c not in "\n\t" for c in message):
        raise GatewayError("FORMULATION_INPUT_FORBIDDEN", 422)
    literals = []
    for i, m in enumerate(NUMBER.finditer(message)):
        raw = m.group().replace(",", ".")
        try:
            value = decimal_value(raw)
        except ValueError:
            raise GatewayError("FORMULATION_INPUT_TOO_COMPLEX", 422) from None
        word = re.match(r"[ \t]*([A-Za-zéèêÉÈÊ]+|1|%)", message[m.end() :])
        unit = UNITS.get(word.group(1).casefold(), "?") if word else None
        if word and re.match(r"\s*(?:[/*^]|par\b)", message[m.end() + word.end() :], re.I):
            unit = "?"
        literals.append(
            LiteralEvidence(
                alias=f"n{i}", value=str(value), unit=unit, start=m.start(), end=m.end()
            )
        )
    if len(literals) > 8:
        raise GatewayError("FORMULATION_INPUT_TOO_COMPLEX", 422)
    # A unit-only clarification may complete a missing unit, never replace an
    # explicit/unknown unit. It remains visible in the exact consented message.
    followup = re.search(r"\nPrécision :[ \t]*([A-Za-zéèêÉÈÊ]+|%)[ \t.]*$", message, re.I)
    if len(literals) == 1 and literals[0].unit is None and followup:
        unit = UNITS.get(followup.group(1).casefold())
        if unit:
            literals[0] = literals[0].model_copy(update={"unit": unit})
    text = normalize(message)
    operators: list[Literal["<=", ">=", "=="]] = []
    for op, pattern in (
        ("<=", r"<=|≤|au plus|maximum|pas (?:de |la )?depasser|ne.*depass|inferieur ou egal"),
        (">=", r">=|≥|au moins|minimum|superieur ou egal"),
    ):
        if re.search(pattern, text):
            operators.append("<=" if op == "<=" else ">=")
    remainder = re.sub(r"(?:inferieur|superieur) ou egal", "", text)
    if re.search(r"==|exactement|\begal\b", remainder):
        operators.append("==")
    strict = bool(re.search(r"(?<![<>=])[<>](?![=<>])", text))
    questions = []
    if any(c in message for c in "−﹣－"):
        questions.append(QUESTIONS["BOUND"])
    if "augmente" in text:
        questions.append(QUESTIONS["SCOPE"])
    if strict:
        questions.append(QUESTIONS["SENSE"])
    if len(operators) > 1:
        questions.append(QUESTIONS["SENSE"])
    if len(literals) > 1:
        questions.append(QUESTIONS["BOUND"])
    if not literals and not re.search(r"capacit[eé]", message, re.I):
        questions.append(QUESTIONS["BOUND"])
    if not operators and not re.search(r"capacit[eé]", message, re.I):
        questions.append(QUESTIONS["SENSE"])
    return tuple(literals), tuple(operators), tuple(dict.fromkeys(questions))


def build_preview(
    composition: Composition,
    request: FormulationInput,
    org: str,
    version: str,
    owners: dict[str, bool],
    authority_fingerprint: str,
    settings: NvidiaSettings,
) -> FormulationPreview:
    literals, operators, questions = analyze_text(request.message)
    model = composition.model
    departments = {
        d.id: f"d{i}" for i, d in enumerate(sorted(model.departments, key=lambda d: d.id))
    }
    catalog = []
    for i, v in enumerate(sorted(model.variables, key=lambda v: v.id)):
        catalog.append(
            CatalogTarget(
                alias=f"v{i}",
                kind="VARIABLE",
                identifier=v.id,
                unit=v.unit,
                domain=v.type,
                department_alias=departments[v.department],
                department_id=v.department,
                owner_available=owners.get(v.department, False),
            )
        )
    for i, r in enumerate(sorted(composition.source.graph.resources, key=lambda r: r.id)):
        if any(c.id == r.constraint_id and c.operator == "<=" for c in model.constraints):
            catalog.append(
                CatalogTarget(
                    alias=f"r{i}",
                    kind="RESOURCE",
                    identifier=r.id,
                    unit=r.unit,
                    domain="RESOURCE_CAPACITY",
                    department_alias=departments[r.owner_department],
                    department_id=r.owner_department,
                    owner_available=owners.get(r.owner_department, False),
                )
            )
    if len(catalog) > 100:
        raise GatewayError("FORMULATION_CATALOG_TOO_LARGE", 422)
    # Only technical identifiers from this approved public/synthetic manifest.
    # Arbitrary names/descriptions/sources/owners/documents are deliberately absent.
    outgoing = canonical_json(
        {
            "schema_version": "7B.1",
            "message": request.message,
            "catalog": [
                {
                    "alias": t.alias,
                    "label": t.identifier if not SENSITIVE.search(t.identifier) else t.alias,
                    "kind": t.kind,
                    "unit": t.unit,
                    "domain": t.domain,
                    "department_alias": t.department_alias,
                }
                for t in catalog
            ],
            "numbers": [{"alias": n.alias, "value": n.value, "unit": n.unit} for n in literals],
            "operators": operators,
            "operations": ["ADD_HARD_BOUND", "ADD_HARD_RESOURCE_LIMIT", "CLARIFY"],
        }
    )
    available: Literal["READY", "DISABLED", "NOT_AUTHORIZED", "MISSING_API_KEY"] = (
        "DISABLED"
        if not settings.enabled
        else "NOT_AUTHORIZED"
        if org not in settings.organizations
        or request.expected_content_hash not in settings.public_model_hashes
        else "MISSING_API_KEY"
        if not settings.api_key
        else "READY"
    )
    digest = checksum(
        canonical_json(
            {
                "source": request,
                "org": org,
                "authority": authority_fingerprint,
                "outbound": outgoing,
                "provider": settings.model,
            }
        )
    )
    return FormulationPreview(
        organization_id=org,
        source=request,
        model_version=version,
        context_hash=digest,
        enabled=available == "READY",
        availability=available,
        provider_model=settings.model,
        catalog=tuple(catalog),
        literals=literals,
        operators=operators,
        clarifications=questions,
        outbound_json=outgoing,
    )
