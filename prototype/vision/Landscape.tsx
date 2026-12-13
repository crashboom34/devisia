import type { ReactNode } from 'react';

// Fixed low-discrepancy sequences make the planting repeatable across proposals.
function wave(i: number) {
  const noise = Math.sin(i * 19.337 + 78.29) * 43758.5453;
  return noise - Math.floor(noise);
}
export const repeat = (count: number, draw: (n: number) => ReactNode) => Array.from({ length: count }, (_, n) => draw(n));

// A few continuous paths keep even a comparison with many repeated trees
// inexpensive to paint. Avoid clusters of overlapping elliptical subpaths.
const leaves = [
  'M-98 17Q-99-6-76-11T-39 6Q-8 9 9 18Q44-2 76 8Q104-1 110 21Q99 35 71 32Q53 44 31 33Q4 48-18 37Q-40 45-52 34Q-85 43-98 17Z',
  'M-108 6Q-99-14-79-14Q-84-30-53-27Q-30-43-10-37Q13-57 37-30Q70-31 86-7Q113-7 104 17Q67 7 59 20Q25 23 22 12Q-10 23-25 16Q-57 22-66 7Q-88 17-108 6Z',
  'M-106-1Q-101-17-82-12Q-69-41-44-31Q-19-58 5-39Q37-57 54-22Q82-28 91-1Q72 12 53-2Q26 9 20-6Q1 9-17-7Q-33 10-53-8Q-89 4-106-1Z',
  'M-78-15Q-75-34-53-25Q-41-46-23-40Q-12-52 2-38Q16-51 36-32Q62-38 62-14Q49-5 34-18Q12-7 3-19Q-20-10-26-20Q-49-9-53-18Q-62-8-78-15Z',
  'M-84-18Q-70-34-58-21Q-63-14-84-18ZM-47-28Q-33-46-22-29Q-38-22-47-28ZM-12-31Q3-45 19-32Q7-27-12-31ZM27-23Q42-33 55-20Q34-12 27-23Z',
];


function Crown({ x, y, r }: { x: number; y: number; r: number }) {
  return <g transform={'translate(' + x + ' ' + y + ') scale(' + r / 100 + ')'}>
    <path d="M-104 25Q-99-11-52-28Q-20-45 19-38Q62-37 77-11Q109-7 108 22Q95 37 37 31Q-30 47-104 25" fill="#435940"/>
    {leaves.map((path, i) => <path key={i} d={path} fill={['#344e3e','#526c48','#788d58','#99a572','#acb983'][i]} opacity={i === 4 ? .51 : .94}/>)}
  </g>;
}

