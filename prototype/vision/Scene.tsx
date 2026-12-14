import { useId } from 'react';
import { decors, demo, frames, tones, type Finish, type View } from './dossier';
import { Landscape, Materials, repeat } from './Landscape';
import { aperture, camera, deck, panel, points, side, type Point, type Project } from './projection';

type Props = { id: string; project: Project; style: Finish };
const url = (id: string, key: string) => 'url(#' + id + key + ')';

function Joinery({ id, project, style, inside }: Props & { inside: boolean }) {
  const frame = frames[style.frame].color;
  const shape = (corners: Point[]) => points(project, corners);
  return demo.openings.map(o => {
    const { x, width: w, sill: y, height: h } = o;
    const mask = id + o.ref;
    const coords = shape(aperture(o));
    const [handleX, handleY] = project(x + w - .15, y + h * .43, 0);
    const [l] = project(inside ? x + w : x, y + h, 0);
    const [r, b] = project(inside ? x : x + w, y, 0);
    return <g key={o.ref} data-opening={o.ref} data-width={w}>
      <clipPath id={mask}><polygon points={coords}/></clipPath>
      <g clipPath={'url(#' + mask + ')'}>
        {!inside && <>
          <polygon points={coords} fill={url(id, 'glass')}/>
          <path d={'M' + (l - 25) + ' ' + (b - 43) + 'l40 -27 45 13 40 -27 46 21 55 -27 50 22 40 -30 20 82 -410 15Z'} fill="#314b48" opacity=".8"/>
          <use href={'#' + id + 'pine'} transform={'translate(' + (r-19) + ' ' + b + ') scale(.52)'} opacity=".46"/>
          <polygon points={shape(panel(x, y, 0, w * .18, h))} fill={url(id, 'drape')}/>
          <polygon points={shape(panel(x + w * .83, y, 0, w * .17, h))} fill={url(id, 'drape')}/>
          {repeat(10, i => <polygon key={i} points={shape(panel(x + w * (i < 5 ? .03 * i : .83 + (i-5)*.032), y, 0, .018, h))} fill="#f3f5e8" opacity=".26"/>)}
        </>}
        <polygon points={shape([[x,y+h,0],[x+w*.64,y+h,0],[x+w*.21,y,0],[x,y,0]])} fill={url(id,'ray')} opacity=".34"/>
        <polygon points={coords} fill="none" stroke="#1b2929" strokeWidth="17" opacity=".5"/>
        <polygon points={coords} fill="none" stroke={frame} strokeWidth="12"/>
        {repeat(o.panes-1, i => <polygon key={i} points={shape(panel(x+w*(i+1)/o.panes-.027,y,0,.054,h))} fill={frame} stroke="#2b3533" strokeWidth=".7"/>)}
        {o.panes === 1 && <>
          <rect x={handleX-1} y={handleY-15} width="4" height="31" rx="1" fill="#c5b293"/>
          <rect x={handleX} y={handleY-15} width="1" height="31" fill="#ffefc9"/>
        </>}
      </g>
      <polygon points={coords} fill="none" stroke="#273331" strokeWidth="1.5"/>
      {y > 0 && <polygon points={shape(panel(x-.06,y-.06,0,w+.12,.06))} fill="#877769"/>}
    </g>;
  });
}

