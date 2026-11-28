/**
 * 样布接缝返修 —— 纯领域模型
 *
 * 接缝由长边、短边两排针位缝合而成：
 * - 每个缝组短边恰好消耗 1 针；长边消耗 1 针（单针组）或相邻 2 针（并针组）。
 * - 两排针都要被恰好覆盖：若长边 L 针、短边 S 针，则 S ≤ L ≤ 2S。
 * - 合规缝法：组内所有针同色；并针组（三针一组）的三针都不能实挂（压住挂线即违规）。
 *
 * 约定：列（针位序号）从 0 开始计数，界面展示时 +1。
 */

export type Color = 0 | 1;

export interface Needle {
  color: Color;
  /** 是否实挂（背面有挂线） */
  hung: boolean;
}

export type Edge = Needle[];

/** 每组用长边的 1 针还是相邻 2 针 */
export type GroupKind = 1 | 2;

/** 一个缝组对两排针位的占用；单针组 longStart === longEnd */
export interface NeedleGroup {
  kind: GroupKind;
  /** 短边针位序号 */
  short: number;
  /** 长边针位区间（含端点） */
  longStart: number;
  longEnd: number;
}

/** 织手登记的原缝法解析结果 */
export type SeamGroup = NeedleGroup;

export const MAX_NEEDLES = 16;

export function createEdge(n: number, color: Color = 0): Edge {
  return Array.from({ length: n }, () => ({ color, hung: false }));
}

/** 用 "AAB" 这样的字符串造一排针，hungAt 为实挂针位序号 */
export function edgeFromPattern(pattern: string, hungAt: number[] = []): Edge {
  const hung = new Set(hungAt);
  return [...pattern].map((ch, i) => ({
    color: (ch === 'A' ? 0 : 1) as Color,
    hung: hung.has(i),
  }));
}

export interface ParsedSeam {
  groups: SeamGroup[];
  /** 是否两排都恰好填满（组数=短边针数且长边占用=长边针数） */
  complete: boolean;
  longUsed: number;
}

/**
 * 按织手录入的每组长边针数（1/2）解析原缝法。
 * 超长部分（针数关系变化后可能出现）直接截断，complete 置 false。
 */
export function parseSeam(
  kinds: GroupKind[],
  longLen: number,
  shortLen: number,
): ParsedSeam {
  const groups: SeamGroup[] = [];
  let longCursor = 0;
  for (let j = 0; j < kinds.length; j++) {
    const kind = kinds[j];
    if (j >= shortLen || longCursor + kind > longLen) break;
    groups.push({
      kind,
      short: j,
      longStart: longCursor,
      longEnd: longCursor + kind - 1,
    });
    longCursor += kind;
  }
  return {
    groups,
    complete: groups.length === shortLen && longCursor === longLen,
    longUsed: longCursor,
  };
}

export type IssueReason = 'color' | 'hung';

export interface GroupIssue {
  groupIndex: number;
  reasons: IssueReason[];
}

export interface SeamCheck {
  complete: boolean;
  /** complete 且没有任何问题组才算合规 */
  valid: boolean;
  issues: GroupIssue[];
  badGroupIndexes: number[];
}

/** 单个缝组是否合规，返回违规原因列表（空数组即合规） */
export function groupIssues(
  long: Edge,
  short: Edge,
  group: NeedleGroup,
): IssueReason[] {
  const reasons: IssueReason[] = [];
  const shortColor = short[group.short].color;
  const sameColor =
    long[group.longStart].color === shortColor &&
    (group.kind === 1 || long[group.longEnd].color === shortColor);
  if (!sameColor) reasons.push('color');

  if (group.kind === 2) {
    const anyHung =
      long[group.longStart].hung ||
      long[group.longEnd].hung ||
      short[group.short].hung;
    if (anyHung) reasons.push('hung');
  }
  return reasons;
}

/** 核对整条原缝；未填满时不做合规判定 */
export function checkSeam(
  long: Edge,
  short: Edge,
  parsed: ParsedSeam,
): SeamCheck {
  const issues: GroupIssue[] = [];
  if (parsed.complete) {
    parsed.groups.forEach((group, index) => {
      const reasons = groupIssues(long, short, group);
      if (reasons.length) issues.push({ groupIndex: index, reasons });
    });
  }
  return {
    complete: parsed.complete,
    valid: parsed.complete && issues.length === 0,
    issues,
    badGroupIndexes: issues.map((i) => i.groupIndex),
  };
}

/** 针数关系是否允许成缝：短边针数 ≤ 长边针数 ≤ 2 × 短边针数 */
export function lengthFeasible(longLen: number, shortLen: number): boolean {
  return longLen >= shortLen && longLen <= 2 * shortLen;
}
