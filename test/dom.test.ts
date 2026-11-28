// @vitest-environment jsdom
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { start } from '../src/app';

describe('网页端到端操作（jsdom）', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
    localStorage.clear();
    start();
  });

  function $(selector: string): HTMLElement {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`缺少元素：${selector}`);
    return el;
  }

  function $all(selector: string): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>(selector)];
  }

  function rect(edge: 'long' | 'short', index: number): SVGRectElement {
    const el = document.querySelector<SVGRectElement>(
      `rect.cell[data-edge="${edge}"][data-index="${index}"]`,
    );
    if (!el) throw new Error(`缺少针位 ${edge}[${index}]`);
    return el;
  }

  function originalChart(): SVGSVGElement {
    const el = document.querySelector<SVGSVGElement>('.seam-chart');
    if (!el) throw new Error('缺少接缝图');
    return el;
  }

  function clickButton(action: string, kind?: string): void {
    const selector = kind
      ? `[data-action="${action}"][data-kind="${kind}"]`
      : `[data-action="${action}"]`;
    $(selector).click();
  }

  function setNumber(action: string, value: number): void {
    const input = document.querySelector<HTMLInputElement>(`input[data-action="${action}"]`)!;
    input.value = String(value);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  it('初始渲染：合规横幅、两排共 10 个针位、原缝 4 组', () => {
    expect($('h1').textContent).toContain('接缝返修');
    expect($all('rect.cell').length).toBe(10);
    expect($('.banner-ok').textContent).toContain('无需拆');
    expect($all('.seam-table tbody tr').length).toBe(4);
  });

  it('点针位切换颜色、Shift+点切换实挂，并立即重算', () => {
    clickButton('demo-local');
    // 局部返修演示：初始有 1 个实挂点、1 个违规组（只数原缝图，重缝图不重复统计）
    expect(originalChart().querySelectorAll('.hung-dot').length).toBe(1);
    expect(originalChart().querySelectorAll('.bracket-bad').length).toBe(1);

    // Shift+点击取消长边第 1 针实挂 -> 原缝合规
    rect('long', 0).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(originalChart().querySelectorAll('.hung-dot').length).toBe(0);
    expect($('.banner-ok').textContent).toContain('无需拆');
    expect(originalChart().querySelectorAll('.bracket-bad').length).toBe(0);

    // 普通点击改色：长边第 1 针 A -> B，制造组内异色
    rect('long', 0).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(originalChart().querySelectorAll('.bracket-bad').length).toBeGreaterThan(0);
    expect($('.banner-warn, .banner-error').textContent).toContain('异色');
  });

  it('局部返修操作链：载入演示 -> 给出最少拆 2 组方案与重缝配法', () => {
    clickButton('demo-local');
    const banner = $('.banner-ok').textContent!;
    expect(banner).toContain('拆 2 组');
    expect(banner).toContain('长边第 1–3 针');
    expect(banner).toContain('短边第 1–2 针');

    // 返修方案卡：起止针 + 重缝表，第一组改为单针
    const planCard = $('.card-rework');
    expect(planCard.textContent).toContain('长边拆缝');
    const reworkKinds = $all('.rework-table tbody tr td:nth-child(2)').map((td) => td.textContent);
    expect(reworkKinds).toEqual(['单针', '并针']);
    // 两张图：原缝 + 重缝，重缝图蓝括号
    expect($all('.bracket-rework').length).toBe(2);
  });

  it('更正后无解操作链：改短边颜色 -> 无解并撤下旧方案，再改回即恢复', () => {
    clickButton('demo-local');
    expect($('.card-rework')).toBeTruthy();

    // 短边第 3 针 A -> B，所有窗口都无法同色配缝
    rect('short', 2).dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect($('.banner-error').textContent).toContain('无解');
    expect(document.querySelector('.card-rework')).toBeNull();
    expect($all('.bracket-rework').length).toBe(0);
    // 原缝录入仍在、问题组被标出，供织手核对更正
    expect($all('.seam-table tbody tr').length).toBe(4);
    expect($all('.row-bad').length).toBeGreaterThan(0);

    // 更正回 A：返修方案立即恢复
    rect('short', 2).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect($('.banner-ok').textContent).toContain('拆 2 组');
    expect($('.card-rework')).toBeTruthy();
  });

  it('原缝录入：逐组追加、撤最后一组、清空；录入照留且驱动核对', () => {
    clickButton('reset-all');
    // 默认样例有 4 组，先清空
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    clickButton('clear-seam');
    expect($all('.seam-table tbody tr').length).toBe(1); // 占位行
    expect($('.tag-bad').textContent).toContain('未填满');

    // 录 2,1,2,1
    clickButton('add', '2');
    clickButton('add', '1');
    clickButton('add', '2');
    expect($all('.seam-table tbody tr').length).toBe(3);
    clickButton('add', '1');
    expect($('.tag-ok').textContent).toContain('填满');
    expect($('.banner-ok').textContent).toContain('无需拆');

    // 撤最后一组后回到未填满
    clickButton('pop');
    expect($('.tag-bad').textContent).toContain('未填满');
  });

  it('针数关系非法时给警告，恢复后重新出方案', () => {
    setNumber('long-len', 9);
    expect($('.banner-warn').textContent).toContain('针数');
    setNumber('long-len', 6);
    expect($('.banner-ok').textContent).toContain('无需拆');
  });

  it('无解演示按钮直接进入 nosolution；状态写入 localStorage 并可恢复', () => {
    clickButton('demo-none');
    expect($('.banner-error').textContent).toContain('无解');
    const saved = JSON.parse(localStorage.getItem('seam-repair-planner:v1')!);
    expect(saved.seamKinds).toEqual([2, 1, 2, 1]);
    expect(saved.long.filter((n: { hung: boolean }) => n.hung)).toHaveLength(1);
    expect(saved.short[3].color).toBe(1);

    document.body.innerHTML = '<div id="app"></div>';
    start();
    expect($('.banner-error').textContent).toContain('无解');
  });
});
