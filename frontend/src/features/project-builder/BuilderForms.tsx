import { useBufferedState, useBufferedField } from "../workspace/buffer-state";
import type { Department, Schemas } from "../../api/types";
import type { EdgeDraft, ResourceDraft, VariableDraft } from "./draft";

export function TextField({
  label,
  value,
  onChange,
  required = true,
  identifier = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  identifier?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        required={required}
        value={value}
        maxLength={identifier ? 100 : 500}
        pattern={identifier ? "[A-Za-z][A-Za-z0-9_]*" : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
export function DepartmentForm({
  members,
  userId,
  onSave,
}: {
  members: Schemas["MembershipResponse"][];
  userId: string;
  onSave: (key: string, name: string, owner: string) => void;
}) {
  const [key, setKey] = useBufferedField("department", "key", ""),
    [name, setName] = useBufferedField("department", "name", ""),
    [owner, setOwner] = useBufferedField("department", "owner", "");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(key, name, owner);
      }}
    >
      <h3>Enregistrer un département</h3>
      <div className="form-grid">
        <TextField
          label="Identifiant du département"
          value={key}
          onChange={setKey}
          identifier
        />
        <TextField label="Nom du département" value={name} onChange={setName} />
        <label>
          Responsable authentifié disponible
          <select value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">Aucun responsable attribué</option>
            {members
              .filter((m) => m.active && m.role !== "VIEWER")
              .map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.user_id === userId ? "Vous" : `Membre ${m.user_id}`} ·{" "}
                  {m.role}
                </option>
              ))}
          </select>
        </label>
      </div>
      <p>
        Choisir un membre ne change aucun rôle. Le responsable descriptif du
        graphe reste une information séparée.
      </p>
      <button type="submit">Enregistrer ce département</button>
    </form>
  );
}

