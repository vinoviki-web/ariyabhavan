import { Button, Group, Modal, NumberInput, SegmentedControl, Stack, Text, TextInput, Title } from '@mantine/core';
import { modals } from '@mantine/modals';
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useRun } from './actions';

const SIZES = ['1', '2', '3', '4', '5', '6', '7+'];

/** Staff register a walk-in (Q36, Q37): mobile, party size and sharing are required; name is optional. */
export function WalkInModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const run = useRun();
  const [phone, setPhone] = useState('');
  const [sizeChoice, setSizeChoice] = useState<string>('');
  const [bigSize, setBigSize] = useState<number>(8);
  const [sharing, setSharing] = useState<string>('');
  const [name, setName] = useState('');
  const [updates, setUpdates] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const partySize = sizeChoice === '7+' ? bigSize : Number(sizeChoice);
  const asksSharing = partySize >= 1 && partySize <= 3;
  const ready = /\d{10}/.test(phone.replace(/\D/g, '')) && partySize >= 1 && (!asksSharing || sharing !== '') && updates !== '';

  const reset = () => {
    setPhone('');
    setSizeChoice('');
    setSharing('');
    setName('');
    setUpdates('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    let number = 0;
    const ok = await run(async () => {
      const r = await api.registerWalkIn({
        phone,
        partySize,
        sharing: asksSharing && sharing === 'yes',
        name: name.trim() || undefined,
        // Only with the customer's yes: WhatsApp needs their consent for messages they didn't ask for.
        ...(updates === 'ta' || updates === 'en' ? { whatsappUpdates: { language: updates } } : {}),
      });
      number = r.token.number;
    });
    setBusy(false);
    if (ok) {
      reset();
      onClose();
      modals.open({
        title: 'Token given',
        centered: true,
        children: (
          <Stack align="center" gap="xs" pb="md">
            <Title order={1} size={64}>
              {number}
            </Title>
            <Text>Tell the customer: "Your token number is {number}."</Text>
          </Stack>
        ),
      });
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Register a walk-in" size="md">
      <form onSubmit={submit}>
        <Stack>
          <TextInput
            label="Mobile number"
            placeholder="98765 43210"
            inputMode="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.currentTarget.value)}
            data-autofocus
          />
          <div>
            <Text size="sm" fw={500} mb={4}>
              How many people?
            </Text>
            <SegmentedControl fullWidth data={SIZES} value={sizeChoice} onChange={setSizeChoice} />
            {sizeChoice === '7+' && (
              <NumberInput mt="xs" label="Exact number" min={7} max={30} value={bigSize} onChange={(v) => setBigSize(Number(v) || 7)} />
            )}
          </div>
          {asksSharing && (
            <div>
              <Text size="sm" fw={500} mb={4}>
                OK to share a table with another group? (own side of the table; sharing helps everyone get seated sooner)
              </Text>
              <SegmentedControl
                fullWidth
                value={sharing}
                onChange={setSharing}
                data={[
                  { value: 'yes', label: 'Yes, can share' },
                  { value: 'no', label: 'No, own table' },
                ]}
              />
            </div>
          )}
          <div>
            <Text size="sm" fw={500} mb={4}>
              Ask: "Shall we send you a WhatsApp message when your table is ready?"
            </Text>
            <SegmentedControl
              fullWidth
              value={updates}
              onChange={setUpdates}
              data={[
                { value: 'no', label: 'No' },
                { value: 'ta', label: 'Yes, Tamil' },
                { value: 'en', label: 'Yes, English' },
              ]}
            />
          </div>
          <TextInput label="Name (optional)" value={name} onChange={(e) => setName(e.currentTarget.value)} />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Close
            </Button>
            <Button type="submit" disabled={!ready} loading={busy}>
              Give token
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
