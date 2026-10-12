/**
 * Connects to, and writes ESC/POS bytes to, a BLE thermal receipt printer
 * — built against the OC-PT210 / GOOJPRT PT-210, a common 58mm portable
 * printer that supports both Bluetooth Classic and BLE (Bluetooth 4.0).
 * Only the BLE half is usable from a browser at all: the Web Bluetooth API
 * only ever speaks GATT, never Classic/SPP, which is a hard platform
 * limit with no code-level way around it.
 *
 * This is what makes "automatic, silent printing" actually possible,
 * unlike the desktop --kiosk-printing route: window.print() always goes
 * through the OS/browser print pipeline and its dialog (or Chrome's own
 * suppression flag on desktop — Android has no equivalent a page can
 * reach). Writing ESC/POS bytes straight to the printer's GATT
 * characteristic never touches that pipeline at all, so there is no
 * dialog to suppress in the first place.
 *
 * The three CANDIDATE_SERVICES below are the GATT service/characteristic
 * pairs reported for this printer model — not verified against this
 * specific unit, since that isn't possible without the physical hardware
 * in hand. resolveWriteCharacteristic() tries each in turn, then falls
 * back to scanning every service the device actually exposes for any
 * writable characteristic, so a unit whose firmware doesn't match any of
 * the three still has a real chance of connecting.
 */
import { buildReceiptEscPos } from './receiptEscPos';
import type { PaymentMethodOption, Receipt } from '../api/types';

export type BluetoothPrinterStatus = 'disconnected' | 'connecting' | 'connected';

export interface BluetoothPrinterState {
  status: BluetoothPrinterStatus;
  deviceName: string | null;
  /** Set on the most recent failed connect/print, cleared on the next successful one — surfaced by PrinterConnectControl so a cashier sees why, not just that it failed. */
  lastError: string | null;
}

const CANDIDATE_SERVICES: Array<{ service: string; write: string }> = [
  // Reported for the GOOJPRT PT-210 / OC-PT210.
  { service: '000018f0-0000-1000-8000-00805f9b34fb', write: '00002af1-0000-1000-8000-00805f9b34fb' },
  { service: '0000fee7-0000-1000-8000-00805f9b34fb', write: '0000fec7-0000-1000-8000-00805f9b34fb' },
  // ISSC/Cypress UART service — a common generic BLE-serial module used across many cheap printers, PT-210 included per community reports.
  { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', write: '49535343-1e4d-4bd9-ba61-23c647249616' },
];

// Conservative BLE write size: the default ATT MTU before negotiation is
// 23 bytes (20 usable after the 3-byte ATT header), and Android doesn't
// reliably negotiate a larger one for every peripheral. Chunking this
// small costs nothing on a device that could take more — it just makes
// more, smaller writes — while being the one size that works everywhere.
const CHUNK_SIZE = 20;
const CHUNK_DELAY_MS = 15;

let device: BluetoothDevice | null = null;
let writeCharacteristic: BluetoothRemoteGATTCharacteristic | null = null;
let state: BluetoothPrinterState = { status: 'disconnected', deviceName: null, lastError: null };
const listeners = new Set<(s: BluetoothPrinterState) => void>();

function setState(next: Partial<BluetoothPrinterState>): void {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn(state));
}

/** For a status pill/menu item to reflect connection state without prop-drilling it through PosScreen. */
export function subscribeBluetoothPrinter(fn: (s: BluetoothPrinterState) => void): () => void {
  listeners.add(fn);
  fn(state);
  return () => listeners.delete(fn);
}

