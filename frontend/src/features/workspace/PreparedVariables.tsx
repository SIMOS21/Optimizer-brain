import { useState } from "react";
import type { ApiClient } from "../../api/client";
import type { GraphArtifact, Organization } from "../../api/types";
import { useLoad } from "../../shared/async";
import { ErrorNotice } from "../../shared/ui";
import type { VariableDraft } from "../project-builder/draft";
import { variableForm } from "./normalize";

export function PreparedVariables({
  client,
  organization,
  graph,
  accept,
  disabled,
}: {
  client: ApiClient;
  organization: Organization;
  graph: GraphArtifact;
  accept: (variables: VariableDraft[]) => void;
  disabled: boolean;
}) {
  const [selection, setSelection] = useState(""),
    [error, setError] = useState<string>();
  const loaded = useLoad(
    () =>
      Promise.all([
        client.dataForGraph(organization.id, graph.id),
        client.workspaces(organization.id),
      ]),
    [client, organization.id, graph.id, graph.content_hash],
  );
  const data = loaded.data?.[0].items ?? [],
    forms =
      loaded.data?.[1].items.filter(
        (s) =>
          s.document.kind === "STRUCTURE_FORM" &&
          (s.document.variables?.length ?? 0) > 0,
      ) ?? [];
  function copy() {
    setError(undefined);
    const snapshot = data.find((s) => s.id === selection),
      form = forms.find((s) => s.id === selection);
    if (form?.document.kind === "STRUCTURE_FORM") {
      accept((form.document.variables ?? []).map(variableForm));
      return;
    }
    if (!snapshot) return;
    const variables: VariableDraft[] = [];
    for (const entry of snapshot.document.entries) {
      if (entry.kind !== "VARIABLE") continue;
      const v = entry.variable;
      if (
        (v.lb !== null && typeof v.lb === "object") ||
        (v.ub !== null && typeof v.ub === "object")
      ) {
        setError(
          "Une borne importée contient une référence non prise en charge par ce formulaire.",
        );
        return;
      }
      variables.push({
        id: v.id,
        name: entry.name,
        department: v.department,
        type: v.type,
        unit: v.unit,
        lb: v.lb ?? "",
        ub: v.ub ?? "",
      });
    }
    accept(variables);
  }
  return (
    <details className="panel compact">
      <summary>Reprendre des variables préparées</summary>
      <p>
        Copie explicite dans le formulaire. Aucun coefficient, objectif,
        consentement ou droit n’est ajouté. Les variables des snapshots liés
        doivent être déclarées exactement pour compiler.
      </p>
      <ErrorNotice message={loaded.error || error} />
      {loaded.loading ? (
        <p role="status">Chargement des préparations…</p>
      ) : (
        <>
          <label>
            Source de variables préparées
            <select
              disabled={disabled}
              value={selection}
              onChange={(e) => setSelection(e.target.value)}
            >
              <option value="">Choisir une préparation</option>
              {data
                .filter((s) => s.document.mapping.kind === "VARIABLE")
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    Snapshot {s.key} · v{s.version}
                  </option>
                ))}
              {forms.map((s) => (
                <option key={s.id} value={s.id}>
                  Brouillon privé {s.title} · révision {s.revision}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={disabled || !selection}
            onClick={copy}
          >
            Copier ces variables dans le formulaire
          </button>
          {!data.length && !forms.length && (
            <p>
              Aucune préparation trouvée. Les brouillons privés sont lus sur
              leur première page (20) ; reprenez les plus anciens dans leur
              constructeur.
            </p>
          )}
        </>
      )}
    </details>
  );
}
