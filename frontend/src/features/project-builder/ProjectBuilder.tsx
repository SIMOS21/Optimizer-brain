import { lazy, Suspense, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { Link } from "react-router-dom";
import {
  ApiError,
  canBuild,
  canPublish,
  type ApiClient,
} from "../../api/client";
import type {
  GraphArtifact,
  GraphDocument,
  Organization,
  ProjectValidation,
  Schemas,
} from "../../api/types";
import { canonical } from "../../api/validation";
import { useLoad } from "../../shared/async";
import { PageHeader, Skeleton, StatusChip } from "../../shared/design-system";
import { ErrorNotice, JsonView } from "../../shared/ui";
import { usePresentation } from "../../shared/presentation/context";
import {
  buildGraph,
  prepareVariables,
  type ResourceDraft,
  type VariableDraft,
  type EdgeDraft,
} from "./draft";
import {
  DepartmentForm,
  ResourceForm,
  RelationForm,
  VariableForm,
  TextField,
} from "./BuilderForms";
import { useBuilderAction } from "./useBuilderAction";
import "../../styles/project-builder.css";
import { FormBufferProvider, type FormBuffers } from "../workspace/buffers";
import { PrivateDraftPanel } from "../workspace/PrivateDraftPanel";

const GraphCanvas = lazy(() =>
  import("../graph/GraphCanvas").then((m) => ({ default: m.GraphCanvas })),
);
const steps = [
  "Organisation",
  "Départements",
  "Ressources et capacités",
  "Relations",
  "Variables locales",
  "Prévisualisation",
  "Validation et DRAFT",
];

export function ProjectBuilder({
  client,
  organization,
  userId,
}: {
  client: ApiClient;
  organization: Organization;
  userId: string;
}) {
  return (
    <BuilderSession
      key={`${organization.id}-${organization.role}-${userId}`}
      client={client}
      organization={organization}
      userId={userId}
    />
  );
}
function BuilderSession(props: {
  client: ApiClient;
  organization: Organization;
  userId: string;
}) {
  const [buffers, setBuffers] = useState<FormBuffers>({});
  return (
    <FormBufferProvider values={buffers} change={setBuffers}>
      <BuilderForm {...props} buffers={buffers} setBuffers={setBuffers} />
    </FormBufferProvider>
  );
}
function BuilderForm({
  client,
  organization,
  userId,
  buffers,
  setBuffers,
}: {
  client: ApiClient;
  organization: Organization;
  userId: string;
  buffers: FormBuffers;
  setBuffers: Dispatch<SetStateAction<FormBuffers>>;
}) {
  const { mode } = usePresentation();
  const [step, setStep] = useState(1),
    [revision, setRevision] = useState(0),
    [departmentGeneration, setDepartmentGeneration] = useState(0);
  const loaded = useLoad(
    () =>
      Promise.all([
        client.departments(organization.id),
        client.memberships(organization.id),
      ]),
    [client, organization.id, revision],
  );
  const [descriptions, setDescriptions] = useState<Record<string, string>>({});
  const [resources, setResources] = useState<ResourceDraft[]>([]),
    [variables, setVariables] = useState<VariableDraft[]>([]),
    [edges, setEdges] = useState<EdgeDraft[]>([]);
  const [resourceEdit, setResourceEdit] = useState<number | null>(null),
    [variableEdit, setVariableEdit] = useState<number | null>(null),
    [formGeneration, setFormGeneration] = useState(0);
  const [version, setVersion] = useState("1"),
    [snapshot, setSnapshot] = useState(() => `draft_${crypto.randomUUID()}`),
    [source, setSource] = useState("studio:umb1:saisie_manuelle");
  const [confirmed, setConfirmed] = useState(false),
    [validated, setValidated] = useState<{
      report: ProjectValidation;
      identity: string;
    }>();
  const [pendingSave, setPendingSave] = useState<GraphDocument>(),
    [saved, setSaved] = useState<GraphArtifact>(),
    [publishConfirm, setPublishConfirm] = useState(false);
  const action = useBuilderAction();
  const heading = useRef<HTMLHeadingElement>(null);
  const departments = loaded.data?.[0] || [],
    members = loaded.data?.[1] || [];
  function changed() {
    setValidated(undefined);
    setConfirmed(false);
    action.setError(undefined);
  }
  function go(next: number) {
    setStep(next);
    heading.current?.focus();
  }
  let document: GraphDocument | undefined,
    constructionError: string | undefined;
  try {
    document = buildGraph(
      organization,
      departments,
      descriptions,
      resources,
      edges,
      version,
      snapshot,
      source,
      confirmed,
    );
  } catch (e) {
    constructionError =
      e instanceof Error ? e.message : "Structure incomplète.";
  }
  const prepared = prepareVariables(variables);
  const identity = document ? canonical({ document, variables: prepared }) : "";
  const validationCurrent = !!validated && validated.identity === identity;
  function addResource(r: ResourceDraft) {
    const other = resources.filter((_, i) => i !== resourceEdit);
    if (other.some((x) => x.id === r.id || x.parameter === r.parameter)) {
      action.setError("Identifiant de ressource ou de paramètre déjà utilisé.");
      return;
    }
    changed();
    if (resourceEdit !== null) {
      const previous = resources[resourceEdit];
      if (previous && previous.id !== r.id)
        setEdges((rows) =>
          rows.map((e) =>
            e.target_id === previous.id ? { ...e, target_id: r.id } : e,
          ),
        );
    }
    setResources(
      resourceEdit === null
        ? [...resources, r]
        : resources.map((x, i) => (i === resourceEdit ? r : x)),
    );
    setResourceEdit(null);
    setBuffers((p) => ({ ...p, resource: undefined }));
    setFormGeneration((n) => n + 1);
  }
  function addVariable(v: VariableDraft) {
    if (variables.some((x, i) => i !== variableEdit && x.id === v.id)) {
      action.setError("Cet identifiant de variable est déjà préparé.");
      return;
    }
    changed();
    setVariables(
      variableEdit === null
        ? [...variables, v]
        : variables.map((x, i) => (i === variableEdit ? v : x)),
    );
    setVariableEdit(null);
    setBuffers((p) => ({ ...p, variable: undefined }));
    setFormGeneration((n) => n + 1);
  }
  function validate() {
    if (!document) return;
    const doc = document;
    const current = identity;
    void action.run(
      (signal) =>
        client.validateProject(organization.id, doc, prepared, signal),
      (report) => setValidated({ report, identity: current }),
    );
  }
  function save() {
    if (!pendingSave && (!validationCurrent || !document)) return;
    const doc = pendingSave || validated!.report.document;
    const retrying = !!pendingSave;
    let acknowledged = false;
    setPendingSave(doc);
    void action.run(
      async (signal) => {
        const written = await client.saveProjectGraph(
          organization.id,
          doc,
          signal,
        );
        acknowledged = true;
        signal.throwIfAborted();
        const read = await client.graph(organization.id, written.id);
        signal.throwIfAborted();
        if (
          read.organization_id !== organization.id ||
          canonical(read.document) !== canonical(doc)
        )
          throw new Error(
            "La relecture du graphe ne correspond pas à la demande.",
          );
        return read;
      },
      (record) => {
        setSaved(record);
        setPendingSave(undefined);
      },
      (reason) => {
        if (
          !retrying &&
          !acknowledged &&
          reason instanceof ApiError &&
          [403, 404, 409, 422].includes(reason.status)
        ) {
          setPendingSave(undefined);
          setValidated(undefined);
          setConfirmed(false);
        }
      },
    );
  }
  function publish() {
    if (!saved) return;
    const previous = saved;
    void action.run(
      async (signal) => {
        const record = await client.request(
          `/organizations/${organization.id}/graphs/${previous.id}/publish`,
          "GraphArtifactResponse",
          "POST",
          undefined,
          { signal },
        );
        if (
          record.organization_id !== organization.id ||
          record.id !== previous.id ||
          record.content_hash !== previous.content_hash ||
          record.state !== "PUBLISHED"
        )
          throw new Error(
            "Publication incompatible avec le graphe sélectionné.",
          );
        return record;
      },
      (record) => {
        setSaved(record);
        setPublishConfirm(false);
      },
    );
  }
  if (!canBuild(organization.role))
    return (
      <div className="project-builder">
        <PageHeader title="Nouveau projet d’optimisation" />
        <p role="status">
          Votre rôle {organization.role} permet la consultation, sans création
          de graphe dans cet espace.
        </p>
        <Link to={`/organizations/${organization.id}/graphs`}>
          Consulter les graphes autorisés
        </Link>
      </div>
    );
  if (loaded.loading)
    return <Skeleton label="Chargement du registre de votre projet…" />;
  if (!loaded.data)
    return (
      <>
        <ErrorNotice message={loaded.error} />
        <button onClick={() => setRevision((n) => n + 1)}>
          Réessayer le registre
        </button>
      </>
    );
  const frozen = action.busy || !!pendingSave || !!saved;
  const workspace: Schemas["StructureDraft-Input"] = {
    kind: "STRUCTURE_FORM",
    schema_version: "UMB3.1",
    step,
    descriptions,
    resources,
    variables,
    edges,
    resource_edit: resourceEdit,
    variable_edit: variableEdit,
    version,
    snapshot,
    source,
    buffers,
  };
  function resume(value: Schemas["WorkspaceResponse"]["document"]) {
    if (value.kind !== "STRUCTURE_FORM") return;
    setStep(value.step ?? 1);
    setDescriptions(value.descriptions ?? {});
    setResources(
      (value.resources ?? []).map((r) => ({ ...r, shared: r.shared ?? [] })),
    );
    setVariables(value.variables ?? []);
    setEdges(value.edges ?? []);
    setResourceEdit(value.resource_edit ?? null);
    setVariableEdit(value.variable_edit ?? null);
    setVersion(value.version ?? "");
    setSnapshot(value.snapshot ?? "");
    setSource(value.source ?? "");
    setBuffers(
      Object.fromEntries(
        Object.entries(value.buffers ?? {}).filter(([, v]) => v !== null),
      ),
    );
    setFormGeneration((n) => n + 1);
    setDepartmentGeneration((n) => n + 1);
    setConfirmed(false);
    setValidated(undefined);
    setPendingSave(undefined);
    setSaved(undefined);
    setPublishConfirm(false);
    action.setError(undefined);
  }
  return (
    <div className="project-builder">
      <PageHeader
        eyebrow="UNIVERSAL MODEL BUILDER · UMB-1"
        title="Construire mon projet"
      >
        <p>
          {organization.name} · {organization.role}. Le serveur conserve
          l’autorité sur vos droits.
        </p>
      </PageHeader>
      <PrivateDraftPanel
        client={client}
        organization={organization}
        document={workspace}
        disabled={action.busy || !!pendingSave}
        resume={resume}
      />
      <ol className="builder-progress" aria-label="Progression de création">
        {steps.map((s, i) => (
          <li key={s} aria-current={step === i ? "step" : undefined}>
            <span>{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
      <p className="notice">
        Organisation et départements enregistrés restent conservés après un
        retour arrière. Enregistrez votre formulaire privé pour conserver
        ressources, relations et variables préparées. Ce brouillon est distinct
        du graphe et du modèle publiés.
      </p>
      <h2 ref={heading} tabIndex={-1}>
        Étape {step + 1} sur 7 · {steps[step]}
      </h2>
      <fieldset className="builder-step" disabled={frozen}>
        {step === 0 && (
          <section className="panel">
            <h3>Organisation enregistrée</h3>
            <p>
              {organization.name} · {organization.key} · déjà enregistrée au
              serveur.
            </p>
            <p>
              Ce projet réutilise cet espace. Aucune organisation supplémentaire
              n’est créée.
            </p>
            <Link to="/projects/new">
              Choisir un autre espace ou créer une organisation
            </Link>
          </section>
        )}
        {step === 1 && (
          <section className="panel">
            <h3>Départements enregistrés · serveur</h3>
            {!departments.length && (
              <p>
                Aucun département enregistré. Un ADMIN doit en ajouter au moins
                un.
              </p>
            )}
            <div className="builder-records">
              {departments.map((d) => (
                <article key={d.key}>
                  <strong>{d.name}</strong> · {d.key}
                  <p>
                    Responsable authentifié :{" "}
                    {d.owner_user_id === userId
                      ? "Vous"
                      : d.owner_user_id || "Non attribué"}
                    . Aucun rôle n’est modifié.
                  </p>
                  <TextField
                    label={`Référent descriptif du graphe · ${d.name}`}
                    value={descriptions[d.key] || ""}
                    required={false}
                    onChange={(v) => {
                      changed();
                      setDescriptions((p) => ({ ...p, [d.key]: v }));
                    }}
                  />
                  <small>
                    Cette description locale ne confère aucune responsabilité
                    authentifiée.
                  </small>
                </article>
              ))}
            </div>
            {organization.role === "ADMIN" ? (
              <DepartmentForm
                key={departmentGeneration}
                members={members}
                userId={userId}
                onSave={(key, name, owner) =>
                  void action.run(
                    (signal) =>
                      client.request(
                        `/organizations/${organization.id}/departments`,
                        "DepartmentResponse",
                        "POST",
                        { key, name, owner_user_id: owner || null },
                        { signal },
                      ),
                    (record) => {
                      if (
                        record.key !== key ||
                        record.name !== name.trim() ||
                        record.owner_user_id !== (owner || null)
                      ) {
                        action.setError(
                          "Département incompatible avec la demande. Actualisez le registre.",
                        );
                        return;
                      }
                      changed();
                      setBuffers((p) => ({ ...p, department: undefined }));
                      setDepartmentGeneration((n) => n + 1);
                      setRevision((n) => n + 1);
                    },
                  )
                }
              />
            ) : (
              <p>
                Seul ADMIN peut enregistrer de nouveaux départements ; vous
                pouvez utiliser ceux déjà enregistrés.
              </p>
            )}
            <button type="button" onClick={() => setRevision((n) => n + 1)}>
              Actualiser le registre enregistré
            </button>
          </section>
        )}
        {step === 2 && (
          <section className="panel">
            <p>
              Seules les lignes ajoutées ci-dessous font partie du brouillon.
              Les capacités sont des textes exacts validés par le serveur.
            </p>
            <ResourceForm
              key={`${formGeneration}:${resourceEdit}`}
              departments={departments}
              initial={
                resourceEdit === null ? undefined : resources[resourceEdit]
              }
              source={source}
              onAdd={addResource}
              onCancel={() => {
                setResourceEdit(null);
                setBuffers((p) => ({ ...p, resource: undefined }));
                setFormGeneration((n) => n + 1);
              }}
            />
            <h3>Ressources du brouillon local · {resources.length}</h3>
            <div className="builder-records">
              {resources.map((r, i) => (
                <article key={r.id}>
                  <strong>{r.name}</strong> · {r.id}
                  <p>
                    {r.capacity} [{r.unit}] · propriétaire {r.owner} ·{" "}
                    {r.shared.length} autre(s) département(s) autorisé(s)
                  </p>
                  <StatusChip>NON MODÉLISÉE</StatusChip>
                  <div className="actions">
                    <button
                      onClick={() => {
                        setBuffers((p) => ({ ...p, resource: undefined }));
                        setResourceEdit(i);
                        setFormGeneration((n) => n + 1);
                      }}
                    >
                      Corriger {r.name}
                    </button>
                    <button
                      onClick={() => {
                        changed();
                        setResources((rows) => rows.filter((_, n) => n !== i));
                        setEdges((rows) =>
                          rows.filter((e) => e.target_id !== r.id),
                        );
                        setResourceEdit(null);
                      }}
                    >
                      Retirer {r.name} du brouillon
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
        {step === 3 && (
          <section className="panel">
            <p>
              USES_RESOURCE décrit une utilisation déclarée dans un périmètre
              autorisé. DEPENDS_ON décrit une dépendance. Aucune arête ne crée
              de coefficient, consommation ou contrainte.
            </p>
            <RelationForm
              departments={departments}
              resources={resources}
              onAdd={(e) => {
                if (
                  edges.some(
                    (x) =>
                      x.type === e.type &&
                      x.source_id === e.source_id &&
                      x.target_id === e.target_id,
                  )
                ) {
                  action.setError("Cette relation est déjà déclarée.");
                  return;
                }
                changed();
                setEdges((rows) => [...rows, e]);
              }}
            />
            <ul>
              {edges.map((e) => (
                <li key={e.id}>
                  {e.type} · {e.source_id} → {e.target_id}{" "}
                  <button
                    onClick={() => {
                      changed();
                      setEdges((rows) => rows.filter((x) => x.id !== e.id));
                    }}
                  >
                    Retirer la relation {e.source_id} vers {e.target_id}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {step === 4 && (
          <section className="panel">
            <p className="notice">
              Préparation locale uniquement : ces variables appartiendront aux
              fragments mathématiques. Elles ne sont pas enregistrées dans le
              graphe. Enregistrez votre brouillon privé pour les retrouver et
              les copier explicitement dans le constructeur mathématique.
            </p>
            <VariableForm
              key={`${formGeneration}:${variableEdit}`}
              departments={departments}
              initial={
                variableEdit === null ? undefined : variables[variableEdit]
              }
              onAdd={addVariable}
              onCancel={() => {
                setVariableEdit(null);
                setBuffers((p) => ({ ...p, variable: undefined }));
                setFormGeneration((n) => n + 1);
              }}
            />
            <div className="builder-records">
              {variables.map((v, i) => (
                <article key={v.id}>
                  <strong>{v.name}</strong> · {v.id}
                  <p>
                    {v.type} · {v.lb || "−∞"} à {v.ub || "+∞"} [{v.unit}] ·{" "}
                    {v.department} · NON ENREGISTRÉE
                  </p>
                  <div className="actions">
                    <button
                      onClick={() => {
                        setBuffers((p) => ({ ...p, variable: undefined }));
                        setVariableEdit(i);
                        setFormGeneration((n) => n + 1);
                      }}
                    >
                      Corriger {v.name}
                    </button>
                    <button
                      onClick={() => {
                        changed();
                        setVariables((rows) => rows.filter((_, n) => n !== i));
                        setVariableEdit(null);
                      }}
                    >
                      Retirer {v.name}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
        {step >= 5 && (
          <>
            <section className="panel">
              <h3>Résumé de votre structure</h3>
              <div className="builder-summary">
                <p>
                  <strong>{departments.length}</strong>{" "}
                  {departments.length === 1
                    ? "département enregistré"
                    : "départements enregistrés"}
                </p>
                <p>
                  <strong>{resources.length}</strong>{" "}
                  {resources.length === 1
                    ? "ressource déclarée"
                    : "ressources déclarées"}
                </p>
                <p>
                  <strong>{edges.length}</strong>{" "}
                  {edges.length === 1
                    ? "relation déclarée"
                    : "relations déclarées"}
                </p>
                <p>
                  <strong>{variables.length}</strong>{" "}
                  {variables.length === 1
                    ? "variable locale, non enregistrée"
                    : "variables locales, non enregistrées"}
                </p>
              </div>
              <ul>
                {resources.map((r) => (
                  <li key={r.id}>
                    {r.name} : capacité déclarée {r.capacity} [{r.unit}] · NON
                    MODÉLISÉE · consommation et marge inconnues.
                  </li>
                ))}
              </ul>
              <p>
                Informations mathématiques manquantes : contributions de
                consommation, contraintes des fragments et objectif explicite.
                Aucun modèle complet ni résultat n’est créé.
              </p>
              <div className="form-grid">
                <TextField
                  label="Version du graphe"
                  value={version}
                  onChange={(v) => {
                    changed();
                    setVersion(v);
                  }}
                />
                <TextField
                  label="Identifiant du snapshot de données"
                  value={snapshot}
                  onChange={(v) => {
                    changed();
                    setSnapshot(v);
                  }}
                />
                <TextField
                  label="Provenance de la structure"
                  value={source}
                  onChange={(v) => {
                    changed();
                    setSource(v);
                  }}
                />
              </div>
            </section>
            {step === 5 && document && (
              <section className="panel builder-canvas">
                <h3>
                  {validationCurrent
                    ? "Prévisualisation locale · structure validée"
                    : "Prévisualisation locale · non validée"}
                </h3>
                <Suspense
                  fallback={
                    <Skeleton label="Chargement de la prévisualisation…" />
                  }
                >
                  <GraphCanvas document={document} mode={mode} />
                </Suspense>
              </section>
            )}
            {step === 6 && (
              <section className="panel">
                <h3>Validation serveur et enregistrement distincts</h3>
                <label className="builder-check">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => {
                      setConfirmed(e.target.checked);
                      setValidated(undefined);
                    }}
                  />
                  Je confirme les données déclarées et leur provenance. Cette
                  déclaration ne vaut pas publication ni accord automatique d’un
                  responsable.
                </label>
                <p role="status">
                  {validationCurrent
                    ? "Structure et préparation des variables validées par le serveur. Aucun modèle mathématique complet validé."
                    : "Validation serveur à effectuer pour cette version locale."}
                </p>
              </section>
            )}
            {mode === "expert" && document && (
              <JsonView
                title="Document GraphCreate et variables locales · expert"
                value={{ document, variables: prepared }}
              />
            )}
          </>
        )}
      </fieldset>
      <datalist id="builder-units">
        {[
          "unit",
          "1",
          "hour",
          "minute",
          "second",
          "EUR",
          "MAD",
          "USD",
          "kg",
          "tonne",
          "meter",
          "km",
          "percent",
        ].map((u) => (
          <option value={u} key={u} />
        ))}
      </datalist>
      <ErrorNotice message={constructionError || action.error} />
      {!saved && step === 6 && (
        <div className="actions">
          <button
            disabled={frozen || !confirmed || !document || !departments.length}
            onClick={validate}
          >
            Valider la structure et les variables
          </button>
          <button
            className="primary"
            disabled={action.busy || (!pendingSave && !validationCurrent)}
            onClick={save}
          >
            {pendingSave
              ? "Réessayer le même enregistrement"
              : "Enregistrer le graphe DRAFT"}
          </button>
        </div>
      )}
      {pendingSave && !saved && (
        <p className="notice" role="status">
          Enregistrement en cours ou réponse indéterminée. Le serveur peut déjà
          l’avoir conservé. Réessayez exactement ce document pour réconcilier
          son état ; aucune nouvelle version n’est créée automatiquement.
        </p>
      )}
      {saved && (
        <section className="panel" aria-label="Graphe enregistré">
          <h3>Graphe relu depuis le serveur</h3>
          <StatusChip>{saved.state}</StatusChip>
          <p>
            Version {saved.version} · empreinte {saved.content_hash}.
            Organisation, départements et graphe sont enregistrés. Les{" "}
            {variables.length}{" "}
            {variables.length === 1
              ? "variable préparée reste locale"
              : "variables préparées restent locales"}
            .
          </p>
          <div className="actions">
            <Link to={`/organizations/${organization.id}/graphs/${saved.id}`}>
              Consulter le graphe enregistré (les variables locales seront
              perdues)
            </Link>
            {saved.state === "DRAFT" &&
              canPublish(organization.role) &&
              (!publishConfirm ? (
                <button
                  disabled={action.busy}
                  onClick={() => setPublishConfirm(true)}
                >
                  Publier cette version
                </button>
              ) : (
                <div role="group" aria-label="Confirmation de publication">
                  <p>
                    Confirmer la publication de {saved.key} · version{" "}
                    {saved.version} ? Le contenu reste immuable. Aucun calcul ne
                    sera lancé.
                  </p>
                  <button disabled={action.busy} onClick={publish}>
                    Confirmer la publication
                  </button>
                  <button
                    disabled={action.busy}
                    onClick={() => setPublishConfirm(false)}
                  >
                    Annuler la publication
                  </button>
                </div>
              ))}
          </div>
        </section>
      )}
      <nav className="actions" aria-label="Étapes du projet">
        <button disabled={frozen || step === 0} onClick={() => go(step - 1)}>
          Étape précédente
        </button>
        <button
          disabled={frozen || step === 6 || (step >= 1 && !departments.length)}
          onClick={() => go(step + 1)}
        >
          Étape suivante
        </button>
      </nav>
      {action.busy && <p role="status">Opération serveur en cours…</p>}
    </div>
  );
}