export function ResourceForm({
  departments,
  initial,
  source,
  onAdd,
  onCancel,
}: {
  departments: Department[];
  initial?: ResourceDraft;
  source: string;
  onAdd: (r: ResourceDraft) => void;
  onCancel: () => void;
}) {
  const [r, set] = useBufferedState<ResourceDraft>(
    "resource",
    initial || {
      id: "",
      name: "",
      owner: "",
      shared: [],
      capacity: "",
      unit: "",
      parameter: "",
      constraint: "",
      source,
      version: "1",
    },
  );
  const change = (field: keyof ResourceDraft, value: string) =>
    set((p) => ({ ...p, [field]: value }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onAdd(r);
      }}
    >
      <h3>
        {initial ? "Corriger la ressource locale" : "Ajouter une ressource"}
      </h3>
      <div className="form-grid">
        <TextField
          label="Identifiant de ressource"
          value={r.id}
          identifier
          onChange={(id) =>
            set((p) => ({
              ...p,
              id,
              parameter:
                !p.parameter || p.parameter === `${p.id}_capacity`
                  ? `${id}_capacity`
                  : p.parameter,
              constraint:
                !p.constraint || p.constraint === `${p.id}_limit`
                  ? `${id}_limit`
                  : p.constraint,
            }))
          }
        />
        <TextField
          label="Nom de ressource"
          value={r.name}
          onChange={(v) => change("name", v)}
        />
        <label>
          Département propriétaire
          <select
            required
            value={r.owner}
            onChange={(e) =>
              set((p) => ({
                ...p,
                owner: e.target.value,
                shared: p.shared.filter((x) => x !== e.target.value),
              }))
            }
          >
            <option value="">Choisir un département</option>
            {departments.map((d) => (
              <option key={d.key} value={d.key}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <div>
          <label>
            Capacité disponible
            <input
              required
              inputMode="decimal"
              maxLength={128}
              value={r.capacity}
              aria-describedby="builder-capacity-help"
              onChange={(e) => change("capacity", e.target.value)}
            />
          </label>
          <small id="builder-capacity-help">
            Décimal exact avec un point ; aucune conversion flottante.
          </small>
        </div>
        <label>
          Unité de capacité
          <input
            required
            list="builder-units"
            value={r.unit}
            maxLength={128}
            onChange={(e) => change("unit", e.target.value)}
          />
        </label>
        <TextField
          label="Paramètre associé"
          value={r.parameter}
          identifier
          onChange={(v) => change("parameter", v)}
        />
        <TextField
          label="Identifiant de liaison mathématique future"
          value={r.constraint}
          identifier
          onChange={(v) => change("constraint", v)}
        />
        <TextField
          label="Version de capacité"
          value={r.version}
          onChange={(v) => change("version", v)}
        />
        <TextField
          label="Provenance de capacité"
          value={r.source}
          onChange={(v) => change("source", v)}
        />
      </div>
      <fieldset>
        <legend>Départements autorisés à utiliser la ressource</legend>
        {departments.map((d) => (
          <label className="builder-check" key={d.key}>
            <input
              type="checkbox"
              disabled={d.key === r.owner}
              checked={d.key === r.owner || r.shared.includes(d.key)}
              onChange={(e) =>
                set((p) => ({
                  ...p,
                  shared: e.target.checked
                    ? [...p.shared, d.key]
                    : p.shared.filter((x) => x !== d.key),
                }))
              }
            />
            {d.name}
          </label>
        ))}
      </fieldset>
      <p>
        Cette déclaration ne crée ni consommation ni équation. La liaison future
        n’est qu’un identifiant réservé, sans coefficient.
      </p>
      <div className="actions">
        <button type="submit">
          {initial
            ? "Appliquer la correction locale"
            : "Ajouter la ressource au brouillon"}
        </button>
        {initial && (
          <button type="button" onClick={onCancel}>
            Annuler la correction
          </button>
        )}
      </div>
    </form>
  );
}

export function RelationForm({
  departments,
  resources,
  onAdd,
}: {
  departments: Department[];
  resources: ResourceDraft[];
  onAdd: (e: EdgeDraft) => void;
}) {
  const [relation, setRelation] = useBufferedState<EdgeDraft>("relation", {
    id: "",
    type: "USES_RESOURCE",
    source_id: "",
    target_id: "",
  });
  const { type, source_id: source, target_id: target } = relation;
  const setType = (type: EdgeDraft["type"]) =>
      setRelation((p) => ({ ...p, type })),
    setSource = (source_id: string) =>
      setRelation((p) => ({ ...p, source_id })),
    setTarget = (target_id: string) =>
      setRelation((p) => ({ ...p, target_id }));
  const targets =
    type === "DEPENDS_ON"
      ? departments
          .filter((d) => d.key !== source)
          .map((d) => ({ id: d.key, name: d.name }))
      : resources.filter(
          (r) => r.owner === source || r.shared.includes(source),
        );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onAdd({
          id: `edge_${crypto.randomUUID().replaceAll("-", "")}`,
          type,
          source_id: source,
          target_id: target,
        });
        setTarget("");
      }}
    >
      <h3>Déclarer une relation</h3>
      <div className="form-grid">
        <label>
          Type de relation
          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value as EdgeDraft["type"]);
              setTarget("");
            }}
          >
            <option value="USES_RESOURCE">
              Utilise la ressource · USES_RESOURCE
            </option>
            <option value="DEPENDS_ON">
              Dépend du département · DEPENDS_ON
            </option>
          </select>
        </label>
        <label>
          Département source
          <select
            required
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setTarget("");
            }}
          >
            <option value="">Choisir</option>
            {departments.map((d) => (
              <option key={d.key} value={d.key}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Cible de la relation
          <select
            required
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">Choisir une cible autorisée</option>
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button type="submit">Ajouter la relation</button>
    </form>
  );
}

export function VariableForm({
  departments,
  initial,
  onAdd,
  onCancel,
}: {
  departments: Department[];
  initial?: VariableDraft;
  onAdd: (v: VariableDraft) => void;
  onCancel: () => void;
}) {
  const [v, set] = useBufferedState<VariableDraft>(
    "variable",
    initial || {
      id: "",
      name: "",
      department: "",
      type: "CONTINUOUS",
      lb: "",
      ub: "",
      unit: "",
    },
  );
  const change = (key: keyof VariableDraft, value: string) =>
    set((p) => ({ ...p, [key]: value }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onAdd(v);
      }}
    >
      <h3>Préparer une variable locale</h3>
      <div className="form-grid">
        <TextField
          label="Identifiant de variable"
          value={v.id}
          identifier
          onChange={(x) => change("id", x)}
        />
        <TextField
          label="Nom explicatif de variable"
          value={v.name}
          onChange={(x) => change("name", x)}
        />
        <label>
          Département de la variable
          <select
            required
            value={v.department}
            onChange={(e) => change("department", e.target.value)}
          >
            <option value="">Choisir</option>
            {departments.map((d) => (
              <option key={d.key} value={d.key}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Type de variable
          <select
            value={v.type}
            onChange={(e) => {
              const type = e.target.value as VariableDraft["type"];
              set((p) => ({
                ...p,
                type,
                ...(type === "BINARY" ? { lb: "0", ub: "1", unit: "1" } : {}),
              }));
            }}
          >
            <option value="CONTINUOUS">Continue · CONTINUOUS</option>
            <option value="INTEGER">Entière · INTEGER</option>
            <option value="BINARY">Binaire · BINARY</option>
          </select>
        </label>
        <TextField
          label="Borne inférieure"
          value={v.lb}
          required={false}
          onChange={(x) => change("lb", x)}
        />
        <TextField
          label="Borne supérieure"
          value={v.ub}
          required={false}
          onChange={(x) => change("ub", x)}
        />
        <label>
          Unité de variable
          <input
            required
            list="builder-units"
            value={v.unit}
            maxLength={128}
            onChange={(e) => change("unit", e.target.value)}
          />
        </label>
      </div>
      <p>
        Une borne vide signifie non bornée. BINARY signifie sans dimension et
        bornée dans [0,1]. Aucun objectif n’est généré.
      </p>
      <div className="actions">
        <button type="submit">
          {initial
            ? "Corriger la variable locale"
            : "Ajouter la variable locale"}
        </button>
        {initial && (
          <button type="button" onClick={onCancel}>
            Annuler la correction
          </button>
        )}
      </div>
    </form>
  );
}
