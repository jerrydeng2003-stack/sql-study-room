'use strict';
let live={history:[],index:-1,dataset:null,pending:false,version:0,limit:8};
const liveCurrent=()=>live.history[live.index];
const liveDataset=()=>mode==='tutorial'||exerciseMode==='card'?'campus':active.dataset;
function resetWorkbench(){
  live={history:[],index:-1,dataset:liveDataset(),pending:true,version:live.version+1,limit:8};
  const tables=content.schemas[live.dataset].tables;
  const referenced=($('editor').value.match(/\bFROM\s+([\w]+)/i)||[])[1];
  const chosen=tables.find(t=>t.name===referenced)||tables.find(t=>t.name===({campus:'students',activity:'activity',work:'employees',shop:'orders'}[live.dataset]))||tables[0];
  $('liveSource').innerHTML=tables.map(t=>`<option ${t.name===chosen.name?'selected':''}>${escapeHTML(t.name)}</option>`).join('');
  $('stepInput').value='';$('stepError').hidden=true;$('liveHistory').replaceChildren();$('liveChange').textContent='正在读取起始表…';
  updateLiveExamples();updateWorkbenchButtons();
}
function updateLiveExamples(){
  const columns=content.schemas[live.dataset].tables.find(t=>t.name===$('liveSource').value).columns.map(c=>c.name),examples=[];
  if(columns.includes('age'))examples.push('WHERE age >= 20','age + 1 AS next_age','ORDER BY age DESC','SELECT city, COUNT(*) AS n GROUP BY city');
  else if(columns.includes('day'))examples.push('LAG(day) OVER (PARTITION BY user_id ORDER BY day) AS previous_day',"WHERE minutes >= 30",'SELECT user_id, COUNT(*) AS n GROUP BY user_id');
  else if(columns.includes('salary'))examples.push('salary * 1.1 AS proposed_salary','ORDER BY salary DESC','SELECT department_id, AVG(salary) AS avg_salary GROUP BY department_id');
  else examples.push('LIMIT 3',`COUNT(*) AS row_count`);
  $('stepExamples').innerHTML=examples.map(x=>`<button data-example="${escapeHTML(x)}">${escapeHTML(x)}</button>`).join('');
  $('stepExamples').querySelectorAll('button').forEach(b=>b.onclick=()=>{$('stepInput').value=b.dataset.example;$('stepInput').focus();});
}
function updateWorkbenchButtons(){
  const locked=!ready||busy||!active;
  for(const id of ['applyStep','stepInput','liveSource'])$(id).disabled=locked;
  $('undoStep').disabled=locked||live.index<=0;$('redoStep').disabled=locked||live.index>=live.history.length-1;
  $('resetStep').disabled=locked||!liveCurrent();$('copyStepSQL').disabled=locked||!liveCurrent();
  $('liveHistory').querySelectorAll('button').forEach(b=>b.disabled=locked);
  if(live.pending&&!locked){live.pending=false;initializeLive();}
}
async function initializeLive(){
  const token=live.version,table=$('liveSource').value,dataset=live.dataset;
  busy=true;updateButtons();
  try{
    const sql='SELECT * FROM "'+table.replace(/"/g,'""')+'";',result=await rpc({kind:'run',dataset,sql});
    if(token!==live.version)return;
    live.history=[{sql,result,label:'原表 · '+table,kind:'source',note:'这是完整的示例数据。输入一步操作并回车，表格就在这里改变。'}];live.index=0;showLive();
  }catch(e){if(token===live.version)liveError(e.message);}
  finally{busy=false;updateButtons();}
}
function liveError(message){$('stepError').hidden=false;$('stepError').textContent=explainError(message)+' 当前表和已成功的步骤保留，你可以直接修改后再回车。';}
function recordWorkbench(result,sql,label='完整 SQL',kind='query',note='已运行你的完整 SQL；与上一张表比较变化。'){
  if(live.dataset!==liveDataset())return;
  live.history=live.history.slice(0,live.index+1);live.history.push({result,sql,label,kind,note});
  if(live.history.length>30)live.history.shift();live.index=live.history.length-1;
  $('stepError').hidden=true;showLive();
}
function showLive(){
  const current=liveCurrent();if(!current)return;actual=current.result;resultTab='actual';page=0;
  $('liveHistory').innerHTML=live.history.map((h,i)=>`<button data-live-step="${i}" aria-pressed="${i===live.index}" title="${escapeHTML(h.label)}">${i}. ${escapeHTML(h.label.length>45?h.label.slice(0,45)+'…':h.label)}</button>`).join('');
  $('liveHistory').querySelectorAll('button').forEach(b=>{b.disabled=busy;b.onclick=()=>{live.index=Number(b.dataset.liveStep);$('stepError').hidden=true;showLive();};});
  const previous=live.history[live.index-1]?.result,d=SQLRoomStep.diff(previous,current.result);
  const changed=previous?`${previous.values.length} 行 → ${current.result.values.length} 行 · ${previous.columns.length} 列 → ${current.result.columns.length} 列`:`${current.result.values.length} 行 · ${current.result.columns.length} 列`;
  const details=previous?(current.kind==='aggregate'||current.kind==='project'&&!d.matched?'已生成新的选择 / 汇总结果':[`保留 ${d.matched} 行`,d.removed.length?`移出 ${d.removed.length} 行`:'',d.added?`新增 ${d.added} 行`:'',d.addedColumns.length?`新增 ${d.addedColumns.length} 列`:'',d.removedColumns.length?`移出列：${d.removedColumns.join('、')}`:'',d.changed?`${d.changed} 行的值改变`:'',current.kind==='sort'?`${d.moved} 行移动位置`:''].filter(Boolean).join(' · ')):'';
  $('liveChange').textContent=changed+(details?' ｜ '+details:'');
  setStatus(current.note+(current.result.truncated?' 结果最多展示 2000 行。':''),'success');renderResults();updateWorkbenchButtons();
}
async function applyLiveStep(){
  if(!ready||busy||!liveCurrent())return;
  const input=$('stepInput').value;if(!input.trim()){$('stepInput').focus();return;}
  if(live.index>=29){liveError('已达到本次 30 步的上限。可以撤回，或回到原表重新开始。');return;}
  const token=live.version,current=liveCurrent();busy=true;updateButtons();$('stepError').hidden=true;
  try{
    const op=await rpc({kind:'step',dataset:live.dataset,current:current.sql,input});
    if(token!==live.version)return;
    recordWorkbench(op.result,op.sql,input,op.kind,op.note);$('stepInput').value='';
  }catch(e){if(token===live.version)liveError(e.message);}
  finally{busy=false;updateButtons();if(token===live.version){showLive();$('stepInput').focus();document.querySelector('.workbench-entry').scrollIntoView({block:'start',behavior:'instant'});}}
}
function workbenchTable(result){
  const current=liveCurrent(),previous=live.history[live.index-1]?.result,d=SQLRoomStep.diff(previous,result);
  const cell=v=>v===null?'<span class="null">NULL</span>':escapeHTML(v);
  const start=page*8,rows=d.rows.slice(start,start+8),added=new Set(d.addedColumns);
  const status=r=>!previous?'原始行':current.kind==='aggregate'?'汇总行':r.status==='added'?'新增 / 结果行':r.status==='changed'?'值改变':r.status==='moved'&&current.kind==='sort'?`第 ${r.oldIndex+1} → ${r.index+1} 行`:'保留';
  let html=`<div class="table-scroll live-table" role="region" aria-label="实时变化的数据表格，可横向滚动" tabindex="0"><table><thead><tr><th scope="col">本步变化</th>${result.columns.map((c,i)=>`<th scope="col" class="${added.has(i)?'live-new-col':''}">${escapeHTML(c)}${added.has(i)?'<small>＋ 新增列</small>':''}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr class="${r.status==='added'&&previous?'live-added-row':''}"><td class="live-row-status">${status(r)}</td>${r.row.map((v,i)=>`<td class="${added.has(i)?'live-new-col':''} ${r.cells&&i in r.cells?'live-changed-cell':''}">${r.cells&&i in r.cells?`<del>${cell(r.cells[i])}</del><span aria-label="变为"> → </span>`:''}${cell(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  if(!rows.length)html+='<p class="empty">现在是 0 行。可以撤回一步，或修改条件重新尝试。</p>';
  if(previous&&d.removed.length&&current.kind!=='aggregate'){
    const filtered=['filter','limit'].includes(current.kind);
    html+=`<details class="live-removed" ${filtered?'open':''}><summary>${filtered?'这些行被移出了当前表':'上一步未对应到新结果的行'} · ${d.removed.length} 行</summary><p class="muted">${filtered?'划线行仅用于观察变化，不属于运行结果。':'分组、选列或连接后，行的粒度可能改变，不能据此认定这些行被条件筛掉。'}</p><div class="table-scroll"><table><thead><tr><th>本步变化</th>${previous.columns.map(c=>`<th>${escapeHTML(c)}</th>`).join('')}</tr></thead><tbody>${d.removed.slice(0,8).map(r=>`<tr><td>已移出</td>${r.row.map(v=>`<td><del>${cell(v)}</del></td>`).join('')}</tr>`).join('')}</tbody></table></div>${d.removed.length>8?'<p class="muted">先展示前 8 行。</p>':''}</details>`;
  }
  html+=`<details class="live-sql"><summary>查看当前表对应的 SQL</summary><pre><code>${escapeHTML(current.sql)}</code></pre></details>`;
  return html;
}
$('applyStep').onclick=applyLiveStep;
$('stepInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();applyLiveStep();}});
$('undoStep').onclick=()=>{live.index--;$('stepError').hidden=true;showLive();};
$('redoStep').onclick=()=>{live.index++;$('stepError').hidden=true;showLive();};
$('resetStep').onclick=()=>{live.history=live.history.slice(0,1);live.index=0;$('stepError').hidden=true;showLive();};
$('liveSource').onchange=()=>{live.version++;live.history=[];live.index=-1;$('stepInput').value='';$('stepError').hidden=true;updateLiveExamples();initializeLive();};
$('copyStepSQL').onclick=()=>{const sql=liveCurrent()?.sql;if(!sql)return;const put=()=>{$('editor').value=sql;$('dataIntro').hidden=true;$('codePanel').hidden=false;rememberDraft();save();$('modal').close();};if($('editor').value.trim()&&!/^--[^\n]*\s*$/.test($('editor').value))openModal('替换完整 SQL 草稿？','<p>将用当前表的完整查询替换编辑器中的草稿。</p>',[['确认替换',put]]);else put();};