function Cladding({ project, style, id }: Props) {
  const { width: w, top: h, depth: d } = demo;
  const tone = tones[style.tone];
  const stone = style.facade === 'stone';
  const timber = style.facade === 'wood';
  const base = timber ? tone.timber : tone.wall;
  const shape = (corners: Point[]) => points(project, corners);
  return <>
    <polygon points={shape(side(w,0,0,d,h))} fill={base}/>
    <polygon points={shape(panel(0,0,0,w,h))} fill={base}/>
    {timber && repeat(87,i => <polygon key={i} points={shape(panel(i*.124,0,0,.016,h))} fill="#392f23" opacity=".55"/>)}
    {timber && repeat(50,i => <polygon key={i} points={shape(side(w,0,i*.126,.025,h))} fill="#392f23" opacity=".55"/>)}
    {stone && repeat(15,i => <g key={i}>
      <polygon points={shape(panel(0,i*.218,0,w,.016))} fill="#f7ead7" opacity=".56"/>
      <polygon points={shape(side(w,i*.218,0,d,.016))} fill="#f7ead7" opacity=".52"/>
      {repeat(18, j => <polygon key={j} points={shape(panel(.15+j*.587+(.28*(i%2)),i*.218,0,.013,.218))} fill="#ffeedd" opacity=".57"/>)}
      {repeat(10, j => <polygon key={j} points={shape(side(w,i*.218,.15+j*.614+(.28*(i%2)),.017,.218))} fill="#ffeedd" opacity=".57"/>)}
    </g>)}
    <polygon points={shape(side(w,0,0,d,h))} fill="#25373d" opacity=".38"/>
    <polygon points={shape(panel(0,0,0,w,h))} fill={url(id,'grain')}/>
    <polygon points={shape(panel(0,h-.68,0,w,.67))} fill={url(id,'shadow')}/>
    <polygon points={shape(panel(-.1,h-.13,-.08,w+.2,.13))} fill="#344043"/>
    <polygon points={shape(side(w+.1,h-.13,-.08,d+.12,.13))} fill="#252d2d"/>
    <polygon points={shape(panel(-.08,h-.024,-.08,w+.16,.024))} fill="#88928b"/>
    <polygon points={shape(panel(4.85,0,0,1.94,2.88))} fill={timber ? tone.wall : tone.timber}/>
    {repeat(18,i => <polygon key={i} points={shape(panel(4.88+i*.105,0,0,.025,2.88))} fill="#332820" opacity=".65"/>)}
    <polygon points={shape(panel(0,0,0,w,.105))} fill="#352f2d" opacity=".27"/>
  </>;
}

