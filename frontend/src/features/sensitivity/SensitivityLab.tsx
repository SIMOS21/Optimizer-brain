import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import type { ApiClient } from "../../api/client";
import type {
  ChangePolicy,
  Organization,
  SensitivityStudy,
} from "../../api/types";
import { useLoad } from "../../shared/async";
import { EmptyState, PageHeader, Skeleton, StatusChip } from "../../shared/design-system";
import { ErrorNotice } from "../../shared/ui";
import "../../styles/sensitivity-lab.css";

function rationalNumber(value: string | null | undefined): number | undefined {
  if (value == null) return undefined;
  const [numeratorText, denominatorText] = value.split("/");
  const numerator = Number(numeratorText);
  const denominator = denominatorText === undefined ? 1 : Number(denominatorText);
  const result = numerator / denominator;
  return Number.isFinite(result) ? result : undefined;
}

function ObservedCurve({ study }: { study: SensitivityStudy }) {
  const observations = study.points.flatMap((point) => {
    const candidate = point.comparison?.candidate;
    if (
      !candidate?.verified_plan ||
      candidate.objective_value == null ||
      point.comparison?.comparability === "NOT_COMPARABLE" ||
      point.comparison?.comparability === "INCOMPLETE"
    )
      return [];
    const x = rationalNumber(point.value);
    const y = rationalNumber(candidate.objective_value);
    return x === undefined || y === undefined
      ? []
      : [{ x, y, input: point.value, objective: candidate.objective_value }];
  });
  if (!observations.length)
    return (
      <p>
        La courbe apparaîtra uniquement pour les variations ayant un résultat
        vérifié et comparable.
      </p>
    );
  const minX = Math.min(...observations.map((item) => item.x));
  const maxX = Math.max(...observations.map((item) => item.x));
  const minY = Math.min(...observations.map((item) => item.y));
  const maxY = Math.max(...observations.map((item) => item.y));
  const x = (value: number) =>
    28 + ((value - minX) / (maxX - minX || 1)) * 500;
  const y = (value: number) =>
    170 - ((value - minY) / (maxY - minY || 1)) * 132;
  const ordered = [...observations].sort((a, b) => a.x - b.x);
  return (
    <figure className="sensitivity-curve">
      <svg
        viewBox="0 0 560 200"
        role="img"
        aria-label="Courbe des objectifs réellement observés et vérifiés"
      >
        <line x1="28" y1="170" x2="528" y2="170" />
        <line x1="28" y1="28" x2="28" y2="170" />
        <polyline
          points={ordered.map((item) => `${x(item.x)},${y(item.y)}`).join(" ")}
        />
        {ordered.map((item) => (
          <circle
            key={`${item.input}:${item.objective}`}
            cx={x(item.x)}
            cy={y(item.y)}
            r="5"
          >
            <title>
              Capacité {item.input} {study.unit} · objectif observé{" "}
              {item.objective}
            </title>
          </circle>
        ))}
      </svg>
      <figcaption>
        Valeurs exactes affichées dans le tableau. La position des points sert
        uniquement à visualiser les résultats retournés par le serveur.
      </figcaption>
    </figure>
  );
}

