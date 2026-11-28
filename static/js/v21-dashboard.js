// AJUSTE V37 - GLPI isolado por aba e ações de integração protegidas por permissão
(function(){
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const num = v => Number(v || 0);
  const state = {
    access:{tabs:{qa:true,projetos:true,glpi:true,glpi_config:false}},
    qa:null, projetos:null, glpi:null, glpiConfig:null, glpiView:'overview',
    tab:(location.hash || '#qa').replace('#','') || 'qa',
    charts:{}, projectRows:[]
  };
  const hero = {
    qa:{eyebrow:'Central QA • Dashboard QA',title:'Dashboard QA',desc:''},
    projetos:{eyebrow:'Central QA • Dashboard Projetos',title:'Dashboard Projetos',desc:''},
    glpi:{eyebrow:'Central QA • Dashboard GLPI',title:'Dashboard GLPI',desc:''}
  };

  async function get(url){const r=await fetch(url,{credentials:'same-origin'});let d={};try{d=await r.json()}catch(e){}if(!r.ok)throw new Error([d.error,d.detail].filter(Boolean).join(' Detalhe: ')||url+' '+r.status);return d}
  async function postJSON(url,body){const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{}),credentials:'same-origin'});let d={};try{d=await r.json()}catch(e){}if(!r.ok)throw new Error([d.error,d.detail].filter(Boolean).join(' Detalhe: ')||'Erro');return d}
  async function postForm(url,body){const r=await fetch(url,{method:'POST',body,credentials:'same-origin'});let d={};try{d=await r.json()}catch(e){}if(!r.ok)throw new Error([d.error,d.detail].filter(Boolean).join(' Detalhe: ')||'Erro');return d}
  function toast(msg,type='info'){let t=document.createElement('div');t.className='v17-toast '+type;t.textContent=msg;document.body.appendChild(t);setTimeout(()=>t.remove(),3600)}
  function statusLabel(k){return ({pass:'Aprovados',fail:'Falhas',blocked:'Bloqueados',retest:'Reteste',exec:'Em execução',untested:'Não iniciados',pending:'Pendentes',novo:'Novo',andamento:'Em atendimento',pendente:'Pendente',resolvido:'Resolvido',fechado:'Fechado',outros:'Outros',ok:'Dentro do prazo',risco:'Em risco',vencido:'Vencido',finalizado:'Finalizado',sem_sla:'Sem SLA'})[String(k||'').toLowerCase()]||k||'Sem valor'}
  function kpi(label,value,small,cls=''){return `<article class="v21-kpi ${cls}"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(small||'')}</small></article>`}
  function row(label,total,max,sub='',cls=''){const p=max?Math.round((num(total)/max)*100):0;return `<div class="v21-row ${cls}"><div class="v21-row-top"><strong title="${esc(label)}">${esc(label)}</strong><span class="v21-badge">${esc(total)}</span></div>${sub?`<p>${esc(sub)}</p>`:''}<div class="v21-bar"><i style="width:${Math.max(3,Math.min(100,p))}%"></i></div></div>`}
  function simpleRow(title,detail='',cls='',badge=''){return `<div class="v21-row ${cls}"><div class="v21-row-top"><strong title="${esc(title)}">${esc(title)}</strong>${badge?`<span class="v21-badge">${esc(badge)}</span>`:''}</div>${detail?`<p>${esc(detail)}</p>`:''}</div>`}
  function empty(msg){return `<div class="v21-empty">${esc(msg)}</div>`}
  function show(el){el&&el.classList.remove('hidden')}
  function hide(el){el&&el.classList.add('hidden')}
  function toggle(el){if(el)el.classList.toggle('hidden')}
  function filteredRanking(items,min=0){items=items||[];const filtered=items.filter(x=>num(x.total)>min);return filtered.length?filtered:items}
  function chartTheme(){
    const corporate=document.documentElement.dataset.theme==='corporate';
    return corporate
      ? {text:'#77736e',grid:'rgba(91,83,74,.12)',value:'#4a4743',line:'#e85d1f',fill:'rgba(232,93,31,.14)',palette:['#e85d1f','#315b38','#efb936','#bb4037','#8a7b68','#6f8b72','#e78b5e','#b89a45','#547b5c','#d06a36']}
      : {text:'#cbd5e1',grid:'rgba(148,163,184,.08)',value:'#e5edf8',line:'#22c55e',fill:'rgba(34,197,94,.18)',palette:['#22c55e','#38bdf8','#f59e0b','#ef4444','#a78bfa','#14b8a6','#eab308','#fb7185','#60a5fa','#34d399']};
  }
  const chartValuePlugin={
    id:'chartValuePlugin',
    afterDatasetsDraw(chart,args,pluginOptions){
      const type=chart?.config?.type;
      if(type!=='bar') return;
      const ctx=chart.ctx;
      const isHorizontal=(chart.options?.indexAxis==='y');
      ctx.save();
      const theme=chartTheme();
      ctx.fillStyle=theme.value;
      ctx.font=`700 11px ${document.documentElement.dataset.theme==='corporate'?'Poppins':'Montserrat'}, sans-serif`;
      ctx.textBaseline='middle';
      chart.data.datasets.forEach((dataset,datasetIndex)=>{
        const meta=chart.getDatasetMeta(datasetIndex);
        if(meta.hidden) return;
        meta.data.forEach((element,index)=>{
          const value=num(dataset.data[index]);
          if(!value) return;
          const txt=String(value);
          const pos=element.tooltipPosition();
          if(isHorizontal){
            const textWidth=ctx.measureText(txt).width;
            const rightEdge=(chart.chartArea?.right || pos.x) - 4;
            let x=pos.x + 8;
            let align='left';
            if(x + textWidth > rightEdge){
              x=Math.max((chart.chartArea?.left || 0) + textWidth + 4, pos.x - 8);
              align='right';
            }
            ctx.textAlign=align;
            ctx.fillText(txt, x, pos.y);
          }
          else{ctx.textAlign='center';ctx.fillText(txt, pos.x, pos.y - 10)}
        });
      });
      ctx.restore();
    }
  };

  function normalizeTab(tab){return ['qa','projetos','glpi'].includes(tab)?tab:'qa'}
  function allowedTabs(){const allowed=state.access.tabs||{};return ['qa','projetos','glpi'].filter(t=>allowed[t]!==false)}
  function setupNavigation(){
    const allowed=state.access.tabs||{};
    document.querySelectorAll('[data-dashboard-tab]').forEach(a=>{if(allowed[a.dataset.dashboardTab]===false)a.remove();});
    document.querySelectorAll('.v21-tab').forEach(section=>{
      const tab=(section.id||'').replace('tab-','');
      if(allowed[tab]===false) section.remove();
    });
    if(allowed.glpi_config===false){
      document.querySelectorAll('[data-glpi-admin-actions], #glpiConfigPanel, #glpiImportModal').forEach(el=>el.remove());
    }
    const tabs=allowedTabs();
    if(!tabs.length){document.querySelector('.v21-dashboard').innerHTML=empty('Você não tem acesso aos dashboards. Solicite liberação em Perfis e Usuários.');return;}
    if(!tabs.includes(state.tab)) state.tab=tabs[0];
    setTab(state.tab,false);
  }
  function setHero(tab){const h=hero[tab]||hero.qa;$('dashEyebrow') && ($('dashEyebrow').textContent=h.eyebrow);$('dashHeroTitle') && ($('dashHeroTitle').textContent=h.title); if($('dashHeroDesc')){ $('dashHeroDesc').textContent=h.desc||''; $('dashHeroDesc').style.display=(h.desc?'block':'none'); }}
  function setTab(tab,push=true){
    tab=normalizeTab(tab); const tabs=allowedTabs(); if(!tabs.includes(tab)) tab=tabs[0]||'qa'; state.tab=tab;
    document.querySelectorAll('.v21-tab').forEach(s=>s.classList.toggle('active',s.id==='tab-'+tab));
    document.querySelectorAll('[data-dashboard-tab]').forEach(a=>a.classList.toggle('is-active',a.dataset.dashboardTab===tab));
    setHero(tab);
    if(push && location.hash.replace('#','')!==tab) history.replaceState(null,'','#'+tab);
    loadTab(tab);
  }
  window.addEventListener('hashchange',()=>setTab((location.hash||'#qa').replace('#',''),false));

  function chartFallback(id,labels=[],data=[],message='Sem dados para gráfico.'){
    const canvas=$(id); if(!canvas) return;
    const wrap=canvas.closest('.v21-chart-wrap'); if(!wrap) return;
    canvas.style.display='none';
    let fb=wrap.querySelector('.v21-chart-fallback');
    if(!fb){fb=document.createElement('div');fb.className='v21-chart-fallback';wrap.appendChild(fb)}
    const pairs=(labels||[]).map((l,i)=>[l,num((data||[])[i])]).filter(x=>x[1]>0).slice(0,5);
    fb.innerHTML=pairs.length?pairs.map(([l,v])=>`<div><strong>${esc(l)}</strong><span>${esc(v)}</span></div>`).join(''):`<small>${esc(message)}</small>`;
  }
  function clearChartFallback(id){
    const canvas=$(id); if(!canvas) return;
    canvas.style.display='block';
    const fb=canvas.closest('.v21-chart-wrap')?.querySelector('.v21-chart-fallback');
    if(fb) fb.remove();
  }
  function renderChartLabels(id,labels=[],values=[]){
    const canvas=$(id); if(!canvas) return;
    const card=canvas.closest('.v21-card'); if(!card) return;
    let list=card.querySelector(`[data-chart-labels="${id}"]`);
    if(!list){
      list=document.createElement('div');
      list.className='v21-chart-labels';
      list.dataset.chartLabels=id;
      canvas.closest('.v21-chart-wrap')?.insertAdjacentElement('afterend',list);
    }
    list.innerHTML=(labels||[]).map((label,index)=>`
      <div class="v21-chart-label-item">
        <span title="${esc(label)}">${esc(label)}</span>
        <strong>${esc(num((values||[])[index]))}</strong>
      </div>
    `).join('');
  }
  function chart(id,type,labels,data,label,opts={}){
    const canvas=$(id); if(!canvas) return;
    if(state.charts[id]){state.charts[id].destroy(); delete state.charts[id];}
    labels=(labels||[]).map((value,index)=>{
      if(value===null||value===undefined||value==='') return `Item ${index+1}`;
      return String(value);
    });
    const values=(data||[]).map(num);
    const showLabels=opts.showLabels===true;
    const existingLabels=canvas.closest('.v21-card')?.querySelector(`[data-chart-labels="${id}"]`);
    if(!showLabels && existingLabels) existingLabels.remove();
    if(showLabels) renderChartLabels(id,labels,values);
    const chartOpts={...opts}; delete chartOpts.showLabels;
    if(!labels.length || values.reduce((a,b)=>a+b,0)===0){chartFallback(id,[],[],'Sem dados para o filtro atual.');return}
    if(!window.Chart){chartFallback(id,labels,values,'Gráfico indisponível; veja a lista abaixo.');return}
    clearChartFallback(id);
    const theme=chartTheme();
    const commonColors=theme.palette;
    const legendCfg = type==='bar' ? {display:false} : {
      display:true,
      labels:{
        color:theme.text,
        boxWidth:12,
        generateLabels(chart){
          const generated=Chart.defaults.plugins.legend.labels.generateLabels(chart) || [];
          return generated.map((item,i)=>({...item,text:`${chart.data.labels[i]} (${num(chart.data.datasets[0].data[i])})`}));
        }
      }
    };
    try {
      state.charts[id]=new Chart(canvas.getContext('2d'),{
        type,
        data:{labels,datasets:[{label:label||'Total',data:values,backgroundColor:type==='doughnut'?commonColors:(type==='line'?theme.fill:theme.line),borderColor:type==='doughnut'?theme.grid:theme.line,borderWidth:type==='line'?2:1,tension:.35,fill:type==='line'}]},
        options:{responsive:true,maintainAspectRatio:false,layout:{padding:{left:4,right:14}},plugins:{legend:legendCfg,tooltip:{enabled:true}},scales:type==='doughnut'?{}:{x:{ticks:{color:theme.text,autoSkip:false},grid:{color:theme.grid}},y:{beginAtZero:true,ticks:{color:theme.text,precision:0,autoSkip:false},grid:{color:theme.grid}}},...chartOpts},
        plugins:[chartValuePlugin]
      });
    } catch (error) {
      console.error(`Falha ao renderizar o gráfico ${id}`, error);
      canvas.dataset.chartError = error?.message || 'Erro desconhecido';
      chartFallback(id,labels,values,'Não foi possível desenhar o gráfico; os dados continuam disponíveis.');
    }
  }
  function chartMulti(id,type,labels,datasets,opts={}){
    const canvas=$(id); if(!canvas) return;
    if(state.charts[id]){state.charts[id].destroy(); delete state.charts[id];}
    labels=(labels||[]).map((value,index)=>{
      if(value===null||value===undefined||value==='') return `Item ${index+1}`;
      return String(value);
    });
    datasets=datasets||[];
    const total=datasets.reduce((acc,ds)=>acc+(ds.data||[]).map(num).reduce((a,b)=>a+b,0),0);
    if(!labels.length || total===0){chartFallback(id,[],[],'Sem evolução no filtro atual.');return}
    const fallbackValues=labels.map((_,i)=>datasets.reduce((acc,ds)=>acc+num((ds.data||[])[i]),0));
    if(!window.Chart){chartFallback(id,labels,fallbackValues,'Gráfico indisponível; veja a lista abaixo.');return}
    clearChartFallback(id);
    const theme=chartTheme();
    const colors=theme.palette.slice(0,4);
    try {
      state.charts[id]=new Chart(canvas.getContext('2d'),{
        type,
        data:{labels,datasets:datasets.map((ds,i)=>({label:ds.label||('Série '+(i+1)),data:(ds.data||[]).map(num),backgroundColor:ds.backgroundColor||colors[i%colors.length],borderColor:ds.borderColor||colors[i%colors.length],borderWidth:2,tension:.35,fill:false}))},
        options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:true,labels:{color:theme.text,boxWidth:12}},tooltip:{enabled:true}},scales:{x:{ticks:{color:theme.text},grid:{color:theme.grid}},y:{beginAtZero:true,ticks:{color:theme.text,precision:0},grid:{color:theme.grid}}},...opts}
      });
    } catch (error) {
      console.error(`Falha ao renderizar o gráfico ${id}`, error);
      canvas.dataset.chartError = error?.message || 'Erro desconhecido';
      chartFallback(id,labels,fallbackValues,'Não foi possível desenhar o gráfico; os dados continuam disponíveis.');
    }
  }
  window.addEventListener('centralqa:theme-change',()=>{
    Object.values(state.charts).forEach(instance=>instance?.destroy());
    state.charts={};
    if(state.tab==='qa'&&state.qa)renderQA();
    if(state.tab==='projetos'&&state.projetos)renderProjetos();
    if(state.tab==='glpi'&&state.glpi)renderGlpi();
  });
  async function loadQA(){const p=new URLSearchParams();const project=$('qaProjectFilter')?.value||'';if(project)p.set('projeto',project);state.qa=await get('/api/v19/dashboard/qa?'+p.toString());renderQA()}
  async function loadTab(tab){try{if(tab==='qa'&&!state.qa){await loadQA()}if(tab==='projetos'&&!state.projetos){state.projetos=await get('/api/v19/dashboard/projetos');renderProjetos()}if(tab==='glpi'&&!state.glpi){await loadGlpi()}}catch(e){toast(e.message,'error')}}

  function renderHealth(c){
    const total=num(c.qa_total), exec=num(c.execution), quality=num(c.quality), risks=num(c.risk_total), issues=num(c.issues_open);
    const riskImpact = total ? Math.min(100,(risks/Math.max(1,total))*100) : (risks?45:0);
    let score = Math.round((quality*.42)+(exec*.38)+((100-riskImpact)*.20));
    if(!total && !exec && !quality) score = 0;
    score=Math.max(0,Math.min(100,score));
    const gauge=$('qaHealthGauge');
    if(gauge){gauge.style.setProperty('--score',score);gauge.classList.toggle('danger',score<65);gauge.classList.toggle('warn',score>=65&&score<85);gauge.innerHTML=`<strong>${score || '--'}</strong><small>${score?'saúde':'sem base'}</small>`;}
    const cls=score>=85?'ok':score>=65?'warn':'danger';
    const label=score>=85?'Saudável':score>=65?'Atenção':'Crítico';
    $('qaHealthText') && ($('qaHealthText').innerHTML=[
      `<div class="line"><b>Situação:</b> ${label}. O cálculo cruza aprovação, execução e proporção de riscos.</div>`,
      `<div class="line"><b>Execução:</b> ${exec}% dos testes com andamento registrado.</div>`,
      `<div class="line"><b>Qualidade:</b> ${quality}% de aprovação. ${risks} risco(s) e ${issues} issue(s) aberta(s).</div>`
    ].join(''));
    return cls;
  }
  function renderQA(){
    const d=state.qa||{}, c=d.cards||{};
    const projectFilter=$('qaProjectFilter');
    if(projectFilter){
      const selected=d.selected_project||projectFilter.value||'';
      projectFilter.innerHTML='<option value="">Todos os projetos QA</option>'+(d.available_projects||[]).map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('');
      projectFilter.value=selected;
    }
    const healthCls=renderHealth(c);
    $('qaKpis').innerHTML=[
      kpi('Casos QA',c.qa_total||0,'base de execução'),
      kpi('Execução',(c.execution||0)+'%','testes executados',num(c.execution)>=80?'ok':'warn'),
      kpi('Qualidade',(c.quality||0)+'%','aprovação',num(c.quality)>=85?'ok':'warn'),
      kpi('Riscos QA',c.risk_total||0,'falha/bloqueio/reteste',num(c.risk_total)>0?'danger':'ok'),
      kpi('Issues abertas',c.issues_open||0,'issues vinculadas',num(c.issues_open)>0?'warn':'ok'),
      kpi('QA Center',c.qacenter_cases||0,'casos cadastrados')
    ].join('');
    const st=d.status_counts||{};
    const labels=Object.keys(st).filter(k=>num(st[k])>0).map(statusLabel), values=Object.keys(st).filter(k=>num(st[k])>0).map(k=>st[k]);
    chart('qaStatusChart','doughnut',labels,values,'Testes');
    const max=Math.max(1,...Object.values(st).map(num));
    $('qaStatus').innerHTML=Object.entries(st).filter(([,v])=>num(v)>0).map(([k,v])=>row(statusLabel(k),v,max)).join('')||empty('Sem status de teste.');
    const mods=d.module_progress||[], mm=d.module_progress_meta||{};
    const mmax=Math.max(1,...mods.map(m=>num(m.total||m.count)));
    let modHtml=mm.sem_modulo_total?simpleRow('Itens sem módulo informado',`${mm.sem_modulo_total} item(ns) fora do ranking. Preencher módulo melhora o indicador.`, 'warn', mm.sem_modulo_total):'';
    modHtml+=mods.slice(0,12).map(m=>row(m.modulo||m.module||'Módulo',m.total||m.count||0,mmax,`${m.pass||m.aprovado||0} aprovado(s)`)).join('');
    $('qaModules').innerHTML=modHtml||empty('Sem módulos informados.');
    const crit=d.critical||[];
    $('qaCritical').innerHTML=crit.slice(0,14).map(x=>simpleRow(x.titulo||x.item||'Item crítico',`${x.status||''} · ${x.projeto||''} · ${x.modulo||''}`,'danger')).join('')||empty('Nenhum risco crítico carregado.');
    const qacenter=d.qacenter||{};
    $('qaCenterSummary').innerHTML=[
      simpleRow('Casos cadastrados',`${c.qacenter_cases||0} caso(s) disponíveis para organização das validações.`,'',c.qacenter_cases||0),
      simpleRow('Rodadas de teste',`${c.qacenter_runs||0} rodada(s) de execução cadastrada(s).`,'',c.qacenter_runs||0),
      simpleRow('Leitura recomendada','Usar o QA Center para separar aceite, sistema, regressão e evidências por projeto.')
    ].join('');
    $('qaProjectRows').innerHTML=(d.project_summary||[]).map(item=>{
      const riskCls=num(item.risks)>0?'danger':num(item.quality)>=85?'ok':'warn';
      return `<tr><td><b>${esc(item.projeto)}</b></td><td>${esc(item.total)}</td><td>${esc(item.execution)}%</td><td>${esc(item.quality)}%</td><td class="${riskCls}">${esc(item.risks)}</td></tr>`;
    }).join('')||'<tr><td colspan="5">Nenhum projeto com resultados QA importados.</td></tr>';
    const plan=[];
    if(num(c.execution)<80) plan.push(['Aumentar execução registrada',`Execução atual em ${c.execution||0}%. Priorizar casos não iniciados e em reteste.`,'warn']);
    if(num(c.quality)<85) plan.push(['Tratar falhas antes do aceite',`Qualidade atual em ${c.quality||0}%. Revisar falhas e validar correções.`,'danger']);
    if(num(c.risk_total)>0) plan.push(['Fechar riscos QA',`${c.risk_total} item(ns) com falha, bloqueio ou reteste.`,'danger']);
    if(num(c.issues_open)>0) plan.push(['Acompanhar issues abertas',`${c.issues_open} issue(s) ainda abertas vinculadas à validação.`,'warn']);
    if(mm.sem_modulo_total) plan.push(['Padronizar módulo nos testes',`${mm.sem_modulo_total} item(ns) sem módulo informado.`,'warn']);
    if(!plan.length) plan.push(['Manter cadência','Indicadores de QA estão estáveis. Seguir com regressão e evidências.','ok']);
    $('qaPlan').innerHTML=plan.map(p=>simpleRow(p[0],p[1],p[2])).join('');
  }

  function flattenProjects(d){
    if(Array.isArray(d.projects)&&d.projects.length) return d.projects.map(p=>({...p}));
    const out=[];
    (d.tree||[]).forEach(st=>(st.responsaveis||[]).forEach(o=>(o.projetos||[]).forEach(p=>out.push({...p,status:p.status||st.status,responsavel:p.responsavel||o.responsavel}))));
    return out;
  }
  function parseDateValue(value){
    const s=String(value||'').trim(); if(!s) return null;
    let m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if(m) return new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00`);
    m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if(m) return new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00`);
    const d=new Date(s); return Number.isNaN(d.getTime())?null:d;
  }
  function dateSortKey(value){const d=parseDateValue(value);return d?d.toISOString().slice(0,10):'9999-99-99'}
  function isFinishedStatus(status){return String(status||'').toLowerCase().includes('conclu')}
  function isOverdue(p){const d=parseDateValue(p.data_final);return !!d && d < new Date(new Date().toISOString().slice(0,10)+'T00:00:00') && !isFinishedStatus(p.status)}
  function isSoon(p){const d=parseDateValue(p.data_final);if(!d||isFinishedStatus(p.status))return false;const today=new Date(new Date().toISOString().slice(0,10)+'T00:00:00');const days=(d-today)/86400000;return days>=0&&days<=7}
  function renderProjectRows(){
    const q=($('projectSearch')?.value||'').toLowerCase();
    let rows=state.projectRows||[];
    if(q) rows=rows.filter(p=>JSON.stringify(p).toLowerCase().includes(q));
    rows=[...rows].sort((a,b)=>(isOverdue(b)-isOverdue(a)) || dateSortKey(a.data_final).localeCompare(dateSortKey(b.data_final))).slice(0,80);
    $('projectRows').innerHTML=rows.map(p=>{
      const cls=isOverdue(p)?'danger':isSoon(p)?'warn':'';
      const prazo=p.data_final||'sem prazo';
      const qa=p.qa;
      const qaHtml=qa?`<b>${esc(qa.execution)}% execução</b><br><small>${esc(qa.quality)}% qualidade · ${esc(qa.risks)} risco(s)</small>`:'<span class="v21-muted">Sem dados QA</span>';
      return `<tr><td><b>${esc(p.nome||'Sem projeto')}</b><br><small>${esc(p.tipo||p.observacoes||'')}</small></td><td><span class="v21-badge">${esc(p.status||'Sem status')}</span></td><td>${esc(p.responsavel||'Sem responsável')}</td><td class="${cls}">${esc(prazo)}</td><td>${qaHtml}</td></tr>`;
    }).join('') || '<tr><td colspan="5">Nenhuma demanda encontrada.</td></tr>';
  }
  function renderProjetos(){
    const d=state.projetos||{}, c=d.cards||{};
    state.projectRows=flattenProjects(d);
    $('projetosKpis').innerHTML=[
      kpi('Total no Planner',c.total||0,'demandas/projetos'),
      kpi('Ativos',c.ativos||0,'em acompanhamento','ok'),
      kpi('Atrasados',c.atrasados||0,'ativos com data vencida',num(c.atrasados)>0?'danger':'ok'),
      kpi('Sem responsável',c.sem_responsavel||0,'corrigir cadastro',num(c.sem_responsavel)>0?'warn':'ok'),
      kpi('Responsáveis',c.responsaveis||0,'pessoas no planner'),
      kpi('Projetos com QA',c.qa_projects||0,'resultados vinculados','ok'),
      kpi('QA com riscos',c.qa_risk_projects||0,'projetos com falha/bloqueio/reteste',num(c.qa_risk_projects)>0?'danger':'ok'),
      kpi('Em teste sem QA',c.testing_without_qa||0,'sem execução importada',num(c.testing_without_qa)>0?'warn':'ok')
    ].join('');
    const sts=d.status_counts||[], owners=d.responsaveis||[];
    chart('projectStatusChart','bar',sts.slice(0,10).map(s=>s.status),sts.slice(0,10).map(s=>s.total),'Projetos');
    chart('projectOwnersChart','bar',owners.slice(0,10).map(o=>o.nome),owners.slice(0,10).map(o=>o.total),'Demandas');
    const smax=Math.max(1,...sts.map(s=>num(s.total))), omax=Math.max(1,...owners.map(o=>num(o.total)));
    $('projectStatus').innerHTML=sts.slice(0,12).map(s=>row(s.status,s.total,smax)).join('')||empty('Sem status.');
    $('projectOwners').innerHTML=owners.slice(0,12).map(o=>row(o.nome,o.total,omax)).join('')||empty('Sem responsáveis.');
    const overdue=state.projectRows.filter(isOverdue).slice(0,8), soon=state.projectRows.filter(isSoon).slice(0,8), unassigned=state.projectRows.filter(p=>String(p.responsavel||'').toLowerCase().includes('sem responsável')).slice(0,8);
    let alerts='';
    alerts+=overdue.length?simpleRow('Demandas atrasadas',`${overdue.length} demanda(s) com prazo vencido. Priorizar replanejamento.`, 'danger', overdue.length):simpleRow('Atrasos','Nenhum atraso ativo encontrado nos dados carregados.','ok');
    alerts+=unassigned.length?simpleRow('Demandas sem responsável',`${unassigned.length} demanda(s) precisam de dono definido.`, 'warn', unassigned.length):simpleRow('Responsáveis','Demandas ativas com responsáveis informados.','ok');
    alerts+=soon.length?simpleRow('Prazos nos próximos 7 dias',`${soon.length} demanda(s) próximas do prazo.`, 'warn', soon.length):simpleRow('Prazos próximos','Nenhuma demanda vencendo nos próximos 7 dias.','ok');
    const qaAlerts=d.qa_alerts||{};
    if((qaAlerts.risk_projects||[]).length) alerts+=simpleRow('Projetos com risco QA',`${qaAlerts.risk_projects.length} projeto(s) possuem falha, bloqueio ou reteste nos resultados importados.`,'danger',qaAlerts.risk_projects.length);
    if((qaAlerts.testing_without_qa||[]).length) alerts+=simpleRow('Etapa de teste sem dados QA',`${qaAlerts.testing_without_qa.length} projeto(s) estão em teste sem resultados do Pipeline/TestRail.`,'warn',qaAlerts.testing_without_qa.length);
    alerts+=overdue.slice(0,5).map(p=>simpleRow(p.nome||'Sem projeto',`${p.responsavel||'Sem responsável'} · ${p.status||''} · prazo ${p.data_final||'sem prazo'}`,'danger')).join('');
    $('projectAlerts').innerHTML=alerts;
    renderProjectRows();
  }

  function glpiLooksLikeDetailUrl(url){const u=String(url||'').toLowerCase();return u.includes('ticket.form.php')||u.includes('problem.form.php')||u.includes('change.form.php')||(/\.form\.php.*[?&]id=/.test(u)&&!u.includes('criteria'))}
  function showGlpiAlert(msg,type='warn'){const el=$('glpiConfigAlert');if(!el)return;if(!msg){el.classList.add('hidden');el.textContent='';return}el.className='v21-glpi-alert '+(type||'warn');el.textContent=msg}
  function fillGlpiConfig(){const c=state.glpiConfig||{};$('glpiUrl')&&($('glpiUrl').value=c.glpi_url||'');$('glpiSourceUrl')&&($('glpiSourceUrl').value=c.source_query_url||'');$('glpiUsername')&&($('glpiUsername').value=c.username||'');$('glpiPassword')&&($('glpiPassword').placeholder=c.has_password?'senha salva; deixe vazio para manter':'senha do GLPI');updateGlpiConfigStatus(c);validateGlpiUrl(false)}
  function updateGlpiConfigStatus(c){const el=$('glpiConfigStatus');if(!el)return;let txt='Sem sincronização ainda.';if(c?.last_sync_at)txt=`Última sincronização: ${c.last_sync_at} · ${c.last_sync_status||''} · ${c.last_sync_message||''}`;else if(c?.has_password||c?.username)txt='Configuração salva. Pronto para sincronizar.';el.textContent=txt}
  function validateGlpiUrl(showOk=false){const source=$('glpiSourceUrl')?.value||'';if(glpiLooksLikeDetailUrl(source)){showGlpiAlert('Essa URL parece ser de um chamado individual. Para sincronizar o dashboard, cole a URL da listagem/pesquisa de chamados ou o link direto de exportação CSV. Caminho recomendado: Assistência > Chamados > aplicar filtro > copiar URL da lista.','warn');return false}if(showOk&&source){showGlpiAlert('URL parece válida para tentativa de sincronização.','ok')}else{showGlpiAlert('')}return true}
  async function loadGlpiConfig(){if(!state.access.tabs?.glpi_config)return;try{const d=await get('/api/v20/glpi/config');state.glpiConfig=d.config||{};fillGlpiConfig()}catch(e){console.warn(e)}}
  async function saveGlpiConfig(showToast=true){try{const body={glpi_url:$('glpiUrl')?.value||'',source_query_url:$('glpiSourceUrl')?.value||'',username:$('glpiUsername')?.value||'',password:$('glpiPassword')?.value||''};const d=await postJSON('/api/v20/glpi/config',body);state.glpiConfig=d.config||{};if($('glpiPassword'))$('glpiPassword').value='';fillGlpiConfig();if(showToast)toast('Configuração GLPI salva.');return d}catch(e){if(showToast)toast(e.message,'error');throw e}}
  async function syncGlpi(){try{const btn=$('syncGlpi');if(!validateGlpiUrl(false)){toast('Cole a URL da listagem de chamados do GLPI, não de um chamado individual.','error');return}if(btn){btn.disabled=true;btn.textContent='Sincronizando...'}await saveGlpiConfig(false);const d=await postJSON('/api/v20/glpi/sync',{});state.glpiConfig=d.config||state.glpiConfig;updateGlpiConfigStatus(state.glpiConfig);showGlpiAlert(d.result?.message||'Chamados atualizados.','ok');toast(d.result?.message||'Chamados atualizados.');state.glpi=null;await loadGlpi()}catch(e){showGlpiAlert((e.message||'Falha ao sincronizar GLPI.')+'\n\nSe o GLPI bloquear o acesso automático, use o botão Importar CSV como alternativa.','warn');toast(e.message||'Falha ao sincronizar GLPI.','error')}finally{const btn=$('syncGlpi');if(btn){btn.disabled=false;btn.textContent='🔄 Buscar chamados no GLPI'}}}
  function setGlpiView(view,load=true){
    state.glpiView=view==='weekly'?'weekly':'overview';
    document.querySelectorAll('[data-glpi-view]').forEach(btn=>btn.classList.toggle('active',btn.dataset.glpiView===state.glpiView));
    $('glpiOverviewFilters')?.classList.toggle('hidden',state.glpiView!=='overview');
    $('glpiWeeklyFilters')?.classList.toggle('hidden',state.glpiView!=='weekly');
    if(state.glpiView==='weekly' && !$('glpiWeek')?.value){
      const latest=(state.glpi?.available_weeks||[])[0];
      if(latest && $('glpiWeek')) $('glpiWeek').value=latest.week;
    }
    if(load) loadGlpi();
  }
  async function loadGlpi(){
    const p=new URLSearchParams();
    if(state.glpiView==='weekly'){
      const week=$('glpiWeek')?.value||'';
      p.set('days','all');
      if(week)p.set('week',week);
    }else{
      p.set('days',$('glpiDays')?.value||'today');
    }
    state.glpi=await get('/api/v19/dashboard/glpi?'+p.toString());
    renderGlpi();
  }
  function formatMaybe(v,suffix=''){return (v===null||v===undefined||v==='')?'--':`${v}${suffix}`}
  function slaClass(state){state=String(state||'').toLowerCase();return state==='vencido'?'danger':state==='risco'?'warn':'ok'}
  function setGlpiIcsExpanded(expanded){
    const card=$('glpiIcsCard'), btn=$('glpiIcsToggle');
    if(!card) return;
    card.classList.toggle('is-collapsed',!expanded);
    if(btn){
      btn.textContent=expanded?'Minimizar':'Ver detalhes';
      btn.setAttribute('aria-expanded',expanded?'true':'false');
    }
    try{localStorage.setItem('centralqa.glpi.ics.expanded',expanded?'1':'0')}catch(e){}
  }
  function renderGlpiIcs(ics){
    ics=ics||{};
    const score=Math.max(0,Math.min(100,num(ics.score)));
    const label=ics.label||'Sem base';
    const cls=ics.class_name||'muted';
    const scoreText=score?`${score}%`:'--%';
    const card=$('glpiIcsCard');
    if(card){
      card.classList.remove('ok','warn','danger','muted');
      card.classList.add(cls);
    }
    $('glpiIcsCompactValue') && ($('glpiIcsCompactValue').textContent=scoreText);
    $('glpiIcsValue') && ($('glpiIcsValue').textContent=scoreText);
    $('glpiIcsGaugeValue') && ($('glpiIcsGaugeValue').textContent=scoreText);
    $('glpiIcsGaugeLabel') && ($('glpiIcsGaugeLabel').textContent=label);
    $('glpiIcsBadge') && ($('glpiIcsBadge').textContent=label);
    const gauge=$('glpiIcsGauge');
    if(gauge){
      gauge.style.setProperty('--score',score);
      gauge.style.setProperty('--angle',`${(score*1.8)-90}deg`);
      gauge.classList.remove('ok','warn','danger','muted');
      gauge.classList.add(cls);
    }
    const components=ics.components||{};
    const basis=ics.basis||{};
    $('glpiIcsHint') && ($('glpiIcsHint').textContent=`Resumo executivo do suporte GLPI: ${label.toLowerCase()} no filtro atual.`);
    $('glpiIcsLegend') && ($('glpiIcsLegend').innerHTML=[
      `<div><i class="ok"></i><span>>= 90%</span><strong>Excelente</strong></div>`,
      `<div><i class="warn"></i><span>80% a 89%</span><strong>Atenção</strong></div>`,
      `<div><i class="danger"></i><span>< 80%</span><strong>Crítico</strong></div>`,
      `<p><b>Composição:</b> fechamento ${formatMaybe(components.fechamento,'%')}, SLA ${formatMaybe(components.sla,'%')}, atribuição ${formatMaybe(components.atribuicao,'%')} e estabilidade ${formatMaybe(components.estabilidade,'%')}.</p>`,
      `<p><b>Base:</b> ${basis.periodo_finalizados||0}/${basis.periodo_total||0} finalizado(s) no período · ${basis.carteira_aberta||0} aberto(s) na carteira atual.</p>`
    ].join(''));
  }
  function renderGlpi(){
    const d=state.glpi||{}, c=d.cards||{};
    const totalAtual=num(c.total_atual_glpi ?? c.total_carteira_aberta ?? c.abertos ?? 0);
    const totalFiltro=num(c.total_periodo||0), abertosFiltro=num(c.abertos||0), finalizados=num(c.finalizados||0);
    const emAt=num(c.em_atendimento_abertos ?? c.em_atendimento ?? 0);
    const novos=num(c.novos_abertos ?? c.novos ?? 0);
    const pendentes=num(c.pendentes_abertos ?? c.pendentes ?? 0);
    const vencidos=num(c.sla_vencido), risco=num(c.sla_risco), semTec=num(c.sem_tecnico);
    const mediaFin=(c.media_finalizados_dia ?? 0);
    const diasMedia=num(c.dias_base_media||0);
    const inicioMedia=c.periodo_inicio_media||'';
    const taxaResolucaoBruta=num(c.taxa_resolucao||0);
    const taxaResolucao=Math.min(100, Math.round(taxaResolucaoBruta));
    const taxaResolucaoTexto=`${taxaResolucao}%`;
    const taxaResolucaoHint=taxaResolucaoBruta>100 ? 'fechou backlog além do que entrou' : 'qtd fechada / qtd que entrou';
    $('glpiCriteria') && ($('glpiCriteria').textContent=d.criterio||'Dados carregados do banco local do GLPI.');

    const slaResumo = vencidos>0 ? `${vencidos} vencido(s)` : (risco>0 ? `${risco} em risco` : 'OK');
    $('glpiKpis').innerHTML=[
      state.glpiView==='weekly'
        ? kpi('Abertos da semana',abertosFiltro,'ainda não solucionados',abertosFiltro>0?'warn':'ok')
        : kpi('Abertos na última importação',totalAtual,'base atual do GLPI',totalAtual>0?'warn':'ok'),
      kpi('Entradas no período',totalFiltro,`${abertosFiltro} ainda aberto(s)`),
      kpi('Finalizados no período',finalizados,'por solução/fechamento','ok'),
      kpi('Média finalizados/dia',mediaFin,`${diasMedia||1} dia(s) analisado(s)`),
      kpi('Taxa de fechamento',taxaResolucaoTexto,taxaResolucaoHint,taxaResolucao>=80?'ok':taxaResolucao>=50?'warn':'danger'),
      kpi('Sem técnico',semTec,'abertos sem responsável',semTec>0?'danger':'ok'),
      kpi('SLA',slaResumo,'situação dos chamados abertos',vencidos>0?'danger':risco>0?'warn':'ok')
    ].join('');
    renderGlpiIcs(c.ics);

    const st=d.status_current_open||d.status_open||d.status_period||[];
    // Estes dois gráficos agora acompanham o filtro selecionado.
    // Antes eles priorizavam a carteira atual, por isso pareciam travados no dia/última carga.
    const mods=(d.modules_open&&d.modules_open.length?d.modules_open:(d.modules&&d.modules.length?d.modules:(d.modules_current_open||[])));
    const tech=filteredRanking((d.top_open_technicians&&d.top_open_technicians.length?d.top_open_technicians:(d.top_technicians&&d.top_technicians.length?d.top_technicians:(d.top_current_open_technicians||[]))),1);
    const closedTech=filteredRanking(d.top_closed_technicians||[],1);
    const requesters=filteredRanking(d.top_requesters||d.top_open_requesters||[],0).slice(0,10);
    const monthly=d.monthly_flow||[];
    const weeks=d.available_weeks||[];
    const weekSelect=$('glpiWeek');
    if(weekSelect){
      const selected=d.selected_week||weekSelect.value||'';
      weekSelect.innerHTML='<option value="">Selecione uma semana...</option>'+weeks.map(x=>`<option value="${esc(x.week)}">Semana ${x.week_number}/${x.year} · ${esc(x.start)} a ${esc(x.end)}</option>`).join('');
      weekSelect.value=selected;
    }

    chart('glpiStatusChart','doughnut',st.map(x=>`${statusLabel(x.status_bucket)}`),st.map(x=>x.total),'Status abertos');
    chart('glpiModulesChart','bar',mods.slice(0,10).map(x=>x.module_name||'Outros'),mods.slice(0,10).map(x=>x.total),'Categorias no período',{indexAxis:'y'});
    chart('glpiTechsChart','bar',tech.slice(0,10).map(x=>x.technician_clean),tech.slice(0,10).map(x=>x.total),'Atribuídos no período',{indexAxis:'y'});
    chart('glpiPriorityChart','bar',closedTech.slice(0,10).map(x=>x.technician_clean||x.technician||'Sem técnico'),closedTech.slice(0,10).map(x=>x.total),'Finalizados por técnico',{indexAxis:'y'});
    chart('glpiRequestersChart','bar',requesters.map(x=>x.requester||x.requester_clean||'Sem requerente'),requesters.map(x=>x.total),'Chamados por requerente',{indexAxis:'y'});

    const critical=d.critical_current||d.critical||[];
    $('glpiRiskList').innerHTML=critical.length?critical.slice(0,12).map(r=>{
      const cls=slaClass(r.sla_state);
      const sla=statusLabel(r.sla_state||'sem_sla');
      const age=r.age_days?`${r.age_days} dia(s)`:'idade não calculada';
      const detail=`${sla} · ${age} · ${r.priority||'sem prioridade'} · ${r.technician||'Sem técnico'}`;
      return simpleRow(`#${r.ticket_id} · ${r.title_short||r.title||'Chamado'}`,detail,cls,r.module_name||r.system_name||'');
    }).join('') : simpleRow('Fila sem alerta crítico','Nenhum chamado aberto vencido, em risco, alta prioridade ou sem técnico dentro do filtro.','ok');

    const acao=[];
    if(semTec>0) acao.push(`${semTec} sem técnico`);
    if(vencidos>0) acao.push(`${vencidos} SLA vencido`);
    if(risco>0) acao.push(`${risco} em risco`);
    if(novos>0) acao.push(`${novos} novo(s)`);
    $('glpiExecutiveSummary').innerHTML=[
      state.glpiView==='weekly'
        ? simpleRow('Semana selecionada',`${totalFiltro} entrada(s), ${finalizados} finalizado(s) e ${abertosFiltro} ainda aberto(s).`)
        : simpleRow('Base atual do GLPI',`${totalAtual} chamado(s) não solucionado(s) na última importação.`),
      simpleRow('Resumo do filtro',`${totalFiltro} entrada(s) no período · ${abertosFiltro} ainda aberto(s) · ${finalizados} finalizado(s) por solução/fechamento.`),
      simpleRow('Média diária',`${mediaFin} chamado(s) finalizado(s) por dia${inicioMedia?` desde ${inicioMedia}`:''}.`,'ok'),
      simpleRow('Atendimento',`${emAt} em atendimento, ${novos} novos e ${pendentes} pendentes.`,(novos||pendentes)?'warn':'ok'),
      simpleRow('Pontos de atenção',acao.length?acao.join(' · '):'Sem alerta crítico na carteira atual.',acao.length?'danger':'ok'),
      simpleRow('Base carregada',`${(d.snapshots||[])[0]?.row_count||0} registro(s) importado(s) · ${((d.snapshots||[])[0]?.imported_at)||'sem histórico'}`)
    ].join('');

    const totalOpened=monthly.reduce((acc,x)=>acc+num(x.opened),0);
    const totalClosed=monthly.reduce((acc,x)=>acc+num(x.closed),0);
    const fechamentoPctBruto=totalOpened?Math.round((totalClosed/Math.max(1,totalOpened))*100):0;
    const fechamentoPct=Math.min(100, fechamentoPctBruto);
    const saldo=totalOpened-totalClosed;
    $('glpiMonthly') && ($('glpiMonthly').innerHTML=[
      simpleRow('Resumo do período',`${totalOpened} entrada(s) · ${totalClosed} finalizado(s) · ${fechamentoPct}% do que entrou foi fechado.${fechamentoPctBruto>100?' Fechou backlog além das entradas do período.':''}`,fechamentoPct>=80?'ok':fechamentoPct>=50?'warn':'danger',`${fechamentoPct}%`),
      simpleRow('Saldo do período', saldo>0?`${saldo} chamado(s) a mais entraram do que fecharam.`: saldo<0?`${Math.abs(saldo)} chamado(s) a mais fecharam do que entraram.`:'Entradas e finalizações ficaram equilibradas.', saldo>0?'warn':'ok'),
      ...monthly.slice(-8).reverse().map(x=>{
        const pctBruto=num(x.opened)?Math.round((num(x.closed)/Math.max(1,num(x.opened)))*100):0;
        const pct=Math.min(100,pctBruto);
        return simpleRow(x.month,`entraram ${x.opened||0} · finalizados ${x.closed||0} · ${pct}% de fechamento no mês${pctBruto>100?' · fechou backlog':''}`,pct>=80?'ok':pct>=50?'warn':'');
      })
    ].join(''));

    $('glpiRows').innerHTML=(d.recent||[]).map(r=>{
      const cls=slaClass(r.sla_state);
      const slaTxt=`${statusLabel(r.sla_state||'sem_sla')}${r.sla_progress!==null&&r.sla_progress!==undefined&&r.sla_progress!==''?` · ${r.sla_progress}%`:''}${r.sla_due_date?` · ${r.sla_due_date}`:''}`;
      return `<tr><td>${esc(r.ticket_id)}</td><td><b>${esc(r.title_short||r.title||'')}</b><br><small>${esc(r.category||'')}</small></td><td><span class="v21-badge">${esc(statusLabel(r.status_bucket||r.status))}</span></td><td>${esc(r.module_name||r.system_name||'')}</td><td>${esc(r.technician||'Sem técnico')}</td><td class="${cls}">${esc(slaTxt)}</td><td>${esc(r.opening_date||r.opened_at||'')}</td></tr>`;
    }).join('')||'<tr><td colspan="7">Nenhum chamado encontrado. Sincronize pelo login GLPI ou importe CSV/XLSX.</td></tr>';
  }

  function copyResumo(){let txt='Central QA - Dashboard\n';if(state.qa){txt+=`QA: ${state.qa.cards?.qa_total||0} casos, ${state.qa.cards?.execution||0}% execução, ${state.qa.cards?.risk_total||0} riscos\n`}if(state.projetos){txt+=`Projetos: ${state.projetos.cards?.total||0} total, ${state.projetos.cards?.ativos||0} ativos, ${state.projetos.cards?.atrasados||0} atrasados\n`}if(state.glpi){txt+=`GLPI: ${state.glpi.cards?.total_atual_glpi||state.glpi.cards?.total_carteira_aberta||state.glpi.cards?.abertos||0} chamados atuais, ${state.glpi.cards?.sem_tecnico||0} sem técnico, ${state.glpi.cards?.sla_vencido||0} SLA vencido(s)\n`}navigator.clipboard?.writeText(txt).then(()=>toast('Resumo copiado.')).catch(()=>toast(txt))}

  document.addEventListener('DOMContentLoaded',async()=>{
    try{state.access=await get('/api/v20/dashboard/access')}catch(e){try{state.access=await get('/api/v19/dashboard/access')}catch(_){} }
    if(state.access?.glpi_config){state.glpiConfig=state.access.glpi_config; fillGlpiConfig();}
    setupNavigation();
    await loadGlpiConfig();
    $('v21Refresh')?.addEventListener('click',()=>{state.qa=state.projetos=state.glpi=null;loadTab(state.tab)});
    $('v21Copy')?.addEventListener('click',copyResumo);
    $('projectSearch')?.addEventListener('input',renderProjectRows);
    $('qaProjectFilter')?.addEventListener('change',()=>{state.qa=null;loadQA().catch(e=>toast(e.message,'error'))});
    document.querySelectorAll('[data-glpi-view]').forEach(btn=>btn.addEventListener('click',()=>setGlpiView(btn.dataset.glpiView)));
    $('glpiDays')?.addEventListener('change',()=>{clearTimeout(window.__glpiT);window.__glpiT=setTimeout(loadGlpi,250)});
    $('glpiWeek')?.addEventListener('change',()=>{clearTimeout(window.__glpiT);window.__glpiT=setTimeout(loadGlpi,250)});
    let savedIcsExpanded=false;
    try{savedIcsExpanded=localStorage.getItem('centralqa.glpi.ics.expanded')==='1'}catch(e){}
    setGlpiIcsExpanded(savedIcsExpanded);
    $('glpiIcsToggle')?.addEventListener('click',()=>setGlpiIcsExpanded($('glpiIcsCard')?.classList.contains('is-collapsed')));
    $('glpiSourceUrl')?.addEventListener('input',()=>validateGlpiUrl(false));
    $('glpiImportForm')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{const d=await postForm('/api/v19/glpi/import',fd);toast((d.imported||0)+' chamado(s) importado(s). '+(d.mode||'Base atualizada.'));hide($('glpiImportModal'));e.currentTarget.reset();if($('glpiDays'))$('glpiDays').value='today';if($('glpiWeek'))$('glpiWeek').value='';state.glpiView='overview';state.glpi=null;setGlpiView('overview')}catch(err){toast(err.message,'error')}});
    $('saveGlpiConfig')?.addEventListener('click',()=>saveGlpiConfig(true));
    $('syncGlpi')?.addEventListener('click',syncGlpi);
    $('toggleGlpiConfig')?.addEventListener('click',()=>toggle($('glpiConfigPanel')));
    $('closeGlpiConfig')?.addEventListener('click',()=>hide($('glpiConfigPanel')));
    $('openGlpiImport')?.addEventListener('click',()=>show($('glpiImportModal')));
    $('closeGlpiImport')?.addEventListener('click',()=>hide($('glpiImportModal')));
    $('glpiImportModal')?.addEventListener('click',(e)=>{if(e.target&&e.target.id==='glpiImportModal')hide($('glpiImportModal'))});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){hide($('glpiImportModal'));}});
  });
})();
