import { useEffect, useState } from 'react';

const SearchIcon = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);

/**
 * "Token or mobile number". On the Queue page it filters as you type (onChange);
 * on the Dashboard, Enter opens the Queue page with the search (onSubmit).
 */
export function SearchField({ value, onChange, onSubmit }: { value?: string; onChange?: (q: string) => void; onSubmit?: (q: string) => void }) {
  const [text, setText] = useState(value ?? '');
  useEffect(() => {
    if (value !== undefined) setText(value);
  }, [value]);
  return (
    <form
      role="search"
      className="qp-search"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.(text);
      }}
    >
      <label className="qp-search">
        <span className="sr-only">Find a token or mobile number</span>
        <SearchIcon />
        <input
          type="search"
          placeholder="Token or mobile number"
          value={text}
          onChange={(e) => {
            setText(e.currentTarget.value);
            onChange?.(e.currentTarget.value);
          }}
        />
      </label>
    </form>
  );
}
