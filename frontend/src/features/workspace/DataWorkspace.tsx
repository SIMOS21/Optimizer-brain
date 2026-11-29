import { useState } from "react";
import { Link } from "react-router-dom";
import { ApiClient, ApiError, canBuild } from "../../api/client";
import type { GraphArtifact, Organization, Schemas } from "../../api/types";
import { useLoad } from "../../shared/async";
import { Empty, ErrorNotice } from "../../shared/ui";
import { Skeleton } from "../../shared/design-system";
import { useBuilderAction } from "../project-builder/useBuilderAction";
import "../../styles/data-workspace.css";

type Data = Schemas["DataSummary"];
type Import = Schemas["CsvImport"];
type Kind = Schemas["CsvMapping-Input"]["kind"];
type Field = "id" | "name" | "value" | "department" | "type" | "lb" | "ub";
const fields: Record<Kind, Field[]> = {
  PARAMETER: ["id", "value"],
  RESOURCE_CAPACITY: ["id", "value"],
  VARIABLE: ["id", "name", "department", "type", "lb", "ub"],
};
const labels: Record<Field, string> = {
  id: "Identifiant",
  name: "Libellé métier",
  value: "Valeur",
  department: "Département",
  type: "Domaine",
  lb: "Borne inférieure",
  ub: "Borne supérieure",
};

