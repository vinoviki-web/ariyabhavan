import {
  Alert,
  Badge,
  Button,
  Grid,
  Group,
  Modal,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type PaperEntryInput, type PlacementInput } from '../api';
import { showError } from '../floor/actions';
import { seatOptions } from '../floor/SeatPicker';
import { useFloor } from '../floor/useFloor';

type Outcome = 'WAITING' | 'SEATED' | 'LEFT' | 'CANCELLED';
type Duplicate = { existing: { number: number; source: string; status: string; joinedAt: string }; suggestion: 'KEEP_EXISTING' | 'KEEP_PAPER' };

const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const nowHhmm = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
/** "19:35" today, in IST, as an ISO timestamp. */
const atToday = (hhmm: string) => new Date(`${todayIst()}T${hhmm}:00+05:30`).toISOString();
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
const SOURCE = { WHATSAPP: 'WhatsApp', WALKIN: 'walk-in', OFFLINE: 'paper' } as Record<string, string>;
const nextRef = (refs: (string | null)[]) => {
  const max = Math.max(0, ...refs.map((r) => Number(/(\d+)/.exec(r ?? '')?.[1] ?? 0)));
  return `P-${String(max + 1).padStart(2, '0')}`;
};

/**
 * After an outage: type in each row of the paper queue sheet (Q66, Q67).
 * The system orders people by when they really came, checks tables are free
 * before seating anyone, and asks before touching a possible duplicate.
 */
