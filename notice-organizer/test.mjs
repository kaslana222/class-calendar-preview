import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import core from './core.cjs';
import {createHandler} from './service.mjs';

const text='仅限已完成认定的同学，每人800元。2026年10月30日17:00前交本人签字的申请表。报名：https://example.org/apply?a=1&b=2#form';
const input={text,categories:[{id:'aid',name:'资助'},{id:'all',name:'全体'}]};
const event={title:'补助申请',category_ids:['aid','all'],detail:text.split('报名：')[0],source:'',note:'',start_date:null,start_time:null,end_date:'2026-10-30',end_time:'17:00',time_evidence:{end_date:'2026年10月30日',end_time:'17:00'},links:[{label:'报名表',url:'https://example.org/apply?a=1&b=2#form'}],key_facts:[{kind:'金额',value:'每人800元',evidence:'每人800元'}]};
const result=()=>({events:[core.clone(event)],warnings:[]});
test('extracts URLs without changing parameters or fragment',()=>assert.deepEqual(core.extractUrls(text+'。'),[event.links[0].url]));
test('separates adjacent Chinese-delimited URLs and keeps balanced parentheses',()=>assert.deepEqual(core.extractUrls('报名：https://example.org/form；通知：https://example.org/wiki_(test)。'),['https://example.org/form','https://example.org/wiki_(test)']));
test('rejects internal uncertainty text in public summary or note',()=>{for(const field of ['detail','note']){let r=result();r.events[0][field]='尚无统一确认，请管理员核实';assert.throws(()=>core.validateResult(r,input),/内部存疑/);}});
test('clears fabricated date and raises a separate warning',()=>{const plain={text:'请大家完成报名，时间另行通知。',categories:input.categories};let r=result();r.events[0].detail=plain.text;r.events[0].links=[];r.events[0].key_facts=[];r.events[0].end_date='2026-11-30';r.events[0].end_time=null;r.events[0].time_evidence={};const out=core.validateResult(r,plain);assert.equal(out.events[0].end_date,null);assert.ok(out.warnings.some(w=>w.field==='end_date'));assert.ok(!out.events[0].detail.includes('2026-11-30'));});
test('rejects fabricated date written into summary',()=>{const plain={text:'完成报名，时间另行通知。',categories:input.categories};let r=result();Object.assign(r.events[0],{detail:'2026年11月30日截止',links:[],key_facts:[],time_evidence:{}});assert.throws(()=>core.validateResult(r,plain),/无原文依据的日期/);});
test('resolves relative dates only from supplied notice date',()=>{const relative={text:'明天21:30前完成。',categories:input.categories,notice_date:'2026-10-28'};let r=result();Object.assign(r.events[0],{detail:relative.text,end_date:'2026-10-29',end_time:'21:30',time_evidence:{end_date:'明天',end_time:'21:30'},links:[],key_facts:[]});assert.equal(core.validateResult(r,relative).events[0].end_date,'2026-10-29');delete relative.notice_date;assert.equal(core.validateResult(r,relative).events[0].end_date,null);});
test('accepts a second reliably inferred deadline in summary',()=>{const relative={text:'明天17:00前完成在线报名，下周一17:00前提交同一申请的纸质材料。',categories:input.categories,notice_date:'2026-10-28'};let r=result();Object.assign(r.events[0],{detail:'2026年10月29日17:00前在线报名，2026年11月2日17:00前提交同一申请的纸质材料。',end_date:'2026-10-29',end_time:'17:00',time_evidence:{end_date:'明天',end_time:'17:00'},links:[],key_facts:[]});r.warnings=[{event_index:0,field:'end_date',question:'请核对报名和纸质材料的两个截止时间',evidence:relative.text}];assert.equal(core.validateResult(r,relative).events[0].end_date,'2026-10-29');});
test('accepts legacy and multiple categories without duplicate IDs',()=>{assert.deepEqual(core.categoryIds({category:'aid'}),['aid']);assert.deepEqual(core.categoryIds({category_ids:['aid','all','aid']}),['aid','all']);});
test('retains all supplied facts, links and multiple categories',()=>{const out=core.validateResult(result(),input);assert.equal(out.events[0].detail,event.detail);assert.deepEqual(out.events[0].category_ids,['aid','all']);});
test('rejects fabricated link',()=>{let r=result();r.events[0].links[0].url='https://example.org/not-in-source';assert.throws(()=>core.validateResult(r,input),/没有的链接/);});
test('rejects invented category',()=>{let r=result();r.events[0].category_ids=['unknown'];assert.throws(()=>core.validateResult(r,input),/不存在的分类/);});
test('rejects fabricated evidence',()=>{let r=result();r.events[0].key_facts[0].evidence='未提供的证据';assert.throws(()=>core.validateResult(r,input),/证据无效/);});
test('reports missing amount even if another field is uncertain',()=>{let r=result();r.events[0].detail='提交申请';r.warnings=[{event_index:0,field:'end_date',question:'请核对日期',evidence:'10月30日'}];assert.ok(core.validateResult(r,input).warnings.some(w=>w.question.includes('800')));});
test('detects missing original numbers without trusting model key facts',()=>{let r=result();r.events[0].detail='提交申请';r.events[0].key_facts=[];assert.ok(core.validateResult(r,input).warnings.some(w=>w.question.includes('800')));});
test('reports unmapped source URL',()=>{let r=result();r.events[0].links=[];assert.ok(core.validateResult(r,input).warnings.some(w=>w.field==='links'));});
test('missing dates are allowed; invalid dates are rejected',()=>{let r=result();r.events[0].end_date=null;assert.ok(core.validateResult(r,input));r.events[0].end_date='2026-02-30';assert.throws(()=>core.validateResult(r,input),/无效日期/);});
test('rejects reversed dates',()=>{let r=result();r.events[0].start_date='2026-11-01';r.events[0].time_evidence.start_date='2026年11月1日';assert.throws(()=>core.validateResult(r,{...input,text:input.text+'开始于2026年11月1日。'}),/晚于/);});
test('public event excludes internal warnings and evidence',()=>{const e=core.publicEvent({...event,id:'existing',warnings:[{}]});assert.equal(e.id,'existing');assert.ok(!('key_facts'in e)&&!('warnings'in e));});
test('duplicates match title or source link without deciding replacement',()=>assert.equal(core.duplicates(event,[{id:'same',title:'其他标题',links:event.links},{id:'different',title:'无关通知'}]).length,1));
const data=events=>({class_name:'班级',categories:input.categories,events});
test('three way merge preserves remote-only additions and local additions',()=>{const b=data([{id:'a',title:'原通知',category:'aid'}]);const l=core.clone(b),r=core.clone(b);l.events.push({id:'l',title:'本机新增'});r.events.push({id:'r',title:'线上新增'});const m=core.mergeData(b,l,r);assert.equal(m.conflicts.length,0);assert.deepEqual(m.data.events.map(e=>e.id),['a','r','l']);});
test('three way merge rejects concurrent change to same notice',()=>{const b=data([{id:'a',title:'原通知'}]);const l=core.clone(b),r=core.clone(b);l.events[0].title='本机修改';r.events[0].title='线上修改';assert.equal(core.mergeData(b,l,r).conflicts.length,1);});
test('legacy-category normalization does not hide remote changes',()=>{const b=data([{id:'a',title:'原通知',category:'aid'}]);const l=core.clone(b),r=core.clone(b);l.events=l.events.map(core.publicEvent);r.events[0].title='线上修改';const merged=core.mergeData(b,l,r);assert.equal(merged.conflicts.length,0);assert.equal(merged.data.events[0].title,'线上修改');});
test('explicit local deletion preserves unrelated remote change',()=>{const b=data([{id:'a',title:'A'},{id:'b',title:'B'}]);const l=core.clone(b),r=core.clone(b);l.events.shift();r.events[1].title='线上B';assert.deepEqual(core.mergeData(b,l,r).data.events.map(e=>e.title),['线上B']);});

