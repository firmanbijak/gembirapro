import { constants } from "node:fs";
import { lstat,open,realpath,unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ManualPaymentError } from "./private-data.ts";

export const MAX_PROOF_BYTES=5*1024*1024;
export function validateProof(bytes:Buffer,contentType:string):void {
  const png=contentType==='image/png'&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg=contentType==='image/jpeg'&&bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255
    &&bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217;
  if(!Buffer.isBuffer(bytes)||bytes.length>MAX_PROOF_BYTES||(!png&&!jpeg))throw new ManualPaymentError('INVALID_INPUT');
}
export type ProofStorage={write(key:string,encrypted:Buffer):Promise<void>;read(key:string):Promise<Buffer>;remove(key:string):Promise<void>};
export function createPrivateProofStorage(directory:string):ProofStorage {
  const repository=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../../..');
  async function filename(key:string){
    if(!/^[0-9a-f-]{36}$/.test(key)||!path.isAbsolute(directory))throw new ManualPaymentError('UNAVAILABLE');
    const canonical=await realpath(directory);const info=await lstat(directory);
    if(canonical!==directory||info.isSymbolicLink()||!info.isDirectory()||(info.mode&0o077)!==0
      ||info.uid!==process.getuid?.()||canonical===repository||canonical.startsWith(repository+path.sep))throw new ManualPaymentError('UNAVAILABLE');
    return path.join(directory,key+'.bin');
  }
  return {
    async write(key,encrypted){
      if(encrypted.length>MAX_PROOF_BYTES+28)throw new ManualPaymentError('INVALID_INPUT');
      const name=await filename(key);const handle=await open(name,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
      try{await handle.writeFile(encrypted);await handle.sync();}
      catch(error){await handle.close();await unlink(name);throw error;}
      finally{await handle.close();}
    },
    async read(key){
      const handle=await open(await filename(key),constants.O_RDONLY|constants.O_NOFOLLOW);
      try{const info=await handle.stat();if(!info.isFile()||info.size>MAX_PROOF_BYTES+28||(info.mode&0o077)!==0||info.uid!==process.getuid?.())throw new ManualPaymentError('UNAVAILABLE');
        return await handle.readFile();}finally{await handle.close();}
    },
    async remove(key){await unlink(await filename(key));},
  };
}
