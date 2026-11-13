import { BrandIcon } from './icons';

/** Shown while the app checks who is signed in, or while a lazy page loads (`inline`). */
export function FullPageLoader({ inline = false }: { inline?: boolean }) {
  if (inline) {
    return (
      <div role="status" aria-label="Loading" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 320 }}>
        <span className="ab-spin" aria-hidden="true" style={{ width: 24, height: 24 }} />
      </div>
    );
  }
  return (
    <div
      role="status"
      aria-label="Loading"
      style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 20 }}
    >
      <span className="ab-brand__tile" aria-hidden="true" style={{ width: 52, height: 52, borderRadius: 15 }}>
        <BrandIcon size={28} />
      </span>
      <span className="ab-spin" aria-hidden="true" />
    </div>
  );
}

/** The small green ring used while a part of a page loads. */
export function Spinner() {
  return (
    <div role="status" aria-label="Loading" style={{ display: 'flex', justifyContent: 'center', padding: 48 }}>
      <span className="ab-spin" aria-hidden="true" />
    </div>
  );
}
