import { useState } from "react";
import type { ApiClient } from "../../api/client";
import type {
  Artifact,
  Composition,
  ModelArtifact,
  Organization,
  Schemas,
  EpsilonExploreResponse,
} from "../../api/types";
import { canonical, decode, parsePrecise } from "../../api/validation";
import { ErrorNotice, JsonView } from "../../shared/ui";
import { text } from "../../shared/format";

type Scalar = Schemas["Constraint-Output"]["rhs"];
function scalar(value: Scalar | null) {
  return value && typeof value === "object"
    ? `paramètre(${value.parameter})`
    : text(value);
}

function exactNumber(value: string | null): number | null {
  if (!value) return null;
  const parts = value.split("/");
  const numerator = Number(parts[0]);
  const denominator = parts[1] === undefined ? 1 : Number(parts[1]);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0)
    return null;
  return numerator / denominator;
}

function ParetoCurve({ result }: { result: EpsilonExploreResponse }) {
  const observations = result.points.flatMap((point) => {
    if (point.pareto !== "PARETO") return [];
    const x = exactNumber(point.primary_objective_value);
    const y = exactNumber(point.constrained_objective_value);
    return x === null || y === null ? [] : [{ x, y, epsilon: point.epsilon }];
  });
  if (!observations.length)
    return <p>La frontière Pareto apparaîtra après des points vérifiés et comparables.</p>;
  const minX = Math.min(...observations.map((point) => point.x));
  const maxX = Math.max(...observations.map((point) => point.x));
  const minY = Math.min(...observations.map((point) => point.y));
  const maxY = Math.max(...observations.map((point) => point.y));
  const scaleX = (value: number) => 28 + ((value - minX) / (maxX - minX || 1)) * 500;
  const scaleY = (value: number) => 170 - ((value - minY) / (maxY - minY || 1)) * 132;
  const ordered = [...observations].sort((a, b) => a.x - b.x);
  return (
    <figure>
      <svg
        viewBox="0 0 560 200"
        role="img"
        aria-label="Frontière Pareto vérifiée"
      >
        <line x1="28" y1="170" x2="528" y2="170" />
        <line x1="28" y1="28" x2="28" y2="170" />
        <polyline
          points={ordered.map((point) => `${scaleX(point.x)},${scaleY(point.y)}`).join(" ")}
        />
        {ordered.map((point) => (
          <circle
            key={point.epsilon}
            cx={scaleX(point.x)}
            cy={scaleY(point.y)}
            r="5"
          >
            <title>
              epsilon {point.epsilon} · {result.primary_objective_id} {point.x} ·{" "}
              {result.constrained_objective_id} {point.y}
            </title>
          </circle>
        ))}
      </svg>
    </figure>
  );
}
export function ModelInspector({
  document,
  expert = true,
  client,
}: {
  document: Composition;
  expert?: boolean;
  client?: ApiClient;
}) {
  const dsl = document.dsl;
  const [primaryId, setPrimaryId] = useState(dsl.objectives[0]?.id ?? "");
  const [constrainedId, setConstrainedId] = useState(dsl.objectives[1]?.id ?? "");
  const [epsilonText, setEpsilonText] = useState("");
  const [epsilonResult, setEpsilonResult] = useState<EpsilonExploreResponse>();
  const [epsilonError, setEpsilonError] = useState<string>();
  const [epsilonBusy, setEpsilonBusy] = useState(false);

  async function exploreEpsilonConstraint() {
    if (!client) return;
    const epsilonValues = epsilonText
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (epsilonValues.length < 2) {
      setEpsilonError("Saisissez au moins deux valeurs epsilon séparées par des virgules.");
      return;
    }
    setEpsilonBusy(true);
    setEpsilonError(undefined);
    try {
      const result = await client.epsilonConstraint({
        model: dsl,
        primary_objective_id: primaryId,
        constrained_objective_id: constrainedId,
        epsilon_values: epsilonValues,
      });
      setEpsilonResult(result);
    } catch (reason) {
      setEpsilonError(reason instanceof Error ? reason.message : "Exploration refusée.");
    } finally {
      setEpsilonBusy(false);
    }
  }

  return (
    <div className="model-inspector">
      <section className="panel">
        <div className="section-title">
          <h2>Formulation mathématique</h2>
          <span className="badge">
            HARD · {dsl.objectives.length === 1 ? "objectif unique" : `${dsl.objectives.length} objectifs`}
          </span>
        </div>
        {dsl.objectives.map((objective) => (
          <div className="objective" key={objective.id}>
            <span className="eyebrow">
              {objective.sense === "MAX" ? "MAXIMISER" : "MINIMISER"} ·{" "}
              {objective.unit}
            </span>
            <p>
              {objective.terms
                .map((term) => `${scalar(term.coefficient)} × ${term.variable}`)
                .join(" + ")}
            </p>
            <small>
              Source : {objective.source} · version {objective.version}
            </small>
          </div>
        ))}
        {dsl.objectives.length >= 2 && client && (
          <section className="panel" aria-label="Exploration epsilon-constraint">
            <h2>Exploration epsilon-constraint</h2>
            <p>
              Chaque point est résolu puis vérifié indépendamment. Les points
              Pareto sont filtrés uniquement à partir des objectifs observés.
            </p>
            <ErrorNotice message={epsilonError} />
            <div className="form-grid">
              <label>
                Objectif principal
                <select
                  value={primaryId}
                  onChange={(event) => setPrimaryId(event.target.value)}
                >
                  {dsl.objectives.map((objective) => (
                    <option value={objective.id} key={objective.id}>
                      {objective.id} · {objective.sense} · {objective.unit}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Objectif contraint
                <select
                  value={constrainedId}
                  onChange={(event) => setConstrainedId(event.target.value)}
                >
                  {dsl.objectives
                    .filter((objective) => objective.id !== primaryId)
                    .map((objective) => (
                      <option value={objective.id} key={objective.id}>
                        {objective.id} · {objective.sense} · {objective.unit}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Valeurs epsilon séparées par des virgules
                <input
                  value={epsilonText}
                  onChange={(event) => setEpsilonText(event.target.value)}
                  placeholder="0, 2, 4, 6"
                />
              </label>
            </div>
            <button
              type="button"
              disabled={epsilonBusy || primaryId === constrainedId || !epsilonText.trim()}
              onClick={() => void exploreEpsilonConstraint()}
            >
              {epsilonBusy ? "Résolution en cours…" : "Explorer les compromis"}
            </button>
            {epsilonResult && (
              <>
                <ParetoCurve result={epsilonResult} />
                <div className="table-scroll" role="region" aria-label="Résultats Pareto">
                  <table>
                  <thead>
                    <tr>
                      <th>Epsilon</th>
                      <th>Statut</th>
                      <th>{epsilonResult.primary_objective_id}</th>
                      <th>{epsilonResult.constrained_objective_id}</th>
                      <th>Plan vérifié</th>
                      <th>Frontière</th>
                    </tr>
                  </thead>
                  <tbody>
                    {epsilonResult.points.map((point) => (
                      <tr key={point.epsilon}>
                        <td>{point.epsilon}</td>
                        <td>{point.public_status}</td>
                        <td>{point.primary_objective_value ?? "Non disponible"}</td>
                        <td>{point.constrained_objective_value ?? "Non disponible"}</td>
                        <td>{point.verified_plan ? "Oui" : "Non"}</td>
                        <td>{point.pareto}</td>
                      </tr>
                    ))}
                  </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}
        <h3>Contraintes compilées · {dsl.constraints.length}</h3>
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Tableau des contraintes compilées"
        >
          <table>
            <thead>
              <tr>
                <th>Identifiant / propriétaire</th>
                <th>Expression canonique</th>
                <th>Unité</th>
                <th>Provenance</th>
              </tr>
            </thead>
            <tbody>
              {dsl.constraints.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.id}</strong>
                    <small>{row.owner_department} · HARD</small>
                  </td>
                  <td>
                    <code>
                      {row.terms
                        .map(
                          (term) =>
                            `${scalar(term.coefficient)} × ${term.variable} [${term.coefficient_unit}]`,
                        )
                        .join(" + ") || "0"}{" "}
                      {row.operator} {scalar(row.rhs)}
                    </code>
                  </td>
                  <td>{row.unit}</td>
                  <td>
                    {row.source}
                    <small>v{row.version}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>Liaisons ressources → contraintes</h3>
        <ul>
          {document.resource_traces.map((trace) => (
            <li key={trace.resource_id}>
              <strong>{trace.resource_id}</strong> · paramètre{" "}
              {trace.parameter_id} →{" "}
              {trace.constraint_id &&
              dsl.constraints.some((row) => row.id === trace.constraint_id) ? (
                <code>{trace.constraint_id}</code>
              ) : (
                "Aucune contrainte compilée liée"
              )}
              <small>
                Contributions : {trace.contribution_ids.join(", ") || "Aucune"}
              </small>
            </li>
          ))}
        </ul>
      </section>
      <section className="panel">
        <h2>Variables de décision</h2>
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Tableau des variables de décision"
        >
          <table>
            <thead>
              <tr>
                <th>Variable</th>
                <th>Domaine</th>
                <th>Bornes</th>
                <th>Unité</th>
                <th>Département</th>
              </tr>
            </thead>
            <tbody>
              {dsl.variables.map((variable) => (
                <tr key={variable.id}>
                  <td>{variable.id}</td>
                  <td>{variable.type}</td>
                  <td>
                    {scalar(variable.lb)} ≤ x ≤ {scalar(variable.ub)}
                  </td>
                  <td>{variable.unit}</td>
                  <td>{variable.department}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <h2>Paramètres et provenance</h2>
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Tableau des paramètres et provenance"
        >
          <table>
            <thead>
              <tr>
                <th>Paramètre</th>
                <th>Valeur</th>
                <th>Unité</th>
                <th>Source / version</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(dsl.parameters)
                .sort(([a], [b]) => (a < b ? -1 : 1))
                .map(([id, parameter]) => (
                  <tr key={id}>
                    <td>{id}</td>
                    <td>{parameter.value}</td>
                    <td>{parameter.unit}</td>
                    <td>
                      {parameter.source}
                      <small>v{parameter.version}</small>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <h2>Traçabilité</h2>
        <dl>
          <dt>Hash mathématique</dt>
          <dd>{document.model_hash}</dd>
          <dt>Snapshot des données</dt>
          <dd>{dsl.data_snapshot_id}</dd>
          <dt>Manifeste de composition</dt>
          <dd>{document.composition_manifest_hash}</dd>
        </dl>
        {expert && (
          <>
            <JsonView title="IR originale enregistrée" value={document.ir} />
            <JsonView
              title="Chemins de provenance des contraintes"
              value={document.constraint_traces}
            />
            <JsonView
              title="Source organisationnelle complète"
              value={document.organization_model}
            />
          </>
        )}
      </section>
    </div>
  );
}

export function ModelEditor({
  client,
  organization,
  source,
  graphs,
  onSaved,
  onCancel,
}: {
  client: ApiClient;
  organization: Organization;
  source: ModelArtifact;
  graphs: Artifact[];
  onSaved: (record: ModelArtifact) => void;
  onCancel: () => void;
}) {
  const [raw, setRaw] = useState(canonical(source.document.organization_model));
  const [version, setVersion] = useState("");
  const [graphId, setGraphId] = useState(source.graph_snapshot_id || "");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setError(undefined);
    try {
      if (!version.trim() || version === source.version)
        throw new Error("Une nouvelle version de modèle est obligatoire.");
      const model = decode("OrganizationModel-Input", parsePrecise(raw));
      model.model_version = version.trim();
      const record = await client.request(
        `/organizations/${organization.id}/model-versions`,
        "ModelArtifactResponse",
        "POST",
        { graph_snapshot_id: graphId, model },
      );
      onSaved(record);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Validation refusée.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel editor">
      <div className="section-title">
        <h2>Nouvelle version du modèle</h2>
        <button onClick={onCancel}>Annuler</button>
      </div>
      <p>
        Édition structurée des variables, contraintes HARD et fragments. Le
        serveur valide et compile ; aucune équation n’est déduite du dessin.
      </p>
      <ErrorNotice message={error} />
      <div className="form-grid">
        <label>
          Nouvelle version du modèle
          <input
            value={version}
            onChange={(event) => setVersion(event.target.value)}
          />
        </label>
        <label>
          Graphe publié référencé
          <select
            value={graphId}
            onChange={(event) => setGraphId(event.target.value)}
          >
            {graphs
              .filter((graph) => graph.state === "PUBLISHED")
              .map((graph) => (
                <option key={graph.id} value={graph.id}>
                  {graph.key} · v{graph.version}
                </option>
              ))}
          </select>
        </label>
      </div>
      <label>
        Source des fragments et contraintes
        <textarea
          rows={20}
          value={raw}
          onChange={(event) => setRaw(event.target.value)}
          spellCheck={false}
        />
      </label>
      <p className="quiet">
        Le JSON doit reprendre exactement le graphe publié choisi, ses
        paramètres et les versions attendues par les imports. Aucun alignement
        ni assouplissement automatique.
      </p>
      <button
        className="primary"
        disabled={busy || !version.trim()}
        onClick={() => void save()}
      >
        {busy
          ? "Compilation et validation…"
          : "Valider et enregistrer le modèle"}
      </button>
    </section>
  );
}
