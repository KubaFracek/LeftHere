import React, { useState } from 'react';
import {
  X,
  Share2,
  Copy,
  Check,
  Users,
  Lock,
  RefreshCw,
  LogOut,
  Plus,
  KeyRound,
  Eye,
  Pencil,
} from 'lucide-react';
import { MapRole, PendingInvite, SharedMapConfig } from '../types';
import { Translations } from '../i18n';
import { buildInviteUrl, parseInviteInput } from '../sync/relaySync';

interface ShareMapModalProps {
  isOpen: boolean;
  sharedMaps: SharedMapConfig[];
  activeMapId: string;
  localItemCount: number;
  userName: string;
  syncConnected: number;
  syncTotal: number;
  t: Translations;
  onSelectMap: (mapId: string) => void;
  onCreateSharedMap: (opts: {
    name: string;
    myName: string;
    copyLocal: boolean;
  }) => Promise<void>;
  onJoinFromInvite: (invite: PendingInvite, myName: string) => Promise<void>;
  onLeaveSharedMap: (mapId: string) => Promise<void>;
  onRefreshSync: () => void;
  onClose: () => void;
}

export const ShareMapModal: React.FC<ShareMapModalProps> = ({
  isOpen,
  sharedMaps,
  activeMapId,
  localItemCount,
  userName,
  syncConnected,
  syncTotal,
  t,
  onSelectMap,
  onCreateSharedMap,
  onJoinFromInvite,
  onLeaveSharedMap,
  onRefreshSync,
  onClose,
}) => {
  const [newMapName, setNewMapName] = useState('');
  const [myName, setMyName] = useState(userName);
  const [copyLocal, setCopyLocal] = useState(localItemCount > 0);
  const [creating, setCreating] = useState(false);

  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const [inviteRole, setInviteRole] = useState<MapRole>('editor');
  const [copiedWhat, setCopiedWhat] = useState<'link' | 'code' | null>(null);

  if (!isOpen) return null;

  const activeSharedMap = sharedMaps.find((m) => m.id === activeMapId) ?? null;
  const effectiveInviteRole: MapRole =
    activeSharedMap?.role === 'viewer' ? 'viewer' : inviteRole;
  const currentInviteUrl = activeSharedMap
    ? buildInviteUrl(activeSharedMap, effectiveInviteRole)
    : '';

  const flashCopied = (kind: 'link' | 'code') => {
    setCopiedWhat(kind);
    window.setTimeout(() => setCopiedWhat(null), 1800);
  };

  const copyText = async (text: string, kind: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      flashCopied(kind);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      flashCopied(kind);
    }
  };

  const handleNativeShare = async () => {
    if (!activeSharedMap) return;
    const roleLabel = effectiveInviteRole === 'editor' ? t.roleEditor : t.roleViewer;
    const codeHint =
      effectiveInviteRole === 'editor' && activeSharedMap.editCode
        ? `\nCode: ${activeSharedMap.editCode}`
        : '';
    const text = `${t.shareMessageText(activeSharedMap.name, roleLabel)}${codeHint}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: `LeftHere — ${activeSharedMap.name}`,
          text,
          url: currentInviteUrl,
        });
        return;
      } catch {
        // User canceled or share unavailable; fall back to copy
      }
    }
    await copyText(currentInviteUrl, 'link');
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await onCreateSharedMap({
        name: newMapName.trim() || t.sharedBadge,
        myName: myName.trim(),
        copyLocal,
      });
      setNewMapName('');
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    const parsed = parseInviteInput(joinInput);
    if (!parsed) {
      setJoinError(t.invalidInviteError);
      return;
    }
    setJoining(true);
    try {
      await onJoinFromInvite(parsed, myName.trim());
      setJoinInput('');
    } finally {
      setJoining(false);
    }
  };

  const handleLeave = async (mapId: string) => {
    if (!window.confirm(t.leaveMapConfirm)) return;
    await onLeaveSharedMap(mapId);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t.shareTitle}>
      <div className="modal-panel modal-panel--form">
        <div className="modal-header">
          <div>
            <span className="eyebrow">E2E · AES-256 · SYNC</span>
            <h2 className="modal-title">{t.shareTitle}</h2>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label={t.close}>
            <X size={20} />
          </button>
        </div>

        <div className="settings-body">
          {/* 1. MAP SWITCHER */}
          <div className="settings-group">
            <label className="field-label">{t.yourMapsLabel}</label>
            <div className="map-list">
              <button
                type="button"
                className={`map-row ${activeMapId === 'local' ? 'map-row--active' : ''}`}
                onClick={() => onSelectMap('local')}
              >
                <div className="map-row__left">
                  <Lock size={15} />
                  <div>
                    <strong>{t.privateMapName}</strong>
                    <span>{t.privateMapBadge}</span>
                  </div>
                </div>
                {activeMapId === 'local' && <Check size={16} />}
              </button>

              {sharedMaps.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`map-row ${activeMapId === m.id ? 'map-row--active' : ''}`}
                  onClick={() => onSelectMap(m.id)}
                >
                  <div className="map-row__left">
                    <Users size={15} />
                    <div>
                      <strong>{m.name}</strong>
                      <span>
                        {m.role === 'editor' ? t.roleEditor : t.roleViewer}
                        {m.myName ? ` · ${m.myName}` : ''}
                      </span>
                    </div>
                  </div>
                  {activeMapId === m.id && <Check size={16} />}
                </button>
              ))}
            </div>
          </div>

          {/* 2. ACTIVE SHARED MAP INVITE CARD */}
          {activeSharedMap && (
            <div className="invite-box">
              <div className="invite-box__head">
                <span className="field-label">{t.activeInviteLabel}</span>
                <div className="sync-pill">
                  <span className={`sync-dot ${syncConnected > 0 ? 'sync-dot--on' : ''}`} />
                  <span>
                    {syncConnected > 0
                      ? t.syncStatusOnline(syncConnected, syncTotal)
                      : t.syncStatusConnecting}
                  </span>
                </div>
              </div>

              {activeSharedMap.role === 'editor' && (
                <div className="settings-group">
                  <label className="field-label">{t.inviteRoleLabel}</label>
                  <div className="segmented-control">
                    <button
                      type="button"
                      className={effectiveInviteRole === 'editor' ? 'active' : ''}
                      onClick={() => setInviteRole('editor')}
                    >
                      <Pencil size={13} /> {t.roleEditor}
                    </button>
                    <button
                      type="button"
                      className={effectiveInviteRole === 'viewer' ? 'active' : ''}
                      onClick={() => setInviteRole('viewer')}
                    >
                      <Eye size={13} /> {t.roleViewer}
                    </button>
                  </div>
                  <p className="invite-role-desc">
                    {effectiveInviteRole === 'editor' ? t.roleEditorDesc : t.roleViewerDesc}
                  </p>
                </div>
              )}

              <div className="invite-actions">
                <button type="button" className="btn-ink" onClick={handleNativeShare}>
                  <Share2 size={15} />
                  <span>{t.sendInviteBtn}</span>
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => copyText(currentInviteUrl, 'link')}
                >
                  {copiedWhat === 'link' ? <Check size={15} /> : <Copy size={15} />}
                  <span>{copiedWhat === 'link' ? t.copiedNotice : t.copyLinkBtn}</span>
                </button>
              </div>

              {effectiveInviteRole === 'editor' && activeSharedMap.editCode && (
                <div className="invite-code-row">
                  <div>
                    <span className="field-label">{t.inviteCodeLabel}</span>
                    <div className="invite-code-val">{activeSharedMap.editCode}</div>
                  </div>
                  <button
                    type="button"
                    className="btn-outline-sm"
                    onClick={() => copyText(activeSharedMap.editCode!, 'code')}
                  >
                    {copiedWhat === 'code' ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedWhat === 'code' ? t.copiedNotice : 'Copy'}</span>
                  </button>
                </div>
              )}

              <div className="invite-footer-row">
                <button type="button" className="btn-outline-sm" onClick={onRefreshSync}>
                  <RefreshCw size={13} />
                  <span>{t.syncNowBtn}</span>
                </button>
                <button
                  type="button"
                  className="btn-outline-sm btn-outline-sm--danger"
                  onClick={() => handleLeave(activeSharedMap.id)}
                >
                  <LogOut size={13} />
                  <span>{t.leaveMapBtn}</span>
                </button>
              </div>
            </div>
          )}

          {/* 3. CREATE NEW SHARED MAP */}
          <form className="share-card" onSubmit={handleCreate}>
            <span className="field-label">{t.createSharedLabel}</span>
            <div className="form-grid-2">
              <input
                type="text"
                className="text-input"
                value={newMapName}
                onChange={(e) => setNewMapName(e.target.value)}
                placeholder={t.mapNamePlaceholder}
              />
              <input
                type="text"
                className="text-input"
                value={myName}
                onChange={(e) => setMyName(e.target.value)}
                placeholder={t.yourNamePlaceholder}
              />
            </div>

            {localItemCount > 0 && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={copyLocal}
                  onChange={(e) => setCopyLocal(e.target.checked)}
                />
                <span>{t.copyLocalToggle(localItemCount)}</span>
              </label>
            )}

            <button type="submit" className="btn-ink full-width" disabled={creating}>
              <Plus size={16} />
              <span>{t.createSharedBtn}</span>
            </button>
          </form>

          {/* 4. JOIN EXISTING MAP BY CODE OR LINK */}
          <form className="share-card" onSubmit={handleJoin}>
            <span className="field-label">{t.joinCodeLabel}</span>
            <input
              type="text"
              className="text-input text-input--mono"
              value={joinInput}
              onChange={(e) => {
                setJoinInput(e.target.value);
                setJoinError(null);
              }}
              placeholder={t.joinCodePlaceholder}
              autoComplete="off"
            />
            {joinError && <div className="form-error">{joinError}</div>}
            <button type="submit" className="btn-outline full-width" disabled={joining}>
              <KeyRound size={15} />
              <span>{t.joinMapBtn}</span>
            </button>
          </form>

          <p className="settings-tip">{t.e2eNote}</p>
        </div>
      </div>
    </div>
  );
};
