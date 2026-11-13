import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useRun } from '../floor/actions';
import { AlertIcon } from '../ui/icons';
import { SectionHead } from './ui';

/** 1 · Restaurant settings: the name and opening hours (same settings call as before). */
export function RestaurantSection() {
  const run = useRun();
  const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: async () => (await api.settings()).settings });
  const s = settings.data;
  const [name, setName] = useState('');
  const [open, setOpen] = useState('');
  const [close, setClose] = useState('');
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (s) {
      setName(s.restaurantName);
      setOpen(s.openingHours.open);
      setClose(s.openingHours.close);
    }
  }, [s]);
  if (!s) return null;

  const nameBad = !name.trim() || name.length > 80;
  const dirty = name !== s.restaurantName || open !== s.openingHours.open || close !== s.openingHours.close;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (nameBad) return;
    if (await run(() => api.updateSettings({ restaurantName: name, openingHours: { open, close } }), 'Saved. Restaurant details are updated on every screen.')) {
      setTried(false);
      void settings.refetch();
    }
  };

  return (
    <>
      <SectionHead title="Restaurant settings" desc="The restaurant's name and opening hours." />
      {tried && nameBad && (
        <div role="alert" className="ab-banner ab-banner--error">
          <AlertIcon />
          <span>
            <b>Not saved.</b> Fix the fields marked below. Your changes are still here.
          </span>
        </div>
      )}
      <form className="ad-card" onSubmit={save} noValidate>
        <div className="ad-card__body" style={{ gap: 18, padding: 20 }}>
          <div className="ad-field">
            <label htmlFor="ar-name" className="ad-label">
              Restaurant name
            </label>
            <input id="ar-name" className={`ad-input${tried && nameBad ? ' is-bad' : ''}`} type="text" maxLength={80} value={name} aria-invalid={(tried && nameBad) || undefined} onChange={(e) => setName(e.currentTarget.value)} />
            {tried && nameBad && <span className="ad-error">Enter the restaurant name (up to 80 characters).</span>}
            <span className="ad-muted" style={{ fontSize: 12 }}>
              Printed on the paper queue sheet.
            </span>
          </div>
          <fieldset className="ad-field" style={{ margin: 0, padding: 0, border: 0 }}>
            <legend className="ad-label" style={{ marginBottom: 8, padding: 0 }}>
              Opening hours
            </legend>
            <div className="ad-grid2">
              <label className="ad-sublabel">
                Opens
                <input className="ad-input" type="time" value={open} onChange={(e) => setOpen(e.currentTarget.value)} />
              </label>
              <label className="ad-sublabel">
                Closes
                <input className="ad-input" type="time" value={close} onChange={(e) => setClose(e.currentTarget.value)} />
              </label>
            </div>
            <span className="ad-muted" style={{ fontSize: 12 }}>
              Outside these hours WhatsApp does not give new tokens. STATUS and CANCEL still work. Walk-ins are not affected.
            </span>
          </fieldset>
        </div>
        <div className="ad-card__foot">
          <span className="ad-muted" style={{ fontWeight: 600 }}>
            {dirty ? 'Unsaved changes' : 'All changes saved'}
          </span>
          <div className="ad-btn-row">
            {dirty && (
              <button
                type="button"
                className="ab-btn ad-btn"
                onClick={() => {
                  setName(s.restaurantName);
                  setOpen(s.openingHours.open);
                  setClose(s.openingHours.close);
                  setTried(false);
                }}
              >
                Discard
              </button>
            )}
            <button type="submit" className="ab-btn ab-btn--primary ad-btn" disabled={!dirty}>
              Save changes
            </button>
          </div>
        </div>
      </form>
      <div className="ad-note">
        <AlertIcon />
        <span>
          Opening or closing the queue, emergency closure and table sharing are under <b>Queue rules</b>.
        </span>
      </div>
    </>
  );
}