export function getBluetoothPrinterState(): BluetoothPrinterState {
  return state;
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && navigator.bluetooth !== undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Which printer this till uses, by Web Bluetooth device id — so after a
 * reload the POS reattaches to THAT one (not just the first device the
 * site was ever granted), and keeps trying to while it's switched off.
 */
const REMEMBERED_KEY = 'pos.bluetoothPrinterId';

function rememberedId(): string | null {
  try {
    return localStorage.getItem(REMEMBERED_KEY);
  } catch {
    return null;
  }
}

/** The remembered printer's name — survives a reload even where the browser can't hand the device back (no getDevices), so the reconnect picker can list only this printer. */
const REMEMBERED_NAME_KEY = 'pos.bluetoothPrinterName';

export function getRememberedPrinterName(): string | null {
  try {
    return localStorage.getItem(REMEMBERED_NAME_KEY);
  } catch {
    return null;
  }
}

function setRememberedName(name: string | null): void {
  try {
    if (name) localStorage.setItem(REMEMBERED_NAME_KEY, name);
    else localStorage.removeItem(REMEMBERED_NAME_KEY);
  } catch {
    // ignore
  }
}

function setRememberedId(id: string | null): void {
  try {
    if (id) localStorage.setItem(REMEMBERED_KEY, id);
    else localStorage.removeItem(REMEMBERED_KEY);
  } catch {
    // Private mode / blocked storage: reconnect still works this session.
  }
}

/** True once the cashier chose Disconnect — the one case we stop trying to get the printer back. */
let manuallyDisconnected = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
/** 2s, 5s, 10s, then every 30s — quick after a blip, light on the battery while the printer is off. */
const RETRY_DELAYS_MS = [2000, 5000, 10000, 30000];

function clearRetry(): void {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
}

/** Keeps trying to get the remembered printer back until it answers or the cashier disconnects. */
function scheduleReconnect(): void {
  if (manuallyDisconnected || !device || retryTimer) return;
  const delay = RETRY_DELAYS_MS[Math.min(retryAttempt, RETRY_DELAYS_MS.length - 1)];
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (manuallyDisconnected || !device || state.status === 'connected') return;
    attachToDevice(device).catch(() => {
      setState({ status: 'disconnected' });
      scheduleReconnect();
    });
  }, delay);
}

function handleGattDisconnected(): void {
  writeCharacteristic = null;
  // Keep the name: it's the same printer, just out of reach for now.
  setState({ status: 'disconnected' });
  scheduleReconnect();
}

/** Rejects if `promise` hasn't settled within `ms` — a GATT connect to a printer that's off can hang a long time. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('The printer did not answer — is it switched on and in range?')), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

async function resolveWriteCharacteristic(server: BluetoothRemoteGATTServer): Promise<BluetoothRemoteGATTCharacteristic> {
  for (const candidate of CANDIDATE_SERVICES) {
    try {
      const service = await server.getPrimaryService(candidate.service);
      return await service.getCharacteristic(candidate.write);
    } catch {
      // Not this one on this unit — try the next candidate.
    }
  }

  // None of the known profiles matched — fall back to whatever the device
  // actually advertises, and take the first characteristic that can be
  // written to at all.
  const services = await server.getPrimaryServices();
  for (const service of services) {
    const characteristics = await service.getCharacteristics();
    const writable = characteristics.find((c) => c.properties.writeWithoutResponse || c.properties.write);
    if (writable) return writable;
  }

  throw new Error("Connected, but couldn't find a printable channel on this device.");
}

/**
 * Opens the browser's device picker — must be called directly from a
 * click handler (a real user gesture), which is a Web Bluetooth
 * requirement, not a choice made here. Only ever needs doing once per
 * browser install per printer: Chrome remembers the grant, and a later
 * reconnect (see reconnectRememberedPrinter) doesn't need to show the
 * picker again.
 */
export async function connectBluetoothPrinter(options: { rememberedOnly?: boolean } = {}): Promise<void> {
  if (!isWebBluetoothSupported()) {
    throw new Error(
      'Bluetooth printing needs Chrome/Edge on Android with this site trusted as a secure origin — see chrome://flags if this is a plain http:// address.'
    );
  }

  setState({ status: 'connecting', lastError: null });
  try {
    // Reconnecting after a reload: the picker lists only the printer this
    // till used, so it's one obvious choice instead of every device nearby.
    const name = options.rememberedOnly ? getRememberedPrinterName() : null;
    const requested = await navigator.bluetooth!.requestDevice(
      name
        ? { filters: [{ name }], optionalServices: CANDIDATE_SERVICES.map((c) => c.service) }
        : { acceptAllDevices: true, optionalServices: CANDIDATE_SERVICES.map((c) => c.service) }
    );
    await attachToDevice(requested);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not connect to the printer.';
    setState({ status: 'disconnected', deviceName: null, lastError: message });
    throw err;
  }
}

async function attachToDevice(requested: BluetoothDevice): Promise<void> {
  if (device !== requested) {
    device?.removeEventListener('gattserverdisconnected', handleGattDisconnected);
    requested.addEventListener('gattserverdisconnected', handleGattDisconnected);
  }
  device = requested;
  manuallyDisconnected = false;
  clearRetry();

  if (!device.gatt) throw new Error('This device has no GATT server to connect to.');
  setState({ status: 'connecting', deviceName: device.name ?? 'Bluetooth printer' });
  const server = await withTimeout(device.gatt.connect(), 10000);
  writeCharacteristic = await resolveWriteCharacteristic(server);
  retryAttempt = 0;
  setRememberedId(device.id);
  if (device.name) setRememberedName(device.name);
  setState({ status: 'connected', deviceName: device.name ?? 'Bluetooth printer', lastError: null });
}

