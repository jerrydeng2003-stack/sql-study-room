'use strict';
const $=id=>document.getElementById(id);
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STORE='sql-room-web-v1';
let content,active,mode='tutorial',exerciseMode='example',resultTab='actual',actual=null,expected=null,page=0,worker,ready=false,busy=false,requestId=0;
let pending=new Map(),saveTimer,toastTimer;
let state={version:1,mode:'tutorial',lastTutorial:'t01',lastQuestion:'q01',drafts:{},passed:[],read:[],tutorialPassed:[],flagged:[],theme:'dark'};
function validateState(value){
  if(!value||typeof value!=='object'||value.version!==1)throw new Error('这不是本网页版的进度备份。');
  const out={...state,drafts:{},passed:[],read:[],tutorialPassed:[],flagged:[]};
  for(const key of ['passed','read','tutorialPassed','flagged']){
    if(key==='flagged'&&value[key]===undefined)continue;
    if(!Array.isArray(value[key])||!value[key].every(v=>typeof v==='string'&&/^[qt]\d{2}$/.test(v)))throw new Error('进度记录格式不正确。');
    out[key]=[...new Set(value[key])].slice(0,200);
  }
  if(!value.drafts||typeof value.drafts!=='object'||Array.isArray(value.drafts))throw new Error('草稿格式不正确。');
  for(const [key,text] of Object.entries(value.drafts))if(/^[qt]\d{2}:(example|practice|practice2)$/.test(key)&&typeof text==='string'&&text.length<=50000)out.drafts[key]=text;
  for(const key of ['lastTutorial','lastQuestion'])if(typeof value[key]==='string')out[key]=value[key];
  out.mode=value.mode==='bank'?'bank':'tutorial';out.theme=value.theme==='light'?'light':'dark';return out;
}
try{const saved=localStorage.getItem(STORE);if(saved)state=validateState(JSON.parse(saved));}catch{}
mode=state.mode;document.body.classList.toggle('light',state.theme==='light');
function save(){
  try{localStorage.setItem(STORE,JSON.stringify(state));$('draftStatus').textContent='已保存在本浏览器';}
  catch{$('draftStatus').textContent='无法保存，请导出备份';}
}
function draftKey(){return active.id+':'+(mode==='bank'?'practice':exerciseMode==='practice'?'practice2':exerciseMode);}
function rememberDraft(){if(active&&exerciseMode!=='card')state.drafts[draftKey()]=$('editor').value;}
window.addEventListener('pagehide',()=>{rememberDraft();save();});
function toast(text){clearTimeout(toastTimer);$('toast').textContent=text;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,3600);}
function closeMenu(){document.body.classList.remove('menu-open');$('shade').hidden=true;$('menu').setAttribute('aria-expanded','false');}
$('menu').onclick=()=>{document.body.classList.add('menu-open');$('shade').hidden=false;$('menu').setAttribute('aria-expanded','true');};$('shade').onclick=closeMenu;
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMenu();});
function lessonItems(){return mode==='tutorial'?content.tutorials:content.questions;}
function renderList(){
  const all=lessonItems(),done=mode==='tutorial'?state.read:state.passed;
  $('progressText').textContent=mode==='tutorial'?`已浏览 ${done.filter(id=>all.some(t=>t.id===id)).length} / ${all.length} 节`:`已通过 ${state.passed.filter(id=>all.some(t=>t.id===id)).length} / ${all.length} 题`;
  const pct=Math.round(done.filter(id=>all.some(t=>t.id===id)).length/all.length*100);$('progressPct').textContent=pct+'%';$('progress').value=pct;
  $('tutorialBtn').classList.toggle('selected',mode==='tutorial');$('bankBtn').classList.toggle('selected',mode==='bank');$('filters').hidden=mode!=='bank';
  const search=$('search').value.toLowerCase().trim(),difficulty=$('difficulty').value,filter=$('progressFilter').value;
  const items=all.filter(t=>(!reviewOnly||state.flagged.includes(t.id))&&(!search||[t.title,t.group,t.chapter,t.concept,t.pattern,t.id].join(' ').toLowerCase().includes(search))&&(mode==='tutorial'||(!difficulty||t.difficulty===difficulty)&&(!filter||(filter==='done')===state.passed.includes(t.id))));
  let group='';$('lessonList').innerHTML=items.map(t=>{
    const name=t.group||t.chapter;let html='';if(name!==group){group=name;html=`<h3 class="group-title">${escapeHTML(name)}</h3>`;}
    return html+`<button class="lesson-item ${active?.id===t.id?'active':''} ${done.includes(t.id)?'done':''}" data-lesson="${t.id}" ${active?.id===t.id?'aria-current="step"':''}><span class="tick" aria-hidden="true">${done.includes(t.id)?'✓':'○'}</span><span>${state.flagged.includes(t.id)?'⚑ ':''}${t.id.slice(1)} · ${escapeHTML(t.title)}</span></button>`;
  }).join('')||'<p class="empty">没有找到课程，试试其他关键词。</p>';
  $('lessonList').querySelectorAll('[data-lesson]').forEach(b=>b.onclick=()=>selectLesson(b.dataset.lesson));
}
function sectionHTML(heading,body){
  const code=/语法卡|参考写法|完整可运行示例|SQL 参考答案/.test(heading);
  return `<section><h3>${escapeHTML(heading)}</h3>${code?`<pre><code>${escapeHTML(body)}</code></pre>`:`<p>${escapeHTML(body)}</p>`}</section>`;
}
function makeTable(columns,rows){
  if(!columns.length)return '<p class="empty">这条语句没有返回表格。</p>';
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="查询数据表格，可横向滚动"><table><thead><tr>${columns.map(c=>`<th scope="col">${escapeHTML(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(v=>`<td title="${escapeHTML(v===null?'NULL（没有填写）':v)}">${v===null?'<span class="null">NULL</span>':escapeHTML(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
// Click a cell to see its complete value on touch screens too.
document.addEventListener('click',e=>{const cell=e.target.closest('td');if(cell&&cell.textContent.length>35)openModal('单元格完整内容',`<p>${escapeHTML(cell.title)}</p>`);});
function renderSchema(){
  const schema=content.schemas[mode==='tutorial'?'campus':active.dataset];
  $('schema').innerHTML=`<section><h3>${escapeHTML(schema.name)}</h3><p class="muted">${escapeHTML(schema.relations).replace(/\n/g,'<br>')}</p></section>`+schema.tables.map(t=>`<section><h3>${escapeHTML(t.name)}</h3><p class="muted">${t.columns.map(c=>`${escapeHTML(c.name)} · ${escapeHTML(c.type)}`).join(' / ')}</p>${makeTable(t.columns.map(c=>c.name),t.rows)}</section>`).join('');
  const students=content.schemas.campus.tables.find(t=>t.name==='students');$('introTable').innerHTML=makeTable(students.columns.map(c=>c.name),students.rows.slice(0,6));
}
function setReadingTab(schema){$('description').hidden=schema;$('schema').hidden=!schema;$('descriptionTab').setAttribute('aria-selected',String(!schema));$('schemaTab').setAttribute('aria-selected',String(schema));}
$('descriptionTab').onclick=()=>setReadingTab(false);$('schemaTab').onclick=()=>setReadingTab(true);
function selectLesson(id,initial=false){
  resetTrace();
  if(!initial){rememberDraft();save();}
  active=lessonItems().find(t=>t.id===id)||lessonItems()[0];exerciseMode=mode==='tutorial'?'example':'practice';
  if(mode==='tutorial')state.lastTutorial=active.id;else state.lastQuestion=active.id;state.mode=mode;
  $('breadcrumb').textContent=mode==='tutorial'?`零基础教程 / ${active.group}`:`${active.id.toUpperCase()} / ${active.difficulty} / ${content.schemas[active.dataset].name}`;
  $('title').textContent=active.title;updateFlag();
  $('subtitle').textContent=mode==='tutorial'?'':'示例预期结果已准备好；检查答案会再验证另外两组数据。';
  if(mode==='tutorial')renderCourse();
  else $('description').innerHTML=[['业务背景',active.background],['需要完成的任务',active.task],['输出列（从左到右）',active.output_fields.map(([n,m],i)=>`${i+1}. ${n} — ${m}`).join('\n')],['边界与统计口径',active.rules],['如何读懂这个结果',active.example_explanation],['知识点',active.concept]].map(([h,b])=>sectionHTML(h,b)).join('');
  $('descriptionTab').textContent=mode==='tutorial'?'课程讲解':'题目说明';setReadingTab(false);$('description').scrollTop=0;
  $('hintBtn').hidden=mode==='tutorial';$('answerBtn').textContent=mode==='tutorial'?'讲解与答案':'参考答案';
  $('tutorialControls').hidden=mode!=='tutorial';$('tryBtn').hidden=!active.practice;
  $('dataIntro').hidden=!(mode==='tutorial'&&active.view==='data');$('codePanel').hidden=!$('dataIntro').hidden;
  $('nextBtn').textContent=mode==='tutorial'?(active.id===content.tutorials.at(-1).id?'进入题库':'下一节'):(active.id===content.questions.at(-1).id?'回到题库开头':'下一题');$('nextBtn').disabled=false;
  renderSchema();loadEditor();renderList();closeMenu();save();
  if(!initial&&window.matchMedia('(max-width:760px)').matches)$('main').scrollIntoView({block:'start'});
}
function getExercise(){return mode==='bank'?active:active.practice;}
function loadEditor(){
  resetTrace();
  const base=mode==='bank'?'-- 在这里写下你的查询\n':exerciseMode==='practice'?active.practice.starter:active.sql;
  $('editor').value=state.drafts[draftKey()]??base;
  $('exampleBtn').classList.toggle('selected',exerciseMode==='example');$('tryBtn').classList.toggle('selected',exerciseMode==='practice');
  $('practiceTask').hidden=!(mode==='tutorial'&&exerciseMode==='practice');$('practiceTask').textContent=active.practice?.task||'';
  expected=mode==='bank'?toResult(active.expected):exerciseMode==='practice'?toResult(active.practice.expected):null;
  $('expectedTab').disabled=!expected;actual=null;page=0;resultTab=expected&&mode==='bank'?'expected':'actual';
  updatePracticePrompt();setStatus(mode==='tutorial'&&exerciseMode==='practice'?'请从空白写完整 SQL；运行查看结果，再检查答案。':'先读懂每一部分，再运行看看。');resetWorkbench();renderResults();updateButtons();
}
function toResult(r){return r?{columns:r.columns,values:r.rows,truncated:r.truncated}:null;}
function switchExercise(next){if(!active||mode!=='tutorial'||(next==='practice'&&!active.practice))return;rememberDraft();exerciseMode=next;$('dataIntro').hidden=true;$('codePanel').hidden=false;loadEditor();save();}
$('exampleBtn').onclick=()=>switchExercise('example');$('tryBtn').onclick=()=>switchExercise('practice');
$('introCodeBtn').onclick=()=>{$('dataIntro').hidden=true;$('codePanel').hidden=false;};
function switchMode(next){if(!content)return;rememberDraft();mode=next;$('search').value='';selectLesson(next==='tutorial'?state.lastTutorial:state.lastQuestion);}
$('tutorialBtn').onclick=()=>switchMode('tutorial');$('bankBtn').onclick=()=>switchMode('bank');
$('search').oninput=()=>content&&renderList();$('difficulty').onchange=renderList;$('progressFilter').onchange=renderList;
$('nextBtn').onclick=()=>{
  if(mode==='tutorial'){if(!state.read.includes(active.id))state.read.push(active.id);if(active.id==='t23'){switchMode('bank');return;}}
  const items=lessonItems(),i=items.findIndex(t=>t.id===active.id);selectLesson(items[(i+1)%items.length].id);
};
$('editor').addEventListener('input',()=>{rememberDraft();$('draftStatus').textContent='正在保存…';clearTimeout(saveTimer);saveTimer=setTimeout(save,450);});
$('editor').addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();run(false);}
  if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();const input=e.target;input.setRangeText('    ',input.selectionStart,input.selectionEnd,'end');input.dispatchEvent(new Event('input'));}
});
function updateButtons(){$('runBtn').disabled=!ready||busy||!active;$('traceBtn').disabled=$('readingTraceBtn').disabled=!ready||busy||!active;$('checkBtn').disabled=!ready||busy||!active||exerciseMode==='card'||(mode==='tutorial'&&exerciseMode!=='practice');$('checkBtn').textContent=mode==='tutorial'?'检查独立练习':'检查答案';updateWorkbenchButtons();}
function setStatus(text,type=''){$('resultStatus').textContent=text;$('resultStatus').className=type;}
function startWorker(){
  ready=false;updateButtons();worker=new Worker('./worker.js');
  const initTimer=setTimeout(()=>failWorker('查询引擎加载超时。请联网后刷新页面重试。'),25000);
  worker.onmessage=({data})=>{
    if(data.ready){clearTimeout(initTimer);ready=true;updateButtons();return;}
    if(data.fatal){clearTimeout(initTimer);failWorker('加载失败：'+data.fatal+'。请联网后刷新重试。');return;}
    const task=pending.get(data.id);if(!task)return;clearTimeout(task.timer);pending.delete(data.id);data.error?task.reject(new Error(data.error)):task.resolve(data.result);
  };
  worker.onerror=()=>{clearTimeout(initTimer);failWorker('浏览器未能启动查询引擎，请更新浏览器后刷新重试。');};
}
function failWorker(message){worker?.terminate();ready=false;for(const task of pending.values()){clearTimeout(task.timer);task.reject(new Error(message));}pending.clear();busy=false;updateButtons();setStatus(message,'error');}
function rpc(data){return new Promise((resolve,reject)=>{const id=++requestId;pending.set(id,{resolve,reject,timer:setTimeout(()=>{failWorker('查询运行超过 5 秒，已停止。检查 JOIN 条件或缩小查询范围，然后重试。');startWorker();},5000)});worker.postMessage({...data,id});});}
function explainError(message){
  if(/no such column:\s*[se]\./i.test(message))return '这条查询里的表别名尚未定义。请在完整 SQL 编辑器一起写 SELECT、FROM students AS s、JOIN enrollments AS e 和 ON 条件；别名不会从上一次运行继承。';
  if(message.includes('no such column:'))return '找不到这列：'+message.split('no such column:')[1].trim()+'。请对照“数据结构”检查拼写。';
  if(message.includes('no such table:'))return '找不到这张表：'+message.split('no such table:')[1].trim()+'。请检查表名。';
  if(message.includes('syntax error'))return '语法还不正确：'+message+'。检查附近的逗号、括号、引号和关键词顺序。';
  if(message.includes('readonly'))return '练习区只允许查询，不能修改练习数据。';
  return message;
}
async function run(check){
  if(!ready||busy||!active||(check&&exerciseMode==='card'))return;rememberDraft();save();busy=true;updateButtons();const selected=active.id,currentMode=mode,selectedExerciseMode=exerciseMode;const ex=getExercise();const started=performance.now();setStatus(check?'正在用三组数据检查…':'正在运行…');
  try{
    const result=await rpc({kind:check?'check':'run',sql:$('editor').value,dataset:mode==='tutorial'||exerciseMode==='card'?'campus':active.dataset,exercise:ex});
    if(active.id!==selected||mode!==currentMode||exerciseMode!==selectedExerciseMode)return;
    actual=check?result.actual:result;resultTab='actual';page=0;recordWorkbench(actual,$('editor').value,check?'检查完整 SQL':'运行完整 SQL');
    if(check){if(result.passed){const list=mode==='bank'?state.passed:state.tutorialPassed;if(!list.includes(active.id))list.push(active.id);save();renderList();}setStatus(result.message,result.passed?'success':'error');}
    else setStatus(`运行成功：${actual.values.length} 行 · ${Math.round(performance.now()-started)} ms${actual.truncated?'（结果已截取前 2000 行）':''}`, 'success');
    renderResults();document.querySelector('.workbench-head').scrollIntoView({block:'nearest',behavior:'instant'});
  }catch(error){if(active.id===selected&&mode===currentMode){actual=liveCurrent()?.result||null;resultTab='actual';renderResults();setStatus(explainError(error.message)+' 上一张表已保留。','error');}}
  finally{busy=false;updateButtons();}
}
$('runBtn').onclick=()=>run(false);$('checkBtn').onclick=()=>run(true);
function renderResults(){
  $('actualTab').setAttribute('aria-selected',String(resultTab==='actual'));$('expectedTab').setAttribute('aria-selected',String(resultTab==='expected'));
  const result=resultTab==='actual'?actual:expected;
  if(!result){$('results').innerHTML='<p class="empty">运行后，表格会出现在这里。</p>';$('resultCount').textContent='';$('pageText').textContent='';$('prevPage').disabled=$('nextPage').disabled=true;return;}
  const pages=Math.max(1,Math.ceil(result.values.length/8));page=Math.min(page,pages-1);
  $('results').innerHTML=resultTab==='actual'&&liveCurrent()?.result===actual?workbenchTable(result):makeTable(result.columns,result.values.slice(page*8,page*8+8));
  if(result.values.length===0)$('results').innerHTML+='<p class="empty">查询执行成功，没有符合条件的记录。</p>';
  $('resultCount').textContent=`共 ${result.values.length} 行${result.truncated?'（已截取）':''} · 每页 8 行`;$('pageText').textContent=`${page+1} / ${pages}`;$('prevPage').disabled=page===0;$('nextPage').disabled=page===pages-1;
}
$('actualTab').onclick=()=>{resultTab='actual';page=0;renderResults();};$('expectedTab').onclick=()=>{resultTab='expected';page=0;renderResults();};$('prevPage').onclick=()=>{page--;renderResults();};$('nextPage').onclick=()=>{page++;renderResults();};
function openModal(title,html,buttons=[]){
  $('modalTitle').textContent=title;$('modalBody').innerHTML=html;$('modalFooter').replaceChildren();
  for(const [label,handler] of buttons){const b=document.createElement('button');b.textContent=label;b.onclick=handler;$('modalFooter').append(b);}
  if(!$('modal').open)$('modal').showModal();
}
$('closeModal').onclick=()=>$('modal').close();$('modal').onclick=e=>{if(e.target===$('modal')){const r=$('modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('modal').close();}};
$('hintBtn').onclick=()=>{if(active&&mode==='bank')openModal('一点提示',sectionHTML('先想一想',active.hint||active.concept));};
$('answerBtn').onclick=()=>showAnswerPanel();
function useAnswer(answer){if(mode==='tutorial'&&active.practice){rememberDraft();exerciseMode='practice';loadEditor();}$('editor').value=answer;$('dataIntro').hidden=true;$('codePanel').hidden=false;rememberDraft();save();$('modal').close();openPracticeDialog();$('editor').focus();}
function showCards(){
  openModal('语法与函数卡片','<label for="cardSearch">搜索中文或英文，例如“平均”、AVG</label><input id="cardSearch" type="search" placeholder="搜索语法与函数"><div class="dictionary"><nav id="cardList" class="card-list" aria-label="语法卡片"></nav><div id="cardContent"></div></div>');
  function filter(){const query=$('cardSearch').value.trim().toLowerCase(),cards=content.cards.filter(c=>[c.term,c.kind,...c.sections.flat()].join(' ').toLowerCase().includes(query));$('cardList').innerHTML=cards.map(c=>`<button data-card="${content.cards.indexOf(c)}">${escapeHTML(c.term)}</button>`).join('');$('cardContent').innerHTML=cards.length?'':'<p>没有找到，试试其他关键词。</p>';$('modalFooter').replaceChildren();$('cardList').querySelectorAll('button').forEach(b=>b.onclick=()=>choose(content.cards[Number(b.dataset.card)]));if(cards[0])choose(cards[0]);}
  function choose(card){$('cardContent').innerHTML=card.sections.map(([h,b])=>sectionHTML(h,b)).join('');$('modalFooter').replaceChildren();const b=document.createElement('button');b.textContent='放入示例，运行看看';b.onclick=()=>{rememberDraft();exerciseMode='card';$('dataIntro').hidden=true;$('codePanel').hidden=false;$('editor').value=card.sql;$('practiceTask').hidden=false;$('practiceTask').textContent='语法卡片示例 · 使用校园选课数据。可运行，不参与当前题目的判题。';expected=null;actual=null;resultTab='actual';renderResults();$('expectedTab').disabled=true;updateButtons();$('checkBtn').disabled=true;resetWorkbench();$('modal').close();$('practicePrompt').textContent='语法卡片示例 · 校园选课数据';$('practiceHint').hidden=true;openPracticeDialog();toast('示例使用校园选课数据；切换课程可返回原草稿。');};$('modalFooter').append(b);}
  $('cardSearch').oninput=filter;filter();
}
$('cardsBtn').onclick=()=>content&&showCards();
$('settingsBtn').onclick=showSettings;
function showSettings(){
  openModal('设置与进度备份',`<div class="settings-grid"><section><h3>显示主题</h3><button id="darkTheme">深色 · 黑灰白</button><button id="lightTheme">浅色 · 白底黑字</button></section><section><h3>你的学习记录</h3><p>进度和 SQL 草稿仅保存在当前浏览器，不会自动同步到其他设备。清理浏览器数据或使用隐私模式，可能让记录丢失。</p><button id="exportState">导出进度备份</button><button id="importState">导入网页版备份</button><input id="importFile" type="file" accept="application/json,.json" hidden><p class="muted">备份用于本网页版；桌面版的记录暂不支持直接导入。</p></section><section><h3>断网与手机使用</h3><p id="offlineHelp">先联网完整打开一次，等待课程目录下出现“离线资源已就绪”。起飞前请在飞行模式下试着刷新并运行一道题。浏览器可能清理缓存，网页版的离线可用性取决于缓存是否保留。</p><p>手机上可通过浏览器菜单选择“添加到主屏幕”。数据表格支持横向滑动，代码框支持左右滚动。</p></section><section><h3>分享给朋友</h3><p>复制链接后，对方可以直接在浏览器里打开，无需安装软件。</p><button id="copyLink">复制分享链接</button></section></div>`);
  $('darkTheme').onclick=()=>theme('dark');$('lightTheme').onclick=()=>theme('light');
  $('exportState').onclick=()=>{rememberDraft();save();const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='SQL练习室-网页版进度.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  $('importState').onclick=()=>$('importFile').click();$('importFile').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    try{if(file.size>5000000)throw new Error('备份文件过大。');const imported=validateState(JSON.parse(await file.text()));openModal('导入这份进度？','<p>会替换当前浏览器中的学习进度和草稿。你可以先关闭弹窗，导出当前记录。</p>',[['确认导入',()=>{state=imported;mode=state.mode;active=null;document.body.classList.toggle('light',state.theme==='light');selectLesson(mode==='tutorial'?state.lastTutorial:state.lastQuestion,true);save();$('modal').close();toast('进度已导入。');}]]);}catch(err){toast('无法导入：'+err.message);}
  };$('copyLink').onclick=share;
}
function theme(value){state.theme=value;document.body.classList.toggle('light',value==='light');document.querySelector('meta[name="theme-color"]').content=value==='light'?'#ffffff':'#212121';save();}
async function share(){try{await navigator.clipboard.writeText(location.origin+location.pathname);toast('链接已复制，可以发送给朋友。');}catch{openModal('分享链接',`<p>复制下面的链接发给朋友：</p><input aria-label="分享链接" value="${escapeHTML(location.origin+location.pathname)}" readonly>`);}}
$('shareBtn').onclick=share;
// Mobile users reach settings without squeezing the top bar.
const mobileSettings=document.createElement('button');mobileSettings.textContent='设置、备份与分享';mobileSettings.style.marginTop='12px';mobileSettings.onclick=()=>{closeMenu();showSettings();};document.querySelector('.sidebar-note').append(mobileSettings);
async function offlineSetup(){
  if(!('serviceWorker' in navigator)){$('offlineStatus').textContent='此浏览器需要联网使用';return;}
  try{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;$('offlineStatus').textContent='离线资源已就绪';}
  catch{$('offlineStatus').textContent='离线缓存未就绪，请保持联网';}
}
async function init(){
  try{const response=await fetch('./content.json');if(!response.ok)throw new Error('课程加载失败');content=await response.json();$('bankBtn').querySelector('span').textContent=content.questions.length;selectLesson(mode==='tutorial'?state.lastTutorial:state.lastQuestion,true);startWorker();offlineSetup();}
  catch(error){$('fatal').hidden=false;$('fatal').textContent='暂时无法加载课程。请检查网络后刷新页面。'+error.message;$('subtitle').textContent='课程尚未加载完成。';}
}
// Deferred companion scripts must finish before cached content can select a lesson.
if(document.readyState==='complete')init();
else document.addEventListener('DOMContentLoaded',init,{once:true});

let reviewOnly=false;
function updateFlag(){if(!active)return;$('flagLesson').textContent=state.flagged.includes(active.id)?'⚑ 还没弄懂 · 点击取消':'⚐ 标记为还没弄懂';$('flagLesson').setAttribute('aria-pressed',String(state.flagged.includes(active.id)));}
$('flagLesson').onclick=()=>{if(!active)return;state.flagged=state.flagged.includes(active.id)?state.flagged.filter(x=>x!==active.id):[...state.flagged,active.id];save();updateFlag();renderList();};
$('reviewOnly').onclick=()=>{reviewOnly=!reviewOnly;$('reviewOnly').setAttribute('aria-pressed',String(reviewOnly));renderList();};

function renderCourse(){
  const {subject,goal,tips,hint}=active.lesson;
  const example=active.error?'':sectionHTML('完整可运行示例',active.sql);
  $('description').innerHTML=sectionHTML('学习内容',subject)+sectionHTML('学习目标',goal)+sectionHTML('Tips · 要点与易错点',tips)+
    '<details class="lesson-hint"><summary>Hint · SQL 写法</summary><p>'+escapeHTML(hint)+'</p>'+example+'</details>';
}
function updatePracticePrompt(){
  const task=mode==='bank'?active.task:exerciseMode==='practice'?active.practice.task:'运行本节完整示例，观察结果。';
  $('practicePrompt').textContent=task;
  $('practiceHintText').textContent=mode==='bank'?active.hint:active.lesson.hint;
  $('practiceHint').hidden=mode==='tutorial'&&exerciseMode!=='practice';
  $('practiceHint').open=false;
  $('practiceSchema').open=false;
  $('practiceSchemaContent').innerHTML=$('schema').innerHTML;
  $('practiceTitle').textContent=(mode==='bank'?'题库练习':exerciseMode==='practice'?'课程自测':'运行示例')+' · '+active.title;
  $('openPractice').textContent=mode==='tutorial'?'开始自测':'开始练习';
}
function openPracticeDialog(){
  if(!$('practiceDialog').open){$('practiceDialog').showModal();$('practiceBody').scrollTop=0;}
}
$('openPractice').onclick=()=>{
  if(!active)return;
  if(mode==='tutorial'&&exerciseMode!=='practice')switchExercise('practice');
  else if(mode==='bank'&&exerciseMode==='card')selectLesson(active.id);
  openPracticeDialog();$('editor').focus({preventScroll:true});
};
$('closePractice').onclick=()=>$('practiceDialog').close();
$('practiceDialog').addEventListener('close',()=>{rememberDraft();save();});
$('practiceAnswer').onclick=()=>showAnswerPanel();