function Exterior(props: Props) {
  const { project: p, id, style } = props;
  const shape = (corners: Point[]) => points(p, corners);
  const canopy = style.facade === 'wood' ? '#e5d6be' : tones[style.tone].timber;
  return <>
    <Landscape id={id}/>
    <polygon points={shape([[0,0,0],[10.8,0,6.4],[15,0,4.7],[15,0,-2],[8,0,-2]])} fill="#293d34" opacity=".48"/>
    <polygon points={shape(panel(-.4,-.17,-2.62,11.67,.17))} fill="#9e8e75"/>
    <polygon points={shape(side(11.27,-.17,-2.62,7.23,.17))} fill="#716b5e"/>
    <polygon points={shape(deck(-.4,0,-2.62,11.67,7.23))} fill="#d0bc9d"/>
    <polygon points={shape(deck(-.4,0,-2.62,11.67,7.23))} fill={url(id,'grain')}/>
    {repeat(15, i => <polyline key={i} points={shape([[-.4,0,-2.56+i*.175],[11.27,0,-2.56+i*.175]])} fill="none" stroke="#766b58" strokeWidth="1.15" opacity=".62"/>)}
    {repeat(6, i => <polygon key={i} points={shape(deck(4.93,-.105,-3.22-i*.72,1.96,.55))} fill="#e1d8c6" stroke="#ab9b88" strokeWidth="2"/>)}
    <Cladding {...props}/>
    <Joinery {...props} inside={false}/>
    <polygon points={shape([[0,2.77,0],[4.81,2.77,0],[6.46,0,0],[1.84,0,0]])} fill="#1e3437" opacity=".13"/>
    {repeat(14,i => <polygon key={i} points={shape([[.15+i*.335,2.78,0],[.28+i*.335,2.78,0],[1.09+i*.335,1.35,0],[.96+i*.335,1.35,0]])} fill="#1c2b27" opacity=".14"/>)}
    <polygon points={shape([[.06,0,-2.18],[4.7,0,-2.18],[6.2,0,-.12],[1.24,0,-.12]])} fill="#283735" opacity=".19"/>
    {repeat(14, i => <g key={i}>
      <polygon points={shape(side(.16+i*.346,2.64,-2.25,2.25,.17))} fill="#61442e"/>
      <polygon points={shape(deck(.04+i*.346,2.64,-2.25,.12,2.25))} fill={canopy}/>
    </g>)}
    {[.14,4.68].map(x => <g key={x}>
      <polygon points={shape(panel(x,0,-2.08,.14,2.72))} fill={canopy}/>
      <polygon points={shape(side(x+.14,0,-2.08,.14,2.72))} fill="#62482f"/>
    </g>)}
    <polygon points={shape(panel(-.06,2.57,-2.25,4.99,.23))} fill={canopy}/>
    <polygon points={shape(panel(-.06,2.56,-2.25,4.99,.035))} fill="#62452e"/>
    <polygon points={shape(side(4.93,2.57,-2.25,2.25,.23))} fill="#78563c"/>
    <polygon points={shape(panel(6.7,0,-.18,.13,2.92))} fill="#34413e"/>
    <polygon points={shape(panel(6.19,1.01,-.015,.043,.48))} fill="#d9b685"/>
    <g transform={'translate(' + p(9.8,0,-.6).join(' ') + ')'}>
      <ellipse cx="22" cy="0" rx="60" ry="7" fill="#584631" opacity=".45"/>
      <path d="M-21 -48H21L15 0H-15Z" fill="#b16744"/><path d="M3 -48H21L15 0H2Z" fill="#7f4936"/>
      <use href={'#'+id+'grass'} transform="translate(0 -45) scale(.96 1.53)"/>
    </g>
    {repeat(12,i => <use key={i} href={'#'+id+'grass'} transform={'translate(' + (i*27-5) + ' ' + (506+Math.sin(i)*17) + ') scale(' + (1.3 + i%3*.45) + ')'}/>)}
    <path d="M0 553Q201 607 334 669L379 680H0M565 680Q802 529 1080 474V680" fill="#526742" opacity=".79"/>
    {repeat(15,i => <use key={i} href={'#'+id+'grass'} transform={'translate(' + (703+i*28) + ' ' + (624-i*6+Math.sin(i)*22) + ') scale(' + (1.7 + i%3*.42) + ')'}/>)}
    <use href={'#'+id+'pine'} transform="translate(-60 620) scale(1.63)"/>
    <path d="M0 665L270 573L100 619L33 680H0M667 680L1063 509L962 574L886 623L813 627L792 680" fill="#132f2a" opacity=".32"/>
    <rect width="1080" height="680" fill={url(id, 'grain')} opacity=".34"/>
  </>;
}

