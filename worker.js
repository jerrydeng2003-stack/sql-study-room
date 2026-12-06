importScripts('./vendor/sql-wasm.js','./engine-core.js','./trace-core.js','./step-core.js');
let SQL,fixtures;
Promise.all([initSqlJs({locateFile:file=>'./vendor/'+file}),fetch('./fixtures.json').then(r=>{if(!r.ok)throw new Error('练习数据加载失败');return r.json();})]).then(([engine,data])=>{SQL=engine;fixtures=data;postMessage({ready:true});}).catch(e=>postMessage({fatal:e.message}));
self.onmessage=({data})=>{
  if(!SQL||!fixtures){postMessage({id:data.id,error:'查询引擎尚未就绪，请稍候。'});return;}
  try{
    const seed=fixtures[data.dataset||'campus'][0];
    let result;
    if(data.kind==='step'){
      const operation=SQLRoomStep.compile(data.current,data.input);
      result={...operation,result:SQLRoomEngine.query(SQL,seed,operation.sql)};
    }else if(data.kind==='trace'){
      if(data.steps?.length){
        result={steps:data.steps.map(s=>({...s,result:SQLRoomEngine.query(SQL,seed,s.sql)})),notes:['这些是为本解法编写的真实中间查询；展示逻辑思路，不是 SQLite 的物理执行计划。']};
      }else result=SQLRoomTrace.trace(SQL,seed,data.sql,SQLRoomEngine.query);
    }else result=data.kind==='check'?SQLRoomEngine.grade(SQL,fixtures,data.sql,data.exercise):SQLRoomEngine.query(SQL,seed,data.sql);
    postMessage({id:data.id,result});
  }catch(e){postMessage({id:data.id,error:e.message||String(e)});}
};
