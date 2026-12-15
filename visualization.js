/* Uses the same local SQLite worker as Run and Check. No external services. */
'use strict';
const traceViews=new Map();let traceRequest=0;
function traceTable(result,previous,maxRows=8){
  if(!result)return '<p class="muted">这一步没有可显示的表格。</p>';
  const priorColumns=(previous?.columns||[]).map(c=>c.toLowerCase()),fresh=result.columns.map(c=>!priorColumns.includes(c.toLowerCase())&&!!previous),same=previous&&JSON.stringify(previous.columns)===JSON.stringify(result.columns);
  const counts=new Map();if(same)for(const row of previous.values){const key=JSON.stringify(row);counts.set(key,(counts.get(key)||0)+1);}
  const changed=result.values.map(row=>{const key=JSON.stringify(row),n=counts.get(key)||0;if(n){counts.set(key,n-1);return false;}return !!same;});
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="分步数据表格，可横向滚动"><table><thead><tr>${result.columns.map((c,i)=>`<th scope="col" class="${fresh[i]?'trace-new-column':''}">${escapeHTML(c)}${fresh[i]?'<small>新增 / 计算列</small>':''}</th>`).join('')}</tr></thead><tbody>${result.values.slice(0,maxRows).map((row,r)=>`<tr class="${changed[r]?'trace-changed-row':''}">${row.map((v,i)=>`<td class="${fresh[i]?'trace-new-column':''}" title="${escapeHTML(v===null?'NULL':v)}">${v===null?'<span class="null">NULL</span>':escapeHTML(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${result.values.length===0?'<p class="muted">这一步得到 0 行；不代表 SQL 出错。</p>':''}<p class="trace-table-count">${result.values.length} 行 × ${result.columns.length} 列${result.values.length>maxRows?' · 先展示前 '+maxRows+' 行':''}${result.truncated?' · 引擎已截取结果':''}</p>`;
}
function traceShell(id){return `<div class="trace-view" id="${id}" aria-live="polite"><p class="muted">正在计算每一步的真实表格…</p></div>`;}
function renderTrace(id){
  const view=traceViews.get(id),host=$(id);if(!view||!host)return;
  const step=view.data.steps[view.index],previous=view.index?view.data.steps[view.index-1].result:null,result=step.result;
  const input=previous||result,limit=view.rowLimit||8;
  const summary=result&&previous?`${previous.values.length} 行 → ${result.values.length} 行 · ${previous.columns.length} 列 → ${result.columns.length} 列`:'从输入开始观察';
  host.innerHTML=`<p class="trace-scope">逻辑教学快照：每一步都是真实 SQL 查询；不是数据库内部的物理执行顺序。</p><div class="trace-step-list" role="group" aria-label="选择查询步骤">${view.data.steps.map((s,i)=>`<button data-step="${i}" aria-pressed="${i===view.index}">${i+1}. ${escapeHTML(s.title)}${s.error?' · 无法执行':''}</button>`).join('')}</div><div class="trace-current"><div><span class="eyebrow">第 ${view.index+1} / ${view.data.steps.length} 步</span><h3>${escapeHTML(step.title)}</h3></div><span class="badge">${escapeHTML(summary)}</span></div><p class="trace-explanation">${escapeHTML(step.explanation)}</p><div class="trace-tables">${previous?`<section><h4>上一步的表格</h4>${traceTable(input,null)}</section>`:''}<section><h4>${previous?'这一步之后':'当前输入'}</h4>${step.error?`<p class="trace-error">${escapeHTML(explainError(step.error))}</p>`:traceTable(result,previous)}</section></div><details class="trace-sql"><summary>查看这一步实际运行的 SQL</summary><pre><code>${escapeHTML(step.sql)}</code></pre></details><div class="trace-navigation"><button data-back ${view.index===0?'disabled':''}>上一步</button><span>${view.index+1} / ${view.data.steps.length}</span><button data-forward ${view.index===view.data.steps.length-1?'disabled':''}>下一步</button></div>${view.data.originalError?`<p class="trace-error">完整 SQL 仍有错误：${escapeHTML(explainError(view.data.originalError))} 可沿步骤检查哪一层开始失败。</p>`:''}${view.data.notes?.length?`<details><summary>拆解范围与说明</summary><ul>${view.data.notes.map(note=>`<li>${escapeHTML(note)}</li>`).join('')}</ul></details>`:''}`;
  host.querySelectorAll('.trace-tables section').forEach((section,i)=>{const tableResult=previous&&i===0?input:result;if(tableResult&&tableResult.values.length>8){section.innerHTML=`<h4>${previous&&i===0?'上一步的表格':previous?'这一步之后':'当前输入'}</h4>${traceTable(tableResult,previous&&i===1?previous:null,limit)}`;}});
  if([previous,result].some(r=>r&&r.values.length>limit)){const more=document.createElement('button');more.textContent='显示更多行';more.onclick=()=>{view.rowLimit=limit+16;renderTrace(id);};host.querySelector('.trace-tables').after(more);}
  host.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{view.index=Number(b.dataset.step);view.rowLimit=8;renderTrace(id);});
  host.querySelector('[data-back]').onclick=()=>{view.index--;renderTrace(id);};host.querySelector('[data-forward]').onclick=()=>{view.index++;renderTrace(id);};
  if(view.compare&&view.index===view.data.steps.length-1&&result)host.insertAdjacentHTML('beforeend',comparisonHTML(result,view.compare,view.ordered));
}
function comparisonHTML(result,target,ordered){
  if(result.truncated)return '<p class="trace-error">结果已截取，暂不做逐行对照。请缩小查询范围。</p>';
  const counts=new Map(target.values.map(row=>[JSON.stringify(row),0]));for(const row of target.values){const k=JSON.stringify(row);counts.set(k,counts.get(k)+1);}
  const extra=[];for(const row of result.values){const key=JSON.stringify(row),n=counts.get(key)||0;if(n)counts.set(key,n-1);else extra.push(row);}
  const missing=[];for(const [key,n] of counts)for(let i=0;i<n;i++)missing.push(JSON.parse(key));
  const columnsMatch=result.columns.length===target.columns.length;
  const normalize=v=>typeof v==='number'?Math.round(v*1e6)/1e6:v;
  const equalRows=(a,b)=>a.length===b.length&&a.every((v,i)=>normalize(v)===normalize(b[i]));
  const orderedMatch=!ordered||(result.values.length===target.values.length&&result.values.every((r,i)=>equalRows(r,target.values[i])));
  const approximatelyEqual=columnsMatch&&result.values.length===target.values.length&&result.values.every(r=>target.values.some(t=>equalRows(r,t)));
  const exact=!extra.length&&!missing.length&&columnsMatch&&orderedMatch;
  return `<section class="trace-comparison"><h4>和本题示例预期对照</h4><p>${exact?'当前示例结果一致。仍需点击“检查答案”验证另外两组数据。':!columnsMatch?`列数不同：预期 ${target.columns.length} 列，实际 ${result.columns.length} 列。`:!extra.length&&!missing.length&&!orderedMatch?'值相同，但题目要求的顺序不同。':approximatelyEqual?'存在小数差异或重复次数差异；正式判题会按数值容差与重复行计数检查。':`实际多出 ${extra.length} 行，缺少 ${missing.length} 行。列的顺序、NULL 和重复次数都需要一致。`}</p>${!exact&&extra.length?`<h4>实际多出的行（最多 6 行）</h4>${traceTable({columns:result.columns,values:extra.slice(0,6)},null,6)}`:''}${!exact&&missing.length?`<h4>预期有、实际没有的行（最多 6 行）</h4>${traceTable({columns:target.columns,values:missing.slice(0,6)},null,6)}`:''}</section>`;
}
async function loadTrace(id,sql,dataset,steps=null,compare=null,ordered=false){
  if(!ready||busy){if($(id))$(id).innerHTML='<p class="muted">请等查询引擎就绪或本次运行结束，再点击“分步表格”。</p>';return;}
  const token=++traceRequest,lesson=active.id;busy=true;updateButtons();$('traceBtn').disabled=true;
  try{
    const data=await rpc({kind:'trace',sql,dataset,steps});
    if(token!==traceRequest||!$(id)||active.id!==lesson)return;
    traceViews.set(id,{data,index:0,compare,ordered});renderTrace(id);
  }catch(e){if($(id))$(id).innerHTML=`<p class="trace-error">${escapeHTML(explainError(e.message))}</p><p>先补全语句或查看参考答案的分步表格，再回来对照。</p>`;}
  finally{busy=false;updateButtons();$('traceBtn').disabled=!ready;}
}
function showCurrentTrace(){
  if(!active)return;rememberDraft();save();$('tracePanel').hidden=false;$('queryTrace').innerHTML=traceShell('queryTraceInner');
  const ex=getExercise(),compare=exerciseMode==='card'?null:mode==='bank'?toResult(active.expected):exerciseMode==='practice'?toResult(active.practice.expected):null;
  loadTrace('queryTraceInner',$('editor').value,mode==='tutorial'||exerciseMode==='card'?'campus':active.dataset,null,compare,ex?.ordered||false);
  $('tracePanel').scrollIntoView({block:'nearest',behavior:window.matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
}
$('traceBtn').onclick=showCurrentTrace;$('readingTraceBtn').onclick=()=>{if(!active)return;if(mode==='tutorial')switchExercise('example');openPracticeDialog();showCurrentTrace();};$('closeTrace').onclick=()=>$('tracePanel').hidden=true;
function resetTrace(){traceRequest++;traceViews.clear();$('tracePanel').hidden=true;}
function answerChoices(){
  if(mode==='bank')return active.solutions||[{title:'参考解法',sql:active.answer,idea:active.concept,pitfalls:active.rules}];
  return [{title:active.practice?'课程自测参考解法':'完整示例',sql:active.practice?.answer||active.sql,idea:active.explanation,pitfalls:'可以先比较每一步的行数和新增列，再自己改一个地方。'}];
}
function showAnswerPanel(index=0){
  if(!active)return;const choices=answerChoices(),choice=choices[index];
  const sources=active.sources||[];
  const body=`<div class="answer-picker"><label for="solutionChoice">选择解法${choices.length>1?' · '+choices.length+' 种思路':''}</label><select id="solutionChoice">${choices.map((c,i)=>`<option value="${i}" ${i===index?'selected':''}>${escapeHTML(c.title)}</option>`).join('')}</select></div>${sectionHTML('SQL 参考答案',choice.sql)}${(choice.learningSteps||[]).map(([h,b])=>sectionHTML(h,b)).join('')}${sectionHTML('为什么这样写',choice.idea||'先确定输入、输出与中间结果的粒度。')}${choice.when?sectionHTML('什么时候适合',choice.when):''}${sectionHTML('容易错在哪里',choice.pitfalls||'检查并列、NULL、重复行与日期边界。')}<p class="muted">本练习室使用 SQLite；这是本题参考解法，不是 LeetCode 官方题解。实际性能还取决于索引、数据量和执行计划。</p>${sources.length?`<p class="muted">延伸阅读：${sources.map(s=>`<a href="${escapeHTML(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(s.title)}</a>`).join(' · ')}</p>`:''}<div id="answerTrace"></div>`;
  openModal((mode==='bank'?'参考答案 · ':'本节讲解 · ')+active.title,body,[['看这一解法的分步表格',()=>{const host=$('answerTrace');host.innerHTML=traceShell('answerTraceInner');loadTrace('answerTraceInner',choice.sql,mode==='bank'?active.dataset:'campus',choice.steps||null);host.scrollIntoView({block:'start'});}],['放入编辑器',()=>{
    if($('editor').value.trim()&&$('editor').value!==choice.sql)openModal('替换当前草稿？','<p>将用当前选择的解法替换编辑区。关闭此弹窗会保留原草稿。</p>',[['确认替换',()=>useAnswer(choice.sql)]]);else useAnswer(choice.sql);
  }]]);
  $('solutionChoice').onchange=e=>showAnswerPanel(Number(e.target.value));
}
function showInterviewGuide(){
  const guide=content.interviewGuide;
  openModal(guide.title,`<p>${escapeHTML(guide.intro)}</p><div class="pattern-grid">${guide.patterns.map(p=>`<span class="badge">${escapeHTML(p)}</span>`).join('')}</div>${sectionHTML('面试时先讲这四件事','1. 一行代表谁：用户、订单、明细还是分组？\n2. 哪些边界：并列、NULL、重复日期、零分母？\n3. 哪些中间表：先汇总、再排名，还是先过滤、再 LAG？\n4. 为什么选这个解法：清晰度、扩展性和实际性能如何权衡？')}${sectionHTML('SQL 方言提示',guide.dialect)}<p><a href="${escapeHTML(guide.source)}" target="_blank" rel="noopener noreferrer">查看 LeetCode SQL 50 学习计划</a></p>`,[['开始 12 道面试专项',()=>{$('modal').close();switchMode('bank');selectLesson('q81');}]]);
}
$('interviewBtn').onclick=()=>content&&showInterviewGuide();