export function Materials({ id }: { id: string }) {
  return <defs>
    <linearGradient id={id + 'sky'} x2="0" y2="1">
      <stop stopColor="#8fb9c9"/><stop offset=".58" stopColor="#e9ecd9"/><stop offset="1" stopColor="#f5ecd4"/>
    </linearGradient>
    <radialGradient id={id + 'sun'} cx=".26" cy=".36" r=".57">
      <stop stopColor="#fff8d5" stopOpacity=".78"/><stop offset="1" stopColor="#fffae8" stopOpacity="0"/>
    </radialGradient>
    <linearGradient id={id + 'glass'} x2=".12" y2="1">
      <stop stopColor="#89acb0"/><stop offset=".46" stopColor="#678887"/><stop offset=".52" stopColor="#506861"/>
      <stop offset=".94" stopColor="#1f3837"/><stop offset="1" stopColor="#354943"/>
    </linearGradient>
    <linearGradient id={id + 'terrain'} x2=".15" y2=".98">
      <stop stopColor="#c3c4a0"/><stop offset=".53" stopColor="#91a372"/><stop offset="1" stopColor="#465e42"/>
    </linearGradient>
    <linearGradient id={id + 'shadow'} x2="0" y2="1">
      <stop stopColor="#201b1a" stopOpacity=".48"/><stop offset="1" stopColor="#342020" stopOpacity="0"/>
    </linearGradient>
    <linearGradient id={id + 'ray'} x2=".96" y2=".15">
      <stop stopColor="#fffaf0" stopOpacity=".54"/><stop offset="1" stopColor="#fffaf0" stopOpacity=".02"/>
    </linearGradient>
    <linearGradient id={id + 'drape'} x2="1" y2="0">
      <stop stopColor="#ffffff" stopOpacity=".32"/><stop offset=".5" stopColor="#e9e9d8" stopOpacity=".77"/><stop offset="1" stopColor="#b6b9aa" stopOpacity=".6"/>
    </linearGradient>
    <pattern id={id + 'grain'} patternUnits="userSpaceOnUse" width="71" height="63">
      {repeat(88, i => <circle key={i} cx={71 * wave(i)} cy={63 * wave(i * 7)} r={0.25 + wave(i+9) * 0.64} fill={i % 3 ? '#eee8d8' : '#3b362c'} opacity=".15"/>)}
    </pattern>
    <g id={id + 'pine'}>
      <path d="M-18 5 Q-14 -110 -21 -154 Q-32 -229 -14 -294 L-43 -331 L-11 -306 L-9 -360 L-3 -362 L-4 -293 L51 -338 L58 -335 L-3 -277 Q-12 -181 -7 -159 Q-2 -98 -5 -72 L4 4Z" fill="#665448"/>
      <path d="M-17 1Q-9-77-17-149Q-27-240-9-287L-11-236L-12-159Q-3-60-10 2Z" fill="#987354"/>
      <path d="M-12 -179 Q-22 -217 -39 -243 L-88 -285 M-4 -219 L35 -247 L75 -307" stroke="#675543" strokeWidth="7" fill="none"/>
      <Crown x={-82} y={-301} r={81}/><Crown x={61} y={-315} r={78}/><Crown x={-4} y={-365} r={104}/>
    </g>
    <g id={id + 'grass'}>
      {repeat(24, i => {
        const a = i * 3.8 - 43, b = 21 + 31 * wave(i * 2) - Math.abs(a) * .32;
        return <path key={i} d={'M0 0 Q' + a / 3 + ' ' + (-b * (wave(i) + .49)) + ' ' + a + ' ' + (-b) + ' Q' + a / 2 + ' ' + (-b / 2) + ' 4 0'}
          fill={['#536644', '#819259', '#b6b373', '#586e4a', '#9caa78'][i % 5]}/>;
      })}
    </g>
  </defs>;
}

export function Landscape({ id }: { id: string }) {
  return <g>
    <rect width="1080" height="680" fill={'url(#' + id + 'sky)'}/>
    <rect width="1080" height="470" fill={'url(#' + id + 'sun)'}/>
    <path d="M0 201Q170 153 276 223Q502 321 670 204Q818 127 1080 220V489H0" fill="#bac7b1"/>
    <path d="M0 250Q178 230 269 268Q440 287 600 216Q806 178 1080 273V450H0" fill="#98ae99"/>
    {repeat(27, i => <use key={i} href={'#' + id + 'pine'} opacity=".53"
      transform={'translate(' + (i*44 - 17) + ' 369) scale(' + (0.32 + wave(i) * 0.21) + ')'}/>)}
    <rect y="338" width="1080" height="342" fill={'url(#' + id + 'terrain)'}/>
    <path d="M0 420L411 347L1080 390V406L611 373L0 480Z" fill="#718263"/>
    <path d="M0 387L1080 477V680H0Z" fill={'url(#' + id + 'grain)'}/>
    {[[74,450,1.05],[222,404,.71],[368,368,.53],[857,412,.94],[1018,426,1.24],[705,361,.53]].map(([x,y,k]) =>
      <use key={x} href={'#' + id + 'pine'} transform={'translate(' + x + ' ' + y + ') scale(' + k + ')'}/>)}
    {repeat(26, i => <use key={i} href={'#' + id + 'grass'} transform={'translate(' + i*47 + ' ' + (426 + 24 * wave(i * 5)) + ') scale(' + (.48 + wave(i) * 1.2) + ')'}/>)}
  </g>;
}
