"""New operations flows against a disposable local database; never production.
Covers: edit with history, no-answer, cancel, ship/deliver via TAWSSIL with 33 DH fee,
bank settlement, returns back to finished stock, Shopify webhook HMAC, Access mode."""
import base64,glob,hashlib,hmac,json,os,pathlib,signal,sqlite3,subprocess,tempfile,time,urllib.error,urllib.request
ROOT=pathlib.Path(__file__).resolve().parents[1]
PORT=8791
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
with tempfile.TemporaryDirectory(prefix='covershell-ops-') as tmp:
 for f in sorted(glob.glob(str(ROOT/'drizzle/*.sql'))):
  subprocess.run(cmd+['d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to',tmp,'--file',f],cwd=ROOT,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 dbfile=next(p for p in pathlib.Path(tmp).rglob('*.sqlite') if 'd1' in str(p) and p.name!='metadata.sqlite')
 db=sqlite3.connect(dbfile)
 assert [r[0] for r in db.execute("SELECT name FROM couriers WHERE kind='company'")]==['TAWSSIL']
 worker=start(tmp,['--var','SHOPIFY_WEBHOOK_SECRET:'+SECRET])
 try:
  def state():return ok('/api/workflow?light=1&orders=1')
  def flow(oid):return next(f for f in state()['flows'] if f['orderId']==oid)
  def order(oid):return next(o for o in state()['orders'] if o['id']==oid)
  def act(oid,action,email=SAAD,**v):
   return ok('/api/workflow',dict(orderId=oid,action=action,revision=flow(oid)['revision'],**v),email)
  def fail(oid,action,**v):
   return bad('/api/workflow',dict(orderId=oid,action=action,revision=flow(oid)['revision'],**v))
  def new(customer,city='Casablanca',amount=199,**extra):
   ok('/api/data',dict(kind='orders',customer=customer,phone='0612345678',city=city,deliveryAddress='Rue 1, '+city,collection=' personnalisée ',design='Photo perso',model='13 pro',type='3D',amount=amount,channel='WhatsApp',**extra))
   return next(o for o in state()['orders'] if o['customer']==customer)['id']
  # stock: blanks so production can validate
  for m in ['iPhone 13 Pro','iPhone 15 Pro','iPhone 14']:
   ok('/api/data',dict(kind='inventory',item='Pochette vierge '+m+' 3D',blankType='3D',category='Pochettes vides',quantity=20,minimum=1))

  # 1. Creation normalises labels and stores city
  a=new('Client Rabat','Rabat',249)
  o=order(a);assert o['city']=='Rabat' and o['collection']=='Personnalisée' and o['model']=='iPhone 13 Pro',o

  # 2. No answer, then edit products during confirmation (WhatsApp change request)
  act(a,'simpleNoAnswer');assert flow(a)['attempts']==1
  act(a,'simpleEdit',email=AYMAN,customer='Client Rabat',phone='0612345678',deliveryAddress='Av. Mohammed V, Rabat',city='Rabat',amount=279,comment='Changement modèle',
      lines=[{'title':'Red Horizon','collection':'Sunset','model':'iphone 15 pro','type':'3D','quantity':1},{'title':'Photo perso','collection':'Personnalisée','model':'iPhone 14','type':'3D','quantity':1}])
  f=flow(a);o=order(a)
  assert [l['model'] for l in f['lines']]==['iPhone 15 Pro','iPhone 14'] and o['amount']==279 and o['design']=='Red Horizon',(f,o)
  hist=ok(f'/api/workflow?order={a}')['events'];edit=next(e for e in hist if e['action']=='simpleEdit')
  d=json.loads(edit['detail']);assert edit['actor']=='Ayman' and d['before']['amount']==249 and d['after']['amount']==279 and 'lines' in d['after'],d
  assert 'Aucune modification' in fail(a,'simpleEdit',customer='Client Rabat',phone='0612345678',deliveryAddress='Av. Mohammed V, Rabat',city='Rabat',amount=279,comment='Changement modèle')

  # 3. Confirm → produce (stock decremented) → products locked, contact still editable
  act(a,'simpleConfirm');act(a,'simpleProduce',checked=True);assert flow(a)['stage']=='À livrer'
  assert db.execute("SELECT quantity FROM inventory WHERE item LIKE '%15 Pro%'").fetchone()[0]==19
  assert 'déjà fabriqués' in fail(a,'simpleEdit',customer='X',phone='0612345678',deliveryAddress='Rabat',city='Rabat',amount=279,lines=[{'title':'Autre','collection':'X','model':'iPhone 14','type':'3D','quantity':1}])
  act(a,'simpleEdit',customer='Client Rabat',phone='0611111111',deliveryAddress='Av. Mohammed V, Rabat',city='Rabat',amount=279,lines=[{'title':'Red Horizon','collection':'Sunset','model':'iPhone 15 Pro','type':'3D','quantity':1},{'title':'Photo perso','collection':'Personnalisée','model':'iPhone 14','type':'3D','quantity':1}])
  assert order(a)['phone']=='0611111111'
  # 3b. Products editable at every step (design, collection, model, quantity)
  q=lambda m:db.execute("SELECT quantity FROM inventory WHERE item=?",('Pochette vierge '+m+' 3D',)).fetchone()[0]
  x=new('Client modif');act(x,'simpleConfirm');act(x,'simpleProduce',checked=True)
  b14=q('iPhone 14');b13=q('iPhone 13 Pro')
  base=dict(customer='Client modif',phone='0612345678',deliveryAddress='Rue 1, Casablanca',city='Casablanca',subtotal=199,shippingFee=0)
  act(x,'simpleEdit',**base,lines=[{'title':'Photo perso','collection':'Personnalisée','model':'iPhone 14','type':'3D','quantity':1}])
  assert flow(x)['lines'][0]['model']=='iPhone 14' and q('iPhone 14')==b14-1 and q('iPhone 13 Pro')==b13,'remake consumes new model blank'
  act(x,'simpleEdit',**base,remake=False,lines=[{'title':'Wanted','collection':'One Piece','model':'iPhone 14','type':'3D','quantity':2}])
  assert flow(x)['lines'][0]['quantity']==2 and flow(x)['lines'][0]['title']=='Wanted' and q('iPhone 14')==b14-1,'correction only'
  act(x,'simpleShip',courier='Ayman')
  act(x,'simpleEdit',**base,lines=[{'title':'Wanted','collection':'One Piece','model':'iPhone 14','type':'3D','quantity':3}])
  assert q('iPhone 14')==b14-2,'in delivery: +1 quantity consumes 1 blank'
  act(x,'simpleDeliver',result='returned',reason='Refusé');amt=order(x)['amount']
  act(x,'simpleEdit',**dict(base,subtotal=999),lines=[{'title':'Wanted (Luffy)','collection':'One Piece','model':'iPhone 15 Pro','type':'3D','quantity':1}])
  f=flow(x);assert f['stage']=='Retour en cours' and f['lines'][0]['model']=='iPhone 15 Pro' and order(x)['amount']==999 and q('iPhone 14')==b14-2,f

  # 4. Ship with TAWSSIL → in delivery → delivered: 33 DH fee, net owed 246
  act(a,'simpleShip',courier='TAWSSIL',tracking='TW-1');f=flow(a);assert f['stage']=='Expédiée' and f['tracking']=='TW-1'
  assert order(a)['status']=='En livraison'
  act(a,'simpleDeliver',email=AYMAN,result='delivered');f=flow(a)
  assert f['stage']=='Espèces à remettre' and f['cashCollected']==279 and f['deliveryFee']==33,f
  fin=ok('/api/data')['finance'];assert fin['pendingCollection']==246 and {'courier':'TAWSSIL','amount':246} in fin['courierBalances'],fin

  # 5. Second TAWSSIL order, then one bank transfer settles both (with gap → note required)
  b=new('Client Fes','Fès',199);act(b,'simpleEdit',customer='Client Fes',phone='0612345678',deliveryAddress='Fès',city='Fès',amount=199,lines=[{'title':'Photo perso','collection':'Personnalisée','model':'iPhone 13 Pro','type':'3D','quantity':1}])
  for x,v in [('simpleConfirm',{}),('simpleProduce',{'checked':True}),('simpleShip',{'courier':'TAWSSIL'}),('simpleDeliver',{'result':'delivered'})]:act(b,x,**v)
  items=[dict(orderId=i,revision=flow(i)['revision'],received=r) for i,r in [(a,246),(b,160)]]
  assert 'Motif' in bad('/api/workflow',dict(action='settle',courier='TAWSSIL',items=items))
  assert flow(a)['stage']=='Espèces à remettre'  # nothing applied on failure
  ok('/api/workflow',dict(action='settle',courier='TAWSSIL',items=items,reference='VIR 28/11',note='Écart à réclamer'),AYMAN)
  assert flow(a)['stage']==flow(b)['stage']=='Clôturée'
  s=ok('/api/workflow?settlements=1')['settlements'][0]
  assert s['amount']==406 and s['expected']==412 and s['fees']==66 and s['order_count']==2 and s['reference']=='VIR 28/11',s
  dd=ok('/api/data');fin=dd['finance']
  # TAWSSIL fees become automatic charges once collected; transfer counted gross → balance unchanged
  assert fin['cashReceived']==472 and fin['autoCharges']==66 and fin['pendingCollection']==6 and fin['deliveryFees']==66,fin
  assert fin['indicativeBalance']==fin['openingBalance']+406-sum(e['amount'] for e in dd['expenses']),fin
  assert sorted(e['amount'] for e in dd['autoExpenses'])==[33,33] and all(e['label'].startswith('Frais TAWSSIL') for e in dd['autoExpenses']),dd['autoExpenses']
  assert bad('/api/workflow',dict(action='settle',courier='TAWSSIL',items=[dict(orderId=a,revision=flow(a)['revision'],received=1)]))

  # 6. Internal courier: not delivered (stays), then returned → back to finished stock
  c=new('Client Casa',amount=150)
  act(c,'simpleConfirm');act(c,'simpleProduce',checked=True);act(c,'simpleShip',courier='Ayman')
  act(c,'simpleDeliver',result='notDelivered',reason='Absent');f=flow(c);assert f['stage']=='Expédiée' and f['attempts']==1
  act(c,'simpleDeliver',result='returned',reason='Refusée');assert flow(c)['stage']=='Retour en cours' and order(c)['status']=='En retour'
  act(c,'simpleReturn',resalable=True,location='Étagère A');assert flow(c)['stage']=='Retour clôturé'
  assert db.execute("SELECT COUNT(*) FROM finished_units WHERE origin_order_id=? AND state='available' AND location='Étagère A'",(c,)).fetchone()[0]==1

  # 7. Cancel before production; cancel after production returns units to stock
  d_=new('Client annule');assert 'Motif' in fail(d_,'simpleCancel')
  act(d_,'simpleCancel',reason='Client a changé d’avis');assert flow(d_)['stage']=='Annulée' and order(d_)['status']=='Annulée'
  e=new('Client annule 2');act(e,'simpleConfirm');act(e,'simpleProduce',checked=True);act(e,'simpleCancel',reason='Doublon',location='Atelier')
  # e reused the pochette returned by c (finished stock first); cancelling puts it back.
  assert flow(e)['reused']==1
  assert db.execute("SELECT COUNT(*) FROM finished_units WHERE state='available' AND location='Atelier' AND order_id IS NULL").fetchone()[0]==1

  # 8. Direct delivery from "ready" still works for internal drivers (old one-step path)
  g=new('Client direct');act(g,'simpleConfirm');act(g,'simpleProduce',checked=True)
  act(g,'simpleDeliver',courier='Wael',result='delivered');f=flow(g);assert f['stage']=='Espèces à remettre' and f['deliveryFee']==0
  act(g,'cash',email=WAEL,cash=199);assert flow(g)['stage']=='Clôturée'

  # 8b. Add a product to an order already in delivery
  ok('/api/data',dict(kind='inventory',item='Pochette vierge iPhone 14 2D',blankType='2D',category='Pochettes vides',quantity=5,minimum=1))
  h=new('Client ajout',amount=150);act(h,'simpleConfirm');act(h,'simpleProduce',checked=True);act(h,'simpleShip',courier='Ayman')
  before=db.execute("SELECT quantity FROM inventory WHERE item='Pochette vierge iPhone 14 2D'").fetchone()[0]
  act(h,'addProduct',title='Blue Wave',collection='Ocean',model='iphone 14',quantity=1,unitPrice=129)
  f=flow(h);o=order(h)
  assert len(f['lines'])==2 and f['lines'][1]['model']=='iPhone 14' and f['stage']=='Expédiée',f
  assert o['amount']==279 and o['subtotal']==279,o
  assert db.execute("SELECT quantity FROM inventory WHERE item='Pochette vierge iPhone 14 2D'").fetchone()[0]==before-1
  act(h,'setTracking',tracking='TW-999');assert flow(h)['tracking']=='TW-999'
  o=order(h);act(h,'simpleEdit',customer=o['customer'],phone=o.get('phone') or '0612345678',deliveryAddress=(o.get('deliveryAddress') or o.get('delivery_address') or 'Rue 1, Casablanca'),city=o.get('city') or '',comment='',subtotal=279,shippingFee=0,tracking='TW-998')
  assert flow(h)['tracking']=='TW-998',flow(h)
  act(h,'simpleDeliver',result='delivered');assert flow(h)['cashCollected']==279
  act(h,'setTracking',tracking='TW-1000');assert flow(h)['tracking']=='TW-1000' and flow(h)['stage']=='Espèces à remettre'
  assert 'Aucune' in fail(h,'setTracking',tracking='TW-1000')
  # and before production: no stock used yet
  k=new('Client ajout 2');act(k,'addProduct',title='Red',model='iPhone 13 Pro',quantity=2,unitPrice=100)
  assert order(k)['amount']==399 and flow(k)['lines'][1]['make']==2
  assert 'obligatoire' in fail(k,'addProduct',title='X',model='',quantity=1,unitPrice=10)

  # 8c. Fix the courier of a delivered order (Saad -> TAWSSIL, client paid full amount)
  y=new('Client livreur',city='Kénitra',amount=169);act(y,'simpleConfirm');act(y,'simpleProduce',checked=True);act(y,'simpleShip',courier='Saad')
  act(y,'simpleDeliver',result='delivered',cash=136,reason='frais déduits')
  act(y,'setCourier',courier='TAWSSIL',cash=169)
  f=flow(y);assert f['courier']=='TAWSSIL' and f['cashCollected']==169 and f['deliveryFee']==33,f
  d=json.loads(next(e for e in ok(f'/api/workflow?order={y}')['events'] if e['action']=='setCourier')['detail'])
  assert d['before']['courier']=='Saad' and d['after']['deliveryFee']==33,d
  assert 'Aucune' in fail(y,'setCourier',courier='TAWSSIL',cash=169)
  act(y,'setCourier',courier='Saad',cash=169);assert flow(y)['deliveryFee']==0
  # 8d. Add a product to a delivered order, then to a closed one
  ok('/api/data',dict(kind='inventory',item='Pochette vierge iPhone 13 Pro 2D',blankType='2D',category='Pochettes vides',quantity=5,minimum=1))
  q2=lambda:db.execute("SELECT quantity FROM inventory WHERE item='Pochette vierge iPhone 13 Pro 2D'").fetchone()[0]
  act(y,'addProduct',title='Blue Wave',model='iPhone 13 Pro',quantity=1,unitPrice=100)
  f=flow(y);assert q2()==4 and f['cashCollected']==269 and order(y)['amount']==269 and len(f['lines'])==2,f
  b=q2();act(y,'cash',cash=269);assert flow(y)['stage']=='Clôturée'
  fin0=ok('/api/data')['finance']
  act(y,'addProduct',title='Red',model='iPhone 13 Pro',quantity=1,unitPrice=50,paid=50,consume=False)
  f=flow(y);fin1=ok('/api/data')['finance']
  assert f['cashCollected']==319 and f['cashReceived']==319 and q2()==b and fin1['pendingCollection']==fin0['pendingCollection'] and fin1['cashReceived']==fin0['cashReceived']+50,(f,fin0,fin1)
  # 8e. Change the price of a closed order (cash adjusted, or not)
  o=order(y);base=dict(customer=o['customer'],phone='0612345678',deliveryAddress='Rue 1, Kénitra',city='Kénitra',comment='')
  act(y,'simpleEdit',**base,subtotal=300,shippingFee=0)
  f=flow(y);assert order(y)['amount']==300 and f['cashCollected']==300 and f['cashReceived']==300,f
  act(y,'simpleEdit',**base,subtotal=310,shippingFee=0,adjustCash=False)
  f=flow(y);assert order(y)['amount']==310 and f['cashReceived']==300,f
  # 8f. Courier fix on a closed order: received stays, nothing pending
  g2=new('Client clos');act(g2,'simpleConfirm');act(g2,'simpleProduce',checked=True);act(g2,'simpleDeliver',courier='Wael',result='delivered',cash=166,reason='net')
  act(g2,'cash',email=WAEL,cash=166);assert flow(g2)['stage']=='Clôturée'
  p0=ok('/api/data')['finance']['pendingCollection']
  act(g2,'setCourier',courier='TAWSSIL',cash=199)
  f=flow(g2);assert f['courier']=='TAWSSIL' and f['cashCollected']==199 and f['deliveryFee']==33 and f['cashReceived']==166,f
  assert ok('/api/data')['finance']['pendingCollection']==p0
  # 8g. Closed by mistake: back to "to collect" with the courier
  act(g,'simpleUncash');f=flow(g);assert f['stage']=='Espèces à remettre' and 'cashReceived' not in f and f['cashCollected']==199,f
  assert {'courier':'Wael','amount':199} in ok('/api/data')['finance']['courierBalances']
  act(g,'cash',email=WAEL,cash=199);assert flow(g)['stage']=='Clôturée'
  # 8h. Automatic TAWSSIL charge: edit amount, then delete (balance unchanged)
  d0=ok('/api/data');bal=d0['finance']['indicativeBalance'];aid=g2
  assert any(e['orderId']==aid for e in d0['autoExpenses'])
  act(aid,'feeCharge',amount=35);d1=ok('/api/data')
  assert next(e for e in d1['autoExpenses'] if e['orderId']==aid)['amount']==35 and d1['finance']['indicativeBalance']==bal
  act(aid,'feeCharge',hidden=True);d2=ok('/api/data')
  assert not any(e['orderId']==aid for e in d2['autoExpenses']) and d2['finance']['indicativeBalance']==bal and flow(aid)['deliveryFee']==35
  code,_=req('/api/workflow',dict(orderId=aid,action='feeCharge',revision=flow(aid)['revision'],amount=33),AYMAN);assert code==400
  # 9. Courier management and permissions
  ok('/api/workflow',dict(action='courier',name='Amana',kind='company',zone='hors-casablanca',feePerDelivered=30,feePerReturn=10))
  assert any(x['name']=='Amana' and x['fee_per_delivered']==30 for x in state()['couriers'])
  assert req('/api/workflow',dict(action='courier',name='Pirate'),'stranger@example.com')[0]==403

  # 10. Shopify webhook: HMAC required, idempotent, city captured
  payload=json.dumps({'id':555001,'name':'#1100','currency':'MAD','total_price':'199.00','subtotal_price':'199.00','total_shipping_price_set':{'shop_money':{'amount':'0.00'}},'shipping_lines':[{'title':'Livraison à Casablanca','price':'0.00'}],'created_at':'2026-11-28T10:00:00+01:00','line_items':[{'title':'Coque iPhone 15 Pro 3D','variant_title':'iPhone 15 Pro / 3D','quantity':1}],'shipping_address':{'first_name':'Sara','last_name':'B','address1':'Bd Zerktouni','city':'Marrakech','phone':'0600000000'}}).encode()
  sig=base64.b64encode(hmac.new(SECRET.encode(),payload,hashlib.sha256).digest()).decode()
  assert req('/api/shopify/webhook',raw=payload,email=None,headers={'x-shopify-hmac-sha256':'bad','x-shopify-topic':'orders/create'})[0]==401
  for _ in range(2):
   code,body=req('/api/shopify/webhook',raw=payload,email=None,headers={'x-shopify-hmac-sha256':sig,'x-shopify-topic':'orders/create'});assert code==200,body
  shop=[o for o in state()['orders'] if o['shopifyOrderName']=='#1100'];assert len(shop)==1 and shop[0]['city']=='Marrakech' and shop[0]['model']=='iPhone 15 Pro',shop
  assert shop[0]['subtotal']==199 and shop[0]['shippingFee']==0 and shop[0]['shippingTitle']=='Livraison à Casablanca',shop
  # Marrakech client chose free Casablanca delivery: add 20 DH
  sid=shop[0]['id'];act(sid,'setShipping',shippingFee=20)
  o=order(sid);assert o['amount']==219 and o['subtotal']==199 and o['shippingFee']==20,o
  # manual order with product price + delivery
  ok('/api/data',dict(kind='orders',customer='Prix test',phone='0611111111',city='Fès',deliveryAddress='Fès',collection='c',design='d',model='iPhone 13',subtotal=129,shippingFee=20,channel='WhatsApp'))
  o=next(x for x in state()['orders'] if x['customer']=='Prix test');assert o['amount']==149 and o['subtotal']==129 and o['shippingFee']==20,o
  # 12. Other income (machine sale): counted in balance when dated today/past; future = planned
  import datetime
  t=datetime.date.today().isoformat();fut=(datetime.date.today()+datetime.timedelta(days=30)).isoformat()
  b0=ok('/api/data')['finance']['indicativeBalance']
  ok('/api/incomes',dict(action='create',operationDate=t,label='Vente machine',category='Vente de matériel',amount=1500),AYMAN)
  ok('/api/incomes',dict(action='create',operationDate=fut,label='Client B2B',category='Prestation / service',amount=800))
  fin=ok('/api/data')['finance'];assert fin['indicativeBalance']==b0+1500 and fin['otherIncome']==1500 and fin['plannedIncome']==800,fin
  inc=ok('/api/incomes')['incomes'];m=next(i for i in inc if i['label']=='Vente machine');assert m['createdBy']=='Ayman',m
  assert req('/api/incomes',dict(action='delete',id=m['id'],revision=m['revision']),AYMAN)[0]==403
  ok('/api/incomes',dict(action='update',id=m['id'],revision=m['revision'],operationDate=t,label='Vente machine',category='Vente de matériel',amount=1400),WAEL)
  assert ok('/api/data')['finance']['indicativeBalance']==b0+1400
  assert req('/api/incomes',dict(action='update',id=m['id'],revision=m['revision'],operationDate=t,label='X',category='Autre',amount=1))[0]==409
  assert req('/api/incomes',dict(action='create',operationDate=t,label='',category='Autre',amount=5))[0]==400
  m=next(i for i in ok('/api/incomes')['incomes'] if i['label']=='Vente machine')
  ok('/api/incomes',dict(action='delete',id=m['id'],revision=m['revision']))
  assert ok('/api/data')['finance']['indicativeBalance']==b0
  # 13. Finished stock with a free name and collection (renamed / new design)
  ok('/api/workflow',dict(action='seedUnit',productName='  Bella   Gatta (v2) ',collectionName='Cats',model='iPhone 15 Pro',type='2D',quantity=2,location='Bac Z'))
  r=db.execute("SELECT product_name,collection_name,artwork_ref,COUNT(*) FROM finished_units WHERE location='Bac Z'").fetchone()
  assert r[0]=='Bella Gatta (v2)' and r[1]=='Cats' and r[3]==2,r
  ok('/api/workflow',dict(action='seedUnit',productName='Nouveau design',collectionName='',model='iPhone 14',type='2D',quantity=1,location='Bac Y'))
  assert db.execute("SELECT collection_name FROM finished_units WHERE location='Bac Y'").fetchone()[0]=='Hors collection'
  assert req('/api/workflow',dict(action='seedUnit',productName='',model='iPhone 14',type='2D',quantity=1,location='Bac Y'))[0]==400
  print('PASS part 1: edit+history, no-answer, cancel, TAWSSIL fee + bank settlement, returns to stock, couriers, Shopify webhook')
 finally:
  stop(worker)

 # 11. Cloudflare Access mode: forged identity headers are rejected
 worker=start(tmp,['--var','CF_ACCESS_TEAM_DOMAIN:example.cloudflareaccess.com','--var','CF_ACCESS_AUD:test-aud'])
 try:
  code,_b=req('/api/workflow?light=1',email=SAAD);assert code==401,code
  code,_b=req('/api/data',email=SAAD);assert code==401,code
  code,_b=req('/',email=None);assert code==401,code
  print('PASS part 2: Access mode rejects forged identity headers')
 finally:
  stop(worker)
 db.close()
