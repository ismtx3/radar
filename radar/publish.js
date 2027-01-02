(function radar(tools){
'use strict';
const quoteKeys=['xau','gram','xag','gumus','ajda','resat','ceyrek','kg','brent','benzin','motorin','lpg'];
const exchangeKeys=['xau','xag','brent'];
// Scheduled checks run mornings in Istanbul. A verified same-day quote always takes precedence.
function marketStatus(issue){
  const weekend=[0,6].includes(new Date(issue.date+'T12:00:00Z').getUTCDay());
  const prices=issue.prices||{};
  const closed=exchangeKeys.filter(k=>!prices[k]&&(weekend||issue.closedMarkets?.includes(k)));
  return {closed,missingPrices:quoteKeys.filter(k=>!prices[k]&&!closed.includes(k)),weekend};
}
function prepare(input,day,now,old=null) {
  // ISO dates and local clock times are Turkey time. Inputs contain editorially verified facts only.
  const validDate = d => /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
  const clean = s => typeof s==='string' && s.trim() && !/https?:\/\/|[\u0000-\u0008]/.test(s);
  if(!validDate(day)||input.date!==day||(old && old.date!==day)) throw Error('Yayın tarihi uyuşmuyor');
  const groups=['dunya','turkiye','ekonomi','teknoloji','saglik','erken'];
  const lines = x => typeof x==='string'? x.trim().split(/\n/).map(s=>s.trim()).filter(Boolean):Array.isArray(x)?x:[];
  const issue={date:day,news:{},watch:[],prices:{}}, ignored=[], seen=new Set(), texts=new Set();
  const norm = s=>s.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]/gu,'');
  // Preserve verified coverage on a same-day rerun. Missing items can be added later.
  for (const source of [old,input]) if(source){
    for(const k of groups){
      const list=issue.news[k]??=[];
      for (const row of lines(source.news?.[k])){
        const [d,headline,summary,...extra] = typeof row==='string'?row.split('|').map(v=>v.trim()):[];
        if(!validDate(d)||d>day||Date.parse(day)-Date.parse(d)>2*86400000||!clean(headline)||!clean(summary)||extra.length){
          ignored.push(k+': tarih veya içerik geçersiz');continue;
        }
        if(list.length>=10||seen.has(norm(headline))||texts.has(norm(summary)))continue;
        list.push([d,headline,summary].join('|'));seen.add(norm(headline));texts.add(norm(summary));
      }
    }
    for (const row of lines(source.watch)){
      if(clean(row)&&issue.watch.length<10&&!issue.watch.some(x=>norm(x)===norm(row)))issue.watch.push(row.trim());
    }
    for(const [key,quote] of Object.entries(source.prices||{})){
      if(!['xau','gram','xag','gumus','ajda','resat','ceyrek','kg','brent','kagit','benzin','motorin','lpg'].includes(key))continue;
      // Format [price, YYYY-MM-DDTHH:MM[:SS], "ok", instrument if Brent].
      const [value,time,verified,series]=Array.isArray(quote)?quote:[];
      if(!Number.isFinite(value)||value<=0||verified!=='ok'||typeof time!=='string'||
         !time.startsWith(day+'T')||!/^T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time.slice(10))||
         time.length>19||!Number.isFinite(Date.parse(time+'+03:00'))||Date.parse(time+'+03:00')>now||
         (key==='brent'&&!/^(?:UKOIL|BRN[FGHJKMNQUVXZ]\d{4})$/.test(series))){
        ignored.push(key+': fiyat, zaman, seri veya teyit geçersiz');continue;
      }
      if(issue.prices[key] && issue.prices[key][1]>=time)continue;
      issue.prices[key]=[value,time,'ok',...(key==='brent'?[series]:[])];
    }
  }
  // Only explicit, verified closures of exchange instruments are accepted on weekdays.
  // Never mark retail/fuel closed merely because an exchange is closed.
  if(input.closedMarkets!==undefined && (!Array.isArray(input.closedMarkets)||input.closedMarkets.some(k=>!exchangeKeys.includes(k))))
    ignored.push('closedMarkets: geçersiz piyasa anahtarı');
  const closedMarkets=exchangeKeys.filter(k=>!issue.prices[k] && [old?.closedMarkets,input.closedMarkets].some(a=>Array.isArray(a)&&a.includes(k)));
  if(closedMarkets.length)issue.closedMarkets=closedMarkets;
  for(const item of [old?.ports,input.ports]){
    if(!Array.isArray(item)||item.length!==9)continue;
    const [stamp,...scores]=item;
    if(typeof stamp==='string'&&stamp.startsWith(day+'T')&&/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(stamp)
      &&Date.parse(stamp+'+03:00')<=now&&scores.every(v=>Number.isInteger(v)&&v>=0&&v<=100)
      &&(!issue.ports||issue.ports[0]<stamp))issue.ports=item;
  }
  const counts=groups.map(k=>issue.news[k].length);
  if(!seen.size || !Object.values(issue.news).flat().some(x=>x.slice(0,10)>=new Date(Date.parse(day)-86400000).toISOString().slice(0,10)))
    throw Error('Güncel haber yok. Önceki yayın korundu.');
  return {issue,counts,stories:seen.size,watch:issue.watch.length,quotes:Object.keys(issue.prices),ignored};
}

