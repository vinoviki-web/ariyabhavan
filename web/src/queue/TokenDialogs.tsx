import { useState, type FormEvent } from 'react';
import type { FloorView, PlacementInput, TokenView } from '../api';
import { people } from '../floor/format';
import { seatOptions, toPlacement } from '../floor/seats';
import { ActionModal, DialogContext, DialogFooter, DialogScroll, PartyFields, ReasonChoices, reasonOf, SeatCards, type SeatCard } from '../ui/dialog';

export type Changes = { partySize?: number; sharing?: boolean };

/** The old picker's options (seatOptions, unchanged) as option cards. */
function seatCards(floor: FloorView, token: TokenView, eff: Pick<TokenView, 'id' | 'partySize' | 'sharing'>, ignoreOwn: boolean): SeatCard[] {
  const byId = new Map(floor.tables.map((t) => [t.id, t]));
  return seatOptions(floor, eff, ignoreOwn).map((o) => {
    const [id, placement] = o.value.split(':') as [string, 'WHOLE' | 'A' | 'B'];
    const t = byId.get(Number(id))!;
    const seat = placement === 'WHOLE' ? t.whole : t.sides[placement];
    const note = seat?.token?.id === token.id ? 'Where they are now' : t.status === 'RESERVED' ? 'Held for this group' : undefined;
    return { value: o.value, title: o.label, note, side: placement };
  });
}

/** Move a party: optional size / sharing change and the new seats, then the reason (as before). */
export function MoveDialog({
  token,
  floor,
  context,
  reasons,
  onClose,
  onMove,
}: {
  token: TokenView;
  floor: FloorView;
  context: string;
  reasons: string[];
  onClose: () => void;
  onMove: (placements: PlacementInput[], changes: Changes, reason: string) => void;
}) {
  const [step, setStep] = useState<'main' | 'reason'>('main');
  const [size, setSize] = useState(token.partySize);
  const [sharing, setSharing] = useState(token.sharing);
  const [picked, setPicked] = useState<string[]>([]);
  const [choice, setChoice] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const eff = { id: token.id, partySize: size, sharing: size <= 3 && sharing };
  const big = size > 6;
  const cards = seatCards(floor, token, eff, true).filter((c) => !big || c.side === 'WHOLE');
  const chosen = picked.filter((v) => cards.some((c) => c.value === v));
  const changes: Changes = {};
  if (size !== token.partySize) changes.partySize = size;
  if (eff.sharing !== token.sharing) changes.sharing = eff.sharing;
  const seats = chosen.reduce((n, v) => n + (floor.tables.find((t) => t.id === Number(v.split(':')[0]))?.capacity ?? 0), 0);
  const reason = reasonOf(choice, other);

  const resetSeats = () => setPicked([]);
  const pick = (v: string) => setPicked(big ? (picked.includes(v) ? picked.filter((x) => x !== v) : [...picked, v]) : [v]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step === 'main') {
      if (chosen.length) setStep('reason');
      return;
    }
    if (!reason) return;
    onClose();
    onMove(chosen.map(toPlacement), changes, reason);
  };

  return (
    <ActionModal title={step === 'reason' ? `Why move token ${token.number}?` : `Move token ${token.number}`} onClose={onClose}>
      <form className="dlg-form" onSubmit={submit}>
        <DialogScroll>
          <DialogContext>{context}</DialogContext>
          {step === 'main' ? (
            <>
              <PartyFields
                size={size}
                sharing={sharing}
                original={token.partySize}
                onSize={(n) => {
                  setSize(n);
                  resetSeats();
                }}
                onSharing={(v) => {
                  setSharing(v);
                  resetSeats();
                }}
              />
              <SeatCards
                legend={big ? 'Tables to join' : 'Table'}
                cards={cards}
                picked={chosen}
                multi={big}
                onPick={pick}
                summary={
                  big
                    ? chosen.length
                      ? { text: `${chosen.length} ${chosen.length === 1 ? 'table' : 'tables'} · ${seats} seats for ${people(size)}`, short: seats < size }
                      : { text: 'Pick the tables staff will join.', short: false }
                    : undefined
                }
              />
            </>
          ) : (
            <ReasonChoices options={reasons} choice={choice} other={other} onChoice={setChoice} onOther={setOther} />
          )}
        </DialogScroll>
        <DialogFooter
          back={step === 'reason' ? 'Back' : 'Go back'}
          onBack={() => (step === 'reason' ? (setStep('main'), setChoice(null)) : onClose())}
          go={step === 'reason' ? `Move token ${token.number}` : 'Move here'}
          blocked={step === 'main' ? chosen.length === 0 : !reason}
        />
      </form>
    </ActionModal>
  );
}

/** Change people / sharing, then the reason. */
export function ChangeDialog({
  token,
  context,
  reasons,
  onClose,
  onSave,
}: {
  token: TokenView;
  context: string;
  reasons: string[];
  onClose: () => void;
  onSave: (change: { partySize: number; sharing: boolean }, reason: string) => void;
}) {
  const [step, setStep] = useState<'main' | 'reason'>('main');
  const [size, setSize] = useState(token.partySize);
  const [sharing, setSharing] = useState(token.sharing);
  const [choice, setChoice] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const effSharing = size <= 3 && sharing;
  const unchanged = size === token.partySize && effSharing === (token.partySize <= 3 && token.sharing);
  const reason = reasonOf(choice, other);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step === 'main') {
      if (!unchanged) setStep('reason');
      return;
    }
    if (!reason) return;
    onClose();
    onSave({ partySize: size, sharing: effSharing }, reason);
  };
  return (
    <ActionModal title={`Change token ${token.number}?`} onClose={onClose}>
      <form className="dlg-form" onSubmit={submit}>
        <DialogScroll>
          <DialogContext>{context}</DialogContext>
          {step === 'main' ? (
            <PartyFields size={size} sharing={sharing} original={token.partySize} onSize={setSize} onSharing={setSharing} />
          ) : (
            <ReasonChoices options={reasons} choice={choice} other={other} onChoice={setChoice} onOther={setOther} />
          )}
        </DialogScroll>
        <DialogFooter
          back={step === 'reason' ? 'Back' : 'Go back'}
          onBack={() => (step === 'reason' ? (setStep('main'), setChoice(null)) : onClose())}
          go="Save change"
          blocked={step === 'main' ? unchanged : !reason}
        />
      </form>
    </ActionModal>
  );
}

/** Hold a free table for a big group (7+), as before: any free table. */
export function HoldDialog({ token, floor, context, onClose, onHold }: { token: TokenView; floor: FloorView; context: string; onClose: () => void; onHold: (tableId: number) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const cards: SeatCard[] = floor.tables
    .filter((t) => t.status === 'AVAILABLE')
    .map((t) => ({ value: String(t.id), title: `Table ${t.number} (${t.capacity})`, side: 'WHOLE' }));
  const valid = picked && cards.some((c) => c.value === picked) ? picked : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onClose();
    onHold(Number(valid));
  };
  return (
    <ActionModal title={`Hold a table for token ${token.number}`} onClose={onClose}>
      <form className="dlg-form" onSubmit={submit}>
        <DialogScroll>
          <DialogContext>{context}</DialogContext>
          <SeatCards legend="Free table to hold" wholeLabel="Free tables" cards={cards} picked={valid ? [valid] : []} plum onPick={setPicked} />
        </DialogScroll>
        <DialogFooter onBack={onClose} go="Hold" blocked={!valid} />
      </form>
    </ActionModal>
  );
}
