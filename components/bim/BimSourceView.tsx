'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, FileCheck2, ZoomIn, ZoomOut } from 'lucide-react';
import type { PdfPagePreview } from '@/lib/plans-metres/pdf';
import { referenceBytes, type SheetBinding } from '@/lib/bim/maison';
import css from './ProjectBim.module.css';

/** Reopen the exact synthetic page; no URL, storage request or user PDF is accepted. */
export function BimSourceView({ sheet }: { sheet: SheetBinding }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoom, zoomIn] = useState(false);
  const [status, report] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    let active = true;
    let document: PdfPagePreview | undefined;
    async function render() {
      const bytes = await referenceBytes(sheet);
      if (!active) return;
      const { openPdfPreview } = await import('@/lib/plans-metres/pdf');
      document = await openPdfPreview(bytes.buffer);
      if (!active || !canvas.current) { await document.destroy(); return; }
      if (document.pageCount !== 1) throw new Error('Unexpected page count.');
      await document.renderPage(sheet.page, canvas.current);
      if (active) report('ready');
    }
    void render().catch(() => { if (active) report('error'); });
    return () => { active = false; void document?.destroy().catch(() => undefined); };
  }, [sheet]);

  return <section className={css.source} aria-label="Pièce de référence">
    <div className={css.tools}>
      <strong><FileCheck2 size={16}/> {sheet.role === 'plan' ? 'Plan du séjour' : 'Façade sud'}</strong>
      <button type="button" disabled={status !== 'ready'} onClick={() => zoomIn(!zoom)} aria-pressed={zoom}>
        {zoom ? <ZoomOut size={16}/> : <ZoomIn size={16}/>}{zoom ? 'Ajuster' : 'Agrandir'}
      </button>
    </div>
    {status === 'loading' && <p role="status">Vérification du PDF…</p>}
    {status === 'error' && <p role="alert"><AlertCircle size={16}/> Pièce indisponible ou empreinte différente.</p>}
    <div className={css.paper} data-zoom={zoom} tabIndex={zoom ? 0 : -1}>
      <canvas ref={canvas} hidden={status !== 'ready'} aria-label={'Page 1 de ' + sheet.name}/>
    </div>
    <footer>{sheet.name} · v{sheet.version} · page {sheet.page}
      {status === 'ready' && <span>Empreinte vérifiée</span>}
    </footer>
  </section>;
}
