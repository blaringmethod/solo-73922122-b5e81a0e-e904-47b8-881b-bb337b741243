import { describe, expect, it } from 'vitest';
import {
  edgeFromPattern,
  groupIssues,
  lengthFeasible,
  parseSeam,
  checkSeam,
} from '../src/model';
import { planRepair, tileSegment } from '../src/solver';

function kindsOf(...k: (1 | 2)[]): (1 | 2)[] {
  return [...k];
}

describe('原缝解析', () => {
  it('按每组 1/2 针顺序推出两排针位占用', () => {
    const parsed = parseSeam(kindsOf(2, 1, 2, 1), 6, 4);
    expect(parsed.complete).toBe(true);
    expect(parsed.longUsed).toBe(6);
    expect(parsed.groups.map((g) => [g.longStart, g.longEnd, g.short])).toEqual([
      [0, 1, 0],
      [2, 2, 1],
      [3, 4, 2],
      [5, 5, 3],
    ]);
  });

  it('针数关系变化后录入超长被截断，标记未填满且不报错', () => {
    const parsed = parseSeam(kindsOf(2, 2, 2), 4, 3);
    expect(parsed.complete).toBe(false);
    expect(parsed.groups).toHaveLength(2);
    expect(parsed.longUsed).toBe(4);
  });

  it('组数不足短边针数时未填满', () => {
    const parsed = parseSeam(kindsOf(2, 1), 6, 4);
    expect(parsed.complete).toBe(false);
  });

  it('针数可行性：短边 ≤ 长边 ≤ 2×短边', () => {
    expect(lengthFeasible(6, 4)).toBe(true);
    expect(lengthFeasible(4, 4)).toBe(true);
    expect(lengthFeasible(8, 4)).toBe(true);
    expect(lengthFeasible(3, 4)).toBe(false);
    expect(lengthFeasible(9, 4)).toBe(false);
  });
});

describe('缝组合规核对', () => {
  const long = edgeFromPattern('AAABBB');
  const short = edgeFromPattern('AABB');

  it('合规组没有问题', () => {
    const parsed = parseSeam(kindsOf(2, 1, 2, 1), 6, 4);
    const check = checkSeam(long, short, parsed);
    expect(check.valid).toBe(true);
    expect(check.issues).toEqual([]);
  });

  it('并针组内异色判 color，单针异色同样判 color', () => {
    const group = { kind: 2 as const, short: 0, longStart: 1, longEnd: 2 };
    // long1=A long2=A, short0=A -> 同色；改成长边跨 A/B
    const mixed = { kind: 2 as const, short: 0, longStart: 2, longEnd: 3 };
    expect(groupIssues(long, short, group)).toEqual([]);
    expect(groupIssues(long, short, mixed)).toContain('color');
  });

  it('并针组三针任一实挂判 hung；单针组实挂不违规', () => {
    const hungLong = edgeFromPattern('AAABBB', [0]);
    const doubleGroup = { kind: 2 as const, short: 0, longStart: 0, longEnd: 1 };
    expect(groupIssues(hungLong, short, doubleGroup)).toContain('hung');

    const singleGroup = { kind: 1 as const, short: 1, longStart: 0, longEnd: 0 };
    expect(groupIssues(hungLong, short, singleGroup)).toEqual([]);
  });

  it('checkSeam 汇总问题组序号；未填满不做合规判定', () => {
    const hungLong = edgeFromPattern('AAABBB', [0, 3]);
    const parsed = parseSeam(kindsOf(2, 1, 2, 1), 6, 4);
    const check = checkSeam(hungLong, short, parsed);
    expect(check.valid).toBe(false);
    expect(check.badGroupIndexes).toEqual([0, 2]);

    const incomplete = parseSeam(kindsOf(2), 6, 4);
    expect(checkSeam(hungLong, short, incomplete).valid).toBe(false);
    expect(checkSeam(hungLong, short, incomplete).issues).toEqual([]);
  });
});

