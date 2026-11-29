"""Focused catalogue and finished-stock test on disposable local D1."""
import importlib.util,pathlib,tempfile,subprocess,glob,time,os,signal,json,http.server,threading
from urllib.parse import urlparse,parse_qs
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('workflow_test',ROOT/'tests/workflow.integration.py');t=importlib.util.module_from_spec(spec);spec.loader.exec_module(t)
products=[dict(id=i,title='Produit '+str(i),published_at='2026-10-31') for i in range(1,252)]
collections=[dict(id=10,title='Collection A',handle='collection-a'),dict(id=20,title='Collection B',handle='collection-b')]
class Catalog(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  url=urlparse(self.path);page=int(parse_qs(url.query).get('page',['1'])[0]);key='collections' if url.path=='/collections.json' else 'products'
  data=collections if key=='collections' else products if url.path=='/products.json' else [products[0]]
  self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(json.dumps({key:data[(page-1)*250:page*250]}).encode())
 def log_message(self,*args):pass
mock=http.server.ThreadingHTTPServer(('127.0.0.1',8792),Catalog);threading.Thread(target=mock.serve_forever,daemon=True).start()
with tempfile.TemporaryDirectory(prefix='covershell-catalog-') as tmp:
 cmd=['node','--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js']
 for file in sorted(glob.glob(str(ROOT/'drizzle/*.sql'))):subprocess.run(cmd+['d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to',tmp,'--file',file],cwd=ROOT,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 with open(pathlib.Path(tmp)/'worker.log','w') as log:
  server=subprocess.Popen(cmd+['dev','--config','dist/server/wrangler.json','--local','--persist-to',tmp,'--ip','127.0.0.1','--port','8790','--inspector-port','0','--var','SHOPIFY_CATALOG_BASE_URL:http://127.0.0.1:8792'],cwd=ROOT,stdout=log,stderr=log,start_new_session=True)
  try:
   for _ in range(100):
    try:
     if t.request('/api/workflow')[0]==200:break
    except OSError:pass
    time.sleep(.15)
   catalog=t.ok('/api/store-catalog');assert len(catalog['products'])==251 and len(catalog['collections'])==2
   product=next(p for p in catalog['products'] if p['collectionIds']);collection=next(c for c in catalog['collections'] if c['id'] in product['collectionIds'])
   seed=dict(action='seedUnit',actor='Kaoutar',productId=product['id'],collectionId=collection['id'],model='iPhone 13 Pro',type='2D',quantity=2,location='LOCAL CATALOG TEST')
   assert t.request('/api/workflow',{**seed,'collectionId':'invalid'},restart_retries=2)[0]==400
   assert t.request('/api/workflow',{**seed,'productId':'invalid'},restart_retries=2)[0]==400
   t.ok('/api/workflow',seed)
   units=t.ok('/api/workflow')['units'];assert len(units)==2
   assert all(u['product_name']==product['title'] and u['collection_name']==collection['title'] for u in units)
   created=t.ok('/api/data',dict(kind='orders',customer='LOCAL TEST',deliveryAddress='LOCAL',collection=collection['title'],design=product['title'],model='iPhone 13 Pro',type='2D',amount=159))
   oid=created['id']
   def act(action,**values):
    flow=next(f for f in t.ok('/api/workflow')['flows'] if f['orderId']==oid)
    t.ok('/api/workflow',dict(action=action,actor='Kaoutar',orderId=oid,revision=flow['revision'],**values))
   act('confirm');act('choose',reserve=[1])
   state=t.ok('/api/workflow');flow=next(f for f in state['flows'] if f['orderId']==oid)
   assert flow['stage']=='À emballer' and flow['reused']==1 and flow['lines'][0]['make']==0
   assert sum(u['state']=='available' for u in state['units'])==1
   print('PASS: catalogue publié complet, collections vérifiées, stockage par nom et réutilisation sans fabrication. Aucun stock créé en production.')
  except:
   time.sleep(1);log.flush();text=(pathlib.Path(tmp)/'worker.log').read_text();print(text[text.find('Ready on'):][-9000:]);raise
  finally:
   os.killpg(server.pid,signal.SIGTERM);server.wait(timeout=15);mock.shutdown();mock.server_close()
