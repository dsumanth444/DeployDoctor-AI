import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { Problem, redact, type Evidence, type Incident } from './domain.js'

export const sha256 = (text:string) => createHash('sha256').update(text).digest('hex')
export const blobId = (text:string) => createHash('sha1').update('blob '+Buffer.byteLength(text)+'\0').update(text).digest('hex')
export const workflowPath = (p:string) => /^\.github\/workflows\/[a-zA-Z0-9_-]+\.ya?ml$/.test(p)
export const plainPath = z.string().min(1).max(180).regex(/^[A-Za-z0-9._/-]+$/).refine(p =>
  p.split('/').every(part => part && part !== '.' && part !== '..' && !part.endsWith('.') &&
    !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part)) &&
  !/(?:^|\/)(?:\.|node_modules\/|vendor\/|secrets?(?:[./_-]|$)|credentials?(?:[./_-]|$)|id_rsa|id_ed25519)/i.test(p.replace(/^\.github\/workflows\//,'workflows/')) &&
  !/\.(?:pem|key|p12|pfx|env|kubeconfig|keystore|sqlite|db|exe|dll|so|bin|zip)$/i.test(p) &&
  (p[0] !== '.' || workflowPath(p)), 'Use a safe text source path')
export const sourceInputs = z.array(z.strictObject({path:plainPath,text:z.string().min(1).max(16000)})).min(1).max(8)
export function isClean(text:string) {
  return !/[\x00-\x08\x0b-\x1f\x7f\ufffd]/.test(text) && !text.includes('[REDACTED]') && redact(text)===text
}
export function attachSources(i:Incident, input:unknown) {
  if (i.run || i.repo) throw new Problem(422,'Source bundles belong to upload-only investigations.')
  const files=sourceInputs.parse(input)
  if(new Set(files.map(f=>f.path.toLowerCase())).size!==files.length ||
      files.reduce((n,f)=>n+Buffer.byteLength(f.text),0)>64000) throw new Problem(422,'Bundle exceeds the size limit or repeats a path.')
  const records:Evidence[]=files.map(f=>{
    const text=f.text.replace(/\r\n/g,'\n')
    if(Buffer.byteLength(f.text)>16000 || Buffer.from(text).toString('utf8')!==text || !isClean(text) || !text.trim() || text.split('\n').length>500) throw new Problem(422,'Attach clean UTF-8 source with at most 16 KB and 500 lines per file.')
    return {id:randomUUID(),incidentId:i.id,kind:'source',origin:'Uploaded source',label:f.path,text,firstLine:1,truncated:false,contentHash:sha256(text)}
  })
  i.evidence=[...i.evidence.filter(e=>e.origin!=='Uploaded source'),...records]
}

