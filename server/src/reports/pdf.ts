import PDFDocument from 'pdfkit';
import type { ReportWithComparison } from './service.js';

const KIND_LABEL = { DAY: 'Daily report', WEEK: 'Weekly report', MONTH: 'Monthly report' } as const;
const INK = '#1f2933';
const MUTED = '#6b7280';
const ACCENT = '#0f766e';
const RULE = '#d1d5db';

const fmt = (v: number | null | undefined, suffix = '') => (v === null || v === undefined ? '—' : `${v}${suffix}`);

/** A printable summary of a report (Q63), A4, English. Uses PDF built-in fonts, so no font files are needed. */
export function reportToPdf(r: ReportWithComparison, restaurant: string): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `${restaurant} ${KIND_LABEL[r.kind]} ${r.start}` } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const ensureSpace = (h: number) => {
    if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
  };
  const heading = (text: string) => {
    ensureSpace(60);
    doc.moveDown(0.8).font('Helvetica-Bold').fontSize(12).fillColor(INK).text(text, left);
    doc.moveTo(left, doc.y + 2).lineTo(left + width, doc.y + 2).strokeColor(RULE).lineWidth(0.5).stroke();
    doc.moveDown(0.5);
  };
  const table = (headers: string[], rows: (string | number)[][], widths: number[]) => {
    const rowH = 16;
    const draw = (cells: (string | number)[], bold: boolean) => {
      ensureSpace(rowH);
      const y = doc.y;
      let x = left;
      cells.forEach((c, i) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(bold ? MUTED : INK)
          .text(String(c), x, y, { width: widths[i]! - 6, align: i === 0 ? 'left' : 'right', lineBreak: false, ellipsis: true });
        x += widths[i]!;
      });
      doc.y = y + rowH;
    };
    draw(headers, true);
    for (const row of rows) draw(row, false);
    doc.x = left;
  };

  // Title
  doc.font('Helvetica-Bold').fontSize(18).fillColor(INK).text(restaurant, left);
  doc.font('Helvetica').fontSize(11).fillColor(MUTED)
    .text(`${KIND_LABEL[r.kind]} · ${r.start === r.end ? r.start : `${r.start} to ${r.end}`} · opening hours ${r.hours.open}–${r.hours.close}`);
  doc.moveDown(1);

  // Headline numbers
  const tiles: [string, string][] = [
    ['Parties served', fmt(r.customers.parties)],
    ['People served', fmt(r.customers.people)],
    ['Average wait', fmt(r.waits.overall.avg, ' min')],
    ['Seat use', fmt(r.tables.seatUsePct, '%')],
    ['Cancelled', fmt(r.tokens.cancelled)],
    ['Longest queue', fmt(r.queue.peakLength, ' parties')],
  ];
  const tileW = width / 3;
  const top = doc.y;
  tiles.forEach(([label, value], i) => {
    const x = left + (i % 3) * tileW;
    const y = top + Math.floor(i / 3) * 48;
    doc.roundedRect(x + 2, y, tileW - 8, 42, 4).strokeColor(RULE).lineWidth(0.5).stroke();
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(label, x + 10, y + 7, { width: tileW - 24 });
    doc.font('Helvetica-Bold').fontSize(15).fillColor(INK).text(value, x + 10, y + 19, { width: tileW - 24 });
  });
  doc.y = top + 100;
  doc.x = left;

  if (r.previous) {
    const p = r.previous.headline;
    doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(
      `Previous period (${r.previous.start} to ${r.previous.end}): ${p.parties} parties, ${p.people} people, ${p.cancelled} cancelled, average wait ${fmt(p.avgWait, ' min')}, seat use ${fmt(p.seatUsePct, '%')}.`,
      left,
      doc.y,
      { width },
    );
  }

  // Arrivals by hour: a bar chart
  heading('Arrivals by hour');
  const hours = r.arrivalsByHour;
  const chartH = 90;
  ensureSpace(chartH + 30);
  const chartTop = doc.y;
  const max = Math.max(1, ...hours.map((h) => h.arrivals));
  const barW = width / Math.max(hours.length, 1);
  hours.forEach((h, i) => {
    const bh = (h.arrivals / max) * chartH;
    const x = left + i * barW;
    if (h.arrivals > 0) {
      doc.rect(x + 2, chartTop + chartH - bh, barW - 4, bh).fill(ACCENT);
      doc.font('Helvetica').fontSize(7).fillColor(INK).text(String(h.arrivals), x, chartTop + chartH - bh - 9, { width: barW, align: 'center' });
    }
    doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(String(h.hour).padStart(2, '0'), x, chartTop + chartH + 3, { width: barW, align: 'center' });
  });
  doc.y = chartTop + chartH + 18;
  doc.x = left;

  heading('Customers and tokens');
  table(
    ['', 'Parties', 'People'],
    [
      ['Served via WhatsApp', r.customers.byChannel.WHATSAPP.parties, r.customers.byChannel.WHATSAPP.people],
      ['Served as walk-ins', r.customers.byChannel.WALKIN.parties, r.customers.byChannel.WALKIN.people],
      ['Served from paper entries', r.customers.byChannel.OFFLINE.parties, r.customers.byChannel.OFFLINE.people],
    ],
    [width * 0.6, width * 0.2, width * 0.2],
  );
  doc.moveDown(0.5);
  table(
    ['Tokens', 'Count'],
    [
      ['Registered', r.tokens.registered],
      ['Completed', r.tokens.completed],
      ['Cancelled by the customer on WhatsApp', r.tokens.cancelledByCustomer],
      ['Cancelled by staff', r.tokens.cancelledByStaff],
      ['  of which no-shows', r.tokens.noShows],
      ['Still active when this report was made', r.tokens.stillActive],
      ...r.tokens.cancelReasons.map((c) => [`Reason: ${c.reason}`, c.count] as [string, number]),
    ],
    [width * 0.8, width * 0.2],
  );

  heading('Waiting time (joining to seated)');
  table(
    ['Party size', 'Parties', 'Average (min)', 'Median (min)', 'Longest (min)'],
    [
      ['All', r.waits.overall.count, fmt(r.waits.overall.avg), fmt(r.waits.overall.median), fmt(r.waits.overall.max)],
      ...r.waits.bySize.map((w) => [`${w.group} people`, w.count, fmt(w.avg), fmt(w.median), fmt(w.max)]),
    ],
    [width * 0.28, width * 0.18, width * 0.18, width * 0.18, width * 0.18],
  );

  heading('Tables and sharing');
  table(
    ['', 'Value'],
    [
      ['Seat use (people x minutes, of all seats x opening minutes)', `${r.tables.seatUsePct}%`],
      ['Table use (minutes with anyone seated, of opening minutes)', `${r.tables.tableUsePct}%`],
      ['Groups of 1–3 who agreed to share', `${r.sharing.agreed} of ${r.sharing.smallGroups} (${r.sharing.agreedPct}%)`],
      ['Parties seated on one side of a table', r.sharing.seatedOnSide],
      ['Extra parties seated thanks to sharing', r.sharing.extraParties],
    ],
    [width * 0.75, width * 0.25],
  );
  const used = [...r.tables.perTable].sort((a, b) => b.usePct - a.usePct);
  if (used.length) {
    doc.moveDown(0.5);
    const pick = [...used.slice(0, 5), ...used.slice(-3).filter((t) => !used.slice(0, 5).includes(t))];
    table(
      ['Busiest and quietest tables', 'Seats', 'Parties', 'Use %'],
      pick.map((t) => [`Table ${t.number}`, t.capacity, t.parties, `${t.usePct}%`]),
      [width * 0.55, width * 0.15, width * 0.15, width * 0.15],
    );
  }

  if (r.daily.length) {
    heading('Day by day');
    table(
      ['Date', 'Parties', 'People', 'Cancelled', 'Average wait (min)'],
      r.daily.map((d) => [d.date, d.parties, d.people, d.cancelled, fmt(d.avgWait)]),
      [width * 0.28, width * 0.18, width * 0.18, width * 0.18, width * 0.18],
    );
  }

  if (r.staff.length) {
    heading('Staff activity');
    table(
      ['Staff', 'Walk-ins', 'Confirmed', 'By hand', 'Skipped', 'Seated', 'Cancelled', 'Overrides'],
      r.staff.map((s) => [s.name, s.registered, s.confirmed, s.manual, s.skipped, s.seated, s.cancelled, s.overrides]),
      [width * 0.23, ...Array(7).fill(width * 0.11)],
    );
    doc.moveDown(0.3).font('Helvetica').fontSize(8).fillColor(MUTED).text('Activity counts, not a ranking.', left);
  }

  doc.moveDown(1).font('Helvetica').fontSize(8).fillColor(MUTED)
    .text(`Generated ${new Date(r.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} by Arya Bhavan Queue.`, left);
  doc.end();
  return done;
}
