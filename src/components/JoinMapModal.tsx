import React, { useState } from 'react';
import { Users, Eye, Pencil, X } from 'lucide-react';
import { PendingInvite } from '../types';
import { Translations } from '../i18n';

interface JoinMapModalProps {
  invite: PendingInvite | null;
  defaultName: string;
  t: Translations;
  onAccept: (invite: PendingInvite, myName: string) => Promise<void>;
  onDismiss: () => void;
}

export const JoinMapModal: React.FC<JoinMapModalProps> = ({
  invite,
  defaultName,
  t,
  onAccept,
  onDismiss,
}) => {
  const [name, setName] = useState(defaultName);
  const [joining, setJoining] = useState(false);

  if (!invite) return null;

  const isEditor = invite.role === 'editor';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoining(true);
    try {
      await onAccept(invite, name.trim());
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t.joinModalTitle}>
      <div className="modal-panel modal-panel--compact">
        <div className="modal-header">
          <div>
            <span className="eyebrow">LEFTHERE · INVITE</span>
            <h2 className="modal-title">{t.joinModalTitle}</h2>
          </div>
          <button type="button" className="icon-close" onClick={onDismiss} aria-label={t.close}>
            <X size={20} />
          </button>
        </div>

        <form className="settings-body" onSubmit={handleSubmit}>
          <div className="join-hero">
            <div className="join-hero__icon">
              <Users size={22} />
            </div>
            <div>
              <strong>{invite.mapName || t.sharedBadge}</strong>
              <span className="join-hero__role">
                {isEditor ? <Pencil size={12} /> : <Eye size={12} />}
                {isEditor ? t.roleEditor : t.roleViewer}
              </span>
            </div>
          </div>

          <p className="settings-desc">
            {isEditor ? t.joinModalHintEditor : t.joinModalHintViewer}
          </p>

          {isEditor && (
            <div className="field">
              <label className="field-label" htmlFor="lh-join-name">
                {t.yourNameLabel}
              </label>
              <input
                id="lh-join-name"
                type="text"
                className="text-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t.yourNamePlaceholder}
                autoFocus
              />
            </div>
          )}

          <div className="modal-footer">
            <button type="button" className="btn-outline" onClick={onDismiss}>
              {t.cancel}
            </button>
            <button type="submit" className="btn-ink" disabled={joining}>
              <span>{t.openSharedMapBtn}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
