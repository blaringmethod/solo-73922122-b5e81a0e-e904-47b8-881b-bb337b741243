import { renderSeamChart, COLORS } from './chart';
import { GroupKind, MAX_NEEDLES } from './model';
import {
  AppState,
  appendGroup,
  clearSeam,
  defaultState,
  derive,
  loadDemo,
  loadState,
  localRepairDemo,
  noSolutionDemo,
  popGroup,
  resizeEdges,
  saveState,
  toggleColor,
  toggleHung,
} from './state';

export function start(): void {
  const root = document.querySelector<HTMLDivElement>('#app');
  if (!root) throw new Error('缺少 #app 挂载点');
  const app: HTMLDivElement = root;

  const state: AppState = ((): AppState => {
    try {
      return loadState();
    } catch {
      return defaultState();
    }
  })();

  function renderBanner(derived: ReturnType<typeof derive>): string {
    const { plan, lengthsOk, issueTexts, parsed } = derived;
    const issueList = issueTexts.length
      ? `<ul>${issueTexts.map((i) => `<li>${i.text}</li>`).join('')}</ul>`
      : '';

    if (!lengthsOk || plan.status === 'incomplete') {
      return `<div class="banner banner-warn"><strong>原缝暂无法核对。</strong>${plan.reason ?? ''}</div>`;
    }
    if (plan.status === 'compliant') {
      return `<div class="banner banner-ok"><strong>原缝合规，无需拆。</strong>共 ${parsed.groups.length} 个缝组，组内同色且并针组无实挂。</div>`;
    }
    if (plan.status === 'nosolution') {
      return (
        `<div class="banner banner-error"><strong>无解：整条接缝都无法重缝成合规缝法，已撤下旧返修方案。</strong>` +
        `${plan.reason ?? ''}${issueList}</div>`
      );
    }
    return (
      `<div class="banner banner-ok"><strong>找到最少拆缝方案：拆 ${plan.removedGroups} 组。</strong>` +
      `拆掉长边第 ${plan.longFrom! + 1}–${plan.longTo! + 1} 针、短边第 ${plan.shortFrom! + 1}–${plan.shortTo! + 1} 针，` +
      `段内按下方配法重缝，段外原缝照旧。</div>` +
      (issueList ? `<div class="banner banner-warn"><strong>原缝问题组：</strong>${issueList}</div>` : '')
    );
  }

  function renderNeedleCard(derived: ReturnType<typeof derive>): string {
    const originalChart = renderSeamChart({
      long: state.long,
      short: state.short,
      groups: derived.parsed.groups,
      badGroupIndexes: derived.plan.check.badGroupIndexes,
      window: null,
      rework: [],
      ariaLabel: '原缝接缝图',
    });

    const reworkChart =
      derived.plan.status === 'repairable'
        ? renderSeamChart({
            long: state.long,
            short: state.short,
            groups: [],
            badGroupIndexes: [],
            window: {
              longFrom: derived.plan.longFrom!,
              longTo: derived.plan.longTo!,
              shortFrom: derived.plan.shortFrom!,
              shortTo: derived.plan.shortTo!,
            },
            rework: derived.plan.rework,
            ariaLabel: '段内重缝配法图',
          })
        : '';

    return `
      <section class="card">
        <h2>两排针位与原缝</h2>
        <p class="hint">点针位切换 ${COLORS[0].name}/${COLORS[1].name}；按住 Shift 点针位切换“实挂”（针上小圆点即实挂）。更正色格或实挂后立即重算，原缝录入照留。</p>
        <div class="legend">
          <span class="legend-item"><i class="swatch swatch-0"></i>${COLORS[0].name}</span>
          <span class="legend-item"><i class="swatch swatch-1"></i>${COLORS[1].name}</span>
          <span class="legend-item"><i class="hung-sample"></i>实挂</span>
          <span class="legend-item"><i class="bracket-sample bracket-ok-sample"></i>合规组</span>
          <span class="legend-item"><i class="bracket-sample bracket-bad-sample"></i>问题组</span>
        </div>
        <div class="chart-wrap">${originalChart}</div>
        ${reworkChart ? `<h3 class="rework-title">段内重缝配法（蓝括号）</h3><div class="chart-wrap">${reworkChart}</div>` : ''}
      </section>`;
  }

  function renderSeamCard(derived: ReturnType<typeof derive>): string {
    const parsed = derived.parsed;
    const used = parsed.longUsed;
    const bad = new Set(derived.plan.check.badGroupIndexes);

    const rows = parsed.groups
      .map((group, gi) => {
        const status = bad.has(gi)
          ? '<span class="tag tag-bad">违规</span>'
          : '<span class="tag tag-ok">合规</span>';
        return `<tr class="${bad.has(gi) ? 'row-bad' : ''}">
          <td>${gi + 1}</td>
          <td>${group.kind === 2 ? '并针（长边 2 针）' : '单针（长边 1 针）'}</td>
          <td>${group.longStart + 1}${group.kind === 2 ? `–${group.longEnd + 1}` : ''}</td>
          <td>${group.short + 1}</td>
          <td>${status}</td>
          <td><button class="btn btn-small btn-warn" data-action="pop-to" data-group="${gi}">撤此组及之后</button></td>
        </tr>`;
      })
      .join('');

    const can1 =
      state.seamKinds.length < state.shortLen && used + 1 <= state.longLen;
    const can2 =
      state.seamKinds.length < state.shortLen && used + 2 <= state.longLen;

    const fillText = parsed.complete
      ? '<span class="tag tag-ok">两排已填满</span>'
      : `<span class="tag tag-bad">未填满</span> 已录 ${parsed.groups.length} 组（短边共 ${state.shortLen} 针），长边已用 ${used}/${state.longLen} 针`;

    return `
      <section class="card">
        <h2>原缝法登记（只读保留）</h2>
        <p class="hint">每组按顺序填：单针=长边 1 针，并针=长边相邻 2 针；短边每组 1 针。录入的缝法不会被重算改写。</p>
        <p>${fillText}</p>
        <div class="seam-actions">
          <button class="btn btn-primary" data-action="add" data-kind="1" ${can1 ? '' : 'disabled'}>+ 单针组</button>
          <button class="btn btn-primary" data-action="add" data-kind="2" ${can2 ? '' : 'disabled'}>+ 并针组</button>
          <button class="btn" data-action="pop" ${state.seamKinds.length ? '' : 'disabled'}>撤最后一组</button>
          <button class="btn btn-warn" data-action="clear-seam" ${state.seamKinds.length ? '' : 'disabled'}>清空原缝</button>
        </div>
        <table class="seam-table">
          <thead><tr><th>组</th><th>类型</th><th>长边针位</th><th>短边针位</th><th>核对</th><th>操作</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="6" class="muted">尚未登记缝组</td></tr>'}</tbody>
        </table>
      </section>`;
  }

  function renderResult(derived: ReturnType<typeof derive>): string {
    const plan = derived.plan;
    if (plan.status !== 'repairable') {
      return `<section class="card"><h2>返修方案</h2><p class="muted">当前没有可执行的返修方案。</p></section>`;
    }

    const reworkRows = plan.rework
      .map((group, k) => {
        const seq = plan.groupFrom! + k + 1;
        return `<tr>
          <td>${seq}</td>
          <td>${group.kind === 2 ? '并针' : '单针'}</td>
          <td>${group.longStart + 1}${group.kind === 2 ? `–${group.longEnd + 1}` : ''}</td>
          <td>${group.short + 1}</td>
        </tr>`;
      })
      .join('');

    return `
      <section class="card card-rework">
        <h2>返修方案（拆 ${plan.removedGroups} 组，最少）</h2>
        <ul class="plan-list">
          <li>长边拆缝：第 <strong>${plan.longFrom! + 1}</strong> 针 至 第 <strong>${plan.longTo! + 1}</strong> 针</li>
          <li>短边拆缝：第 <strong>${plan.shortFrom! + 1}</strong> 针 至 第 <strong>${plan.shortTo! + 1}</strong> 针</li>
          <li>对应原缝第 <strong>${plan.groupFrom! + 1}</strong>–${plan.groupTo! + 1} 组，段外照旧（均合规）</li>
          <li>段内只用拆开的针，按原列顺序重缝：</li>
        </ul>
        <table class="seam-table rework-table">
          <thead><tr><th>新组序号</th><th>类型</th><th>长边针位</th><th>短边针位</th></tr></thead>
          <tbody>${reworkRows}</tbody>
        </table>
      </section>`;
  }

  function render(): void {
    saveState(state);
    const derived = derive(state);

    app.innerHTML = `
      <header class="app-header">
        <h1>样布接缝返修规划</h1>
        <p class="subtitle">两排已登记针位，找拆组数最少的连续接缝段重缝；组内同色、并针三针无实挂。</p>
      </header>

      <section class="controls card">
        <label>长边针数
          <input type="number" min="1" max="${MAX_NEEDLES}" value="${state.longLen}" data-action="long-len"/>
        </label>
        <label>短边针数
          <input type="number" min="1" max="${MAX_NEEDLES}" value="${state.shortLen}" data-action="short-len"/>
        </label>
        <button class="btn" data-action="demo-local">载入：局部返修演示</button>
        <button class="btn" data-action="demo-none">载入：更正后无解演示</button>
        <button class="btn btn-warn" data-action="reset-all">恢复默认（合规样例）</button>
      </section>

      ${renderBanner(derived)}
      ${renderNeedleCard(derived)}
      ${renderSeamCard(derived)}
      ${renderResult(derived)}
    `;
  }

  function clamp(v: number, min: number, max: number): number {
    if (Number.isNaN(v)) return min;
    return Math.max(min, Math.min(max, v));
  }

  function handleClick(event: MouseEvent): void {
    const targetEl = event.target as HTMLElement;

    const rect = targetEl.closest<SVGRectElement>('rect.cell');
    if (rect) {
      const edge = rect.dataset.edge === 'long' ? state.long : state.short;
      const index = Number(rect.dataset.index);
      if (event.shiftKey) toggleHung(edge, index);
      else toggleColor(edge, index);
      render();
      return;
    }

    const target = targetEl.closest<HTMLElement>('[data-action]');
    if (!target) return;
    const action = target.dataset.action!;

    if (action === 'add') {
      appendGroup(state, Number(target.dataset.kind) as GroupKind);
      render();
    } else if (action === 'pop') {
      popGroup(state);
      render();
    } else if (action === 'pop-to') {
      const keep = Number(target.dataset.group);
      state.seamKinds.splice(keep);
      render();
    } else if (action === 'clear-seam') {
      if (window.confirm('清空原缝录入？两排针位数据保留。')) {
        clearSeam(state);
        render();
      }
    } else if (action === 'demo-local') {
      loadDemo(state, localRepairDemo());
      render();
    } else if (action === 'demo-none') {
      loadDemo(state, noSolutionDemo());
      render();
    } else if (action === 'reset-all') {
      if (window.confirm('恢复默认合规样例？当前录入将被替换。')) {
        loadDemo(state, defaultState());
        render();
      }
    }
  }

  function handleChange(event: Event): void {
    const input = (event.target as HTMLElement).closest<HTMLInputElement>('[data-action]');
    if (!input) return;
    const value = Number(input.value);
    if (input.dataset.action === 'long-len') {
      resizeEdges(state, clamp(value, 1, MAX_NEEDLES), state.shortLen);
      render();
    } else if (input.dataset.action === 'short-len') {
      resizeEdges(state, state.longLen, clamp(value, 1, MAX_NEEDLES));
      render();
    }
  }

  app.addEventListener('click', handleClick);
  app.addEventListener('change', handleChange);
  render();
}
