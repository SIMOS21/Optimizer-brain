import { useState } from "react";
import type { ApiClient } from "../../api/client";
import type {
  NvidiaArtifactExportGrant,
  NvidiaPolicyUpdate,
  Organization,
} from "../../api/types";
import { useLoad } from "../../shared/async";
import { ErrorNotice } from "../../shared/ui";

export function NvidiaGovernance({
  client,
  organization,
}: {
  client: ApiClient;
  organization: Organization;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [artifactType, setArtifactType] = useState<
    NvidiaArtifactExportGrant["artifact_type"]
  >("MODEL");
  const [artifactId, setArtifactId] = useState("");
  const [contentHash, setContentHash] = useState("");
  const [purpose, setPurpose] = useState<
    NvidiaArtifactExportGrant["purpose"]
  >("BOTH");
  const loaded = useLoad(
    () => Promise.all([client.nvidiaPolicy(organization.id), client.nvidiaExports(organization.id)]),
    [client, organization.id, revision],
  );

  if (loaded.loading) return <p role="status">Chargement de la configuration NVIDIA…</p>;
  if (!loaded.data) return <ErrorNotice message={loaded.error} />;
  const [policy, exportsPage] = loaded.data;

  async function save(next: Partial<NvidiaPolicyUpdate>) {
    setBusy(true);
    setError(undefined);
    try {
      await client.updateNvidiaPolicy(organization.id, {
        enabled: next.enabled ?? policy.enabled,
        model: next.model ?? policy.model,
        calls_per_hour: next.calls_per_hour ?? policy.calls_per_hour,
        max_tokens: next.max_tokens ?? policy.max_tokens,
        consent_version: policy.consent_version,
      });
      setRevision((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Configuration refusée.");
    } finally {
      setBusy(false);
    }
  }

  async function grant() {
    setBusy(true);
    setError(undefined);
    try {
      await client.grantNvidiaExport(organization.id, {
        artifact_type: artifactType,
        artifact_id: artifactId,
        content_hash: contentHash,
        purpose,
      });
      setArtifactId("");
      setContentHash("");
      setRevision((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Autorisation refusée.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    setError(undefined);
    try {
      await client.revokeNvidiaExport(organization.id, id);
      setRevision((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Révocation refusée.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <div className="page-heading">
        <span className="eyebrow">ADMINISTRATION NVIDIA</span>
        <h1>Assistant externe de cette organisation</h1>
        <p>
          L’activation ne donne aucun droit d’export. Chaque artefact doit être
          autorisé explicitement, puis le consentement de l’utilisateur reste
          obligatoire pour chaque appel.
        </p>
      </div>
      {organization.role !== "ADMIN" ? (
        <p className="notice">Seul un administrateur peut modifier cette configuration.</p>
      ) : (
        <>
          <ErrorNotice message={error} />
          <section className="panel">
            <h2>Activation</h2>
            <label>
              <input
                type="checkbox"
                checked={policy.enabled}
                disabled={busy}
                onChange={(event) => void save({ enabled: event.target.checked })}
              />
              Autoriser les assistants NVIDIA pour cette organisation
            </label>
            <div className="inline-form">
              <label>
                Appels par heure
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={policy.calls_per_hour}
                  disabled={busy}
                  onChange={(event) =>
                    void save({ calls_per_hour: Number(event.target.value) })
                  }
                />
              </label>
              <label>
                Jetons maximum
                <input
                  type="number"
                  min={64}
                  max={1024}
                  value={policy.max_tokens}
                  disabled={busy}
                  onChange={(event) =>
                    void save({ max_tokens: Number(event.target.value) })
                  }
                />
              </label>
            </div>
            <small>
              Clé API : {policy.has_api_key ? "configurée côté serveur" : "absente"}
              {" · "}Modèle : {policy.model}
            </small>
          </section>
          <section className="panel">
            <h2>Exporter explicitement un artefact</h2>
            <div className="inline-form">
              <label>
                Type
                <select
                  value={artifactType}
                  onChange={(event) =>
                    setArtifactType(
                      event.target.value as NvidiaArtifactExportGrant["artifact_type"],
                    )
                  }
                >
                  <option value="MODEL">Modèle publié</option>
                  <option value="RUN">Résultat vérifié</option>
                  <option value="GRAPH">Graphe publié</option>
                  <option value="DATA_SNAPSHOT">Snapshot de données</option>
                </select>
              </label>
              <label>
                Identifiant exact
                <input value={artifactId} onChange={(event) => setArtifactId(event.target.value)} />
              </label>
              <label>
                Empreinte exacte
                <input
                  value={contentHash}
                  onChange={(event) => setContentHash(event.target.value)}
                  pattern="[a-f0-9]{64}"
                />
              </label>
              <label>
                Assistant autorisé
                <select
                  value={purpose}
                  onChange={(event) =>
                    setPurpose(event.target.value as NvidiaArtifactExportGrant["purpose"])
                  }
                >
                  <option value="BOTH">Explication et formulation</option>
                  <option value="EXPLANATIONS">Explication seulement</option>
                  <option value="FORMULATION">Formulation seulement</option>
                </select>
              </label>
              <button type="button" disabled={busy || !artifactId || !contentHash} onClick={() => void grant()}>
                Autoriser l’export
              </button>
            </div>
          </section>
          <section className="panel">
            <h2>Autorisations enregistrées</h2>
            {!exportsPage.items.length ? (
              <p>Aucun artefact autorisé.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Artefact</th>
                    <th>Usage</th>
                    <th>État</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {exportsPage.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.artifact_type}</strong>
                        <small>{item.artifact_id}</small>
                      </td>
                      <td>{item.purpose}</td>
                      <td>{item.active ? "Actif" : "Révoqué"}</td>
                      <td>
                        {item.active && (
                          <button type="button" disabled={busy} onClick={() => void revoke(item.id)}>
                            Révoquer
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </main>
  );
}