const skill=await fs.readFile(new URL('../docs/skills/class-notice-organizer/SKILL.md',import.meta.url),'utf8');
// These values are test fixtures, never real credentials.
const env={ALLOWED_ORIGIN:'https://calendar.example',ORGANIZER_CODE:'test-only-code',DEEPSEEK_API_KEY:'test-only-model-value'};
const request=(body=input,extra={})=>new Request('https://proxy.example/organize',{method:'POST',headers:{Origin:'https://calendar.example',Authorization:'Bearer test-only-code','Content-Type':'application/json',...(extra.headers||{})},body:JSON.stringify(body),...extra});
test('backend attaches maintained Skill and never exposes model key',async()=>{let call;const handle=createHandler(skill,{fetchImpl:async(url,options)=>{call={url,options};return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result())}}]});}});const response=await handle(request(),env);assert.equal(response.status,200);const payload=JSON.parse(call.options.body);assert.ok(payload.messages[0].content.includes('相互冲突的值'));assert.equal(payload.model,'deepseek-flash');assert.equal(payload.thinking.type,'disabled');assert.ok(!(await response.text()).includes(env.DEEPSEEK_API_KEY));});
test('backend denies missing authorization without model call',async()=>{let called=false;const response=await createHandler(skill,{fetchImpl:async()=>{called=true;}})(request(input,{headers:{Origin:'https://calendar.example'}}),env);assert.equal(response.status,401);assert.equal(called,false);});
test('backend denies unapproved origin',async()=>{const response=await createHandler(skill)(request(input,{headers:{Origin:'https://other.example',Authorization:'Bearer test-only-code'}}),env);assert.equal(response.status,403);});
test('unconfigured backend is explicit and makes no model call',async()=>{assert.equal((await createHandler(skill)(request(),{ALLOWED_ORIGIN:env.ALLOWED_ORIGIN})).status,503);});
test('oversized input is rejected before model call',async()=>{const response=await createHandler(skill)(request({...input,text:'字'.repeat(16001)}),env);assert.equal(response.status,400);});
test('malformed model JSON is rejected without echoing upstream content',async()=>{const response=await createHandler(skill,{fetchImpl:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:'invalid private upstream content'}}]})})(request(),env);assert.equal(response.status,502);assert.ok(!(await response.text()).includes('private upstream'));});
test('truncated model output is never accepted as a draft',async()=>{const response=await createHandler(skill,{fetchImpl:async()=>Response.json({choices:[{finish_reason:'length',message:{content:JSON.stringify(result())}}]})})(request(),env);assert.equal(response.status,502);});
test('upstream error is sanitized',async()=>{const response=await createHandler(skill,{fetchImpl:async()=>new Response('sensitive upstream text',{status:401})})(request(),env);assert.equal(response.status,502);assert.ok(!(await response.text()).includes('sensitive'));});
test('generated deployment bundle executes with maintained Skill',async()=>{
 const originalFetch=globalThis.fetch;let invoked=false;
 try{globalThis.fetch=async(url,options)=>{invoked=true;assert.ok(JSON.parse(options.body).messages[0].content.includes('time_evidence'));return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result())}}]});};
  const worker=(await import('./worker.bundle.mjs?test')).default;const response=await worker.fetch(request(),env);assert.equal(response.status,200);assert.equal(invoked,true);
 }finally{globalThis.fetch=originalFetch;}
});