export function SensitivityLab({
  client,
  organization,
  userId,
}: {
  client: ApiClient;
  organization: Organization;
  userId: string;
}) {
  const [revision, setRevision] = useState(0);
  const [studyKey, setStudyKey] = useState(
    () => `sensitivity_${crypto.randomUUID().replace(/-/g, "")}`,
  );
  const [sourceId, setSourceId] = useState("");
  const [baselineId, setBaselineId] = useState("");
  const [policyId, setPolicyId] = useState("");
  const [ruleId, setRuleId] = useState("");
  const [valuesText, setValuesText] = useState("");
  const [studyId, setStudyId] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const loaded = useLoad(
    () =>
      Promise.all([
        client.artifacts(organization.id, "model-versions"),
        client.artifacts(organization.id, "optimization-runs"),
        client.changePolicies(organization.id),
        client.sensitivityStudies(organization.id),
      ]),
    [client, organization.id, revision],
  );

  const selectedModel = loaded.data?.[0].find(
    (model) => model.id === sourceId && model.state === "PUBLISHED",
  );
  const policies = loaded.data?.[2].items ?? [];
  const selectedPolicy = policies.find(
    (policy: ChangePolicy) =>
      policy.id === policyId &&
      policy.document.source_model_version_id === sourceId &&
      policy.usable,
  );
  const studies = loaded.data?.[3].items ?? [];
  const selectedStudy = studies.find((study) => study.id === studyId);
  const allPublished =
    !!selectedStudy &&
    selectedStudy.points.length > 0 &&
    selectedStudy.points.every(
      (point) =>
        point.graph_state === "PUBLISHED" && point.model_state === "PUBLISHED",
    );

  useEffect(() => {
    const pending = selectedStudy?.points.some(
      (point) => point.job_state === "QUEUED" || point.job_state === "RUNNING",
    );
    if (!pending) return;
    const timer = window.setTimeout(() => setRevision((value) => value + 1), 2000);
    return () => window.clearTimeout(timer);
  }, [revision, selectedStudy]);

  if (loaded.loading) return <Skeleton label="Chargement du Sensitivity Lab…" />;
  if (!loaded.data)
    return (
      <div className="v2-retry-panel">
        <ErrorNotice message={loaded.error} />
        <button type="button" onClick={() => setRevision((value) => value + 1)}>
          Réessayer
        </button>
      </div>
    );

  const [modelArtifacts, runArtifacts, , studyPage] = loaded.data;
  const rules =
    selectedPolicy?.document.rules.filter((rule) => rule.id === ruleId) ?? [];
  const selectedRule = rules[0];
  const selectedRuns = runArtifacts.filter(
    (run) => run.model_version_id === sourceId,
  );
  const canCreate = organization.role === "ADMIN" || organization.role === "BUILDER";
  const canPublish = organization.role === "ADMIN" || organization.role === "APPROVER";

  async function createStudy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedModel || !selectedPolicy || !selectedRule || !baselineId) return;
    const values = valuesText.split(",").map((value) => value.trim());
    if (values.length < 2 || values.some((value) => !value)) {
      setError("Saisissez au moins deux valeurs séparées par des virgules.");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const study = await client.createSensitivityStudy(organization.id, {
        key: studyKey,
        name: `Sensibilité · ${selectedRule.target.parameter_id}`,
        reason: "Simulation de variations explicitement autorisées par la politique publiée.",
        source_model_version_id: selectedModel.id,
        expected_source_content_hash: selectedModel.content_hash,
        baseline_run_id: baselineId,
        policy_version_id: selectedPolicy.id,
        expected_policy_content_hash: selectedPolicy.content_hash,
        rule_id: selectedRule.id,
        values,
      });
      setStudyId(study.id);
      setStudyKey(`sensitivity_${crypto.randomUUID().replace(/-/g, "")}`);
      setRevision((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Étude refusée.");
    } finally {
      setBusy(false);
    }
  }

  async function publishGraph(graphId: string) {
    setBusy(true);
    setError(undefined);
    try {
      await client.publishSensitivityGraph(organization.id, graphId);
      setRevision((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Publication du graphe refusée.");
    } finally {
      setBusy(false);
    }
  }

  async function publishModel(modelId: string) {
    setBusy(true);
    setError(undefined);
    try {
      await client.publishSensitivityModel(organization.id, modelId);
      setRevision((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Publication du modèle refusée.");
    } finally {
      setBusy(false);
    }
  }

  async function executeStudy() {
    if (!selectedStudy) return;
    setBusy(true);
    setError(undefined);
    try {
      await client.executeSensitivityStudy(organization.id, selectedStudy.id);
      setRevision((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Lancement refusé.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="sensitivity-lab">
      <PageHeader
        eyebrow="PHASE 5C · ANALYSE DE SENSIBILITÉ"
        title="Sensitivity Lab"
      >
        Comparez des capacités autorisées en créant des scénarios versionnés,
        publiés séparément puis résolus par le worker.
      </PageHeader>
      <ErrorNotice message={error} />

      <section className="panel sensitivity-governance">
        <h2>1. Définir les variations</h2>
        <p>
          Chaque variation doit être couverte par une politique publiée et
          approuvée. Les modèles publiés ne sont jamais modifiés.
        </p>
        {!canCreate && (
          <StatusChip tone="warning">Création réservée aux rôles ADMIN et BUILDER</StatusChip>
        )}
        <form className="sensitivity-form" onSubmit={(event) => void createStudy(event)}>
          <label>
            Modèle publié
            <select
              value={sourceId}
              onChange={(event) => {
                setSourceId(event.target.value);
                setBaselineId("");
                setPolicyId("");
                setRuleId("");
              }}
              required
            >
              <option value="">Choisir un modèle</option>
              {modelArtifacts
                .filter((model) => model.state === "PUBLISHED")
                .map((model) => (
                  <option value={model.id} key={model.id}>
                    {model.key} · v{model.version}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Run de référence vérifié
            <select
              value={baselineId}
              onChange={(event) => setBaselineId(event.target.value)}
              required
              disabled={!sourceId}
            >
              <option value="">Choisir un run</option>
              {selectedRuns.map((run) => (
                <option value={run.id} key={run.id}>
                  {run.status} · {run.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            Politique de variation approuvée
            <select
              value={policyId}
              onChange={(event) => {
                setPolicyId(event.target.value);
                setRuleId("");
              }}
              required
              disabled={!sourceId}
            >
              <option value="">Choisir une politique</option>
              {policies
                .filter(
                  (policy: ChangePolicy) =>
                    policy.document.source_model_version_id === sourceId &&
                    policy.state === "PUBLISHED" &&
                    policy.usable,
                )
                .map((policy: ChangePolicy) => (
                  <option value={policy.id} key={policy.id}>
                    {policy.document.name} · v{policy.version}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Paramètre autorisé
            <select
              value={ruleId}
              onChange={(event) => setRuleId(event.target.value)}
              required
              disabled={!selectedPolicy}
            >
              <option value="">Choisir une règle</option>
              {selectedPolicy?.document.rules.map((rule) => (
                <option value={rule.id} key={rule.id}>
                  {rule.target.resource_id || rule.target.parameter_id} ·{" "}
                  {rule.minimum}–{rule.maximum} {rule.unit}
                </option>
              ))}
            </select>
          </label>
          <label className="sensitivity-values">
            Valeurs à tester (séparées par des virgules)
            <input
              value={valuesText}
              onChange={(event) => setValuesText(event.target.value)}
              placeholder="45, 50, 55, 60"
              required
              inputMode="decimal"
              aria-describedby="sensitivity-value-help"
            />
            <small id="sensitivity-value-help">
              Les valeurs sont validées exactement par le serveur selon l’unité,
              le domaine et les bornes approuvées.
            </small>
          </label>
          <button type="submit" disabled={!canCreate || busy || !selectedRule}>
            Créer les scénarios dérivés
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="sensitivity-section-heading">
          <div>
            <h2>2. Historique des études</h2>
            <p>Les résultats sont chargés depuis les runs persistés du serveur.</p>
          </div>
          <button type="button" onClick={() => setRevision((value) => value + 1)}>
            Actualiser
          </button>
        </div>
        {!studyPage.items.length ? (
          <EmptyState>Aucune étude de sensibilité enregistrée.</EmptyState>
        ) : (
          <div className="sensitivity-study-list">
            {studyPage.items.map((study) => (
              <button
                type="button"
                key={study.id}
                aria-pressed={study.id === selectedStudy?.id}
                onClick={() => setStudyId(study.id)}
              >
                <strong>{study.name}</strong>
                <span>{study.points.length} variations · {study.created_by === userId ? "créée par vous" : "étude partagée"}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {selectedStudy && (
        <section className="sensitivity-results" aria-label="Résultats de l’étude">
          <div className="panel">
            <h2>{selectedStudy.name}</h2>
            <p>{selectedStudy.reason}</p>
            <p>
              Référence :{" "}
              <Link
                to={`/organizations/${organization.id}/history/${selectedStudy.baseline_run_id}`}
              >
                run vérifié {selectedStudy.baseline_run_id}
              </Link>
            </p>
            <p>
              Les scénarios sont DRAFT jusqu’aux publications distinctes du
              graphe et du modèle. Ensuite, le lancement crée des jobs durables
              pour le worker existant.
            </p>
            <div className="sensitivity-point-list">
              {selectedStudy.points.map((point) => (
                <article className="sensitivity-point" key={point.scenario_id}>
                  <h3>
                    {point.value} {point.unit}
                  </h3>
                  <p>
                    Graphe : <StatusChip tone={point.graph_state === "PUBLISHED" ? "positive" : "warning"}>{point.graph_state}</StatusChip>
                    {" "}· Modèle : <StatusChip tone={point.model_state === "PUBLISHED" ? "positive" : "warning"}>{point.model_state}</StatusChip>
                  </p>
                  {canPublish && point.graph_state === "DRAFT" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void publishGraph(point.graph_snapshot_id)}
                    >
                      Publier explicitement ce graphe
                    </button>
                  )}
                  {canPublish &&
                    point.graph_state === "PUBLISHED" &&
                    point.model_state === "DRAFT" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void publishModel(point.model_version_id)}
                      >
                        Publier explicitement ce modèle
                      </button>
                    )}
                  <p>
                    <Link to={`/organizations/${organization.id}/models/${point.model_version_id}`}>
                      Examiner le modèle dérivé
                    </Link>
                    {" · "}
                    <Link to={`/organizations/${organization.id}/scenarios/${point.scenario_id}`}>
                      Filiation et autorisation
                    </Link>
                  </p>
                  <p>
                    Job : {point.job_state || "non lancé"}
                    {point.job_error ? ` · erreur ${point.job_error}` : ""}
                    {point.solver_status ? ` · solveur ${point.solver_status}` : ""}
                  </p>
                  {point.comparison?.candidate && (
                    <>
                      <p>
                        Comparabilité : {point.comparison.comparability} · plan
                        vérifié : {point.comparison.candidate.verified_plan ? "oui" : "non"}
                      </p>
                      <p>
                        Objectif observé :{" "}
                        {point.comparison.candidate.verified_plan
                          ? `${point.comparison.candidate.objective_value ?? "non fourni"} ${point.comparison.candidate.objective_unit}`
                          : "aucun objectif de plan vérifié"}
                      </p>
                      {point.comparison.candidate.native_status !== "OPTIMAL" && (
                        <p className="notice">
                          Optimalité non démontrée par le statut enregistré du
                          solveur ({point.comparison.candidate.native_status}).
                        </p>
                      )}
                    </>
                  )}
                </article>
              ))}
            </div>
            {canCreate && selectedStudy.created_by === userId && (
              <button
                type="button"
                disabled={busy || !allPublished}
                onClick={() => void executeStudy()}
              >
                Lancer les variations avec le worker
              </button>
            )}
          </div>

          <section className="panel">
            <h2>Courbe des objectifs observés</h2>
            <p>
              Les points ne sont tracés que depuis les résultats du worker
              indépendamment vérifiés. Une valeur observée n’est pas une preuve
              d’optimalité.
            </p>
            <ObservedCurve study={selectedStudy} />
          </section>

          <section className="panel">
            <h2>Consommations, capacités et marges mesurées</h2>
            {!selectedStudy.points.some((point) => point.comparison) ? (
              <p>Les mesures apparaîtront après l’enregistrement des runs.</p>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Variation</th>
                      <th>Ressource / contrainte</th>
                      <th>État</th>
                      <th>Consommation / activité</th>
                      <th>Capacité / limite</th>
                      <th>Marge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedStudy.points.flatMap((point) => [
                      ...(point.comparison?.resources ?? []).map((item) => (
                        <tr key={`${point.scenario_id}:resource:${item.id}`}>
                          <td>{point.value} {point.unit}</td>
                          <td>{item.id}</td>
                          <td>{item.candidate?.state ?? "UNAVAILABLE"}</td>
                          <td>{item.candidate?.consumption ?? "Non disponible"} {item.unit}</td>
                          <td>{item.candidate?.capacity ?? "Non disponible"} {item.unit}</td>
                          <td>{item.candidate?.remaining ?? "Non disponible"} {item.unit}</td>
                        </tr>
                      )),
                      ...(point.diagnostics?.activities ?? []).map((item) => (
                        <tr key={`${point.scenario_id}:constraint:${item.constraint.constraint_id}`}>
                          <td>{point.value} {point.unit}</td>
                          <td>{item.constraint.constraint_id}</td>
                          <td>{item.state}</td>
                          <td>{item.lhs ?? "Non disponible"}</td>
                          <td>{item.rhs}</td>
                          <td>{item.slack ?? "Non disponible"}</td>
                        </tr>
                      )),
                    ])}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </section>
      )}
    </main>
  );
}
