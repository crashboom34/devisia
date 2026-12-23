export async function scan(src,dst,prefix,previous,active=()=>true){
 if(!prefix.trim() || await src.isSameEntry(dst) || await src.resolve(dst) || await dst.resolve(src))
   throw Error("Choisissez deux dossiers disjoints et un préfixe.");
 const next=new Map();
 let copied=0, skipped=0, pending=0;
 for await(const [name,handle] of src.entries()){
   if(!active()) break;
   const ext=name.match(/\.(csv|json|xlsx)$/i)?.[1].toLowerCase();
   if(!ext || !name.startsWith(prefix) || handle.kind!=="file")continue;
   const file=await handle.getFile();
   if(file.size===0 || file.size>5000000){skipped++;continue}
   const mark=file.size+"-"+file.lastModified;
   const old=previous.get(name);
   next.set(name,{mark});
   if(old?.mark!==mark){pending++;continue}
   if(old.done){next.set(name,old);continue}
   const bytes=await file.arrayBuffer();
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
   if(!active())break;
   const path="dc-"+hash+"."+ext;
   try {
     const existing=await dst.getFileHandle(path);
     const stored=await (await existing.getFile()).arrayBuffer();
     if(stored.byteLength===0)throw new DOMException("Vide","NotFoundError");
     const original=new Uint8Array(bytes);
     if(stored.byteLength!==bytes.byteLength || new Uint8Array(stored).some((b,i)=>b!==original[i]))throw Error("Fichier local incohérent");
   }catch(e){
     if(e.name!=="NotFoundError")throw e;
     const target=await dst.getFileHandle(path,{create:true});
     const stream=await target.createWritable();
     try{await stream.write(bytes);await stream.close();copied++}
     catch(err){await stream.abort().catch(()=>{});throw err}
   }
   next.set(name,{mark,done:true});
 }
 return {next,copied,skipped,pending};
}
