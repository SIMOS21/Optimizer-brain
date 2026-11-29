import { useBufferedState, useBufferedField } from "../workspace/buffer-state";
import type { GraphArtifact, Schemas } from "../../api/types";
import type { VariableDraft } from "../project-builder/draft";
import { TextField } from "../project-builder/BuilderForms";
import { expression, visibleVariables } from "./draft";
import type {
  MathDraft,
  ImportDraft,
  TermDraft,
  RuleDraft,
  UseDraft,
  ObjectiveDraft,
} from "./draft";

type Graph = GraphArtifact["document"]["graph"];
function DepartmentSelect({
  graph,
  value,
  change,
  label = "Département propriétaire",
}: {
  graph: Graph;
  value: string;
  change: (v: string) => void;
  label?: string;
}) {
  return (
    <label>
      {label}
      <select required value={value} onChange={(e) => change(e.target.value)}>
        <option value="">Choisir un département</option>
        {graph.departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function VariableEditor({
  graph,
  initial,
  accept,
  cancel,
}: {
  graph: Graph;
  initial?: VariableDraft;
  accept: (v: VariableDraft) => void;
  cancel: () => void;
}) {
  const [v, set] = useBufferedState<VariableDraft>(
    "variable",
    initial ?? {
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
      aria-label="Variable de décision"
      onSubmit={(e) => {
        e.preventDefault();
        accept(v);
      }}
    >
      <h3>{initial ? "Corriger une variable" : "Définir une variable"}</h3>
      <div className="form-grid">
        <TextField
          label="Identifiant de variable"
          value={v.id}
          identifier
          onChange={(x) => change("id", x)}
        />
        <TextField
          label="Libellé métier de variable"
          value={v.name}
          onChange={(x) => change("name", x)}
        />
        <DepartmentSelect
          graph={graph}
          value={v.department}
          label="Département de la variable"
          change={(x) => change("department", x)}
        />
        <label>
          Domaine de variable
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
            <option value="CONTINUOUS">CONTINUOUS</option>
            <option value="INTEGER">INTEGER</option>
            <option value="BINARY">BINARY</option>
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
        <TextField
          label="Unité de variable"
          value={v.unit}
          onChange={(x) => change("unit", x)}
        />
      </div>
      <p>
        Bornes vides : non bornée. BINARY : domaine [0,1], unité 1. Le libellé
        métier reste une métadonnée locale ; l’identifiant est conservé dans le
        modèle.
      </p>
      <div className="actions">
        <button type="submit">
          {initial
            ? "Appliquer la correction de variable"
            : "Ajouter la variable"}
        </button>
        {initial && (
          <button type="button" onClick={cancel}>
            Annuler la correction
          </button>
        )}
      </div>
    </form>
  );
}

export function ImportEditor({
  graph,
  draft,
  accept,
}: {
  graph: GraphArtifact;
  draft: MathDraft;
  accept: (i: ImportDraft) => void;
}) {
  const [department, setDepartment] = useBufferedField(
      "imported",
      "department",
      "",
    ),
    [kind, setKind] = useBufferedField<ImportDraft["kind"]>(
      "imported",
      "kind",
      "VARIABLE",
    ),
    [id, setId] = useBufferedField("imported", "id", "");
  const variable = draft.variables.find((v) => v.id === id);
  const parameter = graph.document.shared_parameters[id];
  return (
    <form
      aria-label="Import explicite"
      onSubmit={(e) => {
        e.preventDefault();
        if (kind === "VARIABLE" && variable)
          accept({
            department,
            kind,
            id,
            owner: variable.department,
            unit: variable.unit,
            version: draft.version,
          });
        else if (kind === "PARAMETER" && parameter)
          accept({
            department,
            kind,
            id,
            owner: null,
            unit: parameter.unit,
            version: parameter.version,
          });
      }}
    >
      <h3>Importer une référence dans un fragment</h3>
      <div className="form-grid">
        <DepartmentSelect
          graph={graph.document.graph}
          value={department}
          change={setDepartment}
          label="Département importateur"
        />
        <label>
          Type de référence
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as ImportDraft["kind"]);
              setId("");
            }}
          >
            <option value="VARIABLE">Variable d’un autre département</option>
            <option value="PARAMETER">Paramètre du graphe publié</option>
          </select>
        </label>
        <label>
          Référence à importer
          <select required value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">Choisir une référence</option>
            {kind === "VARIABLE"
              ? draft.variables
                  .filter((v) => v.department !== department)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id} · {v.department} · {v.unit}
                    </option>
                  ))
              : Object.entries(graph.document.shared_parameters).map(
                  ([key, p]) => (
                    <option key={key} value={key}>
                      {key} · {p.unit} · v{p.version}
                    </option>
                  ),
                )}
          </select>
        </label>
      </div>
      <p>
        Propriétaire :{" "}
        {kind === "VARIABLE"
          ? (variable?.department ?? "à choisir")
          : "registre partagé"}{" "}
        · unité : {kind === "VARIABLE" ? variable?.unit : parameter?.unit} ·
        version : {kind === "VARIABLE" ? draft.version : parameter?.version}.
        Cet import donne accès à une référence ; il n’accorde aucun droit de
        modifier sa déclaration.
      </p>
      <button
        disabled={
          !department || !id || (kind === "VARIABLE" && !draft.version.trim())
        }
      >
        Ajouter cet import explicite
      </button>
    </form>
  );
}

