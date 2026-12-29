import { finalizeEvent, getPublicKey } from 'nostr-tools/pure';
import type { Event as NostrEvent } from 'nostr-tools/core';
import { LeftItem, PendingInvite, SharedMapConfig } from '../types';
import { fitPhotoForSync } from '../imageUtils';

/**
 * 5 verified public Nostr relays that persist 48KB+ kind:30078 replaceable events.
 * Every single payload is E2E encrypted with AES-256-GCM before leaving the device.
 */
export const SYNC_RELAYS = [
  'wss://nos.lol',
  'wss://nostr.mom',
  'wss://relay.snort.social',
  'wss://nostr.bitcoiner.social',
  'wss://offchain.pub',
];

const BASE32_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no ambiguous 0/O/1/I
const KIND_APP_DATA = 30078;

interface EncryptedItemPayload {
  v: 1;
  deleted?: boolean;
  item?: Omit<LeftItem, 'mapId'>;
  id: string;
  updatedAt: string;
}

interface EncryptedMetaPayload {
  v: 1;
  name: string;
  updatedAt: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64u: string): Uint8Array {
  const pad = b64u.length % 4 === 0 ? '' : '='.repeat(4 - (b64u.length % 4));
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return base64ToBytes(b64);
}

async function sha256(text: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(hash);
}

export function normalizeInviteCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function generateInviteCode(): string {
  const random = crypto.getRandomValues(new Uint8Array(12));
  let chars = '';
  for (let i = 0; i < random.length; i++) {
    chars += BASE32_ALPHABET[random[i] % BASE32_ALPHABET.length];
  }
  return `LH-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

export async function deriveRoomKeysFromEditCode(editCode: string): Promise<{
  privKey: Uint8Array;
  pubKey: string;
  readKeyBytes: Uint8Array;
  readKeyB64: string;
  formattedCode: string;
}> {
  const clean = normalizeInviteCode(editCode);
  const privKey = await sha256(`lefthere:v1:sign:${clean}`);
  const pubKey = getPublicKey(privKey);
  const readKeyBytes = await sha256(`lefthere:v1:read:${clean}`);
  const readKeyB64 = bytesToBase64Url(readKeyBytes);
  const body = clean.startsWith('LH') ? clean.slice(2) : clean;
  const formattedCode =
    body.length >= 12
      ? `LH-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`
      : editCode.trim().toUpperCase();
  return { privKey, pubKey, readKeyBytes, readKeyB64, formattedCode };
}

async function importAesKey(readKeyBytes: Uint8Array): Promise<CryptoKey> {
  const buf = readKeyBytes.buffer.slice(
    readKeyBytes.byteOffset,
    readKeyBytes.byteOffset + readKeyBytes.byteLength
  ) as ArrayBuffer;
  return crypto.subtle.importKey('raw', buf, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptJson(obj: unknown, readKeyBytes: Uint8Array): Promise<string> {
  const key = await importAesKey(readKeyBytes);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(obj));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return `v1.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

async function decryptJson<T>(content: string, readKeyBytes: Uint8Array): Promise<T | null> {
  try {
    if (!content.startsWith('v1.')) return null;
    const parts = content.split('.');
    if (parts.length !== 3) return null;
    const iv = base64ToBytes(parts[1]);
    const cipher = base64ToBytes(parts[2]);
    const key = await importAesKey(readKeyBytes);
    const ivBuf = iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer;
    const cipherBuf = cipher.buffer.slice(
      cipher.byteOffset,
      cipher.byteOffset + cipher.byteLength
    ) as ArrayBuffer;
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(ivBuf) },
      key,
      cipherBuf
    );
    return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
  } catch {
    return null;
  }
}

export function buildInviteUrl(map: SharedMapConfig, targetRole: 'editor' | 'viewer'): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  const url = new URL(base);
  if (targetRole === 'editor' && map.editCode) {
    url.searchParams.set('join', map.editCode);
  } else {
    url.searchParams.set('view', `${map.pubKey}.${map.readKeyB64}`);
  }
  if (map.name) {
    url.searchParams.set('name', map.name);
  }
  return url.toString();
}