/**
 * Used right before printing: if the printer dropped but we know which one
 * it is, try to get it back for a few seconds — so a receipt still goes
 * out silently instead of falling back to the browser's print window.
 */
export async function ensureBluetoothPrinter(timeoutMs = 4000): Promise<boolean> {
  if (isBluetoothPrinterReady()) return true;
  if (!device || manuallyDisconnected) return false;
  clearRetry();
  try {
    await withTimeout(attachToDevice(device), timeoutMs);
    return true;
  } catch {
    setState({ status: 'disconnected' });
    scheduleReconnect();
    return false;
  }
}

/**
 * Silently reattaches to a printer Chrome already granted access to, for
 * the (best-effort — not every Chrome build supports it) case where a
 * page reload shouldn't force the cashier to re-pick the printer from the
 * picker every time. A no-op, not an error, where getDevices() itself
 * isn't available.
 */
export async function reconnectRememberedPrinter(): Promise<void> {
  if (!isWebBluetoothSupported() || typeof navigator.bluetooth!.getAvailability !== 'function') return;

  const bluetooth = navigator.bluetooth as Bluetooth & { getDevices?: () => Promise<BluetoothDevice[]> };
  if (typeof bluetooth.getDevices !== 'function') return;

  // Coming back to the POS from the Back Office re-runs this — leave a
  // printer that's already connected (or on its way) alone.
  if (state.status !== 'disconnected' || (device && !manuallyDisconnected)) return;

  try {
    const known = await bluetooth.getDevices();
    // The printer this till chose last; the only granted device otherwise.
    const id = rememberedId();
    const target = (id ? known.find((d) => d.id === id) : undefined) ?? (known.length === 1 ? known[0] : undefined);
    if (!target) return;
    setState({ status: 'connecting', deviceName: target.name ?? 'Bluetooth printer', lastError: null });
    try {
      await attachToDevice(target);
    } catch {
      // Off or out of range right now — keep trying in the background,
      // and jump in the moment it starts advertising, where supported.
      setState({ status: 'disconnected' });
      scheduleReconnect();
      const watchable = target as BluetoothDevice & { watchAdvertisements?: () => Promise<void> };
      if (typeof watchable.watchAdvertisements === 'function') {
        target.addEventListener('advertisementreceived', () => {
          if (state.status !== 'connected' && !manuallyDisconnected) ensureBluetoothPrinter(8000);
        });
        watchable.watchAdvertisements().catch(() => {});
      }
    }
  } catch {
    setState({ status: 'disconnected', deviceName: null });
  }
}

/** The cashier's own Disconnect: stop retrying and forget this printer until they connect one again. */
export function disconnectBluetoothPrinter(): void {
  manuallyDisconnected = true;
  clearRetry();
  setRememberedId(null);
  setRememberedName(null);
  device?.gatt?.disconnect();
  writeCharacteristic = null;
  setState({ status: 'disconnected', deviceName: null });
}

async function writeBytes(bytes: Uint8Array): Promise<void> {
  if (!writeCharacteristic) throw new Error('No printer connected.');

  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    const chunk = bytes.slice(offset, offset + CHUNK_SIZE);
    if (writeCharacteristic.properties.writeWithoutResponse) {
      await writeCharacteristic.writeValueWithoutResponse(chunk);
    } else {
      await writeCharacteristic.writeValue(chunk);
    }
    if (offset + CHUNK_SIZE < bytes.length) await sleep(CHUNK_DELAY_MS);
  }
}

/** True only once a printer is actually connected right now — the one thing ReceiptModal needs to decide whether it can print silently or has to fall back to window.print(). */
export function isBluetoothPrinterReady(): boolean {
  return state.status === 'connected' && writeCharacteristic !== null;
}

export async function printReceiptViaBluetooth(
  receipt: Receipt,
  methods: PaymentMethodOption[],
  taxSystem: string | null | undefined,
  currency: string | null | undefined
): Promise<void> {
  const bytes = buildReceiptEscPos(receipt, methods, taxSystem, currency);
  try {
    await writeBytes(bytes);
    setState({ lastError: null });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to print to the Bluetooth printer.';
    setState({ lastError: message });
    throw err;
  }
}
