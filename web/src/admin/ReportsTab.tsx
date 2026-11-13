import { AreaChart, BarChart } from '@mantine/charts';
import { Badge, Group, SimpleGrid, Stack, Table, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, type Report, type ReportKind } from '../api';

const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const shift = (date: string, kind: ReportKind, dir: -1 | 1) => {
  const d = new Date(`${date}T00:00:00Z`);
  if (kind === 'day') d.setUTCDate(d.getUTCDate() + dir);
  if (kind === 'week') d.setUTCDate(d.getUTCDate() + 7 * dir);
  if (kind === 'month') d.setUTCMonth(d.getUTCMonth() + dir, 1);
  return d.toISOString().slice(0, 10);
};
const fmt = (v: number | null | undefined, suffix = '') => (v === null || v === undefined ? '—' : `${v}${suffix}`);

function Tile({ label, value, before, now }: { label: string; value: string; before?: string; now?: number | null }) {
  const prev = before !== undefined ? Number.parseFloat(before) : NaN;
  const delta = now !== undefined && now !== null && !Number.isNaN(prev) ? Math.round((now - prev) * 10) / 10 : null;
  return (
    <div className="rp-tile">
      <span className="rp-tile__label">{label}</span>
      <span className="rp-tile__value">{value}</span>
      {before !== undefined && (
        <span className="rp-tile__before">
          {delta !== null && delta !== 0 ? `${delta > 0 ? '+' : ''}${delta} · ` : ''}before: {before}
        </span>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="ad-card">
      <div className="ad-card__head">
        <h3 className="ad-card__title">{title}</h3>
      </div>
      <div className="ad-card__body" style={{ paddingTop: 0 }}>
        {children}
      </div>
    </section>
  );
}

function ReportView({ r }: { r: Report }) {
  const p = r.previous?.headline;
  const hourly = r.arrivalsByHour.map((h) => ({ hour: `${String(h.hour).padStart(2, '0')}`, Arrivals: h.arrivals }));
  const waits = r.waits.bySize.map((w) => ({ group: `${w.group} people`, 'Average wait (min)': w.avg ?? 0, 'Longest (min)': w.max ?? 0 }));
  const usage = [...r.tables.perTable].sort((a, b) => b.usePct - a.usePct);

  return (
    <Stack>
      <div className="rp-tiles ab-tabular">
        <Tile label="Parties served" value={fmt(r.customers.parties)} now={r.customers.parties} before={p ? fmt(p.parties) : undefined} />
        <Tile label="People served" value={fmt(r.customers.people)} now={r.customers.people} before={p ? fmt(p.people) : undefined} />
        <Tile label="Average wait" value={fmt(r.waits.overall.avg, ' min')} now={r.waits.overall.avg} before={p ? fmt(p.avgWait, ' min') : undefined} />
        <Tile label="Seat use" value={fmt(r.tables.seatUsePct, '%')} now={r.tables.seatUsePct} before={p ? fmt(p.seatUsePct, '%') : undefined} />
        <Tile label="Cancelled" value={fmt(r.tokens.cancelled)} now={r.tokens.cancelled} before={p ? fmt(p.cancelled) : undefined} />
        <Tile label="Longest queue" value={`${r.queue.peakLength} parties`} />
      </div>
      {r.previous && (
        <Text size="xs" c="dimmed">
          "before" = {r.previous.start} to {r.previous.end}
        </Text>
      )}

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Section title="Arrivals by hour">
          <BarChart h={200} data={hourly} dataKey="hour" series={[{ name: 'Arrivals', color: 'brand.6' }]} tickLine="y" />
          {r.busiest.hour && (
            <Text size="sm" c="dimmed" mt="xs">
              Busiest hour: {String(r.busiest.hour.hour).padStart(2, '0')}:00 ({r.busiest.hour.arrivals} arrivals)
            </Text>
          )}
        </Section>
        {r.kind === 'DAY' ? (
          <Section title="Parties waiting through the day">
            <AreaChart h={200} data={r.queue.timeline} dataKey="time" series={[{ name: 'waiting', label: 'Waiting', color: '#B8751A' }]} curveType="step" tickLine="y" withDots={false} />
            <Text size="sm" c="dimmed" mt="xs">
              Longest queue: {r.queue.peakLength} parties{r.queue.peakAt ? ` at ${r.queue.peakAt}` : ''}
            </Text>
          </Section>
        ) : (
          <Section title="Parties served by day">
            <BarChart h={200} data={r.daily.map((d) => ({ day: d.date.slice(5), Parties: d.parties }))} dataKey="day" series={[{ name: 'Parties', color: 'brand.6' }]} tickLine="y" />
            {r.busiest.day && (
              <Text size="sm" c="dimmed" mt="xs">
                Busiest day: {r.busiest.day.date} ({r.busiest.day.parties} parties)
              </Text>
            )}
          </Section>
        )}
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Section title="Waiting time by party size">
          <BarChart h={200} data={waits} dataKey="group" series={[{ name: 'Average wait (min)', color: 'brand.6' }, { name: 'Longest (min)', color: '#1E2320' }]} tickLine="y" withLegend />
        </Section>
        <Section title="Customers and tokens">
          <Table>
            <Table.Tbody>
              <Table.Tr><Table.Td>Served via WhatsApp</Table.Td><Table.Td ta="right">{r.customers.byChannel.WHATSAPP.parties} parties · {r.customers.byChannel.WHATSAPP.people} people</Table.Td></Table.Tr>
              <Table.Tr><Table.Td>Served as walk-ins</Table.Td><Table.Td ta="right">{r.customers.byChannel.WALKIN.parties} parties · {r.customers.byChannel.WALKIN.people} people</Table.Td></Table.Tr>
              <Table.Tr><Table.Td>Served from paper entries</Table.Td><Table.Td ta="right">{r.customers.byChannel.OFFLINE.parties} parties</Table.Td></Table.Tr>
              <Table.Tr><Table.Td>Tokens registered</Table.Td><Table.Td ta="right">{r.tokens.registered}</Table.Td></Table.Tr>
              <Table.Tr><Table.Td>Cancelled by the customer on WhatsApp</Table.Td><Table.Td ta="right">{r.tokens.cancelledByCustomer}</Table.Td></Table.Tr>
              <Table.Tr><Table.Td>Cancelled by staff (no-shows: {r.tokens.noShows})</Table.Td><Table.Td ta="right">{r.tokens.cancelledByStaff}</Table.Td></Table.Tr>
              {r.tokens.cancelReasons.map((c) => (
                <Table.Tr key={c.reason}><Table.Td pl="lg"><Text size="sm" c="dimmed">{c.reason}</Text></Table.Td><Table.Td ta="right">{c.count}</Table.Td></Table.Tr>
              ))}
              {r.tokens.stillActive > 0 && <Table.Tr><Table.Td>Still active when this report was made</Table.Td><Table.Td ta="right">{r.tokens.stillActive}</Table.Td></Table.Tr>}
            </Table.Tbody>
          </Table>
        </Section>
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Section title="Tables and sharing">
          <Table>
            <Table.Tbody>
              <Table.Tr><Table.Td>Seat use (people × minutes, of all {r.tables.seats} seats)</Table.Td><Table.Td ta="right">{r.tables.seatUsePct}%</Table.Td></Table.Tr>
              <Table.Tr><Table.Td>Table use (minutes with anyone seated)</Table.Td><Table.Td ta="right">{r.tables.tableUsePct}%</Table.Td></Table.Tr>
              <Table.Tr><Table.Td>Groups of 1–3 who agreed to share</Table.Td><Table.Td ta="right">{r.sharing.agreed} of {r.sharing.smallGroups} ({r.sharing.agreedPct}%)</Table.Td></Table.Tr>
              <Table.Tr><Table.Td>Parties seated on one side of a table</Table.Td><Table.Td ta="right">{r.sharing.seatedOnSide}</Table.Td></Table.Tr>
              <Table.Tr><Table.Td>Extra parties seated thanks to sharing</Table.Td><Table.Td ta="right">{r.sharing.extraParties}</Table.Td></Table.Tr>
            </Table.Tbody>
          </Table>
          <Text size="sm" fw={600} mt="md" mb={4}>
            Busiest tables
          </Text>
          <Group gap="xs">
            {usage.slice(0, 6).map((t) => (
              <Badge key={t.number} variant="light">
                Table {t.number}: {t.usePct}%
              </Badge>
            ))}
          </Group>
        </Section>
        <Section title="Staff activity">
          {r.staff.length === 0 ? (
            <Text size="sm" c="dimmed">No staff actions in this period.</Text>
          ) : (
            <Table.ScrollContainer minWidth={420}>
              <Table>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Staff</Table.Th>
                    <Table.Th ta="right">Walk-ins</Table.Th>
                    <Table.Th ta="right">Confirmed</Table.Th>
                    <Table.Th ta="right">By hand</Table.Th>
                    <Table.Th ta="right">Skipped</Table.Th>
                    <Table.Th ta="right">Seated</Table.Th>
                    <Table.Th ta="right">Cancelled</Table.Th>
                    <Table.Th ta="right">Overrides</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {r.staff.map((s) => (
                    <Table.Tr key={s.name}>
                      <Table.Td>{s.name}</Table.Td>
                      <Table.Td ta="right">{s.registered}</Table.Td>
                      <Table.Td ta="right">{s.confirmed}</Table.Td>
                      <Table.Td ta="right">{s.manual}</Table.Td>
                      <Table.Td ta="right">{s.skipped}</Table.Td>
                      <Table.Td ta="right">{s.seated}</Table.Td>
                      <Table.Td ta="right">{s.cancelled}</Table.Td>
                      <Table.Td ta="right">{s.overrides}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
          <Text size="xs" c="dimmed" mt="xs">
            Activity counts, not a ranking.
          </Text>
        </Section>
      </SimpleGrid>
    </Stack>
  );
}

/** Day / week / month reports with PDF and Excel downloads (Q62–Q64). Same report call and downloads as before. */
export function ReportsTab() {
  const [kind, setKind] = useState<ReportKind>('day');
  const [date, setDate] = useState(todayIst());
  const report = useQuery({ queryKey: ['admin', 'report', kind, date], queryFn: () => api.report(kind, date) });
  const r = report.data?.report;
  const period = r ? (r.start === r.end ? r.start : `${r.start} to ${r.end}`) : '';

  return (
    <Stack>
      <div className="rp-controls">
        <div className="wi-seg rp-kinds" role="group" aria-label="Report period">
          {(['day', 'week', 'month'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k === 'day' ? 'Day' : k === 'week' ? 'Week' : 'Month'}
            </button>
          ))}
        </div>
        <div className="rp-period">
          <button type="button" className="ab-icon-button" aria-label="Previous period" onClick={() => setDate(shift(date, kind, -1))}>
            ‹
          </button>
          <input className="ad-input rp-date" type="date" aria-label="Date in the period" value={date} onChange={(e) => e.currentTarget.value && setDate(e.currentTarget.value)} />
          <button type="button" className="ab-icon-button" aria-label="Next period" onClick={() => setDate(shift(date, kind, 1))}>
            ›
          </button>
        </div>
        {report.data && <span className={report.data.saved ? 'ad-chip-ok' : 'ab-pill ab-pill--warn'}>{report.data.saved ? 'Saved · figures final' : 'Live · not final yet'}</span>}
        <span style={{ flex: 1 }} />
        <a className={`ab-btn ad-btn${r ? '' : ' is-disabled'}`} href={r ? api.reportDownloadUrl(kind, r.start, 'pdf') : undefined} aria-disabled={!r}>
          PDF
        </a>
        <a className={`ab-btn ad-btn${r ? '' : ' is-disabled'}`} href={r ? api.reportDownloadUrl(kind, r.start, 'xlsx') : undefined} aria-disabled={!r}>
          Excel
        </a>
      </div>
      {r && (
        <span className="ad-muted" style={{ fontSize: 13 }}>
          {period} · opening hours {r.hours.open}–{r.hours.close}
        </span>
      )}
      {report.isError && (
        <div role="alert" className="ab-banner ab-banner--error">
          <span>
            <b>Could not load the report.</b> Check the connection. Saved reports are kept on the server and nothing is lost.
          </span>
        </div>
      )}
      {r && <ReportView r={r} />}
    </Stack>
  );
}
