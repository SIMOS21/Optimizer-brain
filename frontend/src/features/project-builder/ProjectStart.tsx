import { useState } from "react";
import { Link } from "react-router-dom";
import type { ApiClient } from "../../api/client";
import type { Organization } from "../../api/types";
import { PageHeader, Skeleton } from "../../shared/design-system";
import { ErrorNotice } from "../../shared/ui";
import { useBuilderAction } from "./useBuilderAction";
import "../../styles/project-builder.css";

export function ProjectStart({
  client,
  organizations,
  onContinue,
  onRefresh,
  error,
}: {
  client: ApiClient;
  organizations: Organization[] | undefined;
  onContinue: (o: Organization) => void;
  onRefresh: () => void;
  error?: string;
}) {
  const [key, setKey] = useState(""),
    [name, setName] = useState(""),
    [existing, setExisting] = useState("");
  const action = useBuilderAction();
  return (
    <div className="project-builder">
      <PageHeader
        eyebrow="UNIVERSAL MODEL BUILDER · ÉTAPE 1 / 7"
        title="Nouveau projet d’optimisation"
      >
        <p>
          Créez votre structure avec des formulaires. Aucun JSON, objectif ou
          calcul n’est requis.
        </p>
      </PageHeader>
      <div className="builder-columns">
        <section className="panel">
          <h2>Continuer dans une organisation existante</h2>
          <p>Ce choix réutilise votre espace et ne crée aucune organisation.</p>
          {error ? (
            <ErrorNotice message={error} />
          ) : !organizations ? (
            <Skeleton label="Chargement des organisations…" />
          ) : (
            <>
              <label>
                Organisation existante
                <select
                  value={existing}
                  onChange={(e) => setExisting(e.target.value)}
                >
                  <option value="">Choisir un espace autorisé</option>
                  {organizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} · {o.role}
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={!existing || action.busy}
                onClick={() => {
                  const o = organizations.find((o) => o.id === existing);
                  if (o) onContinue(o);
                }}
              >
                Continuer dans cet espace
              </button>
            </>
          )}
          <button onClick={onRefresh} disabled={action.busy}>
            Actualiser mes organisations
          </button>
        </section>
        <section className="panel">
          <h2>Créer une nouvelle organisation</h2>
          <p>
            Selon les règles actuelles, un compte authentifié peut créer son
            espace ; le serveur lui attribue ADMIN pour ce nouvel espace
            uniquement.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void action.run(
                (signal) =>
                  client.request(
                    "/organizations",
                    "OrganizationResponse",
                    "POST",
                    { key, name },
                    { signal },
                  ),
                onContinue,
              );
            }}
          >
            <label>
              Identifiant de l’organisation
              <input
                required
                pattern="[A-Za-z][A-Za-z0-9_]*"
                maxLength={100}
                disabled={action.busy}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            </label>
            <label>
              Nom de l’organisation
              <input
                required
                maxLength={500}
                disabled={action.busy}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <p>
              Enregistrer crée immédiatement l’organisation. Revenir en arrière
              ne la supprime pas. En cas de réponse perdue, actualisez votre
              liste avant de réessayer.
            </p>
            <button className="primary" disabled={action.busy}>
              {action.busy
                ? "Enregistrement…"
                : "Enregistrer l’organisation et continuer"}
            </button>
          </form>
          <ErrorNotice message={action.error} />
        </section>
      </div>
      <Link to="/">Retour aux organisations</Link>
    </div>
  );
}
