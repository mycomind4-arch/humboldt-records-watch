import { canonicalizeApn } from "./apn.js";

export interface LineageSourceRow {
  rowIndex: number;
  currentApn: unknown;
  rawOldApn: unknown;
}

export interface LineageAssertion {
  rowIndex: number;
  oldApn: string;
  currentApn: string;
  rawOldApn: string;
  confidenceMethod: "source_declared";
}

export type LineageConflictKind =
  | "self_link"
  | "cycle"
  | "old_to_multiple_current"
  | "current_from_multiple_old"
  | "malformed_lineage";

export interface LineageConflict {
  kind: LineageConflictKind;
  apns: string[];
  rowIndexes: number[];
  evidence: Record<string, unknown>;
}

export interface LineageBuildResult {
  assertions: LineageAssertion[];
  conflicts: LineageConflict[];
}

function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

function sortedIndexes(values: Iterable<number>): number[] {
  return [...new Set(values)].sort((left, right) => left - right);
}

function conflictSort(left: LineageConflict, right: LineageConflict): number {
  return (
    left.kind.localeCompare(right.kind) ||
    left.apns.join("|").localeCompare(right.apns.join("|")) ||
    left.rowIndexes.join("|").localeCompare(right.rowIndexes.join("|"))
  );
}

export function buildLineageAssertions(
  rows: readonly LineageSourceRow[],
): LineageBuildResult {
  const assertions: LineageAssertion[] = [];
  const conflicts: LineageConflict[] = [];

  for (const row of [...rows].sort((left, right) => left.rowIndex - right.rowIndex)) {
    if (!Number.isSafeInteger(row.rowIndex) || row.rowIndex < 1) {
      throw new Error("lineage rowIndex must be a positive safe integer");
    }
    if (
      row.rawOldApn === null ||
      row.rawOldApn === undefined ||
      (typeof row.rawOldApn === "string" && !row.rawOldApn.trim())
    ) {
      continue;
    }

    let currentApn: string | null = null;
    let oldApn: string | null = null;
    try {
      currentApn = canonicalizeApn(row.currentApn).canonical;
      oldApn = canonicalizeApn(row.rawOldApn).canonical;
    } catch (error) {
      if (typeof row.currentApn === "string") {
        try {
          currentApn = canonicalizeApn(row.currentApn).canonical;
        } catch {
          currentApn = null;
        }
      }
      conflicts.push({
        kind: "malformed_lineage",
        apns: currentApn ? [currentApn] : [],
        rowIndexes: [row.rowIndex],
        evidence: {
          currentApn: row.currentApn,
          rawOldApn: row.rawOldApn,
          reason: error instanceof Error ? error.message : String(error),
        },
      });
      continue;
    }

    if (oldApn === currentApn) {
      conflicts.push({
        kind: "self_link",
        apns: [currentApn],
        rowIndexes: [row.rowIndex],
        evidence: {
          currentApn,
          oldApn,
          rawOldApn:
            typeof row.rawOldApn === "string"
              ? row.rawOldApn.trim()
              : String(row.rawOldApn),
        },
      });
      continue;
    }

    assertions.push({
      rowIndex: row.rowIndex,
      oldApn,
      currentApn,
      rawOldApn:
        typeof row.rawOldApn === "string"
          ? row.rawOldApn.trim()
          : String(row.rawOldApn),
      confidenceMethod: "source_declared",
    });
  }

  return {
    assertions: assertions.sort(
      (left, right) =>
        left.oldApn.localeCompare(right.oldApn) ||
        left.currentApn.localeCompare(right.currentApn) ||
        left.rowIndex - right.rowIndex,
    ),
    conflicts: conflicts.sort(conflictSort),
  };
}

interface EdgeGroup {
  oldApn: string;
  currentApn: string;
  rowIndexes: number[];
}

function uniqueEdges(assertions: readonly LineageAssertion[]): EdgeGroup[] {
  const byEdge = new Map<string, EdgeGroup>();
  for (const assertion of assertions) {
    const key = `${assertion.oldApn}->${assertion.currentApn}`;
    const existing = byEdge.get(key);
    if (existing) {
      existing.rowIndexes.push(assertion.rowIndex);
    } else {
      byEdge.set(key, {
        oldApn: assertion.oldApn,
        currentApn: assertion.currentApn,
        rowIndexes: [assertion.rowIndex],
      });
    }
  }
  return [...byEdge.values()]
    .map((edge) => ({ ...edge, rowIndexes: sortedIndexes(edge.rowIndexes) }))
    .sort(
      (left, right) =>
        left.oldApn.localeCompare(right.oldApn) ||
        left.currentApn.localeCompare(right.currentApn),
    );
}

interface Graph {
  nodes: string[];
  forward: Map<string, string[]>;
  reverse: Map<string, string[]>;
}

