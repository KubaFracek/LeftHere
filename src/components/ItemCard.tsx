import React from 'react';
import {
  MapPin,
  Check,
  RotateCcw,
  Pencil,
  Trash2,
  Minus,
  Plus,
  Calendar,
  ImageOff,
} from 'lucide-react';
import { LeftItem } from '../types';
import { Translations } from '../i18n';
import { formatCoords } from '../imageUtils';

interface ItemCardProps {
  item: LeftItem;
  t: Translations;
  isHighlighted?: boolean;
  compact?: boolean;
  readOnly?: boolean;
  onQuantityDelta: (item: LeftItem, delta: number) => void;
  onToggleStatus: (item: LeftItem) => void;
  onEdit: (item: LeftItem) => void;
  onDelete: (item: LeftItem) => void;
  onShowOnMap?: (item: LeftItem) => void;
  onOpenPhoto?: (item: LeftItem) => void;
}

export const ItemCard: React.FC<ItemCardProps> = React.memo(({
  item,
  t,
  isHighlighted = false,
  compact = false,
  readOnly = false,
  onQuantityDelta,
  onToggleStatus,
  onEdit,
  onDelete,
  onShowOnMap,
  onOpenPhoto,
}) => {
  const isTaken = item.status === 'taken';
  const previewSrc = item.thumbDataUrl || item.photoDataUrl;

  return (
    <article
      className={`item-card ${isTaken ? 'item-card--taken' : ''} ${
        isHighlighted ? 'item-card--highlighted' : ''
      } ${compact ? 'item-card--compact' : ''}`}
    >
      <div className="item-card__main">
        {/* Left swatch: Fast 5KB thumbnail or Minimalist Monochrome placeholder */}
        <button
          type="button"
          className={`item-card__thumb ${previewSrc ? 'item-card__thumb--clickable' : ''}`}
          onClick={() => previewSrc && onOpenPhoto?.(item)}
          disabled={!previewSrc}
          aria-label={item.name}
        >
          {previewSrc ? (
            <img src={previewSrc} alt={item.name} loading="lazy" decoding="async" />
          ) : (
            <div className="item-card__thumb-empty">
              <ImageOff size={18} strokeWidth={1.6} />
              <span>{item.placeName.slice(0, 3).toUpperCase()}</span>
            </div>
          )}
          <span className="item-card__qty-badge">×{item.quantity}</span>
        </button>

        {/* Right swatch: Editorial metadata */}
        <div className="item-card__body">
          <div className="item-card__top-row">
            <h3 className="item-card__title">{item.name}</h3>
            <span className={`status-pill ${isTaken ? 'status-pill--taken' : 'status-pill--active'}`}>
              {isTaken ? t.statusTaken : t.statusActive}
            </span>
          </div>

          <div className="item-card__meta-row">
            <span className="item-card__place">
              <MapPin size={13} strokeWidth={2} />
              {item.placeName}
            </span>
            <span className="item-card__date">
              <Calendar size={12} strokeWidth={1.8} />
              {item.dateLeft}
            </span>
            {item.addedBy && <span className="item-card__author">{item.addedBy}</span>}
          </div>

          {!compact && item.address && (
            <div className="item-card__region">{item.address}</div>
          )}

          {!compact && (
            <div className="item-card__coords">{formatCoords(item.lat, item.lng)}</div>
          )}

          {item.note && <p className="item-card__note">{item.note}</p>}
        </div>
      </div>

      {/* Bottom architectural white strip (echoing STILL. PALE. TIDAL.) */}
      <div className="item-card__footer">
        {readOnly ? (
          <div className="qty-readonly">
            {String(item.quantity).padStart(2, '0')} <small>{t.qtyShort}</small>
          </div>
        ) : (
          <div className="qty-stepper" aria-label={t.quantityLabel}>
            <button
              type="button"
              className="qty-stepper__btn"
              onClick={() => onQuantityDelta(item, -1)}
              disabled={item.quantity <= 1}
              title="-1"
            >
              <Minus size={13} />
            </button>
            <span className="qty-stepper__val">
              {String(item.quantity).padStart(2, '0')} <small>{t.qtyShort}</small>
            </span>
            <button
              type="button"
              className="qty-stepper__btn"
              onClick={() => onQuantityDelta(item, 1)}
              title="+1"
            >
              <Plus size={13} />
            </button>
          </div>
        )}

        <div className="item-card__actions">
          {onShowOnMap && (
            <button
              type="button"
              className="icon-action"
              onClick={() => onShowOnMap(item)}
              title={t.showOnMap}
            >
              <MapPin size={15} />
            </button>
          )}
          {!readOnly && (
            <>
              <button
                type="button"
                className={`icon-action ${isTaken ? '' : 'icon-action--ink'}`}
                onClick={() => onToggleStatus(item)}
                title={isTaken ? t.restoreActive : t.markTaken}
              >
                {isTaken ? <RotateCcw size={15} /> : <Check size={15} />}
              </button>
              <button
                type="button"
                className="icon-action"
                onClick={() => onEdit(item)}
                title={t.edit}
              >
                <Pencil size={15} />
              </button>
              <button
                type="button"
                className="icon-action icon-action--danger"
                onClick={() => onDelete(item)}
                title={t.delete}
              >
                <Trash2 size={15} />
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
});