export function parseInviteInput(input: string): PendingInvite | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Handle full URL pasted into code box
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?join=') || trimmed.includes('?view=')) {
    try {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://example.com/${trimmed}`);
      const join = url.searchParams.get('join');
      const view = url.searchParams.get('view');
      const mapName = url.searchParams.get('name') || undefined;
      if (join && normalizeInviteCode(join).length >= 6) {
        return { role: 'editor', editCode: join.trim(), mapName };
      }
      if (view && view.includes('.')) {
        const [pubKey, readKeyB64] = view.split('.');
        if (pubKey && pubKey.length === 64 && readKeyB64 && readKeyB64.length >= 40) {
          return { role: 'viewer', pubKey, readKeyB64, mapName };
        }
      }
    } catch {
      return null;
    }
  }

  // Handle raw view token: <64hex>.<base64url>
  if (trimmed.includes('.')) {
    const [pubKey, readKeyB64] = trimmed.split('.');
    if (pubKey && /^[0-9a-f]{64}$/i.test(pubKey) && readKeyB64 && readKeyB64.length >= 40) {
      return { role: 'viewer', pubKey: pubKey.toLowerCase(), readKeyB64 };
    }
  }

  // Handle plain edit code (e.g. LH-7K9M-2PXQ-8N4R)
  const clean = normalizeInviteCode(trimmed);
  if (clean.length >= 6) {
    return { role: 'editor', editCode: trimmed };
  }

  return null;
}

export function parseInviteFromCurrentUrl(): PendingInvite | null {
  const params = new URLSearchParams(window.location.search);
  const join = params.get('join');
  const view = params.get('view');
  const mapName = params.get('name') || undefined;

  if (join && normalizeInviteCode(join).length >= 6) {
    return { role: 'editor', editCode: join.trim(), mapName };
  }
  if (view && view.includes('.')) {
    const [pubKey, readKeyB64] = view.split('.');
    if (pubKey && /^[0-9a-f]{64}$/i.test(pubKey) && readKeyB64 && readKeyB64.length >= 40) {
      return { role: 'viewer', pubKey: pubKey.toLowerCase(), readKeyB64, mapName };
    }
  }
  return null;
}

export interface RoomSyncCallbacks {
  onStatusChange: (connectedCount: number, totalRelays: number) => void;
  onRemoteItem: (item: LeftItem) => void;
  onRemoteDelete: (itemId: string, updatedAt: string) => void;
  onRemoteMapName?: (name: string) => void;
}

/**
 * Maintains live encrypted WebSocket connections to 5 redundant public Nostr relays
 * for the currently active shared map.
 */
export class SharedRoomClient {
  private map: SharedMapConfig;
  private callbacks: RoomSyncCallbacks;
  private readKeyBytes: Uint8Array;
  private privKey: Uint8Array | null = null;
  private sockets = new Map<string, WebSocket>();
  private openRelays = new Set<string>();
  private reconnectTimers = new Map<string, number>();
  private pendingOutbox = new Map<string, NostrEvent>(); // keyed by d-tag so newer edits overwrite queued older ones
  private closed = false;
  private lastCreatedAt = 0;
  private subId = `lh_${Math.random().toString(36).slice(2, 9)}`;

  private onOnline = () => {
    if (!this.closed) this.recoverConnections();
  };

  private onVisibilityChange = () => {
    if (!this.closed && document.visibilityState === 'visible') {
      this.recoverConnections();
    }
  };

  constructor(map: SharedMapConfig, callbacks: RoomSyncCallbacks) {
    this.map = map;
    this.callbacks = callbacks;
    this.readKeyBytes = base64UrlToBytes(map.readKeyB64);
  }

