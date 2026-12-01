import core from './core.cjs';

export function createHandler(skill,{fetchImpl=fetch,logger=record=>console.info(record)}={}) {
 return async function handle(request,env) {
  const started=Date.now(),url=new URL(request.url),candidate=url.searchParams.get('request_id')||'';
  const requestId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate)?candidate:crypto.randomUUID();
  const origin=request.headers.get('Origin');
  const allowed=(env.ALLOWED_ORIGIN||'').split(',').map(s=>s.trim());
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin','X-Request-ID':requestId,'Access-Control-Expose-Headers':'X-Request-ID, Retry-After'};
  if(origin&&allowed.includes(origin))headers['Access-Control-Allow-Origin']=origin;
  let stage='origin',upstreamStatus=null,finishReason=null,retryAfter=null,modelController=null,modelTimer=null,modelTimedOut=false,callerSignal=null,onCallerAbort=null;
  const metadata=(status,code)=>({revision:'organizer-audit-20261029',request_id:requestId,stage,elapsed_ms:Math.max(0,Date.now()-started),http_status:status,code,upstream_status:upstreamStatus,finish_reason:finishReason,retry_after:retryAfter});
  const reply=(status,body,code)=>{const meta=metadata(status,code);logger({event:'organizer.finished',...meta});return new Response(JSON.stringify({...body,meta}),{status,headers});};
  const fail=(status,code,error)=>reply(status,{error},code);
  const advance=value=>{stage=value;logger({event:'organizer.stage',...metadata(null,'IN_PROGRESS')});};
  try {
   if(origin&&!allowed.includes(origin))return fail(403,'ORIGIN_DENIED','此网页未获授权调用整理服务');
   if(request.method==='OPTIONS'){
    logger({event:'organizer.finished',...metadata(204,'PREFLIGHT')});
    return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'600'}});
   }
   stage='routing';
   if(url.pathname!=='/organize'||request.method!=='POST')return fail(404,'NOT_FOUND','接口不存在');
   if(!env.DEEPSEEK_API_KEY||!env.ORGANIZER_CODE)return fail(503,'SERVICE_NOT_CONFIGURED','整理服务尚未完成配置');
   advance('authorization');
   const supplied=request.headers.get('Authorization')||'';
   const digest=async value=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
   const [a,b]=await Promise.all([digest(supplied),digest('Bearer '+env.ORGANIZER_CODE)]);
   if(a.reduce((n,v,i)=>n|(v^b[i]),0)!==0)return fail(401,'UNAUTHORIZED','整理授权码无效，请重新填写');
   callerSignal=request.signal;
   if(callerSignal?.aborted)return fail(499,'REQUEST_CANCELLED','本次整理已取消；原文已保留');
   advance('input');
   const maxBytes=100000;
   if(Number(request.headers.get('Content-Length'))>maxBytes)return fail(413,'INPUT_TOO_LARGE','输入过长，请分批整理');
   let input;
   try {
    const reader=request.body?.getReader();if(!reader)return fail(400,'INPUT_INVALID','请求内容为空');
    let count=0;const chunks=[];
    while(true){const part=await reader.read();if(part.done)break;count+=part.value.length;if(count>maxBytes){await reader.cancel();return fail(413,'INPUT_TOO_LARGE','输入过长，请分批整理');}chunks.push(part.value);}
    const bytes=new Uint8Array(count);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    input=core.validateInput(JSON.parse(new TextDecoder().decode(bytes)));
   } catch {
    if(callerSignal?.aborted)return fail(499,'REQUEST_CANCELLED','本次整理已取消；原文已保留');
    return fail(400,'INPUT_INVALID','原文、分类或日期格式无效，请检查输入');
   }
   if(callerSignal?.aborted)return fail(499,'REQUEST_CANCELLED','本次整理已取消；原文已保留');
   modelController=new AbortController();
   onCallerAbort=()=>modelController.abort();
   callerSignal?.addEventListener('abort',onCallerAbort,{once:true});
   modelTimer=setTimeout(()=>{modelTimedOut=true;modelController.abort();},45000);
   const instructions=skill.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,'');
   advance('upstream_request');
   const upstream=await fetchImpl('https://api.deepseek.com/chat/completions',{
    method:'POST',headers:{'Authorization':'Bearer '+env.DEEPSEEK_API_KEY,'Content-Type':'application/json'},
    signal:modelController.signal,body:JSON.stringify({model:'deepseek-flash',thinking:{type:'disabled'},response_format:{type:'json_object'},max_tokens:6000,
     messages:[{role:'system',content:instructions},{role:'user',content:JSON.stringify(input)}]})});
   upstreamStatus=upstream.status;
   if(!upstream.ok){
    retryAfter=upstream.headers.get('Retry-After');if(retryAfter)headers['Retry-After']=retryAfter;
    const reasons={400:'模型接口请求格式被拒绝，请维护者检查接口配置',401:'模型 API 密钥无效，请维护者检查后台密钥',402:'模型账户余额不足，请维护者检查账户余额',422:'模型接口参数被拒绝，请维护者检查模型配置',429:'模型请求过于频繁，请稍后重试',500:'模型服务内部错误，请稍后重试',503:'模型服务繁忙，请稍后重试'};
    return fail(502,'UPSTREAM_HTTP_ERROR',(reasons[upstream.status]||'模型服务暂时不可用')+'（上游 HTTP '+upstream.status+'）；原文已保留');
   }
   advance('upstream_response');
   const message=await upstream.json(),choice=message.choices?.[0];
   finishReason=['stop','length','content_filter','tool_calls'].includes(choice?.finish_reason)?choice.finish_reason:'unknown';
   if(finishReason!=='stop'||typeof choice?.message?.content!=='string')return fail(502,'MODEL_OUTPUT_INCOMPLETE','整理结果未完整返回，请减少单次内容后重试');
   advance('model_output');
   const result=JSON.parse(choice.message.content);
   advance('validation');
   const validated=core.validateResult(result,input);
   if(callerSignal?.aborted)return fail(499,'REQUEST_CANCELLED','本次整理已取消；原文已保留');
   stage='complete';return reply(200,validated,'OK');
  } catch(error){
   if(callerSignal?.aborted)return fail(499,'REQUEST_CANCELLED','本次整理已取消；原文已保留');
   if(modelTimedOut||error?.name==='TimeoutError')return fail(504,'UPSTREAM_TIMEOUT','模型响应超时，请减少单次内容后重试；原文已保留');
   if(stage==='upstream_request')return fail(502,'UPSTREAM_NETWORK_ERROR','无法连接模型服务，请稍后重试；原文已保留');
   if(stage==='upstream_response')return fail(502,'UPSTREAM_JSON_INVALID','模型响应格式无效，请稍后重试；原文已保留');
   if(stage==='model_output')return fail(502,'MODEL_OUTPUT_JSON_INVALID','模型返回的整理内容不是合法 JSON，请重新整理；原文已保留');
   if(stage==='validation'){
    const reasons={FACT_NUMBER_MISMATCH:'整理结果的金额或数字与原文不一致，请重新整理或手动核对',RESULT_CATEGORY_INVALID:'整理结果包含无效分类，请重新整理或手动选择',RESULT_DATE_INVALID:'整理结果包含无效日期或时间，请重新整理或手动核对',RESULT_FORMAT_INVALID:'整理结果字段不完整，请重新整理',RESULT_LINK_INVALID:'整理结果包含无原文依据的链接，请重新整理'};
    const code=Object.hasOwn(reasons,error?.code)?error.code:'RESULT_VALIDATION_FAILED';
    return fail(502,code,(reasons[code]||'整理结果未通过核对，请重试或手动编辑')+'；原文已保留');
   }
   return fail(500,'INTERNAL_ERROR','整理服务内部异常，请将请求编号提供给维护者；原文已保留');
  } finally {
   clearTimeout(modelTimer);if(onCallerAbort)callerSignal?.removeEventListener('abort',onCallerAbort);
  }
 };
}
