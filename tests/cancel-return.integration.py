"""New operations flows against a disposable local database; never production.
Covers: edit with history, no-answer, cancel, ship/deliver via TAWSSIL with 33 DH fee,
bank settlement, returns back to finished stock, Shopify webhook HMAC, Access mode."""
import base64,glob,hashlib,hmac,json,os,pathlib,signal,sqlite3,subprocess,tempfile,time,urllib.error,urllib.request
ROOT=pathlib.Path(__file__).resolve().parents[1]
PORT=8793
BASE=f'http://127.0.0.1:{PORT}'
SECRET='test-webhook-secret-123456'
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
SAAD='sahennane@gmail.com';AYMAN='ayman.amezgar@gmail.com';WAEL='tazzitwael@gmail.com'
def req(path,data=None,email=SAAD,headers=None,raw=None):
 h={'Content-Type':'application/json'}
 if email:h['oai-authenticated-user-email']=email
 h.update(headers or {})
 body=raw if raw is not None else (json.dumps(data).encode() if data is not None else None)
 r=urllib.request.Request(BASE+path,data=body,headers=h)
 try:
  with opener.open(r,timeout=30) as out:
   t=out.read().decode();return out.status,(json.loads(t) if t.strip().startswith(('{','[')) else t)
 except urllib.error.HTTPError as e:
  t=e.read().decode()
  try:return e.code,json.loads(t)
  except ValueError:return e.code,t
def ok(path,data=None,email=SAAD):
 code,body=req(path,data,email);assert code==200,(path,data,code,body);return body
def bad(path,data,expect=400,email=SAAD):
 code,body=req(path,data,email);assert code==expect,(code,body);return body['error'] if isinstance(body,dict) else body
cmd=['node','--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js']
def start(tmp,extra=()):
 log=open(pathlib.Path(tmp)/'worker.log','a')
 w=subprocess.Popen(cmd+['dev','--config','dist/server/wrangler.json','--local','--persist-to',tmp,'--ip','127.0.0.1','--port',str(PORT),'--inspector-port','0',*extra],cwd=ROOT,stdout=log,stderr=log,start_new_session=True)
 for _ in range(300):
  try:
   c,_b=req('/api/workflow?light=1')
   if c in (200,401):return w
  except (OSError,urllib.error.URLError):pass
  time.sleep(.1)
 raise AssertionError('Worker startup failed: '+open(pathlib.Path(tmp)/'worker.log').read()[-2000:])
def stop(w):
 os.killpg(w.pid,signal.SIGTERM);w.wait(timeout=15)
with tempfile.TemporaryDirectory(prefix='covershell-c2r-') as tmp:
 for f in sorted(glob.glob(str(ROOT/'drizzle/*.sql'))):
  subprocess.run(cmd+['d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to',tmp,'--file',f],cwd=ROOT,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 dbfile=next(p for p in pathlib.Path(tmp).rglob('*.sqlite') if 'd1' in str(p) and p.name!='metadata.sqlite')
 db=sqlite3.connect(dbfile)
 worker=start(tmp,['--var','SHOPIFY_WEBHOOK_SECRET:'+SECRET])

 try:
  def state():return ok('/api/workflow?light=1&orders=1')
  def flow(oid):return next(f for f in state()['flows'] if f['orderId']==oid)
  def order(oid):return next(o for o in state()['orders'] if o['id']==oid)
  def act(oid,action,email=SAAD,**v):
   return ok('/api/workflow',dict(orderId=oid,action=action,revision=flow(oid)['revision'],**v),email)
  def fail(oid,action,email=SAAD,**v):
   return bad('/api/workflow',dict(orderId=oid,action=action,revision=flow(oid)['revision'],**v),email=email)
  def new(customer,city='Tanger',amount=349):
   ok('/api/data',dict(kind='orders',customer=customer,phone='0612345678',city=city,deliveryAddress='Rue 1, '+city,collection='The One Piece',design='Wanted (Luffy)',model='iPhone 13',type='3D',amount=amount,channel='WhatsApp'))
   return next(o for o in state()['orders'] if o['customer']==customer)['id']
  ok('/api/data',dict(kind='inventory',item='Pochette vierge iPhone 13 3D',blankType='3D',category='Pochettes vides',quantity=20,minimum=1))
  units=lambda oid:db.execute("SELECT state,location FROM finished_units WHERE origin_order_id=? OR order_id=?",(oid,oid)).fetchall()

  # A. Produced, cancelled (units restocked), corrected to a return, received as a loss
  a=new('Client Retour')
  act(a,'simpleConfirm');act(a,'simpleProduce',checked=True)
  act(a,'simpleCancel',reason='Annulée par erreur',location='Atelier')
  assert flow(a)['stage']=='Annulée' and units(a)==[('available','Atelier')],units(a)
  assert 'Seuls Saad et Wael' in fail(a,'cancelToReturn',email=AYMAN,courier='TAWSSIL',reason='Refusée')
  act(a,'cancelToReturn',courier='TAWSSIL',reason='Refusée à la livraison')
  f=flow(a);o=order(a)
  assert f['stage']=='Retour en cours' and f['courier']=='TAWSSIL' and f['stockRestoredOnCancel'] and f['returnedAt'] and not f.get('cancelledAt'),f
  assert o['status']!='Annulée',o
  assert 'nouvelle commande' in fail(a,'simpleReship',reason='Rappel')
  act(a,'simpleReturn',resalable=False)
  assert flow(a)['stage']=='Retour clôturé'
  assert units(a)==[('lost','Perte')],units(a)   # no duplicate unit
  ev=[e['action'] for e in ok(f'/api/workflow?order={a}')['events']];assert 'cancelToReturn' in ev,ev

  # B. Same, received in good condition: unit stays available, still only one
  b=new('Client Retour 2')
  act(b,'simpleConfirm');act(b,'simpleProduce',checked=True)
  act(b,'simpleCancel',reason='x',location='Atelier')
  act(b,'cancelToReturn',courier='TAWSSIL',reason='Refusée')
  act(b,'simpleReturn',resalable=True,location='Étagère B')
  assert units(b)==[('available','Étagère B')],units(b)

  # C. Cancelled before production: no stock involved
  c=new('Client Retour 3')
  act(c,'simpleCancel',reason='x')
  act(c,'cancelToReturn',courier='TAWSSIL',reason='Refusée')
  assert not flow(c).get('stockRestoredOnCancel')
  act(c,'simpleReturn',resalable=True,location='Atelier')
  assert flow(c)['stage']=='Retour clôturé' and units(c)==[]

  # D. Only a cancelled order can be corrected
  d=new('Client Actif')
  assert fail(d,'cancelToReturn',courier='TAWSSIL',reason='x')
  # E. Old order (previous platform, read-only) cancelled with no tracking sheet
  e=new('Client Ancien')
  db.execute("DELETE FROM workflow_orders WHERE order_id=?",(e,));db.execute("UPDATE orders SET tracking_version=1,status='Annulée' WHERE id=?",(e,));db.commit()
  assert bad('/api/workflow',dict(orderId=e,action='simpleConfirm',revision=0),expect=409)
  ok('/api/workflow',dict(orderId=e,action='cancelToReturn',revision=0,courier='TAWSSIL',reason='Refusée'))
  assert flow(e)['stage']=='Retour en cours' and flow(e)['simple'] and order(e)['trackingVersion']==2,(flow(e),order(e))
  act(e,'simpleReturn',resalable=True,location='Atelier');assert flow(e)['stage']=='Retour clôturé'
  print('PASS: cancelled → return correction (permissions, courier, stock not counted twice, reship blocked)')
 finally:
  stop(worker)