  async start(): Promise<void> {
    if (this.map.role === 'editor' && this.map.editCode) {
      const derived = await deriveRoomKeysFromEditCode(this.map.editCode);
      this.privKey = derived.privKey;
    }
    window.addEventListener('online', this.onOnline);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.callbacks.onStatusChange(0, SYNC_RELAYS.length);
    for (const url of SYNC_RELAYS) {
      this.connectRelay(url);
    }
  }

  /** Called after iOS background wake or train signal recovery */
  private recoverConnections() {
    for (const url of SYNC_RELAYS) {
      const ws = this.sockets.get(url);
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        this.connectRelay(url);
      } else if (ws.readyState === WebSocket.OPEN) {
        this.flushOutboxToSocket(ws);
        try {
          ws.send(
            JSON.stringify([
              'REQ',
              `lh_w_${Math.random().toString(36).slice(2, 7)}`,
              { kinds: [KIND_APP_DATA], authors: [this.map.pubKey] },
            ])
          );
        } catch {
          try {
            ws.close();
          } catch {}
          this.connectRelay(url);
        }
      }
    }
  }

  private flushOutboxToSocket(ws: WebSocket) {
    if (ws.readyState !== WebSocket.OPEN || this.pendingOutbox.size === 0) return;
    for (const ev of this.pendingOutbox.values()) {
      try {
        ws.send(JSON.stringify(['EVENT', ev]));
      } catch {
        // ignore individual send errors
      }
    }
  }

  private connectRelay(url: string) {
    if (this.closed) return;
    const existing = this.sockets.get(url);
    if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
      return;
    }

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect(url);
      return;
    }

    this.sockets.set(url, ws);

    // Guard against half-open sockets hanging forever on weak train cellular
    const connectGuard = window.setTimeout(() => {
      if (ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch {}
      }
    }, 8000);

    ws.onopen = () => {
      window.clearTimeout(connectGuard);
      if (this.closed) {
        ws.close();
        return;
      }
      this.openRelays.add(url);
      this.callbacks.onStatusChange(this.openRelays.size, SYNC_RELAYS.length);
      this.flushOutboxToSocket(ws);
      ws.send(
        JSON.stringify([
          'REQ',
          this.subId,
          {
            kinds: [KIND_APP_DATA],
            authors: [this.map.pubKey],
          },
        ])
      );
    };

    ws.onmessage = async (ev) => {
      if (this.closed) return;
      try {
        const msg = JSON.parse(String(ev.data));
        if (!Array.isArray(msg)) return;
        if (msg[0] === 'OK' && msg[2] === true && typeof msg[1] === 'string') {
          // Confirmed persisted by at least one relay — clear matching outbox item
          for (const [dTag, queued] of this.pendingOutbox.entries()) {
            if (queued.id === msg[1]) {
              this.pendingOutbox.delete(dTag);
            }
          }
        } else if (msg[0] === 'EVENT' && msg[2]) {
          await this.handleIncomingEvent(msg[2] as NostrEvent);
        }
      } catch {
        // Ignore malformed frames
      }
    };

    ws.onclose = () => {
      window.clearTimeout(connectGuard);
      this.openRelays.delete(url);
      this.sockets.delete(url);
      if (!this.closed) {
        this.callbacks.onStatusChange(this.openRelays.size, SYNC_RELAYS.length);
        this.scheduleReconnect(url);
      }
    };

    ws.onerror = () => {
      window.clearTimeout(connectGuard);
      try {
        ws.close();
      } catch {
        // ignore
      }
    };
  }

  private scheduleReconnect(url: string) {
    if (this.closed || this.reconnectTimers.has(url)) return;
    const timer = window.setTimeout(() => {
      this.reconnectTimers.delete(url);
      this.connectRelay(url);
    }, 4500);
    this.reconnectTimers.set(url, timer);
  }

  private async handleIncomingEvent(ev: NostrEvent) {
    if (ev.pubkey !== this.map.pubKey || ev.kind !== KIND_APP_DATA) return;
    const dTag = ev.tags.find((t) => t[0] === 'd')?.[1];
    if (!dTag) return;

    if (dTag === 'lh:meta') {
      const meta = await decryptJson<EncryptedMetaPayload>(ev.content, this.readKeyBytes);
      if (meta?.name && this.callbacks.onRemoteMapName) {
        this.callbacks.onRemoteMapName(meta.name);
      }
      return;
    }

    if (dTag.startsWith('lh:item:')) {
      const payload = await decryptJson<EncryptedItemPayload>(ev.content, this.readKeyBytes);
      if (!payload || !payload.id) return;
      if (payload.deleted) {
        this.callbacks.onRemoteDelete(payload.id, payload.updatedAt);
      } else if (payload.item) {
        this.callbacks.onRemoteItem({
          ...payload.item,
          mapId: this.map.id,
        });
      }
    }
  }

  private nextTimestamp(): number {
    const now = Math.floor(Date.now() / 1000);
    this.lastCreatedAt = Math.max(now, this.lastCreatedAt + 1);
    return this.lastCreatedAt;
  }

  private broadcastEvent(ev: NostrEvent): void {
    const dTag = ev.tags.find((t) => t[0] === 'd')?.[1] || ev.id;
    this.pendingOutbox.set(dTag, ev);

    const frame = JSON.stringify(['EVENT', ev]);
    for (const url of SYNC_RELAYS) {
      const ws = this.sockets.get(url);
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(frame);
        } catch {
          // Will be flushed on reconnect
        }
      } else {
        this.connectRelay(url);
      }
    }
  }

  async publishMapMeta(name: string): Promise<void> {
    if (!this.privKey) return;
    const payload: EncryptedMetaPayload = {
      v: 1,
      name,
      updatedAt: new Date().toISOString(),
    };
    const content = await encryptJson(payload, this.readKeyBytes);
    const ev = finalizeEvent(
      {
        kind: KIND_APP_DATA,
        created_at: this.nextTimestamp(),
        tags: [['d', 'lh:meta']],
        content,
      },
      this.privKey
    );
    this.broadcastEvent(ev);
  }

  async publishItem(item: LeftItem): Promise<void> {
    if (!this.privKey) return;

    // Fit photo into ~34KB budget so encrypted payload stays safely <= 48KB across all relays
    let syncedPhoto = item.photoDataUrl;
    if (syncedPhoto && syncedPhoto.length > 34000) {
      syncedPhoto = await fitPhotoForSync(syncedPhoto, 34000);
    }

    const { mapId: _omit, ...rest } = item;
    const payload: EncryptedItemPayload = {
      v: 1,
      id: item.id,
      updatedAt: item.updatedAt,
      item: {
        ...rest,
        photoDataUrl: syncedPhoto,
      },
    };
    const content = await encryptJson(payload, this.readKeyBytes);
    const ev = finalizeEvent(
      {
        kind: KIND_APP_DATA,
        created_at: this.nextTimestamp(),
        tags: [['d', `lh:item:${item.id}`]],
        content,
      },
      this.privKey
    );
    this.broadcastEvent(ev);
  }

  async publishDelete(itemId: string, updatedAt: string): Promise<void> {
    if (!this.privKey) return;
    const payload: EncryptedItemPayload = {
      v: 1,
      id: itemId,
      deleted: true,
      updatedAt,
    };
    const content = await encryptJson(payload, this.readKeyBytes);
    const ev = finalizeEvent(
      {
        kind: KIND_APP_DATA,
        created_at: this.nextTimestamp(),
        tags: [['d', `lh:item:${itemId}`]],
        content,
      },
      this.privKey
    );
    this.broadcastEvent(ev);
  }

  refresh(): void {
    this.recoverConnections();
  }

  stop(): void {
    this.closed = true;
    window.removeEventListener('online', this.onOnline);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    for (const timer of this.reconnectTimers.values()) {
      window.clearTimeout(timer);
    }
    this.reconnectTimers.clear();
    for (const ws of this.sockets.values()) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    this.sockets.clear();
    this.openRelays.clear();
  }
}
