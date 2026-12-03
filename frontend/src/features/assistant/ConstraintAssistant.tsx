import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { ApiClient } from "../../api/client";
import type {
  Artifact,
  Organization,
  FormulationPreview,
  FormulationResult,
} from "../../api/types";
import { useLoad } from "../../shared/async";
import { PageHeader, Skeleton } from "../../shared/design-system";
import { ErrorNotice, JsonView } from "../../shared/ui";
import { usePresentation } from "../../shared/presentation/context";
import "../../styles/constraint-assistant.css";

type Props = { client: ApiClient; organization: Organization };
type Turn = {
  id: number;
  text: string;
  question: string;
  result?: FormulationResult;
  rejected?: boolean;
};
const unavailable = {
  READY: "Envoi autorisé pour ce modèle public ou synthétique.",
  DISABLED:
    "NVIDIA est désactivé. La prévisualisation locale reste disponible.",
  NOT_AUTHORIZED: "Ce modèle n’est pas autorisé pour un envoi externe.",
  MISSING_API_KEY: "Clé NVIDIA absente du serveur.",
};

export function ConstraintAssistant(props: Props) {
  return <AssistantWorkspace key={props.organization.id} {...props} />;
}
function AssistantWorkspace({ client, organization }: Props) {
  const [model, setModel] = useState("");
  const [revision, setRevision] = useState(0);
  const loaded = useLoad(
    () => client.artifacts(organization.id, "model-versions"),
    [client, organization.id, revision],
  );
  const models =
    loaded.data?.filter(
      (m) => m.organization_id === organization.id && m.state === "PUBLISHED",
    ) || [];
  const selected = models.find((m) => m.id === model);
  return (
    <div className="constraint-assistant">
      <PageHeader
        eyebrow="FORMULATION · PROPOSITIONS NON APPROUVÉES"
        title="Assistant de formulation"
      >
        <p>
          Décrivez en français une nouvelle règle HARD. Le serveur vérifie les
          références et les unités ; aucune modification, publication ou
          résolution automatique.
        </p>
      </PageHeader>
      <p className="notice">
        Proposition → validation → accord des propriétaires → DRAFT →
        publication ultérieure. La proposition ne lance aucun solveur et le
        DRAFT ne devient publié qu’après une publication séparée.
      </p>
      {loaded.loading ? (
        <Skeleton label="Chargement des modèles publiés…" />
      ) : loaded.error ? (
        <>
          <ErrorNotice message={loaded.error} />
          <button onClick={() => setRevision((n) => n + 1)}>
            Réessayer les modèles
          </button>
        </>
      ) : (
        <label>
          Modèle publié de référence
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="">Choisir une version publiée</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.key} · version {m.version}
              </option>
            ))}
          </select>
        </label>
      )}
      {!loaded.loading && !models.length && (
        <p>Aucun modèle publié disponible dans cette organisation.</p>
      )}
      {selected && (
        <ChatSession
          key={`${organization.id}:${selected.id}:${selected.content_hash}`}
          client={client}
          organization={organization}
          model={selected}
        />
      )}
    </div>
  );
}

