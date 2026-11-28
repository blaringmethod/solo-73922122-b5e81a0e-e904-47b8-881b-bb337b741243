/**
 * 接缝 SVG 渲染
 * - 上排为长边针位，下排为短边针位；列号从 1 显示。
 * - 括号把每个缝组覆盖的针位连起来；红框=问题组，蓝框=返修段，绿框=合规组。
 * - 针位上的实心小点表示实挂。
 */

import { Color, Edge, NeedleGroup } from './model';

export const COLORS: Record<Color, { fill: string; name: string }> = {
  0: { fill: '#f5e6c8', name: '浅色 A' },
  1: { fill: '#2f3e46', name: '深色 B' },
};

const CELL = 46;
const PAD_X = 40;
const PAD_TOP = 34;
const ROW_GAP = 96;
const PAD_BOTTOM = 26;

export interface ChartWindow {
  longFrom: number;
  longTo: number;
  shortFrom: number;
  shortTo: number;
}

export interface SeamChartData {
  long: Edge;
  short: Edge;
  groups: NeedleGroup[];
  /** 标红的问题组序号 */
  badGroupIndexes: number[];
  /** 返修拆缝区间（高亮 + 蓝色重缝括号）；无则 null */
  window: ChartWindow | null;
  /** 段内重缝的组（与 groups 同时给出时用蓝色括号区分）；空数组表示展示原缝 */
  rework: NeedleGroup[];
  ariaLabel: string;
}

function inWindow(
  window: ChartWindow | null,
  edge: 'long' | 'short',
  index: number,
): boolean {
  if (!window) return false;
  return edge === 'long'
    ? index >= window.longFrom && index <= window.longTo
    : index >= window.shortFrom && index <= window.shortTo;
}

/** 组括号：在两排针之间画一条把覆盖针位兜住的折线 */
function bracket(
  x1: number,
  x2: number,
  yTop: number,
  yBottom: number,
  cls: string,
): string {
  const mid = (x1 + x2) / 2;
  const depth = Math.min(16, (x2 - x1) / 2 + 6);
  return `<polyline class="bracket ${cls}" fill="none" stroke-width="2.5"
    points="${x1},${yTop} ${x1},${yBottom - depth} ${mid},${yBottom} ${x2},${yBottom - depth} ${x2},${yTop}"/>`;
}

export function renderSeamChart(data: SeamChartData): string {
  const cols = Math.max(data.long.length, data.short.length);
  const width = PAD_X * 2 + Math.max(cols - 1, 0) * CELL + CELL;
  const height = PAD_TOP + ROW_GAP + PAD_BOTTOM;
  const parts: string[] = [
    `<svg viewBox="0 0 ${width} ${height}" class="seam-chart" role="img" aria-label="${data.ariaLabel}">`,
  ];

  // 列号
  for (let c = 0; c < cols; c++) {
    parts.push(
      `<text class="col-label" x="${PAD_X + c * CELL + CELL / 2}" y="${PAD_TOP - 12}">${c + 1}</text>`,
    );
  }

  const longTop = PAD_TOP;
  const shortTop = PAD_TOP + ROW_GAP;

  // 返修段底色
  if (data.window) {
    const w = data.window;
    parts.push(
      `<rect class="window-bg" x="${PAD_X + w.longFrom * CELL - 4}" y="${longTop - 6}" ` +
        `width="${(w.longTo - w.longFrom + 1) * CELL + 8}" height="${CELL}"/>`,
    );
    parts.push(
      `<rect class="window-bg" x="${PAD_X + w.shortFrom * CELL - 4}" y="${shortTop - 6}" ` +
        `width="${(w.shortTo - w.shortFrom + 1) * CELL + 8}" height="${CELL}"/>`,
    );
  }

  function drawRow(edge: Edge, top: number, label: string, which: 'long' | 'short'): void {
    parts.push(
      `<text class="row-label" x="${PAD_X - 14}" y="${top + CELL / 2 + 4}">${label}</text>`,
    );
    edge.forEach((needle, c) => {
      const x = PAD_X + c * CELL;
      parts.push(
        `<rect class="cell cell-${needle.color}${inWindow(data.window, which, c) ? ' cell-window' : ''}" ` +
          `x="${x}" y="${top}" width="${CELL}" height="${CELL}" rx="5" ` +
          `data-edge="${which}" data-index="${c}"/>`,
      );
      if (needle.hung) {
        parts.push(
          `<circle class="hung-dot" cx="${x + CELL / 2}" cy="${top + CELL / 2}" r="6"/>`,
        );
      }
    });
  }

  drawRow(data.long, longTop, '长边', 'long');
  drawRow(data.short, shortTop, '短边', 'short');

  // 组括号：优先画重缝组（蓝），否则画原缝组（绿/红）
  const yTop = longTop + CELL;
  const yBottom = shortTop;
  if (data.rework.length > 0) {
    for (const group of data.rework) {
      const x1 = PAD_X + group.longStart * CELL + CELL / 2;
      const x2 = PAD_X + group.longEnd * CELL + CELL / 2;
      parts.push(bracket(x1, x2, yTop, yBottom, 'bracket-rework'));
    }
  } else {
    const bad = new Set(data.badGroupIndexes);
    data.groups.forEach((group, gi) => {
      const x1 = PAD_X + group.longStart * CELL + CELL / 2;
      const x2 = PAD_X + group.longEnd * CELL + CELL / 2;
      parts.push(
        bracket(x1, x2, yTop, yBottom, bad.has(gi) ? 'bracket-bad' : 'bracket-ok'),
      );
    });
  }

  parts.push('</svg>');
  return parts.join('');
}
