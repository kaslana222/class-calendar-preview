(function(root,factory){var api=factory();if(typeof module==='object')module.exports=api;root.ClassNoticeCore=api;})(globalThis,function(){
'use strict';
function clone(v){return JSON.parse(JSON.stringify(v));}
function equal(a,b){
 if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
 if(Array.isArray(a)!==Array.isArray(b))return false;
 var ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
 return ak.length===bk.length&&ak.every(function(k,i){return k===bk[i]&&equal(a[k],b[k]);});
}
function categoryIds(e){var ids=Array.isArray(e.category_ids)?e.category_ids:(e.category?[e.category]:[]);
 return ids.filter(function(id,i){return typeof id==='string'&&id&&ids.indexOf(id)===i;});}
function publicEvent(e){var out=clone(e);delete out.key_facts;delete out.warnings;delete out.evidence;delete out.time_evidence;
 var ids=categoryIds(e);if(ids.length){out.category_ids=ids;out.category=ids[0];}return out;}
function validDate(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
function validTime(s){return typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);}
function extractUrls(text){return (text.match(/https?:\/\/[^\s<>"'“”‘’，。；、！？（）【】]+/g)||[]).map(function(s){
 s=s.replace(/[.,;!?]+$/,'');
 while(s.endsWith(')')&&(s.match(/\)/g)||[]).length>(s.match(/\(/g)||[]).length)s=s.slice(0,-1);
 while(s.endsWith(']')&&(s.match(/\]/g)||[]).length>(s.match(/\[/g)||[]).length)s=s.slice(0,-1);
 return s;
 }).filter(function(s,i,a){return a.indexOf(s)===i;});}
function dateFromEvidence(evidence,input){
 var m=evidence.match(/(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})日?/);
 var pad=function(n){return String(n).padStart(2,'0');};
 if(m)return m[1]+'-'+pad(m[2])+'-'+pad(m[3]);
 m=evidence.match(/(\d{1,2})月(\d{1,2})日?/);
 var year=input.context_year||(input.notice_date&&input.notice_date.slice(0,4));
 if(m&&year)return year+'-'+pad(m[1])+'-'+pad(m[2]);
 if(!input.notice_date)return null;
 var day=new Date(input.notice_date+'T00:00:00Z'),delta=null;
 if(/后天/.test(evidence))delta=2;else if(/明天/.test(evidence))delta=1;else if(/今天|当天|当日/.test(evidence))delta=0;
 if(delta===null){m=evidence.match(/(本|下)(?:周|星期)([一二三四五六日天])/);if(m){var weekday='一二三四五六日天'.indexOf(m[2]);if(weekday===7)weekday=6;delta=weekday-(day.getUTCDay()+6)%7+(m[1]==='下'?7:0);}}
 if(delta===null)return null;day.setUTCDate(day.getUTCDate()+delta);return day.toISOString().slice(0,10);
}
function timeFromEvidence(evidence){
 var m=evidence.match(/(?:凌晨|上午|中午|下午|晚上)?\s*(\d{1,2})[:：](\d{2})/);
 if(!m)m=evidence.match(/(?:凌晨|上午|中午|下午|晚上)?\s*(\d{1,2})(?:时|点)(?:(\d{1,2})分?)?/);
 if(!m)return null;var h=Number(m[1]),minute=Number(m[2]||0);
 if(/下午|晚上|中午/.test(m[0])&&h<12)h+=12;if(/凌晨|上午/.test(m[0])&&h===12)h=0;
 return String(h).padStart(2,'0')+':'+String(minute).padStart(2,'0');
}
var AMOUNT_PATTERN=/(?:(?:人民币|[¥￥])\s*(\d+(?:,\d{3})*(?:\.\d+)?)(?:\s*(万元|千元|元))?|(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万元|千元|元|%|％))/g;
function numberTokens(text){return new Set((String(text).match(/\d+(?:,\d{3})*(?:\.\d+)?/g)||[]).map(function(n){n=n.replace(/,/g,'');return n.includes('.')?n.replace(/0+$/,'').replace(/\.$/,''):n;}));}
function amountTokens(text){
 var out=new Map(),re=new RegExp(AMOUNT_PATTERN.source,'g'),m;
 while((m=re.exec(text))){
  var number=(m[1]||m[3]).replace(/,/g,''),unit=m[1]?(m[2]||'元'):m[4];
  var power=unit==='万元'?4:unit==='千元'?3:0,parts=number.split('.'),fraction=parts[1]||'';
  fraction+='0'.repeat(Math.max(0,power-fraction.length));
  var digits=parts[0]+fraction,places=fraction.length-power;
  var whole=(places?digits.slice(0,-places):digits).replace(/^0+(?=\d)/,'');
  var tail=places?digits.slice(-places).replace(/0+$/,''):'';
  var key=whole+(tail?'.'+tail:'')+'|'+(unit==='%'||unit==='％'?'%':'元');
  if(!out.has(key))out.set(key,m[0]);
 }return out;
}
function invalidResult(code,message){return Object.assign(new Error(message),{code:code});}

function validateInput(input){
 if(!input||typeof input.text!=='string'||!input.text.trim())throw new Error('请粘贴通知原文');
 if(input.text.length>16000)throw new Error('单次最多整理 16000 字，请分批粘贴');
 if(!Array.isArray(input.categories)||!input.categories.length||input.categories.length>50)throw new Error('分类列表无效');
 var seen={};var cats=input.categories.map(function(c){
  if(!c||typeof c.id!=='string'||!c.id||c.id.length>80||seen[c.id]||typeof c.name!=='string'||!c.name||c.name.length>80)throw new Error('分类列表无效');
  seen[c.id]=true;return {id:c.id,name:c.name,note:String(c.note||'').slice(0,300)};});
 var out={text:input.text,categories:cats};
 if(input.notice_date){if(!validDate(input.notice_date))throw new Error('原通知日期无效');out.notice_date=input.notice_date;}
 if(input.context_year){var y=Number(input.context_year);if(!Number.isInteger(y)||y<1900||y>2100)throw new Error('原通知年份无效');out.context_year=y;}
 return out;
}
function validateResult(result,input){
 input=validateInput(input);
 if(!result||!Array.isArray(result.events)||!Array.isArray(result.warnings)||result.events.length>40)throw invalidResult('RESULT_FORMAT_INVALID','整理结果格式不正确，请重新整理');
 var allowed=input.categories.map(function(c){return c.id;}),urls=extractUrls(input.text),sourceAmounts=amountTokens(input.text),warnings=[];
 function warn(i,field,question,evidence){warnings.push({event_index:i,field:field,question:question,evidence:evidence||''});}
 result.warnings.forEach(function(w){
  if(!w||typeof w.question!=='string'||!w.question.trim()||(w.event_index!==null&&(!Number.isInteger(w.event_index)||w.event_index<0||w.event_index>=result.events.length)))throw new Error('待确认问题格式不正确');
  if(w.evidence&&(!input.text.includes(w.evidence)))throw new Error('整理结果引用了原文中不存在的内容');
  warn(w.event_index,String(w.field||'input'),w.question,String(w.evidence||''));
 });
 var events=result.events.map(function(e,i){
  if(!e||typeof e.title!=='string'||!e.title.trim()||!Array.isArray(e.category_ids)||!Array.isArray(e.links)||!Array.isArray(e.key_facts))throw invalidResult('RESULT_FORMAT_INVALID','事项字段不完整');
  var out={title:e.title.trim(),category_ids:categoryIds(e),links:[],key_facts:[]};
  if(out.category_ids.some(function(id){return !allowed.includes(id);}))throw invalidResult('RESULT_CATEGORY_INVALID','整理结果包含不存在的分类');
  if(!out.category_ids.length)warn(i,'category_ids','请为这条通知选择至少一个分类');
  ['detail','source','note'].forEach(function(k){if(typeof e[k]!=='string')throw new Error('说明字段无效');out[k]=e[k];});
  if([out.title,out.detail,out.source,out.note].some(function(s){return /模型存疑|尚无统一确认|请管理员核实|存在歧义/.test(s);}))throw new Error('摘要混入了内部存疑提示，请重新整理或手动编辑');
  var midnight={};e=Object.assign({},e);
  ['start','end'].forEach(function(prefix){
   var dateKey=prefix+'_date',timeKey=prefix+'_time',evidence=e.time_evidence||{};
   var dateEvidence=evidence[dateKey],timeEvidence=evidence[timeKey];
   if(typeof dateEvidence!=='string'||!input.text.includes(dateEvidence)||typeof timeEvidence!=='string'||!input.text.includes(timeEvidence)||timeFromEvidence(timeEvidence)!=='24:00')return;
   var sourceDay=dateFromEvidence(dateEvidence,input);if(!validDate(sourceDay))return;
   var next=new Date(sourceDay+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);var nextDay=next.toISOString().slice(0,10);
   if((e[dateKey]===sourceDay&&e[timeKey]==='24:00')||(e[dateKey]===nextDay&&e[timeKey]==='00:00')){
    e[dateKey]=nextDay;e[timeKey]='00:00';midnight[dateKey]=midnight[timeKey]=true;
   }
  });
  out.time_evidence={};
  ['start_date','end_date','start_time','end_time'].forEach(function(k){
   var v=e[k];if(v!==null&&v!==undefined&&!(k.endsWith('date')?validDate(v):validTime(v)))throw invalidResult('RESULT_DATE_INVALID','整理结果包含无效日期或时间');out[k]=v||null;
   var evidence=e.time_evidence&&e.time_evidence[k];
   if(v){
    var supported=typeof evidence==='string'&&evidence&&input.text.includes(evidence)&&(midnight[k]||(k.endsWith('date')?dateFromEvidence(evidence,input):timeFromEvidence(evidence))===v);
    if(!supported){out[k]=null;warn(i,k,'请根据原通知确认'+({start_date:'开始日期',end_date:'截止日期',start_time:'开始时间',end_time:'截止时间'})[k]+'，模型给出的 '+v+' 缺少可核对的原文依据');}
    else out.time_evidence[k]=evidence;
   }
  });
  var writtenDates=([out.title,out.detail,out.note,out.source].join(' ').match(/\d{4}[年/.-]\d{1,2}[月/.-]\d{1,2}日?/g)||[]);
  var sourceDates=(input.text.match(/\d{4}[年/.-]\d{1,2}[月/.-]\d{1,2}日?|\d{1,2}月\d{1,2}日?|明天|后天|今天|当天|当日|(?:本|下)(?:周|星期)[一二三四五六日天]/g)||[]).map(function(s){return dateFromEvidence(s,input);});
  writtenDates.forEach(function(s){var value=dateFromEvidence(s,input);if(!sourceDates.includes(value)&&![out.start_date,out.end_date].includes(value))throw new Error('摘要包含无原文依据的日期，请重新整理');});
  if(out.start_date&&out.end_date&&out.start_date>out.end_date)throw new Error('开始日期晚于截止日期');
  if(out.start_date&&out.start_date===out.end_date&&out.start_time&&out.end_time&&out.start_time>out.end_time)throw new Error('开始时间晚于截止时间');
  e.links.forEach(function(l){
   if(!l||typeof l.url!=='string'||!urls.includes(l.url))throw invalidResult('RESULT_LINK_INVALID','整理结果出现原文中没有的链接');
   if(!out.links.some(function(x){return x.url===l.url;}))out.links.push({url:l.url,label:typeof l.label==='string'&&l.label.trim()?l.label.trim():'相关链接'});
  });
  var summary=[out.title,out.detail,out.note].join(' '),summaryNumbers=numberTokens(summary),summaryAmounts=amountTokens(summary);
  summaryAmounts.forEach(function(raw,key){if(!sourceAmounts.has(key))throw invalidResult('FACT_NUMBER_MISMATCH','摘要中的金额或比例与原文不一致');});
  e.key_facts.forEach(function(f){
   if(!f||typeof f.evidence!=='string'||!f.evidence||!input.text.includes(f.evidence)||typeof f.value!=='string')throw new Error('关键事实的原文证据无效');
   var factAmounts=amountTokens(f.value),evidenceAmounts=amountTokens(f.evidence);
   factAmounts.forEach(function(raw,key){if(!evidenceAmounts.has(key))throw invalidResult('FACT_NUMBER_MISMATCH','关键事实中的金额或比例与原文引文不一致');});
   out.key_facts.push({kind:String(f.kind||'事实'),value:f.value,evidence:f.evidence});
   var nums=Array.from(numberTokens(f.value.replace(AMOUNT_PATTERN,''))),evidenceNumbers=numberTokens(f.evidence);
   var dateFact=/时间|日期|截止/.test(String(f.kind||''));
   var dateConflict=dateFact&&warnings.some(function(w){return w.event_index===i&&/date|time/.test(w.field);});
   if(!dateFact&&nums.some(function(n){return !evidenceNumbers.has(n);})){
    if(/金额|费用|补助|补贴|价格/.test(String(f.kind||'')))throw invalidResult('FACT_NUMBER_MISMATCH','关键事实中的金额与原文引文不一致');
    warn(i,'detail','请核对关键事实中的数字是否与原文引文一致：'+f.value,f.evidence);
   }
   if((nums.some(function(n){return !summaryNumbers.has(n);})||Array.from(factAmounts.keys()).some(function(k){return !summaryAmounts.has(k);}))&&!dateConflict)warn(i,'detail','请对照原文检查摘要是否保留关键数字：'+f.value,f.evidence);
   if(/仅限|不受理|不得|不含|未领取|本人签字/.test(f.evidence)&&!summary.includes(f.evidence))warn(i,'detail','请核对摘要中的资格、限制或材料要求：'+f.value,f.evidence);
  });
  return out;
 });
 var published=events.map(function(e){return [e.title,e.detail,e.source,e.note,e.start_date,e.end_date,e.start_time,e.end_time,e.links.map(function(l){return l.url;}).join(' ')].join(' ');}).join(' ');
 var publishedNumbers=numberTokens(published),publishedAmounts=amountTokens(published);
 sourceAmounts.forEach(function(raw,key){if(!publishedAmounts.has(key)&&!warnings.some(function(w){return amountTokens(w.evidence).has(key);}))warn(null,'detail','请核对原文中的金额或比例 '+raw+' 是否已保留在相应通知中',raw);});
 numberTokens(input.text.replace(AMOUNT_PATTERN,'')).forEach(function(n){if(!publishedNumbers.has(n)&&!warnings.some(function(w){return numberTokens(w.evidence+' '+w.question).has(n);}))warn(null,'detail','请核对原文中的数值 '+n+' 是否已保留在相应通知中',n);});
 (input.text.match(/(?:仅限|不受理|不得|不含|未领取|本人签字)[^。；\n]{0,100}/g)||[]).forEach(function(clause){if(!published.includes(clause)&&!warnings.some(function(w){return w.evidence.includes(clause);}))warn(null,'detail','请核对这项限制是否已完整保留：'+clause,clause);});
 urls.forEach(function(url){if(!events.some(function(e){return e.links.some(function(l){return l.url===url;});})&&!warnings.some(function(w){return w.question.includes(url)||w.evidence.includes(url);}))warn(null,'links','请确认这个链接的用途及对应事项：'+url,url);});
 if(!events.length&&!warnings.length)warn(null,'input','原文中未识别到可整理的通知');
 return {events:events,warnings:warnings.filter(function(w,i,a){return a.findIndex(function(x){return equal(x,w);})===i;})};
}
function duplicates(draft,events){var title=draft.title.replace(/[\s，。；：、,.!！?？:]/g,'').toLowerCase();
 return events.filter(function(e){var t=String(e.title||'').replace(/[\s，。；：、,.!！?？:]/g,'').toLowerCase();
  return t===title||(Math.min(t.length,title.length)>=6&&(t.includes(title)||title.includes(t)))||(draft.links||[]).some(function(l){return (e.links||[]).some(function(o){return o.url===l.url;});});});}
function mergeData(base,local,remote){
 var conflicts=[],out=clone(remote);
 function choose(b,l,r,name){if(equal(l,b))return clone(r);if(equal(r,b)||equal(l,r))return clone(l);conflicts.push(name);return clone(r);}
 ['class_name','categories'].forEach(function(k){out[k]=choose(base[k],local[k],remote[k],k);});
 var bm={},lm={},rm={};base.events.forEach(function(e){bm[e.id]=e;});local.events.forEach(function(e){lm[e.id]=e;});remote.events.forEach(function(e){rm[e.id]=e;});
 var ids=remote.events.map(function(e){return e.id;});local.events.forEach(function(e){if(!ids.includes(e.id))ids.push(e.id);});
 out.events=[];ids.forEach(function(id){var b=bm[id],l=lm[id],r=rm[id],value;
  var bn=b&&publicEvent(b),ln=l&&publicEvent(l),rn=r&&publicEvent(r);
  if(equal(ln,bn))value=r;else if(equal(rn,bn)||equal(ln,rn))value=l;else{conflicts.push((l||r||b).title||id);value=r;}
  if(value)out.events.push(publicEvent(value));});
 return {data:out,conflicts:conflicts};
}
return {clone:clone,equal:equal,categoryIds:categoryIds,publicEvent:publicEvent,validDate:validDate,validTime:validTime,extractUrls:extractUrls,validateInput:validateInput,validateResult:validateResult,duplicates:duplicates,mergeData:mergeData};
});
