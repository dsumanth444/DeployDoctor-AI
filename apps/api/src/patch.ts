import { createHmac, timingSafeEqual } from 'node:crypto'
import { Problem, issueText, issueTitle, reviewSupports, verifyCitation, belongsToIncident, type Incident, type Citation } from './domain.js'
import { blobId, sha256, plainPath, isClean, workflowPath } from './source-input.js'
import { replacementRisk } from './investigation.js'
import type { Config } from './config.js'

export type PatchEdit={path:string; sourceHash:string; blobSha?:string; source:Citation; replacement:string; reason:string; references:Citation[]}
type FileChange={path:string;before:string;after:string;hash:string;blob?:string}
export type Patch=ReturnType<typeof buildPatch>
function reject(message:string):never{throw new Problem(422,message)}
export function buildPatch(i:Incident,c:Config){
  if(i.phase!=='reviewed' || !reviewSupports(i) || !i.diagnosis?.fix) reject('A supported, source-bounded Guardian review is required.')
  const risk = replacementRisk(i)
  if (risk) reject(risk)
  const d=i.diagnosis,review=i.review!
  const edits:PatchEdit[]=[], files:FileChange[]=[]
  const all=[{...d.fix!,reason:d.recommendation},...(d.additionalEdits??[])]
  for(const edit of all){
    const e=i.evidence.find(e=>e.id===edit.source.evidenceId)
    if(!e || e.kind!=='source' || !belongsToIncident(i,e) || !verifyCitation(edit.source,[e]) || !plainPath.safeParse(e.label).success ||
      e.truncated || e.firstLine!==1 || e.contentHash!==sha256(e.text) || !isClean(e.text) || !isClean(edit.replacement) ||
      (!i.run ? e.origin!=='Uploaded source' : (e.origin!=='Hosted GitHub' || e.blobSha!==blobId(e.text)))) reject('A complete, hash-verified, clean LF source file is required. Collect the source again.')
    const references=d.citations.filter(ref=>verifyCitation(ref,i.evidence))
    if(!references.some(ref=>ref.evidenceId===e.id && ref.start<=edit.source.start && ref.end>=edit.source.end)) reject('The edit is outside the reviewed citations.')
    edits.push({path:e.label,sourceHash:e.contentHash,blobSha:e.blobSha,source:edit.source,replacement:edit.replacement,reason:edit.reason,references})
    if(!files.some(f=>f.path===e.label))files.push({path:e.label,before:e.text,after:'',hash:e.contentHash,blob:e.blobSha})
  }
  files.sort((a,b)=>a.path<b.path?-1:1)
  const diffs:string[]=[]
  for(const f of files){
    const lines=f.before.split('\n'), finalNewline=f.before.endsWith('\n')
    if(finalNewline)lines.pop()
    const output:string[]=[],hunk:string[]=[]
    const emit=(prefix:string,line:string,last:boolean)=>{hunk.push(prefix+line);if(last&&!finalNewline)hunk.push('\\ No newline at end of file')}
    let cursor=0
    for(const edit of edits.filter(e=>e.path===f.path).sort((a,b)=>a.source.start-b.source.start)){
      const {start,end,quote}=edit.source
      if(edit.sourceHash!==f.hash || start<=cursor || end>lines.length || lines.slice(start-1,end).join('\n')!==quote)reject('Patch spans conflict with the source or overlap.')
      while(cursor<start-1){emit(' ',lines[cursor],false);output.push(lines[cursor++])}
      while(cursor<end){emit('-',lines[cursor],cursor===lines.length-1);cursor++}
      const add=edit.replacement===''?[]:edit.replacement.split('\n')
      for(const [n,line] of add.entries()){output.push(line);emit('+',line,end===lines.length&&n===add.length-1)}
    }
    while(cursor<lines.length){emit(' ',lines[cursor],cursor===lines.length-1);output.push(lines[cursor++])}
    // Deleting a final unterminated line leaves the preceding line's original LF.
    const deletedLastLine = edits.some(e => e.path === f.path && e.source.end === lines.length && e.replacement === '')
    f.after=output.join('\n')+((finalNewline || deletedLastLine) && output.length?'\n':'')
    if (f.path.endsWith('.json')) {
      try { JSON.parse(f.after) } catch { reject('The proposed patch would produce invalid JSON.') }
    }
    if(!f.after || f.after===f.before || (!finalNewline && !hunk.at(-1)?.startsWith('\\ No newline')))reject('Empty, unchanged, or unsupported end-of-file replacement.')
    diffs.push(['diff --git a/'+f.path+' b/'+f.path,'--- a/'+f.path,'+++ b/'+f.path,'@@ -1,'+lines.length+' +1,'+output.length+' @@',...hunk].join('\n')+'\n')
  }
  const diff=diffs.join('')
  if(Buffer.byteLength(diff)>48000 || edits.length>4)reject('Patch exceeds the review size limit.')
  const repo=i.run?i.repo:null,sha=i.run?.sha??null,target=i.run?.branch??null
  const checks={workflows:c.REMEDIATION_REQUIRED_WORKFLOWS,checks:c.REMEDIATION_REQUIRED_CHECKS}
  const hash=sha256(JSON.stringify({repo,sha,target,edits,review,checks,diff}))
  const branch='deploydoctor/fix-'+i.id+'-'+hash.slice(0,10)
  const title=issueTitle(i),commitMessage='DeployDoctor: '+d.title.slice(0,140)+' ['+hash.slice(0,12)+']'
  const body=issueText(i)+'\n\nPatch SHA-256: '+hash+'\n\nValidation pending for the remediation commit.'
  return {repo,sha,target,branch,hash,files,edits,review,checks,diff,title,body,commitMessage,workflow:files.some(f=>workflowPath(f.path))}
}
export function patchResult(i:Incident,c:Config){
  try{return {patch:buildPatch(i,c),reason:null}}
  catch(error){
    if(error instanceof Problem)return {patch:null,reason:error.message}
    throw error
  }
}
export function tryPatch(i:Incident,c:Config){return patchResult(i,c).patch}
export function policy(c:Config,p:Patch){
  if(!p.repo || !p.sha || !p.target || !c.REMEDIATION_REPOSITORIES.includes(p.repo) || p.repo!==c.DEMO_REPOSITORY || !c.GITHUB_REMEDIATION_TOKEN)
    return 'Remote remediation is disabled for this repository.'
  if(!/^[A-Za-z0-9][\w/-]{0,150}$/.test(p.target) || p.target.startsWith('deploydoctor/') || p.repo===null)return 'Target branch is restricted.'
  if(!p.checks.workflows.length&&!p.checks.checks.length)return 'Configure required CI checks for this repository.'
  for(const f of p.files){
    if(!c.REMEDIATION_PATHS.includes(f.path))return 'File is outside the configured remediation paths.'
    if(workflowPath(f.path)){
      if(!c.REMEDIATION_WORKFLOW_REPOSITORIES.includes(p.repo) || p.files.length!==1)return 'Workflow edits require repository-specific enablement and a standalone patch.'
      const before=f.before.split('\n'),after=f.after.split('\n'),changed=before.map((line,n)=>line!==after[n]?n:-1).filter(n=>n>=0)
      const line=changed[0],old=before[line]?.match(/^(\s*(?:-\s+)?run: npm run )([a-z0-9:_-]+)$/),next=after[line]?.match(/^(\s*(?:-\s+)?run: npm run )([a-z0-9:_-]+)$/)
      if(before.length!==after.length || changed.length!==1 || !old || !next || old[1]!==next[1] || !c.REMEDIATION_WORKFLOW_SCRIPTS.includes(next[2])) return 'Only one approved, literal npm script substitution is permitted in a workflow.'
    } else {
      if(!/^(?!.*(?:^|\/)(?:scripts|infra|auth|security|permissions|deploy|ci|hooks)(?:\/|\.|$))(?!.+(?:lock|config\.js|config\.ts)\b)[\w/-][\w./-]*\.(?:json|md|txt|css|tsx?|jsx?)$/i.test(f.path) || /(?:^|\/)(?:package(?:-lock)?\.json|CODEOWNERS|tsconfig[^/]*\.json|.*(?:secret|credential|token|password|permission|workflow|policy|keyfile|service.account).*)$/i.test(f.path) || f.path.split('/').some(s=>s.startsWith('.')))return 'Sensitive or unsupported file type is excluded from remote writes.'
    }
  }
  return null
}
export function ticket(c:Config,i:Incident,actor:string,action:'issue'|'pr',hash:string,until=Date.now()+300000){
  const data=[action,actor,i.id,i.rev,i.repo,i.run?.sha,hash,until]
  return until+'.'+createHmac('sha256',c.JWT_SECRET).update(JSON.stringify(data)).digest('hex')
}
export function checkTicket(c:Config,i:Incident,actor:string,action:'issue'|'pr',hash:string,value:string){
  const expiry=Number(value.split('.')[0]),expected=Buffer.from(ticket(c,i,actor,action,hash,expiry)),got=Buffer.from(value)
  if(!Number.isSafeInteger(expiry)||expiry<Date.now()||expiry>Date.now()+301000||got.length!==expected.length||!timingSafeEqual(got,expected))
    throw new Problem(409,'Approval expired or its action, actor, revision, repository, commit or patch changed. Refresh the preview.')
}