function Furniture({ id, style }: Omit<Props, 'project'>) {
  const couch = decors[style.decor].color;
  const tone = tones[style.tone];
  return <g>
    <ellipse cx="903" cy="635" rx="395" ry="74" fill="#453e30" opacity=".21"/>
    <path d="M398 563L974 564L1160 694H263Z" fill="#ded4bb"/>
    {repeat(34,i => <path key={i} d={'M' + (398 - i*3.86) + ' ' + (563+i*3.8) + 'H' + (974 + i*5.31)} stroke="#b09a83" opacity={i % 6 === 0 ? '.72' : '.22'} strokeWidth={i % 6 ? 1 : 2}/>)}
    <g fill="#654736"><path d="M115 477L98 602H116L141 477ZM399 477L431 602H413L373 477ZM186 455L192 539H204L208 455ZM326 455L314 539H331L345 455Z"/></g>
    {[74,205,340].map(x => <g key={x} transform={'translate('+x+' 437)'}>
      <rect x="4" y="-36" width="87" height="66" rx="20" fill={tone.accent}/>
      <rect x="9" y="-32" width="76" height="30" rx="14" fill="#fff" opacity=".13"/>
      <path d="M10 38L9 115M83 38L89 115" stroke="#674732" strokeWidth="8"/>
    </g>)}
    <path d="M64 480L138 447H382L464 480V494H64Z" fill="#7e563b"/>
    <path d="M64 480L138 443H382L464 480Z" fill={tone.timber}/>
    <path d="M64 480H464" stroke="#f8dab3" strokeWidth="2"/>
    {[83,242].map(x => <g key={x} transform={'translate('+x+' 503)'}>
      <path d="M0 -8Q0 -32 23 -34H85Q106 -31 108 -10L101 41H7Z" fill={tone.accent}/>
      <path d="M0 -8Q0 -32 23 -34H85L82 39H7Z" fill="#f3eddb" opacity=".12"/>
      <path d="M12 38L3 123M93 38L103 123" stroke="#674732" strokeWidth="10"/>
      <path d="M7 39H102V54H7Z" fill="#53392b"/>
    </g>)}
    <path d="M239 435Q214 417 242 405L239 386H255L252 405Q284 427 257 435Z" fill="#e2d6c1"/>
    <path d="M246 387Q253 358 285 337M247 390L232 344M244 385L204 350" fill="none" stroke="#496949" strokeWidth="2.5"/>
    {[[219,354,-26],[224,366,24],[277,347,31],[247,357,12],[256,372,45],[230,342,-32]].map(([x,y,a]) => <ellipse key={x} cx={x} cy={y} rx="6.8" ry="16" fill="#627856" transform={'rotate(' + a + ' ' + x + ' ' + y + ')'}/>)}
    <path d="M252 0V142" stroke="#413e32" strokeWidth="3"/>
    <ellipse cx="252" cy="178" rx="73" ry="21" fill="#fdf1cf"/>
    <path d="M173 179Q179 126 237 119L239 105H265L269 120Q317 130 332 179Z" fill="#403f36"/>
    <path d="M180 169Q196 124 246 123Q219 136 208 169Z" fill="#ffffff" opacity=".16"/>
    <line x1="691" y1="606" x2="683" y2="641" stroke="#503828" strokeWidth="16"/>
    <line x1="1060" y1="614" x2="1070" y2="656" stroke="#503828" strokeWidth="16"/>
    <rect x="669" y="406" rx="24" width="452" height="212" fill={couch}/>
    <rect x="669" y="408" rx="24" width="452" height="212" fill="#2d2a24" opacity=".22"/>
    {repeat(3,i => <g key={i} transform={'translate(' + (680 + 158*i) + ' 406)'}>
      <rect width="156" height="111" rx="21" fill={couch} stroke="#2d2a24" strokeOpacity=".19" strokeWidth="2"/>
      <rect width="156" height="111" rx="21" fill={url(id,'ray')} opacity=".58"/>
      <path d="M-21 117Q-17 108 1 108H142Q150 110 150 120L150 154H-22Z" fill={couch} stroke="#2d2a24" strokeOpacity=".19" strokeWidth="2"/>
      <rect x="-20" y="114" width="169" height="24" rx="10" fill="#fff4e3" opacity=".17"/>
    </g>)}
    <rect x="724" y="429" width="83" height="84" rx="13" transform="rotate(-13 767 470)" fill={tone.accent}/>
    <rect x="804" y="442" width="87" height="76" rx="10" transform="rotate(8 844 480)" fill="#f0ddba"/>
    <path d="M835 448L826 513M848 450L839 517M861 452L851 515" stroke="#9c7658" strokeWidth="5"/>
    <path d="M657 444L710 444Q719 444 718 455V587Q718 618 686 619H626V507Z" fill={couch}/>
    <rect x="615" y="495" width="67" height="125" rx="13" fill="#382616" opacity=".14"/>
    <path d="M960 474L1046 476L1072 638H943Z" fill={tone.accent}/>
    {repeat(8, i => <path key={i} d={'M' + (964+i*10) + ' 474L' + (949+i*16) + ' 642'} stroke="#fbf8dc" strokeWidth="2" opacity=".42"/>)}
    <ellipse cx="564" cy="656" rx="151" ry="29" fill="#493522" opacity=".21"/>
    <path d="M487 588V678Q566 705 637 678V588Z" fill="#6d503c"/>
    {repeat(22, i => <path key={i} d={'M' + (489+i*6.8) + ' 601V'+ (679+10*Math.sin(i/21*Math.PI))} stroke="#cfac7d" strokeWidth="3.3" opacity=".59"/>)}
    <ellipse cx="562" cy="591" rx="147" ry="43" fill="#644833"/>
    <ellipse cx="562" cy="583" rx="147" ry="43" fill={tone.timber}/>
    <path d="M484 594L544 565L621 571L566 603Z" fill="#ede5d3" stroke="#6c6151" strokeWidth="2"/>
    <path d="M482 587L541 557L621 566L567 597Z" fill="#334541"/>
    <ellipse cx="558" cy="575" rx="22" ry="6" fill="#faf7ef" opacity=".8"/>
  </g>;
}

