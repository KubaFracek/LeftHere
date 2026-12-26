import React, { useRef, useState } from 'react';
import { X, Download, Upload, Trash2, Smartphone } from 'lucide-react';
import { Language, LeftItem, MapStyle } from '../types';
import { Translations } from '../i18n';

interface SettingsModalProps {
  isOpen: boolean;
  lang: Language;
  mapStyle: MapStyle;
  items: LeftItem[];
  t: Translations;
  canInstallPwa: boolean;
  isStandalone: boolean;
  isIos: boolean;
  onTriggerInstallPwa: () => Promise<void>;
  onChangeLang: (lang: Language) => void;
  onChangeMapStyle: (style: MapStyle) => void;
  onImportItems: (items: LeftItem[]) => Promise<number>;
  onClearArchive: () => Promise<void>;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  lang,
  mapStyle,
  items,
  t,
  canInstallPwa,
  isStandalone,
  isIos,
  onTriggerInstallPwa,
  onChangeLang,
  onChangeMapStyle,
  onImportItems,
  onClearArchive,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!isOpen) return null;

  const activeCount = items.filter((i) => i.status === 'active').length;
  const takenCount = items.filter((i) => i.status === 'taken').length;

  const handleExport = () => {
    const payload = {
      app: 'LeftHere',
      version: 1,
      exportedAt: new Date().toISOString(),
      items,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lefthere-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : null;
      if (!list) throw new Error('Invalid');
      const count = await onImportItems(list);
      setNotice(t.importSuccess(count));
    } catch {
      setNotice(t.importError);
    }
  };

  const handleClear = async () => {
    if (takenCount === 0) return;
    if (window.confirm(t.clearArchiveConfirm)) {
      await onClearArchive();
      setNotice(null);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t.settingsTitle}>
      <div className="modal-panel modal-panel--compact">
        <div className="modal-header">
          <div>
            <span className="eyebrow">NT 08-A / NT 08-B</span>
            <h2 className="modal-title">{t.settingsTitle}</h2>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label={t.close}>
            <X size={20} />
          </button>
        </div>

        <div className="settings-body">
          {/* Palette swatch signature card */}
          <div className="swatch-banner">
            <div className="swatch-banner__light">
              <strong>NT 08-A</strong>
              <span>MOONSTONE · #ECE9DF</span>
            </div>
            <div className="swatch-banner__dark">
              <strong>NT 08-B</strong>
              <span>NIGHT INK · #121212</span>
            </div>
          </div>

          <div className="settings-group">
            <label className="field-label">{t.languageLabel}</label>
            <div className="segmented-control">
              <button
                type="button"
                className={lang === 'pl' ? 'active' : ''}
                onClick={() => onChangeLang('pl')}
              >
                Polski (PL)
              </button>
              <button
                type="button"
                className={lang === 'en' ? 'active' : ''}
                onClick={() => onChangeLang('en')}
              >
                English (EN)
              </button>
            </div>
          </div>

          <div className="settings-group">
            <label className="field-label">{t.mapStyleLabel}</label>
            <div className="segmented-control">
              <button
                type="button"
                className={mapStyle === 'mono' ? 'active' : ''}
                onClick={() => onChangeMapStyle('mono')}
              >
                {t.mapMono}
              </button>
              <button
                type="button"
                className={mapStyle === 'color' ? 'active' : ''}
                onClick={() => onChangeMapStyle('color')}
              >
                {t.mapColor}
              </button>
            </div>
          </div>

          <div className="settings-group">
            <label className="field-label">{t.storageLabel}</label>
            <p className="settings-desc">{t.storageInfo(activeCount, takenCount)}</p>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              className="sr-only"
              onChange={handleImportFile}
            />

            <div className="settings-actions">
              <button type="button" className="btn-outline" onClick={handleExport}>
                <Download size={15} />
                <span>{t.exportBackup}</span>
              </button>
              <button type="button" className="btn-outline" onClick={() => fileInputRef.current?.click()}>
                <Upload size={15} />
                <span>{t.importBackup}</span>
              </button>
            </div>

            {takenCount > 0 && (
              <button type="button" className="btn-outline btn-outline--danger full-width" onClick={handleClear}>
                <Trash2 size={15} />
                <span>{t.clearArchive} ({takenCount})</span>
              </button>
            )}

            {notice && <div className="settings-notice">{notice}</div>}
          </div>

          {canInstallPwa ? (
            <button type="button" className="btn-ink full-width" onClick={onTriggerInstallPwa}>
              <Smartphone size={16} />
              <span>{t.installApp}</span>
            </button>
          ) : isStandalone ? (
            <p className="settings-tip">{t.installedBadge}</p>
          ) : (
            <p className="settings-tip">{isIos ? t.installHintIos : t.installHint}</p>
          )}
        </div>
      </div>
    </div>
  );
};