function TermsEditor({
  variables,
  terms,
  change,
}: {
  variables: VariableDraft[];
  terms: TermDraft[];
  change: (t: TermDraft[]) => void;
}) {
  const edit = (i: number, key: keyof TermDraft, value: string) =>
    change(terms.map((t, n) => (n === i ? { ...t, [key]: value } : t)));
  return (
    <fieldset>
      <legend>Termes saisis explicitement</legend>
      {terms.map((term, i) => (
        <div className="math-term" key={i}>
          <label>
            Variable du terme {i + 1}
            <select
              required
              value={term.variable}
              onChange={(e) => edit(i, "variable", e.target.value)}
            >
              <option value="">Choisir une variable autorisée</option>
              {variables.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id} · {v.unit}
                </option>
              ))}
              {term.variable &&
                !variables.some((v) => v.id === term.variable) && (
                  <option value={term.variable}>
                    {term.variable} · référence à corriger
                  </option>
                )}
            </select>
          </label>
          <TextField
            label={`Coefficient du terme ${i + 1}`}
            value={term.coefficient}
            onChange={(x) => edit(i, "coefficient", x)}
          />
          <TextField
            label={`Unité du coefficient ${i + 1}`}
            value={term.coefficient_unit}
            onChange={(x) => edit(i, "coefficient_unit", x)}
          />
          <button
            type="button"
            aria-label={`Retirer le terme ${i + 1}`}
            onClick={() => change(terms.filter((_, n) => n !== i))}
          >
            Retirer
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          change([
            ...terms,
            { variable: "", coefficient: "", coefficient_unit: "" },
          ])
        }
      >
        Ajouter un terme
      </button>
    </fieldset>
  );
}

