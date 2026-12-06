/* SQLite queries execute in a worker. Shared with the release verification. */
(function(root){
  function equalResults(a,b,ordered){
    if(a.columns.length!==b.columns.length || a.values.length!==b.values.length)return false;
    const normalize=v=>typeof v==='number'?Math.round(v*1e6)/1e6:v;
    const rows=r=>r.values.map(row=>JSON.stringify(row.map(normalize)));
    const ar=rows(a),br=rows(b);if(!ordered){ar.sort();br.sort();}
    return ar.every((r,i)=>r===br[i]);
  }
  function query(SQL,seed,sql){
    if(typeof sql!=='string'||!sql.trim())throw new Error('先写一条 SQL，再点击运行。');
    if(sql.length>50000)throw new Error('SQL 太长了，请控制在 50,000 字符以内。');
    const db=new SQL.Database();let stmt;
    try{
      db.run(seed);db.run('PRAGMA query_only = ON');
      const statements=db.iterateStatements(sql);
      const first=statements.next();
      if(first.done)throw new Error('没有找到可运行的 SQL。');
      stmt=first.value;
      const firstSQL=stmt.getSQL().replace(/^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/,'');
      if(!/^(SELECT|WITH|VALUES|EXPLAIN)\b/i.test(firstSQL))throw new Error('练习区只运行查询，请使用 SELECT 或 WITH。');
      const columns=stmt.getColumnNames(),values=[];let truncated=false,size=0;
      while(stmt.step()){
        const row=stmt.get();size+=JSON.stringify(row).length;
        if(values.length>=2000||size>2000000){truncated=true;break;}values.push(row);
      }
      // The iterator frees each statement before advancing.
      if(!statements.next().done)throw new Error('每次请只运行一条 SQL。');
      return {columns,values,truncated};
    }finally{try{stmt?.free();}catch{}db.close();}
  }
  function grade(SQL,fixtures,sql,exercise){
    let actual,expected;
    for(let i=0;i<3;i++){
      const a=query(SQL,fixtures[exercise.dataset||'campus'][i],sql);
      const e=query(SQL,fixtures[exercise.dataset||'campus'][i],exercise.answer);
      if(i===0){actual=a;expected=e;}
      if(a.truncated||!equalResults(a,e,exercise.ordered)){
        let message=i?'示例数据上结果正确，但换一组数据就不匹配了。检查写死的数值、边界条件和默认顺序。':a.columns.length!==e.columns.length?`需要 ${e.columns.length} 列，你返回了 ${a.columns.length} 列。请检查列的数量和顺序。`:a.values.length!==e.values.length?`预期 ${e.values.length} 行，你返回了 ${a.values.length} 行。检查筛选条件、重复行和 JOIN 类型。`:`行数正确，但内容${exercise.ordered?'或排序':''}还不一致。检查列顺序、NULL 和计算条件。`;
        return {passed:false,message,actual,expected};
      }
    }
    return {passed:true,message:'通过！示例数据和另外两组校验数据都匹配。',actual,expected};
  }
  const api={query,grade,equalResults};root.SQLRoomEngine=api;if(typeof module!=='undefined')module.exports=api;
})(typeof self!=='undefined'?self:globalThis);
