/**
 * 接缝返修求解器
 *
 * - tileSegment：在给定连续针位区间内，按原列顺序重新配成合规缝组（动态规划）。
 * - planRepair：找拆组数最少的连续接缝段；段外原缝照旧且合规，段内只用拆开的针重缝。
 *
 * 织手录入的原缝法（kinds）在整个过程中只读，不会被改写。
 */

import {
  Edge,
  GroupKind,
  IssueReason,
  NeedleGroup,
  ParsedSeam,
  SeamCheck,
  checkSeam,
  groupIssues,
  lengthFeasible,
  parseSeam,
} from './model';

/** 段内重缝的一组配法（区间内的局部序号，调用方负责加偏移） */
export interface TileGroup {
  kind: GroupKind;
  /** 段内第几个缝组（也等于短边局部针位序号） */
  shortOffset: number;
  longStartOffset: number;
  longEndOffset: number;
}

export interface TileResult {
  feasible: boolean;
  groups: TileGroup[];
}

/**
 * 区间 [longFrom, longTo]（含端点）的长边针与 [shortFrom, shortTo] 的短边针，
 * 按原列顺序重缝。短边区间长度必须等于缝组数。
 *
 * DP：状态 (i, j) = 已消耗 j 根长边针、i 根短边针。
 * 单针组优先（同为可行时结果确定）。
 */
export function tileSegment(
  long: Edge,
  short: Edge,
  longFrom: number,
  longTo: number,
  shortFrom: number,
  shortTo: number,
): TileResult {
  const longLen = longTo - longFrom + 1;
  const shortLen = shortTo - shortFrom + 1;
  if (
    longFrom < 0 ||
    shortFrom < 0 ||
    longTo >= long.length ||
    shortTo >= short.length ||
    longLen < 1 ||
    shortLen < 1 ||
    !lengthFeasible(longLen, shortLen)
  ) {
    return { feasible: false, groups: [] };
  }

  // back[i][j]：到达 (i,j) 时最后一组的针数；null 表示不可达
  const back: (GroupKind | null)[][] = Array.from({ length: shortLen + 1 }, () =>
    Array<GroupKind | null>(longLen + 1).fill(null),
  );
  const reachable = Array.from({ length: shortLen + 1 }, () =>
    Array<boolean>(longLen + 1).fill(false),
  );
  reachable[0][0] = true;

  for (let i = 0; i < shortLen; i++) {
    for (let j = 0; j <= longLen; j++) {
      if (!reachable[i][j]) continue;
      const longIdx = longFrom + j;
      const shortIdx = shortFrom + i;

      // 单针组：长边 1 针 + 短边 1 针，同色即可，实挂不限制
      if (j + 1 <= longLen && long[longIdx].color === short[shortIdx].color) {
        if (!reachable[i + 1][j + 1]) {
          reachable[i + 1][j + 1] = true;
          back[i + 1][j + 1] = 1;
        }
      }

      // 并针组：长边相邻 2 针 + 短边 1 针，三针同色且都没有实挂
      if (j + 2 <= longLen) {
        const nextLong = long[longIdx + 1];
        const allSameColor =
          long[longIdx].color === short[shortIdx].color &&
          nextLong.color === short[shortIdx].color;
        const noneHung =
          !long[longIdx].hung && !nextLong.hung && !short[shortIdx].hung;
        if (allSameColor && noneHung && !reachable[i + 1][j + 2]) {
          reachable[i + 1][j + 2] = true;
          back[i + 1][j + 2] = 2;
        }
      }
    }
  }

  if (!reachable[shortLen][longLen]) return { feasible: false, groups: [] };

  const groups: TileGroup[] = [];
  let i = shortLen;
  let j = longLen;
  while (i > 0) {
    const kind = back[i][j];
    if (kind === null) return { feasible: false, groups: [] };
    groups.unshift({
      kind,
      shortOffset: i - 1,
      longStartOffset: j - kind,
      longEndOffset: j - 1,
    });
    i -= 1;
    j -= kind;
  }
  return { feasible: true, groups };
}

/** 返修方案中一组重缝配法（已换算为全局针位序号） */
export interface RepairGroup extends NeedleGroup {}

export type RepairStatus = 'compliant' | 'incomplete' | 'repairable' | 'nosolution';