type ExpressionProps = {
  graph: GraphArtifact;
  draft: MathDraft;
  cancel: () => void;
} & (
  | { kind: "CONSTRAINT"; initial?: RuleDraft; accept: (r: RuleDraft) => void }
  | { kind: "RESOURCE"; initial?: UseDraft; accept: (r: UseDraft) => void }
  | {
      kind: "OBJECTIVE";
      initial?: ObjectiveDraft;
      accept: (r: ObjectiveDraft) => void;
    }
);
export function ExpressionEditor(props: ExpressionProps) {
  const { graph, draft, initial, kind } = props;
  const buffer =
    kind === "CONSTRAINT"
      ? "constraint"
      : kind === "RESOURCE"
        ? "resource"
        : "objective";
  type ExpressionState = Omit<Schemas["ExpressionBuffer"], "terms"> & {
    terms: TermDraft[];
  };
  const [state, setState] = useBufferedState<ExpressionState>(buffer, {
    id: initial?.id ?? "",
    owner: initial
      ? "department" in initial
        ? initial.department
        : initial.owner_department
      : "",
    unit: initial && "unit" in initial ? initial.unit : "",
    source: initial?.source ?? draft.source,
    version: initial?.version ?? draft.version,
    terms: initial?.terms ?? [
      { variable: "", coefficient: "", coefficient_unit: "" },
    ],
    operator: initial && "operator" in initial ? initial.operator : "<=",
    rhs_kind:
      initial && "rhs" in initial && typeof initial.rhs === "object"
        ? "PARAMETER"
        : "NUMBER",
    rhs:
      initial && "rhs" in initial
        ? typeof initial.rhs === "string"
          ? initial.rhs
          : initial.rhs.parameter
        : "",
    resource: initial && "resource_id" in initial ? initial.resource_id : "",
    sense: initial && "sense" in initial ? initial.sense : "MAX",
  });
  const {
    id,
    owner,
    unit,
    source,
    version,
    terms,
    operator,
    rhs_kind: rhsKind,
    rhs,
    resource,
    sense,
  } = state;
  const field =
    <K extends keyof ExpressionState>(key: K) =>
    (value: ExpressionState[K]) =>
      setState((p) => ({ ...p, [key]: value }));
  const setId = field("id"),
    setOwner = field("owner"),
    setUnit = field("unit"),
    setSource = field("source"),
    setVersion = field("version"),
    setTerms = field("terms"),
    setOperator = field("operator"),
    setRhs = field("rhs"),
    setResource = field("resource"),
    setSense = field("sense");
  function setRhsKind(value: string) {
    if (value === "NUMBER" || value === "PARAMETER") field("rhs_kind")(value);
  }
  const resources = graph.document.graph.resources.filter(
    (r) => r.owner_department === owner || r.shared_with.includes(owner),
  );
  const available =
    kind === "OBJECTIVE" ? draft.variables : visibleVariables(draft, owner);
  const params = draft.imports.filter(
    (i) => i.kind === "PARAMETER" && i.department === owner,
  );
  const title =
    kind === "CONSTRAINT"
      ? "Contrainte HARD"
      : kind === "RESOURCE"
        ? "Consommation de ressource"
        : "Objectif global unique";
  return (
    <form
      aria-label={title}
      onSubmit={(e) => {
        e.preventDefault();
        if (!terms.length) return;
        const common = { id, source, version, terms };
        if (props.kind === "RESOURCE")
          props.accept({ ...common, department: owner, resource_id: resource });
        else if (props.kind === "CONSTRAINT")
          props.accept({
            ...common,
            owner_department: owner,
            unit,
            operator,
            rhs: rhsKind === "PARAMETER" ? { parameter: rhs } : rhs,
          });
        else props.accept({ ...common, owner_department: owner, unit, sense });
      }}
    >
      <h3>{title}</h3>
      <div className="form-grid">
        <TextField
          label="Identifiant de l’expression"
          value={id}
          identifier
          onChange={setId}
        />
        <DepartmentSelect
          graph={graph.document.graph}
          value={owner}
          change={setOwner}
        />
        {kind === "RESOURCE" ? (
          <label>
            Ressource autorisée
            <select
              required
              value={resource}
              onChange={(e) => setResource(e.target.value)}
            >
              <option value="">Choisir une ressource</option>
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.unit} · propriétaire {r.owner_department}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <TextField
            label="Unité de l’expression"
            value={unit}
            onChange={setUnit}
          />
        )}
        <TextField
          label="Source de l’expression"
          value={source}
          onChange={setSource}
        />
        <TextField
          label="Version de l’expression"
          value={version}
          onChange={setVersion}
        />
        {kind === "OBJECTIVE" && (
          <label>
            Sens de l’objectif
            <select
              value={sense}
              onChange={(e) =>
                setSense(e.target.value as ObjectiveDraft["sense"])
              }
            >
              <option value="MAX">MAX</option>
              <option value="MIN">MIN</option>
            </select>
          </label>
        )}
      </div>
      <p>
        {kind === "OBJECTIVE"
          ? "L’objectif global référence les variables déclarées sans modifier leurs fragments propriétaires."
          : "Seules les variables du département ou importées explicitement sont proposées. Aucune consommation n’est déduite des relations du graphe."}
      </p>
      <TermsEditor variables={available} terms={terms} change={setTerms} />
      {kind === "CONSTRAINT" && (
        <div className="form-grid">
          <label>
            Opérateur
            <select
              value={operator}
              onChange={(e) =>
                setOperator(e.target.value as RuleDraft["operator"])
              }
            >
              <option>{"<="}</option>
              <option>{">="}</option>
              <option>==</option>
            </select>
          </label>
          <label>
            Type de borne
            <select
              value={rhsKind}
              onChange={(e) => {
                setRhsKind(e.target.value);
                setRhs("");
              }}
            >
              <option value="NUMBER">Valeur numérique</option>
              <option value="PARAMETER">Paramètre importé</option>
            </select>
          </label>
          {rhsKind === "NUMBER" ? (
            <TextField
              label="Borne de contrainte"
              value={rhs}
              onChange={setRhs}
            />
          ) : (
            <label>
              Paramètre de borne
              <select
                required
                value={rhs}
                onChange={(e) => setRhs(e.target.value)}
              >
                <option value="">Choisir un import explicite</option>
                {params.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id} · {p.unit} · v{p.version}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <p className="math-expression" aria-label="Transcription de la saisie">
        {kind === "OBJECTIVE" ? `${sense} ` : ""}
        {expression(terms)}{" "}
        {kind === "CONSTRAINT"
          ? `${operator} ${rhsKind === "PARAMETER" ? `paramètre(${rhs})` : rhs}`
          : ""}
      </p>
      <p>
        Transcription de saisie uniquement. Les unités et équations seront
        contrôlées et compilées au serveur.
      </p>
      <div className="actions">
        <button disabled={!terms.length} type="submit">
          {kind === "CONSTRAINT"
            ? "Ajouter cette contrainte HARD"
            : kind === "RESOURCE"
              ? "Ajouter cette consommation"
              : "Définir cet objectif"}
        </button>
        {initial && (
          <button type="button" onClick={props.cancel}>
            Annuler la correction
          </button>
        )}
      </div>
    </form>
  );
}
