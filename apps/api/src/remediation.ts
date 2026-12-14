import { randomUUID } from 'node:crypto'
import type { Config } from './config.js'
import { Problem, redact, type Incident, type User } from './domain.js'
import { blobId } from './source-input.js'
import { buildPatch, policy, checkTicket, type Patch } from './patch.js'
import type { Store } from './store.js'

export type Check={kind:'workflow'|'check';id:number;name:string;sha:string;status:string;conclusion:string|null;completed:string|null;detail:string;app?:number}
export type Validation={state:'Awaiting CI'|'CI running'|'CI passed'|'CI failed'|'Checks missing'|'Validation unavailable';sha:string;prState:string;at:string;completed:string|null;checks:Check[];details:string;retryAt?:number}
export type Remediation={hash:string;repo:string;source:string;target:string;branch:string;actor:string;revision:number;at:string;
  required:Patch['checks'];stage:'approved'|'creating-branch'|'branch'|'committing'|'commit'|'opening-pr'|'opened';commit?:string;pr?:number;url?:string;error?:string;ci?:Validation}
export function activity(i:Incident,action:string,output:string,status:'success'|'error'='success'){
  const at=new Date().toISOString()
  i.events.push({id:randomUUID(),agent:'Remediation',action,at,completedAt:at,status,state:status==='success'?'completed':'failed',output:redact(output).slice(0,1000)})
}
const conflict=(s:string):never=>{throw new Problem(409,s)}
const enc=encodeURIComponent
const oid=(s:unknown):s is string=>typeof s==='string' && /^[0-9a-f]{40}$/.test(s)
class GitError extends Problem {
  constructor(public remoteStatus:number,public retryAt?:number){super(502,'GitHub returned HTTP '+remoteStatus+'.')}
}
export function remote(c:Config,transport:typeof fetch=fetch){
  async function api(path:string, token:string|undefined, body?:unknown,signal?:AbortSignal){
    if(!token)throw new Problem(503,'The required GitHub credential is unavailable.')
    const deadline=AbortSignal.timeout(10000)
    const response=await transport('https://api.github.com'+path,{method:body===undefined?'GET':'POST',redirect:'error',
      signal:signal?AbortSignal.any([signal,deadline]):deadline,
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json','User-Agent':'DeployDoctor'},
      ...(body===undefined?{}:{body:JSON.stringify(body)})})
    if(!response.ok){
      const retry=Number(response.headers.get('retry-after')),reset=Number(response.headers.get('x-ratelimit-reset'))
      throw new GitError(response.status,[403,429].includes(response.status)?Math.max(Date.now()+15000,Date.now()+retry*1000,reset*1000):undefined)
    }
    return response.json()
  }
  const w=c.GITHUB_REMEDIATION_TOKEN
  return {
    async head(repo:string,branch:string){
      try{const r=await api('/repos/'+repo+'/git/ref/heads/'+branch.split('/').map(enc).join('/'),w)
        if(r.ref!=='refs/heads/'+branch || r.object?.type!=='commit' || !oid(r.object.sha))conflict('Unverified branch reference.')
        return r.object.sha as string
      }catch(e){if(e instanceof GitError&&e.remoteStatus===404)return null;throw e}
    },
    async verifyBase(p:Patch){
      const repo=await api('/repos/'+p.repo,w)
      if(repo.full_name?.toLowerCase()!==p.repo || repo.default_branch!==p.target || repo.default_branch===p.branch)conflict('Target must be the configured repository’s current default branch.')
      const tree=await api('/repos/'+p.repo+'/git/trees/'+p.sha+'?recursive=1',w)
      if(tree.truncated || !Array.isArray(tree.tree))conflict('Cannot verify the complete base tree.')
      for(const f of p.files){
        const entry=tree.tree.find((e:{path:string})=>e.path===f.path)
        if(entry?.type!=='blob'||entry.mode!=='100644'||entry.sha!==f.blob||entry.sha!==blobId(f.before))conflict('Original file hash or regular-file mode changed.')
      }
      if(p.workflow){
        const name=p.files[0].after.split('\n').find((s,k)=>s!==p.files[0].before.split('\n')[k])?.trim().split(' ').at(-1)
        const manifest=await api('/repos/'+p.repo+'/contents/package.json?ref='+p.sha,w)
        let scripts
        try{scripts=JSON.parse(Buffer.from(manifest.content,'base64').toString('utf8')).scripts}catch{conflict('Could not verify the target npm script.')}
        if(!name || typeof scripts?.[name]!=='string')conflict('Approved npm script is absent from the pinned manifest.')
      }
    },
    async createBranch(p:Patch){await api('/repos/'+p.repo+'/git/refs',w,{ref:'refs/heads/'+p.branch,sha:p.sha})},
    async commit(p:Patch){
      const r=await api('/graphql',w,{query:'mutation Apply($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid}}}',variables:{input:{
        branch:{repositoryNameWithOwner:p.repo,branchName:p.branch},expectedHeadOid:p.sha,message:{headline:p.commitMessage},
        fileChanges:{additions:p.files.map(f=>({path:f.path,contents:Buffer.from(f.after).toString('base64')}))}}}})
      if(r.errors || !oid(r.data?.createCommitOnBranch?.commit?.oid))conflict('Commit response is unconfirmed. Reconcile the branch.')
      return r.data.createCommitOnBranch.commit.oid as string
    },
    async verifyCommit(p:Patch,sha:string){
      if(!oid(sha))conflict('Invalid remediation commit identifier.')
      const d=await api('/repos/'+p.repo+'/commits/'+sha,w)
      if(d.sha!==sha || d.parents?.length!==1 || d.parents[0].sha!==p.sha || d.commit?.message!==p.commitMessage ||
        d.files?.length!==p.files.length || !p.files.every(f=>d.files.some((v:{filename:string;sha:string;status:string})=>v.filename===f.path&&v.status==='modified'&&v.sha===blobId(f.after))))conflict('Branch content does not match the approved patch.')
      const tree=await api('/repos/'+p.repo+'/git/trees/'+sha+'?recursive=1',w)
      if(tree.truncated || !p.files.every(f=>tree.tree?.some((v:{path:string;mode:string;sha:string})=>v.path===f.path&&v.mode==='100644'&&v.sha===blobId(f.after))))conflict('Resulting file mode or hash differs from approval.')
    },
    async findPR(p:Patch,sha:string){
      const rows=await api('/repos/'+p.repo+'/pulls?state=all&head='+enc(p.repo!.split('/')[0]+':'+p.branch)+'&base='+enc(p.target!)+'&per_page=2',w)
      if(!rows.length)return null
      const pr=rows[0]
      if(rows.length!==1 || pr.head.repo?.full_name?.toLowerCase()!==p.repo || pr.head.ref!==p.branch || pr.head.sha!==sha || pr.base.ref!==p.target ||
        pr.base.repo?.full_name?.toLowerCase()!==p.repo || pr.title!==p.title || pr.body!==p.body || !Number.isSafeInteger(pr.number))conflict('Existing pull request does not match the approved action.')
      return {number:pr.number as number,url:'https://github.com/'+p.repo+'/pull/'+pr.number}
    },
    async openPR(p:Patch){await api('/repos/'+p.repo+'/pulls',w,{head:p.branch,base:p.target,title:p.title,body:p.body})},
    async checks(r:Remediation,signal:AbortSignal){
      const read=(path:string)=>api('/repos/'+r.repo+path,c.GITHUB_READ_TOKEN,undefined,signal)
      const pr=await read('/pulls/'+r.pr)
      if(pr.number!==r.pr || pr.base?.repo?.full_name?.toLowerCase()!==r.repo || pr.head?.sha!==r.commit || pr.head?.ref!==r.branch || pr.head?.repo?.full_name?.toLowerCase()!==r.repo || pr.base?.ref!==r.target)conflict('Pull request no longer points at the approved remediation commit.')
      const [checks,runs]=await Promise.all([read('/commits/'+r.commit+'/check-runs?filter=latest&per_page=100'),read('/actions/runs?head_sha='+r.commit+'&branch='+enc(r.branch)+'&per_page=100')])
      if(checks.total_count!==checks.check_runs?.length || runs.total_count!==runs.workflow_runs?.length)conflict('Validation results are incomplete.')
      const rows:Check[]=[]
      for(const x of checks.check_runs)if(x.head_sha===r.commit)rows.push({kind:'check',id:x.id,name:redact(x.name),app:x.app?.id,sha:x.head_sha,status:x.status,conclusion:x.conclusion,completed:x.completed_at,detail:redact(String(x.output?.title??'')).slice(0,300)})
      for(const x of runs.workflow_runs)if(x.head_sha===r.commit && x.head_branch===r.branch && ['push','pull_request'].includes(x.event) && x.head_repository?.full_name?.toLowerCase()===r.repo)
        rows.push({kind:'workflow',id:x.id,name:redact(x.path),sha:x.head_sha,status:x.status,conclusion:x.conclusion,completed:x.status==='completed'?x.updated_at:null,detail:redact(String(x.display_title??'')).slice(0,300)})
      return {prState:pr.merged?'merged':String(pr.state),rows}
    }
  }
}
export type Remote=ReturnType<typeof remote>
export function validateCI(r:Remediation,checks:Patch['checks'],prState:string,rows:Check[]):Validation{
  const at=new Date().toISOString(), exact=rows.filter(x=>x.sha===r.commit)
  const groups=[...checks.workflows.map(w=>exact.filter(x=>x.kind==='workflow'&&x.name===w)),...checks.checks.map(key=>exact.filter(x=>x.kind==='check'&&x.app+':'+x.name===key))]
  const relevant=groups.flat()
  let state:Validation['state']='CI passed'
  if(relevant.some(x=>x.status==='completed' && ['failure','cancelled','timed_out','action_required','startup_failure','stale'].includes(x.conclusion ?? '')))state='CI failed'
  else if(!groups.length || groups.some(group=>!group.length))state='Checks missing'
  else if(relevant.some(x=>!['completed','queued','in_progress','requested','waiting','pending'].includes(x.status)))state='Validation unavailable'
  else if(relevant.some(x=>x.status==='completed' && x.conclusion!=='success'))state='Validation unavailable'
  else if(relevant.some(x=>x.status!=='completed'))state='CI running'
  else if(relevant.some(x=>!x.completed || !Number.isFinite(Date.parse(x.completed))))state='Validation unavailable'
  const times=relevant.map(x=>x.completed).filter((x):x is string=>!!x&&Number.isFinite(Date.parse(x)))
  return {state,sha:r.commit!,prState,at,completed:state==='CI passed'||state==='CI failed'?times.sort().at(-1)??null:null,checks:exact,details:state==='Checks missing'?'Required check or workflow has not reported on this SHA.':''}
}
export function canRemediate(c:Config,u:User,p:Patch){return u.approver && c.REMEDIATION_APPROVER_IDS.includes(u.id) && (!p.workflow || c.REMEDIATION_WORKFLOW_APPROVER_IDS.includes(u.id))}
export async function publish(db:Store,c:Config,git:Remote,i:Incident,u:User,input:{ticket:string;workflowApproved:boolean;resume:boolean}){
  const p=buildPatch(i,c),blocked=policy(c,p)
  if(blocked || !canRemediate(c,u,p) || i.owner!==u.id || (p.workflow&&!input.workflowApproved))throw new Problem(403,blocked??'Separate remediation authorization is required.')
  checkTicket(c,i,u.id,'pr',p.hash,input.ticket)
  if (i.issue && i.issue.state !== 'created') conflict('Resolve the pending issue delivery before authorizing a pull request.')
  if(i.remediation?.stage==='opened' || (!!i.remediation)!==input.resume)conflict('Publication state changed. Refresh the approval center.')
  let r=i.remediation
  if(r && (r.hash!==p.hash || r.repo!==p.repo || r.source!==p.sha || r.branch!==p.branch || r.target!==p.target ||
    r.revision!==i.rev || r.actor!==u.id))conflict('Stored approval does not match the current patch or incident revision.')
  if(!r){r={hash:p.hash,repo:p.repo!,source:p.sha!,target:p.target!,branch:p.branch,revision:i.rev,actor:u.id,at:new Date().toISOString(),required:p.checks,stage:'approved'};i.remediation=r}
  const record=r
  const save=async(stage:Remediation['stage'],event:string)=>{record.stage=stage;record.revision=i.rev+1;activity(i,event,p.branch);await db.save(i)}
  record.revision=i.rev+1;activity(i,input.resume?'Reconciliation approved':'Pull request approval granted',p.hash);delete r.error
  await db.save(i) // CAS reservation before any remote effect.
  const base=async()=>{if(await git.head(r.repo,r.target)!==r.source)conflict('Target branch moved. Investigate the new commit before publishing.')}
  try {
    await base();await git.verifyBase(p)
    let head=await git.head(r.repo,r.branch)
    if(r.stage==='approved'){
      if(head)conflict('Proposed branch already exists.')
      await save('creating-branch','Branch creation requested')
      await git.createBranch(p);head=await git.head(r.repo,r.branch)
    }
    if(r.stage==='creating-branch'){
      if(!head && input.resume){await base();await git.createBranch(p);head=await git.head(r.repo,r.branch)}
      if(head!==r.source)conflict('Branch creation could not be confirmed at the approved base.')
      await save('branch','Branch created')
    }
    if(r.stage==='branch' || r.stage==='committing'){
      if(head===r.source){await base();await save('committing','Approved commit requested');await git.commit(p);head=await git.head(r.repo,r.branch)}
      if(!head || head===r.source)conflict('Commit delivery is unconfirmed.')
      await git.verifyCommit(p,head!)
      r.commit=head!;await save('commit','Approved changes committed')
    }
    if(r.stage==='commit'||r.stage==='opening-pr'){
      if(!r.commit || head!==r.commit)conflict('Remediation branch changed.')
      await git.verifyCommit(p,r.commit!);await base()
      let pr=await git.findPR(p,r.commit!)
      if(!pr){await save('opening-pr','Pull request requested');await git.openPR(p);pr=await git.findPR(p,r.commit!)}
      if(!pr)conflict('Pull request delivery is unconfirmed.')
      r.pr=pr!.number;r.url=pr!.url;r.ci={state:'Awaiting CI',at:new Date().toISOString(),sha:r.commit!,prState:'open',completed:null,checks:[],details:''}
      await save('opened','Pull request opened')
    }
  }catch(e){
    r.error=e instanceof Problem?e.message:'GitHub delivery is unconfirmed. Refresh and reconcile before continuing.'
    r.revision=i.rev+1;activity(i,'Remediation paused',r.error,'error');await db.save(i);throw new Problem(409,r.error)
  }
}
export async function monitor(db:Store,c:Config,git:Remote,i:Incident,signal:AbortSignal){
  const r=i.remediation
  if (i.issue?.state === 'sending') throw new Problem(409,'Wait for the issue delivery to finish before refreshing CI.')
  if(r?.stage!=='opened'||!r.commit||!r.pr||r.repo!==i.repo||r.repo!==c.DEMO_REPOSITORY||!c.REMEDIATION_REPOSITORIES.includes(r.repo))throw new Problem(409,'No eligible remediation pull request.')
  if(r.ci?.retryAt && Date.now()<r.ci.retryAt)throw new Problem(429,'Wait for the provider rate limit to reset.')
  const previous=r.ci?.state
  try{const {prState,rows}=await git.checks(r,signal);signal.throwIfAborted()
    r.ci=validateCI(r,r.required,prState,rows)
  }catch(e){signal.throwIfAborted()
    r.ci={state:'Validation unavailable',prState:'unknown',sha:r.commit,at:new Date().toISOString(),completed:null,checks:[],details:e instanceof Problem?e.message:'GitHub validation could not be retrieved.',retryAt:e instanceof GitError?e.retryAt:undefined}
  }
  if(previous!==r.ci.state)activity(i,r.ci.state==='CI running'?'CI checks running':['CI passed','CI failed'].includes(r.ci.state)?'CI checks completed':'CI status updated',r.ci.state+' · '+r.commit)
  await db.save(i)
}

