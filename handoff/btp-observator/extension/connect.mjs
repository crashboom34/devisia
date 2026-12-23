import {scan} from "./relay.mjs";
const $=id=>document.getElementById(id);
const folders={};
let generation=0, timer;
function ready(){
 $("start").disabled=!(folders.input && folders.output && $("prefix").value.trim());
}
$("prefix").oninput=ready;
for(const id of ["input","output"])$(id).onclick=async()=>{
 try{
  const handle=await showDirectoryPicker({mode:id==="input"?"read":"readwrite"});
  folders[id]=handle;$(id).textContent=handle.name;ready();
 }catch(e){if(e.name!=="AbortError")$("status").textContent="Accès refusé ou navigateur incompatible."}
};
function stop(){
 generation++;clearTimeout(timer);
 for(const id of ["input","output","prefix","start"])$(id).disabled=false;
 $("stop").disabled=true;
 $("status").textContent="Relevé arrêté";ready();
}
$("stop").onclick=stop;
$("start").onclick=()=>{
 const id=++generation;
 let prev=new Map(), total=0;
 for(const key of ["input","output","prefix","start"])$(key).disabled=true;
 $("stop").disabled=false;
 async function check(){
  try{
   const r=await scan(folders.input,folders.output,$("prefix").value.trim(),prev,()=>generation===id);
   if(id!==generation)return;
   prev=r.next;total+=r.copied;
   $("status").textContent=new Date().toLocaleTimeString()+" · Déposés "+total+" · En attente "+r.pending+" · Hors taille "+r.skipped;
   timer=setTimeout(check,30000);
  }catch(e){if(id===generation){stop();$("status").textContent="Arrêt du relevé. Vérifiez les accès et utilisez deux dossiers disjoints. "+e.name}}
 }
 check();
};
