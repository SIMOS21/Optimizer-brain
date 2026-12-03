import type {
  Schemas,
  Page,
  Organization,
  Artifact,
  Department,
  GraphArtifact,
  ModelArtifact,
  RunArtifact,
  OptimizationJob,
  SolveSettings,
  Scenario,
  ScenarioCreate,
  ChangePolicy,
  PolicyCreate,
  ControlledProposal,
  ControlledCommit,
  ScenarioComparison,
  ExplanationSelection,
  ExplanationPreview,
  ExplanationResponse,
  FormulationInput,
  FormulationPreview,
  FormulationResult,
  NvidiaPolicy,
  NvidiaPolicyUpdate,
  NvidiaArtifactExport,
  NvidiaArtifactExportGrant,
  SensitivityStudy,
  SensitivityStudyCreate,
  EpsilonExploreRequest,
  EpsilonExploreResponse,
  DraftApprovalRequest,
  DraftApprovalResponse,
  DraftCreationResponse,
  TemplateCatalogResponse,
  TemplateDuplicateResponse,
} from "./types";
import { decode, parsePrecise } from "./validation";
import { canonical } from "./validation";
import type { GraphDocument, PreparedVariable } from "./types";

const messages: Record<number, string> = {
  401: "Session expirée ou identifiants invalides. Reconnectez-vous.",
  403: "Votre rôle actuel ne permet pas cette action.",
  404: "Ressource absente ou inaccessible dans cette organisation.",
  409: "Conflit de version ou de demande idempotente. Consultez l’état enregistré avant de réessayer ; aucun écrasement.",
  413: "Document trop volumineux (limite serveur : 10 MiB).",
  422: "Document invalide : contrôlez références, unités, versions et champs obligatoires.",
};
export class ApiError extends Error {
  constructor(
    readonly status: number,
    code?: string,
  ) {
    super(
      (code && changeMessages[code]) ||
        messages[status] ||
        "Le service est indisponible. Réessayez.",
    );
  }
}
const changeMessages: Record<string, string> = {
  WORKSPACE_STALE_REVISION:
    "Ce brouillon a une nouvelle révision. Actualisez et reprenez-la avant d’enregistrer ; aucune saisie n’a été écrasée.",
  WORKSPACE_MUTATION_REUSED:
    "Cette identité d’enregistrement correspond à un autre contenu. Reprenez la version serveur.",
  WORKSPACE_SIZE_LIMIT:
    "Le brouillon dépasse 256 KiB. Réduisez le nombre de lignes ou la longueur des libellés.",
  WORKSPACE_STORAGE_LIMIT:
    "La limite de conservation des brouillons de ce compte est atteinte (10 MiB par organisation).",
  WORKSPACE_REVISION_LIMIT:
    "Ce brouillon a atteint 256 révisions. Créez un nouveau brouillon avec un autre identifiant.",
  DATA_PUBLISHED_MODEL_CHANGE_USE_POLICY:
    "Cette donnée est utilisée par un modèle publié. Proposez sa modification dans Scenario Lab avec une politique autorisée.",
  DATA_CONTROLLED_SCENARIO_USE_POLICY:
    "Cette structure appartient à un scénario gouverné. Utilisez sa politique de modification.",
  DATA_VARIABLE_DECLARATION_MISMATCH:
    "Les variables du modèle ne correspondent pas exactement aux variables du snapshot lié. Copiez ces préparations puis contrôlez leurs déclarations.",
  DATA_PREVIEW_CHANGED:
    "Le contenu, les droits ou la provenance ne correspondent plus à la prévisualisation. Validez à nouveau avant de confirmer.",
  DATA_VERSION_CONFLICT:
    "Cette version de données existe avec un autre contenu ou auteur. Choisissez une nouvelle version.",
  DATA_OVERLAPPING_ENTRIES:
    "Plusieurs snapshots déclarent le même identifiant. Sélectionnez un seul jeu par variable ou paramètre.",
  DATA_SNAPSHOT_SIZE_LIMIT:
    "Les données normalisées dépassent 1 MiB. Réduisez la taille du fichier ou des métadonnées.",
  DATA_STORAGE_LIMIT:
    "La limite du catalogue de cette organisation est atteinte (100 MiB).",
  CSV_UTF8_REQUIRED: "Le fichier doit utiliser l’encodage UTF-8.",
  CSV_SIZE_LIMIT: "Le fichier CSV dépasse 2 MiB.",
  CSV_HEADER_INVALID:
    "Les en-têtes doivent être uniques, non vides et sans espaces en début ou en fin.",
  CSV_ROW_LIMIT: "Le fichier contient trop de lignes pour ce type d’import.",
  CSV_COLUMN_UNKNOWN: "Le mapping référence une colonne absente du fichier.",
  UMB_MODEL_INVALID_BOUNDS:
    "La borne inférieure d’une variable dépasse sa borne supérieure.",
  UMB_MODEL_INVALID_DOMAIN:
    "Vérifiez les bornes entières des variables discrètes et le domaine binaire [0,1] sans dimension.",
  UMB_MODEL_UNKNOWN_PARAMETER:
    "Un paramètre référencé est absent du modèle ou du registre publié.",
  UMB_MODEL_UNIT_MISMATCH:
    "Les dimensions des termes, coefficients et bornes ne sont pas compatibles.",
  UMB_MODEL_OWNERSHIP:
    "Le département propriétaire déclaré ne correspond pas à la déclaration d’origine.",
  UMB_MODEL_VARIABLE_COLLISION:
    "Une variable ne peut être déclarée qu’une seule fois dans les fragments.",
  UMB_MODEL_UNDECLARED_REFERENCE:
    "Ajoutez un import explicite de la variable ou du paramètre dans le fragment concerné.",
  UMB_MODEL_UNKNOWN_VARIABLE: "Une expression référence une variable inconnue.",
  UMB_MODEL_UNKNOWN_REFERENCE:
    "Une expression référence un identifiant inconnu.",
  UMB_MODEL_DUPLICATE_ID:
    "Des identifiants sont dupliqués. Chaque déclaration doit être unique.",
  UMB_MODEL_UNAPPROVED:
    "Confirmez les déclarations de provenance avant la compilation.",
  UMB_MODEL_VERSION_CONFLICT:
    "Une version de déclaration ou d’import ne correspond plus à sa référence. Corrigez l’import explicitement.",
  UMB_MODEL_RESOURCE_SCOPE:
    "Ce département n’est pas autorisé par le périmètre publié de la ressource.",
  UMB_UNIT_INVALID:
    "Unité refusée par le Brain. Utilisez une unité reconnue (unit, hour, EUR, kg…) ou un produit/quotient compatible.",
  UMB_GRAPH_INVALID:
    "Structure refusée : vérifiez les identifiants, départements enregistrés, périmètres de partage, capacités et provenance confirmée.",
  UMB_VARIABLE_BOUNDS:
    "La borne inférieure doit être inférieure ou égale à la borne supérieure.",
  UMB_INTEGER_BOUNDS:
    "Une variable entière ou binaire exige des bornes entières.",
  UMB_BINARY_DOMAIN:
    "Une variable binaire utilise l’unité 1 et des bornes dans [0,1].",
  UMB_VARIABLE_REFERENCE:
    "Chaque variable doit avoir un identifiant unique et un département présent dans le graphe.",
  UMB_SCALAR_BOUNDS_ONLY:
    "UMB-1 prépare uniquement des variables non indexées à bornes numériques explicites.",
  FORMULATION_INPUT_FORBIDDEN:
    "Le texte contient une donnée sensible ou une instruction interdite. Ne transmettez aucun secret, SQL ou ordre de publication.",
  FORMULATION_INPUT_TOO_COMPLEX:
    "La demande dépasse le périmètre de cette tranche. Décrivez une seule borne ou capacité.",
  FORMULATION_PUBLISHED_MODEL_REQUIRED:
    "Sélectionnez une version publiée pour formuler une proposition.",
  FORMULATION_SOURCE_CHANGED:
    "La version ou l’empreinte du modèle a changé. Rechargez la référence.",
  FORMULATION_CONTEXT_CHANGED:
    "Les droits ou propriétaires ont changé. Préparez à nouveau la demande et son consentement.",
  FORMULATION_CATALOG_TOO_LARGE:
    "Le catalogue dépasse la taille autorisée pour cette tranche.",
  LLM_DISABLED: "L’assistant est désactivé. Les calculs restent disponibles.",
  LLM_MISSING_API_KEY: "La clé NVIDIA n’est pas configurée sur le serveur.",
  LLM_NOT_AUTHORIZED:
    "Cet espace ou ce modèle n’est pas autorisé à transmettre des données à NVIDIA.",
  LLM_CONTEXT_CHANGED:
    "Le contexte a changé. Consultez de nouveau la prévisualisation.",
  LLM_QUOTA_EXCEEDED:
    "Le quota d’explications de cette organisation est atteint.",
  LLM_BUSY: "La passerelle est occupée. Réessayez ultérieurement.",
  LLM_RATE_LIMIT: "NVIDIA limite les requêtes. Réessayez ultérieurement.",
  LLM_TIMEOUT:
    "NVIDIA n’a pas répondu dans le délai prévu. Aucun calcul n’a été relancé.",
  LLM_UNAVAILABLE: "NVIDIA est indisponible. Aucun calcul n’a été relancé.",
  LLM_INVALID_RESPONSE:
    "La réponse NVIDIA a été refusée : elle ne respecte pas les faits autorisés.",
  LLM_CONTEXT_TOO_LARGE:
    "Le contexte dépasse les limites de cette première tranche.",
  LLM_INVALID_ARTIFACT:
    "L’intégrité des artefacts historiques n’a pas pu être établie. Aucune explication n’est envoyée.",
  COMPARISON_INTEGRITY_CONFLICT:
    "L’intégrité ou la reconstruction des résultats historiques n’a pas pu être établie. Aucun écart n’est présenté.",
  UNIT_CHANGE_FORBIDDEN: "Le changement d’unité est interdit.",
  CHANGE_NOT_DELEGATED:
    "Cette règle ne vous délègue pas le droit de modifier la valeur.",
  CHANGE_OUT_OF_RANGE:
    "La valeur proposée dépasse les bornes autorisées par la politique.",
  INTEGER_REQUIRED: "Cette politique exige une valeur entière.",
  RULE_NOT_ALLOWED: "La modification ne figure pas dans la politique publiée.",
  POLICY_NOT_PUBLISHED:
    "La politique doit être publiée avant toute modification.",
  POLICY_AUTHORITY_REVOKED:
    "La politique n’est plus utilisable : une autorité ou une approbation est révoquée.",
  PREVIEW_CHANGED:
    "La prévisualisation a changé ; faites-la valider à nouveau.",
};
export class ApiClient {
  private token: string | null = null;
  private controllers = new Set<AbortController>();
  constructor(private onExpired: () => void = () => undefined) {}
  clear() {
    this.token = null;
    this.abort();
  }
  abort() {
    this.controllers.forEach((controller) => controller.abort());
    this.controllers.clear();
  }
  async request<K extends keyof Schemas>(
    path: string,
    schema: K,
    method = "GET",
    body?: unknown,
    options: { headers?: Record<string, string>; signal?: AbortSignal } = {},
  ): Promise<Schemas[K]> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) controller.abort();
    this.controllers.add(controller);
    try {
      controller.signal.throwIfAborted();
      const response = await fetch(`/api/v1${path}`, {
        method,
        credentials: "omit",
        cache: "no-store",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          ...options.headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      controller.signal.throwIfAborted();
      if (!response.ok) {
        let code: string | undefined;
        if (
          [403, 409, 413, 422, 429, 502, 503, 504].includes(response.status)
        ) {
          // Only closed public codes are displayed. Never echo arbitrary server text.
          const detail = (await response.json().catch(() => null)) as {
            detail?: { code?: unknown };
          } | null;
          const detailValue: unknown = detail?.detail;
          if (
            typeof detailValue === "string" &&
            Object.hasOwn(changeMessages, detailValue)
          )
            code = detailValue;
          controller.signal.throwIfAborted();
          if (
            typeof detail?.detail?.code === "string" &&
            Object.hasOwn(changeMessages, detail.detail.code)
          )
            code = detail.detail.code;
          if (
            (path.endsWith("/project-builder/validate") ||
              path.endsWith("/model-builder/preview")) &&
            Array.isArray(detail?.detail) &&
            detail.detail.some(
              (e: unknown) =>
                typeof e === "object" &&
                e !== null &&
                "loc" in e &&
                Array.isArray(e.loc) &&
                ["unit", "coefficient_unit"].includes(String(e.loc.at(-1))),
            )
          )
            code = "UMB_UNIT_INVALID";
        }
        if (response.status === 401 && this.token) {
          this.clear();
          this.onExpired();
        }
        throw new ApiError(response.status, code);
      }
      const value = parsePrecise(await response.text());
      controller.signal.throwIfAborted();
      return decode(schema, value);
    } catch (error) {
      if (controller.signal.aborted)
        throw new DOMException("Aborted", "AbortError");
      if (
        error instanceof ApiError ||
        (error instanceof DOMException && error.name === "AbortError")
      )
        throw error;
      // Do not echo server bodies, URLs, credentials or transport exceptions.
      // eslint-disable-next-line preserve-caught-error -- Do not attach potentially private transport details.
      throw new Error(
        "Réponse indisponible ou incompatible avec le contrat API.",
      );
    } finally {
      options.signal?.removeEventListener("abort", abort);
      this.controllers.delete(controller);
    }
  }
  async login(username: string, password: string) {
    this.clear();
    const result = await this.request("/auth/login", "TokenResponse", "POST", {
      username,
      password,
    });
    this.token = result.access_token;
    return this.request("/auth/me", "UserResponse");
  }
  workspaces(organizationId: string, offset = 0) {
    return this.request(
      `/organizations/${organizationId}/workspaces?limit=20&offset=${offset}`,
      "Page_WorkspaceResponse_",
    );
  }
  dataForGraph(organizationId: string, graphId: string) {
    return this.request(
      `/organizations/${organizationId}/graphs/${graphId}/data-snapshots`,
      "Page_DataResponse_",
    );
  }
  async logout() {
    // Logout returns no document, and the local session is always discarded.
    const token = this.token;
    this.clear();
    if (token) {
      const response = await fetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "omit",
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
      return response?.status === 204 || response?.status === 401;
    }
    return true;
  }
  private async list<K extends keyof CollectionItems>(
    kind: K,
    organization?: string,
  ): Promise<CollectionItems[K][]> {
    const schemas = {
      organizations: "Page_OrganizationResponse_",
      departments: "Page_DepartmentResponse_",
      graphs: "Page_ArtifactResponse_",
      "model-versions": "Page_ArtifactResponse_",
      "optimization-runs": "Page_ArtifactResponse_",
    } as const;
    const path = organization
      ? `/organizations/${encodeURIComponent(organization)}/${kind}`
      : "/organizations";
    const all: unknown[] = [];
    for (let offset = 0; ; offset += 100) {
      const page = await this.request(
        `${path}?limit=100&offset=${offset}`,
        schemas[kind],
      );
      if (
        organization &&
        page.items.some(
          (item) =>
            "organization_id" in item && item.organization_id !== organization,
        )
      )
        throw new Error("Réponse incohérente avec l’organisation active.");
      all.push(...page.items);
      if (page.items.length < 100) break;
    }
    // Each kind is tied to one generated schema; every page was runtime validated.
    return all as CollectionItems[K][];
  }
  organizations(): Promise<Organization[]> {
    return this.list("organizations");
  }
  async previewModel(
    org: string,
    body: Schemas["ModelCreate"],
    signal?: AbortSignal,
  ) {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/model-builder/preview`,
      "ModelPreview",
      "POST",
      body,
      { signal },
    );
    if (
      result.organization_id !== org ||
      result.graph_snapshot_id !== body.graph_snapshot_id ||
      result.document.organization_model.graph.organization.id !==
        body.model.graph.organization.id ||
      result.document.dsl.id !== body.model.model_id ||
      result.document.dsl.model_version !==
        body.model.model_version.replace(
          /^\p{White_Space}+|\p{White_Space}+$/gu,
          "",
        )
    )
      throw new Error(
        "Prévisualisation incompatible avec le modèle sélectionné.",
      );
    return result;
  }
  async saveBuiltModel(
    org: string,
    preview: Schemas["ModelPreview"],
    signal?: AbortSignal,
  ) {
    const saved = await this.request(
      `/organizations/${encodeURIComponent(org)}/model-versions`,
      "ModelArtifactResponse",
      "POST",
      {
        graph_snapshot_id: preview.graph_snapshot_id,
        model: preview.document.organization_model,
      },
      { signal },
    );
    if (
      saved.organization_id !== org ||
      saved.graph_snapshot_id !== preview.graph_snapshot_id ||
      saved.content_hash !== preview.content_hash ||
      canonical(saved.document) !== canonical(preview.document)
    )
      throw new Error(
        "Le modèle enregistré ne correspond pas à la compilation validée. Consultez les versions avant de réessayer.",
      );
    return saved;
  }
  async validateProject(
    org: string,
    document: GraphDocument,
    variables: PreparedVariable[],
    signal?: AbortSignal,
  ) {
    const r = await this.request(
      `/organizations/${encodeURIComponent(org)}/project-builder/validate`,
      "ProjectValidation",
      "POST",
      { document, variables },
      { signal },
    );
    if (
      r.organization_id !== org ||
      r.document.graph.organization.id !== document.graph.organization.id ||
      r.document.graph.organization.version !==
        document.graph.organization.version.trim() ||
      r.document.graph.organization.data_snapshot_id !==
        document.graph.organization.data_snapshot_id.trim()
    )
      throw new Error("Validation hors organisation.");
    return { ...r, document: decode("GraphCreate-Output", r.document) };
  }
  async saveProjectGraph(
    org: string,
    document: GraphDocument,
    signal?: AbortSignal,
  ) {
    const r = await this.request(
      `/organizations/${encodeURIComponent(org)}/graphs`,
      "GraphArtifactResponse",
      "POST",
      document,
      { signal },
    );
    if (
      r.organization_id !== org ||
      canonical(r.document) !== canonical(document)
    )
      throw new Error(
        "Graphe enregistré incompatible avec la demande. Consultez le registre avant de réessayer.",
      );
    return r;
  }
  async organization(id: string): Promise<Organization> {
    const result = await this.request(
      `/organizations/${encodeURIComponent(id)}`,
      "OrganizationResponse",
    );
    if (result.id !== id)
      throw new Error("Organisation incompatible avec la route active.");
    return result;
  }
  async nvidiaPolicy(org: string): Promise<NvidiaPolicy> {
    return this.request(
      `/organizations/${encodeURIComponent(org)}/nvidia/policy`,
      "NvidiaPolicyResponse",
    );
  }
  async updateNvidiaPolicy(
    org: string,
    body: NvidiaPolicyUpdate,
  ): Promise<NvidiaPolicy> {
    return this.request(
      `/organizations/${encodeURIComponent(org)}/nvidia/policy`,
      "NvidiaPolicyResponse",
      "PUT",
      body,
    );
  }
  async nvidiaExports(org: string): Promise<Page<NvidiaArtifactExport>> {
    return this.request(
      `/organizations/${encodeURIComponent(org)}/nvidia/exports?limit=50&offset=0`,
      "Page_NvidiaArtifactExportResponse_",
    );
  }
  async grantNvidiaExport(
    org: string,
    body: NvidiaArtifactExportGrant,
  ): Promise<NvidiaArtifactExport> {
    return this.request(
      `/organizations/${encodeURIComponent(org)}/nvidia/exports`,
      "NvidiaArtifactExportResponse",
      "POST",
      body,
    );
  }
  async revokeNvidiaExport(
    org: string,
    id: string,
  ): Promise<NvidiaArtifactExport> {
    return this.request(
      `/organizations/${encodeURIComponent(org)}/nvidia/exports/${encodeURIComponent(id)}/revoke`,
      "NvidiaArtifactExportResponse",
      "POST",
    );
  }
  async templates(org: string): Promise<TemplateCatalogResponse> {
    return this.request(
      `/organizations/${encodeURIComponent(org)}/templates`,
      "TemplateCatalogResponse",
    );
  }
  async duplicateTemplate(
    org: string,
    templateId: string,
    keySuffix: string,
  ): Promise<TemplateDuplicateResponse> {
    return this.request(
      `/organizations/${encodeURIComponent(org)}/templates/${encodeURIComponent(templateId)}/duplicate`,
      "TemplateDuplicateResponse",
      "POST",
      { key_suffix: keySuffix },
    );
  }
  async epsilonConstraint(
    body: EpsilonExploreRequest,
  ): Promise<EpsilonExploreResponse> {
    return this.request(
      "/models/epsilon-constraint",
      "EpsilonExploreResponse",
      "POST",
      body,
    );
  }
  async formulationApproveDraft(
    org: string,
    body: DraftApprovalRequest,
  ): Promise<DraftApprovalResponse> {
    return this.request(
      `/organizations/${encodeURIComponent(org)}/constraint-assistant/proposals/approve`,
      "DraftApprovalResponse",
      "POST",
      body,
    );
  }
  async formulationCreateDraft(
    org: string,
    body: DraftApprovalRequest,
  ): Promise<DraftCreationResponse> {
    return this.request(
      `/organizations/${encodeURIComponent(org)}/constraint-assistant/proposals/create-draft`,
      "DraftCreationResponse",
      "POST",
      body,
    );
  }
  async sensitivityStudies(org: string): Promise<Page<SensitivityStudy>> {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/sensitivity-studies?limit=50&offset=0`,
      "Page_SensitivityStudyResponse_",
    );
    if (result.items.some((study) => study.organization_id !== org))
      throw new Error("Étude reçue depuis une autre organisation.");
    return result;
  }
  async changePolicies(org: string): Promise<Page<ChangePolicy>> {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/scenario-change-policies?limit=100&offset=0`,
      "Page_ChangePolicyResponse_",
    );
    if (result.items.some((policy) => policy.organization_id !== org))
      throw new Error("Politique reçue depuis une autre organisation.");
    return result;
  }
  async createSensitivityStudy(
    org: string,
    body: SensitivityStudyCreate,
  ): Promise<SensitivityStudy> {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/sensitivity-studies`,
      "SensitivityStudyResponse",
      "POST",
      body,
    );
    if (result.organization_id !== org || result.key !== body.key)
      throw new Error("Étude enregistrée incompatible avec la demande.");
    return result;
  }
  async executeSensitivityStudy(
    org: string,
    id: string,
  ): Promise<SensitivityStudy> {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/sensitivity-studies/${encodeURIComponent(id)}/execute`,
      "SensitivityStudyResponse",
      "POST",
      {},
    );
    if (result.organization_id !== org || result.id !== id)
      throw new Error("Résultat incompatible avec l’étude sélectionnée.");
    return result;
  }
  async publishSensitivityGraph(org: string, id: string): Promise<GraphArtifact> {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/graphs/${encodeURIComponent(id)}/publish`,
      "GraphArtifactResponse",
      "POST",
    );
    if (result.organization_id !== org || result.id !== id)
      throw new Error("Graphe publié incompatible avec l’étude.");
    return result;
  }
  async publishSensitivityModel(org: string, id: string): Promise<ModelArtifact> {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/model-versions/${encodeURIComponent(id)}/publish`,
      "ModelArtifactResponse",
      "POST",
    );
    if (result.organization_id !== org || result.id !== id)
      throw new Error("Modèle publié incompatible avec l’étude.");
    return result;
  }
  departments(org: string): Promise<Department[]> {
    return this.list("departments", org);
  }
  artifacts(
    org: string,
    kind: "graphs" | "model-versions" | "optimization-runs",
  ): Promise<Artifact[]> {
    return this.list(kind, org);
  }
  graph(org: string, id: string): Promise<GraphArtifact> {
    return this.scoped(org, id, "graphs", "GraphArtifactResponse");
  }
  model(org: string, id: string): Promise<ModelArtifact> {
    return this.scoped(org, id, "model-versions", "ModelArtifactResponse");
  }
  run(org: string, id: string): Promise<RunArtifact> {
    return this.scoped(org, id, "optimization-runs", "RunArtifactResponse");
  }
  async previewExplanation(
    org: string,
    selection: ExplanationSelection,
  ): Promise<ExplanationPreview> {
    let result: ExplanationPreview;
    try {
      result = await this.request(
        `/organizations/${encodeURIComponent(org)}/assistant/preview`,
        "ExplanationPreview",
        "POST",
        selection,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 409)
        throw new ApiError(409, "LLM_INVALID_ARTIFACT");
      throw error;
    }
    this.checkExplanationIdentity(org, selection, result.references);
    if (
      result.selection.run_id !== selection.run_id ||
      (result.selection.baseline_run_id ?? null) !==
        (selection.baseline_run_id ?? null) ||
      result.selection.intent !== selection.intent ||
      result.organization_id !== org
    )
      throw new Error(
        "Prévisualisation incompatible avec la sélection active.",
      );
    return result;
  }
  async formulationPreview(
    org: string,
    input: FormulationInput,
    signal?: AbortSignal,
  ): Promise<FormulationPreview> {
    const r = await this.request(
      `/organizations/${encodeURIComponent(org)}/constraint-assistant/preview`,
      "FormulationPreview",
      "POST",
      input,
      { signal },
    );
    if (
      r.organization_id !== org ||
      r.source.model_version_id !== input.model_version_id ||
      r.source.expected_content_hash !== input.expected_content_hash ||
      r.source.message !== input.message
    )
      throw new Error(
        "Prévisualisation incompatible avec l’organisation ou le modèle actif.",
      );
    return r;
  }
  async formulate(
    org: string,
    preview: FormulationPreview,
    signal?: AbortSignal,
  ): Promise<FormulationResult> {
    const r = await this.request(
      `/organizations/${encodeURIComponent(org)}/constraint-assistant/generate`,
      "FormulationResult",
      "POST",
      {
        ...preview.source,
        context_hash: preview.context_hash,
        consent_to_external_processing: true,
        public_text_confirmed: true,
      },
      { signal },
    );
    if (
      r.organization_id !== org ||
      r.model_version_id !== preview.source.model_version_id ||
      r.context_hash !== preview.context_hash ||
      r.provider_model !== preview.provider_model ||
      (r.proposal &&
        (r.proposal.model_version_id !== r.model_version_id ||
          r.proposal.source_content_hash !==
            preview.source.expected_content_hash ||
          r.proposal.constraint.approved))
    )
      throw new Error("Proposition incompatible avec sa référence autorisée.");
    return r;
  }
  async explain(
    org: string,
    preview: ExplanationPreview,
  ): Promise<ExplanationResponse> {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/assistant/explain`,
      "ExplanationResponse",
      "POST",
      {
        ...preview.selection,
        context_hash: preview.context_hash,
        consent_to_external_processing: true,
      },
    );
    this.checkExplanationIdentity(org, preview.selection, result.references);
    if (
      result.organization_id !== org ||
      result.context_hash !== preview.context_hash ||
      result.model !== preview.model ||
      JSON.stringify(result.facts) !== JSON.stringify(preview.facts) ||
      JSON.stringify(result.references) !==
        JSON.stringify(preview.references) ||
      result.paragraphs.length !== result.selected_fact_ids.length ||
      result.paragraphs.some(
        (text, i) =>
          text !==
          preview.facts.find((f) => f.id === result.selected_fact_ids[i])?.text,
      )
    )
      throw new Error("Explication incompatible avec les faits revérifiés.");
    return result;
  }
  private checkExplanationIdentity(
    org: string,
    selection: ExplanationSelection,
    references: ExplanationPreview["references"],
  ): void {
    const expected = selection.baseline_run_id
      ? [selection.baseline_run_id, selection.run_id]
      : [selection.run_id];
    if (
      !org ||
      references.length !== expected.length ||
      references.some((ref, i) => ref.run_id !== expected[i])
    )
      throw new Error(
        "Références incompatibles avec les résultats sélectionnés.",
      );
  }
  async compareRuns(
    org: string,
    baseline: string | null,
    candidate: string | null,
  ): Promise<ScenarioComparison> {
    const query = new URLSearchParams();
    if (baseline !== null) query.set("baseline_run_id", baseline);
    if (candidate !== null) query.set("candidate_run_id", candidate);
    let result: ScenarioComparison;
    try {
      result = await this.request(
        `/organizations/${encodeURIComponent(org)}/scenario-comparisons?${query}`,
        "ComparisonReport",
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 409)
        throw new ApiError(409, "COMPARISON_INTEGRITY_CONFLICT");
      throw error;
    }
    if (
      result.organization_id !== org ||
      result.baseline_run_id !== baseline ||
      result.candidate_run_id !== candidate ||
      [result.baseline, result.candidate].some(
        (run, i) =>
          run !== null &&
          (run.organization_id !== org ||
            run.run_id !== (i === 0 ? baseline : candidate)),
      )
    )
      throw new Error(
        "Comparaison incompatible avec les résultats ou l’organisation sélectionnés.",
      );
    const sides = [result.baseline, result.candidate];
    const bothVerified = sides.every((run) => run?.verified_plan === true);
    const crossValues = [
      result.observed_objective_delta,
      result.oriented_objective_delta,
      result.objective_improvement,
      result.objective_improvement_percent,
      ...result.decisions.map((row) => row.delta),
      ...result.resources.flatMap((row) => [
        row.capacity_delta,
        row.consumption_delta,
        row.remaining_delta,
      ]),
      ...result.constraints.map((row) => row.slack_delta),
    ];
    if (
      ((!bothVerified ||
        !["COMPARABLE", "QUALIFIED"].includes(result.comparability)) &&
        crossValues.some((v) => v !== null)) ||
      (result.objective_improvement !== null &&
        (!result.same_model_and_snapshot ||
          result.comparability !== "COMPARABLE" ||
          result.claim !== "VERIFIED_OBJECTIVE_IMPROVEMENT")) ||
      (result.objective_improvement_percent !== null &&
        result.objective_improvement === null) ||
      sides.some(
        (run, side) =>
          run !== null &&
          ((run.verified_plan &&
            (run.verification.valid !== true ||
              run.verification.plan_feasible !== true ||
              run.objective_value === null ||
              !["OPTIMAL", "FEASIBLE_NOT_PROVEN_OPTIMAL"].includes(
                run.public_status,
              ) ||
              !["OPTIMAL", "FEASIBLE", "TIME_LIMIT"].includes(
                run.native_status,
              ) ||
              (run.public_status === "OPTIMAL" &&
                run.native_status !== "OPTIMAL"))) ||
            (!run.verified_plan &&
              (run.objective_value !== null ||
                result.decisions.some(
                  (d) =>
                    (side === 0 ? d.baseline_value : d.candidate_value) !==
                    null,
                ) ||
                result.constraints.some((r) => {
                  const measurement = side === 0 ? r.baseline : r.candidate;
                  return (
                    measurement != null &&
                    (measurement.lhs !== null || measurement.slack !== null)
                  );
                }) ||
                result.resources.some((r) => {
                  const measurement = side === 0 ? r.baseline : r.candidate;
                  return (
                    measurement != null &&
                    (measurement.consumption !== null ||
                      measurement.remaining !== null)
                  );
                })))),
      )
    )
      throw new Error(
        "Qualification de comparaison incohérente : aucun résultat exploitable n’est affiché.",
      );
    return result;
  }
  async diagnostics(
    org: string,
    id: string,
    kind: "model-versions" | "optimization-runs",
  ) {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/${kind}/${encodeURIComponent(id)}/diagnostics`,
      "DiagnosticsResponse",
    );
    if (
      result.organization_id !== org ||
      result.id !== id ||
      result.artifact_kind !==
        (kind === "model-versions" ? "MODEL_VERSION" : "RUN") ||
      (kind === "model-versions" && result.model_version_id !== id)
    )
      throw new Error(
        "Réponse incohérente avec l'organisation ou l'artefact actif.",
      );
    return result;
  }
  private checkScenario(record: Scenario, org: string): Scenario {
    const document = record.document;
    if (
      record.organization_id !== org ||
      document.organization_id !== org ||
      record.id !== document.id ||
      record.key !== document.key ||
      record.version !== document.version ||
      record.created_by !== document.author_id ||
      record.model_version_id !== document.model_version_id ||
      record.source_model_version_id !== document.source_model_version_id
    )
      throw new Error(
        "Scénario incompatible avec l'organisation ou la provenance attendue.",
      );
    return record;
  }
  async scenarios(org: string, offset = 0) {
    const page = await this.request(
      `/organizations/${encodeURIComponent(org)}/scenarios?limit=50&offset=${offset}`,
      "Page_ScenarioResponse_",
    );
    page.items.forEach((item) => this.checkScenario(item, org));
    return page;
  }
  async scenario(org: string, id: string): Promise<Scenario> {
    const result = this.checkScenario(
      await this.request(
        `/organizations/${encodeURIComponent(org)}/scenarios/${encodeURIComponent(id)}`,
        "ScenarioResponse",
      ),
      org,
    );
    if (result.id !== id) throw new Error("Identité du scénario incompatible.");
    return result;
  }
  async createScenario(org: string, body: ScenarioCreate): Promise<Scenario> {
    const result = this.checkScenario(
      await this.request(
        `/organizations/${encodeURIComponent(org)}/scenarios`,
        "ScenarioResponse",
        "POST",
        body,
      ),
      org,
    );
    if (
      result.key !== body.key ||
      // Pydantic Text strips Unicode White_Space at the boundary. ECMAScript
      // trim differs (notably U+0085 and U+FEFF), so match the server's set.
      result.version !==
        body.version.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "") ||
      result.source_model_version_id !== body.source_model_version_id ||
      result.document.source_content_hash !== body.expected_source_content_hash
    )
      throw new Error("Scénario incompatible avec la demande de création.");
    return result;
  }
  async memberships(org: string) {
    const members: Schemas["MembershipResponse"][] = [];
    for (let offset = 0; ; offset += 100) {
      const result = await this.request(
        `/organizations/${encodeURIComponent(org)}/memberships?limit=100&offset=${offset}`,
        "Page_MembershipResponse_",
      );
      if (result.items.some((m) => m.organization_id !== org))
        throw new Error("Membres hors organisation.");
      members.push(...result.items);
      if (result.items.length < 100) return members;
    }
  }
  async changeTargets(org: string, model: string) {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/model-versions/${encodeURIComponent(model)}/scenario-targets`,
      "ChangeTargetsResponse",
    );
    if (
      result.organization_id !== org ||
      result.source_model_version_id !== model
    )
      throw new Error("Cibles hors référence.");
    return result;
  }
  private checkPolicy(record: ChangePolicy, org: string): ChangePolicy {
    const doc = record.document;
    if (
      record.organization_id !== org ||
      doc.organization_id !== org ||
      record.id !== doc.id ||
      record.key !== doc.key ||
      record.version !== doc.version ||
      record.created_by !== doc.author_id ||
      record.approvals.some(
        (a) => a.policy_content_hash !== record.content_hash,
      )
    )
      throw new Error(
        "Politique incompatible avec l’organisation ou sa provenance.",
      );
    return record;
  }
  async policies(org: string, offset = 0) {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/scenario-change-policies?limit=50&offset=${offset}`,
      "Page_ChangePolicyResponse_",
    );
    result.items.forEach((r) => this.checkPolicy(r, org));
    return result;
  }
  async createPolicy(org: string, body: PolicyCreate) {
    const result = this.checkPolicy(
      await this.request(
        `/organizations/${encodeURIComponent(org)}/scenario-change-policies`,
        "ChangePolicyResponse",
        "POST",
        body,
      ),
      org,
    );
    if (
      result.document.source_model_version_id !==
        body.source_model_version_id ||
      result.document.source_content_hash !==
        body.expected_source_content_hash ||
      result.key !== body.key ||
      result.version !==
        body.version.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "")
    )
      throw new Error("Politique hors demande.");
    return result;
  }
  async policyAction(
    org: string,
    policy: ChangePolicy,
    action: "owner-approval" | "publish",
  ) {
    const result = this.checkPolicy(
      await this.request(
        `/organizations/${encodeURIComponent(org)}/scenario-change-policies/${encodeURIComponent(policy.id)}/${action}`,
        "ChangePolicyResponse",
        "POST",
        { expected_policy_content_hash: policy.content_hash },
      ),
      org,
    );
    if (result.id !== policy.id || result.content_hash !== policy.content_hash)
      throw new Error("Politique différente de la version approuvée.");
    return result;
  }
  async previewChanges(org: string, proposal: ControlledProposal) {
    const result = await this.request(
      `/organizations/${encodeURIComponent(org)}/controlled-scenarios/preview`,
      "ChangePreview",
      "POST",
      proposal,
    );
    if (
      result.organization_id !== org ||
      result.source_model_version_id !== proposal.source_model_version_id ||
      result.source_content_hash !== proposal.expected_source_content_hash ||
      result.policy_version_id !== proposal.policy_version_id ||
      result.policy_content_hash !== proposal.expected_policy_content_hash ||
      result.parent_scenario_id !== (proposal.parent_scenario_id ?? null)
    )
      throw new Error("Prévisualisation hors référence ou politique.");
    return result;
  }
  async commitChanges(org: string, body: ControlledCommit) {
    const result = this.checkScenario(
      await this.request(
        `/organizations/${encodeURIComponent(org)}/controlled-scenarios`,
        "ScenarioResponse",
        "POST",
        body,
      ),
      org,
    );
    const doc = result.document;
    if (
      doc.kind !== "CONTROLLED_CHANGES" ||
      doc.preview_hash !== body.expected_preview_hash ||
      doc.policy_version_id !== body.proposal.policy_version_id ||
      doc.policy_content_hash !== body.proposal.expected_policy_content_hash ||
      doc.source_content_hash !== body.proposal.expected_source_content_hash ||
      result.source_model_version_id !==
        body.proposal.source_model_version_id ||
      result.key !== body.proposal.key ||
      result.version !==
        body.proposal.version.replace(
          /^\p{White_Space}+|\p{White_Space}+$/gu,
          "",
        )
    )
      throw new Error("Scénario hors prévisualisation approuvée.");
    return result;
  }
  async jobs(org: string, offset = 0): Promise<Page<OptimizationJob>> {
    const page = await this.request(
      `/organizations/${encodeURIComponent(org)}/optimization-jobs?limit=50&offset=${offset}`,
      "Page_OptimizationJobResponse_",
    );
    if (page.items.some((item) => item.organization_id !== org))
      throw new Error("Réponse incohérente avec l’organisation active.");
    return page;
  }
  job(org: string, id: string, signal?: AbortSignal): Promise<OptimizationJob> {
    return this.scoped(
      org,
      id,
      "optimization-jobs",
      "OptimizationJobResponse",
      signal,
    );
  }
  async submitJob(
    org: string,
    model: string,
    settings: SolveSettings,
    key: string,
  ): Promise<OptimizationJob> {
    const job = await this.request(
      `/organizations/${encodeURIComponent(org)}/model-versions/${encodeURIComponent(model)}/optimization-jobs`,
      "OptimizationJobResponse",
      "POST",
      { settings: decode("SolveSettings-Input", settings) },
      { headers: { "Idempotency-Key": key } },
    );
    if (job.organization_id !== org || job.model_version_id !== model)
      throw new Error(
        "Réponse incohérente avec le modèle ou l’organisation active.",
      );
    return job;
  }
  async cancelJob(org: string, id: string): Promise<OptimizationJob> {
    const job = await this.request(
      `/organizations/${encodeURIComponent(org)}/optimization-jobs/${encodeURIComponent(id)}/cancel`,
      "OptimizationJobResponse",
      "POST",
    );
    if (job.organization_id !== org || job.id !== id)
      throw new Error(
        "Réponse incohérente avec le job ou l’organisation active.",
      );
    return job;
  }
  private async scoped<
    K extends
      | "GraphArtifactResponse"
      | "ModelArtifactResponse"
      | "RunArtifactResponse"
      | "OptimizationJobResponse",
  >(
    org: string,
    id: string,
    kind: string,
    schema: K,
    signal?: AbortSignal,
  ): Promise<Schemas[K]> {
    const record = await this.request(
      `/organizations/${encodeURIComponent(org)}/${kind}/${encodeURIComponent(id)}`,
      schema,
      "GET",
      undefined,
      { signal },
    );
    if (record.organization_id !== org || record.id !== id)
      throw new Error(
        "Réponse incohérente avec l’organisation ou la ressource active.",
      );
    return record;
  }
}
export function canBuild(role: Organization["role"]) {
  return role === "ADMIN" || role === "BUILDER";
}
export function canPublish(role: Organization["role"]) {
  return role === "ADMIN" || role === "APPROVER";
}
export type { Page };
type CollectionItems = {
  organizations: Organization;
  departments: Department;
  graphs: Artifact;
  "model-versions": Artifact;
  "optimization-runs": Artifact;
};
