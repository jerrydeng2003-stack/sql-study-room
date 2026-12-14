function showOfflineHelp(id){
 const topics=content.offlineGuides,selected=topics.find(g=>g.id===id)||topics.find(g=>g.id===active?.id)||topics[0];
 const prereq=selected.prerequisites.map(id=>topics.find(g=>g.id===id)).filter(Boolean);
 openModal('离线学习助手 · '+selected.title,`<p>所有说明随应用保存，不需要联网。遇到不懂的写法，先补前提，再用小例子检验理解。</p><label for="helpTopic">选择知识点</label><select id="helpTopic">${topics.map(g=>`<option value="${g.id}" ${g.id===selected.id?'selected':''}>${escapeHTML(g.title)}</option>`).join('')}</select><div id="prereqLinks">${prereq.map(g=>`<button data-prereq="${g.id}">先回看：${escapeHTML(g.title)}</button>`).join('')}</div>${selected.sections.slice(0,5).map(([h,b])=>sectionHTML(h,b)).join('')}<details><summary>我已尝试回答，查看自测解释</summary><p>${escapeHTML(selected.sections[5][1])}</p></details><p>如果这里仍不能解决：保留出错的 SQL 和报错，标记“还没弄懂”。先撤回最后一次修改，回到可以解释的结果，逐个加回条件。这个助手提供预写说明，不是离线 AI，无法覆盖任意新问题。</p>`);
 $('helpTopic').onchange=e=>showOfflineHelp(e.target.value);$('prereqLinks').querySelectorAll('button').forEach(b=>b.onclick=()=>showOfflineHelp(b.dataset.prereq));
}
$('offlineHelpBtn').onclick=()=>content&&showOfflineHelp(mode==='bank'?active.helpTopics?.at(-1):active.id);
