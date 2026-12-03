import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiClient, ApiError, canBuild, canPublish } from "../../api/client";
import type {
  GraphArtifact,
  Organization,
  ModelArtifact,
  Schemas,
} from "../../api/types";
import { canonical } from "../../api/validation";
import { useLoad } from "../../shared/async";
import { Empty, ErrorNotice, JsonView, Status } from "../../shared/ui";
import { Skeleton } from "../../shared/design-system";
import { usePresentation } from "../../shared/presentation/context";
import { ModelInspector } from "../models/ModelInspector";
import { TextField } from "../project-builder/BuilderForms";
import { useBuilderAction } from "../project-builder/useBuilderAction";
import { VariableEditor, ImportEditor, ExpressionEditor } from "./Forms";
import { emptyDraft, expression, modelRequest } from "./draft";
import type { MathDraft } from "./draft";
import "../../styles/model-builder.css";
import { FormBufferProvider, type FormBuffers } from "../workspace/buffers";
import { PrivateDraftPanel } from "../workspace/PrivateDraftPanel";
import { mathForm } from "../workspace/normalize";
import { PreparedVariables } from "../workspace/PreparedVariables";

type Props = { client: ApiClient; organization: Organization };
const steps = [
  "Variables et imports",
  "Consommations",
  "Contraintes HARD",
  "Objectif unique",
  "Compilation",
  "DRAFT et publication",
];

