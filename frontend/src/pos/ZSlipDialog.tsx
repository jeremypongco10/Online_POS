import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Alert from '@mui/material/Alert';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import type { Reading, ZReading } from '../api/types';
import { ReadingBody } from '../admin/ReadingBody';
import { PopTransition } from '../PopTransition';
import { posRaisedButtonSx } from './format';

/** The Z-reading just issued at the POS — shown so it can be printed and filed, same layout as the Back Office. */
export function ZSlipDialog({ reading, note, onDone }: { reading: ZReading | null; note?: string; onDone: () => void }) {
  return (
    <Dialog open={reading !== null} onClose={onDone} maxWidth="xs" fullWidth slots={{ transition: PopTransition }}>
      {reading && (
        <>
          <Stack sx={{ px: 3, pt: 2.5, pb: 1 }} spacing={0.5}>
            <Typography sx={{ fontWeight: 800, fontSize: 18 }}>Z-Reading #{reading.z_counter}</Typography>
            <Typography variant="body2" color="text.secondary">
              Business date {String(reading.business_date).slice(0, 10)}. The terminal's day is closed and this reading is kept on record.
            </Typography>
          </Stack>
          <DialogContent sx={{ px: 3 }}>
            {note && (
              <Alert severity="success" sx={{ mb: 2 }}>
                {note}
              </Alert>
            )}
            <ReadingBody reading={{ ...reading, type: 'Z' } as unknown as Reading} />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2.5 }}>
            <Button startIcon={<PrintOutlinedIcon />} onClick={() => window.print()}>
              Print
            </Button>
            <Button variant="contained" onClick={onDone} sx={(theme) => posRaisedButtonSx(theme.palette.primary.main)}>
              Done
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