export interface RepairPlan {
  status: RepairStatus;
  /** 原缝核对结果 */
  check: SeamCheck;
  /** 拆掉的缝组区间（组序号，含端点）；无解/合规/未填满时为 null */
  groupFrom: number | null;
  groupTo: number | null;
  /** 两边拆缝起止针位（1 起展示前的 0 起序号） */
  longFrom: number | null;
  longTo: number | null;
  shortFrom: number | null;
  shortTo: number | null;
  removedGroups: number;
  /** 段内重缝配法（全局针位序号） */
  rework: RepairGroup[];
  reason: string | null;
}

/**
 * 最小拆段返修：
 * 1. 原缝未填满 -> incomplete（无法核对、不给方案）；
 * 2. 原缝合规 -> compliant，提示无需拆；
 * 3. 否则按（拆组数、起点、终点）字典序枚举覆盖全部问题组的连续缝组段，
 *    段内重缝成功即返回（因此拆组数最少）；
 * 4. 整条重缝仍失败 -> nosolution，调用方撤下旧方案。
 */
export function planRepair(long: Edge, short: Edge, kinds: GroupKind[]): RepairPlan {
  const parsed: ParsedSeam = parseSeam(kinds, long.length, short.length);
  const check = checkSeam(long, short, parsed);

  if (!check.complete) {
    return noPlan(check, 'incomplete', '原缝法尚未填满两排针位，请先补全登记的缝法。');
  }
  if (check.valid) {
    return {
      status: 'compliant',
      check,
      groupFrom: null,
      groupTo: null,
      longFrom: null,
      longTo: null,
      shortFrom: null,
      shortTo: null,
      removedGroups: 0,
      rework: [],
      reason: null,
    };
  }

  const total = parsed.groups.length;
  const firstBad = check.badGroupIndexes[0];
  const lastBad = check.badGroupIndexes[check.badGroupIndexes.length - 1];

  // 拆组数从 1 到 total，起点从 0 起；保证窗口覆盖 [firstBad, lastBad]
  for (let width = 1; width <= total; width++) {
    const minStart = Math.max(0, lastBad - width + 1);
    const maxStart = Math.min(firstBad, total - width);
    for (let ga = minStart; ga <= maxStart; ga++) {
      const gb = ga + width - 1;
      const longFrom = parsed.groups[ga].longStart;
      const longTo = parsed.groups[gb].longEnd;
      const shortFrom = parsed.groups[ga].short;
      const shortTo = parsed.groups[gb].short;

      const tile = tileSegment(long, short, longFrom, longTo, shortFrom, shortTo);
      if (!tile.feasible) continue;

      const rework: RepairGroup[] = tile.groups.map((g) => ({
        kind: g.kind,
        short: shortFrom + g.shortOffset,
        longStart: longFrom + g.longStartOffset,
        longEnd: longFrom + g.longEndOffset,
      }));

      return {
        status: 'repairable',
        check,
        groupFrom: ga,
        groupTo: gb,
        longFrom,
        longTo,
        shortFrom,
        shortTo,
        removedGroups: width,
        rework,
        reason: null,
      };
    }
  }

  return noPlan(
    check,
    'nosolution',
    '整条接缝都无法重新配成合规缝法，已撤下旧返修方案；请更正色格或实挂后再算。',
  );
}

function noPlan(check: SeamCheck, status: RepairStatus, reason: string): RepairPlan {
  return {
    status,
    check,
    groupFrom: null,
    groupTo: null,
    longFrom: null,
    longTo: null,
    shortFrom: null,
    shortTo: null,
    removedGroups: 0,
    rework: [],
    reason,
  };
}

/** 列出每个问题组的人话说明（界面横幅用） */
export function describeIssue(
  long: Edge,
  short: Edge,
  parsed: ParsedSeam,
): { index: number; reasons: IssueReason[]; text: string }[] {
  const check = checkSeam(long, short, parsed);
  return check.issues.map((issue) => {
    const group = parsed.groups[issue.groupIndex];
    const parts: string[] = [];
    if (issue.reasons.includes('color')) parts.push('组内异色');
    if (issue.reasons.includes('hung')) parts.push('并针三针中有实挂（压住挂线）');
    return {
      index: issue.groupIndex,
      reasons: issue.reasons,
      text: `第 ${issue.groupIndex + 1} 组（长边 ${group.longStart + 1}${
        group.kind === 2 ? `–${group.longEnd + 1}` : ''
      } 针、短边 ${group.short + 1} 针）：${parts.join('、')}`,
    };
  });
}

/** 供测试/界面复用：直接核对某一组 */
export { groupIssues };
