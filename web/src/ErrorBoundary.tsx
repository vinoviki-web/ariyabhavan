import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertIcon } from './ui/icons';

/**
 * If a screen hits an unexpected error, show a way back instead of a blank page,
 * so staff at the entrance are never stuck. The data is safe on the server.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Screen error', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, boxSizing: 'border-box' }}>
        <div
          style={{
            width: '100%',
            maxWidth: 440,
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            padding: 24,
            boxSizing: 'border-box',
            borderRadius: 'var(--ab-r-card)',
            background: 'var(--ab-surface)',
            border: '1px solid var(--ab-border)',
            boxShadow: 'var(--ab-shadow-panel)',
          }}
        >
          <div role="alert" className="ab-banner ab-banner--error">
            <AlertIcon />
            <span>
              <b>Something went wrong on this screen.</b> Nothing has been lost: the queue and tables are saved on the server. Reload to
              continue.
            </span>
          </div>
          <button type="button" className="ab-btn ab-btn--primary ab-btn--lg" style={{ justifyContent: 'center', padding: '0 20px', height: 54, fontSize: 16 }} onClick={() => window.location.reload()}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 11a8 8 0 1 0-2.3 5.7" />
              <path d="M20 4v7h-7" />
            </svg>
            Reload
          </button>
          <span style={{ fontSize: 12, color: 'var(--ab-text-muted)', wordBreak: 'break-word' }}>{this.state.error.message}</span>
        </div>
      </div>
    );
  }
}