function Interior(props: Props) {
  const { project: p, id, style } = props;
  const { width: w, ceiling: h } = demo;
  const tone = tones[style.tone];
  const shape = (corners: Point[]) => points(p, corners);
  return <>
    <rect width="1080" height="680" fill="#f0e9dd"/>
    <polygon points={shape(panel(0,0,0,w,h))} fill={tone.wall}/>
    <polygon points={shape(panel(0,h-.51,0,w,.51))} fill={url(id, 'shadow')} opacity=".33"/>
    <polygon points={shape(deck(0,0,0,w,4.7))} fill={tone.floor}/>
    {repeat(44, i => <polygon key={i} points={shape(deck(i*.25,0,0,.24,4.6))} fill={i%3 ? '#ffebd4' : '#735a3f'} opacity=".24" stroke="#75543b" strokeWidth="1.5"/>)}
    {repeat(12, i => <path key={i} d={'M' + (35+i*87) + ' 0L' + (343+i*36) + ' 188'} stroke="#fdfaf0" strokeWidth="3" opacity=".61"/>)}
    <polygon points={shape(panel(0,0,0,w,.087))} fill="#f9f1e4"/>
    <clipPath id={id+'southern-sightline'}>
      {demo.openings.map(o => <polygon key={o.ref} points={shape(aperture(o))}/>)}
    </clipPath>
    <g clipPath={url(id, 'southern-sightline')}>
      <g transform="translate(0 154) scale(1 .52)"><Landscape id={id}/></g>
      <polygon points={shape(deck(-2,0,-3,w+4,3))} fill="#bea37d"/>
      {repeat(10, i => <polyline key={i} points={shape([[-1,0,-.26*(i+1)],[w+1,0,-.26*(i+1)]])} stroke="#8f7759" strokeWidth="1"/>)}
      {[.14,4.68].map(x => <polygon key={x} points={shape(panel(x,0,-2.08,.14,2.72))} fill={style.facade === 'wood' ? '#e5d6be' : tone.timber}/>)}
    </g>
    <Joinery {...props} inside/>
    <polygon points={shape([[.87,0,0],[4.4,0,0],[5.29,0,3.98],[2.25,0,3.98]])} fill="#fffae8" opacity=".57"/>
    <polygon points={shape([[5.3,0,0],[6.3,0,0],[7.54,0,3.88],[6.48,0,3.88]])} fill="#fffae8" opacity=".51"/>
    <Furniture id={id} style={style}/>
    <rect width="1080" height="680" fill={url(id,'grain')} opacity=".5"/>
  </>;
}

export default function Scene({ view, style }: { view: View; style: Finish }) {
  const id = 'v' + useId().replace(/[^a-z0-9]/gi, '') + '-';
  const props = { project: camera(demo, view), id, style };
  return <svg viewBox="0 0 1080 680" role="img" aria-label={view === 'exterior' ? 'Façade sud et terrasse' : 'Séjour vers les baies sud'} data-scene={view}>
    <Materials id={id}/>
    {view === 'exterior' ? <Exterior {...props}/> : <Interior {...props}/>}
  </svg>;
}