const midnightInput={text:'请于11月1日24:00前完成报名。',categories:input.categories,context_year:2026};
function midnightResult(){return {events:[{...core.clone(event),detail:midnightInput.text,end_date:'2026-11-01',end_time:'24:00',time_evidence:{end_date:'11月1日',end_time:'24:00'},links:[],key_facts:[]}],warnings:[]};}
test('source-backed 24:00 becomes next-day 00:00 without mutating model result',()=>{
 const raw=midnightResult(),out=core.validateResult(raw,midnightInput);assert.equal(out.events[0].end_date,'2026-11-02');assert.equal(out.events[0].end_time,'00:00');assert.equal(raw.events[0].end_time,'24:00');assert.equal(out.events[0].detail,midnightInput.text);
});
test('normalized midnight can be validated again by the browser',()=>{
 const once=core.validateResult(midnightResult(),midnightInput);assert.deepEqual(core.validateResult(once,midnightInput),once);
});
test('model may already return the correctly normalized midnight pair',()=>{
 const raw=midnightResult();raw.events[0].end_date='2026-11-02';raw.events[0].end_time='00:00';const out=core.validateResult(raw,midnightInput);assert.equal(out.events[0].end_date,'2026-11-02');assert.equal(out.events[0].end_time,'00:00');
});
test('24:00 conversion handles year and leap-month boundaries',()=>{
 for(const [source,expected] of [['2026-12-31','2027-01-01'],['2028-02-29','2028-03-01']]){
  const raw=midnightResult(),text=source+' 24:00前完成报名。';Object.assign(raw.events[0],{detail:text,end_date:source,time_evidence:{end_date:source,end_time:'24:00'}});const out=core.validateResult(raw,{...midnightInput,text});assert.equal(out.events[0].end_date,expected);assert.equal(out.events[0].end_time,'00:00');
 }
});
test('24:00 start time rolls over its matching date',()=>{
 const raw=midnightResult();Object.assign(raw.events[0],{start_date:'2026-11-01',start_time:'24:00',end_date:null,end_time:null,time_evidence:{start_date:'11月1日',start_time:'24:00'}});const out=core.validateResult(raw,midnightInput);assert.equal(out.events[0].start_date,'2026-11-02');assert.equal(out.events[0].start_time,'00:00');
});
test('invalid or unsupported midnight times remain rejected',()=>{
 for(const time of ['24:01','25:00']){const raw=midnightResult();raw.events[0].end_time=time;assert.throws(()=>core.validateResult(raw,midnightInput),/无效日期或时间/);}
 const raw=midnightResult();raw.events[0].time_evidence.end_time='11月1日';assert.throws(()=>core.validateResult(raw,midnightInput),/无效日期或时间/);assert.throws(()=>core.validateResult(midnightResult(),{...midnightInput,context_year:undefined}),/无效日期或时间/);
});
test('backend accepts a source-backed midnight deadline',async()=>{
 const handle=createHandler(skill,{fetchImpl:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(midnightResult())}}]})});const response=await handle(request(midnightInput),env);assert.equal(response.status,200);assert.equal((await response.json()).events[0].end_date,'2026-11-02');
});
test('generated worker bundle normalizes a midnight deadline',async()=>{
 const originalFetch=globalThis.fetch;try{globalThis.fetch=async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(midnightResult())}}]});const worker=(await import('./worker.bundle.mjs?midnight')).default;const response=await worker.fetch(request(midnightInput),env);assert.equal(response.status,200);assert.equal((await response.json()).events[0].end_time,'00:00');}finally{globalThis.fetch=originalFetch;}
});
test('upstream failures keep useful status codes without echoing response contents',async()=>{
 for(const [status,expected] of [[400,'请求格式'],[401,'密钥无效'],[402,'余额不足'],[422,'参数'],[429,'过于频繁'],[500,'内部错误'],[503,'繁忙']]){
  const response=await createHandler(skill,{fetchImpl:async()=>new Response('fixture-private-upstream-content',{status})})(request(),env);assert.equal(response.status,502);const body=await response.text();assert.ok(body.includes(expected));assert.ok(body.includes('上游 HTTP '+status));assert.ok(!body.includes('fixture-private-upstream-content'));assert.equal(response.headers.get('Access-Control-Allow-Origin'),env.ALLOWED_ORIGIN);
 }
});
test('connection errors and invalid response JSON remain distinguishable and sanitized',async()=>{
 const network=await createHandler(skill,{fetchImpl:async()=>{throw new TypeError('fixture-private-network-detail');}})(request(),env);assert.equal(network.status,502);assert.ok((await network.text()).includes('无法连接模型服务'));
 const malformed=await createHandler(skill,{fetchImpl:async()=>new Response('fixture-private-invalid-json')})(request(),env);assert.equal(malformed.status,502);const body=await malformed.text();assert.ok(body.includes('模型响应格式无效'));assert.ok(!body.includes('fixture-private-invalid-json'));
});
test('model timeout returns a CORS-enabled 504 response',async()=>{
 const response=await createHandler(skill,{fetchImpl:async()=>{throw new DOMException('fixture timeout','TimeoutError');}})(request(),env);assert.equal(response.status,504);assert.ok((await response.text()).includes('模型响应超时'));assert.equal(response.headers.get('Access-Control-Allow-Origin'),env.ALLOWED_ORIGIN);
});

