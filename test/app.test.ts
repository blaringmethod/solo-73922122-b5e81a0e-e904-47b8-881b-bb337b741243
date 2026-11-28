import { describe, expect, it } from 'vitest';
import { renderSeamChart } from '../src/chart';
import { edgeFromPattern, parseSeam } from '../src/model';
import {
  AppState,
  appendGroup,
  clearSeam,
  defaultState,
  derive,
  loadDemo,
  localRepairDemo,
  noSolutionDemo,
  popGroup,
  resizeEdges,
  toggleColor,
  toggleHung,
} from '../src/state';

describe('状态与派生', () => {
  it('默认状态原缝合规，无需拆', () => {
    const state = defaultState();
    const derived = derive(state);
    expect(derived.lengthsOk).toBe(true);
    expect(derived.plan.status).toBe('compliant');
  });

  it('局部返修演示：拆 2 组，段内重缝合规', () => {
    const state = localRepairDemo();
    const derived = derive(state);
    expect(derived.plan.status).toBe('repairable');
    expect(derived.plan.removedGroups).toBe(2);
    expect(derived.issueTexts[0].text).toContain('实挂');
  });

  it('无解演示：状态为 nosolution，旧方案撤下', () => {
    const state = noSolutionDemo();
    const derived = derive(state);
    expect(derived.plan.status).toBe('nosolution');
    expect(derived.plan.rework).toEqual([]);
  });

  it('更正实挂后立即重算：取消局部返修演示里的实挂即恢复合规', () => {
    const state = localRepairDemo();
    expect(derive(state).plan.status).toBe('repairable');
    toggleHung(state.long, 0); // 取消并针组上的实挂
    const derived = derive(state);
    expect(derived.plan.status).toBe('compliant');
  });

  it('更正色格后立即重算：制造异色针变无解，改回后方案恢复', () => {
    const state = localRepairDemo();
    toggleColor(state.short, 2); // 短边第 3 针 A -> B，形成无法配对的异色
    expect(derive(state).plan.status).toBe('nosolution');
    toggleColor(state.short, 2); // 改回 A
    expect(derive(state).plan.status).toBe('repairable');
  });

  it('任何重算都不改写织手录入的原缝法', () => {
    const state = localRepairDemo();
    const before = [...state.seamKinds];
    derive(state);
    toggleHung(state.long, 0);
    derive(state);
    toggleColor(state.short, 0);
    derive(state);
    expect(state.seamKinds).toEqual(before);
  });

  it('调整针数保留重叠区域，原缝可能变为未填满但录入照留', () => {
    const state = defaultState();
    resizeEdges(state, 4, 3);
    expect(state.long).toHaveLength(4);
    expect(state.short).toHaveLength(3);
    expect(state.seamKinds).toHaveLength(4); // 录入保留
    const derived = derive(state);
    expect(derived.parsed.complete).toBe(false);
    expect(derived.plan.status).toBe('incomplete');
  });

  it('针数关系不允许成缝时给警告而非抛错', () => {
    const state = defaultState();
    resizeEdges(state, 9, 4);
    const derived = derive(state);
    expect(derived.lengthsOk).toBe(false);
    expect(derived.plan.status).toBe('incomplete');
    expect(derived.plan.reason).toContain('针数');
  });
});

describe('原缝录入操作', () => {
  it('追加/撤销/清空缝组，且长边不足时拒绝追加', () => {
    const state = defaultState();
    clearSeam(state);
    expect(appendGroup(state, 2)).toBe(true);
    expect(appendGroup(state, 2)).toBe(true);
    expect(appendGroup(state, 2)).toBe(true); // 已用 6 针
    expect(appendGroup(state, 1)).toBe(false); // 长边已满
    expect(state.seamKinds).toEqual([2, 2, 2]);
    popGroup(state);
    expect(state.seamKinds).toEqual([2, 2]);
    clearSeam(state);
    expect(state.seamKinds).toEqual([]);
  });

  it('短边组数满了拒绝继续追加', () => {
    const state: AppState = {
      longLen: 8,
      shortLen: 2,
      long: edgeFromPattern('AAAAAAAA'),
      short: edgeFromPattern('AA'),
      seamKinds: [1],
    };
    expect(appendGroup(state, 1)).toBe(true);
    expect(appendGroup(state, 1)).toBe(false);
  });

  it('loadDemo 深拷贝演示数据', () => {
    const state = defaultState();
    loadDemo(state, localRepairDemo());
    expect(state.long[0].hung).toBe(true);
    toggleHung(state.long, 0);
    expect(localRepairDemo().long[0].hung).toBe(true); // 演示模板不被影响
  });
});

describe('接缝图渲染', () => {
  it('原缝图渲染两排针位、问题组红括号、实挂点', () => {
    const state = localRepairDemo();
    const derived = derive(state);
    const svg = renderSeamChart({
      long: state.long,
      short: state.short,
      groups: derived.parsed.groups,
      badGroupIndexes: derived.plan.check.badGroupIndexes,
      window: null,
      rework: [],
      ariaLabel: '原缝',
    });
    expect(svg).toContain('<svg');
    expect(svg).toContain('bracket-bad');
    expect(svg).toContain('hung-dot');
    expect(svg.match(/<rect class="cell/g)).toHaveLength(10);
  });

  it('重缝图渲染返修窗口底色与蓝色括号', () => {
    const state = localRepairDemo();
    const plan = derive(state).plan;
    const svg = renderSeamChart({
      long: state.long,
      short: state.short,
      groups: [],
      badGroupIndexes: [],
      window: {
        longFrom: plan.longFrom!,
        longTo: plan.longTo!,
        shortFrom: plan.shortFrom!,
        shortTo: plan.shortTo!,
      },
      rework: plan.rework,
      ariaLabel: '重缝',
    });
    expect(svg).toContain('window-bg');
    expect(svg).toContain('bracket-rework');
    expect(svg).not.toContain('bracket-bad');
  });

  it('parseSeam 与图表组数据一致', () => {
    const state = defaultState();
    const parsed = parseSeam(state.seamKinds, state.longLen, state.shortLen);
    expect(parsed.groups.map((g) => g.short)).toEqual([0, 1, 2, 3]);
  });
});
