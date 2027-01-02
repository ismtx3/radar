// Run offline with node radar/test.cjs. No network or credentials.
const fs=require('node:fs'),assert=require('node:assert/strict');
const load=f=>fs.readFileSync(__dirname+'/'+f,'utf8');
const radar=require('node:vm').runInNewContext(load('publish.js'),{setTimeout});
const template=load('template.html');
const client=radar({});
const day='2027-01-01', now=Date.parse(day+'T10:01:00+03:00');
const sample={date:day,news:{dunya:[day+'|Başlık|Bülten & <metin>','2026-12-31|Dün|Önceki akşam'],turkiye:[day+'|Başlık|Aynı olay']},watch:['Başlık','Başlık']};
sample.ports=[day+'T09:00',85,75,45,30,30,25,15,15];
const baseline=client.prepare(sample,day,now);
assert.equal(baseline.stories,2);
assert.equal(baseline.watch,1);
assert.throws(()=>client.prepare({date:day},day,now));
assert.throws(()=>client.prepare(sample,'2027-01-02',now));
const quote=(v,t=day+'T10:00:00')=>[v,t,'ok'];
const p=client.prepare({date:day,prices:{xau:quote(3000),xag:quote(30),gram:quote(99,'2026-12-31T23:59'),brent:[...quote(60),'WTI'],kg:quote(5,day+'T11:00'),lpg:[50,day+'T08:00','?']}},day,now,baseline.issue);
assert.equal(p.stories,2);
assert.equal(p.ignored.length,4);
let html=client.render(template,p.issue,['2026-12-31']);
assert(html.includes('width:85%'));
assert(html.includes('100,00 <small>kat'));
assert(html.includes('Bülten &amp; &lt;metin&gt;'));
assert(html.includes('reports/RADAR_2026-12-31.html'));
const late=client.prepare({date:day,prices:{xag:quote(31,day+'T10:01'),xau:quote(1,day+'T09:58')}},day,now,p.issue);
assert.equal(late.issue.prices.xau[0],3000);
assert(!client.render(template,late.issue,[]).includes(' <small>kat'));

const sat='2027-01-02', sun='2027-01-03', mon='2027-01-04';
const forDay=(d,extra={})=>({date:d,news:{dunya:[d+'|Güncel test|Bülten']},...extra});
const timeFor=d=>Date.parse(d+'T11:00:00+03:00');
for(const d of [sat,sun]){
  const x=client.prepare(forDay(d),d,timeFor(d)).issue;
  assert.equal(client.marketStatus(x).closed.join(','),'xau,xag,brent');
  assert.equal(client.marketStatus(x).missingPrices.length,9);
  const h=client.render(template,x,[]);
  assert.equal(h.split('Piyasa kapalı · Hafta sonu').length-1,4);
  assert.equal(h.split('Güncel veri doğrulanamadı').length-1,9);
  const y=client.prepare({date:d,prices:{gram:[100,d+'T10:00','ok'],benzin:[50,d+'T10:00','ok'],xau:[3000,d+'T01:00','ok']}},d,timeFor(d),x).issue;
  assert.equal(client.marketStatus(y).closed.join(','),'xag,brent');
  assert.equal(client.marketStatus(y).missingPrices.length,7);
  assert(client.render(template,y,[]).includes('3.000,00 <small>USD / ons'));
}
const weekday=client.prepare(forDay(mon),mon,timeFor(mon)).issue;
assert.equal(client.marketStatus(weekday).missingPrices.length,12);
assert.equal(client.marketStatus(weekday).closed.length,0);
const holiday=client.prepare({date:mon,closedMarkets:['brent','gram']},mon,timeFor(mon),weekday);
assert.equal(holiday.ignored.length,1);
assert.equal(client.marketStatus(holiday.issue).closed.join(','),'brent');
assert(client.render(template,holiday.issue,[]).includes('Piyasa kapalı · Piyasa tatili'));
assert.equal(client.prepare({date:mon},mon,timeFor(mon),holiday.issue).issue.closedMarkets.join(','),'brent');
const reopened=client.prepare({date:mon,prices:{brent:[80,mon+'T10:00','ok','UKOIL']}},mon,timeFor(mon),holiday.issue).issue;
assert.equal(client.marketStatus(reopened).closed.length,0);
assert.equal(reopened.closedMarkets,undefined);
assert.equal(client.marketStatus(client.prepare(forDay('2027-01-05'),'2027-01-05',timeFor('2027-01-05')).issue).closed.length,0);
console.log('PASS: weekends, per-market holidays, retail/fuel independent, same-day quote precedence and no carryover');

async function test(){
  let files={'radar/template.html':template,'index.html':'Eski yayın','reports/RADAR_2020-12-31.html':'Arşiv'}, staged,head=1,writes=0,refCalls=0,deployRetries=0;
  const mock=new Proxy({},{get:(_,method)=>async p=>{
    const op=method.replace('mcp__codex_apps__github_','');
    const result=o=>({structuredContent:o}),json=o=>result({content:JSON.stringify(o)});
    switch(op){
      case 'fetch':
        if(p.url.includes('branches/'))return json({commit:{sha:head,commit:{tree:{sha:head}}}});
        if(p.url.includes('git/ref/'))return json({object:{sha:head}});
        return json({tree:Object.keys(files).map(path=>({path}))});
      case 'fetch_file':return result({content:files[p.path]});
      case 'create_tree':
        assert.equal(p.base_tree_sha,head);
        assert.equal(p.tree_elements.length,3);
        staged=Object.fromEntries(p.tree_elements.map(x=>[x.path,x.content]));
        return result({sha:head+1});
      case 'create_commit':return result({sha:head+1});
      case 'update_ref':
        assert.equal(p.force,false);
        assert.equal(p.expected_sha,head);
        if(!refCalls++){files['concurrent.txt']='koru';head+=10;throw Error('conflict');}
        head=p.sha;writes++;Object.assign(files,staged);
        if(writes===1)throw Error('timeout after write');
        return result({success:true});
      case 'fetch_commit_workflow_runs':return result({workflow_runs:[{name:'pages build and deployment',id:1,conclusion:deployRetries?'success':'failure'}]});
      case 'rerun_failed_workflow_run_jobs':deployRetries++;return result({success:true});
      case 'fetch_workflow_run_jobs':return result({jobs:[{name:'deploy',conclusion:'success'}]});
      default:throw Error(op);
    }
  }});
  const c=radar(mock), date=c.today(), payload={date,news:{turkiye:date+'|Test|Günlük haber'}};
  const saved=await c.write(payload);
  assert(saved.archive&&saved.home);
  assert.equal(writes,1);
  assert.equal(files['concurrent.txt'],'koru');
  assert.equal((await c.write(payload)).changed,false);
  assert.equal(writes,1);
  delete files['index.html'];
  assert((await c.write({date})).home);
  delete files['reports/RADAR_'+date+'.html'];
  assert((await c.write({date})).archive);
  assert.equal(writes,3);
  files['index.html']+='manual';
  await assert.rejects(()=>c.write(payload));
  assert((await c.deploy(head,15)).ok);
  assert.equal(deployRetries,1);
  console.log('PASS: dates, fallback, duplicate handling, ratios, escaping, concurrent edits, timeout, replay, archive recovery and Pages retry');
}
test().catch(e=>{console.error(e);process.exitCode=1});