function plainResult(text,facts=[]){return {events:[{title:'申请通知',category_ids:['aid'],detail:text,source:'',note:'',start_date:null,start_time:null,end_date:null,end_time:null,time_evidence:{},links:[],key_facts:facts}],warnings:[]};}
const fact=(value,evidence,kind='金额')=>({kind,value,evidence});
const plainInput=text=>({text,categories:input.categories});
test('A1 rejects the reproduced 800 to 8000 amount error',()=>{
 const raw='补助每人800元。',r=plainResult('补助每人8000元。',[fact('每人8000元','每人800元')]);assert.throws(()=>core.validateResult(r,plainInput(raw)),e=>e.code==='FACT_NUMBER_MISMATCH');
});
test('A1 rejects an invented summary amount even without model key facts',()=>{
 assert.throws(()=>core.validateResult(plainResult('每人8000元。'),plainInput('每人800元。')),e=>e.code==='FACT_NUMBER_MISMATCH');
});
test('A1 compares a fact to its own evidence even if the amount occurs elsewhere',()=>{
 const raw='甲项目每人800元。乙项目每人8000元。';const r=plainResult(raw,[fact('甲项目每人8000元','甲项目每人800元')]);assert.throws(()=>core.validateResult(r,plainInput(raw)),e=>e.code==='FACT_NUMBER_MISMATCH');
});
test('A1 does not match an omitted numeric identifier by substring',()=>{
 const r=plainResult('报名编号8000。',[fact('编号800','编号800','编号')]);const out=core.validateResult(r,plainInput('报名编号800。'));assert.ok(out.warnings.some(w=>w.question.includes('800')));
});
test('A1 warns when an unsupported bare numeric fact is not monetary',()=>{
 const out=core.validateResult(plainResult('编号8000。',[fact('编号8000','编号800','编号')]),plainInput('编号800。'));assert.ok(out.warnings.some(w=>w.question.includes('数字是否与原文引文一致')));
});
test('A1 rejects changed monetary units and percentage magnitudes',()=>{
 for(const [source,summary] of [['每人800元。','每人800万元。'],['资助80%。','资助800%。']])assert.throws(()=>core.validateResult(plainResult(summary),plainInput(source)),e=>e.code==='FACT_NUMBER_MISMATCH');
});
test('A1 accepts equivalent amount formatting and exact decimal unit conversion',()=>{
 for(const [source,summary] of [['每人1,000.00元。','每人1000元。'],['每人0.08万元。','每人800元。'],['每人0.29万元。','每人2900元。'],['每人￥800。','每人800元。'],['资助80％。','资助80%。']]){
  const r=plainResult(summary,[fact(summary,source)]),out=core.validateResult(r,plainInput(source));assert.deepEqual(out.warnings,[],source+' -> '+summary);
 }
});
test('A1 keeps correct original values and still warns about omissions',()=>{
 assert.deepEqual(core.validateResult(plainResult('每人8000元。'),plainInput('每人8000元。')).warnings,[]);
 const out=core.validateResult(plainResult('请完成申请。'),plainInput('补助每人800元。'));assert.ok(out.warnings.some(w=>w.question.includes('800元')));
});
test('A1 does not reject supported relative dates in key facts',()=>{
 const raw='明天17:00前申请。',r=plainResult('2026年10月29日17:00前申请。',[fact('2026年10月29日17:00','明天17:00','截止时间')]);Object.assign(r.events[0],{end_date:'2026-10-29',end_time:'17:00',time_evidence:{end_date:'明天',end_time:'17:00'}});const out=core.validateResult(r,{...plainInput(raw),notice_date:'2026-10-28'});assert.deepEqual(out.warnings,[]);
});
const quiet=()=>{};
test('A3 correlates the same request ID through response headers and safe logs',async()=>{
 const records=[],id='00000000-1111-4222-8333-444444444444';const handle=createHandler(skill,{logger:r=>records.push(r),fetchImpl:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result())}}]})});const req=new Request('https://proxy.example/organize?request_id='+id,request());const response=await handle(req,env),body=await response.json();assert.equal(response.status,200);assert.equal(body.meta.request_id,id);assert.equal(response.headers.get('X-Request-ID'),id);assert.ok(response.headers.get('Access-Control-Expose-Headers').includes('X-Request-ID'));assert.ok(records.every(r=>r.request_id===id));assert.ok(records.some(r=>r.stage==='validation'));assert.equal(body.meta.stage,'complete');assert.equal(body.meta.finish_reason,'stop');assert.equal(body.meta.upstream_status,200);assert.equal(body.meta.revision,'organizer-audit-20261029');
 const logs=JSON.stringify(records);for(const privateValue of [env.DEEPSEEK_API_KEY,env.ORGANIZER_CODE,input.text,event.detail])assert.ok(!logs.includes(privateValue));
});
test('A3 replaces invalid caller request IDs with a bounded generated ID',async()=>{
 const response=await createHandler(skill,{logger:quiet})(new Request('https://proxy.example/organize?request_id=invalid%0Aid',request(input,{headers:{Origin:'https://calendar.example'}})),env);const body=await response.json();assert.equal(body.meta.code,'UNAUTHORIZED');assert.match(body.meta.request_id,/^[a-f0-9-]{36}$/);assert.ok(!body.meta.request_id.includes('invalid'));
});
test('A3 distinguishes malformed upstream JSON, model JSON, category and date errors',async()=>{
 const category=result();category.events[0].category_ids=['unknown'];const date=result();date.events[0].end_date='2026-02-30';
 const cases=[
  [()=>new Response('fixture-private-response'),'UPSTREAM_JSON_INVALID','upstream_response'],
  [()=>Response.json({choices:[{finish_reason:'stop',message:{content:'fixture-private-model-json'}}]}),'MODEL_OUTPUT_JSON_INVALID','model_output'],
  [()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(category)}}]}),'RESULT_CATEGORY_INVALID','validation'],
  [()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(date)}}]}),'RESULT_DATE_INVALID','validation'],
 ];
 for(const [factory,code,stage] of cases){const response=await createHandler(skill,{logger:quiet,fetchImpl:async()=>factory()})(request(),env),body=await response.json();assert.equal(response.status,502);assert.equal(body.meta.code,code);assert.equal(body.meta.stage,stage);assert.equal(response.headers.get('Access-Control-Allow-Origin'),env.ALLOWED_ORIGIN);assert.ok(!JSON.stringify(body).includes('fixture-private'));}
});
test('A3 preserves rate-limit Retry-After and makes only one upstream call',async()=>{
 let calls=0;const response=await createHandler(skill,{logger:quiet,fetchImpl:async()=>{calls++;return new Response('fixture private',{status:429,headers:{'Retry-After':'12'}});}})(request(),env);const body=await response.json();assert.equal(calls,1);assert.equal(body.meta.code,'UPSTREAM_HTTP_ERROR');assert.equal(body.meta.upstream_status,429);assert.equal(body.meta.retry_after,'12');assert.equal(response.headers.get('Retry-After'),'12');
});
test('A3 exposes the truncation reason without model content',async()=>{
 const response=await createHandler(skill,{logger:quiet,fetchImpl:async()=>Response.json({choices:[{finish_reason:'length',message:{content:'fixture private truncated text'}}]})})(request(),env);const body=await response.json();assert.equal(body.meta.code,'MODEL_OUTPUT_INCOMPLETE');assert.equal(body.meta.finish_reason,'length');assert.ok(!JSON.stringify(body).includes('fixture private'));
});
test('A2 forwards caller cancellation to the pending upstream request',async()=>{
 const caller=new AbortController();let signal,calls=0,ready;const begun=new Promise(resolve=>ready=resolve);
 const handle=createHandler(skill,{logger:quiet,fetchImpl:async(url,options)=>{signal=options.signal;calls++;ready();return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('fixture cancellation','AbortError')),{once:true}));}});
 const pending=handle(request(input,{signal:caller.signal}),env);await begun;caller.abort();const response=await pending,body=await response.json();assert.equal(signal.aborted,true);assert.equal(calls,1);assert.equal(response.status,499);assert.equal(body.meta.code,'REQUEST_CANCELLED');
});
test('A2 already-canceled requests do not invoke the model',async()=>{
 const caller=new AbortController();caller.abort();let calls=0;const response=await createHandler(skill,{logger:quiet,fetchImpl:async()=>{calls++;}})(request(input,{signal:caller.signal}),env);assert.equal(response.status,499);assert.equal(calls,0);
});
test('A3 non-Error rejections still return safe CORS JSON',async()=>{
 const response=await createHandler(skill,{logger:quiet,fetchImpl:async()=>Promise.reject(null)})(request(),env),body=await response.json();assert.equal(response.status,502);assert.equal(body.meta.code,'UPSTREAM_NETWORK_ERROR');assert.equal(response.headers.get('Access-Control-Allow-Origin'),env.ALLOWED_ORIGIN);
});
test('A3 authentication digest errors stay inside the safe response boundary',async()=>{
 const original=crypto.subtle.digest;try{crypto.subtle.digest=async()=>{throw new Error('fixture private digest detail');};const response=await createHandler(skill,{logger:quiet})(request(),env),body=await response.json();assert.equal(response.status,500);assert.equal(body.meta.code,'INTERNAL_ERROR');assert.equal(body.meta.stage,'authorization');assert.equal(response.headers.get('Access-Control-Allow-Origin'),env.ALLOWED_ORIGIN);assert.ok(!JSON.stringify(body).includes('fixture private'));}finally{crypto.subtle.digest=original;}
});
test('A3 timeout and validation errors carry stable diagnostic codes',async()=>{
 const timed=await createHandler(skill,{logger:quiet,fetchImpl:async()=>{throw new DOMException('fixture timeout','TimeoutError');}})(request(),env);assert.equal(timed.status,504);assert.equal((await timed.json()).meta.code,'UPSTREAM_TIMEOUT');
 const bad=plainResult('补助每人8000元。',[fact('每人8000元','每人800元')]);const response=await createHandler(skill,{logger:quiet,fetchImpl:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(bad)}}]})})(request(plainInput('补助每人800元。')),env);assert.equal((await response.json()).meta.code,'FACT_NUMBER_MISMATCH');
});
test('A2 deployment config explicitly enables incoming Request.signal',async()=>{
 const config=JSON.parse(await fs.readFile(new URL('./wrangler.jsonc',import.meta.url),'utf8'));assert.ok(config.compatibility_flags.includes('enable_request_signal'));
});
