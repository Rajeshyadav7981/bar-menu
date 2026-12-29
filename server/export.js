// Turns filtered check rows into a download: Excel workbook, PDF report or CSV.
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

const STATUS_NAMES = { draft: 'Not submitted', submitted: 'Waiting for review', verified: 'Verified', rejected: 'Sent back' };
// Light cell fills matching each code's colour in the app.
const FILL = { emerald: 'FFD1FAE5', amber: 'FFFDE68A', red: 'FFFECACA', sky: 'FFBAE6FD', violet: 'FFDDD6FE', stone: 'FFE7E5E4' };
const PDF_FILL = { amber: '#fef3c7', red: '#fee2e2', sky: '#e0f2fe', violet: '#ede9fe', stone: '#e7e5e4' };

const COLUMNS = [
  { header: 'Date', key: 'date', width: 12 },
  { header: 'Shift', key: 'shift', width: 7 },
  { header: 'Station', key: 'station', width: 30 },
  { header: 'Item', key: 'item', width: 34 },
  { header: 'Temp', key: 'temp', width: 14 },
  { header: 'Shelf life', key: 'shelf_life', width: 14 },
  { header: 'Code', key: 'code', width: 7 },
  { header: 'Result', key: 'result', width: 16 },
  { header: 'Comment', key: 'comment', width: 34 },
  { header: 'Tags', key: 'tags', width: 20 },
  { header: 'Notes', key: 'notes', width: 40 },
  { header: 'Photo', key: 'photo', width: 7 },
  { header: 'Checked by', key: 'checked_by', width: 16 },
  { header: 'Checked at', key: 'checked_at', width: 18 },
  { header: 'Review', key: 'status', width: 18 },
  { header: 'Sent back', key: 'sent_back', width: 10 },
  { header: 'Verified by', key: 'verified_by', width: 16 },
  { header: 'Manager note', key: 'manager_note', width: 34 },
];

// Spreadsheets run cells that start with = + - @ as formulas; a leading apostrophe keeps them as text.
const safe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

const flat = (r, formatTime, codes) => ({
  ...r,
  result: codes[r.code]?.name ?? r.code ?? '',
  photo: r.photo ? 'Yes' : 'No',
  checked_at: formatTime(r.updated_at),
  status: STATUS_NAMES[r.status],
  sent_back: r.sent_back ? 'Yes' : '',
  tags: r.tags ?? '',
  notes: r.notes ?? '',
});

export async function toXlsx({ rows, stations, codes, title, subtitle, formatTime }) {
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();

  const ws = wb.addWorksheet('Checked items', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLUMNS;
  for (const r of rows) {
    const row = ws.addRow(Object.fromEntries(Object.entries(flat(r, formatTime, codes)).map(([k, v]) => [k, safe(v)])));
    const fill = FILL[codes[r.code]?.color] ?? FILL.amber;
    for (const key of ['code', 'result']) row.getCell(key).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    row.alignment = { vertical: 'top', wrapText: true };
  }
  styleHeader(ws, COLUMNS.length);

  const sum = wb.addWorksheet('Stations', { views: [{ state: 'frozen', ySplit: 1 }] });
  sum.columns = [
    { header: 'Date', key: 'date', width: 12 },
    { header: 'Shift', key: 'shift', width: 7 },
    { header: 'Station', key: 'station', width: 34 },
    { header: 'Review', key: 'status', width: 20 },
    { header: 'Items checked', key: 'done', width: 14 },
    { header: 'Flagged', key: 'flagged', width: 10 },
    { header: 'Times sent back', key: 'sent_back', width: 16 },
    { header: 'Submitted by', key: 'submitted_by', width: 18 },
    { header: 'Submitted at', key: 'submitted_at', width: 18 },
    { header: 'Verified by', key: 'verified_by', width: 18 },
    { header: 'Verified at', key: 'verified_at', width: 18 },
    { header: 'Manager note', key: 'manager_note', width: 40 },
  ];
  for (const s of stations) {
    sum.addRow({ ...s, status: STATUS_NAMES[s.status], submitted_at: formatTime(s.submitted_at), verified_at: formatTime(s.verified_at), manager_note: safe(s.manager_note) });
  }
  styleHeader(sum, sum.columns.length);

  const info = wb.addWorksheet('About');
  info.columns = [{ width: 18 }, { width: 70 }];
  info.addRows([[title], ['Range', subtitle], ['Rows', rows.length], [], ['Code', 'Meaning', 'Note'], ...Object.values(codes).map((c) => [c.code, c.name, c.hint])]);
  info.getColumn(3).width = 40;
  info.getRow(1).font = { bold: true, size: 14 };
  info.getRow(5).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function styleHeader(ws, count) {
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };
  head.alignment = { vertical: 'middle' };
  head.height = 20;
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: count } };
}