function ChatSession({
  client,
  organization,
  model,
}: {
  client: ApiClient;
  organization: Organization;
  model: Artifact;
}) {
  const { mode } = usePresentation();
  const [message, setMessage] = useState("");
  const [intent, setIntent] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [preview, setPreview] = useState<FormulationPreview>();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<"PREVIEW" | "NVIDIA" | null>(null);
  const [error, setError] = useState<string>();
  const ticket = useRef(0),
    gate = useRef(false),
    serial = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(
    () => () => {
      ticket.current++;
      controller.current?.abort();
    },
    [client],
  );
  function begin(phase: "PREVIEW" | "NVIDIA") {
    if (gate.current) return null;
    gate.current = true;
    setBusy(phase);
    setError(undefined);
    controller.current = new AbortController();
    return { id: ++ticket.current, signal: controller.current.signal };
  }
  function finish(id: number) {
    if (id === ticket.current) {
      gate.current = false;
      setBusy(null);
    }
  }
  function failed(reason: unknown, id: number) {
    if (
      id === ticket.current &&
      !(reason instanceof DOMException && reason.name === "AbortError")
    )
      setError(reason instanceof Error ? reason.message : "Demande refusée.");
  }
  async function prepare() {
    if (!message.trim()) return;
    const request = begin("PREVIEW");
    if (!request) return;
    const question = intent ? `${intent}\nPrécision : ${message}` : message;
    setConsent(false);
    setPreview(undefined);
    try {
      const data = await client.formulationPreview(
        organization.id,
        {
          model_version_id: model.id,
          expected_content_hash: model.content_hash,
          message: question,
        },
        request.signal,
      );
      if (request.id !== ticket.current) return;
      setPreview(data);
      if (data.clarifications.length) {
        const turn = {
          id: ++serial.current,
          text: question,
          question: data.clarifications.join(" "),
        };
        setTurns((t) => [...t, turn].slice(-20));
        setIntent(question);
        setMessage("");
      }
    } catch (reason) {
      failed(reason, request.id);
    } finally {
      finish(request.id);
    }
  }
  async function generate() {
    if (!preview || !consent || !preview.enabled) return;
    const request = begin("NVIDIA");
    if (!request) return;
    try {
      const result = await client.formulate(
        organization.id,
        preview,
        request.signal,
      );
      if (request.id !== ticket.current) return;
      const question =
        result.status === "CLARIFICATION_REQUIRED"
          ? result.clarifications.join(" ")
          : result.status === "REJECTED"
            ? result.checks.map((c) => c.message).join(" ")
            : "Proposition non approuvée, contrôlée par le serveur.";
      const turn = {
        id: ++serial.current,
        text: preview.source.message,
        question,
        result,
      };
      setTurns((t) => [...t, turn].slice(-20));
      setIntent(
        result.status === "CLARIFICATION_REQUIRED"
          ? preview.source.message
          : "",
      );
      setMessage("");
      setPreview(undefined);
      setConsent(false);
    } catch (reason) {
      failed(reason, request.id);
    } finally {
      finish(request.id);
    }
  }
  function correct(turn: Turn) {
    setMessage(turn.text);
    setIntent("");
    setPreview(undefined);
    setConsent(false);
    input.current?.focus();
  }
  return (
    <>
      <p>
        <Link to={`/organizations/${organization.id}/models/${model.id}`}>
          Consulter le modèle source
        </Link>{" "}
        · Votre rôle : {organization.role} · Aucun droit supplémentaire dans cet
        assistant.
      </p>
      <div className="formulation-layout">
        <section
          className="panel formulation-chat"
          aria-label="Conversation de formulation"
        >
          <h2>Conversation de la session</h2>
          <p>
            Les messages restent en mémoire pour cette organisation et ce
            modèle. Aucun historique complet ni prompt brut n’est enregistré
            côté serveur.
          </p>
          <div aria-live="polite" aria-relevant="additions text">
            {!turns.length && (
              <p>
                Commencez par une demande, par exemple : « La variable choisie
                ne doit pas dépasser une borne exacte, avec son unité. »
              </p>
            )}
            {turns.map((turn) => (
              <article key={turn.id} className="formulation-turn">
                <h3>Vous</h3>
                <p className="formulation-user">{turn.text}</p>
                <h3>
                  Assistant ·{" "}
                  {turn.result ? "réponse contrôlée" : "clarification locale"}
                </h3>
                <p>{turn.question}</p>
                {turn.result && (
                  <ProposalCard
                    result={turn.result}
                    rejected={!!turn.rejected}
                    expert={mode === "expert"}
                    client={client}
                    organization={organization}
                  />
                )}
                {turn.result?.proposal && (
                  <div className="formulation-actions">
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => correct(turn)}
                    >
                      Corriger
                    </button>
                    <button
                      type="button"
                      disabled={!!busy || turn.rejected}
                      onClick={() =>
                        setTurns((t) =>
                          t.map((row) =>
                            row.id === turn.id
                              ? { ...row, rejected: true }
                              : row,
                          ),
                        )
                      }
                    >
                      Rejeter
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void prepare();
            }}
          >
            {intent && (
              <p className="notice">
                Précision pour la demande en cours. Le texte combiné sera
                visible avant tout envoi externe.
              </p>
            )}
            <label>
              Votre demande en français
              <textarea
                ref={input}
                maxLength={1200}
                value={message}
                disabled={!!busy}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setPreview(undefined);
                  setConsent(false);
                }}
                placeholder="Décrivez une seule borne ou une capacité publiée, avec une valeur et une unité explicites."
              />
            </label>
            <div className="formulation-actions">
              <button type="submit" disabled={!!busy || !message.trim()}>
                {busy === "PREVIEW"
                  ? "Préparation locale…"
                  : "Prévisualiser la demande"}
              </button>
              <button
                type="button"
                disabled={!!busy}
                onClick={() => {
                  setIntent("");
                  setMessage("");
                  setPreview(undefined);
                  setConsent(false);
                  input.current?.focus();
                }}
              >
                Nouvelle demande
              </button>
            </div>
          </form>
          <ErrorNotice message={error} />
        </section>
        <aside
          className="panel formulation-preview"
          aria-label="Prévisualisation de formulation"
        >
          <h2>Avant tout envoi à NVIDIA</h2>
          {!preview ? (
            <p>
              La préparation locale contrôle le modèle, le texte et les
              références. Elle ne contacte pas NVIDIA et ne lance aucun solveur.
            </p>
          ) : (
            <>
              <p role="status">{unavailable[preview.availability]}</p>
              <p>{preview.disclosure}</p>
              <details>
                <summary>
                  Catalogue autorisé et données sortantes exactes
                </summary>
                <pre>{preview.outbound_json}</pre>
              </details>
              <p>
                Version source : {preview.model_version} ·{" "}
                {preview.catalog.length} cibles. Les nombres restent des chaînes
                décimales exactes.
              </p>
              {preview.clarifications.length > 0 ? (
                <ul>
                  {preview.clarifications.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ul>
              ) : (
                <>
                  <label className="formulation-consent">
                    <input
                      type="checkbox"
                      disabled={!preview.enabled || !!busy}
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                    />
                    Je confirme que ce texte est public ou synthétique et
                    j’autorise cet envoi exact à NVIDIA.
                  </label>
                  <button
                    type="button"
                    disabled={!preview.enabled || !consent || !!busy}
                    onClick={() => void generate()}
                  >
                    {busy === "NVIDIA"
                      ? "NVIDIA répond…"
                      : "Envoyer cette demande à NVIDIA"}
                  </button>
                </>
              )}
              {mode === "expert" && (
                <JsonView
                  title="Contexte contrôlé · détails expert"
                  value={{
                    schema: preview.schema_version,
                    model: preview.provider_model,
                    context_hash: preview.context_hash,
                    catalog: preview.catalog,
                  }}
                />
              )}
            </>
          )}
        </aside>
      </div>
    </>
  );
}

function ProposalCard({
  result,
  rejected,
  expert,
  client,
  organization,
}: {
  result: FormulationResult;
  rejected: boolean;
  expert: boolean;
  client: ApiClient;
  organization: Organization;
}) {
  const [ownerApproved, setOwnerApproved] = useState(false);
  const [draftId, setDraftId] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [actionBusy, setActionBusy] = useState(false);
  async function approveOwner() {
    if (!result.proposal) return;
    setActionBusy(true);
    setActionError(undefined);
    try {
      await client.formulationApproveDraft(organization.id, {
        proposal: result.proposal,
      });
      setOwnerApproved(true);
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Accord refusé.");
    } finally {
      setActionBusy(false);
    }
  }
  async function createDraft() {
    if (!ownerApproved || !result.proposal) return;
    setActionBusy(true);
    setActionError(undefined);
    try {
      const created = await client.formulationCreateDraft(organization.id, {
        proposal: result.proposal,
      });
      setDraftId(created.model_version_id);
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Création du DRAFT refusée.");
    } finally {
      setActionBusy(false);
    }
  }
  return (
    <section
      className="formulation-proposal"
      aria-label="Proposition non approuvée"
    >
      <h4>
        {rejected
          ? "Proposition rejetée localement"
          : result.status === "PROPOSAL"
            ? "Proposition en lecture seule"
            : result.status === "REJECTED"
              ? "Proposition refusée"
              : "Informations manquantes"}
      </h4>
      {result.expression && (
        <p className="formulation-expression" data-testid="proposal-expression">
          {result.expression}
        </p>
      )}
      {result.proposal && (
        <p>
          HARD · propriétaire : {result.proposal.owner_department} · unité :{" "}
          {result.proposal.constraint.unit} · approbation : non acquise.
        </p>
      )}
      {result.proposal && (
        <>
          <p>
            Référence : version {result.proposal.model_version} · snapshot{" "}
            {result.proposal.data_snapshot_id}. Les valeurs ci-dessous
            proviennent du serveur.
          </p>
          {result.proposal.parameters.length > 0 && (
            <ul>
              {result.proposal.parameters.map((p) => (
                <li key={p.identifier}>
                  {p.identifier} : {p.value} [{p.unit}] · source {p.source} ·
                  version {p.version}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {result.before && (
        <JsonView
          title="Règle de capacité existante — inchangée"
          value={result.before}
        />
      )}
      <ul>
        {result.checks.map((c) => (
          <li key={c.code}>
            {c.passed ? "Contrôlé" : "Refusé"} · {c.message}
          </li>
        ))}
      </ul>
      <p>
        Analyse statique :{" "}
        {result.static_conclusion === "CONTRADICTION_PROVEN"
          ? "Contradiction exacte démontrée dans l’hypothèse non approuvée"
          : result.static_conclusion === "NO_CONCLUSION"
            ? "Aucune conclusion de faisabilité"
            : "Non effectuée"}
        .
      </p>
      {result.findings.map((f, i) => (
        <p key={`${f.code}:${i}`}>
          {f.code} · {f.message}
        </p>
      ))}
      <p>
        Impact inconnu : aucune résolution exécutée. Aucun DRAFT ni publication
        créé.
      </p>
      <ul>
        {result.warnings?.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      {result.proposal?.operation === "ADD_HARD_BOUND" && !rejected && (
        <section aria-label="Workflow humain de création du DRAFT">
          <h4>Workflow humain séparé</h4>
          <ErrorNotice message={actionError} />
          {!ownerApproved && (
            <button
              type="button"
              disabled={actionBusy || !["ADMIN", "BUILDER"].includes(organization.role)}
              onClick={() => void approveOwner()}
            >
              Accorder cette proposition (propriétaire)
            </button>
          )}
          {ownerApproved && !draftId && (
            <button
              type="button"
              disabled={actionBusy || organization.role !== "APPROVER"}
              onClick={() => void createDraft()}
            >
              Créer uniquement le modèle DRAFT
            </button>
          )}
          {draftId && (
            <p>
              DRAFT créé :{" "}
              <Link to={`/organizations/${organization.id}/models/${draftId}`}>
                ouvrir la version DRAFT
              </Link>
              . Aucun modèle publié ni calcul lancé.
            </p>
          )}
        </section>
      )}
      {expert && (
        <JsonView title="Proposition et provenance contrôlées" value={result} />
      )}
    </section>
  );
}
