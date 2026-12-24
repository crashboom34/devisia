import {readFileSync} from 'node:fs'
import {material,observe,estimate,audit,profit} from '../src/index.ts'
const engines={mat:material,obs:observe,est:estimate,audit,profit}
const requests=JSON.parse(readFileSync(0,'utf8'))
console.log(JSON.stringify(requests.map(({key,data})=>{
  try {return {ok:true,value:engines[key](data)}} catch(e){
    if(!(e instanceof RangeError)) throw e
    return {ok:false}
  }
})))
