"""Simplified tracking against a disposable local database; never production."""
import glob,json,pathlib,subprocess,tempfile,time,urllib.request,urllib.error,sqlite3,os,signal
ROOT=pathlib.Path(__file__).resolve().parents[1]
BASE='http://127.0.0.1:8790'
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def req(path,data=None,email='sahennane@gmail.com'):
 r=urllib.request.Request(BASE+path,data=json.dumps(data).encode() if data is not None else None,headers={'Content-Type':'application/json','oai-authenticated-user-email':email})
 try:
  with opener.open(r,timeout=20) as out:return out.status,json.load(out)
 except urllib.error.HTTPError as e:
  raw=e.read().decode()
  try:return e.code,json.loads(raw)
  except ValueError:raise AssertionError((e.code,raw[:200]))
def ok(path,data=None,email='sahennane@gmail.com'):
 code,body=req(path,data,email);assert code==200,(code,body);return body
with tempfile.TemporaryDirectory(prefix='covershell-simple-') as tmp:
 cmd=['node','--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js']
 for file in sorted(glob.glob(str(ROOT/'drizzle/*.sql'))):
  subprocess.run(cmd+['d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to',tmp,'--file',file],cwd=ROOT,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 dbfile=next(p for p in pathlib.Path(tmp).rglob('*.sqlite') if 'd1' in str(p) and p.name!='metadata.sqlite')
 connection=sqlite3.connect(dbfile)
 connection.execute("INSERT INTO orders(id,manual_reference,customer,collection,design,model,type,amount,status,created_at) VALUES(90,'VD-0090','Historic','Old','Old','iPhone 13','2D',863,'En livraison','2026-01-01')")
 oldpayload=json.dumps({'stage':'En livraison','channel':'Vente directe','lines':[],'courier':'Ayman'})
 connection.execute('INSERT INTO workflow_orders VALUES(90,7,?)',(oldpayload,));connection.commit()
 historic=connection.execute('SELECT * FROM orders WHERE id=90').fetchone()
 with open(pathlib.Path(tmp)/'worker.log','w') as log:
  worker=subprocess.Popen(cmd+['dev','--config','dist/server/wrangler.json','--local','--persist-to',tmp,'--ip','127.0.0.1','--port','8790','--inspector-port','0'],cwd=ROOT,stdout=log,stderr=log,start_new_session=True)
  try:
   for _ in range(150):
    try:
     if req('/api/workflow')[0]==200:break
    except (OSError,urllib.error.URLError):pass
    time.sleep(.1)
   else:raise AssertionError('Worker startup failed')
   def state():return ok('/api/workflow')
   def flow(oid):return next(f for f in state()['flows'] if f['orderId']==oid)
   def act(oid,action,email='sahennane@gmail.com',**values):
    f=flow(oid);return ok('/api/workflow',dict(orderId=oid,action=action,revision=f['revision'],**values),email)
   for email,name in [('sahennane@gmail.com','Saad'),('ayman.amezgar@gmail.com','Ayman'),('tazzitwael@gmail.com','Wael')]:assert ok('/api/workflow',email=email)['operator']==name
   assert req('/api/workflow',dict(action='simpleConfirm',orderId=90,revision=7,actor='Saad'),'unknown@example.com')[0]==403
   assert req('/api/workflow',dict(action='simpleConfirm',orderId=90,revision=7))[0]==409
   assert connection.execute('SELECT * FROM orders WHERE id=90').fetchone()==historic
   assert connection.execute('SELECT revision,payload FROM workflow_orders WHERE order_id=90').fetchone()==(7,oldpayload)
   ok('/api/data',dict(kind='inventory',item='Pochette vierge iPhone 13 Pro 2D',blankType='2D',category='Pochettes vides',quantity=10,minimum=1))
   ok('/api/data',dict(kind='orders',customer='LOCAL ONLY',phone='0612345678',deliveryAddress='Test address',collection='Test',design='Test design',model='iPhone 13 Pro',type='2D',amount=179,channel='WhatsApp'))
   order=next(o for o in ok('/api/data')['orders'] if o['customer']=='LOCAL ONLY');oid=order['id'];assert order['trackingVersion']==2
   assert flow(oid)['stage']=='À confirmer'
   act(oid,'simpleConfirm',email='ayman.amezgar@gmail.com',actor='Kaoutar');assert flow(oid)['stage']=='En production'
   assert state()['events'][0]['actor']=='Ayman'
   f=flow(oid);assert req('/api/workflow',dict(action='simpleProduce',orderId=oid,revision=f['revision'],checked=False))[0]==400
   act(oid,'simpleProduce',email='tazzitwael@gmail.com',checked=True);assert flow(oid)['stage']=='À livrer'
   assert ok('/api/data')['inventory'][0]['quantity']==9
   assert req('/api/workflow',dict(action='simpleProduce',orderId=oid,revision=f['revision'],checked=True))[0]==400
   assert ok('/api/data')['inventory'][0]['quantity']==9
   act(oid,'simpleDeliver',courier='Wael',result='notDelivered',reason='Absent');assert flow(oid)['stage']=='À livrer'
   act(oid,'simpleDeliver',email='ayman.amezgar@gmail.com',courier='Wael',result='delivered',cash=179);assert flow(oid)['stage']=='Espèces à remettre'
   assert ok('/api/data')['finance']['pendingCollection']==179
   act(oid,'cash',email='tazzitwael@gmail.com',cash=179);assert flow(oid)['stage']=='Clôturée'
   data=ok('/api/data');assert data['finance']['cashReceived']==179 and data['finance']['indicativeBalance']==208
   assert next(o for o in data['orders'] if o['id']==oid)['amount']==179
   assert connection.execute('SELECT * FROM orders WHERE id=90').fetchone()==historic
   assert connection.execute('SELECT revision,payload FROM workflow_orders WHERE order_id=90').fetchone()==(7,oldpayload)
   print('PASS: five stages, three authenticated operators, no forged actor, stock once, cash reconciliation, historical data preserved')
  finally:
   os.killpg(worker.pid,signal.SIGTERM);worker.wait(timeout=10);connection.close()
