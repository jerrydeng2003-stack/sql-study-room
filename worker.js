importScripts('./vendor/sql-wasm.js','./engine-core.js');
let SQL,fixtures;
Promise.all([initSqlJs({locateFile:file=>'./vendor/'+file}),fetch('./fixtures.json').then(r=>{if(!r.ok)throw new Error('练习数据加载失败');return r.json();})]).then(([engine,data])=>{SQL=engine;fixtures=data;postMessage({ready:true});}).catch(e=>postMessage({fatal:e.message}));
self.onmessage=({data})=>{
  if(!SQL||!fixtures){postMessage({id:data.id,error:'查询引擎尚未就绪，请稍候。'});return;}
  try{
    const result=data.kind==='check'?SQLRoomEngine.grade(SQL,fixtures,data.sql,data.exercise):SQLRoomEngine.query(SQL,fixtures[data.dataset||'campus'][0],data.sql);
    postMessage({id:data.id,result});
  }catch(e){postMessage({id:data.id,error:e.message||String(e)});}
};
