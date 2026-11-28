/**
 * 应用状态与派生计算
 *
 * - 色格/实挂更正、针数调整后 derive() 立即重算返修方案。
 * - 织手录入的原缝法（seamKinds）由 append/pop/clearSeam 显式维护，
 *   任何重算都只读取、不覆写它。
 */

import {
  Color,
  Edge,
  GroupKind,
  MAX_NEEDLES,
  checkSeam,
  createEdge,
  edgeFromPattern,
  lengthFeasible,
  parseSeam,
} from './model';
import { RepairPlan, describeIssue, planRepair } from './solver';

export interface AppState {
  longLen: number;
  shortLen: number;
  long: Edge;
  short: Edge;
  /** 织手登记的原缝法：每组用长边 1 针还是 2 针 */
  seamKinds: GroupKind[];
}

const STORAGE_KEY = 'seam-repair-planner:v1';

export function defaultState(): AppState {
  // 默认即一条合规原缝（无需拆）
  const long = edgeFromPattern('AAABBB');
  const short = edgeFromPattern('AABB');
  return {
    longLen: 6,
    shortLen: 4,
    long,
    short,
    seamKinds: [2, 1, 2, 1],
  };
}

/** 演示一：局部返修（并针组压住挂线，拆 2 组即可重缝） */
export function localRepairDemo(): AppState {
  // 原缝 [2,1,2,1]：组 0 占长边 0–1，在第 1 针实挂 -> 并针三针有实挂，违规；
  // 拆组 0–1 后可重缝为 [1,2]（单针优先），段外两组照旧合规。
  const long = edgeFromPattern('AAABBB', [0]);
  const short = edgeFromPattern('AABB');
  return {
    longLen: 6,
    shortLen: 4,
    long,
    short,
    seamKinds: [2, 1, 2, 1],
  };
}

/** 演示二：短边末针为 B 而长边全 A，该针在任何重缝里都无法同色配对，整条无解 */
export function noSolutionDemo(): AppState {
  const state = localRepairDemo();
  state.long = edgeFromPattern('AAAAAA', [0]);
  state.short = edgeFromPattern('AAAB');
  return state;
}

function isValidEdge(edge: unknown): edge is Edge {
  return (
    Array.isArray(edge) &&
    edge.every(
      (n) =>
        n &&
        (n.color === 0 || n.color === 1) &&
        typeof n.hung === 'boolean',
    )
  );
}

export function loadState(): AppState {
  const fallback = defaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as AppState;
    if (
      typeof parsed.longLen !== 'number' ||
      typeof parsed.shortLen !== 'number' ||
      !isValidEdge(parsed.long) ||
      !isValidEdge(parsed.short) ||
      !Array.isArray(parsed.seamKinds) ||
      parsed.seamKinds.some((k) => k !== 1 && k !== 2) ||
      parsed.long.length !== parsed.longLen ||
      parsed.short.length !== parsed.shortLen ||
      parsed.longLen > MAX_NEEDLES ||
      parsed.shortLen > MAX_NEEDLES
    ) {
      return fallback;
    }
    return parsed;
  } catch {
    return fallback;
  }
}

export function saveState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 隐私模式等持久化失败不影响使用
  }
}

/** 调整针数：保留重叠区域；针数关系变化后原缝可能变为未填满，录入照留 */
export function resizeEdges(state: AppState, longLen: number, shortLen: number): void {
  const nextLong = createEdge(Math.max(1, longLen));
  const nextShort = createEdge(Math.max(1, shortLen));
  for (let i = 0; i < Math.min(nextLong.length, state.long.length); i++) {
    nextLong[i] = { ...state.long[i] };
  }
  for (let i = 0; i < Math.min(nextShort.length, state.short.length); i++) {
    nextShort[i] = { ...state.short[i] };
  }
  state.longLen = nextLong.length;
  state.shortLen = nextShort.length;
  state.long = nextLong;
  state.short = nextShort;
}

export function toggleColor(edge: Edge, index: number): void {
  const needle = edge[index];
  needle.color = (1 - needle.color) as Color;
}

export function toggleHung(edge: Edge, index: number): void {
  const needle = edge[index];
  needle.hung = !needle.hung;
}

/** 追加一个缝组；长边针不够时拒绝（原缝录入始终保持针数不超） */
export function appendGroup(state: AppState, kind: GroupKind): boolean {
  const used = state.seamKinds.reduce((sum, k) => sum + k, 0);
  if (
    state.seamKinds.length >= state.shortLen ||
    used + kind > state.longLen
  ) {
    return false;
  }
  state.seamKinds.push(kind);
  return true;
}

/** 撤掉最后录入的一组 */
export function popGroup(state: AppState): void {
  state.seamKinds.pop();
}

/** 清空原缝录入（针位数据保留） */
export function clearSeam(state: AppState): void {
  state.seamKinds = [];
}

export function loadDemo(state: AppState, demo: AppState): void {
  state.longLen = demo.longLen;
  state.shortLen = demo.shortLen;
  state.long = demo.long.map((n) => ({ ...n }));
  state.short = demo.short.map((n) => ({ ...n }));
  state.seamKinds = [...demo.seamKinds];
}

export interface Derived {
  parsed: ReturnType<typeof parseSeam>;
  plan: RepairPlan;
  lengthsOk: boolean;
  issueTexts: { index: number; text: string }[];
}

/** 更正后立即重算；seamKinds 原样传入，不被修改 */
export function derive(state: AppState): Derived {
  const lengthsOk = lengthFeasible(state.longLen, state.shortLen);
  const parsed = parseSeam(state.seamKinds, state.longLen, state.shortLen);

  let plan: RepairPlan;
  if (!lengthsOk) {
    plan = {
      status: 'incomplete',
      check: checkSeam(state.long, state.short, parsed),
      groupFrom: null,
      groupTo: null,
      longFrom: null,
      longTo: null,
      shortFrom: null,
      shortTo: null,
      removedGroups: 0,
      rework: [],
      reason: `针数关系不允许成缝：需满足 短边(${state.shortLen}) ≤ 长边(${state.longLen}) ≤ 2×短边(${2 * state.shortLen})。`,
    };
  } else {
    plan = planRepair(state.long, state.short, state.seamKinds);
  }

  const issueTexts = describeIssue(state.long, state.short, parsed).map((d) => ({
    index: d.index,
    text: d.text,
  }));
  return { parsed, plan, lengthsOk, issueTexts };
}
