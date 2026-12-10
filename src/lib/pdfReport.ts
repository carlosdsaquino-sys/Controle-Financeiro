import jsPDF from 'jspdf';
import autoTable, { type CellHookData, type UserOptions } from 'jspdf-autotable';
import { colorForName } from '@/lib/accents';
import { formatCurrency, formatDate } from '@/lib/format';
import type { Expense } from '@/types';

type RGB = [number, number, number];

export interface ReportGroupSummary {
  name: string;
  total: number;
  count: number;
}

export interface ExpensesReportInput {
  expenses: Expense[];
  byTeam: ReportGroupSummary[];
  byCategory: ReportGroupSummary[];
  byLocation?: ReportGroupSummary[];
  total: number;
  periodLabel: string;
  teamLabel: string;
  categoryLabel: string;
  locationLabel?: string;
  title?: string;
  includeLocationColumn?: boolean;
  includeResponsibleColumn?: boolean;
  filename?: string;
  generatedAt?: Date;
}

function reportTitle(input: ExpensesReportInput): string {
  return input.title?.trim() || 'Relatório de Despesas';
}

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN_X = 14;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const CONTENT_TOP = 30;
const CONTENT_BOTTOM = PAGE_HEIGHT - 20;

const C: Record<string, RGB> = {
  navy: [15, 32, 58],
  navyDecor: [27, 52, 87],
  blue: [37, 99, 235],
  blueLight: [147, 197, 253],
  teal: [13, 148, 136],
  green: [5, 150, 105],
  amber: [217, 119, 6],
  ink: [30, 41, 59],
  slate: [71, 85, 105],
  slateLight: [100, 116, 139],
  line: [226, 232, 240],
  track: [232, 237, 245],
  zebra: [248, 250, 252],
  panel: [246, 248, 251],
  white: [255, 255, 255],
};

function fill(doc: jsPDF, color: RGB) {
  doc.setFillColor(color[0], color[1], color[2]);
}

function stroke(doc: jsPDF, color: RGB) {
  doc.setDrawColor(color[0], color[1], color[2]);
}

function tint(doc: jsPDF, color: RGB) {
  doc.setTextColor(color[0], color[1], color[2]);
}

function money(value: number): string {
  return formatCurrency(value).replace(/\u00a0/g, ' ');
}

function percent(part: number, total: number): number {
  return total > 0 ? (part / total) * 100 : 0;
}

function percentLabel(part: number, total: number): string {
  return `${percent(part, total).toFixed(1).replace('.', ',')}%`;
}

