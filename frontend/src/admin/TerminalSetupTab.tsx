import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Alert from '@mui/material/Alert';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import CancelRoundedIcon from '@mui/icons-material/CancelRounded';
import HelpOutlineRoundedIcon from '@mui/icons-material/HelpOutlineRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import BluetoothOutlinedIcon from '@mui/icons-material/BluetoothOutlined';
import { api } from '../api/client';
import type { Register, Store } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { useSnackbar } from '../Snackbar';
import { storeLabel } from '../storeLabel';
import { formatDateTime } from '../regional';
import { InlineSelectFilter } from './InlineSelectFilter';
import { escapeHtml as esc, printHtml } from './printDocument';
import { getTerminalAssignment, setTerminalAssignment } from '../pos/terminalAssignment';
import {
  connectBluetoothPrinter,
  disconnectBluetoothPrinter,
  isWebBluetoothSupported,
  subscribeBluetoothPrinter,
  type BluetoothPrinterState,
} from '../pos/bluetoothPrinter';

type Level = 'ok' | 'warn' | 'bad' | 'info';

const LEVEL_ICON: Record<Level, ReactNode> = {
  ok: <CheckCircleRoundedIcon sx={{ color: 'success.main', fontSize: 22 }} />,
  warn: <WarningAmberRoundedIcon sx={{ color: 'warning.main', fontSize: 22 }} />,
  bad: <CancelRoundedIcon sx={{ color: 'error.main', fontSize: 22 }} />,
  info: <HelpOutlineRoundedIcon sx={{ color: 'text.secondary', fontSize: 22 }} />,
};

function CheckRow({ level, title, detail, action }: { level: Level; title: string; detail: ReactNode; action?: ReactNode }) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ py: 1.5, borderTop: '1px solid', borderColor: 'divider', alignItems: 'flex-start' }}>
      <Box sx={{ pt: 0.25 }}>{LEVEL_ICON[level]}</Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
        <Typography variant="body2" color="text.secondary" component="div">
          {detail}
        </Typography>
      </Box>
      {action && <Box sx={{ flexShrink: 0 }}>{action}</Box>}
    </Stack>
  );
}

function Code({ children, onCopy }: { children: string; onCopy: () => void }) {
  return (
    <Stack
      direction="row"
      sx={{ alignItems: 'flex-start', gap: 1, mt: 1, p: 1.25, borderRadius: '10px', bgcolor: 'action.hover', border: '1px solid', borderColor: 'divider' }}
    >
      <Box component="code" sx={{ flex: 1, minWidth: 0, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5, wordBreak: 'break-all', color: 'text.primary' }}>
        {children}
      </Box>
      <Tooltip title="Copy">
        <IconButton size="small" onClick={onCopy} aria-label="Copy">
          <ContentCopyRoundedIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </Tooltip>
    </Stack>
  );
}

/** One numbered setup step: what to do, and how to tell it's done. */
function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <Stack direction="row" spacing={2} sx={{ py: 2, borderTop: '1px solid', borderColor: 'divider' }}>
      <Box
        sx={{
          width: 30,
          height: 30,
          flexShrink: 0,
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          fontWeight: 800,
          fontSize: 14,
          bgcolor: 'primary.main',
          color: 'primary.contrastText',
        }}
      >
        {n}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 800, mb: 0.5 }}>{title}</Typography>
        <Box sx={{ color: 'text.secondary', fontSize: 14, '& ul': { m: 0, pl: 2.5 }, '& li': { mb: 0.5 }, '& b': { color: 'text.primary' } }}>{children}</Box>
      </Box>
    </Stack>
  );
}

function isChromium(): boolean {
  const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands ?? [];
  return brands.some((b) => /Chrom|Edge/i.test(b.brand)) || /Chrome\/|Edg\//.test(navigator.userAgent);
}

/**
 * Settings → Terminal Setup (Dev Admin only): everything a new till needs,
 * in two halves —
 *  - "This computer": live checks of the machine you're on, and which
 *    branch/terminal it is (saved in this browser, see terminalAssignment).
 *  - The full setup checklist, back office first, then the computer,
 *    printer, scanner and first sale — with the commands to copy.
 */
