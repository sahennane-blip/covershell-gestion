"""Focused contribution permissions, names, directions and financial isolation."""
import importlib.util,pathlib,tempfile,subprocess,glob,time,os,signal
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('workflow_test',ROOT/'tests/workflow.integration.py');t=importlib.util.module_from_spec(spec);spec.loader.exec_module(t)
wael={'oai-authenticated-user-email':'tazzitwael@gmail.com'};other={'oai-authenticated-user-email':'ayman.amezgar@gmail.com'};path='/api/associate-contributions'
with tempfile.TemporaryDirectory(prefix='covershell-apports-') as tmp:
 cmd=['node','--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js']
 for file in sorted(glob.glob(str(ROOT/'drizzle/*.sql'))):subprocess.run(cmd+['d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to',tmp,'--file',file],cwd=ROOT,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 with open(pathlib.Path(tmp)/'worker.log','w') as log:
  server=subprocess.Popen(cmd+['dev','--config','dist/server/wrangler.json','--local','--persist-to',tmp,'--ip','127.0.0.1','--port','8790','--inspector-port','0'],cwd=ROOT,stdout=log,stderr=log,start_new_session=True)
  try:
   for _ in range(100):
    try:
     if t.request(path)[0]==200:break
    except OSError:pass
    time.sleep(.15)
   before=t.ok('/api/data')['finance']
   payload=dict(action='create',label='Wael',operationDate='2026-11-04',category='Libellé libre choisi par Wael',direction='credit',amount=1000)
   assert t.request(path,payload,headers=other)[0]==403
   for bad in [dict(label='Autre'),dict(direction=''),dict(direction='autre')]:assert t.request(path,{**payload,**bad},headers=wael,restart_retries=2)[0]==400
   code,created=t.request(path,payload,headers=wael);assert code==200,(code,created)
   entry=next(e for e in t.request(path,headers=wael)[1]['entries'] if e['id']==created['id']);assert entry['direction']=='credit' and entry['label']=='Wael'
   assert t.ok('/api/data')['finance']==before
   for name in ['Saad','Ayman']:
    change={**payload,'action':'update','id':entry['id'],'createdAt':entry['createdAt'],'revision':entry['revision'],'label':name,'direction':'debit','category':'Une autre catégorie totalement libre','amount':50}
    code,result=t.request(path,change,headers=wael);assert code==200,(code,result)
    entry=next(e for e in t.request(path,headers=wael)[1]['entries'] if e['id']==entry['id']);assert entry['direction']=='debit' and entry['label']==name
    assert t.ok('/api/data')['finance']==before
   delete=dict(action='delete',id=entry['id'],createdAt=entry['createdAt'],revision=entry['revision'])
   assert t.request(path,delete,headers=wael)[0]==200
   assert not t.request(path,headers=wael)[1]['entries']
   assert t.ok('/api/data')['finance']==before
   print('PASS: noms Wael/Saad/Ayman, catégorie libre, Débit/Crédit, droits de Wael, suppression et indépendance financière.')
  except:
   time.sleep(.2);log.flush();print((pathlib.Path(tmp)/'worker.log').read_text()[-2500:]);raise
  finally:os.killpg(server.pid,signal.SIGTERM);server.wait(timeout=15)
