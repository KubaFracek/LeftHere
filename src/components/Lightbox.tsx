import React from 'react';
import { X, MapPin, Calendar } from 'lucide-react';
import { LeftItem } from '../types';
import { Translations } from '../i18n';

interface LightboxProps {
  item: LeftItem | null;
  t: Translations;
  onClose: () => void;
}

export const Lightbox: React.FC<LightboxProps> = ({ item, t, onClose }) => {
  if (!item || !item.photoDataUrl) return null;

  return (
    <div className="lightbox" role="dialog" aria-modal="true" onClick={onClose}>
      <button type="button" className="lightbox__close" onClick={onClose} aria-label={t.close}>
        <X size={22} />
      </button>
      <div className="lightbox__inner" onClick={(e) => e.stopPropagation()}>
        <img src={item.photoDataUrl} alt={item.name} className="lightbox__img" />
        <div className="lightbox__caption">
          <div>
            <strong>{item.name}</strong>
            <span className="lightbox__qty">×{item.quantity}</span>
          </div>
          <div className="lightbox__meta">
            <span>
              <MapPin size={13} /> {item.placeName}
            </span>
            <span>
              <Calendar size={13} /> {item.dateLeft}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
