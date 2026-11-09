import PDFDocument from 'pdfkit';

const COLUMNS: [label: string, width: number][] = [
  ['Paper no.', 62],
  ['Time came', 58],
  ['Name', 120],
  ['Mobile', 110],
  ['People', 46],
  ['Share? Y/N', 58],
  ['Table / side', 72],
  ['Seated at', 58],
  ['Left at', 58],
  ['Notes', 120],
];

/**
 * A printable paper queue sheet for when the system is down (Q66). Rows are
 * pre-numbered P-01, P-02… so each customer gets a paper number at once; staff
 * type the rows in later ("Enter paper tokens"). Keep a few printed at the entrance.
 */
export function paperSheetPdf(opts: { start: number; rows: number; restaurant: string }): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28 });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = doc.page.margins.left;
  const rowH = 22;
  const perPage = Math.floor((doc.page.height - 150) / rowH);
  const total = Math.max(1, opts.rows);

  for (let page = 0; page * perPage < total; page++) {
    if (page > 0) doc.addPage();
    doc.font('Helvetica-Bold').fontSize(15).fillColor('#111').text(`${opts.restaurant} — paper queue sheet`, left, 28);
    doc.font('Helvetica').fontSize(9).fillColor('#444')
      .text('Use only when the system is down. Give each customer the paper number. When the system is back, type every row in under "Enter paper tokens".', left, 48)
      .text('Date: ____________________     Staff: ____________________', left, 62);

    let y = 84;
    let x = left;
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111');
    for (const [label, w] of COLUMNS) {
      doc.rect(x, y, w, rowH).lineWidth(0.6).strokeColor('#444').stroke();
      doc.text(label, x + 4, y + 7, { width: w - 8 });
      x += w;
    }
    y += rowH;
    const first = page * perPage;
    for (let i = first; i < Math.min(total, first + perPage); i++) {
      x = left;
      COLUMNS.forEach(([, w], c) => {
        doc.rect(x, y, w, rowH).lineWidth(0.4).strokeColor('#777').stroke();
        if (c === 0) doc.font('Helvetica-Bold').fontSize(10).fillColor('#111').text(`P-${String(opts.start + i).padStart(2, '0')}`, x + 6, y + 6);
        x += w;
      });
      y += rowH;
    }
  }
  doc.end();
  return done;
}