export function PaperScreen() {
  const queryClient = useQueryClient();
  const { floor } = useFloor();
  const entries = useQuery({ queryKey: ['paper'], queryFn: async () => (await api.paperEntries()).entries });

  const [paperRef, setPaperRef] = useState('');
  const [came, setCame] = useState(nowHhmm());
  const [phone, setPhone] = useState('');
  const [people, setPeople] = useState<number | string>(2);
  const [sharing, setSharing] = useState(false);
  const [name, setName] = useState('');
  const [outcome, setOutcome] = useState<Outcome>('WAITING');
  const [seat, setSeat] = useState<string | null>(null);
  const [seatedAt, setSeatedAt] = useState('');
  const [leftAt, setLeftAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [duplicate, setDuplicate] = useState<Duplicate | null>(null);

  const size = Number(people) || 1;
  const ref = paperRef || nextRef(entries.data?.map((e) => e.paperRef) ?? []);
  // For someone still eating: only seats free right now. For history: any table.
  const freeSeats = floor.data ? seatOptions(floor.data, { id: '', partySize: size, sharing: size <= 3 && sharing }) : [];
  const anyTable = floor.data?.tables.map((t) => ({ value: `${t.id}:WHOLE`, label: `Table ${t.number}` })) ?? [];
  const placements = (): PlacementInput[] =>
    seat ? [{ tableId: Number(seat.split(':')[0]), placement: seat.split(':')[1] as PlacementInput['placement'] }] : [];

  const body = (resolveDuplicate?: PaperEntryInput['resolveDuplicate']): PaperEntryInput => ({
    paperRef: ref,
    arrivedAt: atToday(came),
    phone,
    partySize: size,
    sharing: size <= 3 && sharing,
    name: name.trim() || undefined,
    outcome:
      outcome === 'SEATED'
        ? { kind: 'SEATED', placements: placements(), seatedAt: atToday(seatedAt || came) }
        : outcome === 'LEFT'
          ? { kind: 'LEFT', placements: placements(), seatedAt: atToday(seatedAt || came), leftAt: atToday(leftAt || nowHhmm()) }
          : outcome === 'CANCELLED'
            ? { kind: 'CANCELLED', ...(leftAt ? { at: atToday(leftAt) } : {}) }
            : { kind: 'WAITING' },
    resolveDuplicate,
  });

  const save = async (resolveDuplicate?: PaperEntryInput['resolveDuplicate']) => {
    setBusy(true);
    try {
      const r = await api.enterPaper(body(resolveDuplicate));
      notifications.show({
        color: 'teal',
        message: r.skipped ? `${ref} skipped: they already have token ${r.keptTokenNumber}` : `${ref} entered as token ${r.token.number}`,
      });
      setDuplicate(null);
      setPaperRef('');
      setPhone('');
      setName('');
      setSeat(null);
      setSeatedAt('');
      setLeftAt('');
      setOutcome('WAITING');
      await queryClient.invalidateQueries({ queryKey: ['paper'] });
      await queryClient.invalidateQueries({ queryKey: ['floor'] });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'POSSIBLE_DUPLICATE') setDuplicate(err.body as unknown as Duplicate);
      else showError(err);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save();
  };
  const needsSeat = outcome === 'SEATED';

  return (
    <Grid gap="md">
      <Grid.Col span={{ base: 12, md: 7 }}>
        <Stack>
          <Alert variant="light" color="blue">
            The system is back: type in each row of the paper sheet, in any order. People are queued by the time they really came.
          </Alert>
          <Paper withBorder p="md">
            <form onSubmit={submit}>
              <Stack>
                <Group grow align="flex-end">
                  <TextInput label="Paper no." value={paperRef} placeholder={ref} onChange={(e) => setPaperRef(e.currentTarget.value)} />
                  <TextInput label="Time they came" type="time" required value={came} onChange={(e) => setCame(e.currentTarget.value)} />
                </Group>
                <Group grow align="flex-end">
                  <TextInput label="Mobile" required inputMode="tel" value={phone} onChange={(e) => setPhone(e.currentTarget.value)} />
                  <NumberInput label="People" min={1} max={30} required value={people} onChange={setPeople} />
                  <Switch label="Agreed to share" checked={size <= 3 && sharing} disabled={size > 3} onChange={(e) => setSharing(e.currentTarget.checked)} mb={8} />
                </Group>
                <TextInput label="Name (optional)" value={name} onChange={(e) => setName(e.currentTarget.value)} />
                <div>
                  <Text size="sm" fw={500} mb={4}>
                    What has happened to them?
                  </Text>
                  <SegmentedControl
                    fullWidth
                    value={outcome}
                    onChange={(v) => {
                      setOutcome(v as Outcome);
                      setSeat(null);
                    }}
                    data={[
                      { value: 'WAITING', label: 'Still waiting' },
                      { value: 'SEATED', label: 'Eating now' },
                      { value: 'LEFT', label: 'Ate and left' },
                      { value: 'CANCELLED', label: 'Left, not seated' },
                    ]}
                  />
                </div>
                {(outcome === 'SEATED' || outcome === 'LEFT') && (
                  <Group grow align="flex-end">
                    <Select
                      label={needsSeat ? 'Table they are at (must be free in the system)' : 'Table they used (optional)'}
                      data={needsSeat ? freeSeats : anyTable}
                      value={seat}
                      onChange={setSeat}
                      searchable
                      required={needsSeat}
                      nothingFoundMessage="No free table fits — free it on the host screen first"
                    />
                    <TextInput label="Seated at" type="time" value={seatedAt} onChange={(e) => setSeatedAt(e.currentTarget.value)} />
                    {outcome === 'LEFT' && <TextInput label="Left at" type="time" value={leftAt} onChange={(e) => setLeftAt(e.currentTarget.value)} />}
                  </Group>
                )}
                {outcome === 'CANCELLED' && (
                  <TextInput label="Left at (optional)" type="time" value={leftAt} onChange={(e) => setLeftAt(e.currentTarget.value)} w={200} />
                )}
                <Group justify="flex-end">
                  <Button type="submit" loading={busy} disabled={!phone || (needsSeat && !seat)}>
                    Enter {ref}
                  </Button>
                </Group>
              </Stack>
            </form>
          </Paper>
        </Stack>
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 5 }}>
        <Stack>
          <Group justify="space-between">
            <Title order={5}>Entered today</Title>
            <Button component="a" href={api.paperSheetUrl()} target="_blank" variant="default" size="xs">
              Print paper sheet
            </Button>
          </Group>
          {entries.data?.length === 0 && (
            <Text size="sm" c="dimmed">
              No paper entries yet today.
            </Text>
          )}
          {!!entries.data?.length && (
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Paper</Table.Th>
                  <Table.Th>Came</Table.Th>
                  <Table.Th>Token</Table.Th>
                  <Table.Th>Now</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {entries.data.map((e) => (
                  <Table.Tr key={e.id}>
                    <Table.Td>{e.paperRef}</Table.Td>
                    <Table.Td>{clock(e.queuedAt)}</Table.Td>
                    <Table.Td>{e.number}</Table.Td>
                    <Table.Td>
                      <Badge size="sm" variant="light">
                        {e.status.toLowerCase()}
                      </Badge>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
        </Stack>
      </Grid.Col>

      <Modal opened={!!duplicate} onClose={() => setDuplicate(null)} title="Same customer twice?" centered>
        {duplicate && (
          <Stack>
            <Text size="sm">This mobile number already has a token in the system. Keep only one of them; whoever came first keeps their place.</Text>
            <Paper withBorder p="sm" style={{ borderColor: duplicate.suggestion === 'KEEP_EXISTING' ? 'var(--mantine-color-teal-filled)' : undefined }}>
              <Text fw={600}>
                Token {duplicate.existing.number} ({SOURCE[duplicate.existing.source] ?? duplicate.existing.source})
              </Text>
              <Text size="sm" c="dimmed">
                Joined {clock(duplicate.existing.joinedAt)} · {duplicate.existing.status.toLowerCase()}
              </Text>
            </Paper>
            <Paper withBorder p="sm" style={{ borderColor: duplicate.suggestion === 'KEEP_PAPER' ? 'var(--mantine-color-teal-filled)' : undefined }}>
              <Text fw={600}>Paper {ref}</Text>
              <Text size="sm" c="dimmed">Came {came}</Text>
            </Paper>
            <Text size="xs" c="dimmed">
              Suggested: keep {duplicate.suggestion === 'KEEP_EXISTING' ? `token ${duplicate.existing.number}` : `paper ${ref}`} (came first).
            </Text>
            <Group grow>
              <Button variant={duplicate.suggestion === 'KEEP_EXISTING' ? 'filled' : 'default'} loading={busy} onClick={() => save('KEEP_EXISTING')}>
                Keep token {duplicate.existing.number}
              </Button>
              <Button variant={duplicate.suggestion === 'KEEP_PAPER' ? 'filled' : 'default'} loading={busy} onClick={() => save('KEEP_PAPER')}>
                Keep paper {ref}
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Grid>
  );
}
