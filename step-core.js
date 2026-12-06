/* Compile one learner-entered operation against the current query result. */
(function(root){
  function compile(current,input){
    const parsed=root.SQLRoomTrace.tokens(input),semi=parsed.filter(t=>t.depth===0&&t.text===';');
    if(semi.length>1||(semi.length&&parsed.some(t=>t.start>semi[0].start)))throw new Error('一次输入一个操作，不能同时运行多条语句。');
    const text=input.slice(0,semi[0]?.start??input.length).trim();
    const ts=root.SQLRoomTrace.tokens(text),top=ts.filter(t=>t.depth===0),first=top[0]?.upper;
    if(!first)throw new Error('输入一个条件、函数表达式或查询，再按回车。');
    const base=current.replace(/;\s*$/,'').trim(),source='(\n'+base+'\n) AS current_table';
    if(['DELETE','UPDATE','INSERT','DROP','CREATE','ALTER','PRAGMA','ATTACH','REPLACE'].includes(first))throw new Error('这里只接受查询或表格操作。');
    if(first==='WITH'||(first==='SELECT'&&top.some(t=>t.upper==='FROM')))return {sql:text+';',kind:'query',label:'运行完整 SQL',note:'按这条完整查询重新生成表格。'};
    if(first==='WHERE')return {sql:'SELECT * FROM '+source+'\n'+text+';',kind:'filter',label:'筛选行',note:'条件为真才留下；不符合条件及 NULL 条件的行会移出当前结果。'};
    if(first==='ORDER'&&top[1]?.upper==='BY')return {sql:'SELECT * FROM '+source+'\n'+text+';',kind:'sort',label:'重新排序',note:'数据值保持不变，观察行的位置怎样移动。'};
    if(first==='LIMIT')return {sql:'SELECT * FROM '+source+'\n'+text+';',kind:'limit',label:'截取行',note:'仅保留当前结果的一部分；需要固定顺序时，先输入 ORDER BY。'};
    if(['GROUP','HAVING','JOIN','LEFT','RIGHT','INNER','ON','FROM'].includes(first))throw new Error('这一步需要一起指定输出列。可以输入 SELECT city, COUNT(*) AS n GROUP BY city；关联表请在完整 SQL 区写 SELECT … FROM … JOIN …。');
    if(first==='SELECT'){
      const end=top.find(t=>['GROUP','HAVING','ORDER','LIMIT','WINDOW'].includes(t.upper))?.start??text.length;
      return {sql:text.slice(0,end)+'\nFROM '+source+'\n'+text.slice(end)+';',kind:top.some(t=>t.upper==='GROUP')?'aggregate':'project',label:'选择列 / 汇总',note:'SELECT 中的列或统计值会成为新的表格；原来没选的列会从当前结果中移出。'};
    }
    const aggregate=ts.some((t,i)=>{
      if(!['COUNT','SUM','AVG','MIN','MAX','TOTAL','GROUP_CONCAT'].includes(t.upper)||ts[i+1]?.text!=='(')return false;
      if(['MIN','MAX'].includes(t.upper)){
        const close=ts.findIndex((p,j)=>j>i+1&&p.text===')'&&p.depth===t.depth);
        if(ts.slice(i+2,close).some(p=>p.text===','&&p.depth===t.depth+1))return false;
      }
      return true;
    })&&!ts.some(t=>t.upper==='OVER'||t.upper==='SELECT');
    if(aggregate&&top.some(t=>t.text===','))throw new Error('汇总多列时请明确写 SELECT …，例如 SELECT city, COUNT(*) AS n GROUP BY city。');
    return {sql:'SELECT '+(aggregate?'':'current_table.*,\n')+text+'\nFROM '+source+';',kind:aggregate?'aggregate':'calculate',label:aggregate?'汇总当前行':'添加计算列',note:aggregate?'聚合函数把当前表汇总成统计值。':'对当前表计算表达式，结果直接添到右侧的新列中。'};
  }
  function diff(before,after){
    if(!before)return {addedColumns:[],removedColumns:[],rows:after.values.map((r,i)=>({row:r,index:i,status:'original'})),removed:[],added:0,changed:0,moved:0,matched:0};
    const lower=cols=>cols.map(c=>c.toLowerCase()),bc=lower(before.columns),ac=lower(after.columns),common=ac.filter(c=>bc.includes(c));
    const addedColumns=ac.map((c,i)=>bc.includes(c)?-1:i).filter(i=>i>=0),removedColumns=bc.filter(c=>!ac.includes(c));
    const unique=(result,names)=>{const indexes=names.map(n=>lower(result.columns).indexOf(n)),keys=result.values.map(r=>JSON.stringify(indexes.map(i=>r[i])));return new Set(keys).size===keys.length;};
    let keys=null;
    for(const names of [['id'],['order_id'],['user_id','day'],['user_id','DAY'],['customer_id','order_id'],['department_id','id']]){const ns=names.map(n=>n.toLowerCase());if(ns.every(n=>common.includes(n))&&unique(before,ns)&&unique(after,ns)){keys=ns;break;}}
    // Without a stable key only exact common values are paired; never invent row identity.
    keys=keys||common;
    const key=(r,cols)=>JSON.stringify(keys.map(c=>r[cols.indexOf(c)]));const buckets=new Map();
    if(keys.length)before.values.forEach((r,i)=>{const k=key(r,bc);if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(i);});
    const used=new Set();let added=0,changed=0,moved=0,matched=0;
    const rows=after.values.map((row,index)=>{const bucket=buckets.get(key(row,ac)),oldIndex=bucket?.shift();
      if(oldIndex===undefined){added++;return {row,index,status:'added'};}
      used.add(oldIndex);matched++;const old=before.values[oldIndex],cells={};
      for(let i=0;i<ac.length;i++){const j=bc.indexOf(ac[i]);if(j>=0&&JSON.stringify(row[i])!==JSON.stringify(old[j]))cells[i]=old[j];}
      const updated=Object.keys(cells).length>0;if(updated)changed++;if(index!==oldIndex)moved++;
      return {row,index,oldIndex,cells,status:updated?'changed':index!==oldIndex?'moved':'kept'};
    });
    return {addedColumns,removedColumns,rows,removed:before.values.map((row,index)=>({row,index})).filter(r=>!used.has(r.index)),added,changed,moved,matched};
  }
  root.SQLRoomStep={compile,diff};if(typeof module!=='undefined')module.exports=root.SQLRoomStep;
})(typeof self!=='undefined'?self:globalThis);
