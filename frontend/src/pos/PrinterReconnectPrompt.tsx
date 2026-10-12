import { useEffect, useState } from 'react';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Tooltip from '@mui/material/Tooltip';
import PrintDisabledOutlinedIcon from '@mui/icons-material/PrintDisabledOutlined';
import {
  connectBluetoothPrinter,
  getRememberedPrinterName,
  isWebBluetoothSupported,
  subscribeBluetoothPrinter,
  type BluetoothPrinterState,
} from './bluetoothPrinter';

/**
 * A one-tap way back to this till's Bluetooth printer after a reload.
 *
 * Browsers only let a page reconnect a Bluetooth device on its own if they
 * can hand back ones it was allowed before (navigator.bluetooth.getDevices)
 * — Edge and most Chrome builds can't, so after a refresh the connection is
 * simply gone, and reconnecting needs the cashier's tap (a browser rule, not
 * ours). This puts that tap in plain sight, and the picker it opens lists
 * only the printer this till used.
 *
 * Shown only while a remembered printer isn't connected; gone once it is,
 * or after the cashier chooses Disconnect (which forgets the printer).
 */
export function PrinterReconnectPrompt() {
  const [state, setState] = useState<BluetoothPrinterState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => subscribeBluetoothPrinter(setState), []);

  const name = getRememberedPrinterName();
  if (!name || !isWebBluetoothSupported() || !state || state.status === 'connected') return null;

  const connecting = busy || state.status === 'connecting';
  return (
    <Tooltip title={state.lastError ?? 'Receipts go to the browser’s print window until it’s reconnected'}>
      <Button
        variant="contained"
        color="warning"
        disableElevation
        disabled={connecting}
        startIcon={connecting ? <CircularProgress size={16} color="inherit" /> : <PrintDisabledOutlinedIcon />}
        onClick={() => {
          setBusy(true);
          connectBluetoothPrinter({ rememberedOnly: true })
            .catch(() => {})
            .finally(() => setBusy(false));
        }}
        sx={{
          position: 'fixed',
          left: 16,
          // Above the phone's cart bar (MobileCartBar) rather than on top of it.
          bottom: { xs: 84, md: 16 },
          zIndex: (t) => t.zIndex.snackbar,
          borderRadius: 999,
          px: 2,
          fontWeight: 800,
          textTransform: 'none',
          boxShadow: 3,
        }}
      >
        {connecting ? `Connecting to ${name}…` : `Reconnect printer · ${name}`}
      </Button>
    </Tooltip>
  );
}
