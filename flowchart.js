import { Graph } from "@antv/x6";
import dagre from "dagre";

const NODE_WIDTH = 228;
const NODE_HEIGHT = 118;
const BLOCK_HEIGHT = 88;
const TASK_STATUSES = ["Não iniciada", "Em andamento", "Bloqueada", "Concluída", "Cancelada"];
const CORRIDOR_PAD = 16;
const CORRIDOR_STEP = 12;
const CORRIDOR_SPREAD = 60;
const CORRIDOR_APPROACH = 50;
const AUTO_ROUTER = { name: "corridor" };
const MANUAL_ROUTER = { name: "orth", args: { padding: 8 } };

const boxOf = (box) => ({ x: box.x, y: box.y, width: box.width, height: box.height });
const centerOf = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

// Interseção de um segmento (Liang–Barsky) com um retângulo expandido por `pad`
function segmentHitsBox(a, b, box, pad) {
  const left = box.x - pad;
  const right = box.x + box.width + pad;
  const top = box.y - pad;
  const bottom = box.y + box.height + pad;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [[-dx, a.x - left], [dx, right - a.x], [-dy, a.y - top], [dy, bottom - a.y]]) {
    if (p === 0) {
      if (q <= 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      t0 = Math.max(t0, t);
    } else {
      if (t < t0) return false;
      t1 = Math.min(t1, t);
    }
  }
  return t1 - t0 > 1e-6;
}

function pathHitsObstacle(points, obstacles, pad = 4) {
  for (let index = 0; index < points.length - 1; index += 1) {
    for (const box of obstacles) if (segmentHitsBox(points[index], points[index + 1], box, pad)) return true;
  }
  return false;
}

function pathLength(points) {
  return points.slice(1).reduce((total, point, index) => total + Math.abs(point.x - points[index].x) + Math.abs(point.y - points[index].y), 0);
}

function dedupePoints(points) {
  return points.filter((point, index) => index === 0 || Math.abs(point.x - points[index - 1].x) > 0.5 || Math.abs(point.y - points[index - 1].y) > 0.5);
}

// Roteia só pelos corredores do layout (vãos entre colunas, entre linhas e margem da faixa); cards que não são origem/destino são obstáculos rígidos
function corridorRoute(sourceBox, targetBox, obstacles, bands) {
  const sc = centerOf(sourceBox);
  const tc = centerOf(targetBox);
  const clear = (points) => !pathHitsObstacle(points, obstacles);
  const overlapsX = sourceBox.x < targetBox.x + targetBox.width && targetBox.x < sourceBox.x + sourceBox.width;

  if (overlapsX) {
    const down = tc.y > sc.y;
    const sy = down ? sourceBox.y + sourceBox.height : sourceBox.y;
    const ty = down ? targetBox.y : targetBox.y + targetBox.height;
    if ((ty - sy) * (down ? 1 : -1) > 0) {
      if (Math.abs(sc.x - tc.x) <= 2) {
        if (clear([{ x: sc.x, y: sy }, { x: sc.x, y: ty }])) return [];
      } else {
        for (const y of [(sy + ty) / 2, ty - (down ? 1 : -1) * CORRIDOR_PAD, sy + (down ? 1 : -1) * CORRIDOR_PAD]) {
          if (clear([{ x: sc.x, y: sy }, { x: sc.x, y }, { x: tc.x, y }, { x: tc.x, y: ty }])) return [{ x: sc.x, y }, { x: tc.x, y }];
        }
      }
    }
    const right = Math.max(sourceBox.x + sourceBox.width, targetBox.x + targetBox.width) + CORRIDOR_PAD;
    const left = Math.min(sourceBox.x, targetBox.x) - CORRIDOR_PAD;
    const sides = [[right, sourceBox.x + sourceBox.width, targetBox.x + targetBox.width], [left, sourceBox.x, targetBox.x]];
    let best = null;
    for (const [x, sx, tx] of sides) {
      const points = [{ x: sx, y: sc.y }, { x, y: sc.y }, { x, y: tc.y }, { x: tx, y: tc.y }];
      const length = pathLength(points) + (clear(points) ? 0 : 1e6);
      if (!best || length < best.length) best = { length, route: [{ x, y: sc.y }, { x, y: tc.y }] };
    }
    return best.route;
  }

  const d = tc.x > sc.x ? 1 : -1;
  const sx = d > 0 ? sourceBox.x + sourceBox.width : sourceBox.x;
  const tx = d > 0 ? targetBox.x : targetBox.x + targetBox.width;
  if (Math.abs(sc.y - tc.y) <= 2 && clear([{ x: sx, y: sc.y }, { x: tx, y: tc.y }])) return [];

  const low = Math.min(sx, tx);
  const high = Math.max(sx, tx);
  // Desvio vertical no meio do vão entre colunas, não rente ao card de destino
  const preferred = tx - d * Math.max(CORRIDOR_PAD, Math.min(Math.abs(tx - sx) / 2, CORRIDOR_APPROACH));
  const candidates = new Set([preferred, sx + d * CORRIDOR_PAD, (sx + tx) / 2]);
  for (const box of obstacles) {
    candidates.add(box.x - CORRIDOR_PAD);
    candidates.add(box.x + box.width + CORRIDOR_PAD);
  }
  const gaps = [...candidates].filter((x) => x > low + 4 && x < high - 4).sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred));
  for (const x of gaps) {
    if (clear([{ x: sx, y: sc.y }, { x, y: sc.y }, { x, y: tc.y }, { x: tx, y: tc.y }])) return [{ x, y: sc.y }, { x, y: tc.y }];
  }

  // Sem vão livre: um único contorno pela margem da faixa
  const ex = sx + d * CORRIDOR_PAD;
  const nx = tx - d * CORRIDOR_PAD;
  const relevant = bands.filter((band) => [sc.y, tc.y].some((y) => y >= band.y && y <= band.y + band.height));
  const lanes = new Set();
  for (const band of relevant) {
    lanes.add(band.y + 14);
    lanes.add(band.y + band.height - 14);
  }
  const everything = [sourceBox, targetBox, ...obstacles];
  // Contornos rentes: logo acima/abaixo de cada card, escolhendo o de menor desvio
  for (const box of everything) {
    lanes.add(box.y - CORRIDOR_PAD);
    lanes.add(box.y + box.height + CORRIDOR_PAD);
  }
  lanes.add(Math.min(...everything.map((box) => box.y)) - CORRIDOR_PAD);
  lanes.add(Math.max(...everything.map((box) => box.y + box.height)) + CORRIDOR_PAD);
  let best = null;
  for (const y of lanes) {
    const points = [{ x: sx, y: sc.y }, { x: ex, y: sc.y }, { x: ex, y }, { x: nx, y }, { x: nx, y: tc.y }, { x: tx, y: tc.y }];
    const length = pathLength(points) + (clear(points) ? 0 : 1e6);
    if (!best || length < best.length) best = { length, route: [{ x: ex, y: sc.y }, { x: ex, y }, { x: nx, y }, { x: nx, y: tc.y }] };
  }
  return best.route;
}

function routeSegments(route) {
  const segments = [];
  for (let index = 0; index < route.length - 1; index += 1) {
    const a = route[index];
    const b = route[index + 1];
    if (Math.abs(a.x - b.x) <= 0.5 && Math.abs(a.y - b.y) > 1) segments.push({ index, vertical: true, coord: a.x, low: Math.min(a.y, b.y), high: Math.max(a.y, b.y) });
    else if (Math.abs(a.y - b.y) <= 0.5 && Math.abs(a.x - b.x) > 1) segments.push({ index, vertical: false, coord: a.y, low: Math.min(a.x, b.x), high: Math.max(a.x, b.x) });
  }
  return segments;
}

const titleMeasureContext = document.createElement("canvas").getContext("2d");