export function TerminalSetupTab() {
  const { user } = useAuth();
  const notify = useSnackbar();
  const [stores, setStores] = useState<Store[]>([]);
  const [registers, setRegisters] = useState<Register[]>([]);
  const [assignment, setAssignment] = useState(getTerminalAssignment);
  const [printer, setPrinter] = useState<BluetoothPrinterState | null>(null);
  const [rememberSupported, setRememberSupported] = useState<boolean | null>(null);

  useEffect(() => subscribeBluetoothPrinter(setPrinter), []);

  useEffect(() => {
    if (!user) return;
    api.get<Store[]>(`/stores?company_id=${user.company_id}&is_active=1&per_page=200`).then(setStores).catch(() => setStores([]));
  }, [user]);

  useEffect(() => {
    if (!assignment.storeId) {
      setRegisters([]);
      return;
    }
    api.get<Register[]>(`/registers?store_id=${assignment.storeId}&is_active=1&per_page=100`).then(setRegisters).catch(() => setRegisters([]));
  }, [assignment.storeId]);

  // "Remember printers" = navigator.bluetooth.getDevices(), behind a browser flag.
  useEffect(() => {
    const bt = navigator.bluetooth as (Bluetooth & { getDevices?: () => Promise<unknown[]> }) | undefined;
    setRememberSupported(!!bt && typeof bt.getDevices === 'function');
  }, []);

  const posUrl = `${window.location.origin}/`;
  const shortcut = `"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --app=${posUrl}`;
  const shortcutChrome = `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --app=${posUrl}`;
  const flagEdge = 'edge://flags/#enable-web-bluetooth-new-permissions-backend';
  const flagChrome = 'chrome://flags/#enable-web-bluetooth-new-permissions-backend';

  const copy = (text: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() => notify('Copied'))
      .catch(() => notify('Could not copy — select the text and copy it instead', 'error'));
  };

  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const companyZone = user?.timezone ?? 'Asia/Manila';
  const zoneOk = browserZone === companyZone;
  const bigEnough = window.screen.width >= 1280 && window.screen.height >= 720;
  // Number(): ids arrive from the API as strings.
  const store = stores.find((s) => Number(s.id) === assignment.storeId) ?? null;
  const register = registers.find((r) => Number(r.id) === assignment.registerId) ?? null;
  const training = register ? Number(register.is_training_mode) === 1 : false;

  const assign = (next: { storeId: number | null; registerId: number | null }) => {
    setTerminalAssignment(next);
    setAssignment(getTerminalAssignment());
  };

  /** A tiny receipt-width page: with kiosk printing on, it prints with no window at all. */
  const testPrint = () =>
    printHtml(`<!doctype html><html><head><meta charset="utf-8"><title>POS test print</title>
<style>@page { size: 72mm auto; margin: 4mm; } body { font-family: Consolas, monospace; font-size: 12px; text-align: center; }</style></head>
<body><b>POS TEST PRINT</b><br>${esc(store ? storeLabel(store) : 'No branch set')}<br>${esc(register?.name ?? 'No terminal set')}<br>${esc(formatDateTime(new Date(), user?.currency))}<br>--------------------------------<br>If no print window appeared,<br>kiosk printing is ON.</body></html>`);

  const checks = useMemo(
    () => ({
      secure: window.isSecureContext,
      chromium: isChromium(),
      bluetooth: isWebBluetoothSupported(),
    }),
    []
  );

  return (
    <Stack spacing={3}>
      <Alert severity="info">
        Only Dev Admins see this tab. Run through it on <b>each new till</b>, signed in on that computer: the checks below test the machine you're using right now.
      </Alert>

      {/* ---------- This computer ---------- */}
      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: '16px' }}>
        <Typography variant="h6" sx={{ fontWeight: 800 }}>
          This computer
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Live checks for the browser you're in now. Fix anything red before the till takes real money.
        </Typography>

        <CheckRow
          level={store && register ? (training ? 'warn' : 'ok') : 'bad'}
          title="Which till is this?"
          detail={
            <>
              {store && register ? (
                <>
                  This computer opens the POS on <b>{storeLabel(store)}</b> · <b>{register.name}</b>
                  {training && ' — still in TRAINING mode (turn it off in POS Terminals before going live).'}
                </>
              ) : (
                'Not set — the POS would open on the branch’s first terminal. Pick this computer’s own branch and terminal:'
              )}
              <Stack direction="row" spacing={1.5} sx={{ mt: 1.25, flexWrap: 'wrap' }} useFlexGap>
                <InlineSelectFilter
                  label="Branch"
                  value={assignment.storeId ? String(assignment.storeId) : ''}
                  onChange={(v) => assign({ storeId: v ? Number(v) : null, registerId: null })}
                  minWidth={220}
                  options={[{ value: '', label: '— Choose —' }, ...stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))]}
                />
                <InlineSelectFilter
                  label="POS terminal"
                  value={assignment.registerId ? String(assignment.registerId) : ''}
                  onChange={(v) => assign({ storeId: assignment.storeId, registerId: v ? Number(v) : null })}
                  minWidth={200}
                  options={[{ value: '', label: assignment.storeId ? '— Choose —' : 'Pick a branch first' }, ...registers.map((r) => ({ value: String(r.id), label: r.name }))]}
                />
              </Stack>
            </>
          }
        />

        <CheckRow
          level={checks.secure ? 'ok' : 'bad'}
          title="Secure address"
          detail={
            checks.secure ? (
              <>
                <b>{window.location.origin}</b> is secure — Bluetooth printing is allowed here.
              </>
            ) : (
              <>
                <b>{window.location.origin}</b> is plain http on a network address, so the browser blocks Bluetooth. Use <b>http://localhost</b> on the
                server itself, or serve the POS over <b>https://</b>.
              </>
            )
          }
        />

        <CheckRow
          level={checks.chromium ? 'ok' : 'bad'}
          title="Browser"
          detail={checks.chromium ? 'Chrome or Edge — supported.' : 'Use Microsoft Edge or Google Chrome: other browsers have no kiosk printing or Bluetooth printing.'}
        />

        <CheckRow
          level="info"
          title="Silent printing (kiosk printing)"
          detail="A web page can't detect this — print a test slip. If no print window appears and the slip comes out of the receipt printer, it's on."
          action={
            <Button variant="outlined" size="small" startIcon={<PrintOutlinedIcon />} onClick={testPrint}>
              Test print
            </Button>
          }
        />

        <CheckRow
          level={!checks.bluetooth ? 'info' : rememberSupported ? 'ok' : 'warn'}
          title="Bluetooth printer (optional)"
          detail={
            !checks.bluetooth ? (
              'Not available in this browser/address — skip if the receipt printer is USB.'
            ) : (
              <>
                {printer?.status === 'connected' ? (
                  <>
                    Connected to <b>{printer.deviceName}</b>.{' '}
                  </>
                ) : printer?.deviceName ? (
                  <>
                    Remembered <b>{printer.deviceName}</b> — reconnecting when it's on and in range.{' '}
                  </>
                ) : (
                  'No printer connected. '
                )}
                {rememberSupported
                  ? 'Remembering printers is ON — it reconnects by itself after a reload.'
                  : 'Remembering printers is OFF — after a reload the cashier would have to pick the printer again. Turn on the browser setting in step 6.'}
              </>
            )
          }
          action={
            checks.bluetooth ? (
              printer?.status === 'connected' ? (
                <Button size="small" color="inherit" onClick={disconnectBluetoothPrinter}>
                  Disconnect
                </Button>
              ) : (
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<BluetoothOutlinedIcon />}
                  disabled={printer?.status === 'connecting'}
                  onClick={() => connectBluetoothPrinter().catch(() => {})}
                >
                  {printer?.status === 'connecting' ? 'Connecting…' : 'Connect'}
                </Button>
              )
            ) : undefined
          }
        />
        {printer?.lastError && printer.status !== 'connected' && (
          <Typography variant="caption" color="error.main" sx={{ display: 'block', pl: 4.5, mt: -1, mb: 1 }}>
            {printer.lastError}
          </Typography>
        )}

        <CheckRow
          level={bigEnough ? 'ok' : 'warn'}
          title="Screen"
          detail={`${window.screen.width} × ${window.screen.height}. ${bigEnough ? 'Big enough for the POS and payment window.' : 'Below 1280 × 720 — the POS works, but the payment window will scroll.'}`}
        />

        <CheckRow
          level={zoneOk ? 'ok' : 'warn'}
          title="Time zone"
          detail={
            zoneOk ? (
              <>
                This computer and the company are both on <b>{companyZone}</b>.
              </>
            ) : (
              <>
                This computer is on <b>{browserZone}</b>, the company on <b>{companyZone}</b>. Sales are dated on the company's clock either way, but set
                Windows to the same zone so the screen clock matches the receipts.
              </>
            )
          }
        />
      </Paper>

      {/* ---------- Checklist ---------- */}
      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: '16px' }}>
        <Typography variant="h6" sx={{ fontWeight: 800 }}>
          New POS setup checklist
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          In order. Steps 1–3 are done once per branch in the back office; 4–9 on each till; 10 only when the POS moves to a new address.
        </Typography>

        <Step n={1} title="Back office: the branch">
          <ul>
            <li>
              <b>Settings → Stores</b>: code, name, address. Philippines: <b>VAT Reg TIN, POS Serial No, MIN and PTU No</b> from the BIR permit, and tick
              "Print these on this branch's receipts".
            </li>
            <li>Opening float (cash the drawer starts with) and the receipt footer message.</li>
            <li>
              <b>Settings → Sales Invoicing</b>: an active invoice series (SI) for the branch, with enough numbers left.
            </li>
            <li>
              <b>Products → prices</b> for this branch, and opening stock (Inventory). Items with no branch price can't be sold there.
            </li>
          </ul>
        </Step>

        <Step n={2} title="Back office: the terminal">
          <ul>
            <li>
              <b>Settings → POS Terminals</b>: one terminal per till, under the right branch. Leave <b>Training mode</b> on while testing; turn it off
              before the first real sale.
            </li>
            <li>
              <b>Settings → Payment Methods</b>: the methods this business takes (Cash is always there and always shown first).
            </li>
            <li>
              <b>Settings → Security</b>: whether voids, cancels, returns and charges need a supervisor, and the idle screen-lock time.
            </li>
          </ul>
        </Step>

        <Step n={3} title="Back office: the people">
          <ul>
            <li>
              <b>Users</b>: each cashier with the Cashier role, <b>assigned to this branch</b> (a cashier only sees branches they're assigned to).
            </li>
            <li>At least one supervisor (Store Manager / Cashier Supervisor) assigned to the branch, to approve voids and cancels.</li>
          </ul>
        </Step>

        <Step n={4} title="Windows">
          <ul>
            <li>
              Date, time and time zone correct — <b>{companyZone}</b> for this company.
            </li>
            <li>
              Install the receipt printer's driver, then <b>Settings → Bluetooth & devices → Printers & scanners</b>: turn off "Let Windows manage my
              default printer" and set the receipt printer as <b>default</b>. In its printing preferences pick the roll width (58 or 80 mm) and no
              margins.
            </li>
            <li>A thermal receipt printer is recommended — an A4 printer uses a whole sheet per sale.</li>
          </ul>
        </Step>

        <Step n={5} title="The POS shortcut (silent printing)">
          Make a desktop shortcut (right-click the desktop → New → Shortcut) and paste one of these. <b>--kiosk-printing</b> sends every print straight to
          the default printer with no window; <b>--app</b> opens the POS without an address bar.
          <Code onCopy={() => copy(shortcut)}>{shortcut}</Code>
          <Code onCopy={() => copy(shortcutChrome)}>{shortcutChrome}</Code>
          <Box sx={{ mt: 1 }}>
            Close <b>every</b> Edge/Chrome window (including the one in the system tray) before using it the first time — the setting only applies to a
            freshly started browser. Put a copy in the Startup folder (<b>Win + R → shell:startup</b>) to open the POS at boot. Then press{' '}
            <b>Test print</b> above.
          </Box>
        </Step>

        <Step n={6} title="Bluetooth receipt printer (only if it's Bluetooth)">
          <ul>
            <li>The printer must support Bluetooth Low Energy (most 58/80 mm thermal printers do); browsers can't use "classic" Bluetooth.</li>
            <li>The POS must open on a secure address (see "Secure address" above).</li>
            <li>Turn on remembering printers once, then restart the browser:</li>
          </ul>
          <Code onCopy={() => copy(flagEdge)}>{flagEdge}</Code>
          <Code onCopy={() => copy(flagChrome)}>{flagChrome}</Code>
          <Box sx={{ mt: 1 }}>
            Paste it into the address bar of a normal browser window (the POS shortcut has none), set it to <b>Enabled</b> and restart the browser. Then{' '}
            <b>Connect</b> the printer once (above, or the POS account menu → Connect Printer). From then on it reconnects by itself — after a reload, or
            when it's switched back on.
          </Box>
          <Box sx={{ mt: 1 }}>
            <b>"No matching experiments"?</b> Newer browser versions dropped this setting. Check the <b>Bluetooth printer</b> row above instead: if it says
            remembering printers is ON, it's built in and nothing more is needed. If it says OFF, this browser can't remember the printer after a reload —
            it still reconnects by itself while the POS stays open, and after a reload the cashier picks it once from Connect Printer.
          </Box>
        </Step>

        <Step n={7} title="Barcode scanner">
          <ul>
            <li>
              USB scanners work as a keyboard — no driver. Set it to send <b>Enter</b> after each code (most do by default).
            </li>
            <li>Test: scan an item on the POS — it should add straight to the cart without the product grid flickering.</li>
          </ul>
        </Step>

        <Step n={8} title="Assign this computer, then a test sale">
          <ul>
            <li>
              Pick this till's branch and terminal under <b>Which till is this?</b> above.
            </li>
            <li>Sign in as a cashier, open the drawer with the opening float, ring up a sale in Training mode and check the receipt prints.</li>
            <li>
              Turn <b>Training mode off</b> for the terminal (Settings → POS Terminals) — the till is live.
            </li>
          </ul>
        </Step>

        <Step n={9} title="Every day">
          <ul>
            <li>Morning: open the drawer with the float (the POS asks).</li>
            <li>
              Night: close the drawer and count the cash; in the Philippines take the <b>Z reading</b> — if a day is missed, the POS warns about it the next morning when the drawer is opened.
            </li>
          </ul>
        </Step>
        <Step n={10} title="Moving to the cloud (or any new address)">
          The shortcuts in step 5 are built from the address this page is open at — open Terminal Setup <b>on the new site</b> and copy them from
          there. Before that:
          <ul style={{ marginTop: 6 }}>
            <li>
              <b>Frontend</b>: before building, set the API address in <b>frontend/.env.production</b> (template: .env.production.example):
              <Code onCopy={() => copy('VITE_API_URL=https://api.yourdomain.com/api/v1')}>VITE_API_URL=https://api.yourdomain.com/api/v1</Code>
              Without it the app looks for the API on port 8081 of the same host — only right for a local setup.
            </li>
            <li>
              <b>Backend .env</b>: <b>app.baseURL</b> = the cloud API address, and <b>CORS_ALLOWED_ORIGIN</b> = the cloud POS address — otherwise the browser
              blocks every API call.
              <Code onCopy={() => copy("app.baseURL = 'https://api.yourdomain.com/'\nCORS_ALLOWED_ORIGIN = https://pos.yourdomain.com")}>
                {"app.baseURL = 'https://api.yourdomain.com/'  ·  CORS_ALLOWED_ORIGIN = https://pos.yourdomain.com"}
              </Code>
            </li>
            <li>
              Serve both over <b>https://</b> — Bluetooth printing only works on a secure address.
            </li>
            <li>
              On <b>every till</b>: replace the old shortcut with the new one, then redo <b>Which till is this?</b> and reconnect the Bluetooth printer once.
              The browser keeps those per website address, so the new address starts blank.
            </li>
          </ul>
          <Box sx={{ mt: 1 }}>Unchanged by a move: Windows, the default printer, kiosk printing, the scanner and everything set in the back office.</Box>
        </Step>
      </Paper>

      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} useFlexGap>
        <Chip size="small" label={`POS address: ${posUrl}`} />
        <Chip size="small" label={`Company time zone: ${companyZone}`} />
      </Stack>
    </Stack>
  );
}