export function toCsv({ rows, codes, formatTime }) {
  const cell = (v) => `"${String(safe(v ?? '')).replace(/"/g, '""')}"`;
  const lines = [COLUMNS.map((c) => cell(c.header)).join(',')];
  for (const r of rows) {
    const f = flat(r, formatTime, codes);
    lines.push(COLUMNS.map((c) => cell(f[c.key])).join(','));
  }
  return '\ufeff' + lines.join('\r\n');
}

// The built-in PDF fonts cover Western European text only; swap what they cannot draw.
const pdfText = (v) =>
  String(v ?? '')
    .replace(/[\u02da\u00ba]/g, '°')
    .replace(/⅛/g, '1/8')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\x20-\x7e\u00a0-\u00ff\u2013\u2014\u2022]/g, '?');

export function toPdf({ rows, codes, title, subtitle, filters, truncated, formatTime }) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28, bufferPages: true });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = doc.page.margins.left;
  const width = doc.page.width - left * 2;
  const bottom = doc.page.height - 34;
  const cols = [
    { h: 'Date', w: 0.075, v: (r) => r.date },
    { h: 'Shift', w: 0.04, v: (r) => r.shift },
    { h: 'Station', w: 0.17, v: (r) => r.station },
    { h: 'Item', w: 0.2, v: (r) => r.item },
    { h: 'Result', w: 0.11, v: (r) => codes[r.code]?.name ?? r.code ?? '' },
    { h: 'Comment and notes', w: 0.2, v: (r) => [r.comment, r.notes, r.tags && `[${r.tags}]`].filter(Boolean).join('\n') },
    { h: 'Checked by', w: 0.105, v: (r) => `${r.checked_by ?? ''}\n${formatTime(r.updated_at)}` },
    { h: 'Review', w: 0.1, v: (r) => STATUS_NAMES[r.status] + (r.sent_back && r.status !== 'rejected' ? '\n(was sent back)' : '') },
  ].map((c) => ({ ...c, w: c.w * width }));
  const PAD = 4;

  const header = () => {
    let x = left;
    const y = doc.y;
    doc.rect(left, y, width, 18).fill('#047857');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8);
    for (const c of cols) {
      doc.text(c.h, x + PAD, y + 5.5, { width: c.w - PAD * 2, lineBreak: false });
      x += c.w;
    }
    doc.y = y + 18;
  };

  doc.fillColor('#1c1917').font('Helvetica-Bold').fontSize(16).text(pdfText(title), left, 28);
  doc.font('Helvetica').fontSize(9).fillColor('#57534e').text(pdfText(subtitle));
  if (filters) doc.text(pdfText(`Filters: ${filters}`));
  const issues = rows.filter((r) => r.code !== 'OK').length;
  doc.text(`${rows.length} checked item${rows.length === 1 ? '' : 's'}, ${issues} with an issue${truncated ? `. Only the first ${rows.length} rows are shown; use the Excel download for everything.` : ''}`);
  doc.moveDown(0.6);
  header();

  doc.font('Helvetica').fontSize(8);
  rows.forEach((r, n) => {
    const texts = cols.map((c) => pdfText(c.v(r)));
    const h = Math.max(...texts.map((t, i) => doc.heightOfString(t, { width: cols[i].w - PAD * 2 }))) + PAD * 2;
    if (doc.y + h > bottom) {
      doc.addPage();
      doc.y = 28;
      header();
      doc.font('Helvetica').fontSize(8);
    }
    const y = doc.y;
    if (r.code !== 'OK') doc.rect(left, y, width, h).fill(PDF_FILL[codes[r.code]?.color] ?? PDF_FILL.amber);
    else if (n % 2) doc.rect(left, y, width, h).fill('#f5f5f4');
    let x = left;
    texts.forEach((t, i) => {
      doc.fillColor('#1c1917').font(i === 4 && r.code !== 'OK' ? 'Helvetica-Bold' : 'Helvetica').text(t, x + PAD, y + PAD, { width: cols[i].w - PAD * 2 });
      x += cols[i].w;
    });
    doc.y = y + h;
  });
  if (!rows.length) doc.fillColor('#57534e').text('Nothing matches these filters.', left, doc.y + 12);

  const pages = doc.bufferedPageRange().count;
  for (let i = 0; i < pages; i++) {
    doc.switchToPage(i);
    doc.font('Helvetica').fontSize(8).fillColor('#78716c').text(`Page ${i + 1} of ${pages}`, left, doc.page.height - 24, { width, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}