function markets(issue) {
  const p={...issue.prices};
  const status=marketStatus(issue);
  if(p.xau && p.xag && p.xau[1]===p.xag[1])p.ratio=[p.xau[0]/p.xag[0],p.xau[1]];
  const fmt=v=>v.toLocaleString('tr-TR',{minimumFractionDigits:2, maximumFractionDigits:2});
  function value(key,unit) {
    const row=p[key];
    if(!row){
      const closed=status.closed.includes(key)||(key==='ratio'&&(status.closed.includes('xau')||status.closed.includes('xag')));
      const note=closed?(status.weekend?'Piyasa kapalı · Hafta sonu':'Piyasa kapalı · Piyasa tatili'):'Güncel veri doğrulanamadı';
      return `<div class="dv-price unpriced">${note}</div>`;
    }
    const [v,t]=row;
    return `<div class="dv-price">${fmt(v)} <small>${unit}</small></div><p class="dv-sub"><time datetime="${t}+03:00">${t.slice(11,16)} TSİ</time></p>`;
  }
  function pair(theme,a,b,metal,name) {
    return `<article class="dv-card ${theme} dv-pair-card"><div class="dv-pair"><div class="dv-pair-metric"><h4>Ons ${metal}</h4><div class="dv-price-label">Referans</div>${value(a,'USD / ons')}</div><div class="dv-pair-metric"><h4>${name}</h4><div class="dv-price-label">Satış</div>${value(b,'TL / gram')}</div></div></article>`;
  }
  const card=(theme,k,label,note,unit='TL')=>`<article class="dv-card ${theme}"><div class="dv-cardhead"><div><h4>${label}</h4><span class="dv-unit">${note}</span></div></div>${value(k,unit)}</article>`;
  const group=(name,body,css='dv-grid')=>`<section class="dv-group"><h3>${name}</h3><div class="${css}">${body}</div></section>`;
  const physical=card('gold','ajda','Ajda bilezik','22 ayar · 10 g · Satış')+card('gold','resat','Reşat altın','1 adet · Satış')+card('gold','ceyrek','Çeyrek altın','Yeni çeyrek · 1 adet · Satış')+card('silver','kg','Gümüş külçe','1 kg · Satış');
  const petrol=card('neutral','brent','Brent petrol',p.brent?.[3]||'Brent','USD / varil')+(p.kagit?card('neutral','kagit','Kâğıt / fiziki oranı','Oran','kat'):'')+
    [['benzin','Benzin'],['motorin','Motorin'],['lpg','LPG / Otogaz']].map(([k,n])=>card('fuel',k,n,'Shell · İstanbul / Şişli','TL / litre')).join('');
  return group('Altın ve gümüş',pair('gold','xau','gram','altın','24 ayar gram altın')+pair('silver','xag','gumus','gümüş','Gram gümüş')+card('neutral','ratio','Altın / gümüş rasyosu','Ons bazında','kat'),'dv-ordered')+
    group('Fiziki altın ve gümüş',physical)+group('Petrol ve akaryakıt',petrol);
}

