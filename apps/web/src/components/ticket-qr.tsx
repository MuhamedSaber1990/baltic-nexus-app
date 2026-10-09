'use client';
import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

/** The attendee's check-in code as a QR, drawn in the browser. */
export function TicketQr({ code }: { code: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (canvas.current) void QRCode.toCanvas(canvas.current, code, { margin: 1, width: 220, errorCorrectionLevel: 'M' }); }, [code]);
  return <canvas ref={canvas} role="img" aria-label="Check-in code" width={220} height={220} style={{ display: 'block', margin: '8px auto', maxWidth: '100%' }} />;
}
