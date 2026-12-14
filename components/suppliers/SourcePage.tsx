'use client';

import { useEffect, useRef, useState } from 'react';
import { Search, ZoomOut } from 'lucide-react';
import { sha256 } from '@/lib/studies/contract';
import { openPdfPreview } from '@/lib/plans-metres/pdf';
import { makeSupplierPdf } from '@/lib/suppliers/sheets';
import type { SupplierFile } from '@/lib/suppliers/workspace';
import css from './ProjectSuppliers.module.css';

export function SourcePage({ file, checked }: { file: SupplierFile; checked: (value: boolean) => void }) {
  const page = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    let active = true;
    async function render() {
      const bytes = makeSupplierPdf(file.code);
      if (await sha256(bytes) !== file.sha256) throw Error();
      const pdf = await openPdfPreview(new Uint8Array(bytes).buffer);
      try {
        if (!active || !page.current) return;
        if (pdf.pageCount !== 1) throw Error();
        const text = (await pdf.renderPage(1, page.current)).join(' ').replace(/\s+/g, ' ');
        // This is a second reader. Require all visible fields, including the uncertain price.
        for (const { label, raw } of Object.values(file.origins)) {
          if (!text.includes(label + ' : ' + raw)) throw Error();
        }
        if (active) {
          setStatus('ready');
          checked(true);
        }
      } finally {
        await pdf.destroy();
      }
    }
    void render().catch(() => {
      if (active) {
        setStatus('error');
        checked(false);
      }
    });
    return () => { active = false; };
  }, [file, checked]);

  return <section aria-label="Page de référence">
    <div className={css.line}>
      <strong>Original · page 1 sur 1</strong>
      <button type="button" onClick={() => setZoom(!zoom)} aria-pressed={zoom} disabled={status !== 'ready'}>
        {zoom ? <ZoomOut size={16}/> : <Search size={16}/>}{zoom ? 'Ajuster' : 'Agrandir'}
      </button>
    </div>
    {status === 'loading' && <p role="status">Lecture de la page…</p>}
    {status === 'error' && <p className={css.warn} role="alert">Page non vérifiable. Validation suspendue.</p>}
    <div className={css.canvas} data-zoom={zoom} tabIndex={zoom ? 0 : -1} hidden={status !== 'ready'}>
      <canvas ref={page} role="img" aria-label={'Original synthétique ' + file.document.number + ', champs retranscrits ci-dessous'}/>
    </div>
    <details>
      <summary>Origine des 20 champs</summary>
      <ol className={css.provenance}>
        {Object.values(file.origins).map(origin => <li key={origin.line}>
          <span>{origin.line} · {origin.label}</span><strong>{origin.raw}</strong></li>)}
      </ol>
      <small>Version {file.documentVersionId}</small>
      <small>PDF · {file.bytes} octets · SHA-256</small>
      <code>{file.sha256}</code>
    </details>
  </section>;
}
