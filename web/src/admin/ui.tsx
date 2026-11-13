import { Modal } from '@mantine/core';
import type { FormEvent, ReactNode } from 'react';

/** "Staff management" + ADMIN ONLY + one line (every admin section board). */
export function SectionHead({ title, desc, action }: { title: string; desc: ReactNode; action?: ReactNode }) {
  return (
    <div className="ad-head">
      <div className="ad-head__text">
        <div className="ad-head__row">
          <h2 className="ad-head__title">{title}</h2>
          <span className="ad-only">ADMIN ONLY</span>
        </div>
        <span className="ad-head__desc">{desc}</span>
      </div>
      {action}
    </div>
  );
}

/** The admin dialog look: title, text, then Cancel and one action in the footer. */
export function AdminDialog({
  opened,
  onClose,
  title,
  children,
  action,
  width = 460,
  as = 'div',
  onSubmit,
}: {
  opened: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  action: ReactNode;
  width?: number;
  as?: 'div' | 'form';
  onSubmit?: (e: FormEvent) => void;
}) {
  const Body = as;
  return (
    <Modal opened={opened} onClose={onClose} withCloseButton={false} padding={0} size={width} radius={22} centered aria-label={title}>
      <Body onSubmit={onSubmit} noValidate={as === 'form' ? true : undefined}>
        <div className="ad-dialog__body">
          <h3 className="ad-dialog__title">{title}</h3>
          {children}
        </div>
        <div className="ad-dialog__foot">
          <button type="button" className="ab-btn ad-dialog__cancel" onClick={onClose}>
            Cancel
          </button>
          {action}
        </div>
      </Body>
    </Modal>
  );
}
