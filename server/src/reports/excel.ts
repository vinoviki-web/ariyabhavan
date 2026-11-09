import ExcelJS from 'exceljs';
import type { ReportWithComparison, TokenRow } from './service.js';

const KIND_LABEL = { DAY: 'Daily report', WEEK: 'Weekly report', MONTH: 'Monthly report' } as const;

function sheet(wb: ExcelJS.Workbook, name: string, columns: { header: string; key: string; width: number }[], rows: object[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns;
  ws.getRow(1).font = { bold: true };
  ws.addRows(rows);
  return ws;
}

/** Excel workbook for a report (Q63): Summary, Tokens, Hourly, Tables, Staff, and Days for weeks/months. */
export async function reportToExcel(r: ReportWithComparison, tokens: TokenRow[], restaurant: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Arya Bhavan Queue';
  wb.created = new Date(r.generatedAt);

  const summary = wb.addWorksheet('Summary');
  summary.columns = [
    { key: 'label', width: 42 },
    { key: 'value', width: 18 },
    { key: 'extra', width: 18 },
  ];
  const title = summary.addRow([`${restaurant} — ${KIND_LABEL[r.kind]}`]);
  title.font = { bold: true, size: 14 };
  summary.addRow([r.start === r.end ? r.start : `${r.start} to ${r.end}`]);
  summary.addRow([]);
  const section = (name: string) => (summary.addRow([name]).font = { bold: true });
  const line = (label: string, value: unknown, extra?: unknown) => summary.addRow([label, value ?? '—', extra ?? '']);

  section('Customers');
  line('Parties served', r.customers.parties);
  line('People served', r.customers.people);
  line('Served via WhatsApp (parties)', r.customers.byChannel.WHATSAPP.parties);
  line('Served as walk-ins (parties)', r.customers.byChannel.WALKIN.parties);
  line('Served from paper entries (parties)', r.customers.byChannel.OFFLINE.parties);
  summary.addRow([]);
  section('Tokens');
  line('Tokens registered', r.tokens.registered);
  line('Completed', r.tokens.completed);
  line('Cancelled', r.tokens.cancelled);
  line('  by the customer on WhatsApp', r.tokens.cancelledByCustomer);
  line('  by staff', r.tokens.cancelledByStaff);
  line('  of which no-shows', r.tokens.noShows);
  line('Still active when this report was made', r.tokens.stillActive);
  for (const c of r.tokens.cancelReasons) line(`  Reason: ${c.reason}`, c.count);
  summary.addRow([]);
  section('Waiting time (minutes, joining to seated)');
  line('All parties: average / longest', r.waits.overall.avg, r.waits.overall.max);
  for (const w of r.waits.bySize) line(`  ${w.group} people: average / longest (${w.count} parties)`, w.avg, w.max);
  summary.addRow([]);
  section('Tables');
  line('Seat use %', r.tables.seatUsePct);
  line('Table use %', r.tables.tableUsePct);
  line('Open minutes counted', r.tables.openMinutes);
  summary.addRow([]);
  section('Sharing');
  line('Groups of 1–3', r.sharing.smallGroups);
  line('Agreed to share', r.sharing.agreed, `${r.sharing.agreedPct}%`);
  line('Seated on one side of a table', r.sharing.seatedOnSide);
  line('Extra parties seated thanks to sharing', r.sharing.extraParties);
  summary.addRow([]);
  section('Queue');
  line('Longest queue (parties waiting)', r.queue.peakLength, r.queue.peakAt ? `at ${r.queue.peakAt}${r.kind === 'DAY' ? '' : ` on ${r.queue.peakDate}`}` : '');
  if (r.busiest.hour) line('Busiest hour for arrivals', `${String(r.busiest.hour.hour).padStart(2, '0')}:00`, `${r.busiest.hour.arrivals} arrivals`);
  if (r.busiest.day) line('Busiest day', r.busiest.day.date, `${r.busiest.day.parties} parties served`);
  if (r.previous) {
    summary.addRow([]);
    section(`Compared with ${r.previous.start} to ${r.previous.end}`);
    const p = r.previous.headline;
    line('Parties served: now / before', r.customers.parties, p.parties);
    line('People served: now / before', r.customers.people, p.people);
    line('Cancelled: now / before', r.tokens.cancelled, p.cancelled);
    line('Average wait (min): now / before', r.waits.overall.avg, p.avgWait);
    line('Seat use %: now / before', r.tables.seatUsePct, p.seatUsePct);
  }

  sheet(
    wb,
    'Tokens',
    [
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Token', key: 'token', width: 8 },
      { header: 'Source', key: 'source', width: 10 },
      { header: 'Phone (masked)', key: 'phone', width: 18 },
      { header: 'People', key: 'partySize', width: 8 },
      { header: 'Size group', key: 'sizeGroup', width: 10 },
      { header: 'Sharing', key: 'sharing', width: 9 },
      { header: 'Joined', key: 'joined', width: 8 },
      { header: 'Seated', key: 'seated', width: 8 },
      { header: 'Left', key: 'left', width: 8 },
      { header: 'Wait (min)', key: 'waitMinutes', width: 10 },
      { header: 'Table', key: 'tables', width: 10 },
      { header: 'Outcome', key: 'outcome', width: 22 },
      { header: 'Cancel reason', key: 'cancelReason', width: 28 },
    ],
    tokens,
  );
  sheet(wb, 'Hourly', [{ header: 'Hour', key: 'label', width: 8 }, { header: 'Arrivals', key: 'arrivals', width: 10 }], r.arrivalsByHour.map((h) => ({ label: `${String(h.hour).padStart(2, '0')}:00`, arrivals: h.arrivals })));
  if (r.queue.timeline.length) {
    sheet(wb, 'Queue', [{ header: 'Time', key: 'time', width: 8 }, { header: 'Parties waiting', key: 'waiting', width: 16 }], r.queue.timeline);
  }
  sheet(
    wb,
    'Tables',
    [
      { header: 'Table', key: 'number', width: 8 },
      { header: 'Seats', key: 'capacity', width: 8 },
      { header: 'Parties seated', key: 'parties', width: 14 },
      { header: 'Minutes in use', key: 'minutesInUse', width: 14 },
      { header: 'Use %', key: 'usePct', width: 8 },
    ],
    r.tables.perTable,
  );
  sheet(
    wb,
    'Staff',
    [
      { header: 'Staff', key: 'name', width: 20 },
      { header: 'Walk-ins registered', key: 'registered', width: 18 },
      { header: 'Suggestions confirmed', key: 'confirmed', width: 20 },
      { header: 'Tables given by hand', key: 'manual', width: 19 },
      { header: 'Suggestions skipped', key: 'skipped', width: 18 },
      { header: 'Parties seated', key: 'seated', width: 14 },
      { header: 'Cancellations', key: 'cancelled', width: 13 },
      { header: 'Moves', key: 'moved', width: 8 },
      { header: 'Tables freed', key: 'freed', width: 12 },
      { header: 'Warnings overridden', key: 'overrides', width: 18 },
    ],
    r.staff,
  );
  if (r.daily.length) {
    sheet(
      wb,
      'Days',
      [
        { header: 'Date', key: 'date', width: 12 },
        { header: 'Parties served', key: 'parties', width: 14 },
        { header: 'People served', key: 'people', width: 14 },
        { header: 'Cancelled', key: 'cancelled', width: 10 },
        { header: 'Average wait (min)', key: 'avgWait', width: 18 },
      ],
      r.daily,
    );
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