function wrapNodeTitle(title) {
  const maxWidth = NODE_WIDTH - 28;
  titleMeasureContext.font = "700 12px Arial, helvetica, sans-serif";
  const measure = (text) => titleMeasureContext.measureText(text).width;
  const lines = [];
  let line = "";
  for (const word of String(title).trim().split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    let wordPart = "";
    for (const character of word) {
      if (measure(`${wordPart}${character}`) <= maxWidth) wordPart += character;
      else {
        lines.push(wordPart);
        wordPart = character;
      }
    }
    line = wordPart;
  }
  if (line) lines.push(line);
  if (lines.length <= 2) return lines.join("\n");
  let lastLine = lines[1];
  while (lastLine && measure(`${lastLine}…`) > maxWidth) lastLine = lastLine.slice(0, -1);
  lines[1] = `${lastLine}…`;
  return lines.slice(0, 2).join("\n");
}

function initials(names = []) {
  return names.map((name) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase()).filter(Boolean).join(" · ");
}

function taskFill(task, edges, taskById) {
  if (task.status === "Concluída") return "#d8eee0";
  if (task.status === "Em andamento") return "#f5c27d";
  if (task.status === "Cancelada") return "#e8aaa6";
  if (task.status === "Bloqueada") return "#b8bfbd";
  if (task.status !== "Não iniciada") return "#e8ecea";
  const taskNodeId = task.visualId || `task:${task.id}`;
  const predecessors = edges.filter((edge) => edge.target === taskNodeId && edge.source.startsWith("task:"));
  const ready = predecessors.every((edge) => {
    const status = taskById.get(edge.source)?.status;
    return status === "Concluída" || (!edge.blocking && status === "Em andamento");
  });
  return ready ? "#fbefc7" : "#e8ecea";
}

// Nome do status mostrado no card, coerente com a cor de fundo (taskFill)
function taskStatusLabel(task, fill) {
  if (task.status === "Não iniciada" && fill === "#fbefc7") return "Pode iniciar";
  return task.status || "Não iniciada";
}

function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// Prazo do card: rótulo, atraso em vermelho e "Vence hoje"
function taskDeadline(task) {
  if (!task.end) return { text: "Sem prazo", color: "#7b8a84" };
  const label = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(new Date(`${task.end}T12:00:00`)).replace(" de ", "/").replace(".", "");
  if (["Concluída", "Cancelada"].includes(task.status)) return { text: `Prazo ${label}`, color: "#596a62" };
  const today = localToday();
  if (task.end === today) return { text: "Vence hoje", color: "#b0461f" };
  if (task.end < today) {
    const days = Math.round((new Date(`${today}T12:00:00`) - new Date(`${task.end}T12:00:00`)) / 86400000);
    return { text: `Atrasada ${days} ${days === 1 ? "dia" : "dias"}`, color: "#c0392b" };
  }
  return { text: `Prazo ${label}`, color: "#596a62" };
}

// Selo de prioridade: só Alta e Crítica aparecem no card
function prioritySeal(priority) {
  if (priority === "Crítica") return { text: "▲ Crítica", color: "#b8392e", fill: "#fbe3e0" };
  if (priority === "Alta") return { text: "◆ Alta", color: "#a8651a", fill: "#fbecd8" };
  return null;
}

function priorityIcon(priority) {
  return ({ Crítica: "▲", Alta: "◆", Normal: "●", Baixa: "▽" })[priority] || "●";
}

function priorityColor(priority) {
  return ({ Crítica: "#c74c40", Alta: "#c77d28", Normal: "#537d8b", Baixa: "#668c78" })[priority] || "#537d8b";
}

// Seta ligada ao card selecionado: azul da seleção, mantendo o traço (contínuo = bloqueante)
function highlightedEdgeLine(blocking) {
  return { ...edgeLine(blocking), stroke: "#2784f5", strokeWidth: blocking ? 3 : 2.2 };
}

function edgeLine(blocking) {
  return {
    stroke: blocking ? "#c83732" : "#b8c2bf",
    strokeWidth: blocking ? 3 : 1.5,
    strokeDasharray: blocking ? "" : "3 5",
    targetMarker: { name: "classic", size: 7 },
  };
}

