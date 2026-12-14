import { demo, metres } from './dossier';

export function SourceView({ plan }: { plan: boolean }) {
  const scale = 76;
  const h = plan ? demo.depth : demo.top;
  const m = (n: number) => scale * n;
  const w = m(demo.width);
  const height = m(h);
  return (
    <svg viewBox="0 0 1080 680" role="img" aria-label={plan ? 'Plan coté du rez-de-chaussée' : 'Élévation cotée de la façade sud'}>
      <rect width="1080" height="680" fill="#f3f2ec"/>
      <g transform={'translate(' + ((1080 - w) / 2) + ' ' + ((680 - height) / 2) + ')'} stroke="#26434b" fill="none">
        <path strokeWidth="2" d={'M0 -46 H' + w + ' M0 -58 v40 M' + w + ' -58 v40 M-42 0 V' + height + ' M-54 0 h34 M-54 ' + height + ' h34'}/>
        <rect x={w / 2 - 57} y="-64" width="114" height="32" fill="#f3f2ec" stroke="none"/>
        <g fontSize="24" fontWeight="600" textAnchor="middle" fill="#26434b" stroke="none">
          <text x={w / 2} y="-39">{metres(demo.width)} m</text>
          <text transform={'translate(-58 ' + height / 2 + ') rotate(-90)'}>{metres(h)} m</text>
        </g>
        <rect width={w} height={height} fill={plan ? '#fffefa' : '#e5e0d3'} strokeWidth={plan ? 15 : 3}/>
        {plan ? (
          <g strokeWidth="3" stroke="#79918e">
            <rect x="68" y="46" width="298" height="116" rx="14" fill="#e1e9e4"/>
            <path d="M92 162 V77 H339 V162 M213 77 V162"/>
            <rect x="117" y="207" width="192" height="85" rx="42" strokeDasharray="9 7"/>
            <rect x="516" y="73" width="205" height="112" rx="7"/>
            {[547, 619, 691].map(x => <path key={x} d={'M' + (x-20) + ' 64 v-28 h40 v28 m0 132 v28 h-40 v-28'}/>)}
            <text x={w / 2} y={height * 0.79} textAnchor="middle" fill="#26434b" stroke="none" fontSize="25">Séjour · mobilier indicatif</text>
          </g>
        ) : (
          <g strokeWidth="3">
            <rect y="0" width={w} height={m(0.13)} fill="#26434b"/>
            <path d={'M-35 ' + height + ' H' + (w + 35)}/>
          </g>
        )}
        {demo.openings.map(o => {
          const y = plan ? height - 8 : height - m(o.sill + o.height);
          const oh = plan ? 16 : m(o.height);
          return <g key={o.ref} data-ref={o.ref}>
            <rect x={m(o.x)} y={y} width={m(o.width)} height={oh} strokeWidth="3" fill="#dbece6"/>
            {Array.from({ length: o.panes - 1 }, (_, idx) => <path key={idx} strokeWidth="2.5" d={'M' + m(o.x + (idx + 1) * o.width / o.panes) + ' ' + y + ' v' + oh}/>)}
            <text x={m(o.x + o.width / 2)} y={height + 45} fontSize="22" textAnchor="middle" fill="#26434b" stroke="none">{o.ref} · {metres(o.width)} m</text>
          </g>;
        })}
        {plan && <g transform={'translate(' + (w + 57) + ' 42)'} fill="#26434b" stroke="none">
          <path d="M0 -18L-12 22L0 13L12 22Z"/>
          <text x="0" y="-24" fontSize="19" textAnchor="middle">N</text>
        </g>}
      </g>
    </svg>
  );
}
