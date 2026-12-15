// Build an offline viewer for the checked-in synthetic IFC qualification fixture.
import { createRequire } from 'node:module';
import { readFile,writeFile } from 'node:fs/promises';
import { dirname,join,resolve } from 'node:path';

const [toolsDirectory,glbPath,outputPath] = process.argv.slice(2);
if (!toolsDirectory || !glbPath || !outputPath) throw Error('Usage: node preview-ifc.mjs TOOLS_DIR FIXTURE.glb OUTPUT.html');
const require=createRequire(join(resolve(toolsDirectory),'package.json'));
const {build}=require('esbuild');
const data=await readFile(glbPath);
if(data.length>100_000 || data.toString('ascii',0,4)!=='glTF' || data.readUInt32LE(4)!==2) throw Error('GLB de référence requis.');
const meta=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));
if(meta.nodes.length!==1 || meta.nodes[0].extras.ifcGuid!=='0000000000000000000008' || meta.buffers.some(b=>b.uri) || meta.images?.length) throw Error('Maquette de référence requise.');
const bundle=await build({stdin:{contents:`
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const pane=document.querySelector('main'), state=document.querySelector('[role=status]');
try {
  const renderer=new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
  pane.prepend(renderer.domElement);
  const scene=new THREE.Scene();
  scene.background=new THREE.Color(0xecefe9);
  const camera=new THREE.PerspectiveCamera(42,1,.05,100);
  camera.position.set(6,5.5,8);
  const controls=new OrbitControls(camera,renderer.domElement);
  controls.target.set(0,.1,0);controls.minDistance=2;controls.maxDistance=30;
  scene.add(new THREE.HemisphereLight(0xffffff,0x80978c,2));
  const sun=new THREE.DirectionalLight(0xffffff,2.2);sun.position.set(4,8,2);scene.add(sun);
  scene.add(new THREE.GridHelper(16,16,0x92a39b,0xc3cec8));
  const draw=()=>renderer.render(scene,camera);
  controls.addEventListener('change',draw);
  new ResizeObserver(()=>{renderer.setSize(pane.clientWidth,pane.clientHeight);camera.aspect=pane.clientWidth/pane.clientHeight;camera.updateProjectionMatrix();draw();}).observe(pane);
  const buffer=Uint8Array.from(atob('${data.toString('base64')}'),c=>c.charCodeAt(0)).buffer;
  new GLTFLoader().parse(buffer,'',({scene:model})=>{
    model.traverse(o=>{if(o.isMesh){o.geometry.computeVertexNormals();o.material=new THREE.MeshStandardMaterial({color:0x5c8676,roughness:.9,flatShading:true});}});
    scene.add(model);controls.update();draw();
    state.textContent='Dalle RDC · IFC4';
    const bounds=new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    document.getElementById('dimensions').textContent=[bounds.x,bounds.z,bounds.y].map(x=>x.toLocaleString('fr-FR',{maximumFractionDigits:2})).join(' × ')+' m';
    const visible=document.getElementById('show');
    visible.addEventListener('change',()=>{model.visible=visible.checked;draw();});
    document.getElementById('reset').addEventListener('click',()=>{camera.position.set(6,5.5,8);controls.target.set(0,.1,0);controls.update();draw();});
    const ray=new THREE.Raycaster();
    renderer.domElement.addEventListener('click',e=>{
      const r=renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera);
      if(!model.visible || !ray.intersectObjects(model.children,true).length)return;
      state.textContent='Dalle RDC sélectionnée · IFC4 · DAL-01';
    });
  },()=>{state.textContent='Lecture de la maquette impossible.';});
} catch {state.textContent='WebGL indisponible sur ce navigateur.';}
`,resolveDir:resolve(toolsDirectory)},bundle:true,format:'iife',write:false,minify:true,legalComments:'inline',nodePaths:[join(resolve(toolsDirectory),'node_modules')]});
const js=bundle.outputFiles[0].text.replaceAll('</script','<\\/script');
const html='<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; connect-src data: blob:; img-src data: blob:"><title>Dalle RDC · Maquette IFC Devizia</title><style>*{box-sizing:border-box}body{margin:0;background:#f8f8f1;color:#203c33;font:16px/1.5 system-ui,sans-serif}header,section{padding:1rem clamp(1rem,5vw,4rem)}h1{font-size:clamp(1.7rem,5vw,3rem);margin:.1em 0}main{width:100%;height:62vh;border-block:1px solid #b2c0b9;position:relative}canvas{display:block;touch-action:none}section{display:flex;flex-wrap:wrap;gap:1.5rem;align-items:center}button{padding:.5rem .85rem;border:1px solid #758c81;border-radius:.35rem;background:#fff;color:inherit}p{margin:.45rem 0}strong{font-variant-numeric:tabular-nums}</style><header><span>Devizia · Plans &amp; Métrés</span><h1>Maquette de la dalle</h1><p>Fichier IFC4 synthétique. Faites pivoter la vue et zoomez pour examiner la géométrie.</p></header><main aria-label="Vue 3D de la dalle"></main><section><label><input id="show" type="checkbox" checked> Afficher le rez-de-chaussée</label><button id="reset">Rétablir la vue</button><strong id="dimensions"></strong><span role="status">Ouverture…</span></section><script>'+js+'</script></html>';
const threeLicense = await readFile(join(resolve(toolsDirectory),'node_modules','three','LICENSE'),'utf8');
const licenseText = threeLicense.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
await writeFile(outputPath,html.replace('</html>', '<footer><details><summary>Licence Three.js</summary><pre style="white-space:pre-wrap">' + licenseText + '</pre></details></footer></html>'));
console.log('Vue autonome écrite dans '+dirname(resolve(outputPath)));
