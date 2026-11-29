import { useRef, useState } from "react";
import { ApiClient, ApiError } from "../../api/client";
import type { Organization, Schemas } from "../../api/types";
import { useLoad } from "../../shared/async";
import { ErrorNotice } from "../../shared/ui";
import { useBuilderAction } from "../project-builder/useBuilderAction";
import "../../styles/data-workspace.css";

type Document = Schemas["WorkspaceSave"]["document"];
type Saved = Schemas["WorkspaceResponse"];

export function PrivateDraftPanel({
  client,
  organization,
  document,
  disabled = false,
  resume,
}: {
  client: ApiClient;
  organization: Organization;
  document: Document;
  disabled?: boolean;
  resume: (value: Saved["document"]) => void;
}) {
  const [key, setKey] = useState(
      () => `workspace_${crypto.randomUUID().replaceAll("-", "")}`,
    ),
    [title, setTitle] = useState("Mon projet en cours"),
    [current, setCurrent] = useState<Saved>(),
    [refresh, setRefresh] = useState(0),
    [offset, setOffset] = useState(0),
    [pending, setPending] = useState<Schemas["WorkspaceSave"]>(),
    [notice, setNotice] = useState("");
  const action = useBuilderAction();
  const gate = useRef(false);
  const loaded = useLoad(
    () => client.workspaces(organization.id, offset),
    [client, organization.id, refresh, offset],
  );
  const rows =
    loaded.data?.items.filter(
      (row) =>
        row.document.kind === document.kind &&
        (document.kind !== "MATH_FORM" ||
          (row.document.kind === "MATH_FORM" &&
            row.document.graph_snapshot_id === document.graph_snapshot_id &&
            row.document.graph_content_hash === document.graph_content_hash)),
    ) ?? [];
  function save() {
    if (gate.current || disabled) return;
    gate.current = true;
    const body = pending ?? {
      key,
      title,
      mutation_id: crypto.randomUUID(),
      expected_revision: current?.revision ?? 0,
      expected_content_hash: current?.content_hash ?? null,
      document,
    };
    setPending(body);
    setNotice("");
    void action.run(
      async (signal) => {
        try {
          return await client.request(
            `/organizations/${organization.id}/workspaces`,
            "WorkspaceResponse",
            "POST",
            body,
            { signal },
          );
        } catch (error) {
          if (
            error instanceof ApiError &&
            [403, 404, 409, 413, 422].includes(error.status)
          )
            setPending(undefined);
          throw error;
        } finally {
          gate.current = false;
        }
      },
      (saved) => {
        if (saved.organization_id !== organization.id || saved.key !== key)
          throw new Error("Brouillon incompatible avec cet espace.");
        setCurrent(saved);
        setPending(undefined);
        setRefresh((r) => r + 1);
        setNotice(
          `Révision ${saved.revision} enregistrée. Cette réponse confirme cette révision ; actualisez pour consulter les plus récentes.`,
        );
      },
    );
  }
  return (
    <section className="panel private-drafts" aria-label="Brouillons privés">
      <h2>Enregistrer et reprendre mon travail</h2>
      <p>
        Privé : vous seul pouvez reprendre ce formulaire, y compris ses champs
        inachevés. Aucun consentement, validation ou publication n’est restauré.
      </p>
      <fieldset disabled={disabled || action.busy || !!pending}>
        <label>
          Nom du brouillon
          <input
            maxLength={500}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
      </fieldset>
      <button
        type="button"
        disabled={disabled || action.busy || !title.trim()}
        onClick={save}
      >
        {pending
          ? "Réessayer le même enregistrement"
          : "Enregistrer mon brouillon privé"}
      </button>
      <button
        type="button"
        disabled={disabled || action.busy || !!pending}
        onClick={() => {
          setKey(`workspace_${crypto.randomUUID().replaceAll("-", "")}`);
          setCurrent(undefined);
          setNotice(
            "Nouvelle identité de brouillon préparée. Enregistrez explicitement le formulaire courant pour créer sa première révision.",
          );
        }}
      >
        Préparer une copie comme nouveau brouillon
      </button>
      {pending && !action.busy && (
        <p role="status">
          Réponse non confirmée : réessayez la même demande avant de reprendre
          un autre brouillon. Les modifications plus récentes restent en
          mémoire.
        </p>
      )}
      <ErrorNotice message={action.error || loaded.error} />
      {notice && <p role="status">{notice}</p>}
      <button type="button" onClick={() => setRefresh((r) => r + 1)}>
        Actualiser mes brouillons
      </button>
      {loaded.loading ? (
        <p role="status">Chargement de vos brouillons…</p>
      ) : !rows.length ? (
        <p>Aucun brouillon de ce constructeur sur cette page.</p>
      ) : (
        <ul>
          {rows.map((row) => (
            <li key={row.id}>
              {row.title} · révision {row.revision}
              <button
                type="button"
                disabled={disabled || action.busy || !!pending}
                onClick={() => {
                  setKey(row.key);
                  setTitle(row.title);
                  setCurrent(row);
                  setNotice(
                    "Formulaire repris. Confirmez à nouveau sa provenance puis validez-le avant toute création de modèle.",
                  );
                  resume(row.document);
                }}
              >
                Reprendre {row.title} (révision {row.revision})
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <button
          type="button"
          disabled={!offset || loaded.loading}
          onClick={() => setOffset((n) => Math.max(0, n - 20))}
        >
          Brouillons précédents
        </button>
        <button
          type="button"
          disabled={loaded.loading || (loaded.data?.items.length ?? 0) < 20}
          onClick={() => setOffset((n) => n + 20)}
        >
          Brouillons suivants
        </button>
      </div>
    </section>
  );
}