function buildGraph(edges: readonly EdgeGroup[]): Graph {
  const nodes = sortedUnique(
    edges.flatMap((edge) => [edge.oldApn, edge.currentApn]),
  );
  const forwardSets = new Map<string, Set<string>>();
  const reverseSets = new Map<string, Set<string>>();
  for (const node of nodes) {
    forwardSets.set(node, new Set());
    reverseSets.set(node, new Set());
  }
  for (const edge of edges) {
    forwardSets.get(edge.oldApn)!.add(edge.currentApn);
    reverseSets.get(edge.currentApn)!.add(edge.oldApn);
  }
  const forward = new Map<string, string[]>();
  const reverse = new Map<string, string[]>();
  for (const node of nodes) {
    forward.set(node, sortedUnique(forwardSets.get(node) ?? []));
    reverse.set(node, sortedUnique(reverseSets.get(node) ?? []));
  }
  return { nodes, forward, reverse };
}

interface TraversalFrame {
  node: string;
  nextNeighbor: number;
}

function iterativeFinishOrder(graph: Graph): string[] {
  const visited = new Set<string>();
  const finished: string[] = [];

  for (const start of graph.nodes) {
    if (visited.has(start)) continue;
    visited.add(start);
    const stack: TraversalFrame[] = [{ node: start, nextNeighbor: 0 }];

    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      const neighbors = graph.forward.get(frame.node) ?? [];
      const neighbor = neighbors[frame.nextNeighbor];
      if (neighbor !== undefined) {
        frame.nextNeighbor += 1;
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          stack.push({ node: neighbor, nextNeighbor: 0 });
        }
        continue;
      }
      finished.push(frame.node);
      stack.pop();
    }
  }

  return finished;
}

function stronglyConnectedComponents(edges: readonly EdgeGroup[]): string[][] {
  const graph = buildGraph(edges);
  const finishOrder = iterativeFinishOrder(graph);
  const visited = new Set<string>();
  const components: string[][] = [];

  for (let index = finishOrder.length - 1; index >= 0; index -= 1) {
    const start = finishOrder[index]!;
    if (visited.has(start)) continue;
    const component: string[] = [];
    const stack = [start];
    visited.add(start);

    while (stack.length > 0) {
      const node = stack.pop()!;
      component.push(node);
      const neighbors = graph.reverse.get(node) ?? [];
      for (let neighborIndex = neighbors.length - 1; neighborIndex >= 0; neighborIndex -= 1) {
        const neighbor = neighbors[neighborIndex]!;
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        stack.push(neighbor);
      }
    }

    components.push(component.sort((left, right) => left.localeCompare(right)));
  }

  return components.sort((left, right) => left.join("|").localeCompare(right.join("|")));
}

export function detectLineageConflicts(
  assertions: readonly LineageAssertion[],
): LineageConflict[] {
  const edges = uniqueEdges(assertions);
  const conflicts: LineageConflict[] = [];

  for (const edge of edges) {
    if (edge.oldApn === edge.currentApn) {
      conflicts.push({
        kind: "self_link",
        apns: [edge.oldApn],
        rowIndexes: edge.rowIndexes,
        evidence: { oldApn: edge.oldApn, currentApn: edge.currentApn },
      });
    }
  }

  const byOld = new Map<string, EdgeGroup[]>();
  const byCurrent = new Map<string, EdgeGroup[]>();
  for (const edge of edges) {
    const oldEdges = byOld.get(edge.oldApn) ?? [];
    oldEdges.push(edge);
    byOld.set(edge.oldApn, oldEdges);
    const currentEdges = byCurrent.get(edge.currentApn) ?? [];
    currentEdges.push(edge);
    byCurrent.set(edge.currentApn, currentEdges);
  }

  for (const [oldApn, oldEdges] of [...byOld.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    const currentApns = sortedUnique(oldEdges.map((edge) => edge.currentApn));
    if (currentApns.length <= 1) continue;
    conflicts.push({
      kind: "old_to_multiple_current",
      apns: sortedUnique([oldApn, ...currentApns]),
      rowIndexes: sortedIndexes(oldEdges.flatMap((edge) => edge.rowIndexes)),
      evidence: { oldApn, currentApns },
    });
  }

  for (const [currentApn, currentEdges] of [...byCurrent.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    const oldApns = sortedUnique(currentEdges.map((edge) => edge.oldApn));
    if (oldApns.length <= 1) continue;
    conflicts.push({
      kind: "current_from_multiple_old",
      apns: sortedUnique([...oldApns, currentApn]),
      rowIndexes: sortedIndexes(currentEdges.flatMap((edge) => edge.rowIndexes)),
      evidence: { currentApn, oldApns },
    });
  }

  for (const component of stronglyConnectedComponents(edges)) {
    if (component.length <= 1) continue;
    const memberSet = new Set(component);
    const componentEdges = edges.filter(
      (edge) => memberSet.has(edge.oldApn) && memberSet.has(edge.currentApn),
    );
    conflicts.push({
      kind: "cycle",
      apns: component,
      rowIndexes: sortedIndexes(componentEdges.flatMap((edge) => edge.rowIndexes)),
      evidence: { cycleApns: component },
    });
  }

  return conflicts.sort(conflictSort);
}