describe('段内重缝 DP（tileSegment）', () => {
  it('单针与并针都可行时优先单针，结果确定', () => {
    const long = edgeFromPattern('AAA');
    const short = edgeFromPattern('AA');
    const tile = tileSegment(long, short, 0, 2, 0, 1);
    expect(tile.feasible).toBe(true);
    expect(tile.groups.map((g) => g.kind)).toEqual([1, 2]);
    expect(tile.groups[1]).toMatchObject({ shortOffset: 1, longStartOffset: 1, longEndOffset: 2 });
  });

  it('实挂把并针全部封死、针数又要求并针时无解', () => {
    const long = edgeFromPattern('AAA', [1]);
    const short = edgeFromPattern('AA');
    const tile = tileSegment(long, short, 0, 2, 0, 1);
    expect(tile.feasible).toBe(false);
  });

  it('同色单针即使实挂仍可成缝', () => {
    const long = edgeFromPattern('AA', [0, 1]);
    const short = edgeFromPattern('AA');
    const tile = tileSegment(long, short, 0, 1, 0, 1);
    expect(tile.feasible).toBe(true);
    expect(tile.groups.map((g) => g.kind)).toEqual([1, 1]);
  });

  it('颜色不匹配导致无解', () => {
    const long = edgeFromPattern('AB');
    const short = edgeFromPattern('AA');
    expect(tileSegment(long, short, 0, 1, 0, 1).feasible).toBe(false);
  });

  it('针数关系不允许成缝直接拒绝', () => {
    const long = edgeFromPattern('AAAAA');
    const short = edgeFromPattern('AA');
    expect(tileSegment(long, short, 0, 4, 0, 1).feasible).toBe(false);
  });

  it('局部区间偏移正确（返修窗口 [0,1]）', () => {
    const long = edgeFromPattern('AAABBB', [0]);
    const short = edgeFromPattern('AABB');
    const tile = tileSegment(long, short, 0, 2, 0, 1);
    expect(tile.feasible).toBe(true);
    expect(tile.groups.map((g) => g.kind)).toEqual([1, 2]);
    expect(tile.groups[0]).toMatchObject({ shortOffset: 0, longStartOffset: 0, longEndOffset: 0 });
    expect(tile.groups[1]).toMatchObject({ shortOffset: 1, longStartOffset: 1, longEndOffset: 2 });
  });
});

describe('最小拆段返修（planRepair）', () => {
  it('原缝合规：提示无需拆，不给方案', () => {
    const long = edgeFromPattern('AAABBB');
    const short = edgeFromPattern('AABB');
    const kinds = kindsOf(2, 1, 2, 1);
    const plan = planRepair(long, short, kinds);
    expect(plan.status).toBe('compliant');
    expect(plan.removedGroups).toBe(0);
    expect(plan.rework).toEqual([]);
    expect(kinds).toEqual([2, 1, 2, 1]); // 原缝录入只读
  });

  it('局部返修：并针压住挂线，拆 2 组即可，段外照旧', () => {
    const long = edgeFromPattern('AAABBB', [0]);
    const short = edgeFromPattern('AABB');
    const kinds = kindsOf(2, 1, 2, 1);
    const plan = planRepair(long, short, kinds);
    expect(plan.status).toBe('repairable');
    expect(plan.removedGroups).toBe(2);
    expect(plan.groupFrom).toBe(0);
    expect(plan.groupTo).toBe(1);
    expect([plan.longFrom, plan.longTo]).toEqual([0, 2]);
    expect([plan.shortFrom, plan.shortTo]).toEqual([0, 1]);
    expect(plan.rework.map((g) => g.kind)).toEqual([1, 2]);
    expect(plan.rework[1]).toMatchObject({ short: 1, longStart: 1, longEnd: 2 });
    // 原缝法不被改写
    expect(kinds).toEqual([2, 1, 2, 1]);
  });

  it('两个分离问题组：窗口必须横跨，取到可行的最窄窗口（整段 4 组）', () => {
    const long = edgeFromPattern('AAABBB', [0, 3]);
    const short = edgeFromPattern('AABB');
    const plan = planRepair(long, short, kindsOf(2, 1, 2, 1));
    expect(plan.status).toBe('repairable');
    expect(plan.removedGroups).toBe(4);
    expect(plan.rework.map((g) => g.kind)).toEqual([1, 2, 1, 2]);
  });

  it('整条也无法重缝：无解并撤回方案', () => {
    const long = edgeFromPattern('AAAAAA');
    const short = edgeFromPattern('AAAB'); // 末针 B 在长边找不到同色
    const plan = planRepair(long, short, kindsOf(2, 1, 2, 1));
    expect(plan.status).toBe('nosolution');
    expect(plan.rework).toEqual([]);
    expect(plan.removedGroups).toBe(0);
    expect(plan.reason).toContain('撤下');
  });

  it('原缝未填满：incomplete，不出方案', () => {
    const long = edgeFromPattern('AAABBB');
    const short = edgeFromPattern('AABB');
    const plan = planRepair(long, short, kindsOf(2, 1));
    expect(plan.status).toBe('incomplete');
    expect(plan.rework).toEqual([]);
  });
});