function shipping(data) {
  if (!data) return '';
  const [t,...scores]=data;
  const ports=['Hürmüz','Kerç','Babülmendep','İstanbul','Tayvan','Cebelitarık','Süveyş','Panama'];
  const bars=ports.map((name,i)=>({name,n:scores[i]})).sort((a,b)=>b.n-a.n)
    .map(({name,n})=>`<div class="port"><span>${name}</span><div class="track"><div class="fill ${n>=70?'red':n>=25?'amber':'green'}" style="width:${n}%"></div></div><b>${n}</b></div>`).join('');
  return `<div class="data-grid" style="grid-template-columns:1fr"><div class="data-card"><h3>Deniz ticareti</h3><p class="data-sub">Geçişlerde aksama riski · ${t.slice(11,16)} TSİ</p><div class="chart"><h3>Risk endeksi / 100</h3>${bars}</div><p class="data-sub">Yüksek puan tek başına geçişin kapalı olduğunu göstermez.</p></div></div>`;
}
function render(template,issue,dates,archiveMode=false){
  const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const dt=(d,options={year:'numeric',month:'long',day:'numeric'})=>new Date(d+'T12:00:00Z').toLocaleDateString('tr-TR',{...options,timeZone:'Europe/Istanbul'});
  const day=issue.date,date=dt(day);
  const labels={dunya:'Dünya',turkiye:'Türkiye',ekonomi:'Ekonomi ve enerji',teknoloji:'Teknoloji ve siber güvenlik',saglik:'Sağlık ve doğal afetler',erken:'Gözden kaçan gelişmeler'};
  const groups=Object.keys(labels), cards=Object.fromEntries(groups.map(k=>[k,issue.news[k].map(x=>x.split('|').map(esc))]));
  const stories=groups.flatMap(k=>cards[k].map(([d,h,b],i)=>({k,d,h,b,i})));
  const main=stories.find(x=>x.d===day&&x.i===0)||stories[0];
  const highlights=['turkiye','ekonomi','teknoloji','saglik','dunya','erken'].flatMap(k=>stories.find(x=>x.k===k && x!==main)??[]).slice(0,3);
  const news=groups.map(k=>{
    const count=cards[k].length;
    const body=cards[k].map(([d,h,b])=>`<article class="story"><time class="stamp" datetime="${d}">${dt(d,{day:'numeric',month:'long'})}</time><div class="story-head"><h3>${h}</h3></div><p>${b}</p></article>`).join('\n');
    return `<section class="module" id="${k}"><header class="module-head"><div><h2>${labels[k]}</h2><p>${count} haber${count<10?' · '+(10-count)+' başlık henüz teyit edilemedi':''}</p></div></header>${k==='ekonomi'?shipping(issue.ports):''}<div class="story-grid">${body}</div></section>`;
  }).join('\n');
  const path=d=>'reports/RADAR_'+d+'.html', url='https://ismtx3.github.io/radar/'+(archiveMode?path(day):'');
  const archive=[...new Set([day,...dates])].filter(d=>/^\d{4}-\d\d-\d\d$/.test(d)&&d<=day).sort().reverse().map(d=>`<a class="archive-entry" href="${archiveMode?'../':''}${path(d)}">${dt(d)}<span>Günlük RADAR</span></a>`).join('');
  const follow=issue.watch.map(esc);
  const watch=follow.map((x,i)=>{let l=i<3?'red':'amber';return `<tr data-level="${l}"><td>${x}</td><td><span class="flag ${l}">${i<3?'Çok yüksek':'Yüksek'}</span></td></tr>`}).join('')||'<tr><td colspan="2">Takip gündemi henüz netleşmedi.</td></tr>';
  const signals=highlights.map(x=>`<a href="#${x.k}" class="signal"><small>${labels[x.k].toLocaleUpperCase('tr')}</small><strong>${x.h}</strong><p>${x.b}</p></a>`).join('');
  const focus=follow.slice(0,2).map(x=>`<div class="risk-metric"><p>${x}</p></div>`).join('')||`<div class="risk-metric"><p>${main.h}</p></div>`;
  const vars={url,share:'https://wa.me/?text='+encodeURIComponent('RADAR | '+date+'\n'+url),date,day:dt(day,{weekday:'long'}),title:main.h,lead:main.b,focus,signals,news,watch,prices:markets(issue),archive};
  const html=template.replace(/{{(\w+)}}/g,(_,key)=>{if(!(key in vars))throw Error('Şablon: '+key);return vars[key]});
  if(!html.includes(`<title>RADAR | ${date}`)||!html.includes('https://wa.me/')||!html.includes(path(day))||
     html.split('class="story"').length-1!==stories.length||html.split('<tr data-level=').length-1!==follow.length||
     !html.includes('</html>')||!html.includes('id="deger"'))throw Error('HTML bütünlük kontrolü başarısız');
  return html;
}