export function DataWorkspace(props: {
  client: ApiClient;
  organization: Organization;
}) {
  return (
    <DataScope
      key={`${props.organization.id}-${props.organization.role}`}
      {...props}
    />
  );
}
function DataScope({
  client,
  organization,
}: {
  client: ApiClient;
  organization: Organization;
}) {
  const [graphId, setGraphId] = useState(""),
    [refresh, setRefresh] = useState(0),
    [offset, setOffset] = useState(0);
  const graphs = useLoad(
    () => client.artifacts(organization.id, "graphs"),
    [client, organization.id, refresh],
  );
  const snapshots = useLoad(
    () =>
      client.request(
        `/organizations/${organization.id}/data/snapshots?limit=20&offset=${offset}`,
        "Page_DataSummary_",
      ),
    [client, organization.id, refresh, offset],
  );
  const graph = useLoad(
    () =>
      graphId ? client.graph(organization.id, graphId) : Promise.resolve(null),
    [client, organization.id, graphId],
  );
  const base = `/organizations/${organization.id}`;
  return (
    <div className="data-workspace">
      <div className="page-heading">
        <span className="eyebrow">UNIVERSAL MODEL BUILDER · DONNÉES</span>
        <h1>Données de mon projet</h1>
        <p>
          {organization.name} · imports privés à l’organisation, sans envoi à
          NVIDIA.
        </p>
      </div>
      <nav className="actions" aria-label="Parcours de modélisation">
        <Link to={`${base}/project-builder`}>1. Structure</Link>
        <strong aria-current="step">2. Données</strong>
        <Link to={`${base}/model-builder`}>3. Modèle et validation</Link>
        <Link to={`${base}/execution`}>4. Optimisation et résultats</Link>
      </nav>
      <section className="panel">
        <h2>Snapshots de données immuables</h2>
        <p>
          Les modèles consommateurs déclarent ces données ; un paramètre
          inutilisé n’influence pas nécessairement l’objectif. Les anciens
          modèles et résultats restent inchangés.
        </p>
        <ErrorNotice message={snapshots.error} />
        {snapshots.loading ? (
          <Skeleton label="Chargement des snapshots…" />
        ) : !snapshots.data?.items.length ? (
          <Empty>Aucun snapshot importé.</Empty>
        ) : (
          <ul className="data-catalog">
            {snapshots.data.items.map((s) => (
              <li key={s.id}>
                <strong>
                  {s.key} · v{s.version}
                </strong>
                <p>
                  {s.document.quality.valid_rows} ligne(s) validée(s) ·{" "}
                  {s.document.mapping.kind} · {s.document.mapping.unit} · source
                  : {s.document.source}
                </p>
                <p>
                  Auteur : {s.created_by} ·{" "}
                  {new Date(s.created_at * 1000).toLocaleString("fr-FR")}
                </p>
                <details>
                  <summary>Provenance et consommateurs de {s.key}</summary>
                  <p className="data-hash">Empreinte : {s.content_hash}</p>
                  <p className="data-hash">Fichier : {s.document.file_hash}</p>
                  <p>
                    Classification : PRIVATE. Aucun accord d’export externe.
                  </p>
                  <ul>
                    {s.graph_consumers.map((id) => (
                      <li key={id}>
                        <Link to={`${base}/graphs/${id}`}>
                          Consulter le graphe consommateur
                        </Link>
                      </li>
                    ))}
                    {s.model_consumers.map((id) => (
                      <li key={id}>
                        <Link to={`${base}/models/${id}`}>
                          Consulter le modèle consommateur
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {!s.graph_consumers.length && (
                    <p>Aucun graphe consommateur.</p>
                  )}
                </details>
              </li>
            ))}
          </ul>
        )}
        <div className="actions">
          <button onClick={() => setRefresh((n) => n + 1)}>
            Actualiser les données
          </button>
          <button
            disabled={!offset || snapshots.loading}
            onClick={() => setOffset((n) => Math.max(0, n - 20))}
          >
            Snapshots précédents
          </button>
          <button
            disabled={
              snapshots.loading || (snapshots.data?.items.length ?? 0) < 20
            }
            onClick={() => setOffset((n) => n + 20)}
          >
            Snapshots suivants
          </button>
        </div>
      </section>
      {!canBuild(organization.role) ? (
        <p>
          Votre rôle permet la consultation. ADMIN ou BUILDER requis pour
          importer.
        </p>
      ) : (
        <section className="panel">
          <h2>Importer dans une structure publiée</h2>
          <p>
            Créez et publiez d’abord votre structure. L’import prépare une
            nouvelle version DRAFT ; il ne résout aucun modèle. CSV UTF-8
            uniquement, 2 MiB, 5 000 lignes (1 000 variables), 64 colonnes, 2
            048 caractères par cellule. XLSX non pris en charge.
          </p>
          <ErrorNotice message={graphs.error || graph.error} />
          {graphs.loading ? (
            <Skeleton label="Chargement des structures…" />
          ) : (
            <label>
              Structure source de l’import
              <select
                value={graphId}
                onChange={(e) => setGraphId(e.target.value)}
              >
                <option value="">Choisir un graphe publié</option>
                {graphs.data
                  ?.filter((g) => g.state === "PUBLISHED")
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.key} · v{g.version}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {graph.loading ? (
            <Skeleton label="Lecture de la structure exacte…" />
          ) : (
            graph.data && (
              <DataEditor
                key={`${graph.data.id}-${graph.data.content_hash}`}
                client={client}
                organization={organization}
                graph={graph.data}
                snapshots={snapshots.data?.items ?? []}
                refresh={() => setRefresh((n) => n + 1)}
              />
            )
          )}
        </section>
      )}
    </div>
  );
}

function DataEditor({
  client,
  organization,
  graph,
  snapshots,
  refresh,
}: {
  client: ApiClient;
  organization: Organization;
  graph: GraphArtifact;
  snapshots: Data[];
  refresh: () => void;
}) {
  const [separator, setSeparator] =
      useState<Schemas["CsvFile"]["separator"]>(","),
    [content, setContent] = useState(""),
    [probe, setProbe] = useState<Schemas["CsvFilePreview"]>(),
    [kind, setKind] = useState<Kind>("PARAMETER"),
    [columns, setColumns] = useState<Partial<Record<Field, string>>>({}),
    [unit, setUnit] = useState(""),
    [key, setKey] = useState(""),
    [version, setVersion] = useState(""),
    [source, setSource] = useState(""),
    [minimum, setMinimum] = useState(""),
    [maximum, setMaximum] = useState(""),
    [validated, setValidated] = useState<{
      request: Import;
      preview: Schemas["DataImportPreview"];
    }>(),
    [confirmed, setConfirmed] = useState(false),
    [pending, setPending] = useState<Schemas["DataImportCommit"]>(),
    [saved, setSaved] = useState<Schemas["DataResponse"]>();
  const action = useBuilderAction();
  const [fileGeneration, setFileGeneration] = useState(0);
  const frozen = action.busy || !!pending || !!saved;
  function changed() {
    setValidated(undefined);
    setConfirmed(false);
    action.setError(undefined);
  }
  function preview() {
    const request: Import = {
      schema_version: "UMB3.1",
      key,
      version,
      source,
      source_graph_id: graph.id,
      expected_graph_hash: graph.content_hash,
      separator,
      content_base64: content,
      mapping: {
        kind,
        columns: Object.fromEntries(
          Object.entries(columns).filter(([, v]) => !!v),
        ) as Record<string, string>,
        unit,
        minimum: minimum.trim() || null,
        maximum: maximum.trim() || null,
      },
    };
    void action.run(
      (signal) =>
        client.request(
          `/organizations/${organization.id}/data/import-preview`,
          "DataImportPreview",
          "POST",
          request,
          { signal },
        ),
      (result) => {
        setValidated({ request, preview: result });
        setConfirmed(false);
      },
    );
  }
  function commit() {
    if (
      (!validated || !confirmed || !validated.preview.report.valid) &&
      !pending
    )
      return;
    const body = pending ?? {
      request: validated!.request,
      expected_preview_hash: validated!.preview.preview_hash,
      confirm_provenance: true,
    };
    setPending(body);
    void action.run(
      (signal) =>
        client.request(
          `/organizations/${organization.id}/data/snapshots`,
          "DataResponse",
          "POST",
          body,
          { signal },
        ),
      (result) => {
        if (result.organization_id !== organization.id)
          throw new Error("Snapshot d’un autre espace refusé.");
        setSaved(result);
        setPending(undefined);
        setContent("");
        refresh();
      },
      (error) => {
        if (
          error instanceof ApiError &&
          [403, 404, 409, 413, 422].includes(error.status)
        )
          setPending(undefined);
      },
    );
  }
  return (
    <>
      <h3>1. Lire le fichier sans l’exécuter</h3>
      <fieldset disabled={frozen}>
        <label>
          Séparateur CSV
          <select
            value={separator}
            onChange={(e) => {
              setSeparator(e.target.value as typeof separator);
              setProbe(undefined);
              changed();
            }}
          >
            <option value=",">Virgule</option>
            <option value=";">Point-virgule</option>
            <option value={"\t"}>Tabulation</option>
          </select>
        </label>
        <label>
          Fichier CSV
          <input
            key={fileGeneration}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              changed();
              setProbe(undefined);
              setContent("");
              void action.run(async (signal) => {
                if (file.size > 2 * 1024 * 1024)
                  throw new Error("Le fichier dépasse 2 MiB.");
                const bytes = new Uint8Array(await file.arrayBuffer());
                signal.throwIfAborted();
                let binary = "";
                for (let i = 0; i < bytes.length; i += 32768)
                  binary += String.fromCharCode(
                    ...bytes.subarray(i, i + 32768),
                  );
                return btoa(binary);
              }, setContent);
            }}
          />
        </label>
        <button
          type="button"
          disabled={!content}
          onClick={() =>
            void action.run(
              (signal) =>
                client.request(
                  `/organizations/${organization.id}/data/csv-preview`,
                  "CsvFilePreview",
                  "POST",
                  { content_base64: content, separator },
                  { signal },
                ),
              (result) => {
                setProbe(result);
                setColumns({});
                changed();
              },
            )
          }
        >
          Lire les colonnes CSV
        </button>
      </fieldset>
      {probe && (
        <>
          <p>
            {probe.rows} ligne(s) · {probe.headers.length} colonne(s). Les
            cellules sont affichées comme du texte.
          </p>
          <div
            className="data-table-scroll"
            role="region"
            aria-label="Prévisualisation CSV"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  {probe.headers.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {probe.sample.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>2. Déclarer le mapping et la provenance</h3>
          <fieldset disabled={frozen}>
            <div className="form-grid">
              <label>
                Destination des données
                <select
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value as Kind);
                    setColumns({});
                    changed();
                  }}
                >
                  <option value="PARAMETER">Paramètres partagés</option>
                  <option value="VARIABLE">Variables préparées</option>
                  <option value="RESOURCE_CAPACITY">
                    Capacités des ressources existantes
                  </option>
                </select>
              </label>
              {fields[kind].map((field) => (
                <label key={field}>
                  Colonne · {labels[field]}
                  <select
                    value={columns[field] ?? ""}
                    onChange={(e) => {
                      setColumns((p) => ({ ...p, [field]: e.target.value }));
                      changed();
                    }}
                  >
                    <option value="">
                      {field === "lb" || field === "ub"
                        ? "Non bornée"
                        : "Choisir une colonne"}
                    </option>
                    {probe.headers.map((h) => (
                      <option key={h}>{h}</option>
                    ))}
                  </select>
                </label>
              ))}
              {[
                ["Identifiant du snapshot", key, setKey],
                ["Version des données", version, setVersion],
                ["Source des données", source, setSource],
                ["Unité explicite", unit, setUnit],
                ["Minimum autorisé (facultatif)", minimum, setMinimum],
                ["Maximum autorisé (facultatif)", maximum, setMaximum],
              ].map(([label, value, set]) => (
                <label key={String(label)}>
                  {String(label)}
                  <input
                    maxLength={500}
                    value={String(value)}
                    onChange={(e) => {
                      (set as (s: string) => void)(e.target.value);
                      changed();
                    }}
                  />
                </label>
              ))}
            </div>
            <p>
              Unités exactes, décimaux avec point ; aucun calcul de formule. Les
              domaines attendus sont CONTINUOUS, INTEGER ou BINARY.
              L’identifiant de capacité désigne une ressource existante.
            </p>
            <button
              type="button"
              disabled={
                !key ||
                !version ||
                !source ||
                !unit ||
                !columns.id ||
                (kind !== "VARIABLE" && !columns.value)
              }
              onClick={preview}
            >
              Valider les lignes et le mapping
            </button>
          </fieldset>
        </>
      )}
      <ErrorNotice message={action.error} />
      {validated && (
        <section aria-label="Rapport de qualité">
          <h3>3. Rapport et confirmation</h3>
          <p>
            {validated.preview.report.quality.valid_rows} ligne(s) valide(s),{" "}
            {validated.preview.report.quality.invalid_rows} invalide(s),{" "}
            {validated.preview.report.quality.error_count} erreur(s).
          </p>
          {validated.preview.report.errors.length > 0 && (
            <ul>
              {validated.preview.report.errors.map((e, i) => (
                <li key={i}>
                  Ligne de données {e.row}, ligne physique {e.source_line},
                  champ {e.field} : {e.code}
                </li>
              ))}
            </ul>
          )}
          {validated.preview.report.quality.errors_truncated && (
            <p>Affichage limité aux 500 premières erreurs.</p>
          )}
          <p className="data-hash">
            Empreinte du fichier : {validated.preview.report.file_hash}
          </p>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={frozen}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Je confirme le mapping, les unités, la provenance et les valeurs
            importées. Aucun accord NVIDIA.
          </label>
          <button
            type="button"
            disabled={
              action.busy ||
              !!saved ||
              (!pending && (!confirmed || !validated.preview.report.valid))
            }
            onClick={commit}
          >
            {pending
              ? "Réessayer le même import"
              : "Créer le snapshot immuable"}
          </button>
        </section>
      )}
      {saved && (
        <div>
          <p role="status">
            Snapshot {saved.key} enregistré. Préparez maintenant le graphe DRAFT
            ci-dessous, puis publiez-le séparément.
          </p>
          <button
            type="button"
            onClick={() => {
              setSaved(undefined);
              setValidated(undefined);
              setConfirmed(false);
              setProbe(undefined);
              setContent("");
              setColumns({});
              setKey("");
              setPending(undefined);
              setFileGeneration((n) => n + 1);
              action.setError(undefined);
            }}
          >
            Importer un autre CSV
          </button>
        </div>
      )}
      <DataGraphForm
        client={client}
        organization={organization}
        graph={graph}
        snapshots={
          saved && !snapshots.some((s) => s.id === saved.id)
            ? [saved, ...snapshots]
            : snapshots
        }
      />
    </>
  );
}

function DataGraphForm({
  client,
  organization,
  graph,
  snapshots,
}: {
  client: ApiClient;
  organization: Organization;
  graph: GraphArtifact;
  snapshots: Data[];
}) {
  const [selected, setSelected] = useState<string[]>([]),
    [version, setVersion] = useState(""),
    [label, setLabel] = useState(""),
    [source, setSource] = useState(""),
    [preview, setPreview] = useState<{
      request: Schemas["DataGraphInput"];
      result: Schemas["DataGraphPreview"];
    }>(),
    [confirmed, setConfirmed] = useState(false),
    [pending, setPending] = useState<Schemas["DataGraphCommit"]>(),
    [saved, setSaved] = useState<GraphArtifact>();
  const action = useBuilderAction(),
    frozen = action.busy || !!pending || !!saved;
  function changed() {
    setPreview(undefined);
    setConfirmed(false);
  }
  return (
    <section className="data-graph">
      <h3>4. Préparer un nouveau graphe DRAFT</h3>
      <p>
        Les valeurs seront copiées explicitement. Aucune équation n’est générée
        depuis les relations visuelles. Une modification d’un modèle publié doit
        utiliser sa politique de scénario.
      </p>
      <fieldset disabled={frozen}>
        <legend>Snapshots de la structure source</legend>
        {snapshots
          .filter((s) => s.document.source_graph_id === graph.id)
          .map((s) => (
            <label key={s.id} className="checkbox-label">
              <input
                type="checkbox"
                checked={selected.includes(s.id)}
                onChange={(e) => {
                  setSelected((p) =>
                    e.target.checked
                      ? [...p, s.id]
                      : p.filter((id) => id !== s.id),
                  );
                  changed();
                }}
              />
              {s.key} · v{s.version} · {s.document.mapping.kind}
            </label>
          ))}
        <label>
          Nouvelle version du graphe
          <input
            value={version}
            maxLength={500}
            onChange={(e) => {
              setVersion(e.target.value);
              changed();
            }}
          />
        </label>
        <label>
          Libellé du snapshot de données
          <input
            value={label}
            maxLength={500}
            onChange={(e) => {
              setLabel(e.target.value);
              changed();
            }}
          />
        </label>
        <label>
          Source de la préparation
          <input
            value={source}
            maxLength={500}
            onChange={(e) => {
              setSource(e.target.value);
              changed();
            }}
          />
        </label>
        <button
          type="button"
          disabled={!selected.length || !version || !label || !source}
          onClick={() => {
            const request: Schemas["DataGraphInput"] = {
              source_graph_id: graph.id,
              expected_graph_hash: graph.content_hash,
              data_snapshot_ids: selected,
              graph_version: version,
              data_snapshot_label: label,
              source,
            };
            void action.run(
              (signal) =>
                client.request(
                  `/organizations/${organization.id}/data/graph-preview`,
                  "DataGraphPreview",
                  "POST",
                  request,
                  { signal },
                ),
              (result) => setPreview({ request, result }),
            );
          }}
        >
          Prévisualiser la préparation du graphe
        </button>
      </fieldset>
      <ErrorNotice message={action.error} />
      {preview && (
        <>
          <p>
            {preview.result.data_snapshot_ids.length} snapshot(s),{" "}
            {preview.result.variables.length} variable(s) préparée(s). Les
            ressources et paramètres ci-dessous seront utilisés par le nouveau
            graphe.
          </p>
          <ul>
            {Object.entries(preview.result.document.shared_parameters).map(
              ([id, p]) => (
                <li key={id}>
                  {id} :{" "}
                  {graph.document.shared_parameters[id]?.value ?? "absent"} →{" "}
                  {p.value} [{p.unit}] · version {p.version}
                </li>
              ),
            )}
          </ul>
          <label className="checkbox-label">
            <input
              type="checkbox"
              disabled={frozen}
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Je confirme cette nouvelle version et ses données ; la publication
            restera séparée.
          </label>
          <button
            type="button"
            disabled={action.busy || !!saved || (!pending && !confirmed)}
            onClick={() => {
              const body = pending ?? {
                request: preview.request,
                expected_preview_hash: preview.result.preview_hash,
                confirm_provenance: true,
              };
              setPending(body);
              void action.run(
                (signal) =>
                  client.request(
                    `/organizations/${organization.id}/data/graphs`,
                    "GraphArtifactResponse",
                    "POST",
                    body,
                    { signal },
                  ),
                (result) => {
                  setPending(undefined);
                  setSaved(result);
                },
                (error) => {
                  if (
                    error instanceof ApiError &&
                    [403, 404, 409, 422].includes(error.status)
                  )
                    setPending(undefined);
                },
              );
            }}
          >
            {pending
              ? "Réessayer la même création de graphe"
              : "Créer le graphe DRAFT avec ces données"}
          </button>
        </>
      )}
      {saved && (
        <p role="status">
          Graphe DRAFT créé.{" "}
          <Link to={`/organizations/${organization.id}/graphs/${saved.id}`}>
            Consulter et publier ce graphe
          </Link>
          , puis{" "}
          <Link
            to={`/organizations/${organization.id}/model-builder?graph=${saved.id}`}
          >
            construire le modèle
          </Link>
          .
        </p>
      )}
    </section>
  );
}