function buildLayout(nodes, edges) {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({ rankdir: "LR", nodesep: 70, ranksep: 100, marginx: 40, marginy: 45 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const node of nodes) graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  for (const edge of edges) {
    if (graph.hasNode(edge.source) && graph.hasNode(edge.target)) graph.setEdge(edge.source, edge.target);
  }
  dagre.layout(graph);
  return Object.fromEntries(nodes.map((node) => {
    const position = graph.node(node.id);
    return [node.id, { x: position.x - NODE_WIDTH / 2, y: position.y - NODE_HEIGHT / 2 }];
  }));
}

// O registro de roteadores do X6 é global: cada fluxograma (projeto, workflow) informa o seu
// cálculo de trajeto, e o roteador usa o do grafo a que a linha pertence.
const corridorRouters = new WeakMap();
Graph.registerRouter("corridor", (vertices, args, edgeView) => {
  if (vertices.length) return vertices;
  const route = corridorRouters.get(edgeView.graph);
  return route ? route(edgeView.cell) : vertices;
}, true);

export function createFlowchart(container, callbacks) {
  let currentEdges = [];
  let currentNodes = [];
  let isDrawing = false;
  let isOrganizing = false;
  let hasInitializedView = false;
  let removingEquivalentEdges = false;
  let handleDragActive = false;
  const statusMenu = document.createElement("div");
  statusMenu.className = "flow-status-menu hidden";
  statusMenu.setAttribute("role", "group");
  statusMenu.setAttribute("aria-label", "Alterar status da atividade");
  container.parentElement.append(statusMenu);
  // Rótulo do grupo destacado (ex.: atividades criadas pela mesma aplicação de um workflow)
  const groupLabel = document.createElement("div");
  groupLabel.className = "flow-group-label hidden";
  container.parentElement.append(groupLabel);
  const hideGroupLabel = () => groupLabel.classList.add("hidden");

  function closeStatusMenu() {
    statusMenu.classList.add("hidden");
    statusMenu.replaceChildren();
  }

  function openStatusMenu(node, event) {
    const record = currentNodes.find((item) => item.id === node.id)?.record;
    // Fluxogramas sem status (ex.: modelo de workflow) não têm menu de status
    if (node.getData()?.type !== "task" || !record || !callbacks.onTaskStatusChange) return;
    event.preventDefault();
    event.stopPropagation();
    statusMenu.replaceChildren(...TASK_STATUSES.map((status) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "flow-status-option";
      option.textContent = status;
      option.setAttribute("aria-pressed", String(record.status === status));
      option.addEventListener("click", () => {
        closeStatusMenu();
        callbacks.onTaskStatusChange(record.id, status);
      });
      return option;
    }));
    const bounds = container.parentElement.getBoundingClientRect();
    const left = Math.max(8, Math.min(event.clientX - bounds.left, bounds.width - 190));
    const top = Math.max(8, Math.min(event.clientY - bounds.top, bounds.height - 210));
    statusMenu.style.left = `${left}px`;
    statusMenu.style.top = `${top}px`;
    statusMenu.classList.remove("hidden");
    statusMenu.querySelector("button")?.focus();
  }

  document.addEventListener("pointerdown", (event) => {
    if (!statusMenu.contains(event.target)) closeStatusMenu();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !statusMenu.classList.contains("hidden")) closeStatusMenu();
  });
  const routeCache = new Map();
  let routeRevision = 0;
  let programmaticVertices = 0;
  const isCard = (node) => ["task", "deliverable", "project"].includes(node.getData()?.type);

  function baseRoute(edge) {
    if (routeCache.has(edge.id)) return routeCache.get(edge.id);
    const source = graph.getCellById(edge.getSourceCellId());
    const target = graph.getCellById(edge.getTargetCellId());
    let route = [];
    if (source?.isNode() && target?.isNode()) {
      const obstacles = graph.getNodes().filter((node) => isCard(node) && node.id !== source.id && node.id !== target.id).map((node) => boxOf(node.getBBox()));
      const bands = graph.getNodes().filter((node) => node.getData()?.type === "phase").map((node) => boxOf(node.getBBox()));
      route = corridorRoute(boxOf(source.getBBox()), boxOf(target.getBBox()), obstacles, bands);
    }
    routeCache.set(edge.id, route);
    return route;
  }

  // Setas que dividem o mesmo corredor ganham pequenos deslocamentos para não parecerem uma só linha
  function offsetRoute(edge, base) {
    const mine = routeSegments(base);
    if (!mine.length) return base;
    const others = graph.getEdges()
      .filter((other) => other.id !== edge.id && !other.getVertices().length && graph.getCellById(other.getSourceCellId())?.isNode() && graph.getCellById(other.getTargetCellId())?.isNode())
      .map((other) => ({ id: other.id, route: baseRoute(other), segments: routeSegments(baseRoute(other)) }));
    const route = base.map((point) => ({ ...point }));
    // Em corredores verticais, a seta que vai (ou vem) de mais longe fica mais à esquerda: assim as
    // linhas que se abrem de um mesmo card (ou convergem para ele) não se cruzam
    const verticalKey = (points, item) => {
      const start = points[item.index].y;
      const end = points[item.index + 1].y;
      return end >= start ? -(start + end) : start + end;
    };
    for (const segment of mine) {
      const group = [{ id: edge.id, key: segment.vertical ? verticalKey(base, segment) : 0 }];
      for (const other of others) {
        const match = other.segments.find((item) => item.vertical === segment.vertical && Math.abs(item.coord - segment.coord) <= 1 && Math.min(item.high, segment.high) - Math.max(item.low, segment.low) > 1);
        if (match) group.push({ id: other.id, key: segment.vertical ? verticalKey(other.route, match) : 0 });
      }
      if (group.length < 2) continue;
      group.sort((first, second) => first.key - second.key || (first.id < second.id ? -1 : first.id > second.id ? 1 : 0));
      const step = Math.min(CORRIDOR_STEP, CORRIDOR_SPREAD / (group.length - 1));
      const offset = (group.findIndex((item) => item.id === edge.id) - (group.length - 1) / 2) * step;
      for (const index of [segment.index, segment.index + 1]) {
        if (segment.vertical) route[index].x += offset;
        else route[index].y += offset;
      }
    }
    return route;
  }


  function rerouteAll() {
    routeCache.clear();
    routeRevision += 1;
    for (const edge of graph.getEdges()) {
      if (!edge.getVertices().length) edge.prop("router", { ...AUTO_ROUTER, args: { revision: routeRevision } });
    }
  }

  function withProgrammaticVertices(run) {
    programmaticVertices += 1;
    try { run(); } finally { programmaticVertices -= 1; }
  }

  // Ponto de quebra criado/arrastado pela pessoa vira trajeto manual (orth); sem pontos, volta ao roteador
  function syncEdgeRouting(edge) {
    if (edge.getSourceCellId()?.startsWith("project:")) return;
    const manual = edge.getVertices().length > 0;
    if (Boolean(edge.getData()?.manual) !== manual) edge.setData({ ...edge.getData(), manual });
    if ((edge.getRouter()?.name || edge.getRouter()) !== (manual ? MANUAL_ROUTER.name : AUTO_ROUTER.name)) edge.prop("router", manual ? MANUAL_ROUTER : AUTO_ROUTER);
    routeCache.clear();
  }

  function resetEdgeToAuto(edge) {
    withProgrammaticVertices(() => edge.setVertices([]));
    edge.setData({ ...edge.getData(), manual: false });
    edge.prop("router", AUTO_ROUTER);
    rerouteAll();
    persistEdges();
  }

  const edgeKey = (edge) => `${edge.getSourceCellId()}>${edge.getTargetCellId()}>${edge.getData()?.relation || ""}`;

  function snapshotManualEdges() {
    const snapshot = new Map();
    for (const edge of graph.getEdges()) {
      const vertices = edge.getVertices();
      if (!edge.getData()?.manual || !vertices.length) continue;
      const source = graph.getCellById(edge.getSourceCellId());
      const target = graph.getCellById(edge.getTargetCellId());
      if (!source?.isNode() || !target?.isNode()) continue;
      snapshot.set(edgeKey(edge), { vertices: vertices.map(({ x, y }) => ({ x, y })), source: source.getPosition(), target: target.getPosition() });
    }
    return snapshot;
  }

  function routeCrossesCard(edge) {
    const view = graph.findViewByCell(edge);
    if (!view) return false;
    const points = [view.sourcePoint, ...(view.routePoints || []), view.targetPoint].filter(Boolean);
    const obstacles = graph.getNodes().filter((node) => isCard(node) && node.id !== edge.getSourceCellId() && node.id !== edge.getTargetCellId()).map((node) => node.getBBox());
    return pathHitsObstacle(points, obstacles, 0);
  }

  // Preserva os pontos manuais: acompanham o deslocamento quando origem e destino se moveram juntos; só o trajeto que passar a cruzar um card é recalculado
  function restoreManualEdges(snapshot) {
    for (const edge of graph.getEdges()) {
      const saved = snapshot.get(edgeKey(edge));
      const source = graph.getCellById(edge.getSourceCellId());
      const target = graph.getCellById(edge.getTargetCellId());
      if (!saved || !source?.isNode() || !target?.isNode()) continue;
      const sourceShift = { x: source.getPosition().x - saved.source.x, y: source.getPosition().y - saved.source.y };
      const targetShift = { x: target.getPosition().x - saved.target.x, y: target.getPosition().y - saved.target.y };
      const together = Math.abs(sourceShift.x - targetShift.x) <= 1 && Math.abs(sourceShift.y - targetShift.y) <= 1;
      const vertices = saved.vertices.map((point) => (together ? { x: point.x + sourceShift.x, y: point.y + sourceShift.y } : point));
      withProgrammaticVertices(() => edge.setVertices(vertices));
      edge.setData({ ...edge.getData(), manual: true });
      edge.prop("router", MANUAL_ROUTER);
      if (routeCrossesCard(edge)) {
        withProgrammaticVertices(() => edge.setVertices([]));
        edge.setData({ ...edge.getData(), manual: false });
        edge.prop("router", AUTO_ROUTER);
      }
    }
    rerouteAll();
  }

  const graph = new Graph({
    container,
    async: false,
    width: container.clientWidth,
    height: container.clientHeight,
    background: { color: "#fbfcfa" },
    grid: { visible: true, type: "dot", args: { color: "#dce4df", thickness: 1 } },
    panning: { enabled: true },
    mousewheel: { enabled: true, modifiers: ["ctrl", "meta"], minScale: 0.45, maxScale: 1.8 },
    clickThreshold: 4,
    // Cards só se movem quando o arrasto começa na alça; linhas nunca se movem
    interacting: {
      nodeMovable: (view) => handleDragActive && view.cell.getData()?.type !== "phase",
      magnetConnectable: true,
      edgeMovable: false,
      edgeLabelMovable: false,
      vertexMovable: true,
      vertexAddable: false,
      vertexDeletable: false,
    },
    connecting: {
      allowBlank: false,
      allowLoop: false,
      allowMulti: true,
      snap: true,
      // A linha parte do card (não do botão) já durante o arrasto
      sourceAnchor: "nodeCenter",
      connectionPoint: { name: "boundary", args: { selector: "body" } },
      router: AUTO_ROUTER,
      connector: { name: "rounded", args: { radius: 8 } },
      createEdge() {
        return this.createEdge({
          zIndex: 1,
          attrs: { line: edgeLine(true), wrap: { strokeWidth: 16 } },
          data: { blocking: true, userCreated: true },
        });
      },
      validateConnection({ sourceCell, targetCell }) {
        if (!sourceCell || !targetCell || sourceCell.id === targetCell.id) return false;
        const sourceData = sourceCell.getData?.() || {};
        const targetData = targetCell.getData?.() || {};
        if (sourceData.type !== "task" || sourceData.recordId === targetData.recordId) return false;
        // Atividade → entregável: só o entregável da própria atividade
        if (targetData.type === "deliverable") {
          const record = currentNodes.find((node) => node.id === sourceCell.id)?.record || {};
          if (![record.deliverableId, ...(record.sharedDeliverableIds || [])].includes(targetData.recordId)) return false;
        } else if (targetData.type !== "task") return false;
        return !graph.getEdges().some((edge) => edge.getSourceCellId() === sourceCell.id && edge.getTargetCellId() === targetCell.id);
      },
    },
  });

  function persistEdges() {
    if (isDrawing) return;
    const originalCellId = (id) => {
      const node = currentNodes.find((item) => item.id === id);
      return node?.type === "task" ? `task:${node.record.recordId || node.record.id}` : id;
    };
    const uniqueEdges = new Map();
    for (const edge of graph.getEdges()) {
      const data = edge.getData() || {};
      if (data.relation === "phase-deliverable") continue;
      const source = data.originalSource || originalCellId(edge.getSourceCellId());
      const target = data.originalTarget || originalCellId(edge.getTargetCellId());
      if (!source || !target) continue;
      const key = `${source}:${target}:${data.relation || ""}`;
      uniqueEdges.set(key, { source, target, blocking: data.blocking !== false, userCreated: true, relation: data.relation, ...(!source.startsWith("project:") && data.manual && edge.getVertices().length ? { vertices: edge.getVertices(), manual: true } : {}) });
    }
    currentEdges = graph.getEdges().map((edge) => ({
      source: edge.getSourceCellId(),
      target: edge.getTargetCellId(),
      blocking: edge.getData()?.blocking !== false,
      userCreated: true,
      relation: edge.getData()?.relation,
    })).filter((edge) => edge.source && edge.target);
    const taskById = new Map(currentNodes.filter((node) => node.type === "task").map((node) => [node.id, node.record]));
    for (const node of currentNodes.filter((item) => item.type === "task")) {
      const fill = node.record.cardFill || taskFill(node.record, currentEdges, taskById);
      const cell = graph.getCellById(node.id);
      cell?.attr("body/fill", fill);
      if (cell && !node.record.cardMeta) cell.attr("status/text", `● ${taskStatusLabel(node.record, fill)}`);
    }
    callbacks.onEdgesChange([...uniqueEdges.values()]);
  }

  function persistPositions() {
    if (isOrganizing) return;
    const positions = Object.fromEntries(graph.getNodes().map((node) => [node.id, node.getPosition()]));
    callbacks.onPositionsChange(positions);
  }

  function fitToContent() {
    graph.resize(container.parentElement.clientWidth, container.parentElement.clientHeight);
    graph.zoomToFit({ padding: 40, maxScale: 0.85 });
    graph.centerContent();
  }

  function addGraphNode(node, position) {
    if (node.type === "phase") {
      const phaseDone = Boolean(node.record.completedAt);
      const phaseLabel = node.record.name.toLocaleUpperCase("pt-BR") + (phaseDone ? ` · ✓ CONCLUÍDA EM ${node.record.completedAt.split("-").reverse().join("/")}` : node.record.status ? ` · ${node.record.status.toLocaleUpperCase("pt-BR")}` : "");
      graph.addNode({
        id: node.id,
        shape: "rect",
        x: position.x,
        y: position.y,
        width: node.record.bandWidth,
        height: node.record.bandHeight,
        zIndex: 0,
        attrs: {
          body: { fill: phaseDone ? "#e6f2e8" : "#f5f8f5", stroke: phaseDone ? "#7fb48a" : "#d8e2dc", strokeWidth: 1, rx: 6, ry: 6, pointerEvents: "none" },
          label: { text: phaseLabel, refX: 14, refY: 10, textAnchor: "start", textVerticalAnchor: "top", fontSize: 10, fontWeight: 700, fill: phaseDone ? "#3d7a4a" : "#6e8175", pointerEvents: "none" },
          action: { text: phaseDone ? "↺ Reabrir fase" : "✓ Concluir fase", refX: node.record.bandWidth - 14, refY: 10, textAnchor: "end", textVerticalAnchor: "top", fontSize: 10, fontWeight: 700, fill: "#2784f5", cursor: "pointer", event: "node:phasecomplete" },
        },
        markup: [{ tagName: "rect", selector: "body" }, { tagName: "text", selector: "label" }, { tagName: "text", selector: "action" }],
        data: { type: "phase", recordId: node.record.id, projectId: node.record.projectId, phaseName: node.record.name },
      });
      return;
    }
    const isProject = node.type === "project";
    const isDeliverable = node.type === "deliverable";
    const isCompleted = isDeliverable && Boolean(node.record.completed);
    // cardFill, cardMeta e cardFooter permitem textos e cores próprios (ex.: blocos de um workflow)
    const fill = node.record.cardFill ? node.record.cardFill : isProject ? "#cfe4e8" : isDeliverable ? (isCompleted ? "#cfe9d4" : "#d9e8e9") : taskFill(node.record, currentEdges, new Map(currentNodes.filter((item) => item.type === "task").map((item) => [item.id, item.record])));
    const priority = node.record.priority || "Normal";
    const assignee = initials(node.record.people || []);
    const externalTeams = (node.record.teamNames || []).map((name) => name.length > 12 ? `${name.slice(0, 11)}…` : name);
    const isExternal = !isProject && !isDeliverable && node.record.executionType === "external";
    const teamLabel = externalTeams.length > 1 ? `${externalTeams[0]} +${externalTeams.length - 1}` : externalTeams[0];
    const sharedEdgeCount = currentEdges.filter((edge) => edge.source === node.id && edge.target.startsWith("deliverable:")).length;
    const isShared = !isDeliverable && ((node.record.projectLinks || []).length > 0 || sharedEdgeCount > 1 || (node.record.sharedDeliverableIds || []).length > 0);
    const due = node.record.cardFooter ? node.record.cardFooter : isProject ? "INÍCIO DO PLANO" : isDeliverable ? (isCompleted ? `✓ CONCLUÍDO ${(node.record.completedAt || "").split("-").reverse().join("/")}` : "ENTREGÁVEL") : (node.record.end ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(new Date(`${node.record.end}T12:00:00`)).replace(" de ", "/").replace(".", "") : "Sem data");
    const title = wrapNodeTitle(node.record.name);
    // Card de atividade (fora do editor de workflow): responsável explícito, status em texto, prazo com rótulo e selo de prioridade
    const isTaskCard = node.type === "task" && !node.record.cardMeta;
    const peopleNames = node.record.people || [];
    const responsible = peopleNames.length > 1 ? `${peopleNames[0].split(" ")[0]} +${peopleNames.length - 1}` : peopleNames[0];
    const meta = node.record.cardMeta ? node.record.cardMeta : isProject ? "PROJETO" : isDeliverable ? "ALVO DE ENTREGA"
      : isExternal ? `Time externo: ${teamLabel || "sem time"}${isShared ? " · Compartilhada" : ""}`
      : `${responsible ? `Responsável: ${responsible}` : "Sem responsável"}${isShared ? " · Compartilhada" : ""}`;
    const seal = isTaskCard ? prioritySeal(priority) : null;
    const sealWidth = seal ? seal.text.length * 5.6 + 12 : 0;
    const deadline = isTaskCard ? taskDeadline(node.record) : null;
    const hasBadge = Boolean(node.record.cardBadge);
    graph.addNode({
      id: node.id,
      shape: "rect",
      x: position.x,
      y: position.y,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      zIndex: isProject ? 4 : isDeliverable ? 3 : 2,
      attrs: {
        body: { x: 0, y: 0, width: NODE_WIDTH, height: BLOCK_HEIGHT, fill, stroke: isProject ? "#17677a" : isDeliverable ? "#3e737d" : "#6e8881", strokeWidth: isProject ? 2 : 1.4, rx: 7, ry: 7, magnet: false },
        label: { text: title, refX: 14, refY: 12, textAnchor: "start", textVerticalAnchor: "top", fontSize: 12, fontWeight: 700, lineHeight: "16px", fill: "#23342f", textWrap: { width: NODE_WIDTH - 52, height: 36, ellipsis: true } },
        teamIndicator: { text: isTaskCard ? (isExternal ? "⇱" : "♙") : isExternal ? "↗" : "", refX: 14, refY: isTaskCard ? 54 : 55, textAnchor: "start", textVerticalAnchor: "top", fontSize: isTaskCard ? 11 : 10, fontWeight: 700, fill: "#17677a" },
        meta: { text: meta, refX: isTaskCard || isExternal ? 28 : 14, refY: 55, textAnchor: "start", textVerticalAnchor: "top", fontSize: isTaskCard ? 10 : 9, fill: "#3f524b", textWrap: { width: NODE_WIDTH - (isTaskCard || isExternal ? 42 : 28) - (seal ? sealWidth + 6 : 0), height: 18, ellipsis: true } },
        priority: { text: isProject || isDeliverable || isTaskCard ? "" : priorityIcon(priority), refX: NODE_WIDTH - 23, refY: 54, textAnchor: "middle", textVerticalAnchor: "top", fontSize: 11, fontWeight: 700, fill: priorityColor(priority) },
        sealBox: seal ? { x: NODE_WIDTH - 12 - sealWidth, y: 51, width: sealWidth, height: 17, rx: 8, ry: 8, fill: seal.fill, stroke: seal.color, strokeWidth: 0.8 } : { width: 0, height: 0, fill: "none", stroke: "none" },
        sealText: { text: seal ? seal.text : "", refX: NODE_WIDTH - 12 - sealWidth / 2, refY: 55, textAnchor: "middle", textVerticalAnchor: "top", fontSize: 9, fontWeight: 700, fill: seal?.color || "none" },
        status: { text: isTaskCard ? `● ${taskStatusLabel(node.record, fill)}` : "", refX: hasBadge ? 32 : 14, refY: 94, textAnchor: "start", textVerticalAnchor: "top", fontSize: 10, fontWeight: 650, fill: "#2f4640" },
        // cardBadge: marca discreta no canto inferior esquerdo (ex.: ⇄ atividade criada por workflow)
        badge: { text: node.record.cardBadge || "", refX: 14, refY: 93, textAnchor: "start", textVerticalAnchor: "top", fontSize: 13, fontWeight: 700, fill: "#17677a", cursor: node.record.cardBadge ? "pointer" : "default" },
        date: isTaskCard
          ? { text: deadline.text, refX: NODE_WIDTH - 36, refY: 94, textAnchor: "end", textVerticalAnchor: "top", fontSize: 10, fontWeight: 650, fill: deadline.color }
          : { text: due, refX: NODE_WIDTH / 2, refY: 94, textAnchor: "middle", textVerticalAnchor: "top", fontSize: 10, fontWeight: 650, fill: isProject || isDeliverable ? "#336671" : "#596a62" },
        handle: { x: NODE_WIDTH - 28, y: 6, width: 22, height: 18, rx: 4, ry: 4, fill: "#ffffffb0", stroke: "#9db3ad", strokeWidth: 1, cursor: "move" },
        handleIcon: { text: "⠿", refX: NODE_WIDTH - 17, refY: 15, textAnchor: "middle", textVerticalAnchor: "middle", fontSize: 13, fill: "#52645e", cursor: "move", pointerEvents: "none" },
        connector: { x: NODE_WIDTH - 28, y: NODE_HEIGHT - 24, width: 22, height: 18, rx: 4, ry: 4, fill: node.type === "task" ? "#ffffffb0" : "none", stroke: node.type === "task" ? "#2784f5" : "none", strokeWidth: 1, cursor: "crosshair", magnet: node.type === "task" },
        connectorIcon: { text: node.type === "task" ? "⇢" : "", refX: NODE_WIDTH - 17, refY: NODE_HEIGHT - 15, textAnchor: "middle", textVerticalAnchor: "middle", fontSize: 13, fill: "#2784f5", pointerEvents: "none" },
      },
      markup: [
        // flow-card-body: cursor de mão definido no theme.css
        { tagName: "rect", selector: "body", className: "flow-card-body" },
        { tagName: "text", selector: "label" },
        { tagName: "text", selector: "teamIndicator" },
        { tagName: "text", selector: "meta" },
        { tagName: "text", selector: "priority" },
        { tagName: "rect", selector: "sealBox" },
        { tagName: "text", selector: "sealText" },
        { tagName: "text", selector: "status" },
        { tagName: "text", selector: "badge", className: "flow-workflow-badge" },
        { tagName: "text", selector: "date" },
        { tagName: "rect", selector: "handle", className: "flow-handle", children: [{ tagName: "title", textContent: "Arraste para mover o card" }] },
        { tagName: "text", selector: "handleIcon" },
        { tagName: "rect", selector: "connector", className: "flow-connector", children: node.type === "task" ? [{ tagName: "title", textContent: "Arraste até outra atividade para ligá-las" }] : [] },
        { tagName: "text", selector: "connectorIcon" },
      ],
      data: { type: node.type, recordId: node.record.recordId || node.record.id, visualId: node.id },
    });
    const graphNode = graph.getCellById(node.id);
    const addDirections = [{ direction: isDeliverable ? "left" : "right", x: isDeliverable ? 0 : NODE_WIDTH, y: BLOCK_HEIGHT / 2, offset: { x: isDeliverable ? -13 : 13, y: 0 }, path: "M -4 0 H 4 M 0 -4 V 4" }];
    const nodeTools = addDirections.map(({ direction, x, y, offset, path }) => ({
      name: "button",
      args: {
        x,
        y,
        offset,
        markup: [
          { tagName: "circle", selector: "button", attrs: { r: 11, fill: "#fff", stroke: "#2784f5", strokeWidth: 1.6, cursor: "pointer" } },
          { tagName: "path", selector: "icon", attrs: { d: path, fill: "none", stroke: "#2784f5", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", pointerEvents: "none" } },
        ],
        onClick: ({ cell }) => {
          persistPositions();
          const record = cell.getData();
          const sourceId = record.type === "task" ? `task:${record.recordId}` : cell.id;
          callbacks.onAddBlock(sourceId, direction, cell.getPosition(), record.phase);
        },
      },
    }));
    if (node.type === "task" || node.type === "deliverable") {
      nodeTools.push({
        name: "button",
        args: {
          x: NODE_WIDTH,
          y: 0,
          offset: { x: 13, y: -7 },
          markup: [
            { tagName: "circle", selector: "button", attrs: { r: 8, fill: "#fff", stroke: "#b65b50", strokeWidth: 1.4, cursor: "pointer" } },
            { tagName: "path", selector: "icon", attrs: { d: "M -3 -3 L 3 3 M -3 3 L 3 -3", fill: "none", stroke: "#b65b50", strokeWidth: 1.4, strokeLinecap: "round", pointerEvents: "none" } },
          ],
          onClick: ({ cell }) => node.type === "task"
            ? callbacks.onTaskDelete(cell.getData().recordId)
            : callbacks.onDeliverableDelete(cell.getData().recordId),
        },
      });
    }
    if (node.type === "deliverable") {
      nodeTools.push({
        name: "button",
        args: {
          x: NODE_WIDTH,
          y: BLOCK_HEIGHT,
          offset: { x: 13, y: 7 },
          markup: [
            { tagName: "circle", selector: "button", attrs: { r: 8, fill: "#fff", stroke: "#3d7a4a", strokeWidth: 1.4, cursor: "pointer" } },
            { tagName: "path", selector: "icon", attrs: { d: isCompleted ? "M -3 1 A 3.5 3.5 0 1 0 -2 -2 M -4 -3 V -1 H -2" : "M -4 0 L -1 3 L 4 -3", fill: "none", stroke: "#3d7a4a", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round", pointerEvents: "none" } },
          ],
          onClick: ({ cell }) => callbacks.onDeliverableComplete(cell.getData().recordId),
        },
      });
    }
    graphNode.addTools(nodeTools);
    graph.findView(graphNode)?.hideTools();
  }

  function draw(data) {
    hideGroupLabel();
    currentEdges = data.edges || [];
    currentNodes = data.nodes || [];
    isDrawing = true;
    const visibleCanvas = container.parentElement;
    graph.resize(visibleCanvas.clientWidth, visibleCanvas.clientHeight);
    graph.clearCells();
    const positions = {};
    const phaseNodes = currentNodes.filter((node) => node.type === "phase").sort((first, second) => first.record.phaseIndex - second.record.phaseIndex);
    const projectNode = currentNodes.find((node) => node.type === "project");
    const laneStartX = NODE_WIDTH + 140;
    const bandWidth = Math.max(1100, visibleCanvas.clientWidth / 0.85);
    let laneTop = 50;
    let shifted = false;
    for (const phaseNode of phaseNodes) {
      const phaseIndex = phaseNode.record.phaseIndex;
      const laneDeliverables = currentNodes.filter((node) => node.type === "deliverable" && node.record.phaseIndex === phaseIndex);
      let pathTop = laneTop + 38;
      let laneHeight = 120;
      let lastColumn = 0;
      let contentBottom = 0;
      // Posições salvas são absolutas: acompanham o deslocamento da fase desde o último desenho
      const storedPhase = data.positions?.[phaseNode.id];
      const phaseShift = storedPhase ? laneTop - storedPhase.y : 0;
      if (phaseShift) shifted = true;
      const pathDeliverables = laneDeliverables.length ? laneDeliverables : [null];
      for (const deliverableNode of pathDeliverables) {
        const pathDeliverableId = deliverableNode?.record.id;
        const laneTasks = currentNodes.filter((node) => node.type === "task"
          && node.record.phaseIndex === phaseIndex
          && node.record.pathDeliverableId === pathDeliverableId);
        const incomingCount = new Map(laneTasks.map((node) => [node.id, 0]));
        const outgoing = new Map(laneTasks.map((node) => [node.id, []]));
        const laneEdges = currentEdges.filter((edge) => incomingCount.has(edge.source) && incomingCount.has(edge.target));
        const adjacency = new Map(laneTasks.map((node) => [node.id, []]));
        laneEdges.forEach((edge) => adjacency.get(edge.source).push(edge.target));
        // Arestas que fecham ciclo (ex.: A→B e B→A) são ignoradas no cálculo de colunas
        const state = new Map();
        const backEdges = new Set();
        const visit = (id) => {
          state.set(id, 1);
          for (const target of adjacency.get(id)) {
            if (state.get(target) === 1) backEdges.add(`${id}>${target}`);
            else if (!state.has(target)) visit(target);
          }
          state.set(id, 2);
        };
        laneTasks.forEach((node) => { if (!state.has(node.id)) visit(node.id); });
        for (const edge of laneEdges) {
          if (backEdges.has(`${edge.source}>${edge.target}`) || edge.source === edge.target) continue;
          outgoing.get(edge.source).push(edge.target);
          incomingCount.set(edge.target, incomingCount.get(edge.target) + 1);
        }
        const ranks = new Map(laneTasks.map((node) => [node.id, 0]));
        const queue = laneTasks.filter((node) => incomingCount.get(node.id) === 0).map((node) => node.id);
        while (queue.length) {
          const source = queue.shift();
          for (const target of outgoing.get(source)) {
            ranks.set(target, Math.max(ranks.get(target), ranks.get(source) + 1));
            incomingCount.set(target, incomingCount.get(target) - 1);
            if (incomingCount.get(target) === 0) queue.push(target);
          }
        }
        const highestTaskRank = laneTasks.length ? Math.max(...ranks.values()) : -1;
        // Faixas (linhas) do caminho: workflows aplicados em paralelo ou até o entregável ganham uma faixa
        // própria abaixo; atividades e workflows em sequência seguem na faixa do card de que dependem
        const predecessors = new Map(laneTasks.map((node) => [node.id, []]));
        for (const [source, targets] of outgoing) targets.forEach((target) => predecessors.get(target)?.push(source));
        const ordered = [...laneTasks].sort((first, second) => (ranks.get(first.id) || 0) - (ranks.get(second.id) || 0) || currentNodes.indexOf(first) - currentNodes.indexOf(second));
        const tracks = new Map();
        const groupTracks = new Map();
        let trackCount = 0;
        for (const node of ordered) {
          const group = node.record.layoutGroup;
          let track = group ? groupTracks.get(group) : undefined;
          if (track === undefined) {
            const predecessorTracks = predecessors.get(node.id).map((id) => tracks.get(id)).filter((value) => value !== undefined);
            track = group && node.record.layoutIsolated && trackCount > 0 ? trackCount : predecessorTracks.length ? Math.min(...predecessorTracks) : 0;
            if (group) groupTracks.set(group, track);
          }
          tracks.set(node.id, track);
          trackCount = Math.max(trackCount, track + 1);
        }
        // Linha de cada atividade na faixa: segue a linha da atividade anterior (a mais alta, se houver várias);
        // se estiver ocupada nessa coluna, desce para a próxima linha livre
        const rows = new Map();
        const occupied = new Set();
        const preferredRow = (node) => {
          const predecessorRows = predecessors.get(node.id).filter((id) => tracks.get(id) === tracks.get(node.id) && rows.has(id)).map((id) => rows.get(id));
          return predecessorRows.length ? Math.min(...predecessorRows) : 0;
        };
        const rankValues = [...new Set(ordered.map((node) => ranks.get(node.id) || 0))].sort((first, second) => first - second);
        for (const rank of rankValues) {
          const rankNodes = ordered.filter((node) => (ranks.get(node.id) || 0) === rank)
            .map((node, index) => ({ node, index, preferred: preferredRow(node) }))
            .sort((first, second) => first.preferred - second.preferred || first.index - second.index);
          for (const { node, preferred } of rankNodes) {
            const track = tracks.get(node.id);
            let row = preferred;
            while (occupied.has(`${track}:${rank}:${row}`)) row += 1;
            occupied.add(`${track}:${rank}:${row}`);
            rows.set(node.id, row);
          }
        }
        const trackRows = Array.from({ length: Math.max(1, trackCount) }, (_, track) => Math.max(1, ...ordered.filter((node) => tracks.get(node.id) === track).map((node) => rows.get(node.id) + 1)));
        const trackTops = trackRows.map((_, track) => trackRows.slice(0, track).reduce((total, rows) => total + rows * (NODE_HEIGHT + 35), 0));
        const pathRows = trackRows.reduce((total, rows) => total + rows, 0);
        const pathHeight = Math.max(NODE_HEIGHT + 34, pathRows * (NODE_HEIGHT + 35) + 12);
        const placeNode = (node, rank, top) => {
          lastColumn = Math.max(lastColumn, rank);
          const fallback = { x: laneStartX + 16 + Math.max(0, rank) * (NODE_WIDTH + 90), y: pathTop + top };
          const stored = data.positions?.[node.id];
          positions[node.id] = stored ? { ...stored, y: stored.y + phaseShift } : fallback;
          contentBottom = Math.max(contentBottom, positions[node.id].y + NODE_HEIGHT);
        };
        for (const node of ordered) placeNode(node, ranks.get(node.id) || 0, trackTops[tracks.get(node.id)] + rows.get(node.id) * (NODE_HEIGHT + 35));
        if (deliverableNode) placeNode(deliverableNode, highestTaskRank + 1, 0);
        pathTop += pathHeight + 10;
        laneHeight += pathHeight + 10;
      }
      const bandHeight = Math.max(150, laneHeight + 12, contentBottom + 40 - laneTop);
      phaseNode.record.bandWidth = Math.max(bandWidth, 40 + lastColumn * (NODE_WIDTH + 90) + NODE_WIDTH + 80);
      phaseNode.record.bandHeight = bandHeight;
      positions[phaseNode.id] = { x: laneStartX - 24, y: laneTop };
      laneTop += bandHeight + 20;
    }
    if (projectNode) {
      const laneSetHeight = phaseNodes.length ? laneTop - 20 : visibleCanvas.clientHeight;
      const storedRoot = data.freeLayout ? data.positions?.[projectNode.id] : null;
      // Sem faixas de fase (layout livre, ex.: workflow) o bloco de origem também guarda a posição
      positions[projectNode.id] = storedRoot || { x: 40, y: Math.max(40, (laneSetHeight - NODE_HEIGHT) / 2) };
    }
    const automaticPositions = buildLayout(currentNodes.filter((node) => node.type !== "phase"), currentEdges.filter((edge) => edge.relation !== "phase-deliverable"));
    for (const node of currentNodes) {
      if (positions[node.id]) continue;
      // Fora das faixas de fase (ex.: workflow) a posição salva é usada diretamente
      positions[node.id] = data.positions?.[node.id] || automaticPositions[node.id] || { x: 40, y: 40 };
    }
    for (const node of currentNodes) addGraphNode(node, positions[node.id]);
    const projectTaskEdges = currentEdges.filter((edge) => edge.source === projectNode?.id && edge.target.startsWith("task:") && positions[edge.target]);
    const projectRight = projectNode && positions[projectNode.id] ? positions[projectNode.id].x + NODE_WIDTH : 0;
    const firstTaskLeft = Math.min(...projectTaskEdges.map((edge) => positions[edge.target].x));
    const projectTrunkX = projectTaskEdges.length
      ? Math.max(projectRight + 16, Math.min(projectRight + 38, firstTaskLeft - 32))
      : null;
    for (const edge of currentEdges) {
      if (!currentNodes.some((node) => node.id === edge.source) || !currentNodes.some((node) => node.id === edge.target)) continue;
      const isProjectTaskEdge = edge.source === projectNode?.id && edge.target.startsWith("task:") && projectTrunkX !== null;
      const vertices = isProjectTaskEdge ? [
        { x: projectTrunkX, y: positions[edge.source].y + NODE_HEIGHT / 2 },
        { x: projectTrunkX, y: positions[edge.target].y + NODE_HEIGHT / 2 },
        { x: positions[edge.target].x - 24, y: positions[edge.target].y + NODE_HEIGHT / 2 },
      ] : edge.manual && edge.vertices?.length ? edge.vertices : undefined;
      graph.addEdge({
        zIndex: 1,
        source: { cell: edge.source, port: "out" },
        target: { cell: edge.target, port: "in" },
        vertices,
        router: vertices ? MANUAL_ROUTER : AUTO_ROUTER,
        connector: { name: "rounded", args: { radius: 8 } },
        attrs: { line: edgeLine(edge.blocking !== false), wrap: { strokeWidth: 16 } },
        data: { blocking: edge.blocking, userCreated: edge.userCreated === true, relation: edge.relation, originalSource: edge.originalSource, originalTarget: edge.originalTarget, manual: Boolean(vertices) && !isProjectTaskEdge },
      });
    }
    rerouteAll();
    isDrawing = false;
    if (shifted) persistPositions();
    if (!hasInitializedView && currentNodes.length) {
      graph.zoomToFit({ padding: 40, maxScale: 0.85 });
      graph.centerContent();
      hasInitializedView = true;
    }
  }

  corridorRouters.set(graph, (edge) => dedupePoints(offsetRoute(edge, baseRoute(edge))));

  // O X6 traz a linha para frente durante o arrasto; mantém sempre abaixo dos cards.
  graph.on("edge:change:zIndex", ({ edge, current }) => {
    if (current !== 1) edge.setZIndex(1);
  });

  graph.on("edge:connected", ({ edge }) => {
    const source = edge.getSourceCellId();
    const target = edge.getTargetCellId();
    edge.setSource({ cell: source });
    edge.setTarget({ cell: target });
    edge.setZIndex(1);
    const blocking = source?.startsWith("task:") && target?.startsWith("task:");
    const sourceNode = currentNodes.find((node) => node.id === source);
    const targetNode = currentNodes.find((node) => node.id === target);
    edge.setData({
      blocking: Boolean(blocking),
      userCreated: true,
      ...(source?.startsWith("task:") && target?.startsWith("deliverable:") ? { relation: "task-deliverable" } : {}),
      originalSource: sourceNode?.type === "task" ? `task:${sourceNode.record.recordId || sourceNode.record.id}` : source,
      originalTarget: targetNode?.type === "task" ? `task:${targetNode.record.recordId || targetNode.record.id}` : target,
    });
    edge.attr("line", edgeLine(Boolean(blocking)));
    edge.setLabels([]);
    edge.prop("router", AUTO_ROUTER);
    rerouteAll();
    persistEdges();
  });

  // node:mousedown é emitido antes do X6 decidir se o card pode ser arrastado
  graph.on("node:mousedown", ({ e }) => {
    handleDragActive = Boolean(e.target?.closest?.(".flow-handle"));
  });
  graph.on("node:mouseup", () => { handleDragActive = false; });
  document.addEventListener("mouseup", () => { handleDragActive = false; });

  graph.on("view:render", ({ view }) => {
    if (view.isNodeView()) view.hideTools();
  });
  graph.on("node:contextmenu", ({ e, node }) => openStatusMenu(node, e));
  graph.on("node:phasecomplete", ({ node }) => {
    const data = node.getData();
    callbacks.onPhaseComplete(data.projectId, data.phaseName);
  });
  // Destaca as setas que chegam ao card selecionado e as que saem dele (null limpa o destaque)
  function highlightNodeEdges(node) {
    for (const edge of graph.getEdges()) {
      const blocking = edge.getData()?.blocking !== false;
      const linked = Boolean(node) && (edge.getSourceCellId() === node.id || edge.getTargetCellId() === node.id);
      edge.attr("line", linked ? highlightedEdgeLine(blocking) : edgeLine(blocking));
      // Setas destacadas passam à frente das demais
      const view = graph.findView(edge);
      if (linked && view?.container?.parentNode) view.container.parentNode.appendChild(view.container);
    }
  }

  graph.on("node:click", ({ e, node }) => {
    closeStatusMenu();
    if (node.getData()?.type === "phase") return;
    for (const cell of graph.getNodes()) {
      if (cell.getData()?.type === "phase") continue;
      graph.findView(cell)?.hideTools();
      cell.attr("body/stroke", cell.getData()?.type === "deliverable" ? "#3e737d" : "#6e8881");
      cell.attr("body/strokeWidth", 1.4);
    }
    // O destaque do workflow aplicado só aparece ao clicar no ícone ⇄ do card
    const onBadge = Boolean(e?.target?.closest?.(".flow-workflow-badge"));
    const group = onBadge && node.getData()?.type === "task" ? callbacks.getTaskGroup?.(node.getData().recordId) : null;
    if (group) {
      const ids = new Set(group.recordIds);
      for (const cell of graph.getNodes()) {
        if (cell.getData()?.type !== "task" || !ids.has(cell.getData().recordId)) continue;
        cell.attr("body/stroke", "#17677a");
        cell.attr("body/strokeWidth", 2.4);
      }
      groupLabel.textContent = group.label;
      groupLabel.classList.remove("hidden");
    } else hideGroupLabel();
    node.attr("body/stroke", "#2784f5");
    node.attr("body/strokeWidth", 2);
    highlightNodeEdges(node);
    graph.findView(node)?.showTools();
  });
  graph.on("blank:click", () => {
    closeStatusMenu();
    hideGroupLabel();
    highlightNodeEdges(null);
    for (const cell of graph.getNodes()) {
      if (cell.getData()?.type === "phase") continue;
      graph.findView(cell)?.hideTools();
      cell.attr("body/stroke", cell.getData()?.type === "deliverable" ? "#3e737d" : "#6e8881");
      cell.attr("body/strokeWidth", 1.4);
    }
  });

  // Menu de contexto da linha: excluir (entre atividades) e criar ponto de quebra
  graph.on("edge:contextmenu", ({ edge, e }) => {
    e.preventDefault();
    e.stopPropagation();
    const fromProject = edge.getSourceCellId()?.startsWith("project:");
    const betweenTasks = edge.getSourceCellId()?.startsWith("task:") && (edge.getTargetCellId()?.startsWith("task:") || edge.getTargetCellId()?.startsWith("deliverable:"));
    const point = graph.clientToLocal(e.clientX, e.clientY);
    const actions = [];
    const nearestIndex = edge.getVertices().findIndex((vertex) => Math.hypot(vertex.x - point.x, vertex.y - point.y) <= 14);
    if (nearestIndex >= 0) actions.push(["Remover ponto de quebra", () => edge.removeVertexAt(nearestIndex)]);
    else if (!fromProject) actions.push(["Criar ponto de quebra", () => edge.appendVertex({ x: Math.round(point.x), y: Math.round(point.y) })]);
    if (!fromProject && edge.getVertices().length) actions.push(["Restaurar trajeto automático", () => resetEdgeToAuto(edge)]);
    if (betweenTasks) actions.push(["Excluir linha", () => graph.removeCell(edge)]);
    if (!actions.length) return;
    statusMenu.replaceChildren(...actions.map(([label, run]) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "flow-status-option";
      option.textContent = label;
      option.addEventListener("click", () => { closeStatusMenu(); run(); });
      return option;
    }));
    const bounds = container.parentElement.getBoundingClientRect();
    statusMenu.style.left = `${Math.max(8, Math.min(e.clientX - bounds.left, bounds.width - 190))}px`;
    statusMenu.style.top = `${Math.max(8, Math.min(e.clientY - bounds.top, bounds.height - 90))}px`;
    statusMenu.classList.remove("hidden");
    statusMenu.querySelector("button")?.focus();
  });
  graph.on("edge:mouseenter", ({ edge }) => {
    if (!edge.getSourceCellId()?.startsWith("project:") && !edge.hasTool("vertices")) edge.addTools({ name: "vertices", args: { addable: false, removable: false, stopPropagation: true } });
  });
  graph.on("edge:mouseleave", ({ edge }) => edge.removeTool("vertices"));
  graph.on("edge:change:vertices", ({ edge }) => {
    if (isDrawing || programmaticVertices) return;
    syncEdgeRouting(edge);
    persistEdges();
  });
  graph.on("node:moved", () => { if (!isDrawing) rerouteAll(); });
  graph.on("node:change:position", () => routeCache.clear());

  graph.on("edge:click", ({ edge }) => {
    closeStatusMenu();
    toggleEdgeBlocking(edge);
  });
  function toggleEdgeBlocking(edge) {
    if (!graph.getCellById(edge.id)) return;
    if (!edge.getSourceCellId()?.startsWith("task:") || !edge.getTargetCellId()?.startsWith("task:")) return;
    const blocking = edge.getData()?.blocking !== false;
    const data = edge.getData() || {};
    const source = data.originalSource || edge.getSourceCellId();
    const target = data.originalTarget || edge.getTargetCellId();
    for (const visualEdge of graph.getEdges()) {
      const visualData = visualEdge.getData() || {};
      if ((visualData.originalSource || visualEdge.getSourceCellId()) !== source || (visualData.originalTarget || visualEdge.getTargetCellId()) !== target) continue;
      visualEdge.setData({ ...visualData, blocking: !blocking, userCreated: true });
      visualEdge.attr("line", edgeLine(!blocking));
      visualEdge.setLabels([]);
    }
    persistEdges();
  }

  graph.on("edge:removed", ({ edge }) => {
    if (isDrawing || removingEquivalentEdges) return;
    const data = edge.getData() || {};
    const source = data.originalSource || edge.getSourceCellId();
    const target = data.originalTarget || edge.getTargetCellId();
    removingEquivalentEdges = true;
    for (const other of graph.getEdges()) {
      const otherData = other.getData() || {};
      if ((otherData.originalSource || other.getSourceCellId()) === source && (otherData.originalTarget || other.getTargetCellId()) === target) graph.removeCell(other);
    }
    removingEquivalentEdges = false;
    persistEdges();
  });
  graph.on("node:change:position", persistPositions);
  graph.on("node:dblclick", ({ node }) => {
    const data = node.getData();
    if (data.type === "task") callbacks.onTaskEdit(data.recordId);
    if (data.type === "deliverable") callbacks.onDeliverableEdit(data.recordId);
    if (data.type === "project") callbacks.onProjectEdit?.(data.recordId);
  });

  const observer = new ResizeObserver(() => graph.resize(container.parentElement.clientWidth, container.parentElement.clientHeight));
  observer.observe(container.parentElement);

  return {
    draw,
    getPositions() {
      return Object.fromEntries(graph.getNodes().map((node) => [node.id, node.getPosition()]));
    },
    autoLayout(onlyDeliverableIds = null, fitView = true) {
      if (currentNodes.some((node) => node.type === "phase")) {
        const manualSnapshot = snapshotManualEdges();
        currentEdges = currentEdges.map(({ vertices, manual, ...edge }) => edge);
        const positions = onlyDeliverableIds?.length ? this.getPositions() : {};
        if (onlyDeliverableIds?.length) {
          const targets = new Set(onlyDeliverableIds);
          for (const node of currentNodes) {
            if (node.type === "deliverable" && targets.has(node.record.id)) delete positions[node.id];
            if (node.type === "task" && targets.has(node.record.pathDeliverableId)) delete positions[node.id];
          }
        }
        draw({ nodes: currentNodes, edges: currentEdges, positions });
        restoreManualEdges(manualSnapshot);
        persistEdges();
        if (fitView) fitToContent();
        persistPositions();
        return;
      }
      const nodes = graph.getNodes().map((node) => ({ node, position: node.getPosition() }));
      if (!nodes.length) return;
      const columnWidth = NODE_WIDTH + 90;
      const rowHeight = NODE_HEIGHT + 35;
      const nodeById = new Map(nodes.map((item) => [item.node.id, item]));
      const incomingCount = new Map(nodes.map(({ node }) => [node.id, 0]));
      const outgoing = new Map(nodes.map(({ node }) => [node.id, []]));
      for (const edge of currentEdges) {
        if (!nodeById.has(edge.source) || !nodeById.has(edge.target) || edge.source === edge.target) continue;
        outgoing.get(edge.source).push(edge.target);
        incomingCount.set(edge.target, incomingCount.get(edge.target) + 1);
      }
      const hasProject = nodes.some(({ node }) => node.getData()?.type === "project");
      const ranks = new Map(nodes.map(({ node }) => {
        const type = node.getData()?.type;
        return [node.id, type === "project" ? 0 : type === "task" && hasProject ? 1 : 0];
      }));
      const ready = nodes.filter(({ node }) => incomingCount.get(node.id) === 0).map(({ node }) => node.id);
      let visited = 0;
      while (ready.length) {
        const source = ready.shift();
        visited += 1;
        for (const target of outgoing.get(source)) {
          ranks.set(target, Math.max(ranks.get(target), ranks.get(source) + 1));
          incomingCount.set(target, incomingCount.get(target) - 1);
          if (incomingCount.get(target) === 0) ready.push(target);
        }
      }
      if (visited !== nodes.length) {
        for (const { node, position } of nodes) ranks.set(node.id, Math.max(ranks.get(node.id), Math.round(position.x / columnWidth)));
      }
      const taskRanks = nodes.filter(({ node }) => node.getData()?.type === "task").map(({ node }) => ranks.get(node.id));
      const deliverableRank = taskRanks.length ? Math.max(...taskRanks) + 1 : (hasProject ? 1 : 0);
      for (const { node } of nodes) {
        if (node.getData()?.type === "deliverable") ranks.set(node.id, Math.max(ranks.get(node.id), deliverableRank));
      }
      const columns = new Map();
      for (const item of nodes) {
        item.column = ranks.get(item.node.id);
        if (!columns.has(item.column)) columns.set(item.column, []);
        columns.get(item.column).push(item);
      }
      const manualSnapshot = snapshotManualEdges();
      isOrganizing = true;
      for (const [column, items] of columns) {
        items.sort((first, second) => first.position.y - second.position.y || first.position.x - second.position.x);
        items.forEach(({ node }, row) => node.position(40 + column * columnWidth, 40 + row * rowHeight));
      }
      isOrganizing = false;
      restoreManualEdges(manualSnapshot);
      persistEdges();
      persistPositions();
      if (fitView) fitToContent();
    },
    resetView() {
      fitToContent();
    },
  };
}