export function ModelBuilder(props: Props) {
  return (
    <ModelBuilderScope
      key={`${props.organization.id}-${props.organization.role}`}
      {...props}
    />
  );
}
function ModelBuilderScope({ client, organization }: Props) {
  const [query, setQuery] = useSearchParams(),
    [revision, setRevision] = useState(0);
  const graphId = query.get("graph") ?? "";
  const graphs = useLoad(
    () => client.artifacts(organization.id, "graphs"),
    [client, organization.id, revision],
  );
  const graph = useLoad(
    () =>
      graphId ? client.graph(organization.id, graphId) : Promise.resolve(null),
    [client, organization.id, graphId, revision],
  );
  const base = `/organizations/${organization.id}`;
  return (
    <div className="math-builder">
      <div className="page-heading">
        <span className="eyebrow">UNIVERSAL MODEL BUILDER · UMB-2</span>
        <h1>Construire mon modèle mathématique</h1>
        <p>
          {organization.name} · Formulation linéaire, variables scalaires,
          contraintes HARD et objectif unique.
        </p>
      </div>
      <section className="panel">
        <h2>Choisir un graphe existant</h2>
        <p>
          Aucune variable n’est restaurée automatiquement. Les variables ne sont
          pas enregistrées dans le graphe. Vous pouvez copier explicitement les
          préparations de vos brouillons privés et des snapshots liés, puis
          sauvegarder votre formulaire avant de le valider.
        </p>
        {graphs.loading ? (
          <Skeleton label="Chargement des graphes…" />
        ) : graphs.error ? (
          <ErrorNotice message={graphs.error} />
        ) : !graphs.data?.length ? (
          <Empty>
            Aucun graphe.{" "}
            <Link to={`${base}/project-builder`}>
              Créer la structure de l’organisation
            </Link>
            .
          </Empty>
        ) : (
          <label>
            Graphe de référence
            <select
              value={graphId}
              onChange={(e) =>
                setQuery(e.target.value ? { graph: e.target.value } : {})
              }
            >
              <option value="">Choisir un graphe</option>
              {graphs.data.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.key} · v{g.version} · {g.state}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={() => setRevision((r) => r + 1)}>
          Actualiser les graphes
        </button>
        {graphId && graph.loading && (
          <Skeleton label="Lecture du graphe exact…" />
        )}
        <ErrorNotice message={graph.error} />
        {graph.data && (
          <>
            <p>
              Snapshot :{" "}
              {graph.data.document.graph.organization.data_snapshot_id} ·
              version {graph.data.version} · <Status value={graph.data.state} />
            </p>
            <p className="quiet math-hash">
              Empreinte : {graph.data.content_hash}
            </p>
            {graph.data.state !== "PUBLISHED" && (
              <div className="notice">
                <strong>Publication du graphe nécessaire.</strong>
                <p>
                  Un ADMIN ou APPROVER doit publier cette version avant de créer
                  un modèle.
                </p>
                <Link to={`${base}/graphs/${graph.data.id}`}>
                  Consulter et publier le graphe avec les permissions existantes
                </Link>
              </div>
            )}
          </>
        )}
      </section>
      {!canBuild(organization.role) ? (
        <div className="notice">
          Votre rôle permet de consulter les versions, mais pas de créer un
          modèle dans cette organisation.{" "}
          <Link to={`${base}/models`}>Consulter les modèles</Link>
        </div>
      ) : (
        graph.data?.state === "PUBLISHED" && (
          <MathWorkspace
            key={`${graph.data.id}-${graph.data.content_hash}-${revision}`}
            client={client}
            organization={organization}
            graph={graph.data}
          />
        )
      )}
    </div>
  );
}

function MathWorkspace({
  client,
  organization,
  graph,
}: Props & { graph: GraphArtifact }) {
  const [draft, setDraft] = useState<MathDraft>(emptyDraft),
    [step, setStep] = useState(0),
    [serial, setSerial] = useState(0);
  const [buffers, setBuffers] = useState<FormBuffers>({});
  const [editing, setEditing] = useState<Schemas["EditingForm"]>(),
    [confirmed, setConfirmed] = useState(false),
    [saveConfirm, setSaveConfirm] = useState(false),
    [publishConfirm, setPublishConfirm] = useState(false);
  const [preview, setPreview] = useState<Schemas["ModelPreview"]>(),
    [pending, setPending] = useState<Schemas["ModelPreview"]>(),
    [saved, setSaved] = useState<ModelArtifact>();
  const uncertain = useRef(false);
  const action = useBuilderAction(),
    { mode } = usePresentation();
  const base = `/organizations/${organization.id}`;
  function change(fn: (d: MathDraft) => MathDraft) {
    setDraft(fn);
    setPreview(undefined);
    setConfirmed(false);
    setSaveConfirm(false);
    action.setError(undefined);
  }
  function finish() {
    setEditing(undefined);
    const name =
      step === 0
        ? "variable"
        : step === 1
          ? "resource"
          : step === 2
            ? "constraint"
            : "objective";
    setBuffers((p) => ({
      ...p,
      [name]: undefined,
      ...(step === 0 ? { imported: undefined } : {}),
    }));
    setSerial((n) => n + 1);
  }
  function remove(kind: "variables" | "constraints", id: string) {
    change((d) => ({ ...d, [kind]: d[kind].filter((row) => row.id !== id) }));
    finish();
  }
  function compile() {
    void action.run(
      (signal) =>
        client.previewModel(
          organization.id,
          modelRequest(graph, draft, confirmed),
          signal,
        ),
      (report) => {
        if (report.graph_content_hash !== graph.content_hash)
          throw new Error(
            "Le graphe compilé ne correspond pas au snapshot affiché.",
          );
        setPreview(report);
      },
    );
  }
  function save() {
    const report = pending ?? preview;
    if (!report || (!pending && !saveConfirm)) return;
    const wasUncertain = uncertain.current;
    let acknowledged = false;
    setPending(report);
    void action.run(
      async (signal) => {
        const record = await client.saveBuiltModel(
          organization.id,
          report,
          signal,
        );
        acknowledged = true;
        const read = await client.model(organization.id, record.id);
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (
          read.content_hash !== report.content_hash ||
          read.graph_snapshot_id !== graph.id ||
          canonical(read.document) !== canonical(report.document)
        )
          throw new Error(
            "La relecture ne confirme pas le contenu enregistré.",
          );
        return read;
      },
      (record) => {
        setSaved(record);
        setPending(undefined);
        uncertain.current = false;
      },
      (reason) => {
        if (
          !wasUncertain &&
          !acknowledged &&
          reason instanceof ApiError &&
          [403, 404, 409, 422].includes(reason.status)
        ) {
          setPending(undefined);
          setPreview(undefined);
          setSaveConfirm(false);
        } else uncertain.current = true;
      },
    );
  }
  function publish() {
    if (!saved || !publishConfirm) return;
    const expected = saved;
    void action.run(
      (signal) =>
        client.request(
          `${base}/model-versions/${expected.id}/publish`,
          "ModelArtifactResponse",
          "POST",
          undefined,
          { signal },
        ),
      (record) => {
        if (
          record.id !== expected.id ||
          record.organization_id !== organization.id ||
          record.content_hash !== expected.content_hash ||
          record.state !== "PUBLISHED" ||
          canonical(record.document) !== canonical(expected.document)
        )
          throw new Error(
            "Publication incompatible avec la version enregistrée.",
          );
        setSaved(record);
        setPublishConfirm(false);
      },
    );
  }
  return (
    <FormBufferProvider values={buffers} change={setBuffers}>
      <PrivateDraftPanel
        client={client}
        organization={organization}
        disabled={action.busy || !!pending}
        document={{
          kind: "MATH_FORM",
          schema_version: "UMB3.1",
          graph_snapshot_id: graph.id,
          graph_content_hash: graph.content_hash,
          step,
          draft,
          buffers,
          editing: editing ?? null,
        }}
        resume={(value) => {
          if (
            value.kind !== "MATH_FORM" ||
            value.graph_snapshot_id !== graph.id ||
            value.graph_content_hash !== graph.content_hash
          )
            return;
          setDraft(mathForm(value.draft));
          setStep(value.step ?? 0);
          setEditing(value.editing ?? undefined);
          setBuffers(
            Object.fromEntries(
              Object.entries(value.buffers ?? {}).filter(([, v]) => v !== null),
            ),
          );
          setSerial((n) => n + 1);
          setConfirmed(false);
          setSaveConfirm(false);
          setPublishConfirm(false);
          setPreview(undefined);
          setPending(undefined);
          setSaved(undefined);
          uncertain.current = false;
          action.setError(undefined);
        }}
      />
      <nav className="math-steps" aria-label="Étapes du modèle">
        {steps.map((s, i) => (
          <button
            key={s}
            type="button"
            disabled={action.busy || !!pending || (!!saved && i !== 5)}
            aria-current={step === i ? "step" : undefined}
            onClick={() => {
              setStep(i);
              setSerial((n) => n + 1);
            }}
          >
            {i + 1}. {s}
          </button>
        ))}
      </nav>
      <ErrorNotice message={action.error} />
      <section className="panel">
        <h2 tabIndex={-1}>{steps[step]}</h2>
        <fieldset
          disabled={action.busy || !!pending || !!saved}
          className="math-fields"
        >
          {step === 0 && (
            <>
              <PreparedVariables
                client={client}
                organization={organization}
                graph={graph}
                disabled={action.busy || !!pending || !!saved}
                accept={(variables) => {
                  const ids = new Set(draft.variables.map((v) => v.id));
                  if (
                    variables.some((v) => ids.has(v.id)) ||
                    new Set(variables.map((v) => v.id)).size !==
                      variables.length
                  ) {
                    action.setError(
                      "La copie créerait des identifiants de variables dupliqués. Aucune variable n’a été ajoutée.",
                    );
                    return;
                  }
                  change((d) => ({
                    ...d,
                    variables: [...d.variables, ...variables],
                  }));
                }}
              />
              <h3>Identité et provenance du nouveau modèle</h3>
              <div className="form-grid">
                {(
                  [
                    ["id", "Identifiant du modèle"],
                    ["name", "Nom du modèle"],
                    ["version", "Version du modèle et des fragments"],
                    ["scenario", "Identifiant du contexte de référence"],
                    ["source", "Source déclarée des fragments"],
                  ] as const
                ).map(([key, label]) => (
                  <TextField
                    key={key}
                    label={label}
                    value={draft[key]}
                    identifier={key === "id" || key === "scenario"}
                    onChange={(v) => change((d) => ({ ...d, [key]: v }))}
                  />
                ))}
                <label>
                  Devise descriptive
                  <select
                    value={draft.currency}
                    onChange={(e) =>
                      change((d) => ({
                        ...d,
                        currency: e.target.value as MathDraft["currency"],
                      }))
                    }
                  >
                    <option value="">Sans devise</option>
                    <option>EUR</option>
                    <option>MAD</option>
                    <option>USD</option>
                  </select>
                </label>
              </div>
              <p>
                Chaque fragment porte l’identifiant de son département et la
                version saisie ci-dessus. Modifier cette version exige de
                vérifier les imports déjà ajoutés. Cette création n’édite aucune
                règle publiée.
              </p>
              <VariableEditor
                key={`variable-${serial}`}
                graph={graph.document.graph}
                initial={
                  editing?.kind === "variable"
                    ? draft.variables.find((v) => v.id === editing.id)
                    : undefined
                }
                cancel={finish}
                accept={(v) => {
                  change((d) => ({
                    ...d,
                    variables: [
                      ...d.variables.filter(
                        (row) =>
                          editing?.kind !== "variable" || row.id !== editing.id,
                      ),
                      v,
                    ],
                  }));
                  finish();
                }}
              />
              <div className="math-records">
                {draft.variables.map((v, i) => (
                  <article key={`${v.id}-${i}`}>
                    <strong>{v.id}</strong>
                    <p>
                      {v.name} · {v.department} · {v.type} · {v.lb || "−∞"} ≤ x
                      ≤ {v.ub || "+∞"} · {v.unit}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setBuffers((p) => ({ ...p, variable: undefined }));
                        setEditing({ kind: "variable", id: v.id });
                        setSerial((n) => n + 1);
                      }}
                    >
                      Modifier la variable {v.id}
                    </button>
                    <button
                      type="button"
                      onClick={() => remove("variables", v.id)}
                    >
                      Retirer la variable {v.id}
                    </button>
                  </article>
                ))}
              </div>
              <ImportEditor
                key={`import-${serial}`}
                graph={graph}
                draft={draft}
                accept={(i) => {
                  change((d) => ({ ...d, imports: [...d.imports, i] }));
                  finish();
                }}
              />
              <ul>
                {draft.imports.map((i, n) => (
                  <li key={n}>
                    {i.department} importe {i.id} · propriétaire{" "}
                    {i.owner ?? "registre partagé"} · {i.unit} · v{i.version}{" "}
                    <button
                      type="button"
                      onClick={() =>
                        change((d) => ({
                          ...d,
                          imports: d.imports.filter((_, x) => x !== n),
                        }))
                      }
                    >
                      Retirer l’import {i.department}/{i.id}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {step === 1 && (
            <>
              <p>
                Les capacités et leurs versions restent celles du graphe publié.
                Chaque contribution ci-dessous crée un vrai ResourceUse ; une
                relation graphique seule ne crée pas de coefficient.
              </p>
              <ExpressionEditor
                key={`use-${serial}`}
                kind="RESOURCE"
                graph={graph}
                draft={draft}
                initial={
                  editing?.kind === "use"
                    ? draft.uses.find(
                        (u) => `${u.department}/${u.id}` === editing.id,
                      )
                    : undefined
                }
                cancel={finish}
                accept={(u) => {
                  change((d) => ({
                    ...d,
                    uses: [
                      ...d.uses.filter(
                        (row) =>
                          editing?.kind !== "use" ||
                          `${row.department}/${row.id}` !== editing.id,
                      ),
                      u,
                    ],
                  }));
                  finish();
                }}
              />
              <div className="math-records">
                {draft.uses.map((u, i) => (
                  <article key={`${u.department}-${u.id}-${i}`}>
                    <strong>
                      {u.id} · {u.department} → {u.resource_id}
                    </strong>
                    <p>{expression(u.terms)}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setBuffers((p) => ({ ...p, resource: undefined }));
                        setEditing({
                          kind: "use",
                          id: `${u.department}/${u.id}`,
                        });
                        setSerial((n) => n + 1);
                      }}
                    >
                      Modifier la consommation {u.department}/{u.id}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        change((d) => ({
                          ...d,
                          uses: d.uses.filter(
                            (row) =>
                              row.department !== u.department ||
                              row.id !== u.id,
                          ),
                        }));
                        finish();
                      }}
                    >
                      Retirer la consommation {u.department}/{u.id}
                    </button>
                  </article>
                ))}
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <ExpressionEditor
                key={`rule-${serial}`}
                kind="CONSTRAINT"
                graph={graph}
                draft={draft}
                initial={
                  editing?.kind === "rule"
                    ? draft.constraints.find((c) => c.id === editing.id)
                    : undefined
                }
                cancel={finish}
                accept={(c) => {
                  change((d) => ({
                    ...d,
                    constraints: [
                      ...d.constraints.filter(
                        (row) =>
                          editing?.kind !== "rule" || row.id !== editing.id,
                      ),
                      c,
                    ],
                  }));
                  finish();
                }}
              />
              <div className="math-records">
                {draft.constraints.map((c, i) => (
                  <article key={`${c.id}-${i}`}>
                    <strong>
                      {c.id} · {c.owner_department} · HARD
                    </strong>
                    <p>
                      {expression(c.terms)} {c.operator}{" "}
                      {typeof c.rhs === "string"
                        ? c.rhs
                        : `paramètre(${c.rhs.parameter})`}{" "}
                      [{c.unit}]
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setBuffers((p) => ({ ...p, constraint: undefined }));
                        setEditing({ kind: "rule", id: c.id });
                        setSerial((n) => n + 1);
                      }}
                    >
                      Modifier la contrainte {c.id}
                    </button>
                    <button
                      type="button"
                      onClick={() => remove("constraints", c.id)}
                    >
                      Retirer la contrainte {c.id}
                    </button>
                  </article>
                ))}
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <p>
                La valeur optimisée est celle de cet objectif mathématique ;
                elle ne constitue pas un gain économique démontré.
              </p>
              <ExpressionEditor
                key={`objective-${serial}`}
                kind="OBJECTIVE"
                graph={graph}
                draft={draft}
                initial={draft.objective ?? undefined}
                cancel={finish}
                accept={(objective) => {
                  change((d) => ({ ...d, objective }));
                  finish();
                }}
              />
              {draft.objective && (
                <article>
                  <strong>
                    {draft.objective.id} · {draft.objective.sense}
                  </strong>
                  <p>
                    {expression(draft.objective.terms)} [{draft.objective.unit}]
                  </p>
                  <button
                    type="button"
                    onClick={() => change((d) => ({ ...d, objective: null }))}
                  >
                    Retirer l’objectif local
                  </button>
                </article>
              )}
            </>
          )}
        </fieldset>
        {step === 4 && (
          <>
            <p>
              {draft.variables.length} variables · {draft.uses.length}{" "}
              contributions · {draft.constraints.length}{" "}
              {draft.constraints.length === 1
                ? "contrainte saisie"
                : "contraintes saisies"}{" "}
              · objectif : {draft.objective?.id ?? "absent"}.
            </p>
            <p>
              Seules les lignes ajoutées sont compilées. Les libellés de
              variables restent locaux. Aucune valeur d’une ancienne préparation
              UMB-1 n’a été récupérée.
            </p>
            <label className="math-check">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={action.busy || !!pending || !!saved}
                onChange={(e) => {
                  setConfirmed(e.target.checked);
                  setPreview(undefined);
                  setSaveConfirm(false);
                }}
              />
              Je confirme les sources, versions et déclarations de provenance
              des nouveaux fragments et expressions.
            </label>
            <p>
              Cette déclaration n’est pas une publication ni un accord
              authentifié d’un autre propriétaire.
            </p>
            <button
              type="button"
              className="primary"
              disabled={
                action.busy || !confirmed || !!saved || !draft.objective
              }
              onClick={compile}
            >
              Valider et compiler sans résoudre
            </button>
            {action.busy && <p role="status">Compilation en cours…</p>}
            {preview && (
              <>
                <div className="notice" role="status">
                  <strong>Modèle compilé — aucune résolution effectuée.</strong>
                  <p>
                    Cette validation statique ne prouve ni faisabilité ni
                    optimalité.
                  </p>
                </div>
                <p className="quiet">
                  Sur petit écran, les tableaux défilent horizontalement. Placez
                  le focus sur un tableau pour le parcourir au clavier.
                </p>
                <ModelInspector
                  document={preview.document}
                  expert={mode === "expert"}
                  client={client}
                />
              </>
            )}
            {mode === "expert" && (
              <JsonView title="Saisie locale structurée" value={draft} />
            )}
          </>
        )}
        {step === 5 && (
          <>
            {!saved && !pending && !preview && (
              <Empty>
                Compilez le modèle à l’étape précédente avant son
                enregistrement.
              </Empty>
            )}
            {!saved && preview && !pending && (
              <>
                <p>
                  Modèle {preview.document.dsl.id} · version{" "}
                  {preview.document.dsl.model_version} · graphe{" "}
                  {preview.graph_snapshot_id}.
                </p>
                <p className="math-hash">
                  Empreinte à enregistrer : {preview.content_hash}
                </p>
                <label className="math-check">
                  <input
                    type="checkbox"
                    checked={saveConfirm}
                    disabled={action.busy}
                    onChange={(e) => setSaveConfirm(e.target.checked)}
                  />
                  Je confirme l’enregistrement de cette compilation en DRAFT.
                </label>
                <button
                  type="button"
                  className="primary"
                  disabled={!saveConfirm || action.busy}
                  onClick={save}
                >
                  Enregistrer le modèle DRAFT
                </button>
              </>
            )}
            {pending && !saved && (
              <div className="notice">
                <strong>Enregistrement à confirmer par relecture.</strong>
                <p>
                  Le document est figé. Une réponse perdue ne signifie pas que
                  l’écriture a échoué. Répétez exactement la même demande ;
                  aucun retry automatique.
                </p>
                <button type="button" disabled={action.busy} onClick={save}>
                  Réessayer le même enregistrement de modèle
                </button>
              </div>
            )}
            {saved && (
              <>
                <div role="status" className="notice">
                  <strong>Modèle enregistré et relu.</strong>
                  <p>
                    {saved.key} · v{saved.version} ·{" "}
                    <Status value={saved.state} />
                  </p>
                </div>
                <p>
                  Variables, fragments, consommations, contraintes et objectif
                  sont enregistrés. Les libellés métier de variables restent
                  locaux.
                </p>
                <Link to={`${base}/models/${saved.id}`}>
                  Consulter cette version immuable
                </Link>
                {saved.state === "DRAFT" &&
                  canPublish(organization.role) &&
                  (!publishConfirm ? (
                    <button
                      type="button"
                      onClick={() => setPublishConfirm(true)}
                    >
                      Publier le modèle
                    </button>
                  ) : (
                    <div
                      role="group"
                      aria-label="Confirmation de publication du modèle"
                    >
                      <p>
                        Publier cette version immuable ? Aucun job ne sera
                        lancé.
                      </p>
                      <button
                        type="button"
                        disabled={action.busy}
                        onClick={publish}
                      >
                        Confirmer la publication du modèle
                      </button>
                      <button
                        type="button"
                        disabled={action.busy}
                        onClick={() => setPublishConfirm(false)}
                      >
                        Annuler la publication
                      </button>
                    </div>
                  ))}
                {saved.state === "DRAFT" && !canPublish(organization.role) && (
                  <p>
                    Un ADMIN ou APPROVER doit publier ce modèle avant toute
                    optimisation.
                  </p>
                )}
                {saved.state === "PUBLISHED" && (
                  <p>
                    <Link to={`${base}/execution?model=${saved.id}`}>
                      Ouvrir ce modèle dans l’Optimization Center
                    </Link>{" "}
                    — lancement séparé et confirmé.
                  </p>
                )}
                <ModelInspector
                  document={saved.document}
                  expert={mode === "expert"}
                  client={client}
                />
              </>
            )}
          </>
        )}
        <div className="actions math-step-actions">
          <button
            type="button"
            disabled={step === 0 || action.busy || !!pending || !!saved}
            onClick={() => {
              setStep((s) => s - 1);
              setSerial((n) => n + 1);
            }}
          >
            Étape précédente
          </button>
          <button
            type="button"
            disabled={step === 5 || action.busy || !!pending || !!saved}
            onClick={() => {
              setStep((s) => s + 1);
              setSerial((n) => n + 1);
            }}
          >
            Étape suivante
          </button>
        </div>
      </section>
    </FormBufferProvider>
  );
}
