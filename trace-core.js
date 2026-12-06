/* Teaching snapshots built from real queries; this is not SQLite's physical plan. */
(function(root){
  function tokens(sql){
    const out=[];let i=0,depth=0;
    while(i<sql.length){
      const start=i,c=sql[i];
      if(/\s/.test(c)){i++;continue;}
      if(sql.slice(i,i+2)==='--'){i=sql.indexOf('\n',i);if(i<0)break;continue;}
      if(sql.slice(i,i+2)==='/*'){const end=sql.indexOf('*/',i+2);if(end<0)throw new Error('注释还没有结束。');i=end+2;continue;}
      if("'\"`[".includes(c)){const end=c==='['?']':c;i++;let closed=false;while(i<sql.length){if(sql[i]===end){if(sql[i+1]===end){i+=2;continue;}i++;closed=true;break;}i++;}if(!closed)throw new Error('引号还没有配对。');out.push({text:sql.slice(start,i),upper:'',start,end:i,depth,kind:'quoted'});continue;}
      if(c==='('){out.push({text:c,upper:c,start,end:++i,depth,kind:'punct'});depth++;continue;}
      if(c===')'){depth--;if(depth<0)throw new Error('右括号多了一个。');out.push({text:c,upper:c,start,end:++i,depth,kind:'punct'});continue;}
      if(/[A-Za-z_\u0080-\uffff]/.test(c)){i++;while(i<sql.length&&/[\w$\u0080-\uffff]/.test(sql[i]))i++;out.push({text:sql.slice(start,i),upper:sql.slice(start,i).toUpperCase(),start,end:i,depth,kind:'word'});continue;}
      out.push({text:c,upper:c,start,end:++i,depth,kind:'punct'});
    }
    if(depth)throw new Error('括号还没有配对。');return out;
  }
  function plan(sql){
    const ts=tokens(sql);if(!ts.length)throw new Error('先写一条 SQL，再看分步变化。');
    const semis=ts.filter(t=>t.depth===0&&t.text===';');
    if(semis.length>1||(semis.length&&ts.some(t=>t.start>semis[0].start)))throw new Error('分步变化每次只支持一条查询。');
    sql=sql.slice(ts[0].start,semis.length?semis[0].start:sql.length).trim();
    const all=tokens(sql),top=all.filter(t=>t.depth===0),select=top.find(t=>t.upper==='SELECT');
    const steps=[],notes=[];
    const add=(title,explanation,query,focus=[])=>{if(steps.length>=26)return;if(steps.at(-1)?.sql.trim()===query.trim())return;steps.push({title,explanation,sql:query.trim().replace(/;+$/,'')+';',focus});};
    if(!select){add('完整查询','这类语句暂不拆分，展示真实运行结果。',sql);notes.push('暂只拆解 SELECT / WITH 查询。');return {steps,notes};}
    if(top[0].upper==='WITH'){
      // Expand each CTE with its dependencies still in scope.
      let cursor=top[1]?.upper==='RECURSIVE'?2:1;
      while(cursor<top.length&&top[cursor].start<select.start){
        const name=top[cursor],as=top.findIndex((t,j)=>j>cursor&&t.upper==='AS');if(as<0)break;
        let open=as+1;while(top[open]&&top[open].text!=='(')open++;
        if(!top[open])break;const close=top[open+1];if(!close||close.text!==')')break;
        const body=sql.slice(top[open].end,close.start),previous=sql.slice(0,name.start).replace(/,\s*$/,'').trim();
        if(!/\bRECURSIVE\b/i.test(sql.slice(0,name.start))){pipeline(body,previous==='WITH'?'':previous,name.text+' · ');}
        add('生成临时表 '+name.text,'把这一段查询的结果命名为 '+name.text+'，供后面的查询使用。临时表不会写入原始数据。',sql.slice(0,close.end)+' SELECT * FROM '+name.text);
        cursor=open+2;if(top[cursor]?.text===',')cursor++;else break;
      }
    }
    const prefix=sql.slice(0,select.start).trim();pipeline(sql.slice(select.start),prefix,'');
    // Always finish with exactly the submitted query, including compound SELECTs.
    add('最终结果','回到你写下的完整 SQL；这一步与“运行 SQL”的结果一致。',sql);
    return {steps,notes:[...new Set(notes)]};
    function pipeline(query,prefix,label){
      const tt=tokens(query).filter(t=>t.depth===0);if(tt[0]?.upper!=='SELECT')return;
      if(tt.some(t=>['UNION','INTERSECT','EXCEPT'].includes(t.upper))){notes.push('UNION / INTERSECT / EXCEPT 作为整体展示，没有拆分集合运算内部。');return;}
      const clauses=[];
      for(let i=1;i<tt.length;i++){
        const t=tt[i],word=t.upper;
        if(['FROM','WHERE','HAVING','WINDOW','LIMIT','OFFSET'].includes(word))clauses.push({name:word,start:t.start,body:t.end});
        if(['GROUP','ORDER'].includes(word)&&tt[i+1]?.upper==='BY'){clauses.push({name:word+' BY',start:t.start,body:tt[i+1].end});i++;}
      }
      const c={};clauses.forEach((part,i)=>c[part.name]=query.slice(part.body,clauses[i+1]?.start??query.length).trim());
      let projection=query.slice(tt[0].end,clauses[0]?.start??query.length).trim(),distinct=false;
      if(/^DISTINCT\b/i.test(projection)){distinct=true;projection=projection.replace(/^DISTINCT\b/i,'').trim();}
      if(/^ALL\b/i.test(projection))projection=projection.replace(/^ALL\b/i,'').trim();
      const pre=prefix?prefix+'\n':'',from=c.FROM?' FROM '+c.FROM:'',where=c.WHERE?' WHERE '+c.WHERE:'',group=c['GROUP BY']?' GROUP BY '+c['GROUP BY']:'',having=c.HAVING?' HAVING '+c.HAVING:'',window=c.WINDOW?' WINDOW '+c.WINDOW:'',order=c['ORDER BY']?' ORDER BY '+c['ORDER BY']:'',limit=c.LIMIT?' LIMIT '+c.LIMIT:'',offset=c.OFFSET?' OFFSET '+c.OFFSET:'';
      const emit=(title,explanation,q,focus)=>add(label+title,explanation,pre+q,focus);
      const aggregates=tokens(projection).some((t,i,a)=>t.depth===0&&['COUNT','SUM','AVG','MIN','MAX','GROUP_CONCAT','TOTAL'].includes(t.upper)&&a[i+1]?.text==='(')&&!tokens(projection).some(t=>t.depth===0&&t.upper==='OVER');
      if(c.FROM){
        const ft=tokens(c.FROM).filter(t=>t.depth===0),joins=ft.map((t,i)=>({t,i})).filter(x=>x.t.upper==='JOIN');
        if(joins.length){let start=joins[0].t.start;const j=joins[0].i;for(let k=j-1;k>=0&&['LEFT','RIGHT','FULL','INNER','OUTER','CROSS','NATURAL'].includes(ft[k].upper);k--)start=ft[k].start;
          emit('读取左侧数据','先看连接左边的表。后面 JOIN 会按 ON 条件，把右表的列配上来。','SELECT * FROM '+c.FROM.slice(0,start));
          emit('连接表格 · JOIN','匹配可能让一行变成多行。LEFT JOIN 还会保留左表未匹配行，右表列补 NULL。','SELECT *'+from);
        }else emit('读取数据 · FROM','先看这次查询要读取的行和列。若来源本身是子查询，这里显示子查询的完整结果。','SELECT *'+from);
      }else emit('准备一行输入','没有 FROM 的表达式查询可以理解为从一行输入开始计算。','SELECT 1 AS input_row');
      if(where)emit('筛选行 · WHERE','只保留条件为真的行。FALSE 与 NULL 都不会通过 WHERE。','SELECT *'+from+where);
      if(group||aggregates){
        emit(group?'分组并计算 · GROUP BY':'汇总计算 · 聚合函数',group?'把分组键相同的行放在一起，再计算 SELECT 中的 COUNT / SUM / AVG 等表达式。分组后的每行代表一组。':'聚合函数把多行汇总为结果。COUNT(*) 数行，COUNT(列) 跳过 NULL；AVG 也跳过 NULL。','SELECT '+projection+from+where+group+window);
        if(having)emit('筛选分组 · HAVING','在已经计算的分组上判断条件。它筛选的是分组，不是原始明细行。','SELECT '+projection+from+where+group+having+window);
      }else{
        const hasWindow=tokens(projection).some(t=>t.upper==='OVER');
        emit(hasWindow?'添加窗口计算 · OVER':'选列与计算 · SELECT',hasWindow?'保留明细行，在 PARTITION BY 指定的范围内按 ORDER BY 计算排名、前后值或累计值。窗口内排序不保证最终输出顺序。':'选取需要的列，并逐行计算函数或 CASE 表达式。新列会在表头标出。','SELECT '+projection+from+where+group+having+window);
      }
      const projected='SELECT '+(distinct?'DISTINCT ':'')+projection+from+where+group+having+window;
      if(distinct)emit('合并重复行 · DISTINCT','只保留整行值不同的结果；不是按某一列随意删行。',projected);
      if(order)emit('排列结果 · ORDER BY','按指定键排列输出。同值时需要额外排序键，才能保证稳定顺序。',projected+order);
      if(limit||offset)emit('取出一部分 · LIMIT','在排序与计算之后截取结果。没有 ORDER BY 时，前几行并不代表固定的业务顺序。',projected+order+limit+offset);
      if(/\bSELECT\b/i.test(c.FROM||'')||/\bSELECT\b/i.test(c.WHERE||''))notes.push('关联子查询与嵌套来源暂作为整体执行；展示的是逻辑教学快照，不是数据库逐行执行动画。');
    }
  }
  function trace(SQL,seed,sql,run){
    // Validate the original query before attempting educational rewrites.
    let final,originalError;try{final=run(SQL,seed,sql);}catch(e){originalError=e.message;}
    const p=plan(sql),steps=[];
    for(const stage of p.steps){try{steps.push({...stage,result:run(SQL,seed,stage.sql)});}catch(e){steps.push({...stage,error:e.message});}}
    if(!steps.length||steps.at(-1).sql.replace(/;\s*$/,'').trim()!==sql.replace(/;\s*$/,'').trim())steps.push({title:'最终结果',explanation:'完整查询的实际运行结果。',sql,...(originalError?{error:originalError}:{result:final})});
    return {steps,notes:[...new Set(p.notes)],logical:true,originalError};
  }
  root.SQLRoomTrace={tokens,plan,trace};if(typeof module!=='undefined')module.exports=root.SQLRoomTrace;
})(typeof self!=='undefined'?self:globalThis);