function api(tools,wait=ms=>new Promise(r=>setTimeout(r,ms))){
  const repo='ismtx3/radar', ref='main';
  const today=()=>new Date(Date.now()+10800000).toISOString().slice(0,10);
  async function gh(op,args,attempts=3){
    for(let n=0;;n++){
      try{
        const r=await tools['mcp__codex_apps__github_'+op](args);
        if(r.isError||!r.structuredContent)throw Error(op+' '+JSON.stringify(r.content).slice(0,360));
        return r.structuredContent;
      }catch(e){
        if(n+1>=attempts||/40[134]|not found|permission denied/i.test(String(e)))throw e;
        await wait(750*2**n);
      }
    }
  }
  const rest=async suffix=>JSON.parse((await gh('fetch',{url:`https://api.github.com/repos/${repo}/`+suffix})).content);
  const read=async(path,sha)=>(await gh('fetch_file',{repository_full_name:repo,path,ref:sha})).content;
  async function snapshot(day=today()){
    const branch=await rest('branches/main'),sha=branch.commit.sha,tree=branch.commit.commit.tree.sha;
    const list=await rest('git/trees/'+tree+'?recursive=1');
    if(list.truncated)throw Error('Eksik dosya listesi');
    const paths=new Set(list.tree.map(x=>x.path));
    const dates=[...paths].map(x=>/^reports\/RADAR_(\d{4}-\d\d-\d\d)\.html$/.exec(x)?.[1]).filter(Boolean).sort().reverse();
    const data='daily/'+day+'.json',archive='reports/RADAR_'+day+'.html';
    const [json,home,saved,template]=await Promise.all([data,'index.html',archive,'radar/template.html'].map(path=>paths.has(path)?read(path,sha):null));
    if(!template)throw Error('Şablon bulunamadı');
    const old=json?JSON.parse(json):null;
    if(old&&old.date!==day)throw Error('Arşiv tarihi uyuşmuyor');
    const homeOK=!!old&&home===render(template,old,dates),archiveOK=!!old&&saved===render(template,old,dates,true);
    return {day,sha,tree,dates,old,template,data,archive,homeOK,archiveOK,json,saved,home};
  }
  const info=s=>({date:s.day,sha:s.sha,latest:s.dates[0],home:s.homeOK,archive:s.archiveOK,
    counts:s.old?Object.values(s.old.news).map(a=>a.length):[],watch:s.old?.watch.length??0,quotes:Object.keys(s.old?.prices||{}),...marketStatus(s.old||{date:s.day,prices:{}})});
  async function write(input){
    for(let i=0;i<3;i++){
      const s=await snapshot();
      if(s.day!==input.date||s.dates[0]>s.day)throw Error('Tarih değişti, tekrar kontrol et');
      if(!s.archiveOK&&s.saved)throw Error('Mevcut arşivde beklenmeyen değişiklik var');
      if(!s.homeOK&&s.home&&s.home.includes('RADAR | '+new Date(s.day+'T12:00Z').toLocaleDateString('tr-TR',{year:'numeric',month:'long',day:'numeric',timeZone:'Europe/Istanbul'})))throw Error('Ana sayfada bağımsız değişiklik var');
      const {issue,ignored}=prepare(input,s.day,Date.now(),s.old);
      const json=JSON.stringify(issue,null,2)+'\n',home=render(s.template,issue,s.dates),saved=render(s.template,issue,s.dates,true);
      if(s.json===json&&s.homeOK&&s.archiveOK)return {...info(s),changed:false,ignored};
      const changes=[[s.data,json],['index.html',home],[s.archive,saved]];
      const tree_elements=changes.map(([path,content])=>({path,mode:'100644',type:'blob',content}));
      const tree=await gh('create_tree',{repository_full_name:repo,base_tree_sha:s.tree,tree_elements});
      const commit=await gh('create_commit',{repository_full_name:repo,tree_sha:tree.sha,parent_sha:s.sha,message:`RADAR ${s.day} · ${s.old?'Doğrulanan bilgileri tamamla':'Günlük haberleri ve arşivi birlikte yayımla'}`});
      if(today()!==s.day)throw Error('Gün değişti, önceki tarih yayımlanmadı');
      // Only a fast-forward with an unchanged expected head can make these files visible.
      try{
        await gh('update_ref',{repository_full_name:repo,branch_name:ref,sha:commit.sha,expected_sha:s.sha,force:false},1);
      } catch(e){
        const after=(await rest('git/ref/heads/main')).object.sha;
        if(after!==commit.sha){
          if(i===2||/permission denied|40[13]/i.test(String(e)))throw e;
          await wait(1000*(i+1));continue;
        }
      }
      const checked=await snapshot(s.day);
      if(checked.sha!==commit.sha && i<2)continue;
      if(!checked.homeOK||!checked.archiveOK||checked.json!==json)throw Error('Kaydedilen içerik teyit edilemedi');
      return {...info(checked),changed:true,ignored};
    }
    throw Error('Eşzamanlı değişiklikler var, yeniden oku');
  }
  async function deploy(sha,seconds=110){
    const until=Date.now()+seconds*1000;
    let retry=false, result={sha,status:'waiting',ok:false};
    do{
      const res=await gh('fetch_commit_workflow_runs',{repo_full_name:repo,commit_sha:sha,event:'dynamic'});
      const run=res.workflow_runs.filter(x=>x.name==='pages build and deployment').sort((a,b)=>b.id-a.id)[0];
      if(run){
        result={sha,run:run.id,status:run.conclusion||run.status,ok:false};
        if(run.conclusion==='success'){
          const jobs=(await gh('fetch_workflow_run_jobs',{repo_full_name:repo,run_id:run.id})).jobs;
          result.ok=jobs.some(x=>x.name==='deploy'&&x.conclusion==='success') && (await rest('git/ref/heads/main')).object.sha===sha;
          return result;
        }
        if(run.conclusion==='failure'&&!retry&&seconds>0){
          if((await rest('git/ref/heads/main')).object.sha!==sha)return result;
          retry=true;
          await gh('rerun_failed_workflow_run_jobs',{repo_full_name:repo,run_id:run.id},1);
        }
      }
      if(Date.now()>=until)break;
      await wait(5000);
    }while(Date.now()<=until);
    return result;
  }
  return {today,prepare,render,marketStatus,inspect:async()=>info(await snapshot()),write,deploy};
}
return api(tools);
})
