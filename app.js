import { createFlowchart } from "./flowchart.js";
import changelog from "./changelog.json";
import reportIconSvg from "./public/c-planner-icon.svg?raw";

const APP_VERSION = __APP_VERSION__;

const STORAGE_KEY = "planner.team.activities.v1";
const HOLIDAY_KEY = "planner.team.holidays.v1";
const PROJECTS_KEY = "planner.team.projects.v1";
const PEOPLE_KEY = "planner.team.people.v1";
const DELIVERABLES_KEY = "planner.team.deliverables.v1";
const TEAMS_KEY = "planner.team.teams.v1";
const GRAPH_EDGES_KEY = "planner.team.graph-edges.v1";
const GRAPH_POSITIONS_KEY = "planner.team.graph-positions.v1";
const NOTIFICATION_SETTINGS_KEY = "planner.team.notification-settings.v1";
const BLOCK_SETTINGS_KEY = "planner.team.block-settings.v1";
const WORKFLOWS_KEY = "planner.team.workflows.v1";
const PRODUCTS_KEY = "planner.team.products.v1";
const NOTIFICATION_MAX_DAYS = 30;
const BACKLOG_PHASE = "Backlog";
// Melhoria de produto não tem fases: os entregáveis ficam numa etapa única do plano.
const IMPROVEMENT_PHASE = "Plano de ação";
const statuses = ["Não iniciada", "Em andamento", "Bloqueada", "Concluída", "Cancelada"];
const priorities = ["Baixa", "Normal", "Alta", "Crítica"];
let tasks = loadJson(STORAGE_KEY, []);
let holidays = loadJson(HOLIDAY_KEY, []);
let projects = loadJson(PROJECTS_KEY, []);
let people = loadJson(PEOPLE_KEY, []);
let deliverables = loadJson(DELIVERABLES_KEY, []);
let teams = loadJson(TEAMS_KEY, []);
let graphEdges = loadJson(GRAPH_EDGES_KEY, []);
let graphPositions = loadStoredValue(GRAPH_POSITIONS_KEY, {});
let workflows = loadJson(WORKFLOWS_KEY, []);
let products = loadJson(PRODUCTS_KEY, []);
let notificationSettings = normalizeNotificationSettings(loadStoredValue(NOTIFICATION_SETTINGS_KEY, null));
let blockSettings = normalizeBlockSettings(loadStoredValue(BLOCK_SETTINGS_KEY, null));
let currentView = "team";
let viewBeforeChangelog = "team";
let peopleTab = "people";
let improvementsTab = "improvements";
const TABLE_FILTERS_KEY = "planner.team.table-filters.v1";
// Por padrão a tabela abre só com as atividades em aberto.
const DEFAULT_VISIBLE_STATUSES = statuses.filter((status) => !["Concluída", "Cancelada"].includes(status));
const QUICK_FILTERS = { late: "Atrasadas", week: "Vencem esta semana", blocked: "Bloqueadas", ready: "Pode iniciar", handoff: "Envio pendente", internal: "Meu time", external: "Time terceiro" };
// Tipos de trabalho (Projeto Fênix). Atividades antigas, sem tipo gravado, são de projeto.
const WORK_TYPES = { project: "Projeto", improvement: "Melhoria de produto", support: "Sustentação interna", unplanned: "Não planejada" };
const FIELD_FILTER_LABELS = { project: "Projeto / melhoria", product: "Produto", phase: "Fase", workType: "Tipo de trabalho", person: "Responsável", priority: "Prioridade", team: "Time", due: "Prazo", status: "Status" };
const FILTER_FIELDS = ["project", "product", "phase", "workType", "person", "priority", "team", "due"];
// Filtros que aceitam vários valores ao mesmo tempo.
const MULTI_FILTER_FIELDS = ["person", "priority", "workType"];
const NO_PERSON_FILTER = "__none__";
const DUE_PRESETS = { next15: "Próximos 15 dias", thisMonth: "Este mês", nextMonth: "Próximo mês", none: "Sem data definida" };
const SORTABLE_COLUMNS = ["name", "project", "end", "status", "priority", "effort"];
// Filtros da tabela, restaurados da sessão anterior. Valores que não existem mais são descartados em sanitizeTableFilters.
const savedTableFilters = loadStoredValue(TABLE_FILTERS_KEY, null) || {};
const tableFilters = Object.fromEntries(["project", "product", "phase", "team"].map((key) => [key, typeof savedTableFilters[key] === "string" ? savedTableFilters[key] : ""]));
const stringList = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === "string") : []);
// Responsável e prioridade aceitam vários valores. "person"/"until" são do formato salvo antigo (um valor só / prazo até).
const multiFilters = {
  person: Array.isArray(savedTableFilters.people) ? stringList(savedTableFilters.people) : (typeof savedTableFilters.person === "string" && savedTableFilters.person ? [savedTableFilters.person] : []),
  priority: stringList(savedTableFilters.priorities),
  workType: stringList(savedTableFilters.workTypes),
};
const dueFilter = savedTableFilters.due && typeof savedTableFilters.due === "object"
  ? { mode: String(savedTableFilters.due.mode || ""), from: String(savedTableFilters.due.from || ""), to: String(savedTableFilters.due.to || "") }
  : { mode: savedTableFilters.until ? "custom" : "", from: "", to: typeof savedTableFilters.until === "string" ? savedTableFilters.until : "" };
let includeClosedProjects = savedTableFilters.includeClosed === true;
const visibleStatuses = new Set(Array.isArray(savedTableFilters.statuses) ? savedTableFilters.statuses.filter((status) => statuses.includes(status)) : DEFAULT_VISIBLE_STATUSES);
const GROUP_LABELS = { none: "Nenhum", deadline: "Prazo", person: "Responsável", phase: "Fase", project: "Projeto", workType: "Tipo de trabalho", status: "Status" };
let groupByMode = Object.hasOwn(GROUP_LABELS, savedTableFilters.group || "") ? savedTableFilters.group : "none";
// Grupos recolhidos na tabela; voltam todos abertos ao trocar o agrupamento ou reabrir o app.
const collapsedGroups = new Set();
let quickFilter = Object.hasOwn(QUICK_FILTERS, savedTableFilters.quick || "") ? savedTableFilters.quick : "";
let tableSort = SORTABLE_COLUMNS.includes(savedTableFilters.sort?.key) && ["asc", "desc"].includes(savedTableFilters.sort?.dir) ? { key: savedTableFilters.sort.key, dir: savedTableFilters.sort.dir } : null;
let filterPopover = null;
let projectListFilter = "Ativo";
let improvementListFilter = "Ativo";
let improvementProductFilter = "";
// Tipo do plano aberto no cadastro: "project" ou "improvement" (mesmo cadastro, versão mais leve)
let projectDialogKind = "project";
let flowchart;
let selectedFlowProjectId = "";
let pendingFlowCreation = null;
let workflowFlowchart;
let selectedWorkflowId = "";
let pendingWorkflowCreation = null;
let pendingWorkflowApplication = null;
// O diálogo "O que vamos adicionar?" e o cadastro de atividade servem ao projeto e ao modelo de workflow
let addTypeContext = "project";
let taskDialogMode = "task";
const deliverablesToPosition = new Set();
let toastTimer;

const elements = {
  rows: document.querySelector("#task-rows"),
  empty: document.querySelector("#empty-state"),
  dialog: document.querySelector("#task-dialog"),
  form: document.querySelector("#task-form"),
  metrics: document.querySelector("#metrics"),
  toast: document.querySelector("#toast"),
};

function loadJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return Array.isArray(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

// Tela Bloqueios: faixas de cor dos dias parados, filtro atual, visões salvas e aba aberta.
function normalizeBlockFilter(value) {
  const filter = value && typeof value === "object" ? value : {};
  const text = (item) => typeof item === "string" ? item : "";
  return {
    reasons: Array.isArray(filter.reasons) ? filter.reasons.filter((item) => typeof item === "string") : [],
    waitingOn: text(filter.waitingOn),
    responsible: text(filter.responsible),
    origin: text(filter.origin),
    plan: text(filter.plan),
  };
}

function normalizeBlockSettings(value) {
  const settings = value && typeof value === "object" ? value : {};
  const day = (item, fallback) => Number.isInteger(Number(item)) && Number(item) >= 1 && Number(item) <= 365 ? Number(item) : fallback;
  let warnDays = day(settings.warnDays, 4);
  let criticalDays = day(settings.criticalDays, 8);
  if (criticalDays <= warnDays) [warnDays, criticalDays] = [4, 8];
  const views = Array.isArray(settings.views) ? settings.views.filter((view) => view && typeof view.name === "string" && view.name.trim())
    .map((view) => ({ id: typeof view.id === "string" && view.id ? view.id : crypto.randomUUID(), name: view.name.trim(), filter: normalizeBlockFilter(view.filter) })) : [];
  return {
    warnDays,
    criticalDays,
    views,
    viewId: views.some((view) => view.id === settings.viewId) ? settings.viewId : "",
    filter: normalizeBlockFilter(settings.filter),
    tab: settings.tab === "resolved" ? "resolved" : "open",
  };
}

function normalizeNotificationSettings(value) {
  const normalizeKind = (kind, defaultDays = 1) => {
    const days = Number.parseInt(kind?.daysBefore, 10);
    return {
      enabled: typeof kind?.enabled === "boolean" ? kind.enabled : true,
      daysBefore: Number.isFinite(days) ? Math.min(NOTIFICATION_MAX_DAYS, Math.max(0, days)) : defaultDays,
    };
  };
  return { tasks: normalizeKind(value?.tasks), checklist: normalizeKind(value?.checklist), absences: normalizeKind(value?.absences, 7) };
}

function loadStoredValue(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function saveAll() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  localStorage.setItem(HOLIDAY_KEY, JSON.stringify(holidays));
  localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
  localStorage.setItem(PEOPLE_KEY, JSON.stringify(people));
  localStorage.setItem(DELIVERABLES_KEY, JSON.stringify(deliverables));
  localStorage.setItem(TEAMS_KEY, JSON.stringify(teams));
  localStorage.setItem(GRAPH_EDGES_KEY, JSON.stringify(graphEdges));
  localStorage.setItem(GRAPH_POSITIONS_KEY, JSON.stringify(graphPositions));
  localStorage.setItem(NOTIFICATION_SETTINGS_KEY, JSON.stringify(notificationSettings));
  localStorage.setItem(BLOCK_SETTINGS_KEY, JSON.stringify(blockSettings));
  localStorage.setItem(WORKFLOWS_KEY, JSON.stringify(workflows));
  localStorage.setItem(PRODUCTS_KEY, JSON.stringify(products));
}

function deriveProjectsFromTasks(sourceTasks = tasks) {
  return [...new Set(sourceTasks.map((task) => task.project).filter(Boolean))]
    .map((name) => ({ id: crypto.randomUUID(), name, status: "Ativo", description: "" }));
}

function derivePeopleFromTasks(sourceTasks = tasks) {
  return [...new Set(sourceTasks.flatMap((task) => task.people || []).filter(Boolean))]
    .map((name) => ({ id: crypto.randomUUID(), name, capacityHoursPerDay: 8 }));
}

function migrateRegistries() {
  const needsProjectMigration = localStorage.getItem(PROJECTS_KEY) === null;
  const needsPeopleMigration = localStorage.getItem(PEOPLE_KEY) === null;
  if (needsProjectMigration) projects = deriveProjectsFromTasks();
  if (needsPeopleMigration) people = derivePeopleFromTasks();
  if (needsProjectMigration || needsPeopleMigration) saveAll();
}

migrateRegistries();

function migrateDeliverables() {
  let changed = false;
  for (const task of tasks) {
    const project = projects.find((item) => item.name === task.project);
    if (!project) continue;
    const legacyNames = task.deliverables || []; // Legacy names from the task
    const linkedIds = [];
    for (const name of legacyNames) {
      let deliverable = deliverables.find((item) => item.projectId === project.id && item.name === name);
      if (!deliverable) {
        deliverable = { id: crypto.randomUUID(), projectId: project.id, name };
        deliverables.push(deliverable);
        changed = true;
      }
      linkedIds.push(deliverable.id);
    }
    if (!task.deliverableId && linkedIds.length) {
      task.deliverableId = linkedIds[0];
      if (linkedIds.length > 1) task.sharedDeliverableIds = [...new Set([...(task.sharedDeliverableIds || []), ...linkedIds.slice(1)])];
      changed = true;
    }
  }
  if (changed) saveAll();
}

migrateDeliverables();

function migrateProjectPhases() {
  let changed = false;
  projects = projects.map((project) => {
    const projectDeliverables = deliverables.filter((deliverable) => deliverable.projectId === project.id);
    const savedPhases = Array.isArray(project.phases) ? project.phases.filter((phase) => phase && phase !== BACKLOG_PHASE) : [];
    const deliverablePhases = projectDeliverables.map((item) => item.phase).filter((phase) => phase && phase !== BACKLOG_PHASE);
    // Melhoria não tem fases nem backlog: só a etapa única do plano de ação
    const phases = project.kind === "improvement" ? [IMPROVEMENT_PHASE] : [...new Set([...savedPhases, ...deliverablePhases]), BACKLOG_PHASE];
    if (JSON.stringify(project.phases || []) !== JSON.stringify(phases)) changed = true;
    return { ...project, phases };
  });
  deliverables = deliverables.map((item) => {
    const project = projects.find((entry) => entry.id === item.projectId);
    const phase = project?.kind === "improvement" ? IMPROVEMENT_PHASE : project?.phases.includes(item.phase) ? item.phase : BACKLOG_PHASE;
    if (item.phase !== phase) changed = true;
    return { ...item, phase };
  });
  if (changed) saveAll();
}

migrateProjectPhases();

function migrateTaskExecution() {
  let changed = false;
  tasks = tasks.map((task) => {
    const executionType = task.executionType === "external" ? "external" : "internal";
    const teamIds = Array.isArray(task.teamIds) ? [...new Set(task.teamIds.filter((id) => teams.some((team) => team.id === id)))] : [];
    if (task.executionType !== executionType || JSON.stringify(task.teamIds || []) !== JSON.stringify(teamIds)) changed = true;
    return { ...task, executionType, teamIds };
  });
  if (localStorage.getItem(TEAMS_KEY) === null) changed = true;
  if (changed) saveAll();
}

migrateTaskExecution();

function getTaskDeliverableIds(task) {
  return [...new Set([task.deliverableId, ...(task.sharedDeliverableIds || [])].filter(Boolean))];
}

const CLOSED_TASK_STATUSES = ["Concluída", "Cancelada"];
const CHANNEL_TYPES = { ticket: "Ticket", email: "E-mail", chat: "Chat", other: "Outro" };

function channelTypeLabel(type) {
  return CHANNEL_TYPES[type] || CHANNEL_TYPES.other;
}

function handoffReferenceLabel(type) {
  return type === "ticket" ? "Nº do ticket" : type === "email" ? "Assunto do e-mail" : "Referência";
}

function teamChannels(team) {
  return Array.isArray(team?.channels) ? team.channels : [];
}

function handoffCountLabel(handoffs) {
  const types = new Set(handoffs.map((item) => item.channelType));
  const count = handoffs.length;
  if (types.size === 1 && types.has("ticket")) return `${count} ${count === 1 ? "ticket" : "tickets"}`;
  if (types.size === 1 && types.has("email")) return `${count} ${count === 1 ? "e-mail" : "e-mails"}`;
  return `${count} ${count === 1 ? "envio" : "envios"}`;
}

function isTaskFrozen(task) {
  return getTaskDeliverableIds(task).some((id) => isDeliverableFrozen(deliverables.find((item) => item.id === id)));
}

function formatCompletionDate(value) {
  return value ? value.split("-").reverse().join("/") : "";
}

function isDeliverableCompleted(deliverable) {
  if (!deliverable) return false;
  if (deliverable.completedAt) return true;
  const project = projects.find((item) => item.id === deliverable.projectId);
  return Boolean(project?.completedPhases?.[deliverable.phase]);
}

const PHASE_STATUSES = ["Não iniciada", "Em andamento", "Concluída", "Congelada"];

function getPhaseStatus(project, phase) {
  if (project?.completedPhases?.[phase]) return "Concluída";
  const stored = project?.phaseStatus?.[phase];
  return stored && stored !== "Concluída" && PHASE_STATUSES.includes(stored) ? stored : "Não iniciada";
}

function isDeliverableFrozen(deliverable) {
  const project = projects.find((item) => item.id === deliverable?.projectId);
  return !isDeliverableCompleted(deliverable) && getPhaseStatus(project, deliverable?.phase) === "Congelada";
}

// Situação do entregável calculada pelas atividades (ligações do fluxograma não influenciam).
// Começou de fato = alguma atividade com início real, em andamento ou concluída; canceladas não contam.
function deliverableSituation(deliverable) {
  const project = projects.find((item) => item.id === deliverable?.projectId);
  if (isDeliverableCompleted(deliverable)) {
    const date = deliverable.completedAt || project?.completedPhases?.[deliverable.phase];
    return date ? `Concluído em ${formatCompletionDate(date)}` : "Concluído";
  }
  if (isDeliverableFrozen(deliverable)) return "Congelado";
  const related = tasks.filter((task) => task.status !== "Cancelada" && getTaskDeliverableIds(task).includes(deliverable.id));
  if (!related.length) return "Sem atividades";
  return related.some((task) => task.actualStart || task.status === "Em andamento" || task.status === "Concluída") ? "Em andamento" : "Não iniciado";
}

function countOpenTasks(deliverableIds) {
  const ids = new Set(deliverableIds);
  return tasks.filter((task) => !CLOSED_TASK_STATUSES.includes(task.status) && getTaskDeliverableIds(task).some((id) => ids.has(id))).length;
}

function openTasksMessage(count, subject) {
  return `Não é possível concluir ${subject}: ${count} ${count === 1 ? "atividade ainda não foi concluída ou cancelada" : "atividades ainda não foram concluídas ou canceladas"}.`;
}

function logProjectHistory(projectId, entries) {
  const at = new Date().toISOString();
  projects = projects.map((item) => item.id === projectId ? { ...item, history: [...(item.history || []), ...entries.map((entry) => ({ at, ...entry }))] } : item);
}

// Projetos e melhorias ligados à atividade (o próprio e os compartilhados).
function taskPlanIds(task) {
  return new Set([...(task.projectLinks || []), ...projects.filter((project) => project.name === task.project).map((project) => project.id)]);
}

function logTaskStatusHistory(task, previousStatus) {
  if (!task || previousStatus === task.status) return;
  let action = "";
  if (task.status === "Concluída") action = "Concluída";
  else if (previousStatus === "Concluída") action = "Reaberta";
  if (!action) return;
  taskPlanIds(task).forEach((projectId) => logProjectHistory(projectId, [{ kind: "Atividade", name: task.name, taskId: task.id, action, note: action === "Reaberta" ? `Status: ${task.status}` : "" }]));
}

// ===== Bloqueios: cada passagem por "Bloqueada" fica em task.blocks (motivo, detalhe, desde, até) =====
const BLOCK_OTHER = "Outro";
const BLOCK_REASONS = ["Aguardando liderança", "Aguardando outro time", "Aguardando solicitante", "Falta de informação", "Problema técnico", BLOCK_OTHER];
const BLOCK_HISTORY_ACTIONS = ["Bloqueada", "Desbloqueada", "Bloqueio atualizado"];

// Bloqueio em aberto da atividade; null quando ela não está bloqueada ou foi bloqueada antes de existir o motivo.
function currentBlock(task) {
  return task?.status === "Bloqueada" ? (task.blocks || []).find((block) => !block.until) || null : null;
}

// "Outro" mostra só o motivo digitado; os demais mostram o detalhe depois do motivo.
function blockReasonLabel(block) {
  if (!block) return "Motivo não informado";
  if (block.reason === BLOCK_OTHER) return block.detail || BLOCK_OTHER;
  return [block.reason, block.detail].filter(Boolean).join(" – ");
}

// Motivo seguido de "com quem", quando informado.
function blockReasonWithLabel(block) {
  return [blockReasonLabel(block), block?.waitingOn ? `com ${block.waitingOn}` : ""].filter(Boolean).join(" · ");
}

function blockDays(since, until = localDateValue()) {
  return Math.max(0, Math.round((dateValueAt(until) - dateValueAt(since)) / 86400000));
}

function blockDaysLabel(since, until = localDateValue()) {
  const days = Math.max(0, Math.round((dateValueAt(until) - dateValueAt(since)) / 86400000));
  return days === 0 ? "menos de 1 dia" : `${days} ${days === 1 ? "dia" : "dias"}`;
}

// Atualiza os bloqueios da atividade conforme o status: abre, corrige ou encerra o bloqueio em aberto.
function withStatusBlocks(task, info = null) {
  const blocks = task.blocks || [];
  const open = blocks.find((block) => !block.until);
  if (task.status !== "Bloqueada") {
    return open ? { ...task, blocks: blocks.map((block) => block === open ? { ...block, until: localDateValue() } : block) } : task;
  }
  if (!info) return task;
  return { ...task, blocks: open
    ? blocks.map((block) => block === open ? { ...block, ...info } : block)
    : [...blocks, { id: crypto.randomUUID(), at: new Date().toISOString(), ...info, until: "" }] };
}

// Registra bloqueio, correção e desbloqueio no histórico dos projetos e melhorias ligados à atividade.
function logTaskBlockHistory(task, oldTask) {
  const wasBlocked = oldTask?.status === "Bloqueada";
  const block = currentBlock(task);
  const oldBlock = currentBlock(oldTask);
  const blockNote = (item) => item ? `Motivo: ${blockReasonWithLabel(item)} · Desde ${formatCompletionDate(item.since)}` : blockReasonLabel(item);
  let action = "";
  let note = "";
  if (task.status === "Bloqueada" && !wasBlocked) [action, note] = ["Bloqueada", blockNote(block)];
  else if (task.status === "Bloqueada" && blockNote(block) !== blockNote(oldBlock)) [action, note] = ["Bloqueio atualizado", blockNote(block)];
  else if (task.status !== "Bloqueada" && wasBlocked) [action, note] = ["Desbloqueada", oldBlock ? `Ficou bloqueada por ${blockDaysLabel(oldBlock.since)} · Motivo: ${blockReasonWithLabel(oldBlock)}` : blockReasonLabel(null)];
  if (!action) return;
  taskPlanIds(task).forEach((projectId) => logProjectHistory(projectId, [{ kind: "Atividade", name: task.name, taskId: task.id, action, note }]));
}

// Campos do motivo, usados no cadastro da atividade e na janela aberta pela tabela e pelo fluxograma.
function renderBlockFields(root, block = null) {
  root.innerHTML = `<label class="form-field"><span>Motivo do bloqueio <b>*</b></span><select data-block-reason><option value="">Selecione o motivo</option>${BLOCK_REASONS.map((reason) => `<option>${escapeHtml(reason)}</option>`).join("")}</select></label>
    <label class="form-field"><span>Bloqueada desde <b>*</b></span><input type="date" data-block-since max="${localDateValue()}" /></label>
    <label class="form-field span-two"><span data-block-detail-label></span><input data-block-detail maxlength="200" /></label>
    <label class="form-field span-two"><span>Com quem</span><input data-block-waiting maxlength="120" placeholder="Opcional. Ex.: Diretoria, Infra, Fornecedor X" /></label>`;
  const reason = root.querySelector("[data-block-reason]");
  const detail = root.querySelector("[data-block-detail]");
  const updateDetail = () => {
    const other = reason.value === BLOCK_OTHER;
    root.querySelector("[data-block-detail-label]").innerHTML = other ? "Qual é o motivo? <b>*</b>" : "Detalhe";
    detail.placeholder = other ? "Digite o motivo" : "Opcional";
  };
  reason.value = block?.reason || "";
  detail.value = block?.detail || "";
  root.querySelector("[data-block-waiting]").value = block?.waitingOn || "";
  root.querySelector("[data-block-since]").value = block?.since || "";
  updateDetail();
  reason.addEventListener("change", () => {
    updateDetail();
    if (reason.value === BLOCK_OTHER) detail.focus();
  });
}

function readBlockFields(root) {
  const reason = root.querySelector("[data-block-reason]").value;
  const detail = root.querySelector("[data-block-detail]").value.trim();
  const since = root.querySelector("[data-block-since]").value;
  const waitingOn = root.querySelector("[data-block-waiting]").value.trim();
  if (!reason) return { error: "Selecione o motivo do bloqueio.", field: "[data-block-reason]" };
  if (reason === BLOCK_OTHER && !detail) return { error: "Digite o motivo do bloqueio.", field: "[data-block-detail]" };
  if (!since) return { error: "Informe desde quando a atividade está bloqueada.", field: "[data-block-since]" };
  if (since > localDateValue()) return { error: "A data do bloqueio não pode ser futura.", field: "[data-block-since]" };
  return { info: { reason, detail, since, waitingOn } };
}

// Pede o motivo ao bloquear pela tabela ou pelo fluxograma; devolve null se o usuário cancelar.
function askBlockInfo(task) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "task-dialog entity-dialog add-type-dialog";
    dialog.innerHTML = `<form method="dialog" novalidate><div class="dialog-header"><div><h2>Bloquear atividade</h2></div></div><p class="confirm-message">${escapeHtml(task.name)}</p><div class="form-grid" data-block-fields></div><div class="dialog-actions"><button class="button button-secondary" type="button" data-cancel>Cancelar</button><button class="button button-primary" type="submit">Bloquear</button></div></form>`;
    const fields = dialog.querySelector("[data-block-fields]");
    renderBlockFields(fields, { since: localDateValue() });
    let result = null;
    dialog.querySelector("form").addEventListener("submit", (event) => {
      const { info, error, field } = readBlockFields(fields);
      if (error) {
        event.preventDefault();
        fields.querySelector(field).focus();
        showToast(error);
        return;
      }
      result = info;
    });
    dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

function renderProjectHistory() {
  const list = document.querySelector("#project-history-list");
  const history = [...(currentDialogProject()?.history || [])].reverse();
  document.querySelector("#project-history-empty").classList.toggle("hidden", history.length > 0);
  list.innerHTML = history.map((entry) => {
    const done = ["Concluído", "Concluída", "Desbloqueada"].includes(entry.action);
    return `<li class="history-row"><time>${escapeHtml(new Date(entry.at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }))}</time><span class="history-kind">${escapeHtml(entry.kind)}</span><strong>${escapeHtml(entry.name)}</strong><span class="history-action ${done ? "done" : "reopened"}">${escapeHtml(entry.action)}</span>${entry.note ? `<small>${escapeHtml(entry.note)}</small>` : ""}</li>`;
  }).join("");
}

function toggleDeliverableCompletion(id) {
  const deliverable = deliverables.find((item) => item.id === id);
  if (!deliverable) return;
  const project = projects.find((item) => item.id === deliverable.projectId);
  if (deliverable.completedAt) {
    if (project?.completedPhases?.[deliverable.phase]) return showToast(`Reabra a fase “${deliverable.phase}” antes de reabrir este entregável.`);
    deliverables = deliverables.map((item) => {
      if (item.id !== id) return item;
      const { completedAt, ...reopened } = item;
      return reopened;
    });
  } else {
    const open = countOpenTasks([id]);
    if (open) return showToast(openTasksMessage(open, "o entregável"));
    deliverables = deliverables.map((item) => item.id === id ? { ...item, completedAt: localDateValue() } : item);
  }
  logProjectHistory(deliverable.projectId, [{ kind: "Entregável", name: deliverable.name, action: deliverable.completedAt ? "Reaberto" : "Concluído" }]);
  saveAll();
  renderFlowchart();
  showToast(deliverable.completedAt ? "Entregável reaberto." : "Entregável concluído.");
}

function buildProjectReportHtml(project) {
  const projectDeliverables = deliverables.filter((item) => item.projectId === project.id);
  const phases = project.phases || [BACKLOG_PHASE];
  const fmtDate = (value) => value ? formatCompletionDate(value) : "—";
  const field = (label, value) => `<tr><th>${label}</th><td>${escapeHtml(value || "—")}</td></tr>`;
  const phaseRows = phases.map((phase, index) => {
    const date = project.completedPhases?.[phase];
    const count = projectDeliverables.filter((item) => item.phase === phase).length;
    return `<tr><td>${index + 1}</td><td>${escapeHtml(phase)}</td><td>${count}</td><td>${phase === BACKLOG_PHASE ? "—" : date ? `Concluída em ${fmtDate(date)}` : escapeHtml(getPhaseStatus(project, phase))}</td></tr>`;
  }).join("");
  // Melhoria: sem fases (nem backlog), com produto
  const improvement = isImprovement(project);
  const deliverableRows = projectDeliverables.map((item) => {
    return `<tr><td>${escapeHtml(item.name)}</td>${improvement ? "" : `<td>${escapeHtml(item.phase)}</td>`}<td>${escapeHtml(deliverableSituation(item))}</td></tr>`;
  }).join("") || `<tr><td colspan="${improvement ? 2 : 3}">Nenhum entregável cadastrado.</td></tr>`;
  // Selo "Não planejada" ao lado do nome da atividade.
  const unplannedTag = (task) => task && taskWorkType(task) === "unplanned" ? ' <span class="tag">Não planejada</span>' : "";
  const projectTasks = tasks.filter((task) => task.project === project.name || (task.projectLinks || []).includes(project.id));
  // Linha de atividade no histórico: pela atividade gravada; nos registros antigos, só pelo nome se ele for único no projeto.
  const historyTask = (entry) => {
    if (entry.kind !== "Atividade") return null;
    if (entry.taskId) return tasks.find((task) => task.id === entry.taskId) || null;
    const sameName = projectTasks.filter((task) => task.name === entry.name);
    return sameName.length === 1 ? sameName[0] : null;
  };
  // Histórico do relatório: no projeto, só conclusões e reaberturas de fases e entregáveis; na melhoria, o registro completo, menos os bloqueios (que têm seção própria).
  // O registro completo do projeto (inclusive das atividades) continua na tela do projeto.
  const reportHistoryActions = ["Concluído", "Concluída", "Reaberto", "Reaberta"];
  const inReportHistory = (entry) => improvement ? !BLOCK_HISTORY_ACTIONS.includes(entry.action) : (["Fase", "Entregável"].includes(entry.kind) && reportHistoryActions.includes(entry.action));
  const historyRows = (project.history || []).filter(inReportHistory).reverse().map((entry) => `<tr><td>${escapeHtml(new Date(entry.at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }))}</td><td>${escapeHtml(entry.kind)}</td><td>${escapeHtml(entry.name)}${unplannedTag(historyTask(entry))}</td><td>${escapeHtml(entry.action)}${entry.note ? ` <small>(${escapeHtml(entry.note)})</small>` : ""}</td></tr>`).join("") || `<tr><td colspan="4">${improvement ? "Nenhum registro." : "Nenhuma conclusão ou reabertura registrada."}</td></tr>`;
  const activeTasks = tasks.filter((task) => (task.project === project.name || (task.projectLinks || []).includes(project.id)) && task.status === "Em andamento");
  // Responsável no relatório: time externo mostra os times; meu time mostra as pessoas
  const reportResponsible = (task) => (task.executionType === "external" ? getTaskTeamNames(task) : task.people || []).join(", ") || "—";
  const taskRows = activeTasks.map((task) => `<tr><td>${escapeHtml(task.name)}${unplannedTag(task)}</td><td>${escapeHtml(reportResponsible(task))}</td><td>${fmtDate(task.actualStart)}</td><td>${fmtDate(task.end)}</td></tr>`).join("") || '<tr><td colspan="4">Nenhuma atividade em andamento.</td></tr>';
  // Bloqueios: atividades bloqueadas no momento da emissão, das mais antigas para as mais recentes.
  const blockedRows = projectTasks.filter((task) => task.status === "Bloqueada")
    .map((task) => ({ task, block: currentBlock(task) }))
    .sort((a, b) => String(a.block?.since || "9999").localeCompare(String(b.block?.since || "9999")))
    .map(({ task, block }) => `<tr><td>${escapeHtml(task.name)}${unplannedTag(task)}</td><td>${escapeHtml(reportResponsible(task))}</td><td>${escapeHtml(blockReasonWithLabel(block))}</td><td>${block ? `${fmtDate(block.since)} (${blockDaysLabel(block.since)})` : "—"}</td></tr>`)
    .join("") || '<tr><td colspan="4">Nenhuma atividade bloqueada.</td></tr>';
  // Melhoria: plano de ação agrupado por entregável (pendentes: em andamento, bloqueadas e não iniciadas)
  // Ordem do fluxograma: cada atividade vem depois das que a antecedem nas ligações (paralelas na mesma etapa)
  const pendingStatuses = ["Em andamento", "Bloqueada", "Não iniciada"];
  const planTasks = tasks.filter((task) => task.project === project.name || (task.projectLinks || []).includes(project.id));
  const flowRank = new Map(planTasks.map((task) => [`task:${task.id}`, 0]));
  const flowEdges = graphEdges.filter((edge) => flowRank.has(edge.source) && flowRank.has(edge.target));
  for (let pass = 0; pass < planTasks.length; pass += 1) {
    let changed = false;
    for (const edge of flowEdges) {
      const next = flowRank.get(edge.source) + 1;
      if (flowRank.get(edge.target) < next && next < planTasks.length) {
        flowRank.set(edge.target, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const pendingTasks = planTasks
    .filter((task) => pendingStatuses.includes(task.status))
    .sort((a, b) => flowRank.get(`task:${a.id}`) - flowRank.get(`task:${b.id}`) || String(a.actualStart || a.start || "9999").localeCompare(String(b.actualStart || b.start || "9999")));
  const pendingTaskRow = (task) => `<tr><td>${escapeHtml(task.name)}${unplannedTag(task)}</td><td>${escapeHtml(reportResponsible(task))}</td><td>${escapeHtml(task.status)}</td><td>${fmtDate(task.status === "Não iniciada" ? task.start : task.actualStart || task.start)}</td><td>${fmtDate(task.end)}</td></tr>`;
  const planGroup = (title, status, groupTasks, emptyText) => `<tbody><tr class="group-row"><th colspan="4">${escapeHtml(title)}</th><th>${escapeHtml(status)}</th></tr>${groupTasks.map(pendingTaskRow).join("") || (emptyText ? `<tr><td colspan="5" class="muted">${emptyText}</td></tr>` : "")}</tbody>`;
  const projectDeliverableIds = new Set(projectDeliverables.map((item) => item.id));
  const otherTasks = pendingTasks.filter((task) => !getTaskDeliverableIds(task).some((id) => projectDeliverableIds.has(id)));
  const planGroups = projectDeliverables.map((item) => {
    const situation = deliverableSituation(item);
    const groupTasks = pendingTasks.filter((task) => getTaskDeliverableIds(task).includes(item.id));
    const quiet = isDeliverableCompleted(item) || situation === "Sem atividades";
    return planGroup(`Entregável: ${item.name}`, situation, groupTasks, quiet && !groupTasks.length ? "" : "Nenhuma atividade pendente.");
  }).join("") + (otherTasks.length ? planGroup("Outras atividades", "", otherTasks) : "");
  const actionPlanHtml = `<h2>Plano de ação</h2><table class="plan"><thead><tr><th>Atividade</th><th>Responsável</th><th>Situação</th><th>Início</th><th>Término previsto</th></tr></thead>${planGroups || '<tbody><tr><td colspan="5">Nenhum entregável cadastrado.</td></tr></tbody>'}</table>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escapeHtml(project.name)}</title><style>
    body{font-family:"Segoe UI",Arial,sans-serif;color:#1b2a30;margin:0;font-size:12px;line-height:1.45;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    h1,h2{font-family:Georgia,"Times New Roman",serif;color:#103b49;page-break-after:avoid;overflow-wrap:anywhere}
    h1{font-size:34px;font-weight:400;line-height:1.15;letter-spacing:-.4px;margin:26px 0 24px}h2{font-size:17px;font-weight:600;margin:26px 0 9px}
    table{width:100%;border-collapse:collapse;border-top:3px double #103b49;border-bottom:1px solid #1b2a30}
    th,td{border-bottom:1px solid #cbd6d9;padding:7px 10px;text-align:left;vertical-align:top;overflow-wrap:break-word}
    thead th{background:#f3f6f7;color:#33454c;font-weight:600}.info th{width:28%;box-sizing:border-box;background:#f3f6f7;color:#33454c;font-weight:600;border-right:1px solid #cbd6d9}.desc{white-space:pre-wrap;overflow-wrap:anywhere}
    tr{page-break-inside:avoid}.info tr{page-break-inside:auto}
    .plan .group-row{page-break-after:avoid}.plan .group-row th{background:#e4edef;color:#103b49}.muted{color:#56676d;font-style:italic}
    .tag{display:inline-block;margin-left:6px;padding:0 6px;border:1px solid #e3b26b;border-radius:8px;color:#9a5d12;background:#fdf3e3;font-size:9px;font-weight:600;white-space:nowrap}
    .brand-header{display:flex;align-items:center;gap:12px;background:#103b49;border-bottom:3px solid #b97831;color:#fff;padding:10px 16px 10px 12px}
    .brand-header svg{width:38px;height:38px;flex:none}.brand-header strong{font-size:17px;font-weight:600}.brand-header div{margin-left:auto;text-align:right;font-size:11px;line-height:1.5;color:#dce8ea}
    .brand-footer{position:fixed;left:0;right:0;bottom:0;text-align:center;color:#6e8175;font-size:10px;border-top:1px solid #d8e2dc;padding-top:6px;background:#fff}
    body{padding-bottom:30px}</style></head><body>
    <div class="brand-header">${reportIconSvg}<strong>C_Planner</strong><div>Relatório de ${improvement ? "melhoria" : "projeto"}<br>Emitido em ${escapeHtml(new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }))}</div></div>
    <div class="brand-footer">Gerado pelo C_Planner · ${escapeHtml(new Date().toLocaleDateString("pt-BR"))}</div>
    <h1>${escapeHtml(project.name)}</h1>
    <h2>Informações ${improvement ? "da melhoria" : "do projeto"}</h2><table class="info">${improvement ? field("Produto", productName(project.productId)) + field("Responsável", project.owner) : ""}${field("Situação", project.status)}${field("Solicitante", project.requester)}${field("Solicitado via", project.requestedVia)}${field("Data da solicitação", project.requestDate ? fmtDate(project.requestDate) : "")}<tr><th>Descrição</th><td class="desc">${escapeHtml(project.description || "—")}</td></tr></table>
    ${improvement ? "" : `<h2>Fases</h2><table><thead><tr><th>#</th><th>Fase</th><th>Entregáveis</th><th>Situação</th></tr></thead><tbody>${phaseRows}</tbody></table>`}
    ${improvement ? actionPlanHtml : `<h2>Entregáveis</h2><table><thead><tr><th>Entregável</th><th>Fase</th><th>Situação</th></tr></thead><tbody>${deliverableRows}</tbody></table>
    <h2>Atividades em andamento</h2><table><thead><tr><th>Atividade</th><th>Responsável</th><th>Início real</th><th>Término previsto</th></tr></thead><tbody>${taskRows}</tbody></table>`}
    <h2>Bloqueios</h2><table><thead><tr><th>Atividade</th><th>Responsável</th><th>Motivo</th><th>Bloqueada desde</th></tr></thead><tbody>${blockedRows}</tbody></table>
    <h2>Histórico</h2><table><thead><tr><th>Data/hora</th><th>Tipo</th><th>Item</th><th>Ação</th></tr></thead><tbody>${historyRows}</tbody></table>
    </body></html>`;
}

async function exportProjectPdf(projectId) {
  const project = projects.find((item) => item.id === projectId);
  if (!project) return showToast("Salve o projeto antes de exportar.");
  const html = buildProjectReportHtml(project);
  const safeName = project.name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "projeto";
  if (window.cPlanner?.exportPdf) {
    try {
      const result = await window.cPlanner.exportPdf({ html, defaultName: `${safeName}.pdf` });
      if (!result.canceled) showToast("PDF exportado.");
    } catch {
      showToast("Não foi possível exportar o PDF.");
    }
    return;
  }
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  frame.srcdoc = html;
  frame.onload = () => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 2000);
  };
  document.body.append(frame);
  showToast("Na janela de impressão, escolha “Salvar como PDF”.");
}

function togglePhaseCompletion(projectId, phase) {
  const project = projects.find((item) => item.id === projectId);
  if (!project || !phase || phase === BACKLOG_PHASE) return;
  const completedPhases = { ...(project.completedPhases || {}) };
  const phaseDeliverableIds = deliverables.filter((item) => item.projectId === projectId && item.phase === phase).map((item) => item.id);
  const reopening = Boolean(completedPhases[phase]);
  const cascadeNote = `Junto com a fase “${phase}”`;
  const cascadeEntries = [];
  if (reopening) {
    deliverables.filter((item) => phaseDeliverableIds.includes(item.id) && item.completedAt).forEach((item) => cascadeEntries.push({ kind: "Entregável", name: item.name, action: "Reaberto", note: cascadeNote }));
    delete completedPhases[phase];
    deliverables = deliverables.map((item) => {
      if (!phaseDeliverableIds.includes(item.id)) return item;
      const { completedAt, ...reopened } = item;
      return reopened;
    });
  } else {
    const open = countOpenTasks(phaseDeliverableIds);
    if (open) return showToast(openTasksMessage(open, "a fase"));
    const today = localDateValue();
    completedPhases[phase] = today;
    deliverables.filter((item) => phaseDeliverableIds.includes(item.id) && !item.completedAt).forEach((item) => cascadeEntries.push({ kind: "Entregável", name: item.name, action: "Concluído", note: cascadeNote }));
    deliverables = deliverables.map((item) => phaseDeliverableIds.includes(item.id) ? { ...item, completedAt: item.completedAt || today } : item);
  }
  projects = projects.map((item) => item.id === projectId ? { ...item, completedPhases, phaseStatus: { ...(item.phaseStatus || {}), [phase]: reopening ? "Em andamento" : "Concluída" } } : item);
  logProjectHistory(projectId, [{ kind: "Fase", name: phase, action: reopening ? "Reaberta" : "Concluída" }, ...cascadeEntries]);
  saveAll();
  renderFlowchart();
  updateProjectCompletionUi();
  showToast(reopening ? "Fase reaberta, junto com seus entregáveis." : "Fase concluída, junto com seus entregáveis.");
}

function taskDeliverableNames(task) {
  const linkedNames = getTaskDeliverableIds(task)
    .map((id) => deliverables.find((item) => item.id === id)?.name)
    .filter(Boolean);
  return linkedNames.length ? linkedNames : (task.deliverables || []);
}

function renderTaskTeamChips(task, taskTeams) {
  if (task.executionType !== "external") return taskTeams.map((name) => `<span class="team-chip" title="${escapeHtml(name)}">${escapeHtml(name)}</span>`).join("") || "—";
  const showCounters = !CLOSED_TASK_STATUSES.includes(task.status) && !isTaskFrozen(task);
  return (task.teamIds || []).map((teamId) => {
    const team = teams.find((item) => item.id === teamId);
    if (!team) return "";
    if (!showCounters) return `<span class="team-chip" title="${escapeHtml(team.name)}">${escapeHtml(team.name)}</span>`;
    const handoffs = (task.handoffs || []).filter((item) => item.teamId === teamId);
    const label = handoffs.length ? `${team.name} · ${handoffCountLabel(handoffs)}` : team.name;
    return `<span class="team-chip" title="${escapeHtml(label)}">${escapeHtml(label)}</span>`;
  }).join("") || "—";
}

// Aviso de envio pendente: só para atividade de time externo em andamento
function renderHandoffWarning(task) {
  if (task.executionType !== "external" || task.status !== "Em andamento" || isTaskFrozen(task)) return "";
  const missingTeams = (task.teamIds || []).filter((teamId) => !(task.handoffs || []).some((item) => item.teamId === teamId)).map((teamId) => teams.find((team) => team.id === teamId)?.name).filter(Boolean);
  if (!missingTeams.length) return "";
  const message = (task.teamIds || []).length > 1 ? `Sem envio registrado: ${missingTeams.join(", ")}` : "Sem envio registrado";
  return `<span class="handoff-warning" title="${escapeHtml(message)}" aria-label="${escapeHtml(message)}" role="img">⚠</span>`;
}

// Sustentação e não planejada valem como gravadas. Atividade do fluxograma (projeto ou melhoria, ou antiga sem tipo)
// segue sempre o tipo do plano a que pertence.
function taskWorkType(task) {
  const stored = Object.hasOwn(WORK_TYPES, task?.workType || "") ? task.workType : "project";
  if (stored !== "project" && stored !== "improvement") return stored;
  const plan = projects.find((item) => item.name === task?.project);
  return plan ? planKind(plan) : stored;
}

function isProjectWork(task) {
  return taskWorkType(task) === "project";
}

// Projeto e melhoria de produto são planos com fluxograma; sustentação e não planejada ficam fora dele.
function isPlannedWork(task) {
  return ["project", "improvement"].includes(taskWorkType(task));
}

function planKind(project) {
  return project?.kind === "improvement" ? "improvement" : "project";
}

function isImprovement(project) {
  return planKind(project) === "improvement";
}

function productName(productId) {
  return products.find((item) => item.id === productId)?.name || "";
}

// Responsável padrão da melhoria (pessoa do meu time), se ainda estiver ativa.
function improvementOwner(project) {
  if (!isImprovement(project) || !project.owner) return "";
  return people.some((person) => person.name === project.owner && isRegistryActive(person)) ? project.owner : "";
}

// Produtos das melhorias a que a atividade pertence ou está relacionada.
function taskProductIds(task) {
  const plans = [projects.find((item) => item.name === task.project), ...(task.projectLinks || []).map((id) => projects.find((item) => item.id === id))];
  return plans.filter((plan) => isImprovement(plan) && plan.productId).map((plan) => plan.productId);
}

// Só a não planejada ganha marca ao lado do nome; o tipo por extenso fica na coluna Projeto / Entregável.
// ===== Repetição: só Sustentação interna; ao concluir, cria a próxima ocorrência =====
const WEEKDAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const dateValueAt = (value) => new Date(`${value}T12:00:00`);
function addDaysToValue(value, days) {
  const date = dateValueAt(value);
  date.setDate(date.getDate() + days);
  return localDateValue(date);
}

function normalizeRecurrence(recurrence) {
  if (!recurrence) return null;
  if (recurrence.type === "weekly" && recurrence.weekday >= 0 && recurrence.weekday <= 6) return { type: "weekly", weekday: Number(recurrence.weekday) };
  if (recurrence.type === "monthly" && recurrence.day >= 1 && recurrence.day <= 31) return { type: "monthly", day: Number(recurrence.day) };
  if (recurrence.type === "monthlyLast") return { type: "monthlyLast" };
  if (recurrence.type === "everyDays" && recurrence.days >= 1) return { type: "everyDays", days: Math.round(Number(recurrence.days)) };
  return null;
}

const taskRecurrence = (task) => taskWorkType(task) === "support" ? normalizeRecurrence(task.recurrence) : null;

function recurrenceLabel(recurrence, long = false) {
  if (recurrence.type === "weekly") return long ? `Semanal, toda ${WEEKDAY_NAMES[recurrence.weekday]}` : "Semanal";
  if (recurrence.type === "monthly") return long ? `Mensal, no dia ${recurrence.day}` : "Mensal";
  if (recurrence.type === "monthlyLast") return long ? "Mensal, no último dia do mês" : "Mensal";
  return recurrence.days === 1 ? "Diária" : `A cada ${recurrence.days} dias`;
}

// Próxima data depois de "end": mesmo dia da semana, mesmo dia do mês (ou o último, nos meses mais curtos) ou N dias depois.
function nextRecurrenceDate(end, recurrence) {
  const date = dateValueAt(end);
  if (recurrence.type === "weekly") return addDaysToValue(end, (recurrence.weekday - date.getDay() + 7) % 7 || 7);
  if (recurrence.type === "everyDays") return addDaysToValue(end, recurrence.days);
  const inMonth = (year, month) => {
    const lastDay = new Date(year, month + 1, 0).getDate();
    return localDateValue(new Date(year, month, recurrence.type === "monthlyLast" ? lastDay : Math.min(recurrence.day, lastDay), 12));
  };
  const sameMonth = inMonth(date.getFullYear(), date.getMonth());
  return sameMonth > end ? sameMonth : inMonth(date.getFullYear(), date.getMonth() + 1);
}

// Concluída agora e com repetição: a concluída deixa de repetir e nasce a próxima, "Não iniciada".
function createNextOccurrence(task, previousStatus) {
  const recurrence = task ? taskRecurrence(task) : null;
  if (!recurrence || task.status !== "Concluída" || previousStatus === "Concluída" || !task.end) return null;
  const end = nextRecurrenceDate(task.end, recurrence);
  const shift = Math.round((dateValueAt(end) - dateValueAt(task.end)) / 86400000);
  const shifted = (value) => value ? addDaysToValue(value, shift) : "";
  const next = {
    ...task,
    id: crypto.randomUUID(),
    status: "Não iniciada",
    start: shifted(task.start),
    end,
    actualStart: "",
    actualEnd: "",
    replans: [],
    blocks: [],
    consideredAbsences: [],
    checklist: (task.checklist || []).map((item) => ({ ...item, id: crypto.randomUUID(), done: false, due: shifted(item.due) })),
    recurrence,
  };
  tasks = [...tasks.map((item) => item.id === task.id ? { ...item, recurrence: null } : item), next];
  return next;
}

function renderRecurrenceMark(task) {
  const recurrence = taskRecurrence(task);
  return recurrence ? `<span class="recurrence-mark" title="Repete: ${escapeHtml(recurrenceLabel(recurrence, true))}">↻ ${escapeHtml(recurrenceLabel(recurrence))}</span>` : "";
}

function updateTaskRecurrenceFields() {
  const support = document.querySelector("#task-work-type").value === "support";
  const type = document.querySelector("#task-recurrence").value;
  document.querySelector("#task-recurrence-field").classList.toggle("hidden", !support);
  document.querySelector("#task-recurrence-weekday-field").hidden = type !== "weekly";
  document.querySelector("#task-recurrence-day-field").hidden = type !== "monthly";
  document.querySelector("#task-recurrence-days-field").hidden = type !== "everyDays";
}

function fillTaskRecurrence(task) {
  const recurrence = task ? taskRecurrence(task) : null;
  document.querySelector("#task-recurrence").value = recurrence?.type || "";
  document.querySelector("#task-recurrence-weekday").value = String(recurrence?.weekday ?? 1);
  document.querySelector("#task-recurrence-day").value = String(recurrence?.day ?? 1);
  document.querySelector("#task-recurrence-days").value = String(recurrence?.days ?? 7);
  updateTaskRecurrenceFields();
}

function readTaskRecurrence() {
  const type = document.querySelector("#task-recurrence").value;
  return normalizeRecurrence({
    type,
    weekday: Number(document.querySelector("#task-recurrence-weekday").value),
    day: Number(document.querySelector("#task-recurrence-day").value),
    days: Number(document.querySelector("#task-recurrence-days").value),
  });
}

function renderWorkTypeMark(task) {
  return taskWorkType(task) === "unplanned" ? '<span class="work-type-dot" title="Não planejada" aria-label="Não planejada" role="img"></span>' : "";
}

function getTaskTeamNames(task) {
  if (task.executionType !== "external") return ["Meu time"];
  return (task.teamIds || []).map((id) => teams.find((team) => team.id === id)?.name).filter(Boolean);
}

function getTaskPhaseEntries(task) {
  if (!isProjectWork(task)) return [];
  const entries = getTaskDeliverableIds(task).map((id) => {
    const deliverable = deliverables.find((item) => item.id === id);
    const project = projects.find((item) => item.id === deliverable?.projectId);
    return deliverable && project ? { projectId: project.id, projectName: project.name, phase: deliverable.phase || BACKLOG_PHASE, deliverableId: id } : null;
  }).filter(Boolean);
  if (entries.length) return entries;
  const project = projects.find((item) => item.name === task.project);
  return project ? [{ projectId: project.id, projectName: project.name, phase: BACKLOG_PHASE, deliverableId: "" }] : [];
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
}

function dateLabel(value) {
  if (!value) return "Sem data";
  const date = new Date(`${value}T12:00:00`);
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(date).replace(" de ", "/").replace(".", "");
}

// Período previsto na tabela: "Até 08/dez" só com fim, "Desde 02/nov" só com início, "Sem datas" sem nenhuma.
function periodLabel(task) {
  if (task.start && task.end) return `${dateLabel(task.start)} — ${dateLabel(task.end)}`;
  if (task.end) return `Até ${dateLabel(task.end)}`;
  if (task.start) return `Desde ${dateLabel(task.start)}`;
  return '<em class="date-empty">Sem datas</em>';
}

function localDateValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateDistance(value) {
  if (!value) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${value}T00:00:00`);
  return Math.round((target - today) / 86400000);
}

function statusClass(status) {
  return ({ "Não iniciada": "status-not-started", "Em andamento": "status-in-progress", Bloqueada: "status-blocked", Concluída: "status-completed", Cancelada: "status-cancelled" })[status] || "status-not-started";
}

function priorityClass(priority) {
  return ({ Baixa: "priority-low", Alta: "priority-high", Crítica: "priority-critical" })[priority] || "";
}

function normalizeSearchText(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
}

function hasPendingHandoff(task) {
  if (task.executionType !== "external" || task.status !== "Em andamento" || isTaskFrozen(task)) return false;
  return (task.teamIds || []).some((teamId) => teams.some((team) => team.id === teamId) && !(task.handoffs || []).some((item) => item.teamId === teamId));
}

function currentWeekRange() {
  const monday = new Date();
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return [localDateValue(monday), localDateValue(sunday)];
}

// Vence nesta semana: o fim previsto ou algum item pendente do checklist (checkpoint).
function dueThisWeek(task) {
  if (CLOSED_TASK_STATUSES.includes(task.status)) return false;
  const [monday, sunday] = currentWeekRange();
  const inWeek = (date) => date && date >= monday && date <= sunday;
  return inWeek(task.end) || pendingCheckpoints(task).some((item) => inWeek(item.due));
}

// ===== Checkpoints: itens pendentes do checklist com data, em atividades abertas =====
function pendingCheckpoints(task) {
  if (CLOSED_TASK_STATUSES.includes(task.status)) return [];
  return (task.checklist || []).filter((item) => item.due && !item.done).sort((a, b) => a.due.localeCompare(b.due));
}

const nextCheckpoint = (task) => pendingCheckpoints(task)[0] || null;

// Atrasado se já passou; próximo se cai nesta semana ou dentro da antecedência de aviso das atividades.
function checkpointRisk(item) {
  const distance = dateDistance(item.due);
  if (distance < 0) return "late";
  return item.due <= currentWeekRange()[1] || distance <= dueSoonDays() ? "soon" : "ok";
}

const hasLateCheckpoint = (task) => pendingCheckpoints(task).some((item) => checkpointRisk(item) === "late");

// Atrasada: prazo final vencido ou checkpoint do checklist vencido.
const isLateTask = (task) => riskFor(task) === "late" || hasLateCheckpoint(task);

function renderNextCheckpoint(task) {
  const item = nextCheckpoint(task);
  if (!item) return "";
  const risk = checkpointRisk(item);
  const distance = dateDistance(item.due);
  const when = risk === "late" ? "atrasado" : distance === 0 ? "hoje" : distance === 1 ? "amanhã" : "próx.";
  return ` · <span class="checkpoint-date checkpoint-${risk}" title="${risk === "late" ? "Checkpoint atrasado" : "Próximo checkpoint"}: ${escapeHtml(item.text)} (${escapeHtml(shortDateLabel(item.due))})">${when} ${escapeHtml(dateLabel(item.due))}</span>`;
}

// Antecessoras da atividade no fluxograma, com a mesma regra do card: a anterior libera quando está concluída,
// ou em andamento numa ligação que não é bloqueante.
function taskStartReadiness(task) {
  if (task.status !== "Não iniciada") return null;
  const nodeId = `task:${task.id}`;
  const predecessors = graphEdges.filter((edge) => edge.target === nodeId && edge.source.startsWith("task:") && edge.source !== nodeId)
    .map((edge) => ({ edge, task: tasks.find((item) => item.id === edge.source.slice(5)) }))
    .filter((item) => item.task);
  if (!predecessors.length) return { state: "free", pending: [] };
  const pending = predecessors.filter(({ edge, task: previous }) => !(previous.status === "Concluída" || (!edge.blocking && previous.status === "Em andamento")));
  // Liberada por ligação não bloqueante com a anterior ainda em andamento: pode começar em paralelo.
  const parallel = predecessors.filter(({ edge, task: previous }) => !edge.blocking && previous.status === "Em andamento");
  return { state: pending.length ? "waiting" : "ready", pending, predecessors, parallel };
}

// Aviso embaixo do status: só em "Não iniciada" com antecessora ligada no fluxograma.
// Com o filtro "Pode iniciar" ligado, as sem ligação também mostram o aviso, para a lista ficar uniforme.
function renderStartReadiness(task) {
  const readiness = taskStartReadiness(task);
  if (!readiness) return "";
  const list = (items) => items.map(({ task: previous }) => `${previous.name} · ${previous.status}`).join("\n");
  if (readiness.state === "free") {
    if (quickFilter !== "ready") return "";
    const title = "Pode iniciar: não depende de nenhuma atividade anterior no fluxograma.";
    return `<button type="button" class="readiness-hint is-ready" data-readiness-info="${escapeHtml(title)}" title="${escapeHtml(title)}">▶ Pode iniciar</button>`;
  }
  if (readiness.state === "ready" && readiness.parallel.length) {
    const title = `Pode iniciar em paralelo: a ligação com ${readiness.parallel.length === 1 ? "a anterior não é bloqueante, e ela ainda está" : "as anteriores não é bloqueante, e elas ainda estão"} em andamento.\n${list(readiness.predecessors)}\nPara esperar a conclusão, clique na ligação no fluxograma para torná-la bloqueante.`;
    return `<button type="button" class="readiness-hint is-ready is-parallel" data-readiness-info="${escapeHtml(title)}" title="${escapeHtml(title)}">▶ Pode iniciar<small>anterior em andamento</small></button>`;
  }
  if (readiness.state === "ready") {
    const title = `Pode iniciar: as atividades anteriores já liberaram.\n${list(readiness.predecessors)}`;
    return `<button type="button" class="readiness-hint is-ready" data-readiness-info="${escapeHtml(title)}" title="${escapeHtml(title)}">▶ Pode iniciar</button>`;
  }
  const title = `Aguardando ${readiness.pending.length === 1 ? "a atividade anterior" : "as atividades anteriores"}:\n${list(readiness.pending)}`;
  return `<button type="button" class="readiness-hint" data-readiness-info="${escapeHtml(title)}" title="${escapeHtml(title)}">⏳ Aguardando ${readiness.pending.length}</button>`;
}

function matchesQuickFilter(task, filter) {
  if (filter === "late") return isLateTask(task);
  if (filter === "week") return dueThisWeek(task);
  if (filter === "blocked") return task.status === "Bloqueada";
  if (filter === "ready") return taskStartReadiness(task)?.state !== "waiting" && task.status === "Não iniciada";
  if (filter === "handoff") return hasPendingHandoff(task);
  if (filter === "internal") return task.executionType !== "external";
  if (filter === "external") return task.executionType === "external";
  if (filter === "absence") return taskAbsenceConflicts(task).length > 0;
  return true;
}

// Recorte dos filtros de projeto, fase, responsável, time, busca e data. Os indicadores usam este recorte
// e ignoram status e filtro rápido, para que clicar num indicador não zere os demais.
function baseFilteredTasks() {
  const query = normalizeSearchText(document.querySelector("#search-input").value.trim());
  const { project, product, phase, team } = tableFilters;
  const visibleProjectIds = tableProjectIds();
  const selectedProject = projects.find((item) => item.name === project);
  const range = dueRange();
  return tasks.filter((task) => {
    const linkedProjectIds = task.projectLinks || [];
    if (!isTaskInProjects(task, visibleProjectIds)) return false;
    if (query) {
      const teamNames = getTaskTeamNames(task);
      const phaseNames = getTaskPhaseEntries(task).map((entry) => entry.phase);
      const text = normalizeSearchText(`${task.name} ${task.project} ${WORK_TYPES[taskWorkType(task)]} ${taskDeliverableNames(task).join(" ")} ${phaseNames.join(" ")} ${(task.people || []).join(" ")} ${teamNames.join(" ")} ${(task.handoffs || []).map((item) => item.reference).join(" ")}`);
      if (!text.includes(query)) return false;
    }
    if (project && task.project !== project && !(selectedProject && linkedProjectIds.includes(selectedProject.id))) return false;
    if (product && !taskProductIds(task).includes(product)) return false;
    if (phase && !getTaskPhaseEntries(task).some((entry) => entry.projectId === selectedProject?.id && entry.phase === phase)) return false;
    if (multiFilters.person.length && !matchesPersonFilter(task)) return false;
    if (multiFilters.priority.length && !multiFilters.priority.includes(task.priority || "Normal")) return false;
    if (multiFilters.workType.length && !multiFilters.workType.includes(taskWorkType(task))) return false;
    if (team === "internal" && task.executionType === "external") return false;
    if (team && team !== "internal" && !(task.teamIds || []).includes(team)) return false;
    if (range === "none" && task.end) return false;
    if (range && range !== "none" && (!task.end || (range.from && task.end < range.from) || (range.to && task.end > range.to))) return false;
    return true;
  });
}

// Projetos cujas atividades entram na tabela: só os ativos, ou todos com "Incluir encerrados".
function tableProjectIds() {
  return new Set(projects.filter((item) => includeClosedProjects || item.status !== "Encerrado").map((item) => item.id));
}

function matchesPersonFilter(task) {
  const taskPeople = task.people || [];
  if (multiFilters.person.includes(NO_PERSON_FILTER) && task.executionType !== "external" && !taskPeople.length) return true;
  return taskPeople.some((name) => multiFilters.person.includes(name));
}

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

// Intervalo do filtro de prazo (pelo fim previsto), "none" para "Sem data definida" ou null sem filtro.
function dueRange() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (dueFilter.mode === "none") return "none";
  if (dueFilter.mode === "next15") return { from: localDateValue(today), to: localDateValue(addDays(today, 15)) };
  if (dueFilter.mode === "thisMonth") return { from: localDateValue(new Date(today.getFullYear(), today.getMonth(), 1)), to: localDateValue(new Date(today.getFullYear(), today.getMonth() + 1, 0)) };
  if (dueFilter.mode === "nextMonth") return { from: localDateValue(new Date(today.getFullYear(), today.getMonth() + 1, 1)), to: localDateValue(new Date(today.getFullYear(), today.getMonth() + 2, 0)) };
  if (dueFilter.mode === "custom" && (dueFilter.from || dueFilter.to)) return { from: dueFilter.from, to: dueFilter.to };
  return null;
}

function isFilterFieldActive(field) {
  if (MULTI_FILTER_FIELDS.includes(field)) return multiFilters[field].length > 0;
  if (field === "due") return Boolean(dueFilter.mode);
  return Boolean(tableFilters[field]);
}

function clearFilterField(field) {
  if (MULTI_FILTER_FIELDS.includes(field)) multiFilters[field] = [];
  else if (field === "due") Object.assign(dueFilter, { mode: "", from: "", to: "" });
  else {
    tableFilters[field] = "";
    // Sem projeto, a fase deixa de fazer sentido.
    if (field === "project") tableFilters.phase = "";
  }
}

// Próxima data a cuidar numa atividade aberta: a mais cedo entre o fim previsto, o próximo item
// pendente do checklist e, se ainda não foi iniciada, o início previsto. Encerradas não têm.
function nextActionDate(task) {
  if (CLOSED_TASK_STATUSES.includes(task.status)) return "";
  const notStarted = task.status === "Não iniciada" && !task.actualStart;
  const dates = [task.end, nextCheckpoint(task)?.due, notStarted ? task.start : ""].filter(Boolean);
  return dates.length ? dates.sort()[0] : "";
}

// Faixas do agrupamento por prazo, pela próxima data a cuidar.
const DEADLINE_GROUPS = ["Data vencida", "Esta semana", "Próximas 2 semanas", "Mais adiante", "Sem datas", "Encerradas"];
function deadlineGroup(task) {
  if (CLOSED_TASK_STATUSES.includes(task.status)) return "Encerradas";
  const date = nextActionDate(task);
  if (!date) return "Sem datas";
  if (date < todayValue()) return "Data vencida";
  const sunday = currentWeekRange()[1];
  if (date <= sunday) return "Esta semana";
  const limit = new Date(`${sunday}T12:00:00`);
  limit.setDate(limit.getDate() + 14);
  return date <= localDateValue(limit) ? "Próximas 2 semanas" : "Mais adiante";
}

// Padrão: pela próxima data a cuidar (atrasadas primeiro, sem datas e encerradas no fim).
// Clicar em Período previsto ordena só pelo fim previsto.
function compareTasks(first, second) {
  const byEnd = (first.end || "9999").localeCompare(second.end || "9999");
  const closedRank = (task) => CLOSED_TASK_STATUSES.includes(task.status) ? 1 : 0;
  const byNext = closedRank(first) - closedRank(second) || (nextActionDate(first) || "9999").localeCompare(nextActionDate(second) || "9999") || byEnd;
  if (!tableSort) return byNext;
  const { key, dir } = tableSort;
  let result = 0;
  if (key === "name") result = (first.name || "").localeCompare(second.name || "", "pt-BR");
  else if (key === "project") result = (first.project || "").localeCompare(second.project || "", "pt-BR");
  else if (key === "end") result = byEnd;
  else if (key === "status") result = statuses.indexOf(first.status) - statuses.indexOf(second.status);
  else if (key === "priority") result = priorities.indexOf(first.priority) - priorities.indexOf(second.priority);
  else if (key === "effort") result = (Number(first.effort) || 0) - (Number(second.effort) || 0);
  return (dir === "desc" ? -result : result) || byNext;
}

function filteredTasks() {
  return baseFilteredTasks()
    .filter((task) => visibleStatuses.has(task.status) && matchesQuickFilter(task, quickFilter))
    .sort(compareTasks);
}

function isDefaultStatusSelection() {
  return visibleStatuses.size === DEFAULT_VISIBLE_STATUSES.length && DEFAULT_VISIBLE_STATUSES.every((status) => visibleStatuses.has(status));
}

function activeFilterCount() {
  const fieldCount = FILTER_FIELDS.filter(isFilterFieldActive).length + (includeClosedProjects ? 1 : 0);
  return fieldCount + (document.querySelector("#search-input").value.trim() ? 1 : 0) + (quickFilter ? 1 : 0) + (isDefaultStatusSelection() ? 0 : 1);
}

function saveTableFilters() {
  localStorage.setItem(TABLE_FILTERS_KEY, JSON.stringify({
    ...tableFilters,
    people: multiFilters.person,
    priorities: multiFilters.priority,
    workTypes: multiFilters.workType,
    due: dueFilter,
    includeClosed: includeClosedProjects,
    statuses: [...visibleStatuses],
    quick: quickFilter,
    group: groupByMode,
    sort: tableSort,
  }));
}

function renderTableControls() {
  const count = activeFilterCount();
  const clearButton = document.querySelector("#clear-filters");
  clearButton.querySelector("span").textContent = count ? `Limpar (${count})` : "Limpar";
  clearButton.title = count ? `Limpar ${count} ${count === 1 ? "filtro ativo" : "filtros ativos"}` : "Limpar filtros";
  document.querySelectorAll("[data-quick-filter]").forEach((button) => {
    const selected = button.dataset.quickFilter === quickFilter;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  const groupButton = document.querySelector("#group-by-button");
  groupButton.querySelector("strong").textContent = GROUP_LABELS[groupByMode];
  groupButton.classList.toggle("active", groupByMode !== "none");
  groupButton.classList.toggle("open", filterPopover?.field === "group");
  const closedToggle = document.querySelector("#include-closed-toggle");
  closedToggle.classList.toggle("selected", includeClosedProjects);
  closedToggle.setAttribute("aria-pressed", String(includeClosedProjects));
  document.querySelectorAll("th[data-sort]").forEach((header) => {
    const sorted = tableSort?.key === header.dataset.sort;
    header.classList.toggle("sorted", sorted);
    header.setAttribute("aria-sort", sorted ? (tableSort.dir === "asc" ? "ascending" : "descending") : "none");
    header.querySelector(".sort-arrow").textContent = sorted ? (tableSort.dir === "asc" ? "▲" : "▼") : "";
  });
}

function riskFor(task) {
  if (["Concluída", "Cancelada"].includes(task.status)) return "ok";
  const distance = dateDistance(task.end);
  if (distance !== null && distance < 0) return "late";
  if (distance !== null && distance <= dueSoonDays()) return "soon";
  return "ok";
}

// Antecedência do aviso de prazo nas linhas: a mesma das notificações de atividades (ou 1 dia, se desligadas).
function dueSoonDays() {
  return notificationSettings.tasks.enabled ? notificationSettings.tasks.daysBefore : 1;
}

function dueSoonLabel(distance) {
  if (distance === 0) return "Vence hoje";
  if (distance === 1) return "Vence amanhã";
  return `Vence em ${distance} dias`;
}

// Horas sempre no formato brasileiro (2,5), com até 2 casas decimais.
function formatHours(value) {
  return Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

function hoursLabel(value) {
  return `${formatHours(value)} h`;
}

function sumEffort(list) {
  return list.reduce((total, task) => total + (Number(task.effort) || 0), 0);
}

// Sustentação e não planejada sem projeto sempre entram; com projeto relacionado, seguem a visibilidade dele.
function isTaskInProjects(task, projectIds) {
  const taskProject = projects.find((item) => item.name === task.project);
  const projectVisible = (taskProject && projectIds.has(taskProject.id)) || (task.projectLinks || []).some((id) => projectIds.has(id));
  return isPlannedWork(task) || taskProject ? Boolean(projectVisible) : true;
}

// Uma entrada por (atividade, grupo). A mesma atividade pode cair em mais de um grupo.
function buildGroupEntries(filtered) {
  const sortPosition = new Map(filtered.map((task, index) => [task.id, index]));
  let entries;
  if (groupByMode === "person") {
    entries = filtered.flatMap((task) => {
      if (task.executionType === "external") {
        const names = getTaskTeamNames(task);
        return (names.length ? names : ["Time externo sem atribuição"]).map((label) => ({ task, label, kind: "team", order: [1, label] }));
      }
      return task.people?.length
        ? task.people.map((label) => ({ task, label, kind: "person", order: [0, label] }))
        : [{ task, label: "Sem responsável", kind: "none", order: [2, ""] }];
    });
  } else if (groupByMode === "phase") {
    const selectedProject = projects.find((project) => project.name === tableFilters.project);
    entries = filtered.flatMap((task) => {
      const phaseEntries = getTaskPhaseEntries(task).filter((entry) => !selectedProject || entry.projectId === selectedProject.id);
      const uniqueEntries = [...new Map(phaseEntries.map((entry) => [`${entry.projectId}:${entry.phase}`, entry])).values()];
      if (!isProjectWork(task)) return [{ task, label: WORK_TYPES[taskWorkType(task)], kind: "phase", order: [projects.length, Object.keys(WORK_TYPES).indexOf(taskWorkType(task))] }];
      return (uniqueEntries.length ? uniqueEntries : [{ projectId: "", projectName: task.project, phase: "Sem fase" }]).map((entry) => {
        const phaseProject = projects.find((project) => project.id === entry.projectId);
        return {
          task,
          label: `${entry.projectName} · ${entry.phase}`,
          kind: "phase",
          order: [Math.max(0, projects.findIndex((project) => project.id === entry.projectId)), Math.max(0, (phaseProject?.phases || []).indexOf(entry.phase))],
        };
      });
    });
  } else if (groupByMode === "project") {
    const projectIds = tableProjectIds();
    entries = filtered.flatMap((task) => {
      const names = [...new Set([task.project, ...(task.projectLinks || []).map((id) => projects.find((project) => project.id === id)?.name)])]
        .filter((name) => name && projects.some((project) => project.name === name && projectIds.has(project.id)));
      return (names.length ? names : [task.project || "Sem projeto"]).map((label) => ({ task, label, kind: "project", order: [label] }));
    });
  } else if (groupByMode === "deadline") {
    entries = filtered.map((task) => ({ task, label: deadlineGroup(task), kind: "deadline", order: [DEADLINE_GROUPS.indexOf(deadlineGroup(task))] }));
  } else if (groupByMode === "workType") {
    entries = filtered.map((task) => ({ task, label: WORK_TYPES[taskWorkType(task)], kind: "workType", order: [Object.keys(WORK_TYPES).indexOf(taskWorkType(task))] }));
  } else if (groupByMode === "status") {
    entries = filtered.map((task) => ({ task, label: task.status, kind: "status", order: [statuses.indexOf(task.status)] }));
  } else {
    return filtered.map((task) => ({ task, label: null, kind: null }));
  }
  const compare = (first, second) => (typeof first === "number" ? first - second : String(first).localeCompare(String(second), "pt-BR"));
  return entries.sort((first, second) => {
    for (let index = 0; index < first.order.length; index += 1) {
      const result = compare(first.order[index], second.order[index]);
      if (result) return result;
    }
    // Dentro do grupo vale a ordenação escolhida na tabela.
    return sortPosition.get(first.task.id) - sortPosition.get(second.task.id);
  });
}

const GROUP_DUPLICATE_REASONS = {
  person: ["por ter mais de um responsável", "por terem mais de um responsável"],
  phase: ["por estar em mais de uma fase", "por estarem em mais de uma fase"],
  project: ["por estar compartilhada entre projetos", "por estarem compartilhadas entre projetos"],
};

function renderGroupNote(entries) {
  const note = document.querySelector("#group-note");
  const counts = new Map();
  if (GROUP_DUPLICATE_REASONS[groupByMode]) entries.forEach(({ task }) => counts.set(task.id, (counts.get(task.id) || 0) + 1));
  const repeated = [...counts.values()].filter((count) => count > 1).length;
  note.hidden = !repeated;
  if (!repeated) return;
  const [singular, plural] = GROUP_DUPLICATE_REASONS[groupByMode];
  note.textContent = repeated === 1
    ? `ⓘ 1 atividade aparece em mais de um grupo ${singular}.`
    : `ⓘ ${repeated} atividades aparecem em mais de um grupo ${plural}.`;
}

function groupHeadingTitle(kind, label) {
  if (kind === "team") return `Time: ${label}`;
  if (kind === "phase") return `Fase: ${label}`;
  if (kind === "project") {
    const plan = projects.find((project) => project.name === label);
    return plan ? `${isImprovement(plan) ? "Melhoria" : "Projeto"}: ${label}` : "Sem projeto ou melhoria";
  }
  if (kind === "status") return `Status: ${label}`;
  if (kind === "workType") return `Tipo: ${label}`;
  return label;
}

function getNotifications() {
  const open = tasks.filter((task) => !CLOSED_TASK_STATUSES.includes(task.status));
  const items = [];
  for (const task of open) {
    // Mostra o que vence dentro da antecedência configurada e o que já venceu e segue em aberto.
    if (notificationSettings.tasks.enabled && task.end && dateDistance(task.end) <= notificationSettings.tasks.daysBefore) items.push({ task, date: task.end, title: task.name, kind: "Atividade" });
    if (!notificationSettings.checklist.enabled) continue;
    for (const item of task.checklist || []) {
      if (item.due && !item.done && dateDistance(item.due) <= notificationSettings.checklist.daysBefore) items.push({ task, date: item.due, title: item.text, kind: "Checklist" });
    }
  }
  if (notificationSettings.absences.enabled) items.push(...absenceNotifications());
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

// Ausência próxima (ou em curso) de pessoa ativa com atividades pendentes no período.
function absenceNotifications() {
  const today = todayValue();
  return people.filter(isRegistryActive).flatMap((person) => (person.absences || [])
    .filter((absence) => absence?.start && absenceEnd(absence) >= today && dateDistance(absence.start) <= notificationSettings.absences.daysBefore)
    .map((absence) => {
      const affected = tasks.filter((task) => (task.people || []).includes(person.name) && taskAbsenceConflicts(task).some((item) => item.absence.id === absence.id));
      return affected.length ? { absence, person, affected, date: absence.start, title: `${person.name} · ${absenceLabel(absence)}`, kind: "Ausência" } : null;
    })
    .filter(Boolean));
}

function notificationDueLabel(date) {
  const distance = dateDistance(date);
  if (distance === 0) return "Vence hoje";
  if (distance === 1) return "Vence amanhã";
  if (distance > 1) return `Vence em ${distance} dias`;
  if (distance === -1) return "Venceu ontem";
  return `Venceu há ${-distance} dias`;
}

function isOnlyStatusVisible(status) {
  return visibleStatuses.size === 1 && visibleStatuses.has(status);
}

function renderMetrics() {
  const base = baseFilteredTasks();
  const visibleProjectIds = tableProjectIds();
  const projectIds = new Set(base.flatMap((task) => [projects.find((project) => project.name === task.project)?.id, ...(task.projectLinks || [])]).filter((id) => visibleProjectIds.has(id)));
  const inProgress = base.filter((task) => task.status === "Em andamento").length;
  const late = base.filter(isLateTask).length;
  const week = base.filter(dueThisWeek).length;
  const completed = base.filter((task) => task.status === "Concluída").length;
  const items = [
    { icon: "▦", value: projectIds.size, label: "Projetos e melhorias no recorte" },
    { icon: "↗", value: inProgress, label: "Em andamento", action: "status:Em andamento", selected: isOnlyStatusVisible("Em andamento") },
    { icon: "!", value: late, label: "Atrasadas", tone: late ? "red" : "", action: "quick:late", selected: quickFilter === "late" },
    { icon: "◷", value: week, label: "Vencem esta semana", tone: week ? "amber" : "", action: "quick:week", selected: quickFilter === "week" },
    { icon: "✓", value: completed, label: "Concluídas", action: "status:Concluída", selected: isOnlyStatusVisible("Concluída") },
  ];
  elements.metrics.innerHTML = items.map(({ icon, value, label, tone = "", action, selected }) => {
    const content = `<div class="metric-mark ${tone}">${icon}</div><div><div class="metric-value">${value}</div><div class="metric-label">${label}</div></div>`;
    if (!action) return `<div class="metric">${content}</div>`;
    const title = selected ? "Clique para remover este filtro" : `Filtrar a tabela: ${label.toLocaleLowerCase("pt-BR")}`;
    return `<button type="button" class="metric metric-action${selected ? " selected" : ""}" data-metric-action="${escapeHtml(action)}" aria-pressed="${selected}" title="${escapeHtml(title)}">${content}</button>`;
  }).join("");
  document.querySelector("#notification-count").textContent = String(getNotifications().length);
  document.querySelector("#blocks-count").textContent = String(tasks.filter((task) => task.status === "Bloqueada").length);
  if (currentView === "blocks") renderBlocksResults();
}

function filterFieldOptions(field) {
  if (field === "project") return projects.filter((project) => includeClosedProjects || project.status !== "Encerrado").sort((a, b) => planKind(a).localeCompare(planKind(b)) || a.name.localeCompare(b.name, "pt-BR")).map((project) => ({ value: project.name, label: `${project.name}${isImprovement(project) ? " · melhoria" : ""}${project.status === "Encerrado" ? " (encerrado)" : ""}` }));
  if (field === "product") return sortRegistry(products).map((product) => ({ value: product.id, label: isRegistryActive(product) ? product.name : `${product.name} (inativo)` }));
  if (field === "phase") return (projects.find((project) => project.name === tableFilters.project)?.phases || []).map((phase) => ({ value: phase, label: phase }));
  if (field === "person") return [{ value: NO_PERSON_FILTER, label: "Sem responsável" }, ...people.map((person) => person.name).sort((a, b) => a.localeCompare(b, "pt-BR")).map((name) => ({ value: name, label: name }))];
  if (field === "priority") return priorities.map((priority) => ({ value: priority, label: priority }));
  if (field === "workType") return Object.entries(WORK_TYPES).map(([value, label]) => ({ value, label }));
  if (field === "team") return [{ value: "internal", label: "Meu time" }, ...teams.map((team) => ({ value: team.id, label: team.name })).sort((first, second) => first.label.localeCompare(second.label, "pt-BR"))];
  return [];
}

// Descarta filtros que apontam para projetos, fases, pessoas ou times que não existem mais.
function sanitizeTableFilters() {
  ["project", "product", "phase", "team"].forEach((field) => {
    if (tableFilters[field] && !filterFieldOptions(field).some((option) => option.value === tableFilters[field])) tableFilters[field] = "";
  });
  MULTI_FILTER_FIELDS.forEach((field) => {
    const valid = new Set(filterFieldOptions(field).map((option) => option.value));
    multiFilters[field] = [...new Set(multiFilters[field])].filter((value) => valid.has(value));
  });
  const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!isDate(dueFilter.from)) dueFilter.from = "";
  if (!isDate(dueFilter.to)) dueFilter.to = "";
  if (dueFilter.from && dueFilter.to && dueFilter.from > dueFilter.to) [dueFilter.from, dueFilter.to] = [dueFilter.to, dueFilter.from];
  if (!["custom", ...Object.keys(DUE_PRESETS)].includes(dueFilter.mode) || (dueFilter.mode === "custom" && !dueFilter.from && !dueFilter.to)) Object.assign(dueFilter, { mode: "", from: "", to: "" });
  if (dueFilter.mode !== "custom") Object.assign(dueFilter, { from: "", to: "" });
}

function statusSummary() {
  if (isDefaultStatusSelection()) return "Em aberto";
  if (visibleStatuses.size === statuses.length) return "Todos";
  if (visibleStatuses.size === 0) return "Nenhum";
  if (visibleStatuses.size <= 2) return statuses.filter((status) => visibleStatuses.has(status)).join(", ");
  return `${visibleStatuses.size} de ${statuses.length}`;
}

function fullDateLabel(value) {
  return new Intl.DateTimeFormat("pt-BR").format(new Date(`${value}T12:00:00`));
}

function shortDateLabel(value) {
  // Sem o ano quando é o ano atual: 01/12 em vez de 01/12/2026.
  return value.slice(0, 4) === String(new Date().getFullYear()) ? fullDateLabel(value).slice(0, 5) : fullDateLabel(value);
}

function dueSummary() {
  if (dueFilter.mode !== "custom") return DUE_PRESETS[dueFilter.mode] || "";
  if (dueFilter.from && dueFilter.to) return `${shortDateLabel(dueFilter.from)} a ${shortDateLabel(dueFilter.to)}`;
  return dueFilter.from ? `a partir de ${shortDateLabel(dueFilter.from)}` : `até ${shortDateLabel(dueFilter.to)}`;
}

function multiFilterSummary(field) {
  const values = multiFilters[field];
  const options = filterFieldOptions(field);
  if (values.length <= 2) return options.filter((option) => values.includes(option.value)).map((option) => option.label).join(", ");
  if (field === "priority") return `${values.length} prioridades`;
  if (field === "workType") return `${values.length} tipos`;
  return values.includes(NO_PERSON_FILTER) ? `${values.length} opções` : `${values.length} pessoas`;
}

function filterValueLabel(field) {
  if (field === "status") return statusSummary();
  if (field === "due") return dueSummary();
  if (MULTI_FILTER_FIELDS.includes(field)) return multiFilterSummary(field);
  return filterFieldOptions(field).find((option) => option.value === tableFilters[field])?.label || tableFilters[field];
}

function availableFilterFields() {
  const selectedPlan = projects.find((project) => project.name === tableFilters.project);
  return FILTER_FIELDS.filter((field) => !isFilterFieldActive(field) && (field !== "phase" || (selectedPlan && !isImprovement(selectedPlan))) && (field !== "product" || products.length));
}

function renderFilterBar() {
  const chip = (field, removable) => {
    const label = `${FIELD_FILTER_LABELS[field]}: ${filterValueLabel(field)}`;
    return `<span class="filter-chip${filterPopover?.field === field ? " open" : ""}"><button type="button" class="filter-chip-main" data-filter-edit="${field}" title="Alterar ${escapeHtml(FIELD_FILTER_LABELS[field].toLocaleLowerCase("pt-BR"))}"><span class="filter-chip-key">${escapeHtml(FIELD_FILTER_LABELS[field])}:</span> ${escapeHtml(filterValueLabel(field))}</button>${removable ? `<button type="button" class="filter-chip-remove" data-filter-remove="${field}" aria-label="Remover filtro ${escapeHtml(label)}" title="Remover filtro">×</button>` : ""}</span>`;
  };
  const chips = [
    chip("status", !isDefaultStatusSelection()),
    ...FILTER_FIELDS.filter(isFilterFieldActive).map((field) => chip(field, true)),
    ...(["late", "week"].includes(quickFilter) ? [`<span class="filter-chip filter-chip-quick"><span class="filter-chip-main">${escapeHtml(QUICK_FILTERS[quickFilter])}</span><button type="button" class="filter-chip-remove" data-filter-remove="quick" aria-label="Remover filtro ${escapeHtml(QUICK_FILTERS[quickFilter])}" title="Remover filtro">×</button></span>`] : []),
  ];
  const addButton = availableFilterFields().length ? `<button type="button" class="add-filter-button${filterPopover?.field === "menu" ? " open" : ""}" data-filter-edit="menu" aria-haspopup="true">＋ Filtro</button>` : "";
  document.querySelector("#filter-chips").innerHTML = chips.join("") + addButton;
}

function filterPopoverContent(field) {
  if (field === "menu") {
    return `<div class="filter-popover-title">Filtrar por</div>${availableFilterFields().map((item) => `<button type="button" class="filter-option" data-filter-pick="${item}">${escapeHtml(FIELD_FILTER_LABELS[item])}</button>`).join("")}`;
  }
  if (field === "inline" && filterPopover.kind === "people") {
    // Pessoas alocadas: só pessoas cadastradas; inativas só aparecem se já estiverem alocadas (para poder remover).
    const task = tasks.find((item) => item.id === filterPopover.taskId);
    const assigned = task?.people || [];
    const options = people
      .filter((person) => isRegistryActive(person) || assigned.includes(person.name))
      .sort((first, second) => first.name.localeCompare(second.name, "pt-BR"));
    const search = options.length > 8 ? '<input type="search" class="filter-option-search" data-filter-search placeholder="Buscar pessoa" />' : "";
    const checks = options.map((person) => `<label class="filter-check" data-search-text="${escapeHtml(normalizeSearchText(person.name))}"><input type="checkbox" data-people-value="${escapeHtml(person.name)}" ${assigned.includes(person.name) ? "checked" : ""} /><span>${escapeHtml(person.name)}${isRegistryActive(person) ? "" : ' <small class="inactive-note">(inativa)</small>'}</span></label>`).join("");
    return `<div class="filter-popover-title">Pessoas alocadas</div>${search}<div class="filter-option-list">${checks || '<div class="filter-popover-note">Nenhuma pessoa ativa cadastrada. Cadastre em Pessoas.</div>'}</div>`;
  }
  if (field === "inline") {
    // Menu de status/prioridade aberto pela etiqueta de uma linha da tabela.
    const task = tasks.find((item) => item.id === filterPopover.taskId);
    const isStatus = filterPopover.kind === "status";
    const current = isStatus ? task?.status : (task?.priority || "Normal");
    const values = isStatus ? statuses : priorities;
    return `<div class="filter-popover-title">${isStatus ? "Alterar status" : "Alterar prioridade"}</div>${values.map((value) => `<button type="button" class="filter-option inline-option${current === value ? " selected" : ""}" data-inline-value="${escapeHtml(value)}"><span class="${isStatus ? `status-pill ${statusClass(value)}` : `priority-pill ${priorityClass(value)}`}">${escapeHtml(value)}</span></button>`).join("")}`;
  }
  if (field === "group") {
    return `<div class="filter-popover-title">Agrupar por</div>${Object.entries(GROUP_LABELS).map(([mode, label]) => `<button type="button" class="filter-option${groupByMode === mode ? " selected" : ""}" data-group-value="${mode}">${escapeHtml(label)}</button>`).join("")}`;
  }
  if (field === "status") {
    const allVisible = visibleStatuses.size === statuses.length;
    return `<div class="filter-popover-title">Status</div><label class="filter-check"><input type="checkbox" data-status-all ${allVisible ? "checked" : ""} /><span>Todos</span></label>${statuses.map((status) => `<label class="filter-check"><input type="checkbox" data-status-value="${escapeHtml(status)}" ${visibleStatuses.has(status) ? "checked" : ""} /><span class="status-pill ${statusClass(status)}">${escapeHtml(status)}</span></label>`).join("")}<button type="button" class="filter-popover-link" data-status-open>Somente em aberto</button>`;
  }
  if (field === "due") {
    const presets = Object.entries(DUE_PRESETS).map(([mode, label]) => `<button type="button" class="filter-option${dueFilter.mode === mode ? " selected" : ""}" data-due-preset="${mode}">${escapeHtml(label)}</button>`).join("");
    const custom = dueFilter.mode === "custom" ? dueFilter : { from: "", to: "" };
    return `<div class="filter-popover-title">Prazo (fim previsto)</div><div class="filter-option-list">${presets}</div><div class="filter-popover-subtitle">Personalizado</div><div class="filter-date-range"><label><span>De</span><input type="date" class="filter-date-input" data-due-date="from" value="${escapeHtml(custom.from)}" /></label><label><span>Até</span><input type="date" class="filter-date-input" data-due-date="to" value="${escapeHtml(custom.to)}" /></label></div><small class="filter-popover-note">Com um prazo escolhido, atividades sem data de fim não aparecem.</small>`;
  }
  const options = filterFieldOptions(field);
  if (MULTI_FILTER_FIELDS.includes(field)) {
    const search = options.length > 8 ? `<input type="search" class="filter-option-search" data-filter-search placeholder="Buscar ${escapeHtml(FIELD_FILTER_LABELS[field].toLocaleLowerCase("pt-BR"))}" />` : "";
    const checks = options.map((option) => `<label class="filter-check${option.value === NO_PERSON_FILTER ? " filter-check-special" : ""}" data-search-text="${escapeHtml(normalizeSearchText(option.label))}"><input type="checkbox" data-multi-value="${escapeHtml(option.value)}" ${multiFilters[field].includes(option.value) ? "checked" : ""} /><span${field === "priority" ? ` class="priority-pill ${priorityClass(option.value)}"` : field === "workType" ? ` class="work-type-tag work-type-${escapeHtml(option.value)}"` : ""}>${escapeHtml(option.label)}</span></label>`).join("");
    return `<div class="filter-popover-title">${escapeHtml(FIELD_FILTER_LABELS[field])}</div>${search}<div class="filter-option-list">${checks}</div>`;
  }
  const search = options.length > 8 ? `<input type="search" class="filter-option-search" data-filter-search placeholder="Buscar ${escapeHtml(FIELD_FILTER_LABELS[field].toLocaleLowerCase("pt-BR"))}" />` : "";
  const list = options.length
    ? options.map((option) => `<button type="button" class="filter-option${tableFilters[field] === option.value ? " selected" : ""}" data-filter-value="${escapeHtml(option.value)}" data-search-text="${escapeHtml(normalizeSearchText(option.label))}">${escapeHtml(option.label)}</button>`).join("")
    : `<div class="filter-popover-note">Nenhuma opção cadastrada.</div>`;
  return `<div class="filter-popover-title">${escapeHtml(FIELD_FILTER_LABELS[field])}</div>${search}<div class="filter-option-list">${list}</div>`;
}

function openFilterPopover(field, anchor, extra = {}) {
  const popover = document.querySelector("#filter-popover");
  filterPopover = { field, ...extra };
  popover.innerHTML = filterPopoverContent(field);
  popover.hidden = false;
  const rect = anchor.getBoundingClientRect();
  popover.style.top = `${rect.bottom + 6}px`;
  popover.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - popover.offsetWidth - 8))}px`;
  renderFilterBar();
  (popover.querySelector("[data-filter-search], .filter-option.selected, .filter-option, input") || popover).focus();
}

function closeFilterPopover() {
  if (!filterPopover) return;
  filterPopover = null;
  document.querySelector("#filter-popover").hidden = true;
  renderFilterBar();
  document.querySelector("#group-by-button").classList.remove("open");
}

function renderTable() {
  sanitizeTableFilters();
  renderFilterBar();
  renderMetrics();
  renderTableControls();
  saveTableFilters();
  const filtered = filteredTasks();
  elements.rows.innerHTML = "";
  elements.empty.classList.toggle("visible", filtered.length === 0);
  document.querySelector(".table-scroll table").classList.toggle("hidden", filtered.length === 0);
  document.querySelector("#row-count").textContent = `${filtered.length} ${filtered.length === 1 ? "atividade" : "atividades"}`;
  const visibleProjectIds = tableProjectIds();
  const totalInProjects = tasks.filter((task) => isTaskInProjects(task, visibleProjectIds)).length;
  document.querySelector("#footer-summary").textContent = `Mostrando ${filtered.length} de ${totalInProjects} ${totalInProjects === 1 ? "atividade" : "atividades"} · ${hoursLabel(sumEffort(filtered))}`;
  const entries = filtered.length ? buildGroupEntries(filtered) : [];
  renderGroupNote(entries);
  if (filtered.length === 0) return;

  const groupStats = new Map();
  entries.forEach(({ task, kind, label }) => {
    const key = `${kind}:${label}`;
    const stats = groupStats.get(key) || { count: 0, effort: 0 };
    stats.count += 1;
    stats.effort += Number(task.effort) || 0;
    groupStats.set(key, stats);
  });
  let lastGroup = "";
  for (const { task, label, kind } of entries) {
    const groupType = kind;
    const groupKey = `${kind}:${label}`;
    if (groupByMode !== "none" && groupKey !== lastGroup) {
      const { count, effort } = groupStats.get(groupKey);
      const collapsed = collapsedGroups.has(groupKey);
      const groupRow = document.createElement("tr");
      groupRow.className = `group-heading-row${collapsed ? " collapsed" : ""}`;
      groupRow.tabIndex = 0;
      groupRow.dataset.groupKey = groupKey;
      groupRow.setAttribute("aria-expanded", String(!collapsed));
      groupRow.title = collapsed ? "Expandir grupo" : "Recolher grupo";
      // Fase usa as iniciais da fase (o rótulo é "Projeto · Fase"); "Sem responsável" fica com um traço.
      const avatarText = kind === "none" ? "–" : initials(kind === "phase" ? label.split(" · ").pop() : label) || (kind === "team" ? "T" : "?");
      const avatar = kind === "status" ? `<span class="status-pill ${statusClass(label)}"></span>` : `<span class="group-heading-avatar">${escapeHtml(avatarText)}</span>`;
      groupRow.innerHTML = `<td colspan="10"><span class="group-heading-content"><span class="group-chevron" aria-hidden="true">${collapsed ? "▸" : "▾"}</span>${avatar}<strong>${escapeHtml(groupHeadingTitle(kind, label))}</strong><span class="group-heading-meta">${count} ${count === 1 ? "atividade" : "atividades"} · ${hoursLabel(effort)}</span></span></td>`;
      elements.rows.append(groupRow);
      lastGroup = groupKey;
    }
    if (collapsedGroups.has(groupKey)) continue;
    const deliverableLabels = taskDeliverableNames(task).map(escapeHtml).join(", ");
    const linkedProjects = (task.projectLinks || []).map((id) => projects.find((project) => project.id === id)?.name).filter(Boolean);
    const projectLabel = [task.project, ...linkedProjects].filter(Boolean).join(", ");
    const projectWork = isPlannedWork(task);
    const people = groupByMode === "person" && groupType === "person" ? [label] : task.executionType === "external" ? [] : task.people || [];
    const taskTeams = getTaskTeamNames(task);
    const taskPhases = [...new Set(getTaskPhaseEntries(task).map((entry) => entry.phase))];
    const risk = riskFor(task);
    const riskLabel = risk === "late" ? "Atrasada" : risk === "soon" ? dueSoonLabel(dateDistance(task.end)) : "";
    const row = document.createElement("tr");
    row.innerHTML = `
      <td class="task-name-cell"><span class="task-name-line"><span class="task-name" title="${escapeHtml(task.name)}">${escapeHtml(task.name)}</span>${renderWorkTypeMark(task)}${renderRecurrenceMark(task)}${renderHandoffWarning(task)}</span>${renderLinkedUnplanned(task)}${(task.checklist || []).length ? `<small class="checklist-progress" title="Itens do checklist concluídos">☑ ${task.checklist.filter((item) => item.done).length}/${task.checklist.length}${renderNextCheckpoint(task)}</small>` : ""}</td>
      <td>${projectWork
        ? `<span class="project-name" title="${escapeHtml(projectLabel)}">${escapeHtml(projectLabel)}</span><span class="deliverable-name">${deliverableLabels || (taskWorkType(task) === "improvement" ? "Melhoria de produto" : "Sem entregável")}${getTaskDeliverableIds(task).length > 1 || (task.projectLinks || []).length ? '<span class="shared-label">Compartilhado</span>' : ""}</span>`
        : projectLabel
          ? `<span class="project-name" title="${escapeHtml(projectLabel)}">${escapeHtml(projectLabel)}</span><span class="deliverable-name">${escapeHtml(WORK_TYPES[taskWorkType(task)])}</span>`
          : relatedSupportTask(task)
            ? `<span class="project-name" title="Relacionada a: ${escapeHtml(relatedSupportTask(task).name)}">Relacionada a: ${escapeHtml(relatedSupportTask(task).name)}</span><span class="deliverable-name">${escapeHtml(WORK_TYPES[taskWorkType(task)])}</span>`
            : `<span class="project-name work-type-label">${escapeHtml(WORK_TYPES[taskWorkType(task)])}</span>`}</td>
      <td><div class="phase-chip-list">${taskPhases.map((phase) => `<span class="phase-chip" title="${escapeHtml(phase)}">${escapeHtml(phase)}</span>`).join("") || "—"}</div></td>
      <td><div class="team-chip-list">${renderTaskTeamChips(task, taskTeams)}</div></td>
      <td>${task.executionType === "external" ? "" : `<button type="button" class="assignee-button" data-inline-edit="people" data-task-id="${escapeHtml(task.id)}" title="Alterar pessoas alocadas"><span class="assignee-list">${people.map((name) => { const away = absenceConflictsFor(task, name); const considered = !away && consideredAbsencesFor(task, name); return `<span class="assignee-chip${away ? " assignee-away" : ""}"${away ? ` title="Ausente no período: ${escapeHtml(away)}"` : considered ? ` title="${escapeHtml(considered)} já considerada no prazo"` : ""}><span class="assignee-avatar">${escapeHtml(initials(name))}</span>${escapeHtml(name)}${away ? '<span class="absence-flag" aria-label="Ausente no período">⚠</span>' : considered ? '<span class="absence-flag absence-considered-flag" aria-label="Ausência já considerada no prazo">✓</span>' : ""}</span>`; }).join("") || '<span class="assignee-add">＋ Alocar</span>'}</span></button>`}</td>
      <td><span class="date-range"><i class="risk-indicator${task.end ? ` risk-${risk}` : ""}"></i>${periodLabel(task)}${riskLabel ? `<span>${riskLabel}</span>` : ""}</span></td>
      <td><button type="button" class="status-pill pill-button ${statusClass(task.status)}" data-inline-edit="status" data-task-id="${escapeHtml(task.id)}" title="Alterar status">${escapeHtml(task.status)}</button>${renderStartReadiness(task)}</td>
      <td><button type="button" class="priority-pill pill-button ${priorityClass(task.priority)}" data-inline-edit="priority" data-task-id="${escapeHtml(task.id)}" title="Alterar prioridade">${escapeHtml(task.priority || "Normal")}</button></td>
      <td><span class="effort-value">${task.effort ? escapeHtml(Number.isFinite(Number(task.effort)) ? formatHours(task.effort) : task.effort) : "—"}</span> <span class="effort-unit">${task.effort ? "h" : ""}</span></td>
      <td>      <div class="row-action-group"><button class="row-actions delete-action" data-delete="${escapeHtml(task.id)}" title="Excluir atividade" aria-label="Excluir atividade">×</button></div></td>`;
          row.className = "task-row-clickable";
          row.tabIndex = 0;
          row.dataset.edit = task.id;
    elements.rows.append(row);
  }
        elements.rows.querySelectorAll("tr[data-edit]").forEach((row) => {
          row.addEventListener("click", (event) => { if (!event.target.closest("[data-delete], [data-inline-edit], [data-readiness-info]")) openTaskDialog(row.dataset.edit); });
          row.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target === row) openTaskDialog(row.dataset.edit); });
        });
  elements.rows.querySelectorAll("[data-delete]").forEach((button) => button.addEventListener("click", () => deleteTask(button.dataset.delete)));
  // No celular não há "passar o mouse": tocar no aviso mostra as atividades anteriores.
  elements.rows.querySelectorAll("[data-readiness-info]").forEach((button) => button.addEventListener("click", () => showToast(button.dataset.readinessInfo.replace(/\n/g, " — "))));
  elements.rows.querySelectorAll("[data-inline-edit]").forEach((button) => button.addEventListener("click", () => {
    const sameMenu = filterPopover?.field === "inline" && filterPopover.taskId === button.dataset.taskId && filterPopover.kind === button.dataset.inlineEdit;
    if (sameMenu) closeFilterPopover();
    else openFilterPopover("inline", button, { kind: button.dataset.inlineEdit, taskId: button.dataset.taskId });
  }));
  elements.rows.querySelectorAll("tr[data-group-key]").forEach((row) => {
    const toggle = () => {
      const key = row.dataset.groupKey;
      if (collapsedGroups.has(key)) collapsedGroups.delete(key);
      else collapsedGroups.add(key);
      renderTable();
      elements.rows.querySelector(`tr[data-group-key="${CSS.escape(key)}"]`)?.focus();
    };
    row.addEventListener("click", toggle);
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      toggle();
    });
  });
}

async function deleteTask(taskId) {
  const task = tasks.find((item) => item.id === taskId);
  if (!task) return;
  const shared = (task.projectLinks || []).length || (task.sharedDeliverableIds || []).length;
  const scope = shared ? "Ela está compartilhada entre planos." : ""; 
  if (!await askConfirm("Excluir atividade", `Excluir a atividade “${task.name}”? ${scope} Esta ação não pode ser desfeita.`, { confirmLabel: "Excluir", cancelLabel: "Cancelar" })) return;
  tasks = tasks.filter((item) => item.id !== taskId);
  // Religa as pontas: cada atividade anterior passa a levar aos destinos da excluída, se ainda não houver caminho até eles
  const taskNodeId = `task:${taskId}`;
  const incoming = graphEdges.filter((edge) => edge.target === taskNodeId && edge.source !== taskNodeId && !edge.source.startsWith("phase:"));
  const outgoing = graphEdges.filter((edge) => edge.source === taskNodeId && edge.target !== taskNodeId);
  graphEdges = graphEdges.filter((edge) => edge.source !== taskNodeId && edge.target !== taskNodeId);
  for (const inEdge of incoming) {
    for (const outEdge of outgoing) {
      const sourceId = inEdge.source;
      const targetId = outEdge.target;
      if (sourceId === targetId || hasGraphPath(sourceId, targetId, graphEdges)) continue;
      if (targetId.startsWith("deliverable:")) {
        const sourceTask = tasks.find((item) => `task:${item.id}` === sourceId);
        if (!sourceTask || !getTaskDeliverableIds(sourceTask).includes(targetId.slice("deliverable:".length))) continue;
        graphEdges.push({ source: sourceId, target: targetId, blocking: false, userCreated: true, relation: "task-deliverable" });
      } else if (targetId.startsWith("task:")) {
        graphEdges.push({ source: sourceId, target: targetId, blocking: inEdge.blocking === true, userCreated: true });
      }
    }
  }
  for (const positionId of Object.keys(graphPositions)) {
    if (positionId === `task:${taskId}` || positionId.startsWith(`task:${taskId}:phase:`) || positionId.startsWith(`task:${taskId}:path:`)) delete graphPositions[positionId];
  }
  saveAll();
  renderMetrics();
  renderTable();
  if (currentView === "flowchart") renderFlowchart();
  showToast("Atividade excluída.");
}

async function deleteProject(projectId) {
  const project = projects.find((item) => item.id === projectId);
  if (!project) return;
  const projectDeliverableIds = new Set(deliverables.filter((item) => item.projectId === projectId).map((item) => item.id));
  const associatedTasks = tasks.filter((task) => task.project === project.name || (task.projectLinks || []).includes(projectId));
  const tasksToDelete = associatedTasks.filter((task) => isPlannedWork(task) && task.project === project.name
    && !(task.projectLinks || []).some((id) => id !== projectId && projects.some((item) => item.id === id)));
  const taskIdsToTransfer = new Set(associatedTasks.filter((task) => !tasksToDelete.includes(task)).map((task) => task.id));
  const unplannedToKeep = associatedTasks.filter((task) => !isPlannedWork(task)).length;
  const noun = isImprovement(project) ? "a melhoria" : "o projeto";
  const tasksToTransfer = associatedTasks.length - tasksToDelete.length - unplannedToKeep;
  const confirmed = await askConfirm(isImprovement(project) ? "Excluir melhoria" : "Excluir projeto", `Excluir ${noun} “${project.name}”? ${projectDeliverableIds.size} entregáveis serão removidos; ${tasksToDelete.length} atividades exclusivas serão excluídas${tasksToTransfer ? ` e ${tasksToTransfer} atividades compartilhadas serão mantidas nos projetos restantes` : ""}${unplannedToKeep ? `; ${unplannedToKeep} ${unplannedToKeep === 1 ? "atividade não planejada relacionada será mantida" : "atividades não planejadas relacionadas serão mantidas"}, sem relação` : ""}. Esta ação não pode ser desfeita.`, { confirmLabel: "Excluir", cancelLabel: "Cancelar" });
  if (!confirmed) return;

  const deletedTaskIds = new Set(tasksToDelete.map((task) => task.id));
  tasks = tasks.filter((task) => !deletedTaskIds.has(task.id)).map((task) => {
    const remainingProjectLinks = [...new Set((task.projectLinks || []).filter((id) => id !== projectId && projects.some((item) => item.id === id)))];
    const remainingDeliverableIds = getTaskDeliverableIds(task).filter((id) => !projectDeliverableIds.has(id));
    let primaryProject = !isPlannedWork(task) && task.project === project.name ? "" : task.project;
    let nextProjectLinks = remainingProjectLinks;
    if (isPlannedWork(task) && task.project === project.name && remainingProjectLinks.length) {
      const newPrimary = projects.find((item) => item.id === remainingProjectLinks[0]);
      if (newPrimary) {
        primaryProject = newPrimary.name;
        nextProjectLinks = remainingProjectLinks.filter((id) => id !== newPrimary.id);
      }
    }
    return {
      ...task,
      project: primaryProject,
      projectLinks: nextProjectLinks,
      deliverableId: remainingDeliverableIds[0] || "",
      sharedDeliverableIds: remainingDeliverableIds.slice(1),
    };
  });

  deliverables = deliverables.filter((item) => item.projectId !== projectId);
  projects = projects.filter((item) => item.id !== projectId);
  graphEdges = graphEdges.filter((edge) => {
    const removedNode = (nodeId) => nodeId === `project:${projectId}`
      || (nodeId.startsWith("deliverable:") && projectDeliverableIds.has(nodeId.slice("deliverable:".length)))
      || (nodeId.startsWith("task:") && deletedTaskIds.has(nodeId.slice("task:".length).split(":path:")[0].split(":phase:")[0]));
    return !removedNode(edge.source) && !removedNode(edge.target);
  });
  for (const positionId of Object.keys(graphPositions)) {
    if (positionId === `project:${projectId}`
      || (positionId.startsWith("deliverable:") && projectDeliverableIds.has(positionId.slice("deliverable:".length)))
      || (positionId.startsWith("task:") && (deletedTaskIds.has(positionId.slice("task:".length).split(":path:")[0].split(":phase:")[0])
        || taskIdsToTransfer.has(positionId.slice("task:".length).split(":path:")[0].split(":phase:")[0])))) delete graphPositions[positionId];
  }
  if (selectedFlowProjectId === projectId) selectedFlowProjectId = "";
  saveAll();
  renderMetrics();
  renderTable();
  if (currentView === "flowchart") renderFlowchart();
  else renderSecondary(currentView);
  showToast(`${isImprovement(project) ? "Melhoria excluída" : "Projeto excluído"}. ${tasksToTransfer ? `${tasksToTransfer} atividades compartilhadas foram mantidas.` : ""}`);
}

async function deleteDeliverable(deliverableId) {
  const deliverable = deliverables.find((item) => item.id === deliverableId);
  if (!deliverable) return;
  if (!await askConfirm("Remover do fluxograma", `Remover “${deliverable.name}” do fluxograma? O entregável continuará cadastrado no projeto.`, { confirmLabel: "Remover", cancelLabel: "Cancelar" })) return;
  deliverables = deliverables.map((item) => item.id === deliverableId ? { ...item, hiddenFromFlowchart: true } : item);
  saveAll();
  renderFlowchart();
  showToast("Entregável removido do fluxograma; cadastro do projeto preservado.");
}

// ===== Tela Bloqueios: atividades bloqueadas agora e bloqueios resolvidos nos últimos 30 dias =====
const BLOCK_NO_REASON = "__sem-motivo";
const BLOCK_RESOLVED_DAYS = 30;
const BLOCK_ORIGIN_TYPES = { project: "Projeto", improvement: "Melhoria", support: "Sustentação interna", unplanned: "Não planejada" };

// Origem da atividade: tipo de trabalho e a que ela pertence (a não planejada mostra o vínculo, ou "sem vínculo").
function blockOrigin(task) {
  const type = taskWorkType(task);
  const plan = projects.find((item) => item.name === task.project);
  if (type === "support") return { type, label: BLOCK_ORIGIN_TYPES.support };
  if (type === "unplanned") {
    const related = relatedSupportTask(task)?.name || plan?.name || "";
    return { type, label: `${BLOCK_ORIGIN_TYPES.unplanned} · ${related ? `ligada a ${related}` : "sem vínculo"}` };
  }
  return { type, label: [BLOCK_ORIGIN_TYPES[type] || BLOCK_ORIGIN_TYPES.project, plan?.name || task.project].filter(Boolean).join(" · ") };
}

// Responsáveis: pessoas do meu time ou os times externos; a chave identifica cada um no filtro.
function blockResponsibles(task) {
  if (task.executionType === "external") return (task.teamIds || []).map((id) => ({ key: `team:${id}`, name: teams.find((team) => team.id === id)?.name })).filter((item) => item.name);
  return (task.people || []).map((name) => ({ key: `person:${name.toLocaleLowerCase("pt-BR")}`, name }));
}

const blockReasonKey = (block) => block?.reason || BLOCK_NO_REASON;
const blockReasonGroupLabel = (key) => key === BLOCK_NO_REASON ? "Motivo não informado" : key;

function blockOpenItems() {
  return tasks.filter((task) => task.status === "Bloqueada").map((task) => {
    const block = currentBlock(task);
    return { task, block, days: block?.since ? blockDays(block.since) : null };
  });
}

function blockResolvedItems() {
  const limit = localDateValue(new Date(Date.now() - BLOCK_RESOLVED_DAYS * 86400000));
  return tasks.flatMap((task) => (task.blocks || []).filter((block) => block.until && block.until >= limit)
    .map((block) => ({ task, block, days: blockDays(block.since, block.until) })));
}

function blockFilterActive(filter) {
  return Boolean(filter.reasons.length || filter.waitingOn.trim() || filter.responsible || filter.origin || filter.plan);
}

function matchesBlockFilter(item, filter) {
  if (filter.reasons.length && !filter.reasons.includes(blockReasonKey(item.block))) return false;
  const query = normalizeSearchText(filter.waitingOn.trim());
  if (query && !normalizeSearchText(item.block?.waitingOn || "").includes(query)) return false;
  if (filter.responsible && !blockResponsibles(item.task).some((person) => person.key === filter.responsible)) return false;
  if (filter.origin && taskWorkType(item.task) !== filter.origin) return false;
  if (filter.plan && !taskPlanIds(item.task).has(filter.plan)) return false;
  return true;
}

// Cor dos dias parados: só na tela Bloqueios, pelas faixas das Configurações.
function blockDaysTone(days) {
  if (days === null) return "";
  if (days >= blockSettings.criticalDays) return " is-critical";
  if (days >= blockSettings.warnDays) return " is-warn";
  return "";
}

const daysText = (days) => `${days} ${days === 1 ? "dia" : "dias"}`;
const sameBlockFilter = (first, second) => JSON.stringify(normalizeBlockFilter(first)) === JSON.stringify(normalizeBlockFilter(second));

function saveBlockSettings(changes) {
  blockSettings = normalizeBlockSettings({ ...blockSettings, ...changes });
  localStorage.setItem(BLOCK_SETTINGS_KEY, JSON.stringify(blockSettings));
}

function blockFilterOptions() {
  const all = [...blockOpenItems(), ...blockResolvedItems()];
  const responsibles = new Map();
  all.forEach(({ task }) => blockResponsibles(task).forEach((person) => responsibles.set(person.key, person.name)));
  // Pessoa ou time do filtro salvo continua na lista, mesmo sem bloqueios no momento.
  const current = blockSettings.filter.responsible;
  if (current && !responsibles.has(current)) {
    const [kind, value] = [current.slice(0, current.indexOf(":")), current.slice(current.indexOf(":") + 1)];
    responsibles.set(current, kind === "team" ? teams.find((team) => team.id === value)?.name || "Time removido" : people.find((person) => person.name.toLocaleLowerCase("pt-BR") === value)?.name || value);
  }
  const plans = projects.filter((project) => project.status !== "Encerrado" || project.id === blockSettings.filter.plan)
    .sort((first, second) => planKind(first).localeCompare(planKind(second)) || first.name.localeCompare(second.name, "pt-BR"));
  return {
    responsibles: [...responsibles].sort((first, second) => first[1].localeCompare(second[1], "pt-BR")),
    plans,
  };
}

function renderBlocksView(target) {
  const { filter, views, viewId, tab } = blockSettings;
  const { responsibles, plans } = blockFilterOptions();
  const option = (value, label, selected) => `<option value="${escapeHtml(value)}" ${selected ? "selected" : ""}>${escapeHtml(label)}</option>`;
  const reasonChip = (key) => `<button type="button" class="quick-filter-chip${filter.reasons.includes(key) ? " selected" : ""}" data-block-reason-filter="${escapeHtml(key)}" aria-pressed="${filter.reasons.includes(key)}">${escapeHtml(blockReasonGroupLabel(key))}</button>`;
  const tabButton = (key, label, count) => `<button class="project-tab${tab === key ? " active" : ""}" type="button" role="tab" data-blocks-tab="${key}" aria-selected="${tab === key}">${label} <span class="people-tab-count" data-blocks-tab-count="${key}">${count}</span></button>`;
  target.innerHTML = `<div class="blocks-view">
    <div class="project-tabs people-tabs" role="tablist" aria-label="Bloqueios">${tabButton("open", "Bloqueadas agora", 0)}${tabButton("resolved", `Resolvidos (${BLOCK_RESOLVED_DAYS} dias)`, 0)}</div>
    <div class="blocks-views-bar">
      <label class="blocks-view-select"><span>Visão</span><select id="blocks-view-select">${option("", "Nenhuma visão salva", !viewId)}${views.map((view) => option(view.id, view.name, view.id === viewId)).join("")}</select></label>
      <span class="blocks-view-modified" id="blocks-view-modified" hidden>alterada</span>
      <button type="button" class="button button-secondary button-small" id="blocks-view-save">Salvar visão</button>
      <button type="button" class="button button-secondary button-small" id="blocks-view-update" hidden>Atualizar visão</button>
      <button type="button" class="button button-secondary button-small" id="blocks-view-rename" hidden>Renomear</button>
      <button type="button" class="button button-secondary button-small" id="blocks-view-delete" hidden>Excluir</button>
    </div>
    <div class="blocks-filters">
      <div class="blocks-filter-reasons" role="group" aria-label="Motivo"><span class="blocks-filter-label">Motivo</span>${[...BLOCK_REASONS, BLOCK_NO_REASON].map(reasonChip).join("")}</div>
      <div class="blocks-filter-fields">
        <label class="blocks-filter-field"><span>Com quem</span><input id="blocks-filter-waiting" type="search" placeholder="Buscar" value="${escapeHtml(filter.waitingOn)}" /></label>
        <label class="blocks-filter-field"><span>Responsável</span><select id="blocks-filter-responsible">${option("", "Todos", !filter.responsible)}${responsibles.map(([key, name]) => option(key, name, key === filter.responsible)).join("")}</select></label>
        <label class="blocks-filter-field"><span>Origem</span><select id="blocks-filter-origin">${option("", "Todas", !filter.origin)}${Object.entries(BLOCK_ORIGIN_TYPES).map(([key, label]) => option(key, label, key === filter.origin)).join("")}</select></label>
        <label class="blocks-filter-field"><span>Projeto/Melhoria</span><select id="blocks-filter-plan">${option("", "Todos", !filter.plan)}${plans.map((project) => option(project.id, `${project.name}${isImprovement(project) ? " · melhoria" : ""}${project.status === "Encerrado" ? " (encerrado)" : ""}`, project.id === filter.plan)).join("")}</select></label>
        <button type="button" class="button button-secondary button-small" id="blocks-filter-clear">Limpar filtros</button>
      </div>
    </div>
    <div id="blocks-results"></div>
  </div>`;
  const setFilter = (changes) => {
    saveBlockSettings({ filter: { ...blockSettings.filter, ...changes } });
    renderBlocksResults();
  };
  target.querySelectorAll("[data-blocks-tab]").forEach((button) => button.addEventListener("click", () => {
    saveBlockSettings({ tab: button.dataset.blocksTab });
    renderBlocksView(target);
  }));
  target.querySelectorAll("[data-block-reason-filter]").forEach((button) => button.addEventListener("click", () => {
    const key = button.dataset.blockReasonFilter;
    const reasons = blockSettings.filter.reasons.includes(key) ? blockSettings.filter.reasons.filter((item) => item !== key) : [...blockSettings.filter.reasons, key];
    button.classList.toggle("selected", reasons.includes(key));
    button.setAttribute("aria-pressed", String(reasons.includes(key)));
    setFilter({ reasons });
  }));
  target.querySelector("#blocks-filter-waiting").addEventListener("input", (event) => setFilter({ waitingOn: event.target.value }));
  target.querySelector("#blocks-filter-responsible").addEventListener("change", (event) => setFilter({ responsible: event.target.value }));
  target.querySelector("#blocks-filter-origin").addEventListener("change", (event) => setFilter({ origin: event.target.value }));
  target.querySelector("#blocks-filter-plan").addEventListener("change", (event) => setFilter({ plan: event.target.value }));
  target.querySelector("#blocks-filter-clear").addEventListener("click", () => {
    saveBlockSettings({ filter: normalizeBlockFilter({}) });
    renderBlocksView(target);
  });
  // Visões salvas: escolher aplica o filtro gravado; o filtro atual pode virar uma visão nova ou atualizar a escolhida.
  target.querySelector("#blocks-view-select").addEventListener("change", (event) => {
    const view = blockSettings.views.find((item) => item.id === event.target.value);
    saveBlockSettings({ viewId: view?.id || "", filter: view ? view.filter : blockSettings.filter });
    renderBlocksView(target);
  });
  const askViewName = async (title, initial = "") => {
    const name = (await askText(title, "Nome da visão", initial, { required: true }))?.trim();
    if (!name) return "";
    if (blockSettings.views.some((view) => view.id !== (initial ? blockSettings.viewId : "") && sameRegistryName(view.name, name))) {
      showToast("Já existe uma visão com esse nome.");
      return "";
    }
    return name;
  };
  target.querySelector("#blocks-view-save").addEventListener("click", async () => {
    const name = await askViewName("Salvar visão");
    if (!name) return;
    const view = { id: crypto.randomUUID(), name, filter: blockSettings.filter };
    saveBlockSettings({ views: [...blockSettings.views, view], viewId: view.id });
    renderBlocksView(target);
    showToast(`Visão “${name}” salva.`);
  });
  target.querySelector("#blocks-view-update").addEventListener("click", () => {
    saveBlockSettings({ views: blockSettings.views.map((view) => view.id === blockSettings.viewId ? { ...view, filter: blockSettings.filter } : view) });
    renderBlocksResults();
    showToast("Visão atualizada com o filtro atual.");
  });
  target.querySelector("#blocks-view-rename").addEventListener("click", async () => {
    const current = blockSettings.views.find((view) => view.id === blockSettings.viewId);
    if (!current) return;
    const name = await askViewName("Renomear visão", current.name);
    if (!name) return;
    saveBlockSettings({ views: blockSettings.views.map((view) => view.id === current.id ? { ...view, name } : view) });
    renderBlocksView(target);
  });
  target.querySelector("#blocks-view-delete").addEventListener("click", async () => {
    const current = blockSettings.views.find((view) => view.id === blockSettings.viewId);
    if (!current || !await askConfirm("Excluir visão", `Excluir a visão “${current.name}”? O filtro atual continua aplicado.`, { confirmLabel: "Excluir", cancelLabel: "Cancelar" })) return;
    saveBlockSettings({ views: blockSettings.views.filter((view) => view.id !== current.id), viewId: "" });
    renderBlocksView(target);
  });
  renderBlocksResults();
}

// Resumo, grupos por motivo e situação das visões; redesenhado a cada mudança de filtro ou de dados.
function renderBlocksResults() {
  const container = document.querySelector("#blocks-results");
  if (!container) return;
  const { filter, tab } = blockSettings;
  const open = blockOpenItems().filter((item) => matchesBlockFilter(item, filter));
  const resolved = blockResolvedItems().filter((item) => matchesBlockFilter(item, filter));
  document.querySelector('[data-blocks-tab-count="open"]').textContent = String(open.length);
  document.querySelector('[data-blocks-tab-count="resolved"]').textContent = String(resolved.length);
  const view = blockSettings.views.find((item) => item.id === blockSettings.viewId);
  document.querySelector("#blocks-view-modified").hidden = !view || sameBlockFilter(view.filter, filter);
  document.querySelector("#blocks-view-update").hidden = !view || sameBlockFilter(view.filter, filter);
  document.querySelector("#blocks-view-rename").hidden = !view;
  document.querySelector("#blocks-view-delete").hidden = !view;
  document.querySelector("#blocks-filter-clear").disabled = !blockFilterActive(filter);
  const items = tab === "resolved" ? resolved : open;
  const metric = (icon, value, label, tone = "") => `<div class="metric"><div class="metric-mark ${tone}">${icon}</div><div><div class="metric-value">${value}</div><div class="metric-label">${label}</div></div></div>`;
  const groups = new Map();
  items.forEach((item) => {
    const key = blockReasonKey(item.block);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });
  const knownDays = (list) => list.filter((item) => item.days !== null).map((item) => item.days);
  const sum = (values) => values.reduce((total, value) => total + value, 0);
  const average = (values) => values.length ? Math.round(sum(values) / values.length) : 0;
  let summary = "";
  let ordered = [];
  if (tab === "open") {
    const days = knownDays(items);
    const critical = days.filter((value) => value >= blockSettings.criticalDays).length;
    const frequent = [...groups].filter(([key]) => key !== BLOCK_NO_REASON).sort((first, second) => second[1].length - first[1].length)[0];
    summary = metric("⊘", items.length, items.length === 1 ? "Bloqueada" : "Bloqueadas")
      + metric("!", critical, `Críticas (${blockSettings.criticalDays}+ dias)`, critical ? "red" : "")
      + metric("◷", days.length ? daysText(Math.max(...days)) : "—", "Parada há mais tempo")
      + metric("≡", frequent ? `${escapeHtml(frequent[0])}` : "—", frequent ? `Motivo mais frequente (${frequent[1].length})` : "Motivo mais frequente");
    // Grupos: mais dias parados somados primeiro; sem motivo no fim. Dentro do grupo, a parada há mais tempo primeiro.
    ordered = [...groups].sort((first, second) => (first[0] === BLOCK_NO_REASON) - (second[0] === BLOCK_NO_REASON) || sum(knownDays(second[1])) - sum(knownDays(first[1])))
      .map(([key, list]) => [key, list.sort((first, second) => (second.days ?? -1) - (first.days ?? -1))]);
  } else {
    const days = knownDays(items);
    summary = metric("✓", items.length, items.length === 1 ? "Bloqueio resolvido" : "Bloqueios resolvidos")
      + metric("◷", days.length ? daysText(average(days)) : "—", "Tempo médio parada")
      + metric("↑", days.length ? daysText(Math.max(...days)) : "—", "Maior tempo parada");
    // Grupos: mais resolvidos primeiro. Dentro do grupo, o desbloqueio mais recente primeiro.
    ordered = [...groups].sort((first, second) => second[1].length - first[1].length || average(knownDays(second[1])) - average(knownDays(first[1])))
      .map(([key, list]) => [key, list.sort((first, second) => second.block.until.localeCompare(first.block.until))]);
  }
  const cell = (value) => `<td>${value ? escapeHtml(value) : '<span class="muted-dash">—</span>'}</td>`;
  const nameCell = (task) => `<td class="blocks-task-name"><strong>${escapeHtml(task.name)}</strong>${taskWorkType(task) === "unplanned" ? ' <span class="blocks-tag">Não planejada</span>' : ""}</td>`;
  const responsibleText = (task) => blockResponsibles(task).map((person) => person.name).join(", ");
  const openRow = ({ task, block, days }) => `<tr data-blocks-open-task="${escapeHtml(task.id)}" tabindex="0">${nameCell(task)}${cell(blockOrigin(task).label)}${cell(responsibleText(task))}${cell(block?.waitingOn)}<td>${block?.since ? `${escapeHtml(formatCompletionDate(block.since))} · <span class="blocks-days${blockDaysTone(days)}">${daysText(days)}</span>` : '<span class="muted-dash">—</span>'}</td>${cell(block?.detail)}${cell(taskWorkType(task) === "unplanned" ? task.requester : "")}</tr>`;
  const resolvedRow = ({ task, block, days }) => `<tr data-blocks-open-task="${escapeHtml(task.id)}" tabindex="0">${nameCell(task)}${cell(blockOrigin(task).label)}${cell(block.waitingOn)}<td>${escapeHtml(formatCompletionDate(block.since))} a ${escapeHtml(formatCompletionDate(block.until))}</td><td><span class="blocks-days${blockDaysTone(days)}">${daysText(days)}</span></td>${cell(block?.detail)}</tr>`;
  const head = tab === "open"
    ? "<th>Atividade</th><th>Origem</th><th>Responsáveis</th><th>Com quem</th><th>Parada desde</th><th>Detalhe</th><th>Solicitante</th>"
    : "<th>Atividade</th><th>Origem</th><th>Com quem</th><th>Período</th><th>Dias parada</th><th>Detalhe</th>";
  const groupMeta = (key, list) => {
    const count = `${list.length} ${tab === "open" ? (list.length === 1 ? "atividade" : "atividades") : (list.length === 1 ? "resolvido" : "resolvidos")}`;
    const days = knownDays(list);
    if (!days.length) return key === BLOCK_NO_REASON && tab === "open" ? `${count} · bloqueadas antes do registro do motivo` : count;
    return tab === "open" ? `${count} · mais antiga há ${daysText(Math.max(...days))}` : `${count} · tempo médio ${daysText(average(days))}`;
  };
  const emptyText = tab === "open"
    ? (blockFilterActive(filter) ? "Nenhuma atividade bloqueada com este filtro." : "Nenhuma atividade bloqueada no momento.")
    : (blockFilterActive(filter) ? "Nenhum bloqueio resolvido com este filtro." : `Nenhum bloqueio resolvido nos últimos ${BLOCK_RESOLVED_DAYS} dias.`);
  container.innerHTML = `<div class="metric-strip blocks-summary${tab === "resolved" ? " is-resolved" : ""}">${summary}</div>
    ${ordered.length ? ordered.map(([key, list]) => `<section class="blocks-group"><h3>${escapeHtml(blockReasonGroupLabel(key))} <small>${escapeHtml(groupMeta(key, list))}</small></h3>
      <div class="blocks-table-wrap"><table class="blocks-table${tab === "resolved" ? " is-resolved" : ""}"><thead><tr>${head}</tr></thead><tbody>${list.map(tab === "open" ? openRow : resolvedRow).join("")}</tbody></table></div></section>`).join("")
      : `<p class="blocks-empty">${emptyText}</p>`}`;
  container.querySelectorAll("[data-blocks-open-task]").forEach((row) => {
    row.addEventListener("click", () => openTaskDialog(row.dataset.blocksOpenTask));
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter") openTaskDialog(row.dataset.blocksOpenTask);
    });
  });
}

// Configurações: faixas de cor dos dias parados (valem só para a tela Bloqueios).
function renderBlockSettings(target) {
  const section = document.createElement("section");
  section.className = "team-settings block-settings";
  section.innerHTML = `<div class="team-settings-heading"><div><h2>Tela Bloqueios: cores dos dias parados</h2><p><strong>Vale só para a tela Bloqueios.</strong> As demais telas e os PDFs não usam essas cores.</p></div></div>
    <div class="block-settings-rows">
      <label class="notification-days"><span class="blocks-days is-warn">Amarelo</span> a partir de <input type="number" min="1" max="364" data-block-setting="warnDays" value="${blockSettings.warnDays}" /> dias parada</label>
      <label class="notification-days"><span class="blocks-days is-critical">Vermelho</span> a partir de <input type="number" min="2" max="365" data-block-setting="criticalDays" value="${blockSettings.criticalDays}" /> dias parada</label>
    </div>
    <small class="field-note">Abaixo do amarelo, os dias aparecem sem cor. O vermelho precisa ser maior que o amarelo.</small>`;
  target.querySelector(".settings-actions").before(section);
  section.querySelectorAll("[data-block-setting]").forEach((input) => input.addEventListener("change", () => {
    const key = input.dataset.blockSetting;
    const value = Number(input.value);
    const next = { warnDays: blockSettings.warnDays, criticalDays: blockSettings.criticalDays, [key]: value };
    if (!Number.isInteger(value) || value < 1 || value > 365 || next.criticalDays <= next.warnDays) {
      input.value = String(blockSettings[key]);
      showToast("Use dias inteiros, com o vermelho maior que o amarelo.");
      return;
    }
    saveBlockSettings(next);
    showToast("Cores da tela Bloqueios atualizadas.");
  }));
}

function renderSecondary(view) {
  const target = document.querySelector(`#${view}-view`);
  if (view === "projects") {
    renderPlanList(target, "project");
  } else if (view === "improvements") {
    if (improvementsTab === "products") renderProductList(target);
    else renderPlanList(target, "improvement");
  } else if (view === "people") {
    renderPeopleView(target);
  } else if (view === "blocks") {
    renderBlocksView(target);
  } else if (view === "notifications") {
    const upcoming = getNotifications();
    const notificationsOff = !notificationSettings.tasks.enabled && !notificationSettings.checklist.enabled && !notificationSettings.absences.enabled;
    const absenceRow = ({ person, absence, affected, title }) => {
      const distance = dateDistance(absence.start);
      const when = distance <= 0 ? "Ausente agora" : distance === 1 ? "Sai amanhã" : `Sai em ${distance} dias`;
      return `<div class="secondary-row"><div><strong>${escapeHtml(title)}</strong><small>${affected.length} ${affected.length === 1 ? "atividade pendente" : "atividades pendentes"} no período: ${affected.map((task) => escapeHtml(task.name)).join(", ")}</small></div><span class="status-pill status-blocked">${when}</span></div>`;
    };
    const emptyMessage = notificationsOff ? "As notificações estão desligadas. Ative-as em Configurações e backup." : "Nenhum lembrete próximo no momento.";
    target.innerHTML = `<div class="secondary-list">${upcoming.length ? upcoming.map((item) => item.kind === "Ausência" ? absenceRow(item) : (({ task, date, title, kind }) => `<div class="secondary-row"><div><strong>${escapeHtml(title)}</strong><small>${kind === "Checklist" ? `Checklist da atividade “${escapeHtml(task.name)}” · ` : ""}${escapeHtml(task.project)} · ${(task.people || []).map(escapeHtml).join(", ") || "Sem responsável"}</small></div><span class="status-pill ${dateDistance(date) < 0 ? "status-overdue" : "status-blocked"}">${notificationDueLabel(date)}</span></div>`)(item)).join("") : `<div class="secondary-empty">${emptyMessage}</div>`}</div>`;
  } else if (view === "settings") {
    target.innerHTML = `<div class="secondary-list"><div class="secondary-row"><div><strong>Backup dos dados</strong><small>Atividades, times e feriados cadastrados neste navegador.</small></div><span>${tasks.length} atividades</span></div><div class="secondary-row"><div><strong>Feriados importados</strong><small>Datas carregadas de arquivos de calendário .ics.</small></div><span>${holidays.length} datas</span></div></div><div class="settings-actions"><button class="button button-primary" id="settings-export">⇧ Exportar backup</button><button class="button button-secondary" id="settings-import">⇩ Importar backup</button><button class="button button-secondary" id="settings-ics">＋ Importar calendário .ics</button><button class="button button-secondary" id="settings-update">⟳ Buscar atualizações</button></div>`;
    renderNotificationSettings(target);
    renderBlockSettings(target);
    target.querySelector("#settings-export").addEventListener("click", exportBackup);
    target.querySelector("#settings-import").addEventListener("click", () => document.querySelector("#backup-file").click());
    target.querySelector("#settings-ics").addEventListener("click", () => document.querySelector("#ics-file").click());
    target.querySelector("#settings-update").addEventListener("click", () => {
      if (window.cPlanner?.checkForUpdates) window.cPlanner.checkForUpdates();
      else showToast("A busca de atualizações só funciona no aplicativo instalado.");
    });
  }
}

function improvementTabsHtml() {
  const tab = (key, label, count) => `<button class="project-tab${improvementsTab === key ? " active" : ""}" type="button" role="tab" data-improvements-tab="${key}" aria-selected="${improvementsTab === key}">${label} <span class="people-tab-count">${count}</span></button>`;
  return `<div class="project-tabs people-tabs" role="tablist" aria-label="Melhorias e produtos">${tab("improvements", "Melhorias", projects.filter(isImprovement).length)}${tab("products", "Produtos", products.length)}</div>`;
}

function bindImprovementTabs(target) {
  target.querySelectorAll("[data-improvements-tab]").forEach((button) => button.addEventListener("click", () => {
    improvementsTab = button.dataset.improvementsTab;
    renderSecondary("improvements");
  }));
}

// Lista de projetos (tela Projetos) ou de melhorias de produto (tela Melhorias): mesmas ações, cadastro mais leve na melhoria.
function renderPlanList(target, kind) {
  const improvement = kind === "improvement";
  const view = improvement ? "improvements" : "projects";
  const statusFilter = improvement ? improvementListFilter : projectListFilter;
  if (improvement && improvementProductFilter && !products.some((product) => product.id === improvementProductFilter)) improvementProductFilter = "";
  const filtered = projects.filter((project) => planKind(project) === kind
    && (statusFilter === "Todos" || project.status === statusFilter)
    && (!improvement || !improvementProductFilter || project.productId === improvementProductFilter));
  const sorted = [...filtered].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const statusSelect = `<select class="project-status-filter" id="project-list-filter" aria-label="Filtrar situação"><option ${statusFilter === "Ativo" ? "selected" : ""}>Ativo</option><option ${statusFilter === "Encerrado" ? "selected" : ""}>Encerrado</option><option ${statusFilter === "Todos" ? "selected" : ""}>Todos</option></select>`;
  const productSelect = improvement ? `<select class="project-status-filter" id="improvement-product-filter" aria-label="Filtrar por produto"><option value="">Todos os produtos</option>${sortRegistry(products).map((product) => `<option value="${escapeHtml(product.id)}" ${product.id === improvementProductFilter ? "selected" : ""}>${escapeHtml(product.name)}${isRegistryActive(product) ? "" : " (inativo)"}</option>`).join("")}</select>` : "";
  const row = (project) => {
    const projectTasks = tasks.filter((task) => task.project === project.name || (task.projectLinks || []).includes(project.id));
    const deliverableCount = deliverables.filter((deliverable) => deliverable.projectId === project.id).length;
    const product = improvement ? `Produto: ${escapeHtml(productName(project.productId) || "não informado")} · ${project.owner ? `Responsável: ${escapeHtml(project.owner)} · ` : ""}` : "";
    return `<div class="secondary-row project-row" data-edit-project="${escapeHtml(project.id)}" tabindex="0"><div><strong>${escapeHtml(project.name)}</strong><span class="status-pill ${project.status === "Encerrado" ? "status-cancelled" : "status-in-progress"}">${escapeHtml(project.status)}</span><small>${product}${projectTasks.length} atividades · ${deliverableCount} entregáveis${project.requester ? ` · Solicitante: ${escapeHtml(project.requester)}` : ""}</small></div><div class="secondary-row-actions"><button class="button button-secondary action-button" data-export-project="${escapeHtml(project.id)}">Exportar PDF</button><details class="phase-menu"><summary aria-label="Mais ações" title="Mais ações">⋯</summary><div class="phase-menu-list"><button type="button" data-open-flow="${escapeHtml(project.id)}">Fluxograma</button><button type="button" data-edit-project="${escapeHtml(project.id)}">Editar</button><button type="button" class="danger delete-project-button" data-delete-project="${escapeHtml(project.id)}">Excluir</button></div></details></div></div>`;
  };
  const empty = statusFilter === "Todos" ? (improvement ? "Nenhuma melhoria cadastrada." : "Nenhum projeto cadastrado.")
    : improvement ? `Nenhuma melhoria ${statusFilter === "Ativo" ? "ativa" : "encerrada"}${improvementProductFilter ? " deste produto" : ""}.` : `Nenhum projeto ${statusFilter.toLocaleLowerCase("pt-BR")}.`;
  target.innerHTML = `${improvement ? improvementTabsHtml() : ""}<div class="secondary-heading${improvement ? " people-heading" : ""}">${improvement ? '<p class="section-description">Demandas de melhoria de produto: planos menores, com plano de ação no fluxograma.</p>' : ""}<div class="secondary-heading-actions">${productSelect}${statusSelect}${shareMenuHtml()}<button class="button button-primary" id="new-project-button"><span class="button-symbol">＋</span> ${improvement ? "Nova melhoria" : "Novo projeto"}</button></div></div><div class="secondary-list">${sorted.length ? sorted.map(row).join("") : `<div class="secondary-empty">${empty}</div>`}</div>`;
  if (improvement) bindImprovementTabs(target);
  target.querySelector("#project-list-filter").addEventListener("change", (event) => {
    if (improvement) improvementListFilter = event.target.value;
    else projectListFilter = event.target.value;
    renderSecondary(view);
  });
  target.querySelector("#improvement-product-filter")?.addEventListener("change", (event) => {
    improvementProductFilter = event.target.value;
    renderSecondary(view);
  });
  target.querySelector("#new-project-button").addEventListener("click", () => openProjectDialog("", kind));
  bindShareMenu(target, () => view === "improvements" ? "improvements" : "projects");
  target.querySelectorAll("[data-open-flow]").forEach((button) => button.addEventListener("click", () => {
    selectedFlowProjectId = button.dataset.openFlow;
    setView("flowchart");
  }));
  target.querySelectorAll("[data-edit-project]").forEach((element) => {
    element.addEventListener("click", (event) => {
      if (element.classList.contains("project-row") && event.target.closest(".secondary-row-actions")) return;
      openProjectDialog(element.dataset.editProject);
    });
    if (element.classList.contains("project-row")) element.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target === element) openProjectDialog(element.dataset.editProject); });
  });
  target.querySelectorAll(".phase-menu").forEach((menu) => {
    menu.addEventListener("toggle", () => {
      if (!menu.open) return;
      target.querySelectorAll(".phase-menu[open]").forEach((other) => { if (other !== menu) other.removeAttribute("open"); });
      const rect = menu.querySelector("summary").getBoundingClientRect();
      const list = menu.querySelector(".phase-menu-list");
      list.style.top = `${rect.bottom + 2}px`;
      list.style.left = `${Math.max(8, rect.right - list.offsetWidth)}px`;
    });
    menu.addEventListener("click", (event) => { if (event.target.closest(".phase-menu-list")) setTimeout(() => menu.removeAttribute("open"), 0); });
  });
  target.querySelectorAll("[data-export-project]").forEach((button) => button.addEventListener("click", () => exportProjectPdf(button.dataset.exportProject)));
  target.querySelectorAll("[data-delete-project]").forEach((button) => button.addEventListener("click", () => deleteProject(button.dataset.deleteProject)));
}

// ===== Produtos: cadastro usado pelas melhorias =====
function productImprovements(product) {
  return projects.filter((project) => isImprovement(project) && project.productId === product.id);
}

function renderProductList(target) {
  const rows = sortRegistry(products).map((product) => {
    const used = productImprovements(product);
    const open = used.filter((project) => project.status !== "Encerrado").length;
    const active = isRegistryActive(product);
    const id = escapeHtml(product.id);
    const toggle = active
      ? (used.length ? `<button class="button button-secondary action-button" data-product-toggle="${id}" title="Usado em melhorias; inative para deixar de oferecer em novas melhorias">Inativar</button>` : "")
      : `<button class="button button-secondary action-button" data-product-toggle="${id}">Reativar</button>`;
    const remove = used.length ? "" : `<button class="button button-secondary action-button team-delete-button" data-product-remove="${id}">Remover</button>`;
    return `<div class="secondary-row${active ? "" : " registry-inactive"}"><div><strong>${escapeHtml(product.name)}${active ? "" : ' <span class="registry-inactive-badge">Inativo</span>'}</strong><small>${used.length} ${used.length === 1 ? "melhoria" : "melhorias"} · ${open} ${open === 1 ? "ativa" : "ativas"}</small></div><div class="secondary-row-actions"><button class="button button-secondary action-button" data-product-edit="${id}">Editar</button>${toggle}${remove}</div></div>`;
  }).join("");
  target.innerHTML = `${improvementTabsHtml()}<div class="secondary-heading people-heading"><p class="section-description">Produtos que recebem melhorias. Cada melhoria é de um produto.</p><div class="secondary-heading-actions">${shareMenuHtml()}<button class="button button-primary" id="new-product-button"><span class="button-symbol">＋</span> Novo produto</button></div></div><div class="secondary-list">${rows || '<div class="secondary-empty">Nenhum produto cadastrado.</div>'}</div>`;
  bindImprovementTabs(target);
  bindShareMenu(target, () => "products");
  target.querySelector("#new-product-button").addEventListener("click", () => editProduct());
  target.querySelectorAll("[data-product-edit]").forEach((button) => button.addEventListener("click", () => editProduct(button.dataset.productEdit)));
  target.querySelectorAll("[data-product-toggle]").forEach((button) => button.addEventListener("click", () => toggleProduct(button.dataset.productToggle)));
  target.querySelectorAll("[data-product-remove]").forEach((button) => button.addEventListener("click", () => removeProduct(button.dataset.productRemove)));
}

// Cria ou renomeia um produto; devolve o produto salvo (ou nada, se cancelado).
async function editProduct(id = "") {
  const product = products.find((item) => item.id === id);
  const value = await askText(product ? "Editar produto" : "Novo produto", "Nome do produto", product?.name || "", { required: true });
  const name = (value || "").trim();
  if (!name) return null;
  if (products.some((item) => item.id !== id && sameRegistryName(item.name, name))) {
    showToast("Já existe um produto com esse nome.");
    return null;
  }
  const saved = { ...(product || { id: crypto.randomUUID(), active: true }), name };
  products = product ? products.map((item) => item.id === id ? saved : item) : [...products, saved];
  saveAll();
  renderTable();
  if (currentView === "improvements") renderSecondary("improvements");
  showToast(product ? "Produto atualizado." : "Produto cadastrado.");
  return saved;
}

async function toggleProduct(id) {
  const product = products.find((item) => item.id === id);
  if (!product) return;
  const activate = !isRegistryActive(product);
  if (!activate && !await askConfirm("Inativar produto", `Inativar o produto “${product.name}”? Ele deixa de aparecer em novas melhorias, mas continua nas melhorias atuais.`, { confirmLabel: "Inativar", cancelLabel: "Cancelar" })) return;
  products = products.map((item) => item.id === id ? { ...item, active: activate } : item);
  saveAll();
  renderSecondary("improvements");
  showToast(activate ? "Produto reativado." : "Produto inativado.");
}

async function removeProduct(id) {
  const product = products.find((item) => item.id === id);
  if (!product) return;
  if (productImprovements(product).length) {
    showToast("Esse produto é usado em melhorias. Inative-o em vez de remover.");
    return;
  }
  if (!await askConfirm("Remover produto", `Remover o produto “${product.name}” do cadastro?`, { confirmLabel: "Remover", cancelLabel: "Cancelar" })) return;
  products = products.filter((item) => item.id !== id);
  saveAll();
  renderTable();
  renderSecondary("improvements");
  showToast("Produto removido.");
}

function renderNotificationSettings(target) {
  const section = document.createElement("section");
  section.className = "team-settings notification-settings";
  const row = (key, label) => {
    const config = notificationSettings[key];
    return `<div class="notification-setting-row"><label class="team-checkbox"><input type="checkbox" data-notify-enabled="${key}" ${config.enabled ? "checked" : ""} /> ${label}</label><label class="notification-days">Avisar <input type="number" min="0" max="${NOTIFICATION_MAX_DAYS}" step="1" data-notify-days="${key}" value="${config.daysBefore}" ${config.enabled ? "" : "disabled"} aria-label="Dias de antecedência para ${label.toLocaleLowerCase("pt-BR")}" /> dias antes ${key === "absences" ? "do início" : "do vencimento"}</label></div>`;
  };
  section.innerHTML = `<div class="team-settings-heading"><div><h2>Notificações</h2><p>Escolha o que entra no contador de notificações e com quantos dias de antecedência (0 = só no dia do vencimento). Itens vencidos continuam aparecendo até serem concluídos.</p></div></div><div class="notification-setting-list">${row("tasks", "Atividades")}${row("checklist", "Itens do checklist")}${row("absences", "Ausências com atividades pendentes")}</div>`;
  target.querySelector(".settings-actions").before(section);
  const applyChange = () => {
    saveAll();
    renderMetrics();
  };
  section.querySelectorAll("[data-notify-enabled]").forEach((input) => input.addEventListener("change", () => {
    const key = input.dataset.notifyEnabled;
    notificationSettings = { ...notificationSettings, [key]: { ...notificationSettings[key], enabled: input.checked } };
    section.querySelector(`[data-notify-days="${key}"]`).disabled = !input.checked;
    applyChange();
  }));
  section.querySelectorAll("[data-notify-days]").forEach((input) => input.addEventListener("change", () => {
    const key = input.dataset.notifyDays;
    const normalized = normalizeNotificationSettings({ ...notificationSettings, [key]: { ...notificationSettings[key], daysBefore: input.value } });
    notificationSettings = { ...notificationSettings, [key]: normalized[key] };
    input.value = String(notificationSettings[key].daysBefore);
    applyChange();
  }));
}

function isRegistryActive(item) {
  return item?.active !== false;
}

function sortRegistry(items) {
  return [...items].sort((first, second) => Number(!isRegistryActive(first)) - Number(!isRegistryActive(second)) || first.name.localeCompare(second.name, "pt-BR"));
}

function personTasks(person) {
  return tasks.filter((task) => (task.people || []).includes(person.name));
}

// ===== Ausências (férias, folgas): períodos por pessoa, usados nos avisos de alocação =====
const ABSENCE_TYPES = ["Férias", "Folga", "Outro"];
const absenceEnd = (absence) => absence.end || absence.start;
const todayValue = () => localDateValue(new Date());

function personAbsences(name) {
  return (people.find((person) => person.name === name)?.absences || []).filter((absence) => absence?.start);
}

function absenceLabel(absence) {
  const end = absenceEnd(absence);
  const period = end === absence.start ? shortDateLabel(absence.start) : `${shortDateLabel(absence.start)} a ${shortDateLabel(end)}`;
  return `${absence.type || "Ausência"} ${period}`;
}

// Período da atividade: início real ou previsto até o fim previsto (sem datas, não há conflito).
// Sem início previsto, só o prazo importa: a pessoa organiza o próprio tempo e só a data de
// conclusão é conferida (o início real, preenchido ao iniciar, não amplia o período).
function taskPeriod(task) {
  if (!task.start) {
    const date = task.end || task.actualStart;
    return date ? [date, date] : null;
  }
  const start = task.actualStart || task.start;
  const end = task.end || start;
  return start ? [start, end < start ? start : end] : null;
}

function absenceConflicts(names, period) {
  if (!period) return [];
  const [start, end] = period;
  return names.flatMap((name) => personAbsences(name)
    .filter((absence) => absence.start <= end && absenceEnd(absence) >= start)
    .map((absence) => ({ name, absence })));
}

// Responsáveis do meu time ausentes durante o período de uma atividade pendente (inclui as já consideradas).
function taskAbsenceConflictsAll(task) {
  if (task.executionType === "external" || CLOSED_TASK_STATUSES.includes(task.status)) return [];
  const period = taskPeriod(task);
  // Ausências que já terminaram não geram aviso.
  return absenceConflicts(task.people || [], period).filter(({ absence }) => absenceEnd(absence) >= todayValue());
}

// Ausência marcada na atividade como "já considerada no prazo". Vale só enquanto as datas
// da ausência forem as mesmas da marcação: se mudarem, o aviso volta.
function isAbsenceConsidered(task, { name, absence }) {
  return (task.consideredAbsences || []).some((item) => item.name === name && item.absenceId === absence.id && item.start === absence.start && item.end === absenceEnd(absence));
}

// Conflitos que ainda pedem atenção: os não marcados como considerados no prazo.
function taskAbsenceConflicts(task) {
  return taskAbsenceConflictsAll(task).filter((conflict) => !isAbsenceConsidered(task, conflict));
}

function absenceConflictsFor(task, name) {
  return conflictText(taskAbsenceConflicts(task).filter((item) => item.name === name)).replace(`${name}: `, "");
}

function consideredAbsencesFor(task, name) {
  return conflictText(taskAbsenceConflictsAll(task).filter((item) => item.name === name && isAbsenceConsidered(task, item))).replace(`${name}: `, "");
}

const consideredAbsenceKey = ({ name, absence }) => `${name}|${absence.id}`;
let consideredAbsenceDraft = [];

// Formulário da atividade: avisa se algum responsável estará ausente no período.
function updateTaskAbsenceWarning() {
  const warning = document.querySelector("#task-absence-warning");
  const internal = document.querySelector("#task-execution-type").value === "internal" && taskDialogMode === "task";
  const status = document.querySelector("#task-status").value;
  const draft = { executionType: internal ? "internal" : "external", status, people: splitList(document.querySelector("#task-people").value), start: document.querySelector("#task-start").value, end: document.querySelector("#task-end").value, actualStart: document.querySelector("#task-actual-start").value };
  draft.consideredAbsences = consideredAbsenceDraft;
  const all = internal ? taskAbsenceConflictsAll(draft) : [];
  const conflicts = all.filter((conflict) => !isAbsenceConsidered(draft, conflict));
  warning.textContent = conflicts.length ? `⚠ Ausência no período da atividade: ${conflictText(conflicts)}. Se já foi considerada, marque na aba Prazos.` : "";
  warning.hidden = !conflicts.length;
  const list = document.querySelector("#task-absence-considered");
  list.innerHTML = all.map((conflict) => `<label class="absence-considered${isAbsenceConsidered(draft, conflict) ? " checked" : ""}"><input type="checkbox" data-considered-absence="${escapeHtml(consideredAbsenceKey(conflict))}" ${isAbsenceConsidered(draft, conflict) ? "checked" : ""} /><span>${isAbsenceConsidered(draft, conflict) ? "" : "⚠ "}${escapeHtml(conflictText([conflict]))} · já considerada no prazo</span></label>`).join("");
  list.hidden = !all.length;
  list.querySelectorAll("[data-considered-absence]").forEach((input) => input.addEventListener("change", () => {
    const conflict = all.find((item) => consideredAbsenceKey(item) === input.dataset.consideredAbsence);
    consideredAbsenceDraft = consideredAbsenceDraft.filter((item) => `${item.name}|${item.absenceId}` !== input.dataset.consideredAbsence);
    if (input.checked && conflict) consideredAbsenceDraft.push({ name: conflict.name, absenceId: conflict.absence.id, start: conflict.absence.start, end: absenceEnd(conflict.absence) });
    updateTaskAbsenceWarning();
  }));
}

function conflictText(conflicts) {
  return conflicts.map(({ name, absence }) => `${name}: ${absenceLabel(absence)}`).join("; ");
}

// Situação da pessoa: ausente hoje ou próxima ausência.
function personAbsenceStatus(person) {
  const today = todayValue();
  const upcoming = (person.absences || []).filter((absence) => absence?.start && absenceEnd(absence) >= today).sort((a, b) => a.start.localeCompare(b.start));
  const current = upcoming.find((absence) => absence.start <= today);
  const state = current && (current.type === "Folga" ? "De folga" : current.type === "Férias" ? "Em férias" : "Ausente");
  if (current) return { current: true, text: absenceEnd(current) === today ? `${state} hoje` : `${state} até ${shortDateLabel(absenceEnd(current))}` };
  return upcoming[0] ? { current: false, text: absenceLabel(upcoming[0]) } : null;
}

function openAbsenceDialog(personId) {
  let showPast = false;
  const dialog = document.createElement("dialog");
  dialog.className = "task-dialog entity-dialog absence-dialog";
  const person = () => people.find((item) => item.id === personId);
  const render = () => {
    const current = person();
    if (!current) return dialog.close();
    const today = todayValue();
    const all = [...(current.absences || [])].sort((a, b) => a.start.localeCompare(b.start));
    const past = all.filter((absence) => absenceEnd(absence) < today);
    const visible = showPast ? all : all.filter((absence) => absenceEnd(absence) >= today);
    const rows = visible.map((absence) => `<div class="absence-row${absenceEnd(absence) < today ? " absence-past" : ""}"><span class="absence-type">${escapeHtml(absence.type)}</span><span>${escapeHtml(absenceEnd(absence) === absence.start ? fullDateLabel(absence.start) : `${fullDateLabel(absence.start)} a ${fullDateLabel(absenceEnd(absence))}`)}</span><span class="absence-note">${escapeHtml(absence.note || "")}</span><button type="button" class="row-actions" data-remove-absence="${escapeHtml(absence.id)}" title="Remover ausência" aria-label="Remover ausência">×</button></div>`).join("")
      || '<div class="secondary-empty">Nenhuma ausência futura cadastrada.</div>';
    dialog.innerHTML = `<form method="dialog"><div class="dialog-header"><div><div class="eyebrow">AUSÊNCIAS</div><h2>${escapeHtml(current.name)}</h2></div><button class="dialog-close" type="button" data-close aria-label="Fechar">×</button></div>
      <p class="section-description">Férias, folgas e outras ausências. As atividades do período ganham aviso na alocação.</p>
      <div class="absence-list">${rows}</div>
      ${past.length ? `<button type="button" class="link-button" data-toggle-past>${showPast ? "Ocultar anteriores" : `Mostrar anteriores (${past.length})`}</button>` : ""}
      <div class="absence-add"><label class="form-field"><span>Tipo</span><select data-absence-type>${ABSENCE_TYPES.map((type) => `<option>${type}</option>`).join("")}</select></label><label class="form-field"><span>De <b>*</b></span><input type="date" data-absence-start /></label><label class="form-field"><span>Até</span><input type="date" data-absence-end /></label><label class="form-field absence-note-field"><span>Observação</span><input data-absence-note maxlength="80" placeholder="Opcional" /></label><button type="button" class="button button-primary action-button" data-add-absence>＋ Adicionar</button></div>
      <small class="field-note">Deixe "Até" vazio para uma ausência de um dia só.</small>
      <div class="dialog-actions"><button class="button button-secondary" type="button" data-close>Fechar</button></div></form>`;
    dialog.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", () => dialog.close()));
    dialog.querySelector("[data-toggle-past]")?.addEventListener("click", () => { showPast = !showPast; render(); });
    dialog.querySelectorAll("[data-remove-absence]").forEach((button) => button.addEventListener("click", () => {
      updateAbsences(current.id, (current.absences || []).filter((absence) => absence.id !== button.dataset.removeAbsence));
      render();
    }));
    dialog.querySelector("[data-add-absence]").addEventListener("click", () => {
      const start = dialog.querySelector("[data-absence-start]").value;
      const endInput = dialog.querySelector("[data-absence-end]").value;
      const end = endInput && endInput !== start ? endInput : "";
      if (!start) return showToast("Informe a data de início da ausência.");
      if (end && end < start) return showToast("A data final precisa ser igual ou posterior à inicial.");
      const overlap = (current.absences || []).find((absence) => absence.start <= (end || start) && absenceEnd(absence) >= start);
      if (overlap) return showToast(`Já existe uma ausência nesse período: ${absenceLabel(overlap)}.`);
      updateAbsences(current.id, [...(current.absences || []), { id: crypto.randomUUID(), type: dialog.querySelector("[data-absence-type]").value, start, end, note: dialog.querySelector("[data-absence-note]").value.trim() }]);
      render();
      showToast("Ausência adicionada.");
    });
  };
  dialog.addEventListener("close", () => { dialog.remove(); renderSecondary("people"); });
  document.body.append(dialog);
  render();
  dialog.showModal();
}

function updateAbsences(personId, absences) {
  people = people.map((person) => person.id === personId ? { ...person, absences: absences.sort((a, b) => a.start.localeCompare(b.start)) } : person);
  saveAll();
  renderTable();
  renderMetrics();
}

function teamTasks(team) {
  return tasks.filter((task) => (task.teamIds || []).includes(team.id));
}

function registryRow(item, kind, relatedTasks, details) {
  const activeTasks = relatedTasks.filter((task) => !["Concluída", "Cancelada"].includes(task.status));
  const active = isRegistryActive(item);
  const summary = [`${activeTasks.length} ${activeTasks.length === 1 ? "atividade ativa" : "atividades ativas"}`, `${new Set(activeTasks.map((task) => task.project)).size} projetos`, ...details].join(" · ");
  const id = escapeHtml(item.id);
  const toggleButton = active
    ? (relatedTasks.length ? `<button class="button button-secondary action-button" data-registry-toggle="${kind}" data-id="${id}" title="Possui atividades vinculadas; inative para deixar de sugerir">Inativar</button>` : "")
    : `<button class="button button-secondary action-button" data-registry-toggle="${kind}" data-id="${id}">Reativar</button>`;
  const removeButton = relatedTasks.length ? "" : `<button class="button button-secondary action-button team-delete-button" data-registry-remove="${kind}" data-id="${id}">Remover</button>`;
  const absence = kind === "person" && active ? personAbsenceStatus(item) : null;
  const absenceBadge = absence ? ` <span class="absence-badge${absence.current ? " current" : ""}">${escapeHtml(absence.text)}</span>` : "";
  const editButton = `<button class="button button-secondary action-button" data-registry-edit="${kind}" data-id="${id}">Editar</button>`;
  // Pessoas: três posições fixas para os botões ficarem alinhados entre as linhas
  // (Ausências ou Remover de inativa · Editar · Inativar, Reativar ou Remover).
  const slot = (html) => html || '<span class="action-slot" aria-hidden="true"></span>';
  const actions = kind === "person"
    ? [slot(active ? `<button class="button button-secondary action-button" data-person-absences="${id}">Ausências</button>` : toggleButton && removeButton ? removeButton : ""), editButton, slot(toggleButton || removeButton)].join("")
    : `${editButton}${toggleButton}${removeButton}`;
  return `<div class="secondary-row${active ? "" : " registry-inactive"}"><div><strong>${escapeHtml(item.name)}${active ? "" : ' <span class="registry-inactive-badge">Inativo</span>'}${absenceBadge}</strong><small>${summary}</small></div><div class="secondary-row-actions">${actions}</div></div>`;
}

function renderPeopleView(target) {
  const isPeople = peopleTab === "people";
  const tab = (key, label, count) => `<button class="project-tab${peopleTab === key ? " active" : ""}" type="button" role="tab" data-people-tab="${key}" aria-selected="${peopleTab === key}">${label} <span class="people-tab-count">${count}</span></button>`;
  const rows = isPeople
    ? sortRegistry(people).map((person) => registryRow(person, "person", personTasks(person), [`${escapeHtml(person.capacityHoursPerDay || 8)} h/dia`])).join("")
    : sortRegistry(teams).map((team) => registryRow(team, "team", teamTasks(team), [escapeHtml(teamChannels(team).map((channel) => channelTypeLabel(channel.type)).join(" · ") || "Sem forma de envio")])).join("");
  const description = isPeople ? "Pessoas do seu time que podem ser responsáveis por atividades." : "Equipes externas que podem executar atividades para o seu time.";
  target.innerHTML = `<div class="project-tabs people-tabs" role="tablist" aria-label="Cadastros de pessoas">${tab("people", "Meu time", people.length)}${tab("teams", "Times externos", teams.length)}</div><div class="secondary-heading people-heading"><p class="section-description">${description}</p><div class="secondary-heading-actions">${shareMenuHtml()}<button class="button button-primary" id="new-registry-button"><span class="button-symbol">＋</span> ${isPeople ? "Nova pessoa" : "Novo time"}</button></div></div><div class="secondary-list">${rows || `<div class="secondary-empty">${isPeople ? "Nenhuma pessoa cadastrada." : "Nenhum time externo cadastrado."}</div>`}</div>`;
  target.querySelectorAll("[data-people-tab]").forEach((button) => button.addEventListener("click", () => {
    peopleTab = button.dataset.peopleTab;
    renderSecondary("people");
  }));
  target.querySelector("#new-registry-button").addEventListener("click", () => (isPeople ? openPersonDialog() : openTeamDialog()));
  bindShareMenu(target, () => (peopleTab === "teams" ? "teams" : "people"));
  target.querySelectorAll("[data-registry-edit]").forEach((button) => button.addEventListener("click", () => (button.dataset.registryEdit === "person" ? openPersonDialog(button.dataset.id) : openTeamDialog(button.dataset.id))));
  target.querySelectorAll("[data-registry-toggle]").forEach((button) => button.addEventListener("click", () => toggleRegistryActive(button.dataset.registryToggle, button.dataset.id)));
  target.querySelectorAll("[data-person-absences]").forEach((button) => button.addEventListener("click", () => openAbsenceDialog(button.dataset.personAbsences)));
  target.querySelectorAll("[data-registry-remove]").forEach((button) => button.addEventListener("click", () => removeRegistryItem(button.dataset.registryRemove, button.dataset.id)));
}

async function toggleRegistryActive(kind, id) {
  const list = kind === "person" ? people : teams;
  const item = list.find((entry) => entry.id === id);
  if (!item) return;
  const activate = !isRegistryActive(item);
  const message = kind === "person"
    ? `Inativar a pessoa “${item.name}”? Ela deixa de ser sugerida em novas atividades, mas continua nas atividades atuais e no histórico.`
    : `Inativar o time “${item.name}”? Ele deixa de aparecer em novas atividades, mas continua nas atividades atuais e no histórico.`;
  if (!activate && !await askConfirm(kind === "person" ? "Inativar pessoa" : "Inativar time", message, { confirmLabel: "Inativar", cancelLabel: "Cancelar" })) return;
  const updated = list.map((entry) => entry.id === id ? { ...entry, active: activate } : entry);
  if (kind === "person") people = updated;
  else teams = updated;
  saveAll();
  renderTable();
  renderSecondary("people");
  showToast(kind === "person" ? (activate ? "Pessoa reativada." : "Pessoa inativada.") : (activate ? "Time reativado." : "Time inativado."));
}

async function removeRegistryItem(kind, id) {
  const isPerson = kind === "person";
  const item = (isPerson ? people : teams).find((entry) => entry.id === id);
  if (!item) return;
  if ((isPerson ? personTasks(item) : teamTasks(item)).length) {
    showToast(isPerson ? "Essa pessoa tem atividades vinculadas. Inative-a em vez de remover." : "Esse time tem atividades vinculadas. Inative-o em vez de remover.");
    return;
  }
  if (!await askConfirm(isPerson ? "Remover pessoa" : "Remover time", `Remover ${isPerson ? "a pessoa" : "o time"} “${item.name}” do cadastro?`, { confirmLabel: "Remover", cancelLabel: "Cancelar" })) return;
  if (isPerson) people = people.filter((entry) => entry.id !== id);
  else teams = teams.filter((entry) => entry.id !== id);
  saveAll();
  renderTable();
  renderSecondary("people");
  showToast(isPerson ? "Pessoa removida." : "Time removido.");
}

function openTeamDialog(id = "") {
  const team = teams.find((item) => item.id === id);
  document.querySelector("#team-form").reset();
  document.querySelector("#team-id").value = team?.id || "";
  document.querySelector("#team-dialog-title").textContent = team ? "Editar time" : "Novo time";
  document.querySelector("#team-name").value = team?.name || "";
  document.querySelector("#team-channel-list").replaceChildren();
  teamChannels(team).forEach(appendTeamChannelRow);
  refreshTeamChannelEmpty();
  document.querySelector("#team-dialog").showModal();
}

function appendTeamChannelRow(channel = {}) {
  const row = document.createElement("div");
  row.className = "team-channel-row";
  row.dataset.id = channel.id || crypto.randomUUID();
  row.innerHTML = `<label class="form-field"><span>Tipo</span><select data-channel-type>${Object.entries(CHANNEL_TYPES).map(([value, label]) => `<option value="${value}" ${(channel.type || "ticket") === value ? "selected" : ""}>${label}</option>`).join("")}</select></label><label class="form-field"><span>Instruções</span><input data-channel-instructions maxlength="500" placeholder="Opcional. Ex.: abrir na fila X, categoria Y, citar o projeto" value="${escapeHtml(channel.instructions || "")}" /></label><button class="button button-secondary action-button team-delete-button" type="button" data-channel-remove aria-label="Remover forma de envio">Remover</button>`;
  row.querySelector("[data-channel-remove]").addEventListener("click", () => {
    row.remove();
    refreshTeamChannelEmpty();
  });
  document.querySelector("#team-channel-list").append(row);
  refreshTeamChannelEmpty();
}

function refreshTeamChannelEmpty() {
  document.querySelector("#team-channel-empty").hidden = document.querySelectorAll("#team-channel-list .team-channel-row").length > 0;
}

function readTeamChannels() {
  return [...document.querySelectorAll("#team-channel-list .team-channel-row")].map((row) => ({
    id: row.dataset.id,
    type: row.querySelector("[data-channel-type]").value,
    instructions: row.querySelector("[data-channel-instructions]").value.trim(),
  }));
}

function handleTeamSave(event) {
  event.preventDefault();
  const id = document.querySelector("#team-id").value || crypto.randomUUID();
  const oldTeam = teams.find((item) => item.id === id);
  const name = document.querySelector("#team-name").value.trim();
  if (!name) {
    showToast("Informe o nome do time.");
    return;
  }
  if (teams.some((team) => team.id !== id && team.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"))) {
    showToast("Já existe um time com esse nome.");
    return;
  }
  const team = { ...(oldTeam || { active: true }), id, name, channels: readTeamChannels() };
  teams = oldTeam ? teams.map((item) => item.id === id ? team : item) : [...teams, team];
  saveAll();
  document.querySelector("#team-dialog").close();
  renderTable();
  renderSecondary("people");
  showToast(oldTeam ? "Time atualizado." : "Time externo cadastrado.");
}

function renderChangelog() {
  const target = document.querySelector("#changelog-view");
  const entries = [...changelog].sort((first, second) => {
    const firstVersion = first.version.split(".").map(Number);
    const secondVersion = second.version.split(".").map(Number);
    for (let index = 0; index < 3; index += 1) {
      if (firstVersion[index] !== secondVersion[index]) return secondVersion[index] - firstVersion[index];
    }
    return 0;
  });
  target.innerHTML = `<div class="changelog-version-strip"><div><span>Versão instalada</span><strong id="installed-version">Consultando...</strong></div><div class="changelog-update-strip hidden" id="changelog-update-strip"><div><span>Atualização pronta</span><p>Versão <strong data-update-version></strong> baixada: será instalada na próxima vez que você abrir o C_Planner.</p></div><button class="button button-primary" type="button" id="changelog-update-restart">Reiniciar agora</button></div></div><div class="changelog-list">${entries.length ? entries.map((entry) => `<article class="changelog-entry"><header><h2>v${escapeHtml(entry.version)}</h2>${entry.date ? `<time datetime="${escapeHtml(entry.date)}">${escapeHtml(new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" }).format(new Date(`${entry.date}T12:00:00`)))}</time>` : ""}</header><ul>${(entry.changes || []).map((change) => `<li>${escapeHtml(change)}</li>`).join("")}</ul></article>`).join("") : '<p class="changelog-empty">Ainda não há alterações publicadas. As próximas versões aparecerão aqui.</p>'}</div>`;
  target.querySelector("#changelog-update-restart").addEventListener("click", restartToUpdate);
  renderUpdateIndicator();
  const installedVersion = document.querySelector("#installed-version");
  if (!window.cPlanner?.getInstalledVersion) {
    installedVersion.textContent = `v${APP_VERSION}`;
    return;
  }
  window.cPlanner.getInstalledVersion().then((version) => {
    if (installedVersion.isConnected) installedVersion.textContent = `v${version}`;
  }).catch(() => {
    if (installedVersion.isConnected) installedVersion.textContent = "Indisponível";
  });
}

function addPositionFrom(sourcePosition, direction, sourceId = "", occupiedPositions = graphPositions) {
  const nodeWidth = 228;
  const nodeHeight = 118;
  const gap = 90;
  const origin = sourcePosition || { x: 360, y: 210 };
  const offsets = {
    left: { x: -nodeWidth - gap, y: 0 },
    up: { x: 0, y: -nodeHeight - gap },
    down: { x: 0, y: nodeHeight + gap },
    right: { x: nodeWidth + gap, y: 0 },
  };
  const offset = offsets[direction] || offsets.right;
  let candidate = { x: Math.max(24, origin.x + offset.x), y: Math.max(24, origin.y + offset.y) };
  const occupied = Object.entries(occupiedPositions).filter(([id]) => id !== sourceId).map(([, position]) => position);
  const overlaps = (position) => occupied.some((other) => position.x < other.x + nodeWidth + 24
    && position.x + nodeWidth + 24 > other.x
    && position.y < other.y + nodeHeight + 24
    && position.y + nodeHeight + 24 > other.y);
  let attempts = 0;
  while (overlaps(candidate) && attempts < 8) {
    attempts += 1;
    if (direction === "left" || direction === "right") candidate.y += nodeHeight + 30;
    else candidate.x += nodeWidth + 30;
  }
  return candidate;
}

function renderFlowchart() {
  const projectSelect = document.querySelector("#flow-project-select");
  const visibleProjects = [...projects].sort((a, b) => planKind(a).localeCompare(planKind(b)) || a.name.localeCompare(b.name, "pt-BR"));
  const planOption = (project) => `<option value="${escapeHtml(project.id)}">${escapeHtml(project.name)}${project.status === "Encerrado" ? " · Encerrado" : ""}</option>`;
  projectSelect.innerHTML = `<option value="">Selecione um projeto ou melhoria</option>${[["Projetos", "project"], ["Melhorias", "improvement"]].map(([label, kind]) => {
    const items = visibleProjects.filter((project) => planKind(project) === kind);
    return items.length ? `<optgroup label="${label}">${items.map(planOption).join("")}</optgroup>` : "";
  }).join("")}`;
  if (!visibleProjects.some((project) => project.id === selectedFlowProjectId)) selectedFlowProjectId = "";
  projectSelect.value = selectedFlowProjectId;
  const project = projects.find((item) => item.id === selectedFlowProjectId);
  const projectDeliverables = project ? deliverables.filter((deliverable) => deliverable.projectId === project.id && !deliverable.hiddenFromFlowchart && deliverable.phase !== BACKLOG_PHASE) : [];
  const projectTasks = project ? tasks.filter((task) => isPlannedWork(task) && (task.project === project.name || (task.projectLinks || []).includes(project.id))) : [];
  const projectPhases = project ? [...new Set([...(project.phases || []), ...projectDeliverables.map((item) => item.phase).filter(Boolean)])].filter((phase) => phase !== BACKLOG_PHASE) : [];
  const projectDeliverableIds = new Set(projectDeliverables.map((item) => item.id));
  const taskDeliverablePaths = new Map(projectTasks.map((task) => [task.id, new Set(getTaskDeliverableIds(task).filter((id) => projectDeliverableIds.has(id)))]));
  for (let pass = 0; pass < projectTasks.length; pass += 1) {
    let changed = false;
    for (const edge of graphEdges) {
      if (!edge.source.startsWith("task:") || !edge.target.startsWith("task:")) continue;
      const sourceId = edge.source.slice("task:".length);
      const targetId = edge.target.slice("task:".length);
      const sourcePaths = taskDeliverablePaths.get(sourceId);
      const targetPaths = taskDeliverablePaths.get(targetId);
      if (!sourcePaths || !targetPaths) continue;
      for (const deliverableId of targetPaths) {
        if (sourcePaths.has(deliverableId)) continue;
        sourcePaths.add(deliverableId);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const nodes = [
    ...(project ? [{ id: `project:${project.id}`, type: "project", record: isImprovement(project) ? { ...project, cardMeta: `MELHORIA${productName(project.productId) ? ` · ${productName(project.productId).toLocaleUpperCase("pt-BR")}` : ""}` } : project }] : []),
    ...projectPhases.map((phase, index) => ({ id: `phase:${project.id}:${index}`, type: "phase", record: { id: `${project.id}:${index}`, projectId: project.id, name: phase,     phaseIndex: index, completedAt: project.completedPhases?.[phase] || "", status: phase === BACKLOG_PHASE ? "" : getPhaseStatus(project, phase) } })),
        ...projectDeliverables.map((deliverable) => ({ id: `deliverable:${deliverable.id}`, type: "deliverable", record: { ...deliverable, completed: isDeliverableCompleted(deliverable), completedAt: deliverable.completedAt || project.completedPhases?.[deliverable.phase] || "", phaseIndex: Math.max(0, projectPhases.indexOf(deliverable.phase || BACKLOG_PHASE)) } })),
    ...projectTasks.flatMap((task) => {
      // Um único card por atividade, no caminho do seu entregável principal; as demais ligações são só linhas
      const pathDeliverables = [...(taskDeliverablePaths.get(task.id) || [])].slice(0, 1);
      return pathDeliverables.map((deliverableId) => {
        const deliverable = projectDeliverables.find((item) => item.id === deliverableId);
        const phase = deliverable?.phase || BACKLOG_PHASE;
        const phaseIndex = Math.max(0, projectPhases.indexOf(phase));
        const visualId = `task:${task.id}:path:${deliverableId}`;
        return { id: visualId, type: "task", record: { ...task, cardBadge: task.workflowOrigin ? "⇄" : "", ...workflowLayoutFields(task.workflowOrigin), teamNames: getTaskTeamNames(task), visualId, recordId: task.id, phase, phaseIndex, pathDeliverableId: deliverableId } };
      });
    }),
  ];
  const nodesByTask = new Map();
  for (const node of nodes.filter((item) => item.type === "task")) {
    const recordId = node.record.recordId || node.record.id;
    if (!nodesByTask.has(recordId)) nodesByTask.set(recordId, []);
    nodesByTask.get(recordId).push(node);
  }
  const expandedEdges = [];
  const findVisualNodes = (id) => {
    if (id.startsWith("task:")) return nodesByTask.get(id.slice("task:".length).split(":path:")[0]) || [];
    return nodes.filter((node) => node.id === id);
  };
  for (const edge of graphEdges) {
    if (edge.relation === "phase-deliverable" || edge.source.startsWith("phase:")) continue;
    const sourceNodes = findVisualNodes(edge.source);
    const targetNodes = findVisualNodes(edge.target);
    for (const source of sourceNodes) {
      for (const target of targetNodes) {
        if (edge.relation === "task-deliverable" && source.type === "task" && target.type === "deliverable" && !(taskDeliverablePaths.get(source.record.recordId) || new Set()).has(target.record.id)) continue;
        expandedEdges.push({ ...edge, source: source.id, target: target.id, originalSource: edge.source, originalTarget: edge.target });
      }
    }
  }
  const nodeIds = new Set(nodes.map((node) => node.id));
  let edges = expandedEdges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target)
    && !(edge.originalSource.startsWith("project:") && edge.originalTarget.startsWith("deliverable:")
      && tasks.some((task) => getTaskDeliverableIds(task).includes(edge.originalTarget.slice("deliverable:".length))))
    && !(["task-deliverable", "project-deliverable"].includes(edge.kind) && edge.userCreated !== true));
  // Linha do projeto só nas atividades que começam o caminho: some quando a atividade tem uma anterior
  // e volta (ou é criada) quando ela fica sem nenhuma atividade antes
  if (project) {
    const projectNodeId = `project:${project.id}`;
    const withTaskPredecessor = new Set(edges.filter((edge) => edge.source.startsWith("task:") && edge.target.startsWith("task:") && edge.source !== edge.target).map((edge) => edge.target));
    edges = edges.filter((edge) => !(edge.source === projectNodeId && withTaskPredecessor.has(edge.target)));
    for (const node of nodes.filter((item) => item.type === "task" && !withTaskPredecessor.has(item.id))) {
      if (edges.some((edge) => edge.source === projectNodeId && edge.target === node.id)) continue;
      edges.push({ source: projectNodeId, target: node.id, blocking: false, userCreated: true, originalSource: projectNodeId, originalTarget: `task:${node.record.recordId}` });
    }
  }
  graphEdges = graphEdges.filter((edge) => edge.relation !== "phase-deliverable" && !edge.source.startsWith("phase:"));
  saveAll();
  const hasNodes = nodes.length > 0;
  const showProjectList = !project && visibleProjects.length > 0;
  const projectList = document.querySelector("#flow-project-list");
  projectList.classList.toggle("hidden", !showProjectList);
  if (showProjectList) {
    projectList.innerHTML = `<h2>Escolha um projeto ou melhoria</h2><div class="flow-project-cards">${visibleProjects.map((item) => {
      const taskCount = tasks.filter((task) => isPlannedWork(task) && (task.project === item.name || (task.projectLinks || []).includes(item.id))).length;
      const deliverableCount = deliverables.filter((deliverable) => deliverable.projectId === item.id).length;
      return `<button type="button" class="flow-project-card" data-flow-project="${escapeHtml(item.id)}"><strong>${escapeHtml(item.name)}</strong><small>${isImprovement(item) ? `Melhoria${productName(item.productId) ? ` · ${escapeHtml(productName(item.productId))}` : ""} · ` : ""}${taskCount} atividades · ${deliverableCount} entregáveis</small><span class="status-pill ${item.status === "Encerrado" ? "status-cancelled" : "status-in-progress"}">${escapeHtml(item.status)}</span></button>`;
    }).join("")}</div>`;
    projectList.querySelectorAll("[data-flow-project]").forEach((button) => button.addEventListener("click", () => {
      selectedFlowProjectId = button.dataset.flowProject;
      renderFlowchart();
    }));
  }
  document.querySelector(".flow-project-picker").classList.toggle("hidden", !project);
  document.querySelector(".flow-legend").classList.toggle("hidden", !project);
  document.querySelector("#auto-layout-button").classList.toggle("hidden", !project);
  document.querySelector("#flow-expand-button").classList.toggle("hidden", !project);
  if (!project && document.body.classList.contains("flow-expanded")) setFlowExpanded(false);
  document.querySelector("#flow-empty").classList.toggle("hidden", hasNodes || showProjectList);
  document.querySelector("#flow-canvas").classList.toggle("hidden", !hasNodes);
  document.querySelector("#flow-empty-title").textContent = "Selecione ou cadastre um projeto";
  document.querySelector("#flow-empty-description").textContent = !project
    ? "O projeto será o primeiro bloco. Use o botão + para acrescentar atividades e entregáveis em qualquer direção."
    : "O projeto é o bloco de origem. Use + ao redor de qualquer bloco para criar uma etapa em direção específica.";
  const disabled = !project || project.status === "Encerrado";
  document.querySelector("#auto-layout-button").disabled = !hasNodes;
  const emptyAction = document.querySelector("#flow-empty-action");
  emptyAction.disabled = false;
  emptyAction.classList.toggle("hidden", Boolean(project));
  emptyAction.textContent = "＋ Cadastrar projeto";
  if (flowchart) {
    flowchart.draw({ nodes, edges, positions: graphPositions });
    deliverablesToPosition.clear();
  }
}

function openAddTypeDialog(sourceId, direction, sourcePosition, sourcePhase = "") {
  addTypeContext = "project";
  pendingFlowCreation = { sourceId, direction, sourcePosition, sourcePhase };
  const isTask = sourceId.startsWith("task:");
  const isDeliverable = sourceId.startsWith("deliverable:");
  const first = document.querySelector("#choose-activity-type");
  const second = document.querySelector("#choose-deliverable-type");
  document.querySelector("#add-type-direction").textContent = isTask ? "Escolha a relação com esta atividade." : isDeliverable ? "Adicione uma atividade necessária para este entregável." : "Escolha o que deseja adicionar ao projeto.";
  first.innerHTML = isTask ? '<span class="add-type-icon">←</span> Atividade anterior' : '<span class="add-type-icon">▣</span> Atividade';
  first.dataset.action = isTask || isDeliverable ? "before" : "after";
  second.innerHTML = isTask ? '<span class="add-type-icon">→</span> Atividade posterior' : '<span class="add-type-icon">◆</span> Entregável';
  second.dataset.action = isTask ? "after" : "deliverable";
  second.hidden = isDeliverable;
  document.querySelector("#choose-parallel-type").hidden = !isTask;
  // Workflows: até o entregável (a partir dele) ou antes/depois de uma atividade
  document.querySelector("#add-type-workflows").hidden = !(isTask || isDeliverable) || !workflowsWithActivities().length;
  document.querySelector("#choose-workflow-before [data-workflow-label]").textContent = isDeliverable ? "Workflow até este entregável" : "Workflow anterior";
  document.querySelector("#choose-workflow-before").dataset.relation = isDeliverable ? "deliverable" : "before";
  document.querySelector("#choose-workflow-after").hidden = !isTask;
  document.querySelector("#add-type-dialog").showModal();
}

function chooseNewActivity(relation = "after") {
  if (addTypeContext === "workflow") return chooseNewWorkflowActivity(relation);
  const project = projects.find((item) => item.id === selectedFlowProjectId);
  if (!project) return showToast("Selecione um projeto para adicionar blocos.");
  const sourceId = pendingFlowCreation?.sourceId || `project:${project.id}`;
  const sourceTask = sourceId.startsWith("task:") ? tasks.find((task) => `task:${task.id}` === sourceId) : null;
  const inheritedDeliverableId = sourceId.startsWith("deliverable:") ? sourceId.slice("deliverable:".length) : getTaskDeliverableIds(sourceTask || {}).find((id) => {
    const deliverable = deliverables.find((item) => item.id === id && item.projectId === project.id);
    return deliverable && (!pendingFlowCreation?.sourcePhase || (deliverable.phase || BACKLOG_PHASE) === pendingFlowCreation.sourcePhase);
  }) || "";
  const inheritedDeliverable = deliverables.find((item) => item.id === inheritedDeliverableId);
  if (inheritedDeliverableId && (isDeliverableCompleted(inheritedDeliverable) || isDeliverableFrozen(inheritedDeliverable))) {
    document.querySelector("#add-type-dialog").close();
    return showToast(isDeliverableFrozen(inheritedDeliverable) ? "A fase deste entregável está congelada e não aceita novas atividades. Descongele-a para continuar." : "Este entregável está concluído e não aceita novas atividades. Reabra-o para continuar.");
  }
  const direction = relation === "before" ? "left" : relation === "parallel" ? "down" : "right";
  const sourcePosition = pendingFlowCreation?.sourcePosition;
  document.querySelector("#add-type-dialog").close();
  pendingFlowCreation = { sourceId, direction, sourcePosition, relation };
  openTaskDialog("", project.name, inheritedDeliverableId);
}

function chooseNewDeliverable() {
  const project = projects.find((item) => item.id === selectedFlowProjectId);
  if (!project) return showToast("Selecione um projeto para adicionar blocos.");
  document.querySelector("#add-type-dialog").close();
  openProjectDialog(project.id);
}

function openShareDialog() {
  const project = projects.find((item) => item.id === selectedFlowProjectId);
  const projectDeliverables = deliverables.filter((item) => item.projectId === project?.id && !isDeliverableCompleted(item) && !isDeliverableFrozen(item));
  const availableTasks = tasks.filter((task) => isPlannedWork(task) && !projectDeliverables.every((deliverable) => getTaskDeliverableIds(task).includes(deliverable.id)));
  if (!projectDeliverables.length) return showToast("Crie primeiro um entregável neste projeto.");
  if (!availableTasks.length) return showToast("Não há atividades de outros projetos para compartilhar.");
  document.querySelector("#share-task-select").innerHTML = availableTasks.map((task) => `<option value="${escapeHtml(task.id)}">${escapeHtml(task.name)} · ${escapeHtml(task.project)}</option>`).join("");
  document.querySelector("#share-deliverable-select").innerHTML = projectDeliverables.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
  document.querySelector("#share-dialog").showModal();
}

function handleShareSave(event) {
  event.preventDefault();
  const taskId = document.querySelector("#share-task-select").value;
  const deliverableId = document.querySelector("#share-deliverable-select").value;
  const project = projects.find((item) => item.id === selectedFlowProjectId);
  const deliverable = deliverables.find((item) => item.id === deliverableId);
  const task = tasks.find((item) => item.id === taskId);
  if (!project || !deliverable || !task) return showToast("Selecione um bloco e um entregável válidos.");
  if (task.project !== project.name) task.projectLinks = [...new Set([...(task.projectLinks || []), project.id])];
  task.sharedDeliverableIds = [...new Set([...(task.sharedDeliverableIds || []), deliverable.id])];
  const source = `task:${task.id}`;
  const target = `deliverable:${deliverable.id}`;
  if (!graphEdges.some((edge) => edge.source === source && edge.target === target)) graphEdges.push({ source, target, blocking: false, userCreated: true });
  deliverablesToPosition.add(deliverable.id);
  saveAll();
  document.querySelector("#share-dialog").close();
  renderFlowchart();
  renderTable();
  showToast("Bloco existente vinculado sem duplicar a atividade.");
}

// ---- Workflows: modelos de processo padrão, montados com atividades encadeadas como no fluxograma do projeto ----
function currentWorkflow() {
  return workflows.find((item) => item.id === selectedWorkflowId);
}

function workflowRootId(workflow) {
  return `project:${workflow.id}`;
}

function workflowActivityLabel(count) {
  return `${count} ${count === 1 ? "atividade" : "atividades"}`;
}

function renderWorkflows() {
  const sorted = [...workflows].sort((first, second) => first.name.localeCompare(second.name, "pt-BR"));
  if (!sorted.some((item) => item.id === selectedWorkflowId)) selectedWorkflowId = "";
  const workflow = currentWorkflow();
  const select = document.querySelector("#workflow-select");
  select.innerHTML = sorted.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
  select.value = selectedWorkflowId;
  document.querySelector("#workflow-picker").classList.toggle("hidden", !workflow);
  document.querySelector("#workflow-edit-button").classList.toggle("hidden", !workflow);
  document.querySelector("#workflow-duplicate-button").classList.toggle("hidden", !workflow);
  document.querySelector("#workflow-layout-button").classList.toggle("hidden", !workflow);
  document.querySelector("#workflow-legend").classList.toggle("hidden", !workflow);
  document.querySelector("#workflow-canvas").classList.toggle("hidden", !workflow);
  document.querySelector("#workflow-empty").classList.toggle("hidden", Boolean(workflow) || sorted.length > 0);
  const list = document.querySelector("#workflow-list");
  list.classList.toggle("hidden", Boolean(workflow) || !sorted.length);
  if (!workflow && sorted.length) {
    list.innerHTML = `<h2>Escolha um workflow</h2><div class="flow-project-cards">${sorted.map((item) => `<button type="button" class="flow-project-card" data-open-workflow="${escapeHtml(item.id)}"><strong>${escapeHtml(item.name)}</strong><small>${workflowActivityLabel((item.activities || []).length)}</small>${item.description ? `<span class="workflow-card-description">${escapeHtml(item.description)}</span>` : ""}</button>`).join("")}</div>`;
    list.querySelectorAll("[data-open-workflow]").forEach((button) => button.addEventListener("click", () => {
      selectedWorkflowId = button.dataset.openWorkflow;
      renderWorkflows();
      workflowFlowchart?.resetView();
    }));
  }
  if (!workflow || !workflowFlowchart) return;
  const rootId = workflowRootId(workflow);
  const activities = workflow.activities || [];
  const nodes = [
    { id: rootId, type: "project", record: { id: workflow.id, name: workflow.name, cardMeta: "WORKFLOW", cardFooter: "INÍCIO DO WORKFLOW" } },
    ...activities.map((activity) => ({
      id: `task:${activity.id}`,
      type: "task",
      record: {
        ...activity,
        recordId: activity.id,
        visualId: `task:${activity.id}`,
        teamNames: (activity.teamIds || []).map((teamId) => teams.find((team) => team.id === teamId)?.name).filter(Boolean),
        cardFill: "#edf4f3",
        cardFooter: activity.effort ? `MODELO · ${hoursLabel(activity.effort)}` : "MODELO DE ATIVIDADE",
      },
    })),
  ];
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = (workflow.edges || []).filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target));
  workflowFlowchart.draw({ nodes, edges, positions: workflow.positions || {}, freeLayout: true });
}

// Duplica o workflow aberto: atividades, ligações e posições ganham ids próprios, então a cópia é independente do original
async function duplicateWorkflow() {
  const workflow = currentWorkflow();
  if (!workflow) return;
  const answer = await askText("Duplicar workflow", "Nome da cópia", uniqueRegistryName(`${workflow.name} (cópia)`, workflows), { required: true });
  const name = (answer || "").trim();
  if (!name) return;
  if (workflows.some((item) => sameRegistryName(item.name, name))) return showToast("Já existe um workflow com esse nome.");
  const id = crypto.randomUUID();
  const activityIds = new Map((workflow.activities || []).map((activity) => [activity.id, crypto.randomUUID()]));
  const mapNodeId = (key) => {
    const [type, oldId, ...rest] = String(key).split(":");
    if (type === "project" && oldId === workflow.id) return [type, id, ...rest].join(":");
    if (type === "task" && activityIds.has(oldId)) return [type, activityIds.get(oldId), ...rest].join(":");
    return key;
  };
  const { updatedAt, ...source } = structuredClone(workflow);
  const copy = {
    ...source,
    id,
    name,
    createdAt: new Date().toISOString(),
    activities: (source.activities || []).map((activity) => ({ ...activity, id: activityIds.get(activity.id), checklist: (activity.checklist || []).map((item) => ({ ...item, id: crypto.randomUUID() })) })),
    edges: (source.edges || []).map((edge) => ({ ...edge, source: mapNodeId(edge.source), target: mapNodeId(edge.target) })),
    positions: Object.fromEntries(Object.entries(source.positions || {}).map(([key, position]) => [mapNodeId(key), position])),
  };
  workflows = [...workflows, copy];
  selectedWorkflowId = id;
  saveAll();
  renderWorkflows();
  workflowFlowchart?.resetView();
  showToast(`Workflow duplicado: “${name}”.`);
}

function openWorkflowDialog(id = "") {
  const workflow = workflows.find((item) => item.id === id);
  document.querySelector("#workflow-form").reset();
  document.querySelector("#workflow-id").value = workflow?.id || "";
  document.querySelector("#workflow-dialog-title").textContent = workflow ? "Editar workflow" : "Novo workflow";
  document.querySelector("#workflow-name").value = workflow?.name || "";
  document.querySelector("#workflow-description").value = workflow?.description || "";
  document.querySelector("#workflow-delete").classList.toggle("hidden", !workflow);
  document.querySelector("#workflow-dialog").showModal();
}

function handleWorkflowSave(event) {
  event.preventDefault();
  const id = document.querySelector("#workflow-id").value;
  const name = document.querySelector("#workflow-name").value.trim();
  const description = document.querySelector("#workflow-description").value.trim();
  if (!name) return showToast("Informe o nome do workflow.");
  if (workflows.some((item) => item.id !== id && item.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"))) {
    document.querySelector("#workflow-name").focus();
    return showToast("Já existe um workflow com esse nome.");
  }
  const oldWorkflow = workflows.find((item) => item.id === id);
  if (oldWorkflow) {
    workflows = workflows.map((item) => item.id === id ? { ...item, name, description, updatedAt: new Date().toISOString() } : item);
  } else {
    const workflow = { id: crypto.randomUUID(), name, description, activities: [], edges: [], positions: {}, createdAt: new Date().toISOString() };
    workflows = [...workflows, workflow];
    selectedWorkflowId = workflow.id;
  }
  saveAll();
  document.querySelector("#workflow-dialog").close();
  if (currentView !== "workflows") setView("workflows");
  else {
    renderWorkflows();
    if (!oldWorkflow) workflowFlowchart?.resetView();
  }
  showToast(oldWorkflow ? "Workflow atualizado." : "Workflow cadastrado. Use + no bloco do workflow para adicionar a primeira atividade.");
}

async function deleteWorkflow(id) {
  const workflow = workflows.find((item) => item.id === id);
  if (!workflow) return;
  const count = (workflow.activities || []).length;
  if (!await askConfirm("Excluir workflow", `Excluir o workflow “${workflow.name}” e ${workflowActivityLabel(count)} do modelo? Atividades já criadas em projetos não são afetadas. Esta ação não pode ser desfeita.`, { confirmLabel: "Excluir", cancelLabel: "Cancelar" })) return;
  workflows = workflows.filter((item) => item.id !== id);
  if (selectedWorkflowId === id) selectedWorkflowId = "";
  saveAll();
  document.querySelector("#workflow-dialog").close();
  renderWorkflows();
  showToast("Workflow excluído.");
}

function updateWorkflow(id, changes) {
  workflows = workflows.map((item) => item.id === id ? { ...item, ...changes(item), updatedAt: new Date().toISOString() } : item);
  saveAll();
}

// Mesmas opções do + do fluxograma do projeto: do bloco do workflow cria uma atividade;
// de uma atividade, cria a anterior, a posterior ou uma em paralelo
function openWorkflowAddDialog(sourceId, direction, sourcePosition) {
  addTypeContext = "workflow";
  pendingWorkflowCreation = { sourceId, direction, sourcePosition };
  const isTask = sourceId.startsWith("task:");
  const first = document.querySelector("#choose-activity-type");
  const second = document.querySelector("#choose-deliverable-type");
  document.querySelector("#add-type-direction").textContent = isTask ? "Escolha a relação com esta atividade." : "Adicione uma atividade ao workflow.";
  first.innerHTML = isTask ? '<span class="add-type-icon">←</span> Atividade anterior' : '<span class="add-type-icon">▣</span> Atividade';
  first.dataset.action = isTask ? "before" : "after";
  second.innerHTML = '<span class="add-type-icon">→</span> Atividade posterior';
  second.dataset.action = "after";
  second.hidden = !isTask;
  document.querySelector("#choose-parallel-type").hidden = !isTask;
  document.querySelector("#add-type-workflows").hidden = true;
  document.querySelector("#add-type-dialog").showModal();
}

function chooseNewWorkflowActivity(relation = "after") {
  const workflow = currentWorkflow();
  document.querySelector("#add-type-dialog").close();
  if (!workflow) return showToast("Selecione um workflow para adicionar atividades.");
  const sourceId = pendingWorkflowCreation?.sourceId || workflowRootId(workflow);
  const direction = relation === "before" ? "left" : relation === "parallel" ? "down" : "right";
  pendingWorkflowCreation = { sourceId, direction, sourcePosition: pendingWorkflowCreation?.sourcePosition, relation };
  openWorkflowActivityDialog();
}

// Usa o mesmo cadastro da atividade, sem os campos que só existem num projeto real (projeto, entregável, status, datas, envios e histórico)
function setTaskDialogMode(mode) {
  taskDialogMode = mode;
  const template = mode === "workflow";
  elements.dialog.classList.toggle("is-template", template);
  document.querySelector("#task-project").required = !template;
  document.querySelector("#task-dialog-eyebrow").textContent = template ? "MODELO DE WORKFLOW" : "PLANEJAMENTO DO TIME";
  document.querySelector("#task-tab-schedule").textContent = template ? "Esforço" : "Prazos";
  document.querySelector("#task-submit").textContent = template ? "Salvar atividade do modelo" : "Salvar atividade";
}

function openWorkflowActivityDialog(id = "") {
  const workflow = currentWorkflow();
  if (!workflow) return;
  const activity = (workflow.activities || []).find((item) => item.id === id);
  if (!activity && id) return;
  if (!activity && !pendingWorkflowCreation) pendingWorkflowCreation = { sourceId: workflowRootId(workflow), direction: "right", relation: "after" };
  elements.form.reset();
  setTaskDialogMode("workflow");
  document.querySelector("#checklist-list").replaceChildren();
  document.querySelector("#checklist-new-date-chip").refreshDateChip?.();
  (activity?.checklist || []).forEach((item) => appendChecklistItem({ id: item.id, text: item.text }));
  refreshTaskOptions("", "");
  document.querySelector("#task-id").value = activity?.id || "";
  document.querySelector("#dialog-title").textContent = activity ? "Editar atividade do workflow" : "Nova atividade do workflow";
  document.querySelector("#task-name").value = activity?.name || "";
  document.querySelector("#task-execution-type").value = activity?.executionType || "internal";
  document.querySelector("#task-people").value = activity?.executionType === "external" ? "" : (activity?.people || []).join(", ");
  renderTaskTeamOptions(activity?.teamIds || []);
  handoffDraft = [];
  updateTaskExecutionFields();
  document.querySelector("#task-priority").value = activity?.priority || "Normal";
  document.querySelector("#task-effort").value = activity?.effort || "";
  document.querySelector("#task-description").value = activity?.description || "";
  updateChecklistCount();
  setTaskTab("general");
  elements.dialog.showModal();
}

function handleWorkflowActivitySave() {
  const workflow = currentWorkflow();
  if (!workflow) return;
  const id = document.querySelector("#task-id").value || crypto.randomUUID();
  const oldActivity = (workflow.activities || []).find((item) => item.id === id);
  const executionType = document.querySelector("#task-execution-type").value;
  const selectedPeople = executionType === "internal" ? splitList(document.querySelector("#task-people").value) : [];
  const selectedTeamIds = executionType === "external" ? [...document.querySelectorAll("#task-team-options input:checked")].map((input) => input.value) : [];
  const peopleByName = new Map(people.map((person) => [person.name.toLocaleLowerCase("pt-BR"), person.name]));
  if (selectedPeople.some((name) => !peopleByName.has(name.toLocaleLowerCase("pt-BR")))) {
    showTaskError("Cadastre as pessoas responsáveis antes de vinculá-las à atividade.", "general", "#task-people-search");
    return;
  }
  const newlyAddedInactive = selectedPeople.filter((name) => {
    const person = people.find((item) => item.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"));
    return person && !isRegistryActive(person) && !(oldActivity?.people || []).includes(person.name);
  });
  if (newlyAddedInactive.length) {
    showTaskError(`Pessoa inativa não pode ser adicionada: ${newlyAddedInactive.join(", ")}. Reative-a em Pessoas.`, "general", "#task-people-search");
    return;
  }
  if (selectedTeamIds.some((teamId) => !isRegistryActive(teams.find((team) => team.id === teamId)) && !(oldActivity?.teamIds || []).includes(teamId))) {
    showTaskError("Time inativo não pode ser adicionado. Reative-o em Pessoas › Times externos.", "general");
    return;
  }
  if (executionType === "external" && !selectedTeamIds.length) {
    showTaskError("Selecione pelo menos um time externo responsável.", "general");
    return;
  }
  const activity = {
    id,
    name: document.querySelector("#task-name").value.trim(),
    description: document.querySelector("#task-description").value.trim(),
    executionType,
    people: selectedPeople.map((name) => peopleByName.get(name.toLocaleLowerCase("pt-BR"))),
    teamIds: selectedTeamIds,
    priority: document.querySelector("#task-priority").value,
    effort: Number(document.querySelector("#task-effort").value) || 0,
    checklist: readChecklist().map((item) => ({ id: item.id, text: item.text })),
  };
  const nodeId = `task:${id}`;
  const creation = pendingWorkflowCreation;
  updateWorkflow(workflow.id, (item) => {
    const activities = oldActivity ? item.activities.map((entry) => entry.id === id ? activity : entry) : [...(item.activities || []), activity];
    if (oldActivity) return { activities };
    // Mesmas regras de ligação do fluxograma do projeto
    let edges = [...(item.edges || [])];
    const positions = { ...(item.positions || {}) };
    const sourceId = creation?.sourceId || workflowRootId(item);
    const relation = creation?.relation || "after";
    const addEdge = (edge) => { if (!edges.some((entry) => entry.source === edge.source && entry.target === edge.target)) edges.push(edge); };
    if (sourceId.startsWith("task:") && relation === "parallel") {
      // Atividade em paralelo: repete as ligações de entrada e saída da atividade de origem
      edges.filter((edge) => edge.source === sourceId || edge.target === sourceId)
        .map(({ vertices, manual, ...edge }) => edge.target === sourceId ? { ...edge, target: nodeId } : { ...edge, source: nodeId })
        .forEach(addEdge);
    } else if (sourceId.startsWith("task:") && relation === "before") {
      addEdge({ source: nodeId, target: sourceId, blocking: false, userCreated: true });
    } else {
      // Atividade posterior: entra entre a atividade de origem e as que vinham depois dela
      if (sourceId.startsWith("task:")) {
        const successors = edges.filter((edge) => edge.source === sourceId && edge.target.startsWith("task:"));
        edges = edges.filter((edge) => !successors.includes(edge));
        successors.forEach(({ vertices, manual, ...edge }) => addEdge({ ...edge, source: nodeId }));
      }
      addEdge({ source: sourceId, target: nodeId, blocking: false, userCreated: true });
    }
    positions[nodeId] = addPositionFrom(creation?.sourcePosition || positions[sourceId], creation?.direction || "right", sourceId, positions);
    return { activities, edges, positions };
  });
  pendingWorkflowCreation = null;
  elements.dialog.close();
  renderWorkflows();
  if (!oldActivity) organizeWorkflow(false);
  showToast(oldActivity ? "Atividade do workflow atualizada." : "Atividade adicionada ao workflow.");
}

// Refaz o layout e redesenha, para as linhas que saem do bloco do workflow acompanharem as novas posições
function organizeWorkflow(fitView = true) {
  if (!workflowFlowchart || !currentWorkflow()) return;
  workflowFlowchart.autoLayout(null, fitView);
  renderWorkflows();
}

async function deleteWorkflowActivity(activityId) {
  const workflow = currentWorkflow();
  const activity = workflow?.activities?.find((item) => item.id === activityId);
  if (!activity) return;
  if (!await askConfirm("Excluir atividade do workflow", `Excluir a atividade “${activity.name}” do workflow? Atividades já criadas em projetos não são afetadas.`, { confirmLabel: "Excluir", cancelLabel: "Cancelar" })) return;
  const nodeId = `task:${activityId}`;
  updateWorkflow(workflow.id, (item) => {
    const positions = { ...(item.positions || {}) };
    delete positions[nodeId];
    return {
      activities: item.activities.filter((entry) => entry.id !== activityId),
      edges: (item.edges || []).filter((edge) => edge.source !== nodeId && edge.target !== nodeId),
      positions,
    };
  });
  renderWorkflows();
  showToast("Atividade excluída do workflow.");
}

// ---- Aplicar um workflow no fluxograma do projeto: as atividades do modelo viram atividades reais ----
function workflowsWithActivities() {
  return workflows.filter((item) => (item.activities || []).length).sort((first, second) => first.name.localeCompare(second.name, "pt-BR"));
}

// Mesmas validações da criação de atividade pelo +: projeto ativo e entregável aberto (não concluído nem congelado)
function chooseApplyWorkflow(relation) {
  const project = projects.find((item) => item.id === selectedFlowProjectId);
  const sourceId = pendingFlowCreation?.sourceId || "";
  document.querySelector("#add-type-dialog").close();
  if (!project) return showToast("Selecione um projeto para aplicar um workflow.");
  if (project.status === "Encerrado") return showToast("O projeto está encerrado e não aceita novas atividades.");
  const sourceTask = sourceId.startsWith("task:") ? tasks.find((task) => `task:${task.id}` === sourceId) : null;
  const deliverableId = sourceId.startsWith("deliverable:") ? sourceId.slice("deliverable:".length) : getTaskDeliverableIds(sourceTask || {}).find((id) => deliverables.some((item) => item.id === id && item.projectId === project.id)) || "";
  const deliverable = deliverables.find((item) => item.id === deliverableId);
  if (!deliverable) return showToast("Não foi possível identificar o entregável desta atividade.");
  if (isDeliverableCompleted(deliverable) || isDeliverableFrozen(deliverable)) {
    return showToast(isDeliverableFrozen(deliverable) ? "A fase deste entregável está congelada e não aceita novas atividades. Descongele-a para continuar." : "Este entregável está concluído e não aceita novas atividades. Reabra-o para continuar.");
  }
  const available = workflowsWithActivities();
  if (!available.length) return showToast("Cadastre um workflow com atividades em Workflows.");
  pendingWorkflowApplication = { projectId: project.id, sourceId, relation, deliverableId };
  const target = relation === "deliverable"
    ? `As atividades do workflow serão criadas até o entregável “${deliverable.name}”.`
    : `As atividades do workflow serão criadas ${relation === "before" ? "antes" : "a partir"} da atividade “${sourceTask?.name || ""}”, no entregável “${deliverable.name}”.`;
  document.querySelector("#apply-workflow-target").textContent = target;
  const select = document.querySelector("#apply-workflow-select");
  select.innerHTML = available.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
  // A partir de uma atividade: em sequência (antes das próximas) ou em paralelo, terminando onde a pessoa escolher
  const fromTask = relation === "after";
  document.querySelector("#apply-workflow-mode").classList.toggle("hidden", !fromTask);
  document.querySelector('[name="apply-workflow-mode"][value="sequence"]').checked = true;
  if (fromTask) {
    const projectDeliverableIds = new Set(deliverables.filter((item) => item.projectId === project.id).map((item) => item.id));
    const candidates = tasks
      .filter((task) => `task:${task.id}` !== sourceId && isPlannedWork(task) && (task.project === project.name || (task.projectLinks || []).includes(project.id)))
      .filter((task) => getTaskDeliverableIds(task).some((id) => projectDeliverableIds.has(id)))
      // Só atividades que não criariam ciclo: a escolhida não pode levar de volta à atividade de origem
      .filter((task) => !hasGraphPath(`task:${task.id}`, sourceId, graphEdges))
      .sort((first, second) => first.name.localeCompare(second.name, "pt-BR"));
    const deliverableName = (task) => deliverables.find((item) => item.id === task.deliverableId)?.name || "";
    document.querySelector("#apply-workflow-end").innerHTML = `<option value="deliverable:${escapeHtml(deliverable.id)}">Entregável “${escapeHtml(deliverable.name)}”</option>${candidates.length ? `<optgroup label="Atividades do projeto">${candidates.map((task) => `<option value="task:${escapeHtml(task.id)}">${escapeHtml(task.name)}${deliverableName(task) ? ` · ${escapeHtml(deliverableName(task))}` : ""}</option>`).join("")}</optgroup>` : ""}`;
  }
  updateApplyWorkflowMode();
  document.querySelector("#apply-workflow-dialog").showModal();
}

function applyWorkflowMode() {
  return pendingWorkflowApplication?.relation === "after" ? document.querySelector('[name="apply-workflow-mode"]:checked')?.value || "sequence" : "";
}

function updateApplyWorkflowMode() {
  document.querySelector("#apply-workflow-end-field").classList.toggle("hidden", applyWorkflowMode() !== "parallel");
  renderApplyWorkflowSummary();
}

// Efeito da ligação nas atividades que já vinham depois da atividade de origem
function applyWorkflowEffect() {
  const application = pendingWorkflowApplication;
  if (application?.relation !== "after") return "";
  const sourceTask = tasks.find((task) => `task:${task.id}` === application.sourceId);
  const nextNames = graphEdges.filter((edge) => edge.source === application.sourceId && edge.target.startsWith("task:"))
    .map((edge) => tasks.find((task) => `task:${task.id}` === edge.target)?.name).filter(Boolean);
  const quoted = nextNames.map((name) => `“${name}”`).join(", ");
  if (applyWorkflowMode() === "parallel") {
    const end = document.querySelector("#apply-workflow-end");
    const endLabel = end.selectedOptions[0]?.textContent || "";
    return `${nextNames.length ? `${quoted} ${nextNames.length === 1 ? "continua sendo a próxima" : "continuam sendo as próximas"} de “${sourceTask?.name}”. ` : ""}O workflow começa depois de “${sourceTask?.name}” e, ao terminar, segue para ${endLabel}.`;
  }
  return nextNames.length ? `${quoted} ${nextNames.length === 1 ? "passa" : "passam"} a vir depois do workflow.` : `O workflow entra entre “${sourceTask?.name}” e o entregável.`;
}

function renderApplyWorkflowSummary() {
  const workflow = workflows.find((item) => item.id === document.querySelector("#apply-workflow-select").value);
  const summary = document.querySelector("#apply-workflow-summary");
  if (!workflow) {
    summary.innerHTML = "";
    return;
  }
  const activities = orderedWorkflowActivities(workflow);
  const effect = applyWorkflowEffect();
  summary.innerHTML = `${workflow.description ? `<p>${escapeHtml(workflow.description)}</p>` : ""}<strong>${workflowActivityLabel(activities.length)} serão criadas como “Não iniciada”, sem datas:</strong><ol>${activities.map((activity) => `<li>${escapeHtml(activity.name)}</li>`).join("")}</ol>${effect ? `<p class="apply-workflow-effect">${escapeHtml(effect)}</p>` : ""}`;
}

// Atividades na ordem do fluxo (das primeiras às últimas), para a prévia
function orderedWorkflowActivities(workflow) {
  const activities = workflow.activities || [];
  const ids = new Set(activities.map((item) => `task:${item.id}`));
  const internal = (workflow.edges || []).filter((edge) => ids.has(edge.source) && ids.has(edge.target));
  const rank = new Map(activities.map((item) => [`task:${item.id}`, 0]));
  for (let pass = 0; pass < activities.length; pass += 1) {
    let changed = false;
    for (const edge of internal) {
      if (rank.get(edge.target) < rank.get(edge.source) + 1 && rank.get(edge.source) + 1 < activities.length) {
        rank.set(edge.target, rank.get(edge.source) + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return [...activities].sort((first, second) => rank.get(`task:${first.id}`) - rank.get(`task:${second.id}`));
}

// Atividades criadas pela mesma aplicação de um workflow, para destacá-las juntas no fluxograma
// Campos usados pelo fluxograma para agrupar e posicionar os cards de um workflow aplicado
function workflowLayoutFields(origin) {
  if (!origin) return {};
  return {
    layoutGroup: workflowApplicationKey(origin),
    layoutIsolated: origin.placement === "parallel" || origin.placement === "deliverable",
  };
}

function workflowApplicationKey(origin) {
  return origin ? origin.applicationId || `${origin.workflowId}|${origin.appliedAt}` : "";
}

function workflowApplicationGroup(taskId) {
  const task = tasks.find((item) => item.id === taskId);
  const key = workflowApplicationKey(task?.workflowOrigin);
  if (!key) return null;
  const related = tasks.filter((item) => workflowApplicationKey(item.workflowOrigin) === key);
  return { recordIds: related.map((item) => item.id), label: `⇄ ${task.workflowOrigin.workflowName} · ${workflowActivityLabel(related.length)}` };
}

function applyWorkflowToProject(event) {
  event.preventDefault();
  const application = pendingWorkflowApplication;
  const workflow = workflows.find((item) => item.id === document.querySelector("#apply-workflow-select").value);
  const project = projects.find((item) => item.id === application?.projectId);
  if (!application || !workflow || !project) return;
  const activities = workflow.activities || [];
  const deliverableNodeId = `deliverable:${application.deliverableId}`;
  const sourceId = application.sourceId;
  const idMap = new Map(activities.map((activity) => [`task:${activity.id}`, `task:${crypto.randomUUID()}`]));
  const internal = (workflow.edges || []).filter((edge) => idMap.has(edge.source) && idMap.has(edge.target));
  // Primeiras atividades: sem antecessora no workflow; últimas: sem sucessora
  const entries = activities.map((activity) => `task:${activity.id}`).filter((id) => !internal.some((edge) => edge.target === id)).map((id) => idMap.get(id));
  const exits = activities.map((activity) => `task:${activity.id}`).filter((id) => !internal.some((edge) => edge.source === id)).map((id) => idMap.get(id));
  const appliedAt = new Date().toISOString();
  const applicationId = crypto.randomUUID();
  // Modo de encaixe guardado para o layout: em paralelo e até o entregável ganham faixa própria
  const placement = application.relation === "deliverable" ? "deliverable" : application.relation !== "before" && applyWorkflowMode() === "parallel" ? "parallel" : "sequence";
  const activePeople = new Map(people.filter(isRegistryActive).map((person) => [person.name, person.name]));
  let removedInactive = false;
  const newTasks = activities.map((activity) => {
    const assignedPeople = (activity.people || []).filter((name) => activePeople.has(name));
    const teamIds = (activity.teamIds || []).filter((teamId) => isRegistryActive(teams.find((team) => team.id === teamId)));
    if (assignedPeople.length !== (activity.people || []).length || teamIds.length !== (activity.teamIds || []).length) removedInactive = true;
    return {
      id: idMap.get(`task:${activity.id}`).slice("task:".length),
      name: activity.name,
      workType: planKind(project),
      project: project.name,
      projectLinks: [],
      deliverableId: application.deliverableId,
      sharedDeliverableIds: [],
      executionType: activity.executionType === "external" ? "external" : "internal",
      teamIds: activity.executionType === "external" ? teamIds : [],
      handoffs: [],
      people: activity.executionType === "external" ? [] : assignedPeople.length ? assignedPeople : [improvementOwner(project)].filter(Boolean),
      start: "",
      end: "",
      actualStart: "",
      status: "Não iniciada",
      priority: activity.priority || "Normal",
      effort: Number(activity.effort) || 0,
      actualEnd: "",
      description: activity.description || "",
      replans: [],
      checklist: (activity.checklist || []).map((item) => ({ id: crypto.randomUUID(), text: item.text, due: "", done: false })),
      workflowOrigin: { workflowId: workflow.id, workflowName: workflow.name, appliedAt, applicationId, placement },
    };
  });

  // Mesmas regras de ligação da criação de atividade pelo + do fluxograma do projeto
  let edges = [...graphEdges];
  const addEdge = (edge) => { if (!edges.some((item) => item.source === edge.source && item.target === edge.target)) edges.push(edge); };
  const link = (source, target, extra = {}) => addEdge({ source, target, blocking: false, userCreated: true, ...extra });
  if (application.relation === "deliverable") {
    entries.forEach((id) => link(`project:${project.id}`, id));
    exits.forEach((id) => link(id, deliverableNodeId, { relation: "task-deliverable" }));
  } else if (application.relation === "before") {
    exits.forEach((id) => link(id, sourceId));
  } else if (applyWorkflowMode() === "parallel") {
    // Em paralelo: as próximas atividades da origem não mudam; o workflow começa nela e termina onde a pessoa escolheu
    const endId = document.querySelector("#apply-workflow-end").value || deliverableNodeId;
    if (hasGraphPath(endId, sourceId, edges)) {
      document.querySelector("#apply-workflow-dialog").close();
      return showToast("Essa associação criaria um ciclo no fluxograma.");
    }
    entries.forEach((id) => link(sourceId, id));
    exits.forEach((id) => link(id, endId, endId.startsWith("deliverable:") ? { relation: "task-deliverable" } : {}));
  } else {
    // Workflow posterior: entra entre a atividade de origem e as atividades que vinham depois dela
    const successorEdges = edges.filter((edge) => edge.source === sourceId && edge.target.startsWith("task:"));
    const sourceReachesDeliverable = edges.some((edge) => edge.source === sourceId && edge.target === deliverableNodeId);
    const needsDeliveryEdge = !successorEdges.length || sourceReachesDeliverable;
    if (needsDeliveryEdge && hasGraphPath(deliverableNodeId, sourceId, edges)) {
      document.querySelector("#apply-workflow-dialog").close();
      return showToast("Essa associação criaria um ciclo no fluxograma.");
    }
    edges = edges.filter((edge) => !successorEdges.includes(edge));
    for (const { vertices, manual, ...edge } of successorEdges) exits.forEach((id) => addEdge({ ...edge, source: id }));
    entries.forEach((id) => link(sourceId, id));
    if (needsDeliveryEdge) {
      edges = edges.filter((edge) => !(edge.source === sourceId && edge.target === deliverableNodeId && edge.relation === "task-deliverable"));
      exits.forEach((id) => link(id, deliverableNodeId, { relation: "task-deliverable" }));
    }
  }
  internal.forEach((edge) => addEdge({ source: idMap.get(edge.source), target: idMap.get(edge.target), blocking: edge.blocking === true, userCreated: true }));

  tasks = [...tasks, ...newTasks];
  graphEdges = edges;
  deliverablesToPosition.add(application.deliverableId);
  pendingWorkflowApplication = null;
  pendingFlowCreation = null;
  saveAll();
  document.querySelector("#apply-workflow-dialog").close();
  renderMetrics();
  renderTable();
  if (currentView === "flowchart") {
    renderFlowchart();
    flowchart?.autoLayout(null, false);
  }
  showToast(`Workflow “${workflow.name}” aplicado: ${workflowActivityLabel(newTasks.length)} ${newTasks.length === 1 ? "criada" : "criadas"}.${removedInactive ? " Pessoas ou times inativos do modelo foram deixados de fora." : ""}`);
}

// Modo expandido do fluxograma: esconde menu, cabeçalho e rodapé e coloca a janela em tela cheia
function setFlowExpanded(expanded) {
  document.body.classList.toggle("flow-expanded", expanded);
  const button = document.querySelector("#flow-expand-button");
  button.textContent = expanded ? "✕ Sair do modo expandido" : "⛶ Expandir";
  button.title = expanded ? "Voltar ao C_Planner normal (Esc)" : "Mostrar o fluxograma na tela inteira";
  if (expanded && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  if (!expanded && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  if (expanded) setTimeout(() => flowchart?.resetView(), 200);
}

function setView(view) {
  if (view !== "flowchart" && document.body.classList.contains("flow-expanded")) setFlowExpanded(false);
  if (view === "changelog" && currentView !== "changelog") viewBeforeChangelog = currentView;
  currentView = view;
  document.querySelectorAll(".nav-item[data-view]").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  document.querySelectorAll(".page-section").forEach((section) => section.classList.add("hidden"));
  document.querySelector(`#${view}-view`).classList.remove("hidden");
  const labels = { flowchart: "Fluxograma", team: "Atividades", blocks: "Bloqueios", projects: "Projetos", improvements: "Melhorias", people: "Pessoas", notifications: "Notificações", settings: "Configurações e backup", changelog: "Changelog", workflows: "Workflows" };
  document.querySelector("#breadcrumb-current").textContent = labels[view];
  if (view === "flowchart") {
    renderFlowchart();
    flowchart?.resetView();
  }
  else if (view === "changelog") renderChangelog();
  else if (view === "workflows") {
    renderWorkflows();
    workflowFlowchart?.resetView();
  }
  else if (view !== "team") renderSecondary(view);
}

function bindDateChip(chip) {
  const input = chip.querySelector("input[type=date]");
  const button = chip.querySelector(".date-button");
  const label = chip.querySelector(".date-button-label");
  const refresh = () => {
    label.textContent = input.value ? dateLabel(input.value) : "";
    button.classList.toggle("has-date", Boolean(input.value));
  };
  button.addEventListener("click", () => { if (input.showPicker) input.showPicker(); else input.focus(); });
  input.addEventListener("change", refresh);
  chip.refreshDateChip = refresh;
  refresh();
}

function appendChecklistItem(item = {}) {
  const li = document.createElement("li");
  li.className = "checklist-item";
  li.dataset.id = item.id || crypto.randomUUID();
  li.innerHTML = `<input type="checkbox" data-check-done aria-label="Concluir item" ${item.done ? "checked" : ""} /><input class="checklist-text" data-check-text maxlength="120" aria-label="Item do checklist" value="${escapeHtml(item.text || "")}" /><span class="date-chip"><button class="icon-button date-button" type="button" title="Data combinada (opcional)" aria-label="Data combinada"><span class="date-button-icon">&#128197;</span><span class="date-button-label"></span></button><input type="date" data-check-due tabindex="-1" aria-hidden="true" value="${escapeHtml(item.due || "")}" /></span><button class="icon-button checklist-remove" type="button" aria-label="Remover item">×</button>`;
  const sync = () => { li.classList.toggle("is-done", li.querySelector("[data-check-done]").checked); updateChecklistCount(); };
  li.querySelector("[data-check-done]").addEventListener("change", sync);
  li.querySelector(".checklist-remove").addEventListener("click", () => { li.remove(); updateChecklistCount(); });
  li.querySelector(".checklist-text").addEventListener("keydown", (event) => { if (event.key === "Enter") event.preventDefault(); });
  bindDateChip(li.querySelector(".date-chip"));
  sync();
  document.querySelector("#checklist-list").append(li);
  updateChecklistCount();
}

function updateChecklistCount() {
  const items = [...document.querySelectorAll("#checklist-list .checklist-item")];
  const done = items.filter((li) => li.querySelector("[data-check-done]").checked).length;
  // No modelo de workflow os itens não são concluídos: mostra só a quantidade
  document.querySelector("#task-checklist-count").textContent = taskDialogMode === "workflow" ? String(items.length) : items.length ? `${done}/${items.length}` : "0";
}

function setTaskTab(tab) {
  document.querySelectorAll("[data-task-tab]").forEach((button) => {
    const active = button.dataset.taskTab === tab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll(".task-tab-panel").forEach((panel) => panel.classList.toggle("hidden", panel.id !== `task-panel-${tab}`));
}

// Mostra o aviso e leva o usuário à aba do cadastro de atividade onde está o campo a corrigir
function showTaskError(message, tab, fieldSelector = "") {
  setTaskTab(tab);
  if (fieldSelector) document.querySelector(fieldSelector)?.focus();
  showToast(message);
}

function renderTaskHistory(task) {
  document.querySelector("#task-tab-history").classList.toggle("hidden", !task);
  const period = (start, end) => `${formatCompletionDate(start) || "sem início"} → ${formatCompletionDate(end) || "sem fim"}`;
  const row = (at, kind, content, note) => ({ at: at || "", html: `<li class="history-row"><time>${escapeHtml(at ? new Date(at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—")}</time><span class="history-kind">${kind}</span><span>${content}</span>${note ? `<small>${escapeHtml(note)}</small>` : ""}</li>` });
  const replans = (task?.replans || []).map((entry) => row(entry.changedAt, "Datas previstas", `De <strong>${escapeHtml(period(entry.oldStart, entry.oldEnd))}</strong> para <strong>${escapeHtml(period(entry.newStart, entry.newEnd))}</strong>`, entry.reason));
  const blocks = (task?.blocks || []).map((block) => row(block.at, "Bloqueio", block.until
    ? `De <strong>${escapeHtml(formatCompletionDate(block.since))}</strong> a <strong>${escapeHtml(formatCompletionDate(block.until))}</strong> (${blockDaysLabel(block.since, block.until)})`
    : `Desde <strong>${escapeHtml(formatCompletionDate(block.since))}</strong> (${blockDaysLabel(block.since)}, em aberto)`, blockReasonWithLabel(block)));
  const entries = [...replans, ...blocks].reverse().sort((first, second) => second.at.localeCompare(first.at));
  document.querySelector("#task-history-empty").classList.toggle("hidden", entries.length > 0);
  document.querySelector("#task-history-list").innerHTML = entries.map((entry) => entry.html).join("");
}

// Campos do bloqueio no cadastro: aparecem com o status "Bloqueada"; um bloqueio novo começa com a data de hoje.
function updateTaskBlockFields() {
  document.querySelector("#task-block-fields").classList.toggle("hidden", document.querySelector("#task-status").value !== "Bloqueada");
}

function readChecklist() {
  return [...document.querySelectorAll("#checklist-list .checklist-item")].map((li) => ({
    id: li.dataset.id,
    text: li.querySelector("[data-check-text]").value.trim(),
    due: li.querySelector("[data-check-due]").value,
    done: li.querySelector("[data-check-done]").checked,
  })).filter((item) => item.text);
}

document.querySelector("#checklist-add").addEventListener("click", () => {
  const text = document.querySelector("#checklist-new-text");
  const due = document.querySelector("#checklist-new-due");
  if (!text.value.trim()) return text.focus();
  appendChecklistItem({ text: text.value.trim(), due: due.value });
  text.value = "";
  due.value = "";
  document.querySelector("#checklist-new-date-chip").refreshDateChip();
  text.focus();
});

bindDateChip(document.querySelector("#checklist-new-date-chip"));

document.querySelector("#checklist-new-text").addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  document.querySelector("#checklist-add").click();
});

function openTaskDialog(id = "", defaultProject = "", defaultDeliverableId = "") {
  const task = tasks.find((item) => item.id === id);
  const taskProjectName = task?.project || defaultProject;
  const initialDeliverableId = task?.deliverableId || defaultDeliverableId;
  relatedDraft = task?.relatedTaskId ? { kind: "task", id: task.relatedTaskId } : task && taskWorkType(task) === "unplanned" && task.project ? { kind: "plan", name: task.project } : null;
  elements.form.reset();
  setTaskDialogMode("task");
  document.querySelector("#checklist-list").replaceChildren();
  document.querySelector("#checklist-new-date-chip").refreshDateChip?.();
  (task?.checklist || []).forEach(appendChecklistItem);
  // Criada pelo fluxograma: tipo do plano (projeto ou melhoria). Nova pela tabela: não planejada.
  // Atividade de projeto ou melhoria existente não muda de tipo (está no fluxograma).
  const fromFlow = !task && Boolean(pendingFlowCreation || defaultProject);
  const flowKind = planKind(projects.find((item) => item.name === defaultProject));
  const workTypeSelect = document.querySelector("#task-work-type");
  workTypeSelect.value = task ? taskWorkType(task) : fromFlow ? flowKind : "unplanned";
  workTypeSelect.disabled = fromFlow || Boolean(task && isPlannedWork(task));
  document.querySelector("#task-work-type-note").textContent = fromFlow
    ? `Criada pelo fluxograma: atividade de ${flowKind === "improvement" ? "melhoria" : "projeto"}.`
    : task && isPlannedWork(task) ? "Atividade do fluxograma: o tipo não pode ser alterado." : "";
  refreshTaskOptions(taskProjectName, initialDeliverableId);
  document.querySelector("#task-id").value = task?.id || "";
  document.querySelector("#dialog-title").textContent = task ? "Editar atividade" : "Nova atividade";
  document.querySelector("#task-name").value = task?.name || "";
  updateTaskWorkTypeFields();
  document.querySelector("#task-execution-type").value = task?.executionType || "internal";
  document.querySelector("#task-people").value = task?.executionType === "external" ? "" : (task?.people || []).join(", ");
  renderTaskTeamOptions(task?.teamIds || []);
  handoffDraft = (task?.handoffs || []).map((item) => ({ ...item }));
  updateTaskExecutionFields();
  document.querySelector("#task-start").value = task?.start || "";
  document.querySelector("#task-end").value = task?.end || "";
  document.querySelector("#task-actual-start").value = task?.actualStart || "";
  document.querySelector("#task-status").value = task?.status || "Não iniciada";
  renderBlockFields(document.querySelector("#task-block-fields"), task?.status === "Bloqueada" ? currentBlock(task) : { since: localDateValue() });
  updateTaskBlockFields();
  document.querySelector("#task-requester").value = task?.requester || "";
  document.querySelector("#task-priority").value = task?.priority || "Normal";
  document.querySelector("#task-effort").value = task?.effort || "";
  fillTaskRecurrence(task);
  document.querySelector("#task-actual-end").value = task?.actualEnd || "";
  document.querySelector("#task-description").value = task?.description || "";
  const origin = task?.workflowOrigin;
  document.querySelector("#task-workflow-origin").classList.toggle("hidden", !origin);
  document.querySelector("#task-workflow-origin").textContent = origin ? `⇄ Criada a partir do workflow “${origin.workflowName}” em ${new Date(origin.appliedAt).toLocaleDateString("pt-BR")}.` : "";
  renderTaskHistory(task);
  updateChecklistCount();
  setTaskTab("general");
  document.querySelector("#task-people").dataset.ownerDefault = "";
  if (!task) applyImprovementOwnerDefault();
  consideredAbsenceDraft = (task?.consideredAbsences || []).map((item) => ({ ...item }));
  updateTaskAbsenceWarning();
  elements.dialog.showModal();
}

// Projeto: projeto obrigatório e entregável. Não planejada: projeto relacionado opcional. Sustentação: sem projeto.
// Projeto: projeto obrigatório. Melhoria: melhoria obrigatória. Não planejada: projeto ou melhoria relacionado, opcional. Sustentação: sem plano.
function updateTaskWorkTypeFields() {
  const type = document.querySelector("#task-work-type").value;
  const projectSelect = document.querySelector("#task-project");
  const planned = type === "project" || type === "improvement";
  // Não planejada: o vínculo é escolhido pela busca (projeto, melhoria ou atividade interna).
  document.querySelector("#task-project-field").classList.toggle("hidden", type === "support" || type === "unplanned");
  document.querySelector("#task-related-field").classList.toggle("hidden", type !== "unplanned");
  document.querySelector("#task-requester-field").classList.toggle("hidden", type !== "unplanned");
  if (type === "unplanned" && !relatedDraft && projectSelect.value) relatedDraft = { kind: "plan", name: projectSelect.value };
  renderRelatedField();
  document.querySelector("#task-deliverable-field").classList.toggle("hidden", !planned);
  document.querySelector("#task-project-label").innerHTML = type === "project" ? "Projeto <b>*</b>" : type === "improvement" ? "Melhoria <b>*</b>" : "Relacionada a (opcional)";
  projectSelect.required = taskDialogMode !== "workflow" && planned;
  const selectedDeliverable = document.querySelector("#task-deliverable").value;
  refreshTaskProjectOptions(projectSelect.value);
  refreshDeliverableOptions(projectSelect.value, selectedDeliverable);
}

// Lista de planos conforme o tipo: só projetos, só melhorias, ou os dois em grupos (não planejada).
function refreshTaskProjectOptions(selected = "") {
  const type = document.querySelector("#task-work-type").value;
  const projectSelect = document.querySelector("#task-project");
  const available = (kind) => projects
    .filter((project) => planKind(project) === kind && (project.status !== "Encerrado" || project.name === selected))
    .sort((first, second) => first.name.localeCompare(second.name, "pt-BR"));
  const option = (project) => `<option value="${escapeHtml(project.name)}">${escapeHtml(project.name)}${project.status === "Encerrado" ? " (encerrado)" : ""}</option>`;
  const empty = type === "project" ? "Selecione um projeto" : type === "improvement" ? "Selecione uma melhoria" : "Nenhum";
  const body = type === "unplanned"
    ? [["Projetos", "project"], ["Melhorias", "improvement"]].map(([label, kind]) => {
      const items = available(kind);
      return items.length ? `<optgroup label="${label}">${items.map(option).join("")}</optgroup>` : "";
    }).join("")
    : available(type === "improvement" ? "improvement" : "project").map(option).join("");
  projectSelect.innerHTML = `<option value="">${empty}</option>${body}`;
  projectSelect.value = [...projectSelect.options].some((item) => item.value === selected) ? selected : "";
}

function refreshTaskOptions(selectedProject = "", selectedDeliverableId = "") {
  refreshTaskProjectOptions(selectedProject);
  refreshDeliverableOptions(document.querySelector("#task-project").value, selectedDeliverableId);
  closePeopleSuggestions();
}

function renderTaskTeamOptions(selectedTeamIds = []) {
  const options = document.querySelector("#task-team-options");
  const availableTeams = teams.filter((team) => isRegistryActive(team) || selectedTeamIds.includes(team.id));
  options.innerHTML = availableTeams.map((team) => `<label class="team-checkbox"><input type="checkbox" value="${escapeHtml(team.id)}" ${selectedTeamIds.includes(team.id) ? "checked" : ""} /><span>${escapeHtml(team.name)}${isRegistryActive(team) ? "" : " (inativo)"}</span></label>`).join("");
  renderTeamPicker();
}

function updateTaskExecutionFields() {
  const isExternal = document.querySelector("#task-execution-type").value === "external";
  document.querySelector("#task-people-field").classList.toggle("hidden", isExternal);
  document.querySelector("#task-teams-field").classList.toggle("hidden", !isExternal);
  // A aba Envios só existe quando a execução é por outro(s) time(s)
  document.querySelector("#task-tab-handoffs").classList.toggle("hidden", !isExternal);
  if (!isExternal && document.querySelector("#task-tab-handoffs").classList.contains("active")) setTaskTab("general");
  if (isExternal) closePeopleSuggestions();
  else teamPicker?.close();
  renderTeamPicker();
  renderTaskHandoffs();
}

let handoffDraft = [];

// Indicador da aba Envios: quantidade de envios registrados; fica em destaque se algum time ainda não tem envio (mesmo critério do filtro "Envio pendente")
function updateHandoffCount() {
  const teamIds = selectedTaskTeamIds();
  const registered = handoffDraft.filter((item) => teamIds.includes(item.teamId) && (item.reference.trim() || item.note.trim()));
  const pending = teamIds.some((teamId) => !registered.some((item) => item.teamId === teamId));
  const badge = document.querySelector("#task-handoff-count");
  badge.textContent = String(registered.length);
  badge.classList.toggle("is-pending", pending);
  badge.title = pending ? "Há time sem envio registrado" : "";
}

function selectedTaskTeamIds() {
  return [...document.querySelectorAll("#task-team-options input:checked")].map((input) => input.value);
}

function renderTaskHandoffs() {
  const container = document.querySelector("#task-handoff-list");
  const teamIds = document.querySelector("#task-execution-type").value === "external" ? selectedTaskTeamIds() : [];
  updateHandoffCount();
  if (!teamIds.length) {
    container.innerHTML = '<p class="handoff-empty">Marque os times externos na aba Geral para registrar os envios.</p>';
    return;
  }
  container.replaceChildren(...teamIds.map((teamId) => {
    const team = teams.find((item) => item.id === teamId);
    const channels = teamChannels(team);
    const block = document.createElement("div");
    block.className = "handoff-team";
    const channelInfo = channels.length
      ? `<ul class="handoff-channels">${channels.map((channel) => `<li><strong>${escapeHtml(channelTypeLabel(channel.type))}</strong>${channel.instructions ? ` — ${escapeHtml(channel.instructions)}` : ""}</li>`).join("")}</ul>`
      : '<p class="field-note">Este time não tem forma de envio cadastrada. Cadastre em Pessoas › Times externos.</p>';
    block.innerHTML = `<div class="handoff-team-heading"><strong>${escapeHtml(team?.name || "Time")}</strong><button class="button button-secondary action-button" type="button" data-handoff-add>＋ Adicionar envio</button></div>${channelInfo}<div class="handoff-rows"></div>`;
    const rows = block.querySelector(".handoff-rows");
    const teamHandoffs = handoffDraft.filter((item) => item.teamId === teamId);
    if (!teamHandoffs.length) rows.innerHTML = '<p class="handoff-empty">Nenhum envio registrado.</p>';
    teamHandoffs.forEach((handoff) => rows.append(buildHandoffRow(handoff, channels)));
    block.querySelector("[data-handoff-add]").addEventListener("click", () => {
      const channel = channels[0];
      const handoff = { id: crypto.randomUUID(), teamId, channelId: channel?.id || "", channelType: channel?.type || "other", reference: "", sentAt: localDateValue(), note: "" };
      handoffDraft = [...handoffDraft, handoff];
      renderTaskHandoffs();
      container.querySelector(`[data-handoff-id="${handoff.id}"] [data-handoff-reference]`)?.focus();
    });
    return block;
  }));
}

function buildHandoffRow(handoff, channels) {
  const row = document.createElement("div");
  row.className = "handoff-row";
  row.dataset.handoffId = handoff.id;
  const update = (changes) => {
    handoffDraft = handoffDraft.map((item) => item.id === handoff.id ? { ...item, ...changes } : item);
    Object.assign(handoff, changes);
    updateHandoffCount();
  };
  const channelField = channels.length > 1
    ? `<label class="form-field"><span>Forma usada</span><select data-handoff-channel>${channels.map((channel) => `<option value="${escapeHtml(channel.id)}" ${channel.id === handoff.channelId ? "selected" : ""}>${escapeHtml(channelTypeLabel(channel.type))}</option>`).join("")}${channels.some((channel) => channel.id === handoff.channelId) ? "" : `<option value="${escapeHtml(handoff.channelId)}" selected>${escapeHtml(channelTypeLabel(handoff.channelType))}</option>`}</select></label>`
    : "";
  row.innerHTML = `${channelField}<label class="form-field handoff-reference"><span data-handoff-reference-label>${handoffReferenceLabel(handoff.channelType)}</span><input data-handoff-reference maxlength="200" value="${escapeHtml(handoff.reference || "")}" /></label><label class="form-field"><span>Data de envio</span><input type="date" data-handoff-date value="${escapeHtml(handoff.sentAt || "")}" /></label><label class="form-field handoff-note"><span>Observação</span><input data-handoff-note maxlength="300" placeholder="Opcional" value="${escapeHtml(handoff.note || "")}" /></label><button class="dialog-close handoff-remove" type="button" data-handoff-remove aria-label="Remover envio" title="Remover envio">×</button>`;
  row.querySelector("[data-handoff-channel]")?.addEventListener("change", (event) => {
    const channel = channels.find((item) => item.id === event.target.value);
    update({ channelId: event.target.value, channelType: channel?.type || handoff.channelType });
    row.querySelector("[data-handoff-reference-label]").textContent = handoffReferenceLabel(handoff.channelType);
  });
  row.querySelector("[data-handoff-reference]").addEventListener("input", (event) => update({ reference: event.target.value }));
  row.querySelector("[data-handoff-reference]").addEventListener("keydown", (event) => { if (event.key === "Enter") event.preventDefault(); });
  row.querySelector("[data-handoff-note]").addEventListener("input", (event) => update({ note: event.target.value }));
  row.querySelector("[data-handoff-note]").addEventListener("keydown", (event) => { if (event.key === "Enter") event.preventDefault(); });
  row.querySelector("[data-handoff-date]").addEventListener("change", (event) => update({ sentAt: event.target.value }));
  row.querySelector("[data-handoff-remove]").addEventListener("click", () => {
    handoffDraft = handoffDraft.filter((item) => item.id !== handoff.id);
    renderTaskHandoffs();
  });
  return row;
}

async function handleTaskTeamToggle(event) {
  const input = event.target;
  if (!input.matches("input[type=checkbox]")) return;
  if (!input.checked && handoffDraft.some((item) => item.teamId === input.value && (item.reference.trim() || item.note.trim()))) {
    const teamName = teams.find((team) => team.id === input.value)?.name || "este time";
    if (!await askConfirm("Descartar envios", `Os envios registrados para “${teamName}” serão descartados. Continuar?`, { confirmLabel: "Descartar", cancelLabel: "Cancelar" })) {
      input.checked = true;
      renderTeamPicker();
      return;
    }
  }
  if (!input.checked) handoffDraft = handoffDraft.filter((item) => item.teamId !== input.value);
  updateTaskExecutionFields();
}

// ===== "Relacionada a" da atividade não planejada: busca entre projetos, melhorias e atividades internas abertas =====
let relatedDraft = null; // { kind: "plan", name } ou { kind: "task", id }
const RELATED_SUGGESTION_LIMIT = 8;

// Atividade de Sustentação interna vinculada (mesmo concluída); some se ela foi excluída.
function relatedSupportTask(task) {
  return task?.relatedTaskId ? tasks.find((item) => item.id === task.relatedTaskId && taskWorkType(item) === "support") || null : null;
}

// Não planejadas ligadas a uma atividade de Sustentação interna.
const linkedUnplannedTasks = (task) => tasks.filter((item) => item.relatedTaskId === task.id && taskWorkType(item) === "unplanned");

function relatedDraftItem() {
  if (relatedDraft?.kind === "task") {
    const task = tasks.find((item) => item.id === relatedDraft.id);
    return task ? { type: "Atividade interna", label: task.name } : null;
  }
  if (relatedDraft?.kind === "plan") {
    const project = projects.find((item) => item.name === relatedDraft.name);
    return project ? { type: isImprovement(project) ? "Melhoria" : "Projeto", label: project.name } : null;
  }
  return null;
}

// Sem busca: atividades internas em andamento primeiro, depois as demais abertas e os planos ativos.
function relatedCandidates(query) {
  const search = normalizeSearchText(query.trim());
  const currentId = document.querySelector("#task-id").value;
  const statusRank = { "Em andamento": 0, Bloqueada: 1, "Não iniciada": 2 };
  const internal = tasks
    .filter((task) => task.id !== currentId && taskWorkType(task) === "support" && !CLOSED_TASK_STATUSES.includes(task.status))
    .map((task) => ({ kind: "task", id: task.id, type: "Atividade interna", label: task.name, rank: statusRank[task.status] ?? 3 }));
  const plans = projects
    .filter((project) => project.status !== "Encerrado")
    .map((project) => ({ kind: "plan", name: project.name, type: isImprovement(project) ? "Melhoria" : "Projeto", label: project.name, rank: isImprovement(project) ? 5 : 4 }));
  const matches = [...internal, ...plans]
    .filter((item) => !search || normalizeSearchText(item.label).includes(search))
    .sort((first, second) => first.rank - second.rank || first.label.localeCompare(second.label, "pt-BR"));
  return search ? matches : matches.slice(0, RELATED_SUGGESTION_LIMIT);
}

function renderRelatedField() {
  const item = relatedDraftItem();
  if (!item) relatedDraft = null;
  const chip = document.querySelector("#task-related-chip");
  const input = document.querySelector("#task-related-search");
  chip.hidden = !item;
  input.hidden = Boolean(item);
  chip.innerHTML = item ? `<span class="related-chip-type">${escapeHtml(item.type)}</span><span class="related-chip-label" title="${escapeHtml(item.label)}">${escapeHtml(item.label)}</span><button type="button" class="related-chip-remove" aria-label="Remover vínculo" title="Remover vínculo">×</button>` : "";
  chip.querySelector(".related-chip-remove")?.addEventListener("click", () => {
    relatedDraft = null;
    input.value = "";
    renderRelatedField();
    input.focus();
  });
}

function renderLinkedUnplanned(task) {
  if (taskWorkType(task) !== "support") return "";
  const linked = linkedUnplannedTasks(task);
  if (!linked.length) return "";
  return `<small class="linked-unplanned" title="Não planejadas ligadas: ${escapeHtml(linked.map((item) => item.name).join(", "))}">↳ ${linked.length} ${linked.length === 1 ? "não planejada ligada" : "não planejadas ligadas"}</small>`;
}

function closeRelatedSuggestions() {
  const suggestions = document.querySelector("#related-suggestions");
  suggestions.hidden = true;
  suggestions.replaceChildren();
  document.querySelector("#task-related-search").setAttribute("aria-expanded", "false");
}

function updateRelatedSuggestions() {
  const input = document.querySelector("#task-related-search");
  const suggestions = document.querySelector("#related-suggestions");
  const matches = relatedCandidates(input.value);
  suggestions.replaceChildren(...(matches.length ? matches.map((item) => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "people-suggestion related-suggestion";
    option.setAttribute("role", "option");
    option.innerHTML = `<span class="related-chip-type">${escapeHtml(item.type)}</span>${escapeHtml(item.label)}`;
    option.addEventListener("pointerdown", (event) => event.preventDefault());
    option.addEventListener("click", () => {
      relatedDraft = item.kind === "task" ? { kind: "task", id: item.id } : { kind: "plan", name: item.name };
      input.value = "";
      closeRelatedSuggestions();
      renderRelatedField();
    });
    return option;
  }) : [Object.assign(document.createElement("div"), { className: "related-empty", textContent: "Nada encontrado." })]));
  suggestions.hidden = false;
  input.setAttribute("aria-expanded", "true");
}

// ===== Seletor com várias escolhas (responsáveis e times externos): etiquetas + lista com busca =====
// Cada uso informa os itens da lista, os escolhidos (etiquetas) e o que fazer ao marcar ou desmarcar.
let peoplePicker = null;
let teamPicker = null;

function createMultiPicker({ root, box, chips, search, list, idPrefix, items, selected, toggle, emptyText, placeholders }) {
  let active = -1;
  const isOpen = () => !list.hidden;
  function close() {
    list.hidden = true;
    list.replaceChildren();
    active = -1;
    search.setAttribute("aria-expanded", "false");
  }
  function renderChips() {
    const chosen = selected();
    chips.innerHTML = chosen.map((item, index) => `<span class="people-chip${item.tag ? " inactive" : ""}"><span class="people-chip-name">${escapeHtml(item.label)}</span>${item.tag ? `<small>${escapeHtml(item.tag)}</small>` : ""}<button type="button" class="people-chip-remove" data-chip-index="${index}" aria-label="Remover ${escapeHtml(item.label)}" title="Remover">×</button></span>`).join("");
    chips.querySelectorAll("[data-chip-index]").forEach((button) => button.addEventListener("click", () => {
      toggle(chosen[Number(button.dataset.chipIndex)].key);
      search.focus();
    }));
    search.placeholder = chosen.length ? placeholders[1] : placeholders[0];
  }
  function refresh() {
    const query = normalizeSearchText(search.value.trim());
    const chosen = new Set(selected().map((item) => item.key));
    const matches = items().filter((item) => normalizeSearchText(item.label).includes(query));
    const scroll = list.scrollTop;
    active = Math.min(Math.max(active, matches.length ? 0 : -1), matches.length - 1);
    list.replaceChildren(...(matches.length ? matches.map((item, index) => {
      const checked = chosen.has(item.key);
      const option = document.createElement("div");
      option.className = `people-suggestion people-option${index === active ? " active" : ""}`;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(checked));
      option.id = `${idPrefix}-option-${index}`;
      option.innerHTML = `<span class="people-check${checked ? " checked" : ""}" aria-hidden="true">${checked ? "✓" : ""}</span><span class="people-option-name">${escapeHtml(item.label)}</span>${item.hint ? `<small class="${escapeHtml(item.hintClass || "")}">${escapeHtml(item.hint)}</small>` : ""}`;
      option.addEventListener("pointerdown", (event) => event.preventDefault());
      option.addEventListener("click", () => {
        active = index;
        // Depois de escolher pela busca, limpa o texto para buscar o próximo.
        if (search.value) {
          search.value = "";
          active = 0;
        }
        toggle(item.key);
      });
      return option;
    }) : [Object.assign(document.createElement("div"), { className: "related-empty", textContent: emptyText(query) })]));
    list.scrollTop = scroll;
    list.hidden = false;
    search.setAttribute("aria-expanded", "true");
    search.setAttribute("aria-activedescendant", active >= 0 ? `${idPrefix}-option-${active}` : "");
  }
  function move(step) {
    const options = [...list.querySelectorAll(".people-option")];
    if (!options.length) return;
    active = (active + step + options.length) % options.length;
    options.forEach((option, index) => option.classList.toggle("active", index === active));
    options[active].scrollIntoView({ block: "nearest" });
    search.setAttribute("aria-activedescendant", options[active].id);
  }
  search.addEventListener("focus", refresh);
  search.addEventListener("click", refresh);
  search.addEventListener("input", () => {
    active = 0;
    refresh();
  });
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen()) refresh();
      else move(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter" || (event.key === " " && isOpen() && !search.value)) {
      event.preventDefault();
      list.querySelector(".people-option.active")?.click();
    } else if (event.key === "Backspace" && !search.value) {
      const chosen = selected();
      if (chosen.length) toggle(chosen.at(-1).key);
    }
  });
  box.addEventListener("click", (event) => {
    if (!event.target.closest("button")) search.focus();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!root.contains(event.target)) close();
  });
  return {
    close,
    reset() {
      close();
      search.value = "";
    },
    render() {
      renderChips();
      if (isOpen()) refresh();
    },
  };
}

// Responsáveis: o campo oculto #task-people guarda os nomes separados por vírgula (é o que o restante do formulário lê e grava).
const selectedTaskPeople = () => splitList(document.querySelector("#task-people").value);
const personKey = (name) => name.toLocaleLowerCase("pt-BR");

function setTaskPeople(names) {
  const field = document.querySelector("#task-people");
  field.value = names.join(", ");
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

function renderPeoplePicker() {
  peoplePicker?.render();
}

function closePeopleSuggestions() {
  peoplePicker?.close();
}

function renderTeamPicker() {
  teamPicker?.render();
}

function refreshDeliverableOptions(projectName, selectedDeliverableId = "") {
  const project = projects.find((item) => item.name === projectName);
  const projectDeliverables = project ? deliverables.filter((item) => item.projectId === project.id && (item.id === selectedDeliverableId || (!isDeliverableCompleted(item) && !isDeliverableFrozen(item)))) : [];
  const select = document.querySelector("#task-deliverable");
  select.innerHTML = `<option value="">Selecione um entregável</option>${projectDeliverables.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}${isDeliverableCompleted(item) ? " (concluído)" : isDeliverableFrozen(item) ? " (fase congelada)" : ""}</option>`).join("")}`;
  select.disabled = projectDeliverables.length === 0;
  select.value = selectedDeliverableId;
}

function hasGraphPath(startId, targetId, edges) {
  const pending = [startId];
  const visited = new Set();
  while (pending.length) {
    const currentId = pending.pop();
    if (currentId === targetId) return true;
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    for (const edge of edges) {
      if (edge.source === currentId && !visited.has(edge.target)) pending.push(edge.target);
    }
  }
  return false;
}

function handleTaskSave(event) {
  event.preventDefault();
  if (taskDialogMode === "workflow") return handleWorkflowActivitySave();
  const id = document.querySelector("#task-id").value || crypto.randomUUID();
  const oldTask = tasks.find((item) => item.id === id);
  // Atividade de projeto não deixa de ser de projeto; criada pelo fluxograma, é sempre de projeto.
  // Atividade de projeto ou melhoria não muda de tipo; criada pelo fluxograma, segue o tipo do plano.
  const workType = oldTask && isPlannedWork(oldTask) ? taskWorkType(oldTask) : document.querySelector("#task-work-type").value;
  const projectWork = workType === "project" || workType === "improvement";
  const relatedItem = workType === "unplanned" ? relatedDraftItem() : null;
  const projectName = workType === "support" ? "" : workType === "unplanned" ? (relatedItem && relatedDraft.kind === "plan" ? relatedDraft.name : "") : document.querySelector("#task-project").value.trim();
  const deliverableId = projectWork ? document.querySelector("#task-deliverable").value : "";
  const end = document.querySelector("#task-end").value;
  const status = document.querySelector("#task-status").value;
  const enteredActualStart = document.querySelector("#task-actual-start").value;
  const actualStart = enteredActualStart || (status === "Em andamento" && (!oldTask || oldTask.status !== "Em andamento") ? localDateValue() : "");
  const executionType = document.querySelector("#task-execution-type").value;
  const selectedPeople = executionType === "internal" ? splitList(document.querySelector("#task-people").value) : [];
  const selectedTeamIds = executionType === "external" ? [...document.querySelectorAll("#task-team-options input:checked")].map((input) => input.value) : [];
  const peopleByName = new Map(people.map((person) => [person.name.toLocaleLowerCase("pt-BR"), person.name]));
  const unknownPeople = selectedPeople.filter((name) => !peopleByName.has(name.toLocaleLowerCase("pt-BR")));
  const project = projects.find((item) => item.name === projectName);
  const invalidPlan = !project || (project.status === "Encerrado" && project.name !== oldTask?.project) || (projectWork && planKind(project) !== workType);
  if (projectWork ? invalidPlan : (projectName && invalidPlan)) {
    showTaskError(workType === "improvement" ? "Cadastre ou selecione uma melhoria ativa antes de salvar a atividade."
      : projectWork ? "Cadastre ou selecione um projeto ativo antes de salvar a atividade." : "Selecione um projeto ou melhoria ativo, ou deixe o campo em branco.", "general", "#task-project");
    return;
  }
  if (deliverableId && !deliverables.some((item) => item.id === deliverableId && item.projectId === project.id)) {
    showTaskError("Selecione um entregável deste projeto.", "general", "#task-deliverable");
    return;
  }
  const chosenDeliverable = deliverables.find((item) => item.id === deliverableId);
  if (deliverableId && deliverableId !== oldTask?.deliverableId && (isDeliverableCompleted(chosenDeliverable) || isDeliverableFrozen(chosenDeliverable))) {
    showTaskError(isDeliverableFrozen(chosenDeliverable) ? "A fase deste entregável está congelada e não aceita novas atividades." : "Este entregável está concluído e não aceita novas atividades.", "general", "#task-deliverable");
    return;
  }
  if (unknownPeople.length) {
    showTaskError("Cadastre as pessoas responsáveis antes de vinculá-las à atividade.", "general", "#task-people-search");
    return;
  }
  const newlyAddedInactive = selectedPeople.filter((name) => {
    const person = people.find((item) => item.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"));
    return person && !isRegistryActive(person) && !(oldTask?.people || []).includes(person.name);
  });
  if (newlyAddedInactive.length) {
    showTaskError(`Pessoa inativa não pode ser adicionada: ${newlyAddedInactive.join(", ")}. Reative-a em Pessoas.`, "general", "#task-people-search");
    return;
  }
  const newlyAddedInactiveTeams = selectedTeamIds.filter((teamId) => !isRegistryActive(teams.find((team) => team.id === teamId)) && !(oldTask?.teamIds || []).includes(teamId));
  if (newlyAddedInactiveTeams.length) {
    showTaskError("Time inativo não pode ser adicionado. Reative-o em Pessoas › Times externos.", "general");
    return;
  }
  if (executionType === "external" && !selectedTeamIds.length) {
    showTaskError("Selecione pelo menos um time externo responsável.", "general");
    return;
  }
  const blockFields = document.querySelector("#task-block-fields");
  // Bloqueada antes de existir o motivo: pode ser salva sem ele, enquanto o campo não for preenchido.
  const legacyBlock = oldTask?.status === "Bloqueada" && !currentBlock(oldTask)
    && !blockFields.querySelector("[data-block-reason]").value && !blockFields.querySelector("[data-block-detail]").value.trim() && !blockFields.querySelector("[data-block-since]").value
    && !blockFields.querySelector("[data-block-waiting]").value.trim();
  const blockResult = status === "Bloqueada" && !legacyBlock ? readBlockFields(blockFields) : {};
  if (blockResult.error) {
    showTaskError(blockResult.error, "general", `#task-block-fields ${blockResult.field}`);
    return;
  }
  const assignedPeople = selectedPeople.map((name) => peopleByName.get(name.toLocaleLowerCase("pt-BR")));
  const task = withStatusBlocks({
    id,
    name: document.querySelector("#task-name").value.trim(),
    workType,
    project: projectName,
    projectLinks: projectWork ? oldTask?.projectLinks || [] : [],
    deliverableId: deliverableId || "",
    sharedDeliverableIds: projectWork ? oldTask?.sharedDeliverableIds || [] : [],
    executionType,
    teamIds: selectedTeamIds,
    handoffs: handoffDraft
      .filter((item) => selectedTeamIds.includes(item.teamId) && (item.reference.trim() || item.note.trim()))
      .map((item) => ({ id: item.id, teamId: item.teamId, channelId: item.channelId || "", channelType: item.channelType || "other", reference: item.reference.trim(), sentAt: item.sentAt || "", note: item.note.trim() })),
    people: assignedPeople,
    start: document.querySelector("#task-start").value,
    end,
    actualStart,
    status,
    priority: document.querySelector("#task-priority").value,
    effort: Number(document.querySelector("#task-effort").value) || 0,
    actualEnd: document.querySelector("#task-actual-end").value || (status === "Concluída" ? new Date().toISOString().slice(0, 10) : ""),
    description: document.querySelector("#task-description").value.trim(),
    requester: workType === "unplanned" ? document.querySelector("#task-requester").value.trim() : "",
    replans: oldTask?.replans || [],
    blocks: oldTask?.blocks || [],
    relatedTaskId: relatedItem && relatedDraft.kind === "task" ? relatedDraft.id : "",
    recurrence: workType === "support" ? readTaskRecurrence() : null,
    consideredAbsences: [],
    checklist: readChecklist(),
    ...(oldTask?.workflowOrigin ? { workflowOrigin: oldTask.workflowOrigin } : {}),
  }, blockResult.info);
  // Guarda só as marcações de ausências que ainda conflitam com a atividade.
  task.consideredAbsences = consideredAbsenceDraft.filter((item) => taskAbsenceConflictsAll(task).some((conflict) => isAbsenceConsidered({ consideredAbsences: [item] }, conflict)));
  if (task.start && task.end && task.end < task.start) {
    showTaskError("A data de término precisa ser igual ou posterior à data de início.", "schedule", "#task-end");
    return;
  }
  if (document.querySelector("#task-recurrence").value && workType === "support" && !task.recurrence) {
    showTaskError("Revise a repetição: informe o dia ou o intervalo em dias.", "schedule", "#task-recurrence");
    return;
  }
  if (task.recurrence && !task.end) {
    showTaskError("Informe o fim previsto: é a data que se repete.", "schedule", "#task-end");
    return;
  }
  if (oldTask && (oldTask.start !== task.start || oldTask.end !== task.end)) {
    task.replans.push({ oldStart: oldTask.start, oldEnd: oldTask.end, newStart: task.start, newEnd: task.end, changedAt: new Date().toISOString(), reason: "" });
  }
  if (!projectWork) {
    // Fora do fluxograma: sem ligações nem posição.
    tasks = oldTask ? tasks.map((item) => item.id === id ? task : item) : [...tasks, task];
    logTaskBlockHistory(task, oldTask);
    logTaskStatusHistory(task, oldTask ? oldTask.status : "");
    const nextOccurrence = createNextOccurrence(task, oldTask ? oldTask.status : "");
    finishTaskSave(oldTask);
    if (nextOccurrence) showToast(`Próxima ocorrência criada para ${shortDateLabel(nextOccurrence.end)}.`);
    return;
  }
  const taskNodeId = `task:${task.id}`;
  const sourceId = oldTask ? taskNodeId : pendingFlowCreation?.sourceId || `project:${project.id}`;
  const deliverableNodeId = task.deliverableId ? `deliverable:${task.deliverableId}` : "";
  const before = !oldTask && (sourceId.startsWith("deliverable:") || (sourceId.startsWith("task:") && pendingFlowCreation?.relation === "before"));
  // Atividade em paralelo: repete as ligações de entrada e saída da atividade de origem
  const parallel = !oldTask && sourceId.startsWith("task:") && pendingFlowCreation?.relation === "parallel";
  // Atividade posterior: a nova atividade entra entre a de origem e as atividades que vinham depois dela
  const insertAfter = !oldTask && !before && !parallel && sourceId.startsWith("task:");
  const successorEdges = insertAfter ? graphEdges.filter((edge) => edge.source === sourceId && edge.target.startsWith("task:")) : [];
  const sourceReachesDeliverable = Boolean(deliverableNodeId) && graphEdges.some((edge) => edge.source === sourceId && edge.target === deliverableNodeId);
  if (!oldTask && sourceId.startsWith("deliverable:") && deliverableNodeId !== sourceId) {
    showTaskError("Selecione o entregável a partir do qual a atividade foi criada.", "general", "#task-deliverable");
    return;
  }
  const sourceTask = !oldTask && sourceId.startsWith("task:") ? tasks.find((item) => `task:${item.id}` === sourceId) : null;
  const sourceDeliverableIds = sourceTask ? getTaskDeliverableIds(sourceTask).filter((deliverableId) => deliverables.some((item) => item.id === deliverableId && item.projectId === project.id)) : [];
  if (sourceDeliverableIds.length && !sourceDeliverableIds.includes(task.deliverableId)) {
    showTaskError("Selecione o mesmo entregável da atividade escolhida.", "general", "#task-deliverable");
    return;
  }
  const assignmentChanged = oldTask && oldTask.deliverableId !== task.deliverableId;
  const nextEdges = graphEdges.filter((edge) => !(assignmentChanged && edge.source === taskNodeId
    && (edge.relation === "task-deliverable" || (edge.kind === "task-deliverable" && edge.userCreated !== true))));
  const needsDeliveryEdge = deliverableNodeId && (!oldTask ? !before && !parallel && !sourceId.startsWith("deliverable:") && (!successorEdges.length || sourceReachesDeliverable) : assignmentChanged);
  if (needsDeliveryEdge && hasGraphPath(deliverableNodeId, sourceId, nextEdges)) {
    showToast("Essa associação criaria um ciclo no fluxograma. Escolha outro entregável.");
    return;
  }
  tasks = oldTask ? tasks.map((item) => item.id === id ? task : item) : [...tasks, task];
  logTaskBlockHistory(task, oldTask);
  logTaskStatusHistory(task, oldTask ? oldTask.status : "");
  graphEdges = nextEdges;
  if (parallel) {
    const copiedEdges = graphEdges
      .filter((edge) => (edge.target === sourceId || edge.source === sourceId) && edge.relation !== "phase-deliverable")
      .filter((edge) => edge.source !== sourceId || !edge.target.startsWith("deliverable:") || edge.target === deliverableNodeId)
      .map(({ vertices, manual, ...edge }) => edge.target === sourceId ? { ...edge, target: taskNodeId } : { ...edge, source: taskNodeId });
    for (const edge of copiedEdges) {
      if (!graphEdges.some((item) => item.source === edge.source && item.target === edge.target)) graphEdges.push(edge);
    }
    graphPositions[taskNodeId] = addPositionFrom(pendingFlowCreation?.sourcePosition || graphPositions[sourceId], "down", sourceId);
  } else if (!oldTask) {
    if (successorEdges.length) {
      graphEdges = graphEdges.filter((edge) => !successorEdges.includes(edge));
      for (const { vertices, manual, ...edge } of successorEdges) {
        if (!graphEdges.some((item) => item.source === taskNodeId && item.target === edge.target)) graphEdges.push({ ...edge, source: taskNodeId });
      }
    }
    if (!before && sourceId.startsWith("task:") && deliverableNodeId) {
      graphEdges = graphEdges.filter((edge) => !(edge.source === sourceId && edge.target === deliverableNodeId && edge.relation === "task-deliverable"));
    }
    const edge = { source: before ? taskNodeId : sourceId, target: before ? sourceId : taskNodeId, blocking: false, userCreated: true, ...(sourceId.startsWith("deliverable:") ? { relation: "task-deliverable" } : {}) };
    if (!graphEdges.some((item) => item.source === edge.source && item.target === edge.target)) graphEdges.push(edge);
    if (!oldTask && sourceId.startsWith("deliverable:") && deliverableNodeId === sourceId) {
      const projectNodeId = `project:${project.id}`;
      const initialPathEdge = { source: projectNodeId, target: taskNodeId, blocking: false, userCreated: true };
      if (!graphEdges.some((item) => item.source === initialPathEdge.source && item.target === initialPathEdge.target)) graphEdges.push(initialPathEdge);
    }
    graphPositions[taskNodeId] = addPositionFrom(pendingFlowCreation?.sourcePosition || graphPositions[sourceId], pendingFlowCreation?.direction || "right", sourceId);
  }
  if (needsDeliveryEdge && !graphEdges.some((edge) => edge.source === taskNodeId && edge.target === deliverableNodeId)) {
    graphEdges.push({ source: taskNodeId, target: deliverableNodeId, blocking: false, userCreated: true, relation: "task-deliverable" });
  }
  if ((!oldTask || assignmentChanged) && task.deliverableId) {
    deliverablesToPosition.add(task.deliverableId);
    if (currentView !== "flowchart" || selectedFlowProjectId !== project.id) {
      const taskPositions = tasks.filter((item) => getTaskDeliverableIds(item).includes(task.deliverableId))
        .map((item) => graphPositions[`task:${item.id}`]).filter(Boolean);
      const position = graphPositions[deliverableNodeId];
      if (taskPositions.length) {
        const rightmost = Math.max(...taskPositions.map((item) => item.x));
        if (!position || position.x < rightmost + 252) {
          graphPositions[deliverableNodeId] = addPositionFrom({ x: rightmost, y: position?.y ?? taskPositions[0].y }, "right", deliverableNodeId);
        }
      }
    }
  }
  finishTaskSave(oldTask, true);
}

function finishTaskSave(oldTask, projectWork = false) {
  pendingFlowCreation = null;
  saveAll();
  elements.dialog.close();
  renderMetrics();
  renderTable();
  if (currentView === "flowchart") {
    renderFlowchart();
    if (!oldTask && projectWork) flowchart?.autoLayout(null, false);
  }
  else if (currentView !== "team") renderSecondary(currentView);
  showToast(oldTask ? "Atividade atualizada." : "Atividade adicionada.");
}

function handleQuickTaskPeopleChange(id, name, checked) {
  const task = tasks.find((item) => item.id === id);
  const person = people.find((item) => item.name === name);
  if (!task || task.executionType === "external" || !person) return;
  const current = task.people || [];
  // Mesma regra do formulário: pessoa inativa não pode ser adicionada, só removida.
  if (checked && !isRegistryActive(person) && !current.includes(name)) {
    showToast(`Pessoa inativa não pode ser adicionada: ${name}. Reative-a em Pessoas.`);
    return;
  }
  const nextPeople = checked ? [...new Set([...current, name])] : current.filter((item) => item !== name);
  tasks = tasks.map((item) => item.id === id ? { ...item, people: nextPeople } : item);
  saveAll();
  renderMetrics();
  renderTable();
  renderFlowchart();
  showToast("Pessoas alocadas atualizadas.");
}

function handleQuickTaskPriorityChange(id, priority) {
  const task = tasks.find((item) => item.id === id);
  if (!task || !priorities.includes(priority) || (task.priority || "Normal") === priority) return;
  tasks = tasks.map((item) => item.id === id ? { ...item, priority } : item);
  saveAll();
  renderMetrics();
  renderTable();
  renderFlowchart();
  showToast("Prioridade atualizada.");
}

// Ao bloquear, pede o motivo antes; se o usuário cancelar, nada muda.
async function handleQuickTaskStatusChange(id, status) {
  const task = tasks.find((item) => item.id === id);
  if (!task || !statuses.includes(status) || task.status === status) return;
  const blockInfo = status === "Bloqueada" ? await askBlockInfo(task) : null;
  if (status === "Bloqueada" && !blockInfo) return;
  const previousStatus = task.status;
  tasks = tasks.map((item) => item.id === id ? withStatusBlocks({
    ...item,
    status,
    actualStart: status === "Em andamento" && item.status !== "Em andamento" ? (item.actualStart || localDateValue()) : (item.actualStart || ""),
    actualEnd: status === "Concluída" ? (item.actualEnd || new Date().toISOString().slice(0, 10)) : "",
  }, blockInfo) : item);
  logTaskBlockHistory(tasks.find((item) => item.id === id), task);
  logTaskStatusHistory(tasks.find((item) => item.id === id), previousStatus);
  const nextOccurrence = createNextOccurrence(tasks.find((item) => item.id === id), previousStatus);
  saveAll();
  renderMetrics();
  renderTable();
  renderFlowchart();
  showToast(nextOccurrence ? `Status atualizado. Próxima ocorrência criada para ${shortDateLabel(nextOccurrence.end)}.` : "Status da atividade atualizado.");
  return nextOccurrence;
}

function currentDialogProject() {
  return projects.find((item) => item.id === document.querySelector("#project-id").value);
}

function updateProjectCompletionUi() {
  const project = currentDialogProject();
  renderProjectHistory();
  document.querySelectorAll("#project-phases-list .project-phase-row").forEach((row) => {
    const date = project?.completedPhases?.[row.dataset.phase];
    const badge = row.querySelector(".completion-badge");
    const select = row.querySelector("[data-phase-status]");
    if (badge) { badge.textContent = date ? `Concluída em ${formatCompletionDate(date)}` : ""; badge.classList.toggle("hidden", !date); }
    if (select) {
      if (date) select.value = "Concluída";
      else if (select.value === "Concluída") select.value = getPhaseStatus(project, row.dataset.phase);
      select.dataset.status = select.value;
    }
    row.classList.toggle("is-completed", Boolean(date));
    row.classList.toggle("is-frozen", select?.value === "Congelada");
  });
  document.querySelectorAll(PROJECT_DELIVERABLE_ROWS).forEach((row) => {
    const deliverable = deliverables.find((item) => item.id === row.dataset.deliverableId);
    const done = deliverable ? isDeliverableCompleted(deliverable) : false;
    const date = deliverable?.completedAt || project?.completedPhases?.[deliverable?.phase];
    const badge = row.querySelector(".completion-badge");
    const button = row.querySelector(".completion-toggle");
    if (badge) { badge.textContent = done ? `Concluído em ${formatCompletionDate(date)}` : ""; badge.classList.toggle("hidden", !done); }
    if (button) { button.textContent = done ? "Reabrir" : "Concluir"; button.classList.toggle("hidden", !deliverable); }
    row.classList.toggle("is-completed", done);
  });
}

const PROJECT_DELIVERABLE_ROWS = "#project-deliverable-rows .deliverable-row, #project-backlog-rows .deliverable-row";

let pendingPhaseAudit = [];
const pendingDeliverableAudit = new Map();

function isSavedPhase(phase) {
  return Boolean(currentDialogProject()?.phases?.includes(phase));
}

function askText(title, label, initial = "", { required = false } = {}) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "task-dialog entity-dialog add-type-dialog";
    dialog.innerHTML = `<form method="dialog"><div class="dialog-header"><div><h2>${escapeHtml(title)}</h2></div></div><label class="form-field"><span>${escapeHtml(label)}${required ? " <b>*</b>" : ""}</span><input maxlength="200" ${required ? "required" : ""} /></label><div class="dialog-actions"><button class="button button-secondary" type="button" data-cancel>Cancelar</button><button class="button button-primary" type="submit">Confirmar</button></div></form>`;
    const input = dialog.querySelector("input");
    input.value = initial;
    let result = null;
    dialog.querySelector("form").addEventListener("submit", () => { result = input.value; });
    dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
    input.select();
  });
}

function askConfirm(title, message, { confirmLabel = "Sim", cancelLabel = "Não" } = {}) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "task-dialog entity-dialog add-type-dialog";
    dialog.innerHTML = `<form method="dialog"><div class="dialog-header"><div><h2>${escapeHtml(title)}</h2></div></div><p class="confirm-message">${escapeHtml(message)}</p><div class="dialog-actions"><button class="button button-secondary" type="button" data-cancel>${escapeHtml(cancelLabel)}</button><button class="button button-primary" type="submit">${escapeHtml(confirmLabel)}</button></div></form>`;
    let result = false;
    dialog.querySelector("form").addEventListener("submit", () => { result = true; });
    dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

async function askPhaseReason(action) {
  const reason = (await askText("Justificativa obrigatória", `${action}: informe o motivo da alteração`, "", { required: true }))?.trim();
  return reason || "";
}

function renderProjectPhaseList(phases) {
  const phaseList = document.querySelector("#project-phases-list");
  const orderedPhases = [...phases.filter((phase) => phase !== BACKLOG_PHASE), BACKLOG_PHASE];
  const statusMap = new Map(orderedPhases.map((phase) => [phase, getPhaseStatus(currentDialogProject(), phase)]));
  phaseList.querySelectorAll("[data-phase-status]").forEach((select) => statusMap.set(select.dataset.phaseStatus, select.value));
  const phaseMeta = (phase) => {
    const ids = deliverables.filter((item) => item.projectId === currentDialogProject()?.id && item.phase === phase).map((item) => item.id);
    const open = ids.length ? countOpenTasks(ids) : 0;
    const parts = [ids.length ? `${ids.length} ${ids.length === 1 ? "entregável" : "entregáveis"}` : "Sem entregáveis"];
    if (open) parts.push(`${open} ${open === 1 ? "atividade aberta" : "atividades abertas"}`);
    return parts.join(" · ");
  };
  phaseList.innerHTML = orderedPhases.map((phase) => phase === BACKLOG_PHASE
    ? `<li class="project-phase-row phase-backlog" data-phase="${escapeHtml(phase)}"><div class="phase-main"><strong>${escapeHtml(phase)}</strong><small class="phase-meta">${phaseMeta(phase)}</small></div><span class="phase-fixed-label">Fixo no final</span></li>`
    : `<li class="project-phase-row" data-phase="${escapeHtml(phase)}" draggable="true"><button class="phase-grip" type="button" data-phase-grip="${escapeHtml(phase)}" aria-label="Reordenar fase ${escapeHtml(phase)} (arraste ou use as setas ↑ ↓)" title="Arraste para reordenar">⠿</button><div class="phase-main"><strong>${escapeHtml(phase)}</strong><small class="phase-meta">${phaseMeta(phase)}<span class="completion-badge hidden"></span></small></div><select class="phase-status-select" data-status="${statusMap.get(phase)}" data-phase-status="${escapeHtml(phase)}" aria-label="Status da fase ${escapeHtml(phase)}">${PHASE_STATUSES.map((status) => `<option value="${status}" ${status === statusMap.get(phase) ? "selected" : ""}>${status}</option>`).join("")}</select><details class="phase-menu"><summary aria-label="Mais ações da fase ${escapeHtml(phase)}">⋯</summary><div class="phase-menu-list"><button type="button" data-phase-rename="${escapeHtml(phase)}">Renomear</button><button type="button" class="danger" data-phase-remove="${escapeHtml(phase)}">Remover</button></div></details></li>`).join("");
  phaseList.querySelectorAll(".phase-menu").forEach((menu) => {
    menu.addEventListener("toggle", () => {
      if (!menu.open) return;
      const rect = menu.querySelector("summary").getBoundingClientRect();
      const list = menu.querySelector(".phase-menu-list");
      list.style.top = `${rect.bottom + 2}px`;
      list.style.left = `${Math.max(8, rect.right - list.offsetWidth)}px`;
    });
    menu.addEventListener("click", (event) => { if (event.target.closest(".phase-menu-list")) setTimeout(() => menu.removeAttribute("open"), 0); });
  });
  let draggedPhase = "";
  const reorderPhases = (phase, targetIndex) => {
    const current = [...phaseList.querySelectorAll(".project-phase-row")].map((row) => row.dataset.phase).filter((name) => name !== BACKLOG_PHASE);
    const from = current.indexOf(phase);
    const to = Math.max(0, Math.min(current.length - 1, targetIndex));
    if (from < 0 || from === to) return;
    current.splice(to, 0, current.splice(from, 1)[0]);
    renderProjectPhaseList(current);
    refreshDeliverablePhaseOptions(current);
    updateProjectCompletionUi();
    phaseList.querySelector(`[data-phase-grip="${CSS.escape(phase)}"]`)?.focus();
  };
  phaseList.querySelectorAll(".project-phase-row[draggable]").forEach((row) => {
    row.addEventListener("dragstart", (event) => { draggedPhase = row.dataset.phase; row.classList.add("is-dragging"); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", draggedPhase); });
    row.addEventListener("dragend", () => { row.classList.remove("is-dragging"); phaseList.querySelectorAll(".drag-over").forEach((item) => item.classList.remove("drag-over")); });
    row.addEventListener("dragover", (event) => { if (!draggedPhase) return; event.preventDefault(); row.classList.add("drag-over"); });
    row.addEventListener("dragleave", () => row.classList.remove("drag-over"));
    row.addEventListener("drop", (event) => {
      event.preventDefault();
      const phase = draggedPhase;
      draggedPhase = "";
      const names = [...phaseList.querySelectorAll(".project-phase-row[draggable]")].map((item) => item.dataset.phase);
      if (phase) reorderPhases(phase, names.indexOf(row.dataset.phase));
    });
  });
  phaseList.querySelectorAll("[data-phase-grip]").forEach((grip) => grip.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const names = [...phaseList.querySelectorAll(".project-phase-row[draggable]")].map((item) => item.dataset.phase);
    reorderPhases(grip.dataset.phaseGrip, names.indexOf(grip.dataset.phaseGrip) + (event.key === "ArrowUp" ? -1 : 1));
  }));
  phaseList.querySelectorAll("[data-phase-status]").forEach((select) => select.addEventListener("change", () => {
    const phase = select.dataset.phaseStatus;
    const project = currentDialogProject();
    const wasCompleted = Boolean(project?.completedPhases?.[phase]);
    const target = select.value;
    if ((target === "Concluída" || wasCompleted) && (!project || !project.phases.includes(phase))) {
      select.value = getPhaseStatus(project, phase);
      return showToast("Salve o projeto antes de concluir esta fase.");
    }
    if (target === "Concluída" && !wasCompleted) togglePhaseCompletion(project.id, phase);
    else if (target !== "Concluída" && wasCompleted) {
      togglePhaseCompletion(project.id, phase);
      select.value = target;
    }
    updateProjectCompletionUi();
  }));
  phaseList.querySelectorAll("[data-phase-rename]").forEach((button) => button.addEventListener("click", async () => {
    const oldName = button.dataset.phaseRename;
    if (currentDialogProject()?.completedPhases?.[oldName]) return showToast("Reabra a fase antes de renomeá-la.");
    const name = (await askText("Renomear fase", "Novo nome da fase", oldName))?.trim();
    if (!name || name === oldName) return;
    const current = [...phaseList.querySelectorAll(".project-phase-row")].map((row) => row.dataset.phase);
    if (name.toLocaleLowerCase("pt-BR") === BACKLOG_PHASE.toLocaleLowerCase("pt-BR") || current.some((phase) => phase.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"))) {
      showToast("O nome precisa ser único e diferente de Backlog.");
      return;
    }
    const pendingRename = pendingPhaseAudit.find((entry) => entry.action === "Renomeada" && entry.to === oldName);
    if (pendingRename) pendingRename.to = name;
    else if (isSavedPhase(oldName)) {
      const reason = await askPhaseReason(`Renomear a fase “${oldName}”`);
      if (!reason) return;
      pendingPhaseAudit.push({ action: "Renomeada", from: oldName, to: name, reason });
    }
    const previousStatus = phaseList.querySelector(`[data-phase-status="${CSS.escape(oldName)}"]`)?.value;
    renderProjectPhaseList(current.map((phase) => phase === oldName ? name : phase));
    const renamedSelect = phaseList.querySelector(`[data-phase-status="${CSS.escape(name)}"]`);
    if (renamedSelect && previousStatus) renamedSelect.value = previousStatus;
    document.querySelectorAll("[data-deliverable-phase]").forEach((select) => {
      if (select.value === oldName) select.value = name;
    });
    refreshDeliverablePhaseOptions();
    updateProjectCompletionUi();
  }));
  phaseList.querySelectorAll("[data-phase-remove]").forEach((button) => button.addEventListener("click", async () => {
    const removed = button.dataset.phaseRemove;
    if (currentDialogProject()?.completedPhases?.[removed]) return showToast("Reabra a fase antes de removê-la.");
    const pendingRename = pendingPhaseAudit.find((entry) => entry.action === "Renomeada" && entry.to === removed);
    if (pendingRename) {
      pendingPhaseAudit.splice(pendingPhaseAudit.indexOf(pendingRename), 1, { action: "Removida", name: pendingRename.from, reason: pendingRename.reason });
    } else if (isSavedPhase(removed)) {
      const reason = await askPhaseReason(`Remover a fase “${removed}”`);
      if (!reason) return;
      pendingPhaseAudit.push({ action: "Removida", name: removed, reason });
    }
    const current = [...phaseList.querySelectorAll(".project-phase-row")].map((row) => row.dataset.phase).filter((phase) => phase !== removed);
    document.querySelectorAll("[data-deliverable-phase]").forEach((select) => {
      if (select.value === removed) select.value = BACKLOG_PHASE;
    });
    renderProjectPhaseList(current);
    refreshDeliverablePhaseOptions(current);
    updateProjectCompletionUi();
  }));
}

function refreshDeliverablePhaseOptions(phases = [...document.querySelectorAll("#project-phases-list .project-phase-row")].map((row) => row.dataset.phase)) {
  const orderedPhases = [...phases.filter((phase) => phase !== BACKLOG_PHASE), BACKLOG_PHASE];
  document.querySelectorAll("[data-deliverable-phase]").forEach((select) => {
    const selected = orderedPhases.includes(select.value) ? select.value : BACKLOG_PHASE;
    select.innerHTML = orderedPhases.map((phase) => `<option value="${escapeHtml(phase)}">${escapeHtml(phase)}</option>`).join("");
    select.value = selected;
  });
  syncDeliverableRowLists();
}

function syncDeliverableRowLists() {
  const deliverableList = document.querySelector("#project-deliverable-rows");
  const backlogList = document.querySelector("#project-backlog-rows");
  document.querySelectorAll(PROJECT_DELIVERABLE_ROWS).forEach((row) => {
    const isBacklog = row.querySelector("[data-deliverable-phase]").value === BACKLOG_PHASE;
    const target = isBacklog ? backlogList : deliverableList;
    if (row.parentElement !== target) target.append(row);
    row.classList.toggle("backlog-row", isBacklog);
  });
  updateDeliverableEditorEmpty();
}

function wirePhaseMenu(menu) {
  menu.addEventListener("toggle", () => {
    if (!menu.open) return;
    const rect = menu.querySelector("summary").getBoundingClientRect();
    const list = menu.querySelector(".phase-menu-list");
    list.style.top = `${rect.bottom + 2}px`;
    list.style.left = `${Math.max(8, rect.right - list.offsetWidth)}px`;
  });
  menu.addEventListener("click", (event) => { if (event.target.closest(".phase-menu-list")) setTimeout(() => menu.removeAttribute("open"), 0); });
}

let draggedDeliverableRow = null;

function wireDeliverableReorder(row) {
  const list = { get children() { return row.parentElement?.children || []; }, querySelectorAll: (selector) => row.parentElement?.querySelectorAll(selector) || [] };
  row.addEventListener("dragstart", (event) => {
    if (event.target !== row) return;
    draggedDeliverableRow = row;
    row.classList.add("is-dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", row.dataset.deliverableId || "");
  });
  row.addEventListener("dragend", () => {
    draggedDeliverableRow = null;
    row.classList.remove("is-dragging");
    list.querySelectorAll(".drag-over").forEach((item) => item.classList.remove("drag-over"));
  });
  row.addEventListener("dragover", (event) => { if (!draggedDeliverableRow) return; event.preventDefault(); row.classList.add("drag-over"); });
  row.addEventListener("dragleave", () => row.classList.remove("drag-over"));
  row.addEventListener("drop", (event) => {
    event.preventDefault();
    row.classList.remove("drag-over");
    const dragged = draggedDeliverableRow;
    draggedDeliverableRow = null;
    if (!dragged || dragged === row || dragged.parentElement !== row.parentElement) return;
    const rows = [...list.children];
    if (rows.indexOf(dragged) < rows.indexOf(row)) row.after(dragged);
    else row.before(dragged);
  });
  row.querySelector("[data-deliverable-grip]").addEventListener("keydown", (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const sibling = event.key === "ArrowUp" ? row.previousElementSibling : row.nextElementSibling;
    if (!sibling) return;
    if (event.key === "ArrowUp") sibling.before(row); else sibling.after(row);
    row.querySelector("[data-deliverable-grip]").focus();
  });
}

function appendProjectDeliverableRow(deliverable = {}, phases = [...document.querySelectorAll("#project-phases-list .project-phase-row")].map((row) => row.dataset.phase)) {
  const row = document.createElement("li");
  row.className = "project-phase-row deliverable-row";
  row.draggable = true;
  row.dataset.deliverableId = deliverable.id || "";
  row.innerHTML = `<button class="phase-grip" type="button" data-deliverable-grip aria-label="Reordenar entregável (arraste ou use as setas ↑ ↓)" title="Arraste para reordenar">⠿</button><div class="phase-main"><input class="deliverable-name-input" data-deliverable-name maxlength="100" aria-label="Nome do entregável" value="${escapeHtml(deliverable.name || "")}" placeholder="Nome do entregável" /><small class="phase-meta"><span class="completion-badge hidden"></span></small></div><select class="phase-status-select deliverable-phase-select" data-deliverable-phase aria-label="Fase do entregável">${phases.map((phase) => `<option value="${escapeHtml(phase)}" ${phase === (deliverable.phase || BACKLOG_PHASE) ? "selected" : ""}>${escapeHtml(phase)}</option>`).join("")}</select><details class="phase-menu"><summary aria-label="Mais ações do entregável" title="Mais ações">⋯</summary><div class="phase-menu-list"><button type="button" class="completion-toggle hidden">Concluir</button><button type="button" class="danger deliverable-remove">Remover</button></div></details>`;
  wirePhaseMenu(row.querySelector(".phase-menu"));
  const phaseSelect = row.querySelector("[data-deliverable-phase]");
  phaseSelect.addEventListener("change", syncDeliverableRowLists);
  const savedDeliverable = deliverables.find((item) => item.id === deliverable.id);
  if (savedDeliverable) {
    let previousPhase = phaseSelect.value;
    phaseSelect.addEventListener("focus", () => { previousPhase = phaseSelect.value; });
    phaseSelect.addEventListener("change", async () => {
      const target = phaseSelect.value;
      if (target === previousPhase) return;
      if (target === savedDeliverable.phase) {
        pendingDeliverableAudit.delete(savedDeliverable.id);
        previousPhase = target;
        return;
      }
      const name = row.querySelector("[data-deliverable-name]").value.trim() || savedDeliverable.name;
      const needsReason = previousPhase !== BACKLOG_PHASE;
      const reason = needsReason ? await askPhaseReason(`Mover o entregável “${name}” de “${savedDeliverable.phase}” para “${target}”`) : "";
      if (needsReason && !reason) { phaseSelect.value = previousPhase; syncDeliverableRowLists(); return; }
      pendingDeliverableAudit.set(savedDeliverable.id, { from: savedDeliverable.phase, to: target, reason });
      previousPhase = target;
    });
  }
  row.querySelector(".completion-toggle").addEventListener("click", () => {
    toggleDeliverableCompletion(row.dataset.deliverableId);
    updateProjectCompletionUi();
  });
  row.querySelector(".deliverable-remove").addEventListener("click", () => {
    if (isDeliverableCompleted(deliverables.find((item) => item.id === row.dataset.deliverableId))) return showToast("Reabra o entregável antes de removê-lo.");
    row.remove();
    updateDeliverableEditorEmpty();
  });
  document.querySelector((deliverable.phase || BACKLOG_PHASE) === BACKLOG_PHASE ? "#project-backlog-rows" : "#project-deliverable-rows").append(row);
  wireDeliverableReorder(row);
  syncDeliverableRowLists();
}

function updateDeliverableEditorEmpty() {
  document.querySelector("#deliverable-editor-empty").classList.toggle("hidden", document.querySelectorAll("#project-deliverable-rows .deliverable-row").length > 0);
  document.querySelector("#backlog-editor-empty").classList.toggle("hidden", document.querySelectorAll("#project-backlog-rows .deliverable-row").length > 0);
}

function setProjectTab(tab) {
  document.querySelectorAll("[data-project-tab]").forEach((button) => {
    const active = button.dataset.projectTab === tab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll(".project-tab-panel").forEach((panel) => panel.classList.toggle("hidden", panel.id !== `project-panel-${tab}`));
}

function refreshProjectProductOptions(selectedId = "") {
  const select = document.querySelector("#project-product");
  const options = sortRegistry(products).filter((product) => isRegistryActive(product) || product.id === selectedId);
  select.innerHTML = `<option value="">Selecione um produto</option>${options.map((product) => `<option value="${escapeHtml(product.id)}">${escapeHtml(product.name)}${isRegistryActive(product) ? "" : " (inativo)"}</option>`).join("")}`;
  select.value = selectedId;
}

function refreshProjectOwnerOptions(selectedName = "") {
  const select = document.querySelector("#project-owner");
  const options = sortRegistry(people).filter((person) => isRegistryActive(person) || person.name === selectedName);
  select.innerHTML = `<option value="">Nenhum</option>${options.map((person) => `<option value="${escapeHtml(person.name)}">${escapeHtml(person.name)}${isRegistryActive(person) ? "" : " (inativa)"}</option>`).join("")}`;
  select.value = selectedName;
}

function openProjectDialog(id = "", kind = "project") {
  const project = projects.find((item) => item.id === id);
  const form = document.querySelector("#project-form");
  form.reset();
  setProjectTab("info");
  // Melhoria: sem fases nem backlog; produto obrigatório e pelo menos um entregável
  projectDialogKind = project ? planKind(project) : kind;
  const improvement = projectDialogKind === "improvement";
  document.querySelector("#project-dialog").classList.toggle("is-improvement", improvement);
  document.querySelector("#project-dialog-eyebrow").textContent = improvement ? "MELHORIA DE PRODUTO" : "PORTFÓLIO";
  document.querySelector("#project-name-label").innerHTML = `Nome da ${improvement ? "melhoria" : "projeto"} <b>*</b>`.replace("da projeto", "do projeto");
  document.querySelector("#project-name").placeholder = improvement ? "Nome da melhoria" : "Nome do projeto";
  document.querySelector("#project-description").placeholder = improvement ? "Descreva a melhoria (opcional)" : "Descreva o projeto (opcional)";
  document.querySelector("#project-deliverables-heading").textContent = improvement ? "Entregáveis da melhoria" : "Entregáveis do projeto";
  document.querySelector("#project-deliverables-hint").textContent = improvement ? "A melhoria precisa de pelo menos um entregável. Defina a ordem arrastando ou usando as setas ↑ ↓." : "Defina a ordem dos entregáveis arrastando ou usando as setas ↑ ↓.";
  document.querySelector("#project-product").required = improvement;
  document.querySelector("#project-submit").textContent = improvement ? "Salvar melhoria" : "Salvar projeto";
  refreshProjectProductOptions(project?.productId || "");
  refreshProjectOwnerOptions(project?.owner || "");
  pendingPhaseAudit = [];
  pendingDeliverableAudit.clear();
  document.querySelector("#project-id").value = project?.id || "";
  document.querySelector("#project-dialog-title").textContent = improvement ? (project ? "Editar melhoria" : "Nova melhoria") : (project ? "Editar projeto" : "Novo projeto");
  document.querySelector("#project-name").value = project?.name || "";
  document.querySelector("#project-status").value = project?.status || "Ativo";
  document.querySelector("#project-description").value = project?.description || "";
  document.querySelector("#project-requester").value = project?.requester || "";
  document.querySelector("#project-requested-via").value = project?.requestedVia || "";
  document.querySelector("#project-request-date").value = project?.requestDate || "";
  const projectDeliverables = project ? deliverables.filter((item) => item.projectId === project.id) : [];
  const phases = improvement ? [IMPROVEMENT_PHASE] : [...(project?.phases || projectDeliverables.map((item) => item.phase).filter((phase) => phase && phase !== BACKLOG_PHASE))].filter((phase) => phase !== BACKLOG_PHASE);
  document.querySelector("#project-phases-list").replaceChildren();
  renderProjectPhaseList([...new Set(phases), BACKLOG_PHASE]);
  document.querySelector("#new-project-deliverable").value = "";
  document.querySelector("#project-deliverable-rows").replaceChildren();
  document.querySelector("#project-backlog-rows").replaceChildren();
  document.querySelector("#new-backlog-item").value = "";
  const orderedPhases = [...new Set(phases), BACKLOG_PHASE];
  refreshDeliverablePhaseOptions(orderedPhases);
  projectDeliverables.forEach((deliverable) => appendProjectDeliverableRow(improvement ? { ...deliverable, phase: IMPROVEMENT_PHASE } : deliverable, orderedPhases));
  if (improvement) document.querySelector("#new-project-deliverable-phase").value = IMPROVEMENT_PHASE;
  updateDeliverableEditorEmpty();
  updateProjectCompletionUi();
  document.querySelector("#export-project-pdf").classList.toggle("hidden", !project);
  document.querySelector("#project-dialog").showModal();
}

// Responsável da melhoria alterado: oferece passar as atividades pendentes do meu time para a nova pessoa
// (as que estavam com a anterior ou, na primeira definição, as que estão sem responsável).
async function reassignImprovementOwner(project, previousOwner) {
  const nextOwner = project.owner || "";
  if (previousOwner || nextOwner) logProjectHistory(project.id, [{ kind: "Responsável", name: nextOwner || "Nenhum", action: "Alterado", note: `${previousOwner || "Nenhum"} → ${nextOwner || "Nenhum"}` }]);
  if (!nextOwner) return;
  const pending = tasks.filter((task) => task.project === project.name && task.executionType !== "external" && !CLOSED_TASK_STATUSES.includes(task.status)
    && (previousOwner ? (task.people || []).includes(previousOwner) : !(task.people || []).length));
  if (!pending.length) return;
  const count = pending.length === 1 ? "1 atividade pendente" : `${pending.length} atividades pendentes`;
  const message = previousOwner
    ? `${count} desta melhoria ${pending.length === 1 ? "está" : "estão"} com ${previousOwner}. Deseja passá-${pending.length === 1 ? "la" : "las"} para ${nextOwner}?`
    : `${count} do meu time ${pending.length === 1 ? "está" : "estão"} sem responsável. Deseja atribuí-${pending.length === 1 ? "la" : "las"} a ${nextOwner}?`;
  const confirmed = await askConfirm("Atualizar atividades?", message, { confirmLabel: previousOwner ? "Passar atividades" : "Atribuir", cancelLabel: "Manter como está" });
  if (!confirmed) return;
  const ids = new Set(pending.map((task) => task.id));
  tasks = tasks.map((task) => ids.has(task.id)
    ? { ...task, people: [...new Set((previousOwner ? (task.people || []).map((name) => name === previousOwner ? nextOwner : name) : [nextOwner]))] }
    : task);
}

async function handleProjectSave(event) {
  event.preventDefault();
  const id = document.querySelector("#project-id").value || crypto.randomUUID();
  const oldProject = projects.find((item) => item.id === id);
  const name = document.querySelector("#project-name").value.trim();
  const improvement = projectDialogKind === "improvement";
  const productId = improvement ? document.querySelector("#project-product").value : "";
  const duplicate = projects.some((project) => project.id !== id && project.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"));
  if (duplicate) {
    setProjectTab("info");
    document.querySelector("#project-name").focus();
    showToast("Já existe um projeto ou melhoria com esse nome.");
    return;
  }
  if (improvement && !products.some((product) => product.id === productId)) {
    setProjectTab("info");
    document.querySelector("#project-product").focus();
    showToast("Selecione o produto da melhoria.");
    return;
  }
  if (improvement && ![...document.querySelectorAll(PROJECT_DELIVERABLE_ROWS)].some((row) => row.querySelector("[data-deliverable-name]").value.trim())) {
    setProjectTab("deliverables");
    document.querySelector("#new-project-deliverable").focus();
    showToast("A melhoria precisa de pelo menos um entregável.");
    return;
  }
  const phases = [...new Set([...document.querySelectorAll("#project-phases-list .project-phase-row")].map((row) => row.dataset.phase).filter((phase) => phase && phase !== BACKLOG_PHASE))];
  if (improvement) phases.splice(0, phases.length, IMPROVEMENT_PHASE);
  else phases.push(BACKLOG_PHASE);
  const deliverableRows = [...document.querySelectorAll(PROJECT_DELIVERABLE_ROWS)];
  const deliverableNames = deliverableRows.map((row) => row.querySelector("[data-deliverable-name]").value.trim()).filter(Boolean);
  if (new Set(deliverableNames.map((value) => value.toLocaleLowerCase("pt-BR"))).size !== deliverableNames.length) {
    showToast("Os nomes dos entregáveis precisam ser únicos neste projeto.");
    return;
  }
  const project = { ...oldProject, id, name, status: document.querySelector("#project-status").value, description: document.querySelector("#project-description").value.trim(), requester: document.querySelector("#project-requester").value.trim(), requestedVia: document.querySelector("#project-requested-via").value, requestDate: document.querySelector("#project-request-date").value, phases, ...(improvement ? { kind: "improvement", productId } : {}) };
  if (improvement) project.owner = document.querySelector("#project-owner").value;
  const completedPhases = Object.fromEntries(Object.entries(oldProject?.completedPhases || {}).filter(([phase]) => phases.includes(phase)));
  project.completedPhases = completedPhases;
  project.phaseStatus = Object.fromEntries([...document.querySelectorAll("#project-phases-list [data-phase-status]")].filter((select) => phases.includes(select.dataset.phaseStatus)).map((select) => [select.dataset.phaseStatus, completedPhases[select.dataset.phaseStatus] ? "Concluída" : select.value === "Concluída" ? "Em andamento" : select.value]));
  const oldDeliverablesForCheck = deliverables.filter((item) => item.projectId === id);
  const movedIntoCompleted = deliverableRows.find((row) => {
    const phase = row.querySelector("[data-deliverable-phase]").value;
    const existing = oldDeliverablesForCheck.find((item) => item.id === row.dataset.deliverableId);
    return completedPhases[phase] && (!existing || existing.phase !== phase);
  });
  if (movedIntoCompleted) {
    setProjectTab("deliverables");
    showToast(`A fase “${movedIntoCompleted.querySelector("[data-deliverable-phase]").value}” está concluída e não aceita novos entregáveis.`);
    return;
  }
  if (oldProject && oldProject.name !== name) {
    tasks = tasks.map((task) => task.project === oldProject.name ? { ...task, project: name } : task);
  }
  projects = oldProject ? projects.map((item) => item.id === id ? project : item) : [...projects, project];
  if (oldProject) {
    const renameTargets = new Set(pendingPhaseAudit.filter((entry) => entry.action === "Renomeada").map((entry) => entry.to));
    const renamedFrom = new Map(pendingPhaseAudit.filter((entry) => entry.action === "Renomeada").map((entry) => [entry.to, entry.from]));
    const auditEntries = pendingPhaseAudit
      .filter((entry) => entry.action === "Removida" || renameTargets.has(entry.to))
      .map((entry) => ({ kind: "Fase", name: entry.action === "Renomeada" ? `${entry.from} → ${entry.to}` : entry.name, action: entry.action, note: `Motivo: ${entry.reason}` }));
    const oldPhases = oldProject.phases || [BACKLOG_PHASE];
    phases.filter((phase) => !oldPhases.includes(phase) && !renameTargets.has(phase)).forEach((phase) => auditEntries.push({ kind: "Fase", name: phase, action: "Adicionada", note: "" }));
    const survivors = phases.filter((phase) => phase !== BACKLOG_PHASE && oldPhases.includes(phase));
    const oldSurvivors = oldPhases.filter((phase) => survivors.includes(phase));
    if (survivors.join("\u0000") !== oldSurvivors.join("\u0000")) auditEntries.push({ kind: "Fase", name: "Ordem das fases", action: "Reordenada", note: `${oldSurvivors.join(" › ")} → ${survivors.join(" › ")}` });
    phases.filter((phase) => phase !== BACKLOG_PHASE).forEach((phase) => {
      const source = renamedFrom.get(phase) || phase;
      if (!oldPhases.includes(source)) return;
      const before = getPhaseStatus(oldProject, source);
      const after = project.phaseStatus[phase] || "Não iniciada";
      if (before !== after && before !== "Concluída" && after !== "Concluída") auditEntries.push({ kind: "Fase", name: phase, action: "Status alterado", note: `${before} → ${after}` });
    });
    if (auditEntries.length) logProjectHistory(id, auditEntries);
  }
  pendingPhaseAudit = [];
  if (!oldProject && currentView === "flowchart" && !selectedFlowProjectId) selectedFlowProjectId = id;
  const oldDeliverables = deliverables.filter((item) => item.projectId === id);
  const nextDeliverables = deliverableRows.map((row) => {
    const deliverableName = row.querySelector("[data-deliverable-name]").value.trim();
    if (!deliverableName) return null;
    const existing = oldDeliverables.find((item) => item.id === row.dataset.deliverableId)
      || oldDeliverables.find((item) => item.name.toLocaleLowerCase("pt-BR") === deliverableName.toLocaleLowerCase("pt-BR"));
    const chosenPhase = row.querySelector("[data-deliverable-phase]").value;
    return { ...existing, id: existing?.id || crypto.randomUUID(), projectId: id, name: deliverableName, phase: improvement ? IMPROVEMENT_PHASE : phases.includes(chosenPhase) ? chosenPhase : BACKLOG_PHASE };
  }).filter(Boolean);
  const newDeliverables = nextDeliverables.filter((item) => !oldDeliverables.some((oldItem) => oldItem.id === item.id));
  const phasesChanged = JSON.stringify(oldProject?.phases || [BACKLOG_PHASE]) !== JSON.stringify(phases);
  const assignmentsChanged = nextDeliverables.some((item) => oldDeliverables.find((oldItem) => oldItem.id === item.id)?.phase !== item.phase);
  const keptIds = new Set(oldDeliverables.filter((item) => item.phase !== BACKLOG_PHASE).map((item) => item.id));
  const orderIds = (items) => items.filter((item) => keptIds.has(item.id) && item.phase !== BACKLOG_PHASE).map((item) => item.id).join("\u0000");
  const orderChanged = orderIds(oldDeliverables) !== orderIds(nextDeliverables);
  const shouldOrganizeFlow = !oldProject || newDeliverables.length > 0 || phasesChanged || assignmentsChanged;
  const reorderFlow = Boolean(oldProject) && orderChanged && await askConfirm("Reordenar fluxograma?", "A ordem dos entregáveis foi alterada. Deseja reordenar o fluxograma com a nova ordem?", { confirmLabel: "Reordenar", cancelLabel: "Manter ordem atual" });
  if (reorderFlow) {
    const projectDeliverableIds = new Set(nextDeliverables.map((item) => item.id));
    for (const positionId of Object.keys(graphPositions)) {
      const pathId = positionId.startsWith("task:") && positionId.includes(":path:") ? positionId.split(":path:")[1] : "";
      if ((positionId.startsWith("deliverable:") && projectDeliverableIds.has(positionId.slice("deliverable:".length))) || projectDeliverableIds.has(pathId)) delete graphPositions[positionId];
    }
  }
  const nextDeliverableIds = new Set(nextDeliverables.map((item) => item.id));
  const removedDeliverableIds = new Set(oldDeliverables.filter((item) => !nextDeliverableIds.has(item.id)).map((item) => item.id));
  if (removedDeliverableIds.size) {
    tasks = tasks.map((task) => ({
      ...task,
      deliverableId: removedDeliverableIds.has(task.deliverableId) ? "" : task.deliverableId,
      sharedDeliverableIds: (task.sharedDeliverableIds || []).filter((deliverableId) => !removedDeliverableIds.has(deliverableId)),
    }));
    graphEdges = graphEdges.filter((edge) => ![...removedDeliverableIds].some((deliverableId) => edge.source === `deliverable:${deliverableId}` || edge.target === `deliverable:${deliverableId}`));
    for (const deliverableId of removedDeliverableIds) delete graphPositions[`deliverable:${deliverableId}`];
  }
  const movedEntries = nextDeliverables.flatMap((item) => {
    const entry = pendingDeliverableAudit.get(item.id);
    return entry && entry.to === item.phase ? [{ kind: "Entregável", name: item.name, action: "Fase alterada", note: `${entry.from} → ${entry.to}${entry.reason ? ` · Motivo: ${entry.reason}` : ""}` }] : [];
  });
  if (movedEntries.length) logProjectHistory(id, movedEntries);
  pendingDeliverableAudit.clear();
  deliverables = [...deliverables.filter((item) => item.projectId !== id), ...nextDeliverables];
  if (pendingFlowCreation?.sourceId && currentView === "flowchart") {
    for (const deliverable of newDeliverables) {
      const sourceId = pendingFlowCreation.sourceId;
      const targetId = `deliverable:${deliverable.id}`;
      if (!graphEdges.some((edge) => edge.source === sourceId && edge.target === targetId)) graphEdges.push({ source: sourceId, target: targetId, blocking: false, userCreated: true });
      graphPositions[targetId] = addPositionFrom(pendingFlowCreation.sourcePosition || graphPositions[sourceId], pendingFlowCreation.direction || "right", sourceId);
    }
  }
  if (improvement && oldProject && (oldProject.owner || "") !== (project.owner || "")) await reassignImprovementOwner(project, oldProject.owner || "");
  pendingFlowCreation = null;
  saveAll();
  document.querySelector("#project-dialog").close();
  renderMetrics();
  renderTable();
  if (currentView === "flowchart") {
    renderFlowchart();
    if (shouldOrganizeFlow || reorderFlow) flowchart?.autoLayout(null, false);
  }
  else if (currentView !== "team") renderSecondary(currentView);
  showToast(improvement ? (oldProject ? "Melhoria atualizada." : "Melhoria cadastrada.") : (oldProject ? "Projeto atualizado." : "Projeto cadastrado."));
}

document.querySelector("#add-project-phase").addEventListener("click", () => {
  const input = document.querySelector("#new-project-phase");
  const name = input.value.trim();
  const phases = [...document.querySelectorAll("#project-phases-list .project-phase-row")].map((row) => row.dataset.phase);
  if (!name) {
    showToast("Informe o nome da fase.");
    input.focus();
    return;
  }
  if (name.toLocaleLowerCase("pt-BR") === BACKLOG_PHASE.toLocaleLowerCase("pt-BR")) {
    showToast("Backlog é uma fase reservada e fica sempre no final.");
    return;
  }
  if (phases.some((phase) => phase.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"))) {
    showToast("Já existe uma fase com esse nome no projeto.");
    return;
  }
  renderProjectPhaseList([...phases.filter((phase) => phase !== BACKLOG_PHASE), name, BACKLOG_PHASE]);
  refreshDeliverablePhaseOptions();
  input.value = "";
  input.focus();
});

document.querySelector("#new-project-phase").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    document.querySelector("#add-project-phase").click();
  }
});

document.querySelector("#add-project-deliverable").addEventListener("click", () => addProjectItem("#new-project-deliverable", () => (projectDialogKind === "improvement" ? IMPROVEMENT_PHASE : document.querySelector("#new-project-deliverable-phase").value)));
document.querySelector("#project-new-product").addEventListener("click", async () => {
  const product = await editProduct();
  if (product) refreshProjectProductOptions(product.id);
});
document.querySelector("#add-backlog-item").addEventListener("click", () => addProjectItem("#new-backlog-item", () => BACKLOG_PHASE));
document.querySelector("#new-backlog-item").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    document.querySelector("#add-backlog-item").click();
  }
});

function addProjectItem(inputSelector, getPhase) {
  const input = document.querySelector(inputSelector);
  const name = input.value.trim();
  if (!name) {
    showToast("Informe o nome do entregável.");
    input.focus();
    return;
  }
  const duplicate = [...document.querySelectorAll("#project-deliverable-rows [data-deliverable-name], #project-backlog-rows [data-deliverable-name]")]
    .some((item) => item.value.trim().toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"));
  if (duplicate) {
    showToast("Já existe um entregável com esse nome no projeto.");
    input.focus();
    return;
  }
  const phases = [...document.querySelectorAll("#project-phases-list .project-phase-row")].map((row) => row.dataset.phase);
  appendProjectDeliverableRow({ name, phase: getPhase() }, phases);
  input.value = "";
  input.focus();
}

document.querySelector("#new-project-deliverable").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    document.querySelector("#add-project-deliverable").click();
  }
});

function openPersonDialog(id = "") {
  const person = people.find((item) => item.id === id);
  const form = document.querySelector("#person-form");
  form.reset();
  document.querySelector("#person-id").value = person?.id || "";
  document.querySelector("#person-dialog-title").textContent = person ? "Editar pessoa" : "Nova pessoa";
  document.querySelector("#person-name").value = person?.name || "";
  document.querySelector("#person-capacity").value = person?.capacityHoursPerDay || 8;
  document.querySelector("#person-dialog").showModal();
}

function handlePersonSave(event) {
  event.preventDefault();
  const id = document.querySelector("#person-id").value || crypto.randomUUID();
  const oldPerson = people.find((item) => item.id === id);
  const name = document.querySelector("#person-name").value.trim();
  const duplicate = people.some((person) => person.id !== id && person.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"));
  if (duplicate) {
    showToast("Já existe uma pessoa com esse nome.");
    return;
  }
  const person = { ...(oldPerson || { active: true }), id, name, capacityHoursPerDay: Number(document.querySelector("#person-capacity").value) || 8 };
  if (oldPerson && oldPerson.name !== name) {
    tasks = tasks.map((task) => ({ ...task, people: (task.people || []).map((assigned) => assigned === oldPerson.name ? name : assigned) }));
    projects = projects.map((project) => project.owner === oldPerson.name ? { ...project, owner: name } : project);
  }
  people = oldPerson ? people.map((item) => item.id === id ? person : item) : [...people, person];
  saveAll();
  document.querySelector("#person-dialog").close();
  renderTable();
  renderSecondary("people");
  showToast(oldPerson ? "Pessoa atualizada." : "Pessoa cadastrada.");
}

function splitList(value) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function exportBackup() {
  const backup = { format: "plano-de-projetos-backup", version: 8, exportedAt: new Date().toISOString(), tasks, holidays, projects, people, deliverables, teams, notificationSettings, blockSettings, graphEdges: graphEdges.filter((edge) => edge.relation !== "phase-deliverable" && !edge.source.startsWith("phase:")), graphPositions, workflows, products, };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  downloadBlob(blob, `plano-projetos-backup-${new Date().toISOString().slice(0, 10)}.json`);
  showToast("Backup exportado.");
}

// ===== Compartilhar cadastros: enviar e receber projetos, workflows, pessoas e times sem o backup completo =====
const SHARE_FORMAT = "c-planner-compartilhamento";
const SHARE_GROUPS = { projects: "Projetos", improvements: "Melhorias", workflows: "Workflows", people: "Pessoas", teams: "Times externos", products: "Produtos" };
const sameRegistryName = (first, second) => String(first || "").trim().toLocaleLowerCase("pt-BR") === String(second || "").trim().toLocaleLowerCase("pt-BR");
const registryFingerprint = (item) => JSON.stringify(Object.keys(item || {}).filter((key) => key !== "id").sort().map((key) => [key, item[key]]));

function shareMenuHtml() {
  return `<details class="share-menu"><summary class="button button-secondary">⇄ Compartilhar</summary><div class="share-menu-list"><button type="button" data-share-send>Enviar cadastros…</button><button type="button" data-share-receive>Receber cadastros…</button></div></details>`;
}

function bindShareMenu(root, focusGroup) {
  root.querySelectorAll(".share-menu").forEach((menu) => {
    menu.querySelector("[data-share-send]").addEventListener("click", () => { menu.removeAttribute("open"); openShareSendDialog(focusGroup()); });
    menu.querySelector("[data-share-receive]").addEventListener("click", () => { menu.removeAttribute("open"); pickShareFile(focusGroup()); });
  });
}

function shareGroupOrder(focus) {
  return [focus, ...Object.keys(SHARE_GROUPS).filter((key) => key !== focus)].filter((key) => SHARE_GROUPS[key]);
}

// Projeto com tudo o que o fluxograma precisa: entregáveis, atividades próprias, ligações e posições.
// As não planejadas relacionadas ao projeto só vão se a pessoa escolher.
function projectShareBundle(project, includeUnplanned = false) {
  const projectDeliverables = deliverables.filter((item) => item.projectId === project.id);
  const deliverableIds = new Set(projectDeliverables.map((item) => item.id));
  const projectTasks = tasks.filter((task) => task.project === project.name && (isPlannedWork(task) || includeUnplanned))
    .map((task) => ({ ...task, projectLinks: [], sharedDeliverableIds: (task.sharedDeliverableIds || []).filter((id) => deliverableIds.has(id)) }));
  const belongs = projectNodeMatcher(project.id, projectTasks.map((task) => task.id), [...deliverableIds]);
  return {
    project,
    deliverables: projectDeliverables,
    tasks: projectTasks,
    graphEdges: graphEdges.filter((edge) => belongs(edge.source) && belongs(edge.target)),
    graphPositions: Object.fromEntries(Object.entries(graphPositions).filter(([key]) => belongs(key))),
  };
}

function projectNodeMatcher(projectId, taskIds, deliverableIds) {
  const nodeIds = new Set([`project:${projectId}`, ...taskIds.map((id) => `task:${id}`), ...deliverableIds.map((id) => `deliverable:${id}`)]);
  return (key) => {
    if (nodeIds.has(key) || key.startsWith(`phase:${projectId}:`)) return true;
    const [type, id] = key.split(":");
    return nodeIds.has(`${type}:${id}`);
  };
}

function referencedRegistry(projectBundles, workflowList) {
  const personNames = new Set();
  const teamIds = new Set();
  const collect = (item) => {
    (item.people || []).forEach((name) => personNames.add(String(name).toLocaleLowerCase("pt-BR")));
    (item.teamIds || []).forEach((id) => teamIds.add(id));
    (item.handoffs || []).forEach((handoff) => teamIds.add(handoff.teamId));
  };
  projectBundles.forEach((bundle) => bundle.tasks.forEach(collect));
  workflowList.forEach((workflow) => (workflow.activities || []).forEach(collect));
  return { personNames, teamIds };
}

// Lista com caixas de seleção por grupo; `extra` acrescenta situação e escolhas de cada item (recebimento)
function shareListHtml(groups, order) {
  return order.filter((key) => groups[key]?.items.length).map((key) => {
    const group = groups[key];
    const items = group.items.map((item, index) => `<div class="share-item${item.disabled ? " is-disabled" : ""}"><label><input type="checkbox" data-group="${key}" data-index="${index}" ${item.checked ? "checked" : ""} ${item.disabled ? "disabled" : ""} /><span><strong>${escapeHtml(item.label)}</strong>${item.detail ? `<small>${escapeHtml(item.detail)}</small>` : ""}</span></label>${item.extra || ""}</div>`).join("");
    return `<section class="share-group"><label class="share-group-title"><input type="checkbox" data-group-all="${key}" /> ${escapeHtml(SHARE_GROUPS[key])} <span>(${group.items.length})</span></label><div class="share-items">${items}</div>${group.footer || ""}</section>`;
  }).join("") || `<p class="confirm-message">Não há cadastros para mostrar.</p>`;
}

function openRegistryShareDialog({ title, description, groups, order, confirmLabel, onConfirm }) {
  const dialog = document.createElement("dialog");
  dialog.className = "task-dialog entity-dialog registry-share-dialog";
  dialog.innerHTML = `<form method="dialog"><div class="dialog-header"><div><h2>${escapeHtml(title)}</h2><p class="share-description">${escapeHtml(description)}</p></div></div><label class="share-select-all"><input type="checkbox" data-select-all /> Selecionar tudo</label><div class="share-list">${shareListHtml(groups, order)}</div><div class="dialog-actions"><button class="button button-secondary" type="button" data-cancel>Cancelar</button><button class="button button-primary" type="submit">${escapeHtml(confirmLabel)}</button></div></form>`;
  const itemBoxes = () => [...dialog.querySelectorAll("input[data-group]:not(:disabled)")];
  const syncAll = () => {
    for (const box of dialog.querySelectorAll("[data-group-all]")) {
      const boxes = itemBoxes().filter((item) => item.dataset.group === box.dataset.groupAll);
      box.checked = boxes.length > 0 && boxes.every((item) => item.checked);
      box.indeterminate = boxes.some((item) => item.checked) && !box.checked;
      box.disabled = !boxes.length;
    }
    const all = itemBoxes();
    const selectAll = dialog.querySelector("[data-select-all]");
    selectAll.checked = all.length > 0 && all.every((item) => item.checked);
    selectAll.indeterminate = all.some((item) => item.checked) && !selectAll.checked;
  };
  dialog.addEventListener("change", (event) => {
    if (event.target.matches("[data-select-all]")) itemBoxes().forEach((box) => { box.checked = event.target.checked; });
    if (event.target.matches("[data-group-all]")) itemBoxes().filter((box) => box.dataset.group === event.target.dataset.groupAll).forEach((box) => { box.checked = event.target.checked; });
    syncAll();
  });
  syncAll();
  dialog.querySelector("form").addEventListener("submit", (event) => {
    const selection = Object.fromEntries(Object.keys(SHARE_GROUPS).map((key) => [key, new Map()]));
    for (const box of itemBoxes().filter((item) => item.checked)) {
      const mode = dialog.querySelector(`select[data-mode-group="${box.dataset.group}"][data-mode-index="${box.dataset.index}"]`)?.value || "";
      selection[box.dataset.group].set(Number(box.dataset.index), mode);
    }
    if (![...Object.values(selection)].some((map) => map.size)) {
      event.preventDefault();
      showToast("Selecione pelo menos um item.");
      return;
    }
    onConfirm(selection, dialog);
  });
  dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

function openShareSendDialog(focus) {
  const byName = (first, second) => first.name.localeCompare(second.name, "pt-BR");
  const sortedProjects = projects.filter((project) => !isImprovement(project)).sort(byName);
  const sortedImprovements = projects.filter(isImprovement).sort(byName);
  const sortedProducts = sortRegistry(products);
  const sortedWorkflows = [...workflows].sort((first, second) => first.name.localeCompare(second.name, "pt-BR"));
  const sortedPeople = sortRegistry(people);
  const sortedTeams = sortRegistry(teams);
  const planItem = (project) => {
    const own = tasks.filter((task) => task.project === project.name);
    const planned = own.filter(isPlannedWork).length;
    const unplanned = own.length - planned;
    const product = isImprovement(project) && productName(project.productId) ? `${productName(project.productId)} · ` : "";
    return { label: project.name, detail: `${product}${planned} ${planned === 1 ? "atividade" : "atividades"} ${isImprovement(project) ? "da melhoria" : "de projeto"}${unplanned ? ` · ${unplanned} ${unplanned === 1 ? "não planejada" : "não planejadas"}` : ""} · ${deliverables.filter((item) => item.projectId === project.id).length} entregáveis · ${project.status}` };
  };
  // A opção de levar as não planejadas fica embaixo do último grupo de planos da lista
  const hasUnplanned = tasks.some((task) => !isPlannedWork(task) && projects.some((project) => project.name === task.project));
  const unplannedOption = hasUnplanned ? '<label class="share-option"><input type="checkbox" data-include-unplanned /> Incluir atividades não planejadas relacionadas aos projetos e melhorias</label>' : "";
  const groups = {
    projects: { items: sortedProjects.map(planItem), footer: sortedImprovements.length ? "" : unplannedOption },
    improvements: { items: sortedImprovements.map(planItem), footer: sortedImprovements.length ? unplannedOption : "" },
    workflows: { items: sortedWorkflows.map((workflow) => ({ label: workflow.name, detail: `${(workflow.activities || []).length} atividades` })) },
    people: { items: sortedPeople.map((person) => ({ label: person.name, detail: isRegistryActive(person) ? "" : "Inativa" })) },
    teams: { items: sortedTeams.map((team) => ({ label: team.name, detail: isRegistryActive(team) ? "" : "Inativo" })) },
    products: { items: sortedProducts.map((product) => ({ label: product.name, detail: isRegistryActive(product) ? "" : "Inativo" })) },
  };
  openRegistryShareDialog({
    title: "Enviar cadastros",
    description: "Escolha o que compartilhar. Tudo vai num único arquivo para enviar a outra pessoa. Pessoas, times e produtos usados nos projetos, melhorias e workflows escolhidos vão junto.",
    groups,
    order: shareGroupOrder(focus),
    confirmLabel: "Gerar arquivo",
    onConfirm: (selection, dialog) => {
      const includeUnplanned = Boolean(dialog.querySelector("[data-include-unplanned]")?.checked);
      const bundles = [
        ...[...selection.projects.keys()].map((index) => projectShareBundle(sortedProjects[index], includeUnplanned)),
        ...[...selection.improvements.keys()].map((index) => projectShareBundle(sortedImprovements[index], includeUnplanned)),
      ];
      const usedProductIds = new Set(bundles.map((bundle) => bundle.project.productId).filter(Boolean));
      const chosenProducts = sortedProducts.filter((product, index) => selection.products.has(index) || usedProductIds.has(product.id));
      const chosenWorkflows = [...selection.workflows.keys()].map((index) => sortedWorkflows[index]);
      const referenced = referencedRegistry(bundles, chosenWorkflows);
      const chosenPeople = sortedPeople.filter((person, index) => selection.people.has(index) || referenced.personNames.has(person.name.toLocaleLowerCase("pt-BR")));
      const chosenTeams = sortedTeams.filter((team, index) => selection.teams.has(index) || referenced.teamIds.has(team.id));
      const payload = { format: SHARE_FORMAT, version: 1, exportedAt: new Date().toISOString(), projects: bundles, workflows: chosenWorkflows, people: chosenPeople, teams: chosenTeams, products: chosenProducts };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const singleName = bundles.length === 1 && !chosenWorkflows.length ? `-${bundles[0].project.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLocaleLowerCase("pt-BR")}` : "";
      downloadBlob(blob, `c-planner-compartilhamento${singleName}-${new Date().toISOString().slice(0, 10)}.json`);
      const improvementCount = bundles.filter((bundle) => isImprovement(bundle.project)).length;
      const parts = [[bundles.length - improvementCount, "projeto", "projetos"], [improvementCount, "melhoria", "melhorias"], [chosenWorkflows.length, "workflow", "workflows"], [chosenPeople.length, "pessoa", "pessoas"], [chosenTeams.length, "time", "times"], [chosenProducts.length, "produto", "produtos"]]
        .filter(([count]) => count).map(([count, one, many]) => `${count} ${count === 1 ? one : many}`);
      showToast(`Arquivo gerado com ${parts.join(", ")}.`);
    },
  });
}

function pickShareFile(focus) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json,.json";
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      showToast("Não foi possível ler esse arquivo. Confira se é um compartilhamento do C_Planner.");
      return;
    }
    if (data?.format === "plano-de-projetos-backup") {
      showToast("Esse arquivo é um backup completo. Para importá-lo, use Configurações e backup › Importar backup.");
      return;
    }
    if (data?.format !== SHARE_FORMAT) {
      showToast("Esse arquivo não é um compartilhamento do C_Planner.");
      return;
    }
    const bundles = Array.isArray(data.projects) ? data.projects.filter((bundle) => bundle?.project?.id && bundle.project.name) : [];
    openShareReceiveDialog({
      projects: bundles.filter((bundle) => !isImprovement(bundle.project)),
      improvements: bundles.filter((bundle) => isImprovement(bundle.project)),
      products: Array.isArray(data.products) ? data.products.filter((product) => product?.id && product.name) : [],
      workflows: Array.isArray(data.workflows) ? data.workflows.filter((workflow) => workflow?.id && workflow.name) : [],
      people: Array.isArray(data.people) ? data.people.filter((person) => person?.name) : [],
      teams: Array.isArray(data.teams) ? data.teams.filter((team) => team?.id && team.name) : [],
    }, focus);
  });
  input.click();
}

function shareStatusPill(text, kind) {
  return `<span class="share-status share-status-${kind}">${escapeHtml(text)}</span>`;
}

function shareModeSelect(group, index) {
  return `<select class="share-mode" data-mode-group="${group}" data-mode-index="${index}" aria-label="O que fazer com o cadastro que já existe"><option value="replace">Substituir o meu</option><option value="copy">Importar como cópia</option></select>`;
}

function openShareReceiveDialog(data, focus) {
  const localProject = (bundle) => projects.find((item) => item.id === bundle.project.id) || projects.find((item) => sameRegistryName(item.name, bundle.project.name));
  const localWorkflow = (workflow) => workflows.find((item) => item.id === workflow.id) || workflows.find((item) => sameRegistryName(item.name, workflow.name));
  const registryItem = (item, local, female) => {
    if (!local) return { label: item.name, checked: true, extra: shareStatusPill(female ? "Nova" : "Novo", "new") };
    if (registryFingerprint(item) === registryFingerprint({ ...local, name: item.name })) return { label: item.name, checked: false, disabled: true, extra: shareStatusPill(female ? "Igual à sua" : "Igual ao seu", "same") };
    return { label: item.name, detail: "Marque para atualizar o seu cadastro com estes dados", checked: true, extra: shareStatusPill(female ? "Diferente da sua" : "Diferente do seu", "diff") };
  };
  const planItems = (group, list) => list.map((bundle, index) => {
    const local = localProject(bundle);
    const female = group === "improvements";
    return { label: bundle.project.name, detail: `${(bundle.tasks || []).length} atividades · ${(bundle.deliverables || []).length} entregáveis`, checked: true, extra: local ? `${shareStatusPill(`Já existe${sameRegistryName(local.name, bundle.project.name) ? "" : `: ${local.name}`}`, "diff")}${shareModeSelect(group, index)}` : shareStatusPill(female ? "Nova" : "Novo", "new") };
  });
  const groups = {
    projects: { items: planItems("projects", data.projects) },
    improvements: { items: planItems("improvements", data.improvements) },
    workflows: { items: data.workflows.map((workflow, index) => {
      const local = localWorkflow(workflow);
      return { label: workflow.name, detail: `${(workflow.activities || []).length} atividades`, checked: true, extra: local ? `${shareStatusPill("Já existe", "diff")}${shareModeSelect("workflows", index)}` : shareStatusPill("Novo", "new") };
    }) },
    people: { items: data.people.map((person) => registryItem(person, people.find((item) => sameRegistryName(item.name, person.name)), true)) },
    teams: { items: data.teams.map((team) => registryItem(team, teams.find((item) => sameRegistryName(item.name, team.name)), false)) },
    products: { items: data.products.map((product) => registryItem(product, products.find((item) => sameRegistryName(item.name, product.name)), false)) },
  };
  openRegistryShareDialog({
    title: "Receber cadastros",
    description: "Escolha o que importar. Nada além dos itens marcados muda nos seus dados. Pessoas, times e produtos usados nos projetos, melhorias e workflows importados são adicionados se você ainda não os tiver.",
    groups,
    order: shareGroupOrder(focus),
    confirmLabel: "Importar",
    onConfirm: (selection) => applyShareImport(data, selection, { localProject, localWorkflow }),
  });
}

function uniqueRegistryName(base, list) {
  let name = base;
  for (let counter = 2; list.some((item) => sameRegistryName(item.name, name)); counter += 1) name = `${base} ${counter}`;
  return name;
}

function applyShareImport(data, selection, { localProject, localWorkflow }) {
  const chosenProjects = [
    ...[...selection.projects].map(([index, mode]) => ({ bundle: data.projects[index], local: localProject(data.projects[index]), mode })),
    ...[...selection.improvements].map(([index, mode]) => ({ bundle: data.improvements[index], local: localProject(data.improvements[index]), mode })),
  ];
  const chosenWorkflows = [...selection.workflows].map(([index, mode]) => ({ workflow: data.workflows[index], local: localWorkflow(data.workflows[index]), mode }));
  const required = referencedRegistry(chosenProjects.map(({ bundle }) => ({ tasks: bundle.tasks || [] })), chosenWorkflows.map(({ workflow }) => workflow));
  const counts = { projects: 0, workflows: 0, added: 0, updated: 0, automatic: 0 };

  // Times: ligados pelo id; o time recebido passa a apontar para o cadastro local de mesmo nome
  const teamIdMap = new Map();
  data.teams.forEach((team, index) => {
    const local = teams.find((item) => sameRegistryName(item.name, team.name));
    if (local) {
      teamIdMap.set(team.id, local.id);
      if (selection.teams.has(index) && registryFingerprint(team) !== registryFingerprint({ ...local, name: team.name })) {
        teams = teams.map((item) => item.id === local.id ? { ...team, id: local.id, name: local.name } : item);
        counts.updated += 1;
      }
      return;
    }
    const isRequired = required.teamIds.has(team.id);
    if (!selection.teams.has(index) && !isRequired) return;
    const id = teams.some((item) => item.id === team.id) ? crypto.randomUUID() : team.id;
    teams = [...teams, { ...team, id }];
    teamIdMap.set(team.id, id);
    counts.added += 1;
    if (!selection.teams.has(index)) counts.automatic += 1;
  });
  const mapTeamIds = (ids) => (ids || []).map((id) => teamIdMap.get(id) || (teams.some((team) => team.id === id) ? id : null)).filter(Boolean);

  // Produtos: ligados pelo id; o produto recebido passa a apontar para o cadastro local de mesmo nome
  const productIdMap = new Map();
  const requiredProductIds = new Set(chosenProjects.map(({ bundle }) => bundle.project.productId).filter(Boolean));
  data.products.forEach((product, index) => {
    const local = products.find((item) => sameRegistryName(item.name, product.name));
    if (local) {
      productIdMap.set(product.id, local.id);
      if (selection.products.has(index) && registryFingerprint(product) !== registryFingerprint({ ...local, name: product.name })) {
        products = products.map((item) => item.id === local.id ? { ...product, id: local.id, name: local.name } : item);
        counts.updated += 1;
      }
      return;
    }
    if (!selection.products.has(index) && !requiredProductIds.has(product.id)) return;
    const id = products.some((item) => item.id === product.id) ? crypto.randomUUID() : product.id;
    products = [...products, { ...product, id }];
    productIdMap.set(product.id, id);
    counts.added += 1;
    if (!selection.products.has(index)) counts.automatic += 1;
  });

  // Pessoas: as atividades usam o nome, então o nome local é mantido
  data.people.forEach((person, index) => {
    const local = people.find((item) => sameRegistryName(item.name, person.name));
    if (local) {
      if (selection.people.has(index) && registryFingerprint(person) !== registryFingerprint({ ...local, name: person.name })) {
        people = people.map((item) => item === local ? { ...person, id: local.id, name: local.name } : item);
        counts.updated += 1;
      }
      return;
    }
    const isRequired = required.personNames.has(person.name.toLocaleLowerCase("pt-BR"));
    if (!selection.people.has(index) && !isRequired) return;
    const id = person.id && !people.some((item) => item.id === person.id) ? person.id : crypto.randomUUID();
    people = [...people, { ...person, id }];
    counts.added += 1;
    if (!selection.people.has(index)) counts.automatic += 1;
  });

  for (const { workflow, local, mode } of chosenWorkflows) {
    const imported = { ...workflow, activities: (workflow.activities || []).map((activity) => ({ ...activity, teamIds: mapTeamIds(activity.teamIds) })) };
    if (local && mode === "replace") {
      workflows = workflows.map((item) => item.id === local.id ? { ...imported, id: local.id } : item);
    } else {
      const copy = Boolean(local);
      const id = copy || workflows.some((item) => item.id === workflow.id) ? crypto.randomUUID() : workflow.id;
      workflows = [...workflows, { ...imported, id, name: copy ? uniqueRegistryName(`${workflow.name} (importado)`, workflows) : workflow.name }];
    }
    counts.workflows += 1;
  }

  for (const { bundle, local, mode } of chosenProjects) {
    const replace = Boolean(local) && mode === "replace";
    const copy = Boolean(local) && !replace;
    if (replace) {
      // Substituir: sai tudo o que era do projeto local (entregáveis, atividades próprias, ligações e posições)
      const localDeliverableIds = deliverables.filter((item) => item.projectId === local.id).map((item) => item.id);
      // Não planejadas locais ficam (o arquivo pode não trazê-las), salvo as que vêm de novo no arquivo
      const incomingTaskIds = new Set((bundle.tasks || []).map((task) => task.id));
      const removedTask = (task) => task.project === local.name && (isPlannedWork(task) || incomingTaskIds.has(task.id));
      const localTaskIds = tasks.filter(removedTask).map((task) => task.id);
      const belongs = projectNodeMatcher(local.id, localTaskIds, localDeliverableIds);
      deliverables = deliverables.filter((item) => item.projectId !== local.id);
      tasks = tasks.filter((task) => !removedTask(task));
      graphEdges = graphEdges.filter((edge) => !belongs(edge.source) && !belongs(edge.target));
      graphPositions = Object.fromEntries(Object.entries(graphPositions).filter(([key]) => !belongs(key)));
    }
    const projectId = replace ? local.id : copy || projects.some((item) => item.id === bundle.project.id) ? crypto.randomUUID() : bundle.project.id;
    const otherProjects = projects.filter((item) => !replace || item.id !== local.id);
    const name = copy ? uniqueRegistryName(`${bundle.project.name} (importado)`, otherProjects) : uniqueRegistryName(bundle.project.name, otherProjects);
    const freshId = (id, list) => copy || list.some((item) => item.id === id) ? crypto.randomUUID() : id;
    const deliverableMap = new Map((bundle.deliverables || []).map((item) => [item.id, freshId(item.id, deliverables)]));
    const taskMap = new Map((bundle.tasks || []).map((task) => [task.id, freshId(task.id, tasks)]));
    const importedProject = { ...bundle.project, id: projectId, name };
    if (isImprovement(importedProject)) importedProject.productId = productIdMap.get(bundle.project.productId) || (products.some((product) => product.id === bundle.project.productId) ? bundle.project.productId : "");
    projects = replace ? projects.map((item) => item.id === local.id ? importedProject : item) : [...projects, importedProject];
    if (replace && name !== local.name) tasks = tasks.map((task) => task.project === local.name ? { ...task, project: name } : task);
    deliverables = [...deliverables, ...(bundle.deliverables || []).map((item) => ({ ...item, id: deliverableMap.get(item.id), projectId }))];
    tasks = [...tasks, ...(bundle.tasks || []).map((task) => ({
      ...task,
      id: taskMap.get(task.id),
      project: name,
      projectLinks: [],
      deliverableId: deliverableMap.get(task.deliverableId) || "",
      sharedDeliverableIds: (task.sharedDeliverableIds || []).map((id) => deliverableMap.get(id)).filter(Boolean),
      teamIds: mapTeamIds(task.teamIds),
      handoffs: (task.handoffs || []).filter((handoff) => teamIdMap.has(handoff.teamId) || teams.some((team) => team.id === handoff.teamId)).map((handoff) => ({ ...handoff, teamId: teamIdMap.get(handoff.teamId) || handoff.teamId })),
    }))];
    const mapNodeId = (key) => {
      const [type, id, ...rest] = String(key).split(":");
      const mapped = type === "project" || type === "phase" ? (id === bundle.project.id ? projectId : null) : type === "task" ? taskMap.get(id) : type === "deliverable" ? deliverableMap.get(id) : null;
      return mapped ? [type, mapped, ...rest.map((part) => deliverableMap.get(part) || part)].join(":") : null;
    };
    for (const edge of bundle.graphEdges || []) {
      const source = mapNodeId(edge.source);
      const target = mapNodeId(edge.target);
      if (source && target) graphEdges.push({ ...edge, source, target });
    }
    for (const [key, position] of Object.entries(bundle.graphPositions || {})) {
      const mapped = mapNodeId(key);
      if (mapped) graphPositions[mapped] = position;
    }
    counts.projects += 1;
  }

  migrateTaskExecution();
  migrateDeliverables();
  migrateProjectPhases();
  saveAll();
  renderMetrics();
  renderTable();
  if (currentView === "flowchart") renderFlowchart();
  else if (currentView === "workflows") renderWorkflows();
  else if (currentView !== "team") renderSecondary(currentView);
  const parts = [[counts.projects, "projeto ou melhoria", "projetos e melhorias"], [counts.workflows, "workflow", "workflows"], [counts.added, "cadastro novo", "cadastros novos"], [counts.updated, "cadastro atualizado", "cadastros atualizados"]]
    .filter(([count]) => count).map(([count, one, many]) => `${count} ${count === 1 ? one : many}`);
  showToast(`Importado: ${parts.join(", ") || "nada mudou"}.${counts.automatic ? ` ${counts.automatic} ${counts.automatic === 1 ? "pessoa, time ou produto foi adicionado" : "pessoas, times ou produtos foram adicionados"} por ser usado nas atividades importadas.` : ""}`);
}

// Situação dos envios aos times externos: "Enviado", "Pendente", "Parcial (pendente: ...)" ou "N/A" (meu time).
function handoffSituation(task) {
  if (task.executionType !== "external") return "N/A";
  const teamIds = (task.teamIds || []).filter((id) => teams.some((team) => team.id === id));
  if (!teamIds.length) return "Sem time definido";
  const missing = teamIds.filter((teamId) => !(task.handoffs || []).some((item) => item.teamId === teamId));
  if (!missing.length) return "Enviado";
  if (missing.length === teamIds.length) return "Pendente";
  return `Parcial (pendente: ${missing.map((id) => teams.find((team) => team.id === id)?.name).join(", ")})`;
}

function handoffDetails(task) {
  return (task.handoffs || []).map((item) => {
    const teamName = teams.find((team) => team.id === item.teamId)?.name || "Time removido";
    const channel = `${channelTypeLabel(item.channelType)}${item.reference ? ` ${item.reference}` : ""}`;
    return `${teamName}: ${channel}${item.sentAt ? ` em ${fullDateLabel(item.sentAt)}` : ""}${item.note ? ` (${item.note})` : ""}`;
  }).join(" | ");
}

// ---- Exportação da tabela em .xlsx (gerado aqui, sem biblioteca) ----
// Excel de verdade evita as conversões automáticas que o Excel faz ao abrir CSV (ex.: remover zeros à esquerda):
// textos ficam como texto, datas como datas e esforço como número.

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// Monta um .zip sem compressão (método "store"), suficiente para o pacote do .xlsx.
function buildZip(files) {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.content);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), name, data);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, dosTime, true);
    entry.setUint16(14, dosDate, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = central.reduce((total, chunk) => total + chunk.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: "application/zip" });
}

function xmlEscape(value) {
  // Remove caracteres de controle que o XML não aceita.
  return String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function xlsxColumn(index) {
  let name = "";
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
  return name;
}

// Data "AAAA-MM-DD" para o número de série do Excel.
function excelDateSerial(value) {
  const [year, month, day] = value.split("-").map(Number);
  return (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86400000;
}

// columns: [{ title, width }]; rows: arrays de células { text } | { date: "AAAA-MM-DD" } | { number }.
function buildXlsx(sheetName, columns, rows) {
  const cell = (value, rowIndex, columnIndex) => {
    const ref = `${xlsxColumn(columnIndex)}${rowIndex}`;
    if (value?.date) return `<c r="${ref}" s="2"><v>${excelDateSerial(value.date)}</v></c>`;
    if (typeof value?.number === "number") return `<c r="${ref}"><v>${value.number}</v></c>`;
    const text = value?.text ?? "";
    if (text === "") return "";
    return `<c r="${ref}" t="inlineStr"${rowIndex === 1 ? ' s="1"' : ""}><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
  };
  const allRows = [columns.map((column) => ({ text: column.title })), ...rows];
  const lastRef = `${xlsxColumn(columns.length - 1)}${allRows.length}`;
  const sheetData = allRows.map((row, index) => `<row r="${index + 1}">${row.map((value, columnIndex) => cell(value, index + 1, columnIndex)).join("")}</row>`).join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns.map((column, index) => `<col min="${index + 1}" max="${index + 1}" width="${column.width}" customWidth="1"/>`).join("")}</cols><sheetData>${sheetData}</sheetData><autoFilter ref="A1:${lastRef}"/></worksheet>`;
  const safeSheetName = xmlEscape(sheetName.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  return buildZip([
    { name: "[Content_Types].xml", content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: "_rels/.rels", content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: "xl/workbook.xml", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${safeSheetName.replace(/'/g, "''")}'!$A$1:$${xlsxColumn(columns.length - 1)}$${allRows.length}</definedName></definedNames></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: "xl/styles.xml", content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
    { name: "xl/worksheets/sheet1.xml", content: sheet },
  ]);
}

// Exporta o recorte filtrado da tabela, na ordem da tela, em .xlsx.
function exportTableXlsx() {
  const list = filteredTasks();
  if (!list.length) {
    showToast("Nenhuma atividade para exportar no filtro atual.");
    return;
  }
  const columns = [
    { title: "Atividade", width: 40 }, { title: "Tipo de trabalho", width: 20 }, { title: "Projeto", width: 24 }, { title: "Entregável", width: 24 }, { title: "Fase", width: 18 },
    { title: "Time", width: 20 }, { title: "Envio ao time externo", width: 24 }, { title: "Envios registrados", width: 50 }, { title: "Pessoas", width: 24 },
    { title: "Início", width: 12 }, { title: "Fim", width: 12 }, { title: "Status", width: 14 }, { title: "Prioridade", width: 12 }, { title: "Esforço (h)", width: 12 },
  ];
  const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || "");
  const rows = list.map((task) => {
    const linkedProjects = (task.projectLinks || []).map((id) => projects.find((project) => project.id === id)?.name).filter(Boolean);
    const effort = Number(task.effort);
    return [
      { text: task.name },
      { text: WORK_TYPES[taskWorkType(task)] },
      { text: [task.project, ...linkedProjects].filter(Boolean).join(", ") },
      { text: taskDeliverableNames(task).join(", ") },
      { text: [...new Set(getTaskPhaseEntries(task).map((entry) => entry.phase))].join(", ") },
      { text: getTaskTeamNames(task).join(", ") },
      { text: handoffSituation(task) },
      { text: handoffDetails(task) },
      { text: task.executionType === "external" ? "" : (task.people || []).join(", ") },
      isDate(task.start) ? { date: task.start } : { text: "" },
      isDate(task.end) ? { date: task.end } : { text: "" },
      { text: task.status },
      { text: task.priority || "Normal" },
      task.effort && Number.isFinite(effort) ? { number: effort } : { text: "" },
    ];
  });
  downloadBlob(buildXlsx("Atividades", columns, rows), `atividades-${localDateValue()}.xlsx`);
  showToast(`Tabela exportada: ${list.length} ${list.length === 1 ? "atividade" : "atividades"}.`);
}

function downloadBlob(blob, filename) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function importBackup(file) {
  try {
    const backup = JSON.parse(await file.text());
    if (!backup || backup.format !== "plano-de-projetos-backup" || !Array.isArray(backup.tasks) || !Array.isArray(backup.holidays)) throw new Error("Formato inválido");
    if (!await askConfirm("Importar backup", `O backup contém ${backup.tasks.length} atividades. Substituir os dados locais atuais?`, { confirmLabel: "Substituir", cancelLabel: "Cancelar" })) return;
    tasks = backup.tasks;
    holidays = backup.holidays;
    projects = Array.isArray(backup.projects) ? backup.projects : deriveProjectsFromTasks(tasks);
    people = Array.isArray(backup.people) ? backup.people : derivePeopleFromTasks(tasks);
    deliverables = Array.isArray(backup.deliverables) ? backup.deliverables : [];
    teams = Array.isArray(backup.teams) ? backup.teams : [];
    graphEdges = Array.isArray(backup.graphEdges) ? backup.graphEdges : [];
    graphPositions = backup.graphPositions && typeof backup.graphPositions === "object" ? backup.graphPositions : {};
    workflows = Array.isArray(backup.workflows) ? backup.workflows : [];
    products = Array.isArray(backup.products) ? backup.products : [];
    notificationSettings = normalizeNotificationSettings(backup.notificationSettings);
    if (backup.blockSettings) blockSettings = normalizeBlockSettings(backup.blockSettings);
    migrateTaskExecution();
    migrateDeliverables();
    migrateProjectPhases();
    saveAll();
    renderMetrics();
    renderTable();
    if (currentView === "flowchart") renderFlowchart();
    else if (currentView === "workflows") renderWorkflows();
    else if (currentView !== "team") renderSecondary(currentView);
    showToast("Backup importado com sucesso.");
  } catch {
    showToast("Não foi possível ler esse backup. Confira se o arquivo é válido.");
  }
}

async function importIcs(file) {
  try {
    const text = (await file.text()).replace(/\r?\n[ \t]/g, "");
    const blocks = text.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) || [];
    const imported = [];
    for (const block of blocks) {
      const start = block.match(/^DTSTART(?:;[^:]*)?:(\d{4})(\d{2})(\d{2})/m);
      const summary = block.match(/^SUMMARY(?:;[^:]*)?:(.*)$/m);
      if (start) imported.push({ date: `${start[1]}-${start[2]}-${start[3]}`, name: summary ? unescapeIcs(summary[1]) : "Feriado" });
    }
    const existing = new Set(holidays.map((holiday) => holiday.date));
    const fresh = imported.filter((holiday) => !existing.has(holiday.date));
    if (!fresh.length) {
      showToast(imported.length ? "As datas desse calendário já estão cadastradas." : "Nenhum evento de dia inteiro foi encontrado no arquivo.");
      return;
    }
    if (!await askConfirm("Importar calendário", `Foram encontradas ${fresh.length} datas novas em ${imported.length} eventos. Importar?`, { confirmLabel: "Importar", cancelLabel: "Cancelar" })) return;
    holidays = [...holidays, ...fresh].sort((a, b) => a.date.localeCompare(b.date));
    saveAll();
    if (currentView === "settings") renderSecondary("settings");
    showToast(`${fresh.length} feriados importados do calendário.`);
  } catch {
    showToast("Não foi possível ler esse calendário .ics.");
  }
}

function unescapeIcs(value) {
  return value.replace(/\\n/gi, " ").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
}

function showToast(message) {
  elements.toast.textContent = message;
  // Reabre o popover para ficar acima de <dialog> modais (top layer)
  if (elements.toast.matches(":popover-open")) elements.toast.hidePopover();
  elements.toast.showPopover();
  elements.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    elements.toast.classList.remove("show");
    setTimeout(() => { if (!elements.toast.classList.contains("show") && elements.toast.matches(":popover-open")) elements.toast.hidePopover(); }, 250);
  }, 2800);
}

document.querySelectorAll(".nav-item[data-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
window.cPlanner?.onUpdateStatus((message) => showToast(message));
// Estado da atualização vindo do processo principal: camada "Atualizando…" durante a instalação,
// aviso rápido único (por versão) quando uma versão nova termina de baixar em segundo plano
// e indicador no botão do changelog enquanto houver versão pendente.
const RESTORE_VIEW_KEY = "planner.team.restore-view.v1";
const handledUpdateVersions = new Set();
let latestUpdateState = { status: "idle", version: null };

function pendingUpdateVersion() {
  return latestUpdateState.status === "downloaded" ? latestUpdateState.version : null;
}

function renderUpdateIndicator() {
  const button = document.querySelector("#changelog-button");
  const version = pendingUpdateVersion();
  button.classList.toggle("has-update", Boolean(version));
  button.title = version ? `Atualização ${version} pronta: será instalada na próxima abertura` : "Changelog";
  button.setAttribute("aria-label", version ? `Abrir changelog. Atualização ${version} pronta: será instalada na próxima abertura` : "Abrir changelog");
  const strip = document.querySelector("#changelog-update-strip");
  if (strip) {
    strip.classList.toggle("hidden", !version);
    strip.querySelector("[data-update-version]").textContent = version || "";
  }
}

function restartToUpdate() {
  if (!pendingUpdateVersion()) return;
  if (document.querySelector("dialog[open]")) {
    showToast("Salve ou feche o cadastro aberto antes de reiniciar.");
    return;
  }
  // Guarda a tela em que o usuário estava antes de abrir o changelog, para reabrir nela depois da atualização
  const view = currentView === "changelog" ? viewBeforeChangelog : currentView;
  localStorage.setItem(RESTORE_VIEW_KEY, JSON.stringify({ view, flowProjectId: selectedFlowProjectId }));
  window.cPlanner.installUpdate();
}

function handleUpdateState(state) {
  if (!state) return;
  const previousStatus = latestUpdateState.status;
  latestUpdateState = state;
  renderUpdateIndicator();
  const overlay = document.querySelector("#update-overlay");
  const installing = state.status === "applying" || state.status === "installing";
  if (installing) {
    document.querySelector("#update-overlay-title").textContent = state.version ? `Atualizando o C_Planner para a versão ${state.version}` : "Atualizando o C_Planner";
    document.querySelector("#update-overlay-message").textContent = state.status === "installing" ? "Criando o backup dos dados e instalando a nova versão…" : "Preparando a nova versão…";
    if (state.version) handledUpdateVersions.add(state.version);
    if (!overlay.matches(":popover-open")) overlay.showPopover();
    return;
  }
  if (overlay.matches(":popover-open")) overlay.hidePopover();
  // A instalação não aconteceu (ex.: falha no backup): não reabrir na tela guardada
  if (previousStatus === "installing") localStorage.removeItem(RESTORE_VIEW_KEY);
  if (state.status !== "downloaded" || !state.version || handledUpdateVersions.has(state.version)) return;
  handledUpdateVersions.add(state.version);
  showToast(`Versão ${state.version} baixada. Será instalada na próxima vez que você abrir o C_Planner.`);
}
window.cPlanner?.onUpdateState?.(handleUpdateState);
window.cPlanner?.getUpdateState?.().then(handleUpdateState);
document.querySelector("#add-task-button").addEventListener("click", () => openTaskDialog());
document.querySelector("#empty-add-button").addEventListener("click", () => openTaskDialog());
document.querySelector("#export-button").addEventListener("click", exportTableXlsx);
document.querySelector("#quick-backup").addEventListener("click", exportBackup);
document.querySelector("#close-dialog").addEventListener("click", () => elements.dialog.close());
document.querySelector("#cancel-dialog").addEventListener("click", () => {
  pendingFlowCreation = null;
  pendingWorkflowCreation = null;
  elements.dialog.close();
});
elements.dialog.addEventListener("close", () => {
  pendingFlowCreation = null;
  pendingWorkflowCreation = null;
  setTaskDialogMode("task");
});
elements.form.addEventListener("submit", handleTaskSave);
document.querySelector("#task-execution-type").addEventListener("change", async (event) => {
  const isExternal = event.target.value === "external";
  if (!isExternal && handoffDraft.some((item) => selectedTaskTeamIds().includes(item.teamId) && (item.reference.trim() || item.note.trim()))) {
    if (!await askConfirm("Descartar envios", "Os envios registrados para os times externos serão descartados. Continuar?", { confirmLabel: "Descartar", cancelLabel: "Cancelar" })) {
      event.target.value = "external";
      return;
    }
  }
  if (!isExternal) handoffDraft = [];
  if (isExternal) {
    document.querySelector("#task-people").value = "";
    closePeopleSuggestions();
  } else {
    document.querySelectorAll("#task-team-options input").forEach((input) => { input.checked = false; });
    applyImprovementOwnerDefault();
  }
  updateTaskExecutionFields();
});
document.querySelector("#project-form").addEventListener("submit", handleProjectSave);
document.querySelectorAll("[data-project-tab]").forEach((button) => button.addEventListener("click", () => setProjectTab(button.dataset.projectTab)));
document.querySelector("#project-name").addEventListener("invalid", () => setProjectTab("info"));
document.querySelectorAll("[data-task-tab]").forEach((button) => button.addEventListener("click", () => setTaskTab(button.dataset.taskTab)));
["#task-name", "#task-project"].forEach((selector) => document.querySelector(selector).addEventListener("invalid", () => setTaskTab("general")));
document.querySelector("#person-form").addEventListener("submit", handlePersonSave);
document.querySelector("#team-form").addEventListener("submit", handleTeamSave);
document.querySelector("#team-channel-add").addEventListener("click", () => appendTeamChannelRow());
document.querySelector("#task-team-options").addEventListener("change", handleTaskTeamToggle);
document.querySelector("#share-form").addEventListener("submit", handleShareSave);
document.querySelector("#choose-activity-type").addEventListener("click", (event) => chooseNewActivity(event.currentTarget.dataset.action));
document.querySelector("#choose-deliverable-type").addEventListener("click", (event) => {
  if (event.currentTarget.dataset.action === "deliverable") chooseNewDeliverable();
  else chooseNewActivity(event.currentTarget.dataset.action);
});
document.querySelector("#choose-parallel-type").addEventListener("click", () => chooseNewActivity("parallel"));
document.querySelector("#flow-expand-button").addEventListener("click", () => setFlowExpanded(!document.body.classList.contains("flow-expanded")));
// Esc sai da tela cheia; o modo expandido acompanha
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && document.body.classList.contains("flow-expanded")) setFlowExpanded(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.body.classList.contains("flow-expanded") && !document.querySelector("dialog[open]")) setFlowExpanded(false);
});
document.querySelector("#close-add-type").addEventListener("click", () => {
  document.querySelector("#add-type-dialog").close();
  pendingFlowCreation = null;
  pendingWorkflowCreation = null;
});
document.querySelector("#workflow-form").addEventListener("submit", handleWorkflowSave);
document.querySelector("#choose-workflow-before").addEventListener("click", (event) => chooseApplyWorkflow(event.currentTarget.dataset.relation));
document.querySelector("#choose-workflow-after").addEventListener("click", () => chooseApplyWorkflow("after"));
document.querySelector("#apply-workflow-select").addEventListener("change", renderApplyWorkflowSummary);
document.querySelectorAll('[name="apply-workflow-mode"]').forEach((input) => input.addEventListener("change", updateApplyWorkflowMode));
document.querySelector("#apply-workflow-end").addEventListener("change", renderApplyWorkflowSummary);
document.querySelector("#apply-workflow-form").addEventListener("submit", applyWorkflowToProject);
document.querySelector("#apply-workflow-dialog").addEventListener("close", () => {
  pendingWorkflowApplication = null;
  pendingFlowCreation = null;
});
document.querySelector("#workflow-delete").addEventListener("click", () => deleteWorkflow(document.querySelector("#workflow-id").value));
document.querySelector("#workflow-new-button").addEventListener("click", () => openWorkflowDialog());
bindShareMenu(document.querySelector("#workflows-view"), () => "workflows");
// Fecha o menu Compartilhar ao clicar fora dele
document.addEventListener("click", (event) => {
  document.querySelectorAll(".share-menu[open]").forEach((menu) => { if (!menu.contains(event.target)) menu.removeAttribute("open"); });
});
document.querySelector("#workflow-empty-action").addEventListener("click", () => openWorkflowDialog());
document.querySelector("#workflow-edit-button").addEventListener("click", () => openWorkflowDialog(selectedWorkflowId));
document.querySelector("#workflow-duplicate-button").addEventListener("click", duplicateWorkflow);
document.querySelector("#workflow-layout-button").addEventListener("click", () => organizeWorkflow());
document.querySelector("#workflow-select").addEventListener("change", (event) => {
  selectedWorkflowId = event.target.value;
  renderWorkflows();
  workflowFlowchart?.resetView();
});
const taskRelatedInput = document.querySelector("#task-related-search");
taskRelatedInput.addEventListener("focus", updateRelatedSuggestions);
taskRelatedInput.addEventListener("input", updateRelatedSuggestions);
taskRelatedInput.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !document.querySelector("#related-suggestions").hidden) {
    event.preventDefault();
    event.stopPropagation();
    closeRelatedSuggestions();
  } else if (event.key === "ArrowDown") {
    const firstOption = document.querySelector("#related-suggestions .related-suggestion");
    if (firstOption) {
      event.preventDefault();
      firstOption.focus();
    }
  } else if (event.key === "Enter") {
    event.preventDefault();
    document.querySelector("#related-suggestions .related-suggestion")?.click();
  }
});
document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest(".related-picker")) closeRelatedSuggestions();
});
elements.dialog.addEventListener("close", closeRelatedSuggestions);
// Toda gravação no campo oculto (abrir a atividade, responsável padrão da melhoria, troca de execução) redesenha as etiquetas.
const taskPeopleField = document.querySelector("#task-people");
const inputValueDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
Object.defineProperty(taskPeopleField, "value", {
  get() { return inputValueDescriptor.get.call(this); },
  set(value) { inputValueDescriptor.set.call(this, value); renderPeoplePicker(); },
});
peoplePicker = createMultiPicker({
  root: document.querySelector("#task-people-field .people-picker"),
  box: document.querySelector("#task-people-box"),
  chips: document.querySelector("#task-people-chips"),
  search: document.querySelector("#task-people-search"),
  list: document.querySelector("#people-suggestions"),
  idPrefix: "people",
  // Pessoas ativas em ordem alfabética, com a situação de ausência ao lado.
  items: () => people.filter(isRegistryActive).sort((first, second) => first.name.localeCompare(second.name, "pt-BR")).map((person) => {
    const absence = personAbsenceStatus(person);
    return { key: personKey(person.name), label: person.name, hint: absence?.text || "", hintClass: `absence-hint${absence?.current ? " current" : ""}` };
  }),
  selected: () => selectedTaskPeople().map((name) => {
    const person = people.find((item) => personKey(item.name) === personKey(name));
    return { key: personKey(name), label: name, tag: person && !isRegistryActive(person) ? "inativa" : "" };
  }),
  toggle: (key) => {
    const current = selectedTaskPeople();
    const person = people.find((item) => personKey(item.name) === key);
    setTaskPeople(current.some((name) => personKey(name) === key) ? current.filter((name) => personKey(name) !== key) : [...current, person?.name || key]);
  },
  emptyText: (query) => query ? "Nenhuma pessoa encontrada." : "Nenhuma pessoa ativa cadastrada.",
  placeholders: ["Buscar pessoa...", "Adicionar pessoa..."],
});
// Times externos: as caixas de marcar ocultas em #task-team-options continuam guardando a escolha.
teamPicker = createMultiPicker({
  root: document.querySelector("#task-teams-field .people-picker"),
  box: document.querySelector("#task-teams-box"),
  chips: document.querySelector("#task-teams-chips"),
  search: document.querySelector("#task-teams-search"),
  list: document.querySelector("#team-suggestions"),
  idPrefix: "team",
  items: () => teams.filter(isRegistryActive).sort((first, second) => first.name.localeCompare(second.name, "pt-BR")).map((team) => ({ key: team.id, label: team.name })),
  selected: () => selectedTaskTeamIds().map((id) => {
    const team = teams.find((item) => item.id === id);
    return { key: id, label: team?.name || "Time removido", tag: team && isRegistryActive(team) ? "" : "inativo" };
  }),
  toggle: (key) => {
    const input = [...document.querySelectorAll("#task-team-options input")].find((item) => item.value === key);
    if (!input) return;
    input.checked = !input.checked;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  },
  emptyText: (query) => query ? "Nenhum time encontrado." : "Nenhum time ativo cadastrado. Cadastre em Pessoas › Times externos.",
  placeholders: ["Buscar time...", "Adicionar time..."],
});
document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest(".people-picker")) closePeopleSuggestions();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !document.querySelector("#people-suggestions").hidden) {
    event.preventDefault();
    event.stopPropagation();
    closePeopleSuggestions();
  }
});
elements.dialog.addEventListener("close", () => {
  peoplePicker.reset();
  teamPicker.reset();
});
// Nova atividade de melhoria: preenche o responsável padrão da melhoria se os responsáveis estiverem vazios
// (ou ainda com o padrão preenchido antes, ao trocar de melhoria).
function applyImprovementOwnerDefault() {
  if (taskDialogMode !== "task" || document.querySelector("#task-id").value) return;
  const input = document.querySelector("#task-people");
  const current = input.value.trim();
  if (current && current !== input.dataset.ownerDefault) return;
  const project = projects.find((item) => item.name === document.querySelector("#task-project").value);
  const owner = document.querySelector("#task-execution-type").value === "internal" ? improvementOwner(project) : "";
  input.value = owner;
  input.dataset.ownerDefault = owner;
}

document.querySelector("#task-project").addEventListener("change", (event) => {
  applyImprovementOwnerDefault();
  refreshDeliverableOptions(event.target.value);
  const deliverableSelect = document.querySelector("#task-deliverable");
  if (document.querySelector("#task-work-type").value === "improvement" && deliverableSelect.options.length === 2) deliverableSelect.value = deliverableSelect.options[1].value;
});
["#task-people", "#task-start", "#task-end", "#task-actual-start", "#task-status", "#task-execution-type"].forEach((selector) => {
  document.querySelector(selector).addEventListener("input", updateTaskAbsenceWarning);
  document.querySelector(selector).addEventListener("change", updateTaskAbsenceWarning);
});
document.querySelector("#task-recurrence").addEventListener("change", updateTaskRecurrenceFields);
document.querySelector("#task-status").addEventListener("change", updateTaskBlockFields);
document.querySelector("#task-work-type").addEventListener("change", () => {
  updateTaskWorkTypeFields();
  updateTaskRecurrenceFields();
  applyImprovementOwnerDefault();
});
document.querySelectorAll("[data-close-dialog], [data-cancel-dialog]").forEach((button) => {
  button.addEventListener("click", () => {
    const dialogId = button.dataset.closeDialog || button.dataset.cancelDialog;
    if (dialogId === "project-dialog") pendingFlowCreation = null;
    document.querySelector(`#${dialogId}`).close();
  });
});
function refreshStatusPopover() {
  if (filterPopover?.field === "status") document.querySelector("#filter-popover").innerHTML = filterPopoverContent("status");
}

const filterPopoverElement = document.querySelector("#filter-popover");

document.querySelector("#filter-chips").addEventListener("click", (event) => {
  const remove = event.target.closest("[data-filter-remove]");
  if (remove) {
    const field = remove.dataset.filterRemove;
    if (field === "quick") quickFilter = "";
    else if (field === "status") setVisibleStatuses(DEFAULT_VISIBLE_STATUSES);
    else clearFilterField(field);
    closeFilterPopover();
    renderTable();
    return;
  }
  const edit = event.target.closest("[data-filter-edit]");
  if (!edit) return;
  if (filterPopover?.field === edit.dataset.filterEdit) closeFilterPopover();
  else openFilterPopover(edit.dataset.filterEdit, edit);
});

filterPopoverElement.addEventListener("click", async (event) => {
  const pick = event.target.closest("[data-filter-pick]");
  if (pick) {
    // Do menu "+ Filtro" para a escolha do valor, no mesmo lugar.
    const anchor = document.querySelector('#filter-chips [data-filter-edit="menu"]');
    openFilterPopover(pick.dataset.filterPick, anchor);
    return;
  }
  const option = event.target.closest("[data-filter-value]");
  if (option && filterPopover) {
    const field = filterPopover.field;
    tableFilters[field] = option.dataset.filterValue;
    if (field === "project") tableFilters.phase = "";
    closeFilterPopover();
    renderTable();
    return;
  }
  const inlineOption = event.target.closest("[data-inline-value]");
  if (inlineOption && filterPopover?.field === "inline") {
    const { kind, taskId } = filterPopover;
    const newValue = inlineOption.dataset.inlineValue;
    closeFilterPopover();
    const nextOccurrence = kind === "status" ? await handleQuickTaskStatusChange(taskId, newValue) : handleQuickTaskPriorityChange(taskId, newValue);
    // Bloqueio cancelado: o status não mudou e não há o que avisar.
    if (kind === "status" && tasks.find((task) => task.id === taskId)?.status !== newValue) return;
    // Avisa quando a atividade some da tabela por não atender mais aos filtros.
    if (!filteredTasks().some((task) => task.id === taskId)) showToast(`${kind === "status" ? "Status atualizado" : "Prioridade atualizada"}. A atividade não aparece no filtro atual.${nextOccurrence ? ` Próxima ocorrência criada para ${shortDateLabel(nextOccurrence.end)}.` : ""}`);
    return;
  }
  const groupOption = event.target.closest("[data-group-value]");
  if (groupOption) {
    if (groupByMode !== groupOption.dataset.groupValue) collapsedGroups.clear();
    groupByMode = groupOption.dataset.groupValue;
    closeFilterPopover();
    renderTable();
    return;
  }
  const preset = event.target.closest("[data-due-preset]");
  if (preset) {
    Object.assign(dueFilter, { mode: preset.dataset.duePreset, from: "", to: "" });
    closeFilterPopover();
    renderTable();
    return;
  }
  if (event.target.matches("[data-status-open]")) {
    setVisibleStatuses(DEFAULT_VISIBLE_STATUSES);
    renderTable();
  }
});

filterPopoverElement.addEventListener("change", (event) => {
  const input = event.target;
  if (input.matches("[data-status-all]")) {
    setVisibleStatuses(input.checked ? statuses : []);
  } else if (input.matches("[data-status-value]")) {
    if (input.checked) visibleStatuses.add(input.dataset.statusValue);
    else visibleStatuses.delete(input.dataset.statusValue);
    refreshStatusPopover();
  } else if (input.matches("[data-multi-value]") && filterPopover) {
    const values = new Set(multiFilters[filterPopover.field]);
    if (input.checked) values.add(input.dataset.multiValue);
    else values.delete(input.dataset.multiValue);
    multiFilters[filterPopover.field] = [...values];
  } else if (input.matches("[data-people-value]") && filterPopover?.field === "inline") {
    const { taskId } = filterPopover;
    handleQuickTaskPeopleChange(taskId, input.dataset.peopleValue, input.checked);
    if (!filteredTasks().some((task) => task.id === taskId)) showToast("Pessoas alocadas atualizadas. A atividade não aparece no filtro atual.");
    return;
  } else if (input.matches("[data-due-date]")) {
    const from = filterPopoverElement.querySelector('[data-due-date="from"]').value;
    const to = filterPopoverElement.querySelector('[data-due-date="to"]').value;
    Object.assign(dueFilter, from || to ? { mode: "custom", from, to } : { mode: "", from: "", to: "" });
    // Datas personalizadas substituem o atalho escolhido.
    filterPopoverElement.querySelectorAll("[data-due-preset]").forEach((button) => button.classList.remove("selected"));
  } else return;
  renderTable();
});

filterPopoverElement.addEventListener("input", (event) => {
  if (!event.target.matches("[data-filter-search]")) return;
  const query = normalizeSearchText(event.target.value.trim());
  filterPopoverElement.querySelectorAll("[data-search-text]").forEach((option) => { option.hidden = !option.dataset.searchText.includes(query); });
});

filterPopoverElement.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.matches("[data-due-date]")) {
    event.preventDefault();
    closeFilterPopover();
  }
  if (event.key === "Enter" && event.target.matches("[data-filter-search]")) {
    event.preventDefault();
    const first = filterPopoverElement.querySelector("[data-search-text]:not([hidden])");
    // Na lista simples escolhe a opção; na de caixas de marcar, marca/desmarca a primeira visível.
    if (first?.matches("[data-filter-value]")) first.click();
    else first?.querySelector("input")?.click();
  }
});

document.addEventListener("click", (event) => {
  if (!filterPopover || !event.target.isConnected) return;
  if (filterPopoverElement.contains(event.target) || event.target.closest("#filter-chips [data-filter-edit], #group-by-button, [data-inline-edit]")) return;
  closeFilterPopover();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && filterPopover) closeFilterPopover();
});
window.addEventListener("resize", closeFilterPopover);
document.querySelector(".main-content").addEventListener("scroll", closeFilterPopover, true);

document.querySelector("#search-input").addEventListener("input", renderTable);
document.querySelector("#clear-filters").addEventListener("click", () => {
  document.querySelector("#search-input").value = "";
  FILTER_FIELDS.forEach(clearFilterField);
  includeClosedProjects = false;
  setVisibleStatuses(DEFAULT_VISIBLE_STATUSES);
  quickFilter = "";
  closeFilterPopover();
  renderTable();
});
document.querySelector("#include-closed-toggle").addEventListener("click", () => {
  includeClosedProjects = !includeClosedProjects;
  renderTable();
});
document.querySelector("#group-by-button").addEventListener("click", (event) => {
  if (filterPopover?.field === "group") closeFilterPopover();
  else openFilterPopover("group", event.currentTarget);
  renderTableControls();
});

function setVisibleStatuses(list) {
  visibleStatuses.clear();
  list.forEach((status) => visibleStatuses.add(status));
  refreshStatusPopover();
}

document.querySelectorAll("[data-quick-filter]").forEach((button) => button.addEventListener("click", () => {
  quickFilter = quickFilter === button.dataset.quickFilter ? "" : button.dataset.quickFilter;
  renderTable();
}));

elements.metrics.addEventListener("click", (event) => {
  const button = event.target.closest("[data-metric-action]");
  if (!button) return;
  const [kind, value] = button.dataset.metricAction.split(":");
  if (kind === "quick") quickFilter = quickFilter === value ? "" : value;
  else if (kind === "status") {
    // Clicar de novo no indicador ativo volta ao padrão: atividades em aberto.
    setVisibleStatuses(isOnlyStatusVisible(value) ? DEFAULT_VISIBLE_STATUSES : [value]);
    quickFilter = "";
  }
  renderTable();
});

document.querySelectorAll("th[data-sort]").forEach((header) => {
  const toggleSort = () => {
    const key = header.dataset.sort;
    // Ciclo: crescente → decrescente → ordem padrão (fim previsto).
    if (tableSort?.key !== key) tableSort = { key, dir: "asc" };
    else tableSort = tableSort.dir === "asc" ? { key, dir: "desc" } : null;
    renderTable();
  };
  header.addEventListener("click", toggleSort);
  header.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    toggleSort();
  });
});
document.querySelector("#backup-file").addEventListener("change", (event) => {
  if (event.target.files[0]) importBackup(event.target.files[0]);
  event.target.value = "";
});
document.querySelector("#ics-file").addEventListener("change", (event) => {
  if (event.target.files[0]) importIcs(event.target.files[0]);
  event.target.value = "";
});

document.querySelector("#flow-project-select").addEventListener("change", (event) => {
  selectedFlowProjectId = event.target.value;
  renderFlowchart();
});
document.querySelector("#flow-empty-action").addEventListener("click", () => {
  openProjectDialog();
});
document.querySelector("#changelog-button").addEventListener("click", () => setView("changelog"));
document.querySelector("#auto-layout-button").addEventListener("click", () => flowchart?.autoLayout());

const flowContainer = document.querySelector("#flow-canvas");
flowchart = createFlowchart(flowContainer, {
  onTaskEdit: (id) => openTaskDialog(id),
  onTaskStatusChange: handleQuickTaskStatusChange,
  getTaskGroup: workflowApplicationGroup,
  onTaskDelete: (id) => deleteTask(id),
  onDeliverableEdit: (id) => {
    const deliverable = deliverables.find((item) => item.id === id);
    if (deliverable) openProjectDialog(deliverable.projectId);
  },
  onDeliverableDelete: (id) => deleteDeliverable(id),
  onDeliverableComplete: (id) => toggleDeliverableCompletion(id),
  onPhaseComplete: (projectId, name) => togglePhaseCompletion(projectId, name),
  onAddBlock: (sourceId, direction, sourcePosition, sourcePhase) => {
    openAddTypeDialog(sourceId, direction, sourcePosition, sourcePhase);
  },
  onEdgesChange: (updatedEdges) => {
    const project = projects.find((item) => item.id === selectedFlowProjectId);
    const visibleTasks = tasks.filter((task) => isPlannedWork(task) && (task.project === project?.name || (task.projectLinks || []).includes(project?.id)));
    const visibleDeliverables = deliverables.filter((item) => item.projectId === project?.id);
    const visibleIds = new Set([
      ...(project ? [`project:${project.id}`] : []),
      ...visibleTasks.map((task) => `task:${task.id}`),
      ...visibleDeliverables.map((item) => `deliverable:${item.id}`),
    ]);
    const taskLinks = (list) => [...new Set(list.filter((edge) => edge.source.startsWith("task:") && edge.target.startsWith("task:")).map((edge) => `${edge.source}>${edge.target}`))].sort().join("|");
    const previousLinks = taskLinks(graphEdges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target)));
    graphEdges = graphEdges.filter((edge) => !visibleIds.has(edge.source) || !visibleIds.has(edge.target)).concat(updatedEdges);
    saveAll();
    // Ligação entre atividades criada ou excluída: redesenha para atualizar as linhas que saem do projeto
    if (taskLinks(updatedEdges) !== previousLinks) setTimeout(() => { if (currentView === "flowchart") renderFlowchart(); }, 0);
  },
  onPositionsChange: (updatedPositions) => {
    graphPositions = { ...graphPositions, ...updatedPositions };
    saveAll();
  },
});

workflowFlowchart = createFlowchart(document.querySelector("#workflow-canvas"), {
  onTaskEdit: (id) => openWorkflowActivityDialog(id),
  onTaskDelete: (id) => deleteWorkflowActivity(id),
  onProjectEdit: () => openWorkflowDialog(selectedWorkflowId),
  onAddBlock: (sourceId, direction, sourcePosition) => openWorkflowAddDialog(sourceId, direction, sourcePosition),
  onEdgesChange: (updatedEdges) => {
    const workflow = currentWorkflow();
    if (!workflow) return;
    updateWorkflow(workflow.id, () => ({ edges: updatedEdges }));
  },
  onPositionsChange: (updatedPositions) => {
    const workflow = currentWorkflow();
    if (!workflow) return;
    updateWorkflow(workflow.id, (item) => ({ positions: { ...(item.positions || {}), ...updatedPositions } }));
  },
});

renderMetrics();
renderTable();

// Depois de "Reiniciar agora" para atualizar, reabre na tela (e no projeto do fluxograma) em que o usuário estava
(() => {
  const saved = localStorage.getItem(RESTORE_VIEW_KEY);
  if (saved === null) return;
  localStorage.removeItem(RESTORE_VIEW_KEY);
  try {
    const { view, flowProjectId } = JSON.parse(saved);
    if (typeof flowProjectId === "string" && projects.some((project) => project.id === flowProjectId)) selectedFlowProjectId = flowProjectId;
    if (typeof view === "string" && view !== "team" && document.querySelector(`#${view}-view`)) setView(view);
  } catch {
    // Valor inválido: abre na tela inicial
  }
})();
document.querySelector('#export-project-pdf').addEventListener('click', () => exportProjectPdf(document.querySelector('#project-id').value));