function hexToRgb(hex: string): RGB {
  const value = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return C.blue;
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function formatGeneratedAt(date: Date): string {
  const day = date.toLocaleDateString('pt-BR');
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${day} às ${time}`;
}

/**
 * jsPDF right-align ignores the current character spacing, which pushes tracked
 * labels past the margin. Measure the string (including tracking) and place it
 * manually so labels line up with the right-aligned values below them.
 */
function trackedRight(doc: jsPDF, text: string, right: number, y: number, charSpace: number) {
  doc.setCharSpace(charSpace);
  const width = doc.getTextWidth(text) + charSpace * Math.max(0, text.length - 1);
  doc.text(text, right - width, y);
  doc.setCharSpace(0);
}

function getFinalY(doc: jsPDF, fallback: number): number {
  const last = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
  return last?.finalY ?? fallback;
}

function ensureSpace(doc: jsPDF, y: number, needed: number): number {
  if (y + needed <= CONTENT_BOTTOM) return y;
  doc.addPage();
  return CONTENT_TOP;
}

/** Wallet mark used on the masthead and on continuation headers. */
function drawLogo(doc: jsPDF, x: number, y: number, size: number, onDark: boolean) {
  const tile = onDark ? C.white : C.navy;
  const glyph = onDark ? C.navy : C.white;

  fill(doc, tile);
  doc.roundedRect(x, y, size, size, size * 0.24, size * 0.24, 'F');

  fill(doc, C.blue);
  doc.circle(x + size * 0.76, y + size * 0.24, size * 0.13, 'F');

  fill(doc, glyph);
  doc.roundedRect(x + size * 0.2, y + size * 0.34, size * 0.6, size * 0.37, size * 0.08, size * 0.08, 'F');

  stroke(doc, tile);
  doc.setLineWidth(size * 0.035);
  doc.line(x + size * 0.2, y + size * 0.46, x + size * 0.8, y + size * 0.46);

  fill(doc, C.blue);
  doc.circle(x + size * 0.68, y + size * 0.57, size * 0.042, 'F');
}

function drawMasthead(doc: jsPDF, input: ExpensesReportInput, generatedLabel: string): number {
  fill(doc, C.navy);
  doc.rect(0, 0, PAGE_WIDTH, 42, 'F');

  // Discreet geometric accents, clipped to the masthead so they never bleed
  // into the content area (filters and summary cards).
  doc.saveGraphicsState();
  doc.rect(0, 0, PAGE_WIDTH, 42, null);
  doc.clip();
  doc.discardPath();

  fill(doc, C.navyDecor);
  doc.circle(202, 2, 30, 'F');
  doc.circle(158, 47, 22, 'F');

  doc.restoreGraphicsState();

  fill(doc, C.blue);
  doc.rect(0, 42, PAGE_WIDTH, 1.4, 'F');
  fill(doc, C.teal);
  doc.rect(0, 42, 28, 1.4, 'F');
  fill(doc, C.amber);
  doc.rect(28, 42, 8, 1.4, 'F');

  drawLogo(doc, MARGIN_X, 10, 14, true);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  tint(doc, C.white);
  doc.setCharSpace(0.4);
  doc.text('CONTROLE FINANCEIRO', 32, 16.8);
  doc.setCharSpace(0);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  tint(doc, C.blueLight);
  doc.text('Gestão de despesas', 32, 21.4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  tint(doc, C.white);
  doc.text(reportTitle(input), MARGIN_X, 34.2);

  doc.setFontSize(6.4);
  tint(doc, C.blueLight);
  trackedRight(doc, 'PERÍODO', PAGE_WIDTH - MARGIN_X, 13.2, 0.35);
  doc.setFontSize(8.4);
  tint(doc, C.white);
  doc.text(input.periodLabel, PAGE_WIDTH - MARGIN_X, 17.8, { align: 'right' });

  doc.setFontSize(6.4);
  tint(doc, C.blueLight);
  trackedRight(doc, 'GERADO EM', PAGE_WIDTH - MARGIN_X, 25.2, 0.35);
  doc.setFontSize(8.4);
  tint(doc, C.white);
  doc.text(generatedLabel, PAGE_WIDTH - MARGIN_X, 29.8, { align: 'right' });

  return 49;
}

function drawFilters(doc: jsPDF, y: number, input: ExpensesReportInput): number {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  tint(doc, C.slate);

  const parts = [`Equipe: ${input.teamLabel}`, `Categoria: ${input.categoryLabel}`];
  if (input.locationLabel) parts.push(`Local: ${input.locationLabel}`);
  const text = parts.join('    •    ');
  const lines = doc.splitTextToSize(text, CONTENT_WIDTH) as string[];
  lines.forEach((line, index) => doc.text(line, MARGIN_X, y + index * 4));

  return y + (lines.length - 1) * 4 + 3.5;
}

function drawSummaryCards(doc: jsPDF, top: number, input: ExpensesReportInput): number {
  const gap = 3.5;
  const width = (CONTENT_WIDTH - gap * 3) / 4;
  const height = 21;
  const items = [
    { label: 'Total de despesas', value: money(input.total), accent: C.blue },
    { label: 'Lançamentos', value: String(input.expenses.length), accent: C.teal },
    { label: 'Equipes envolvidas', value: String(input.byTeam.length), accent: C.green },
    { label: 'Categorias utilizadas', value: String(input.byCategory.length), accent: C.amber },
  ];

  items.forEach((item, index) => {
    const x = MARGIN_X + index * (width + gap);
    fill(doc, C.white);
    doc.roundedRect(x, top, width, height, 2, 2, 'F');
    stroke(doc, C.line);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, top, width, height, 2, 2, 'S');

    fill(doc, item.accent);
    doc.roundedRect(x + 3, top + 6.2, 1.2, 8, 0.6, 0.6, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    tint(doc, C.slateLight);
    doc.setCharSpace(0.22);
    doc.text(item.label.toUpperCase(), x + 6.2, top + 7.6);
    doc.setCharSpace(0);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(item.value.length > 15 ? 9 : 12);
    tint(doc, C.navy);
    doc.text(item.value, x + 6.2, top + 16.4);
  });

  return top + height;
}

function drawSectionTitle(doc: jsPDF, top: number, eyebrow: string, title: string, accent: RGB): number {
  fill(doc, accent);
  doc.roundedRect(MARGIN_X, top, 1.3, 9, 0.65, 0.65, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  tint(doc, accent);
  doc.setCharSpace(0.3);
  doc.text(eyebrow.toUpperCase(), MARGIN_X + 5, top + 3);
  doc.setCharSpace(0);

  doc.setFontSize(12.5);
  tint(doc, C.navy);
  doc.text(title, MARGIN_X + 5, top + 8.6);

  return top + 12.5;
}

function tableOptions(startY: number): UserOptions {
  return {
    startY,
    margin: { top: CONTENT_TOP, right: MARGIN_X, bottom: PAGE_HEIGHT - CONTENT_BOTTOM, left: MARGIN_X },
    tableWidth: CONTENT_WIDTH,
    theme: 'plain',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    styles: {
      font: 'helvetica',
      fontStyle: 'normal',
      fontSize: 8,
      textColor: C.slate,
      cellPadding: { top: 2.6, right: 2.4, bottom: 2.6, left: 2.4 },
      lineColor: C.line,
      lineWidth: 0.1,
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: {
      fillColor: C.navy,
      textColor: C.white,
      fontStyle: 'bold',
      fontSize: 7.2,
      cellPadding: { top: 3, right: 2.4, bottom: 3, left: 2.4 },
      lineColor: C.blue,
      lineWidth: { top: 0, right: 0, bottom: 0.5, left: 0 },
    },
    bodyStyles: {
      lineColor: C.line,
      lineWidth: { top: 0, right: 0, bottom: 0.1, left: 0 },
    },
    alternateRowStyles: { fillColor: C.zebra },
    footStyles: {
      fillColor: [238, 242, 247],
      textColor: C.navy,
      fontStyle: 'bold',
      fontSize: 8.2,
      lineColor: [203, 213, 225],
      lineWidth: { top: 0.25, right: 0, bottom: 0, left: 0 },
    },
  };
}

function drawDot(doc: jsPDF, data: CellHookData, color: RGB) {
  fill(doc, color);
  doc.circle(data.cell.x + 3.4, data.cell.y + data.cell.height / 2, 1.1, 'F');
}

function drawTrack(doc: jsPDF, data: CellHookData, ratio: number, color: RGB) {
  const x = data.cell.x + 3;
  const width = data.cell.width - 6;
  const y = data.cell.y + data.cell.height / 2 - 1.3;

  fill(doc, C.track);
  doc.roundedRect(x, y, width, 2.6, 1.3, 1.3, 'F');

  if (ratio > 0) {
    fill(doc, color);
    doc.roundedRect(x, y, Math.max(2, width * ratio), 2.6, 1.3, 1.3, 'F');
  }
}

function drawExpensesTable(doc: jsPDF, startY: number, input: ExpensesReportInput): number {
  const includeLocation = Boolean(input.includeLocationColumn ?? input.byLocation);
  const includeResponsible = Boolean(input.includeResponsibleColumn);

  const head: string[] = ['Data', 'Descrição', 'Equipe'];
  if (includeLocation) head.push('Local');
  head.push('Categoria');
  if (includeResponsible) head.push('Responsável');
  head.push('Valor');

  const body = input.expenses.map((expense) => {
    const row: string[] = [
      formatDate(expense.expense_date),
      expense.description?.trim() || '—',
      expense.team?.name ?? 'Sem equipe',
    ];
    if (includeLocation) row.push(expense.location?.name ?? 'Sem local');
    row.push(expense.category?.name ?? 'Outros');
    if (includeResponsible) row.push(expense.creator?.full_name?.trim() || 'Não informado');
    row.push(money(Number(expense.amount)));
    return row;
  });

  const columnStyles: NonNullable<UserOptions['columnStyles']> = {};
  let index = 0;
  columnStyles[index++] = {
    cellWidth: includeLocation || includeResponsible ? 19 : 20,
    fontStyle: 'bold',
    fontSize: 7.6,
    textColor: C.slate,
  };
  if (includeLocation && includeResponsible) {
    columnStyles[index++] = { cellWidth: 45, textColor: C.ink };
    columnStyles[index++] = { cellWidth: 24 };
    columnStyles[index++] = { cellWidth: 30 };
    columnStyles[index++] = { cellWidth: 26 };
    columnStyles[index++] = { cellWidth: 24 };
    columnStyles[index] = { cellWidth: 14, halign: 'right', fontStyle: 'bold', textColor: C.navy };
  } else if (includeLocation) {
    columnStyles[index++] = { cellWidth: 58, textColor: C.ink };
    columnStyles[index++] = { cellWidth: 27 };
    columnStyles[index++] = { cellWidth: 31 };
    columnStyles[index++] = { cellWidth: 27 };
    columnStyles[index] = { cellWidth: 20, halign: 'right', fontStyle: 'bold', textColor: C.navy };
  } else if (includeResponsible) {
    columnStyles[index++] = { cellWidth: 53, textColor: C.ink };
    columnStyles[index++] = { cellWidth: 27 };
    columnStyles[index++] = { cellWidth: 27 };
    columnStyles[index++] = { cellWidth: 32 };
    columnStyles[index] = { cellWidth: 24, halign: 'right', fontStyle: 'bold', textColor: C.navy };
  } else {
    columnStyles[index++] = { cellWidth: 72, textColor: C.ink };
    columnStyles[index++] = { cellWidth: 30 };
    columnStyles[index++] = { cellWidth: 38 };
    columnStyles[index] = { cellWidth: 22, halign: 'right', fontStyle: 'bold', textColor: C.navy };
  }

  autoTable(doc, {
    ...tableOptions(startY),
    head: [head],
    body,
    foot: [
      [
        { content: 'Total do período', colSpan: head.length - 1, styles: { halign: 'right', fontStyle: 'bold' } },
        { content: money(input.total), styles: { halign: 'right', fontStyle: 'bold' } },
      ],
    ],
    showFoot: 'lastPage',
    columnStyles,
  });

  return getFinalY(doc, startY);
}

function drawTeamTable(doc: jsPDF, startY: number, input: ExpensesReportInput): number {
  const body = input.byTeam.map((team) => [
    team.name,
    String(team.count),
    money(team.total),
    percentLabel(team.total, input.total),
    '',
  ]);
  const colors = input.byTeam.map((team) => hexToRgb(colorForName(team.name)));

  autoTable(doc, {
    ...tableOptions(startY),
    head: [['Equipe', 'Lançamentos', 'Total', '%', 'Participação']],
    body,
    columnStyles: {
      0: {
        cellWidth: 70,
        fontStyle: 'bold',
        textColor: C.ink,
        cellPadding: { top: 3, right: 2.4, bottom: 3, left: 7 },
      },
      1: { cellWidth: 26, halign: 'right' },
      2: { cellWidth: 34, halign: 'right', fontStyle: 'bold', textColor: C.navy },
      3: { cellWidth: 18, halign: 'right' },
      4: { cellWidth: 34 },
    },
    didDrawCell: (data) => {
      if (data.section !== 'body') return;
      const index = data.row.index;
      const item = input.byTeam[index];
      if (!item) return;
      const color = colors[index] ?? C.blue;
      if (data.column.index === 0) drawDot(doc, data, color);
      if (data.column.index === 4) drawTrack(doc, data, percent(item.total, input.total) / 100, color);
    },
  });

  return getFinalY(doc, startY);
}

function drawLocationTable(doc: jsPDF, startY: number, input: ExpensesReportInput): number {
  const groups = input.byLocation ?? [];
  const body = groups.map((location) => [
    location.name,
    String(location.count),
    money(location.total),
    percentLabel(location.total, input.total),
    '',
  ]);
  const colors = groups.map((location) => hexToRgb(colorForName(location.name)));

  autoTable(doc, {
    ...tableOptions(startY),
    head: [['Local', 'Lançamentos', 'Total', '%', 'Participação']],
    body,
    columnStyles: {
      0: {
        cellWidth: 70,
        fontStyle: 'bold',
        textColor: C.ink,
        cellPadding: { top: 3, right: 2.4, bottom: 3, left: 7 },
      },
      1: { cellWidth: 26, halign: 'right' },
      2: { cellWidth: 34, halign: 'right', fontStyle: 'bold', textColor: C.navy },
      3: { cellWidth: 18, halign: 'right' },
      4: { cellWidth: 34 },
    },
    didDrawCell: (data) => {
      if (data.section !== 'body') return;
      const index = data.row.index;
      const item = groups[index];
      if (!item) return;
      const color = colors[index] ?? C.blue;
      if (data.column.index === 0) drawDot(doc, data, color);
      if (data.column.index === 4) drawTrack(doc, data, percent(item.total, input.total) / 100, color);
    },
  });

  return getFinalY(doc, startY);
}

function drawCategoryTable(doc: jsPDF, startY: number, input: ExpensesReportInput): number {
  const body = input.byCategory.map((category) => [
    category.name,
    String(category.count),
    money(category.total),
    percentLabel(category.total, input.total),
    '',
  ]);
  const colors = input.byCategory.map((category) => hexToRgb(colorForName(category.name)));

  autoTable(doc, {
    ...tableOptions(startY),
    head: [['Categoria', 'Lançamentos', 'Total', '%', 'Distribuição']],
    body,
    columnStyles: {
      0: {
        cellWidth: 58,
        fontStyle: 'bold',
        textColor: C.ink,
        cellPadding: { top: 3, right: 2.4, bottom: 3, left: 7 },
      },
      1: { cellWidth: 24, halign: 'right' },
      2: { cellWidth: 38, halign: 'right', fontStyle: 'bold', textColor: C.navy },
      3: { cellWidth: 18, halign: 'right' },
      4: { cellWidth: 44 },
    },
    didDrawCell: (data) => {
      if (data.section !== 'body') return;
      const index = data.row.index;
      const item = input.byCategory[index];
      if (!item) return;
      const color = colors[index] ?? C.blue;
      if (data.column.index === 0) drawDot(doc, data, color);
      if (data.column.index === 4) drawTrack(doc, data, percent(item.total, input.total) / 100, color);
    },
  });

  return getFinalY(doc, startY);
}

function drawCompactHeader(doc: jsPDF, input: ExpensesReportInput, generatedLabel: string) {
  fill(doc, C.white);
  doc.rect(0, 0, PAGE_WIDTH, 24, 'F');

  drawLogo(doc, MARGIN_X, 8, 8.5, false);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  tint(doc, C.navy);
  doc.text('Controle Financeiro', 26, 12.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  tint(doc, C.slateLight);
  doc.text(reportTitle(input), 26, 16);

  doc.setFontSize(7);
  tint(doc, C.slate);
  doc.text(input.periodLabel, PAGE_WIDTH - MARGIN_X, 12.2, { align: 'right' });

  doc.setFontSize(6.6);
  tint(doc, C.slateLight);
  doc.text(`Gerado em ${generatedLabel}`, PAGE_WIDTH - MARGIN_X, 16, { align: 'right' });

  stroke(doc, C.line);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X, 23, PAGE_WIDTH - MARGIN_X, 23);
}

function drawFooter(doc: jsPDF, page: number, totalPages: number, generatedLabel: string, title: string) {
  stroke(doc, C.line);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X, 283, PAGE_WIDTH - MARGIN_X, 283);

  fill(doc, C.blue);
  doc.rect(MARGIN_X, 285.2, 1.6, 1.6, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  tint(doc, C.navy);
  doc.text('Controle Financeiro', 18, 286.7);

  doc.setFont('helvetica', 'normal');
  tint(doc, C.slateLight);
  doc.text(title, 48, 286.7);

  doc.text(`Gerado em ${generatedLabel}`, PAGE_WIDTH / 2, 286.7, { align: 'center' });
  doc.text(`Página ${page} de ${totalPages}`, PAGE_WIDTH - MARGIN_X, 286.7, { align: 'right' });
}

function drawEmptyState(doc: jsPDF, top: number) {
  fill(doc, C.panel);
  doc.roundedRect(MARGIN_X, top, CONTENT_WIDTH, 26, 3, 3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  tint(doc, C.navy);
  doc.text('Nenhum lançamento encontrado', PAGE_WIDTH / 2, top + 11, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  tint(doc, C.slate);
  doc.text(
    'Ajuste o período ou os filtros para gerar o relatório.',
    PAGE_WIDTH / 2,
    top + 17,
    { align: 'center' },
  );
}

export function buildExpensesReportPdf(input: ExpensesReportInput): jsPDF {
  const generatedAt = input.generatedAt ?? new Date();
  const generatedLabel = formatGeneratedAt(generatedAt);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const title = reportTitle(input);
  doc.setProperties({
    title: `${title} — Controle Financeiro`,
    subject: input.periodLabel,
    author: 'Controle Financeiro',
    creator: 'Controle Financeiro',
    keywords: 'despesas, relatório financeiro, controle financeiro',
  });

  let y = drawMasthead(doc, input, generatedLabel);
  y = drawFilters(doc, y, input);
  y = drawSummaryCards(doc, y, input);
  y += 9;

  if (input.expenses.length === 0) {
    drawEmptyState(doc, y);
  } else {
    y = ensureSpace(doc, y, 36);
    y = drawSectionTitle(doc, y, 'Detalhamento', 'Lançamentos do período', C.blue);
    y = drawExpensesTable(doc, y, input);

    y = ensureSpace(doc, y + 9, 36);
    y = drawSectionTitle(doc, y, 'Resumo por equipe', 'Gastos por equipe', C.teal);
    y = drawTeamTable(doc, y, input);

    if ((input.byLocation?.length ?? 0) > 0) {
      y = ensureSpace(doc, y + 9, 36);
      y = drawSectionTitle(doc, y, 'Resumo por local', 'Gastos por local', C.green);
      y = drawLocationTable(doc, y, input);
    }

    y = ensureSpace(doc, y + 9, 36);
    y = drawSectionTitle(doc, y, 'Resumo por categoria', 'Gastos por categoria', C.amber);
    drawCategoryTable(doc, y, input);
  }

  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    if (page > 1) drawCompactHeader(doc, input, generatedLabel);
    drawFooter(doc, page, totalPages, generatedLabel, title);
  }
  doc.setPage(1);

  return doc;
}

export function exportExpensesReportPdf(input: ExpensesReportInput): void {
  buildExpensesReportPdf(input).save(input.filename ?? 'relatorio-despesas.pdf');
}
