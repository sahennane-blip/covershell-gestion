"""Exercise the built Worker and a disposable D1 database. Never touches production."""
import concurrent.futures, glob, json, os, pathlib, subprocess, tempfile, time, urllib.request, urllib.error
ROOT=pathlib.Path(__file__).resolve().parents[1]
BASE='http://127.0.0.1:8790'
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def request(path, data=None, method=None, headers=None, restart_retries=0):
    if isinstance(data,dict) and data.get('kind')=='orders' and method not in ['PATCH','DELETE'] and 'phone' not in data:data={**data,'phone':'0612345678'}
    req=urllib.request.Request(BASE+path, data=json.dumps(data).encode() if data is not None else None, headers={'Content-Type':'application/json',**(headers or {})},method=method)
    try:
        with opener.open(req,timeout=15) as r:return r.status,json.load(r)
    except urllib.error.HTTPError as e:
        raw=e.read().decode()
        if restart_retries and e.code==503 and 'Your worker restarted mid-request' in raw:
            # Only callers proving rejection/no mutation opt into retrying a dev-runtime restart.
            time.sleep(.2)
            return request(path,data,method,headers,restart_retries-1)
        try:return e.code,json.loads(raw)
        except json.JSONDecodeError:raise AssertionError((path,e.code,raw[:1200]))
def ok(path,data=None,method=None):
    code,body=request(path,data,method)
    assert code==200,(code,body,data)
    return body

def run():
    with tempfile.TemporaryDirectory(prefix='covershell-flow-') as tmp:
        command=['node','--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js']
        for file in sorted(glob.glob(str(ROOT/'drizzle/*.sql'))):
            subprocess.run(command+['d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to',tmp,'--file',file],cwd=ROOT,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        import http.server,threading
        queue=[]
        class Gateway(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                from urllib.parse import urlparse,parse_qs
                after=int(parse_qs(urlparse(self.path).query).get('after',['0'])[0])
                self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers()
                self.wfile.write(json.dumps({'orders':[e for e in queue if e['id']>after][:100]}).encode())
            def log_message(self,*args):pass
        gateway=http.server.ThreadingHTTPServer(('127.0.0.1',8791),Gateway)
        threading.Thread(target=gateway.serve_forever,daemon=True).start()
        with open(pathlib.Path(tmp)/'worker.log','w') as log:
            server=subprocess.Popen(command+['dev','--config','dist/server/wrangler.json','--local','--persist-to',tmp,'--ip','127.0.0.1','--port','8790','--inspector-port','0','--var','SHOPIFY_GATEWAY_URL:http://127.0.0.1:8791','--var','SHOPIFY_GATEWAY_TOKEN:local-test'],cwd=ROOT,stdout=log,stderr=log,start_new_session=True)
            try:
                for _ in range(100):
                    try:
                        if request('/api/workflow')[0]==200:break
                    except (OSError,urllib.error.URLError):pass
                    time.sleep(.15)
                else:raise AssertionError('Local Worker did not start')
                assert ok('/api/data')['finance']['openingBalance']==29
                assert ok('/api/data')['finance']['indicativeBalance']==29
                def state():return ok('/api/workflow')
                def flow(id):return next(f for f in state()['flows'] if f['orderId']==id)
                def act(id,action,actor='Kaoutar',expected=200,**values):
                    f=flow(id);code,body=request('/api/workflow',dict(action=action,actor=actor,orderId=id,revision=f['revision'],**values));assert code==expected,(action,code,body);return body
                def count_available():return sum(u['state']=='available' for u in state()['units'])
                def stocks():return {s['id']:s['quantity'] for s in ok('/api/data')['inventory']}
                def order(qty=1,art='ART-A'):
                    result=ok('/api/data',dict(kind='orders',customer='LOCAL TEST',deliveryAddress='Adresse locale',collection='Test',design=art,model='iPhone 15 Pro',type='3D',quantity=qty,amount=400,channel='WhatsApp'))
                    id=result['orderNumber']-1003
                    assert flow(id)['channel']=='WhatsApp'
                    act(id,'map',expected=400,channel='WhatsApp',lines=[dict(artworkRef=art,model='iPhone 15 Pro',type='3D')])
                    act(id,'confirm')
                    assert flow(id)['stage']=='Choix du produit' and flow(id)['lines'][0]['artworkRef']==art
                    return id
                for ref in ['ART-A','ART-B']:
                    ok('/api/workflow',dict(action='artwork',actor='Saad',ref=ref,name=ref,collection='Test',types='2D,3D',file='C:/art/'+ref+'.psd',template='15PRO.psd'))
                result=ok('/api/data',dict(kind='orders',customer='AUTO DESIGN',deliveryAddress='Adresse',collection='Test',design='All Things Possible - Vanilla Cream',model='iPhone 13',type='2D',amount=179))
                auto_id=result['orderNumber']-1003
                act(auto_id,'confirm');act(auto_id,'choose',reserve=[0])
                assert flow(auto_id)['stage']=='À fabriquer' and flow(auto_id)['lines'][0]['artworkRef'].startswith('design:')
                for name,cat in [('Vierge 15Pro','Pochettes vides'),('Carton','Emballage'),('Bulle','Emballage'),('Carte','Emballage'),('Sticker','Emballage'),('Ecommerce','Emballage')]:
                    ok('/api/data',dict(kind='inventory',item=name,category=cat,quantity=10,minimum=1,**({'blankType':'3D'} if cat=='Pochettes vides' else {})))
                inventory=ok('/api/data')['inventory'];blank=inventory[0]['id'];pack=[x['id'] for x in inventory[1:]]
                ok('/api/workflow',dict(action='recipe',actor='Kaoutar',recipe=[dict(label=str(i),inventoryId=id,quantity=1,multi=i==4) for i,id in enumerate(pack)]))
                ok('/api/workflow',dict(action='seedUnit',actor='Kaoutar',artworkRef='ART-A',model='iPhone 15 Pro',type='3D',quantity=3,location='Bac A'))
                for wrong_name in ['Pochette vierge iPhone 15 Pro Max 3D','Pochette vierge iPhone 15 Pro 2D']:
                    ok('/api/data',dict(kind='inventory',item=wrong_name,category='Pochettes vides',quantity=999,minimum=1))
                unchanged=stocks();act(auto_id,'start',expected=400,blankConfirmed=True);assert stocks()==unchanged
                id=order(2);act(id,'choose',reserve=[1]);assert count_available()==2
                assert request('/api/data',dict(kind='inventory',item='Vierge 13 Pro',category='Pochettes vides',quantity=2,blankType='4D'))[0]==400
                ok('/api/data',dict(kind='inventory',id=blank,blankType='2D'),method='PATCH')
                assert stocks()[blank]==10
                act(id,'start',expected=400,blankConfirmed=True)
                ok('/api/data',dict(kind='inventory',id=blank,blankType='3D'),method='PATCH')
                assert stocks()[blank]==10
                assert request('/api/data',dict(kind='inventory',id=pack[0],blankType='3D'),method='PATCH')[0]==400
                act(id,'start',blankConfirmed=True);assert stocks()[blank]==9
                act(id,'start',expected=400,blankConfirmed=True);assert stocks()[blank]==9
                act(id,'qc',result='fail',reason='Défaut sublimation',lineIndex=0,quantity=1)
                act(id,'start',actor='Saad',blankConfirmed=True);assert stocks()[blank]==8
                act(id,'qc',result='pass',checks=True)
                assert flow(id)['productionCompletedAt']
                before_pack=stocks()
                act(id,'beginPack',actor='Saad',expected=400)
                act(id,'beginPack')
                assert stocks()==before_pack and flow(id)['packingStartedAt']
                assert flow(id)['stage']=='En emballage'
                act(id,'beginPack',expected=400)
                act(id,'pack')
                assert flow(id)['packedAt']
                assert [stocks()[x] for x in pack]==[8,8,8,8,9]
                act(id,'assign',actor='Ayman',courier='Saad',available=True)
                act(id,'deliver',actor='Wael',expected=400,result='refused',reason='Absent')
                act(id,'deliver',actor='Saad',expected=400,result='refused',reason='Client refuse')
                assert flow(id)['courier']=='Saad' and flow(id)['stage']=='En livraison'
                act(id,'deliver',actor='Ayman',result='refused',reason='Client refuse')
                assert flow(id)['courier']=='Saad'
                act(id,'return',actor='Ayman',expected=400,received=False,resalable=[True,True])
                assert count_available()==2
                act(id,'return',actor='Ayman',received=True,resalable=[True,True])
                assert count_available()==2 and sum(u['state']=='awaiting_storage' for u in state()['units'])==2
                act(id,'restock',expected=400,received=False,location='Bac B');assert count_available()==2
                act(id,'restock',received=True,location='Bac B');assert count_available()==4
                act(id,'restock',expected=400,received=True,location='Bac B');assert count_available()==4
                second=order(2);act(second,'choose',reserve=[2]);assert flow(second)['stage']=='À emballer' and stocks()[blank]==8
                ok('/api/data',dict(kind='inventory',id=pack[2],quantity=0),method='PATCH')
                before=stocks();act(second,'pack',expected=409);assert stocks()==before and flow(second)['stage']=='À emballer'
                ok('/api/data',dict(kind='inventory',id=pack[2],quantity=8),method='PATCH')
                f=flow(second);payload=dict(action='pack',actor='Kaoutar',orderId=second,revision=f['revision'])
                with concurrent.futures.ThreadPoolExecutor() as pool:results=list(pool.map(lambda _:request('/api/workflow',payload)[0],range(2)))
                assert sorted(results) in [[200,400],[200,409]],results
                assert [stocks()[x] for x in pack]==[6,6,6,6,8]
                act(second,'assign',actor='Ayman',courier='Wael',available=True)
                act(second,'deliver',actor='Wael',expected=400,result='delivered',cash=400)
                act(second,'deliver',actor='Ayman',result='delivered',cash=400)
                assert flow(second)['courier']=='Wael'
                treasury=ok('/api/data')['finance']
                assert treasury['pendingCollection']==400 and treasury['indicativeBalance']==29
                assert treasury['courierBalances']==[dict(courier='Wael',amount=400)]
                assert flow(second).get('cashReceived') is None and flow(second)['stage']=='Espèces à remettre'
                act(second,'cash',actor='Ayman',expected=400,cash=350)
                act(second,'cash',actor='Ayman',cash=400);assert flow(second)['stage']=='Clôturée'
                treasury=ok('/api/data')['finance']
                assert treasury['pendingCollection']==0 and treasury['cashReceived']==400 and treasury['indicativeBalance']==429
                assert request('/api/data',dict(kind='orders',id=second,status='En retour'),'PATCH')[0]==400
                ok('/api/workflow',dict(action='seedUnit',actor='Kaoutar',artworkRef='ART-B',model='iPhone 15 Pro',type='3D',quantity=1,location='Bac C'))
                competing=[order(1,'ART-B'),order(1,'ART-B')]
                payloads=[dict(action='choose',actor='Kaoutar',orderId=x,revision=flow(x)['revision'],reserve=[1]) for x in competing]
                with concurrent.futures.ThreadPoolExecutor() as pool:results=list(pool.map(lambda d:request('/api/workflow',d)[0],payloads))
                assert sum(x==200 for x in results)==1,results
                assert sum(u['state']=='reserved' and u['artwork_ref']=='ART-B' for u in state()['units'])==1
                winner=next(x for x in competing if flow(x)['stage']=='À emballer')
                act(winner,'cancel',reason='Annulation après réservation')
                act(winner,'return',actor='Ayman',received=True,resalable=[False],reason='Rayure')
                assert flow(winner)['stage']=='Retour clôturé'
                assert sum(u['state']=='lost' for u in state()['units'])==1
                treasury_before_deletion=ok('/api/data')['finance']
                # Active deletion hides the order, preserves stock/money events, and can be undone.
                owner={'oai-authenticated-user-email':'sahennane@gmail.com'}
                record=next(o for o in ok('/api/data')['orders'] if o['id']==second)
                assert record['phone']=='0612345678' and record['manualReference'].startswith('WA-')
                before=stocks()
                assert request('/api/orders/manage',dict(action='delete',id=second,createdAt=record['createdAt']))[0]==403
                code,result=request('/api/orders/manage',dict(action='delete',id=second,createdAt=record['createdAt']),headers=owner)
                assert code==200,(code,result)
                assert second not in [o['id'] for o in ok('/api/data')['orders']]
                assert ok('/api/data')['finance']==treasury_before_deletion
                assert second not in [f['orderId'] for f in state()['flows']]
                assert request('/api/workflow',dict(action='cash',actor='Ayman',orderId=second,revision=999,cash=400))[0]==400
                assert stocks()==before
                assert request('/api/orders/manage',dict(action='restore',id=second,deletedAt=result['deletedAt']),headers=owner)[0]==200
                assert flow(second)['cashReceived']==400 and stocks()==before
                assert request('/api/data',dict(kind='orders',customer='PHONE TEST',deliveryAddress='Adresse',collection='Test',design='Test',model='iPhone 13',type='3D',amount=169,phone=''))[0]==400
                assert request('/api/data',dict(kind='orders',id=second,phone='+212 612 345 678'),'PATCH')[0]==200
                assert next(o for o in ok('/api/data')['orders'] if o['id']==second)['phone']=='+212 612 345 678'
                # Concurrent manual creations allocate distinct references from their own counter.
                payload=dict(kind='orders',customer='COUNTER TEST',deliveryAddress='Adresse',collection='Test',design='Test',model='iPhone 13',type='3D',amount=169,phone='0612345678')
                with concurrent.futures.ThreadPoolExecutor() as pool:results=list(pool.map(lambda c:request('/api/data',{**payload,'channel':c}),['WhatsApp','Vente directe']))
                assert all(code==200 for code,_ in results)
                refs=[body['reference'] for _,body in results]
                assert refs[0].startswith('WA-') and refs[1].startswith('VD-') and refs[0][3:]!=refs[1][3:]
                # Deletion requires owner authority, exact creation time, and untouched orders.
                clean=[]
                for _ in range(3):
                    result=ok('/api/data',dict(kind='orders',customer='DELETE TEST',deliveryAddress='Adresse',collection='Test',design='Test',model='iPhone 15 Pro',type='3D',amount=179))
                    oid=result['orderNumber']-1003
                    record=next(o for o in ok('/api/data')['orders'] if o['id']==oid)
                    clean.append(dict(id=oid,createdAt=record['createdAt']))
                state()  # Populate lazy workflow records.
                assert request('/api/data',dict(targets=clean),'DELETE')[0]==403
                wrong=[dict(t) for t in clean];wrong[-1]['createdAt']='wrong timestamp'
                owner={'oai-authenticated-user-email':'sahennane@gmail.com'}
                assert request('/api/data',dict(targets=wrong),'DELETE',owner,restart_retries=2)[0]==409
                assert all(t['id'] in [o['id'] for o in ok('/api/data')['orders']] for t in clean)
                assert request('/api/data',dict(targets=clean),'DELETE',owner)[0]==200
                assert all(t['id'] not in [o['id'] for o in ok('/api/data')['orders']] for t in clean)
                assert all(t['id'] not in [f['orderId'] for f in state()['flows']] for t in clean)
                # The requested one-time cleanup is exact and aborts atomically on any changed target.
                def local_sql(sql):
                    file=pathlib.Path(tmp)/'fixture.sql';file.write_text(sql)
                    subprocess.run(command+['d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to',tmp,'--file',str(file)],cwd=ROOT,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                fixture="DELETE FROM workflow_events WHERE order_id IN (2,3,4); DELETE FROM finished_units WHERE order_id IN (2,3,4) OR origin_order_id IN (2,3,4); DELETE FROM workflow_orders WHERE order_id IN (2,3,4); DELETE FROM orders WHERE id IN (2,3,4);"
                for oid,stamp in [(2,'2026-09-30T20:54:00.837Z'),(3,'2026-09-30T20:54:01.695Z'),(4,'2026-09-30T20:54:05.081Z')]:
                    fixture+=f"INSERT INTO orders(id,customer,collection,design,model,type,amount,status,created_at) VALUES({oid},'Wael','XXXXX','SMILE','iPhone 13','2D',179,'À confirmer','{stamp}');"
                local_sql(fixture+"UPDATE orders SET status='En production' WHERE id=4;")
                assert {2,3,4}.issubset({o['id'] for o in ok('/api/data')['orders']})
                local_sql("UPDATE orders SET status='À confirmer' WHERE id=4;")
                remaining={o['id'] for o in ok('/api/data')['orders']}
                assert not remaining.intersection({2,3,4}) and auto_id in remaining
                assert {o['id'] for o in ok('/api/data')['orders']}==remaining
                # Owner-requested test reset is guarded, atomic, idempotent, and keeps unrelated data.
                source=(ROOT/'lib/test-data-cleanup.ts').read_text()
                snapshot=json.loads(source.split('const requested=',1)[1].split(';\nconst marker',1)[0])
                def insert_row(table,row):
                    keys=list(row)
                    def literal(v):
                        if v is None:return 'NULL'
                        if isinstance(v,(int,float)):return str(v)
                        return "'"+str(v).replace("'","''")+"'"
                    return 'INSERT OR REPLACE INTO '+table+'('+','.join(keys)+') VALUES('+','.join(literal(row[k]) for k in keys)+');'
                fixture=''
                for o in snapshot['orders']:
                    fixture+=insert_row('orders',dict(customer='TEST RESET',collection='Test',design='Test',model='iPhone 13 Pro',type='3D',amount=169,**o))
                for row in snapshot['inventory']:fixture+=insert_row('inventory',row)
                for row in snapshot['artworks']:fixture+=insert_row('artworks',dict(file='',template='',**row))
                for row in snapshot['units']:fixture+=insert_row('finished_units',row)
                for row in snapshot['flows']:fixture+=insert_row('workflow_orders',dict(payload='{"stage":"Clôturée","lines":[]}',**row))
                for row in snapshot['events']:fixture+=insert_row('workflow_events',dict(order_id=None,action='test',actor='Kaoutar',account='local',detail='{}',**row))
                fixture+=insert_row('workflow_settings',dict(key='packaging',value=snapshot['packaging']))
                fixture+=insert_row('inventory',dict(id=99,item='UNRELATED STOCK',category='Autre',quantity=17,minimum=0))
                fixture+=insert_row('expenses',dict(id=1,label='KEEP CHARGE',category='Livraison',amount=10,created_at='2026-09-30T21:45:54.174Z'))
                local_sql(fixture+"UPDATE inventory SET quantity=8 WHERE id=1;")
                assert {5,6}.issubset({o['id'] for o in ok('/api/data')['orders']})
                assert len([a for a in state()['artworks'] if a['ref'] in [x['ref'] for x in snapshot['artworks']]])==2
                local_sql("UPDATE inventory SET quantity=9 WHERE id=1;")
                result=ok('/api/data')
                assert not {5,6}.intersection({o['id'] for o in result['orders']})
                assert next(i for i in result['inventory'] if i['id']==99)['quantity']==17
                assert result['expenses'][0]['amount']==10
                after=state()
                assert after['settings']['ignored_shopify_order_ids']==['18917329404196']
                assert after['settings']['shopify_import_cursor']==2
                assert 'packaging' not in after['settings']
                assert not set(x['ref'] for x in snapshot['artworks']).intersection({a['ref'] for a in after['artworks']})
                # Reusing an artwork reference after reset is safe: completed cleanup does not repeat.
                local_sql(insert_row('artworks',dict(file='',template='',**snapshot['artworks'][0])))
                ok('/api/data')
                assert snapshot['artworks'][0]['ref'] in {a['ref'] for a in state()['artworks']}
                # Shopify numbers and phones survive import; deleted Shopify orders never reappear.
                order_payload=dict(id=18917329404196,name='#1004',currency='MAD',total_price='169',created_at='2026-09-30T21:54:14Z',line_items=[dict(title='Test Case iPhone 13 Pro 3D',quantity=1)],shipping_address=dict(first_name='TEST',address1='Adresse',phone='+212 600 111 222'))
                queue.extend([dict(id=3,payload=json.dumps(order_payload)),dict(id=4,payload=json.dumps({**order_payload,'id':9000000000001,'name':'#8888'}))])
                real=next(o for o in ok('/api/data')['orders'] if o['shopifyOrderId']=='9000000000001')
                assert real['shopifyOrderName']=='#8888' and real['manualReference'] is None and real['phone']=='+212 600 111 222'
                assert not any(o['shopifyOrderId']=='18917329404196' for o in ok('/api/data')['orders'])
                # Simulate a pre-upgrade imported order without a phone to exercise backfill.
                local_sql("UPDATE orders SET phone=NULL WHERE id="+str(real['id'])+';')
                real=next(o for o in ok('/api/data')['orders'] if o['id']==real['id'])
                assert real['phone']=='+212 600 111 222'
                assert request('/api/orders/manage',dict(action='delete',id=real['id'],createdAt=real['createdAt']),headers=owner)[0]==200
                assert real['id'] not in [o['id'] for o in ok('/api/data')['orders']]
                assert real['id'] not in [o['id'] for o in ok('/api/data')['orders']]
                # Wael's account can remove an expense; another account and a spoofed role cannot.
                wael={'oai-authenticated-user-email':'TazzitWael@gmail.com'}
                ayman={'oai-authenticated-user-email':'ayman.amezgar@gmail.com'}
                assert request('/api/data',dict(kind='expenses',label='DATE REQUIRED',category='Impression',amount=37))[0]==400
                assert request('/api/data',dict(kind='expenses',label='BAD DATE',category='Impression',amount=37,operationDate='2026-02-30'))[0]==400
                ok('/api/data',dict(kind='expenses',label='DELETE EXPENSE TEST',category='Impression',amount=37,operationDate='2026-10-01'))
                charge=next(e for e in ok('/api/data')['expenses'] if e['label']=='DELETE EXPENSE TEST')
                assert charge['operationDate']=='2026-10-01' and charge['revision']==0
                assert next(e for e in ok('/api/data')['expenses'] if e['id']==1)['operationDate'] is None
                update=dict(action='update',id=charge['id'],createdAt=charge['createdAt'],revision=charge['revision'],label='CHARGE CORRIGÉE',category='Livraison',amount=52,operationDate='2026-09-29')
                assert request('/api/expenses/manage',update,headers=ayman)[0]==403
                assert request('/api/expenses/manage',{**update,'operationDate':'2026-02-30'},headers=wael)[0]==400
                total_before_edit=sum(e['amount'] for e in ok('/api/data')['expenses'])
                with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                    edit_codes=list(pool.map(lambda _:request('/api/expenses/manage',update,headers=wael)[0],range(2)))
                assert sorted(edit_codes)==[200,409],edit_codes
                changed=next(e for e in ok('/api/data')['expenses'] if e['id']==charge['id'])
                assert changed['createdAt']==charge['createdAt'] and changed['operationDate']=='2026-09-29' and changed['amount']==52 and changed['revision']==1
                assert sum(e['amount'] for e in ok('/api/data')['expenses'])==total_before_edit+15
                assert request('/api/expenses/manage',update,headers=wael,restart_retries=2)[0]==409
                edited=[e for e in state()['events'] if e['action']=='expense_updated' and json.loads(e['detail'])['expenseId']==charge['id']]
                assert len(edited)==1 and edited[0]['actor']=='Wael'
                detail=json.loads(edited[0]['detail'])
                assert detail['before']['amount']==37 and detail['after']['amount']==52 and detail['after']['operationDate']=='2026-09-29'
                target=dict(id=changed['id'],createdAt=changed['createdAt'],revision=changed['revision'])
                assert request('/api/data',headers=wael)[1]['canDeleteExpense'] is True
                assert request('/api/data',headers=owner)[1]['canDeleteExpense'] is True
                assert request('/api/data',headers=ayman)[1]['canDeleteExpense'] is False
                assert request('/api/expenses/manage',{**target,'actor':'Wael','email':'tazzitwael@gmail.com'},headers=ayman)[0]==403
                assert request('/api/expenses/manage',target)[0]==403
                assert request('/api/expenses/manage',{**target,'createdAt':'wrong'},headers=wael,restart_retries=2)[0]==409
                before=sum(e['amount'] for e in ok('/api/data')['expenses'])
                with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                    codes=list(pool.map(lambda _:request('/api/expenses/manage',target,headers=wael)[0],range(2)))
                assert sorted(codes)==[200,409],codes
                after_expenses=ok('/api/data')['expenses']
                assert charge['id'] not in [e['id'] for e in after_expenses]
                assert sum(e['amount'] for e in after_expenses)==before-52
                events=[e for e in state()['events'] if e['action']=='expense_deleted' and json.loads(e['detail'])['expenseId']==charge['id']]
                assert len(events)==1 and events[0]['actor']=='Wael' and events[0]['account']=='tazzitwael@gmail.com'
                assert json.loads(events[0]['detail'])['amount']==52
                assert request('/api/expenses/manage',{**update,'revision':2},headers=wael,restart_retries=2)[0]==409
                assert 'VD-0003' in state()['settings']['dashboard_hidden_reason_references']
                treasury=ok('/api/data')['finance']
                assert treasury['openingBalance']==29
                assert treasury['indicativeBalance']==round(29+treasury['cashReceived']-sum(e['amount'] for e in after_expenses),2)
                # Reapplying the opening balance migration never adds a second 29 DH.
                local_sql((ROOT/'drizzle/0010_opening_cash_balance.sql').read_text())
                assert ok('/api/data')['finance']==treasury
                # Excluding a financial correction removes its cash without deleting another order.
                treasury_base=ok('/api/data')['finance']
                cashless=next(f for f in state()['flows'] if not f.get('cashReceived') and not f.get('cashCollected'))['orderId']
                local_sql("UPDATE workflow_orders SET payload=json_set(payload,'$.cashReceived',25,'$.cashCollected',25) WHERE order_id="+str(cashless)+';')
                assert ok('/api/data')['finance']['cashReceived']==treasury_base['cashReceived']+25
                local_sql("UPDATE orders SET finance_excluded_at='2026-10-30T21:00:00Z' WHERE id="+str(cashless)+';')
                assert ok('/api/data')['finance']==treasury_base
                assert cashless in [o['id'] for o in ok('/api/data')['orders']]
                # Associate contributions are an independent register, never part of finance or expenses.
                finances_before_contributions=ok('/api/data')
                workflow_history_before=state()['events']
                cpath='/api/associate-contributions'
                assert request(cpath,headers=wael)[1]['canManage'] is True
                assert request(cpath,headers=owner)[1]['canManage'] is True
                assert request(cpath,headers=ayman)[1]['canManage'] is False
                assert request(cpath)[1]['canManage'] is False
                contribution=dict(action='create',label='Wael',direction='credit',operationDate='2026-10-30',category='Apport en numéraire',amount=1000)
                assert request(cpath,contribution,headers=ayman)[0]==403
                assert request(cpath,contribution)[0]==403
                assert request(cpath,{**contribution,'operationDate':'2026-02-30'},headers=wael,restart_retries=2)[0]==400
                assert request(cpath,{**contribution,'category':''},headers=wael,restart_retries=2)[0]==400
                assert request(cpath,{**contribution,'label':'Autre'},headers=wael,restart_retries=2)[0]==400
                assert request(cpath,{**contribution,'direction':''},headers=wael,restart_retries=2)[0]==400
                code,created=request(cpath,contribution,headers=wael)
                assert code==200,(code,created)
                cid=created['id']
                entry=next(c for c in request(cpath,headers=wael)[1]['entries'] if c['id']==cid)
                assert entry['label']==contribution['label'] and entry['operationDate']=='2026-10-30' and entry['amount']==1000 and entry['direction']=='credit'
                assert ok('/api/data')['finance']==finances_before_contributions['finance']
                update_c=dict(action='update',id=cid,createdAt=entry['createdAt'],revision=entry['revision'],label='Saad',direction='debit',operationDate='2026-10-29',category='Matériel personnel libre',amount=1250)
                assert request(cpath,update_c,headers=ayman)[0]==403
                assert request(cpath,{**update_c,'amount':-1},headers=wael,restart_retries=2)[0]==400
                with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                    codes=list(pool.map(lambda _:request(cpath,update_c,headers=wael)[0],range(2)))
                assert sorted(codes)==[200,409],codes
                changed_c=next(c for c in request(cpath,headers=wael)[1]['entries'] if c['id']==cid)
                assert changed_c['label']=='Saad' and changed_c['category']=='Matériel personnel libre' and changed_c['direction']=='debit'
                assert changed_c['operationDate']=='2026-10-29' and changed_c['amount']==1250 and changed_c['revision']==1
                assert changed_c['createdAt']==entry['createdAt']
                assert request(cpath,update_c,headers=wael,restart_retries=2)[0]==409
                assert ok('/api/data')['finance']==finances_before_contributions['finance']
                delete_c=dict(action='delete',id=cid,createdAt=changed_c['createdAt'],revision=changed_c['revision'])
                assert request(cpath,delete_c,headers=ayman)[0]==403
                with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                    codes=list(pool.map(lambda _:request(cpath,delete_c,headers=wael)[0],range(2)))
                assert sorted(codes)==[200,409],codes
                assert cid not in [c['id'] for c in request(cpath,headers=wael)[1]['entries']]
                assert request(cpath,{**update_c,'revision':2},headers=wael,restart_retries=2)[0]==409
                after_contributions=ok('/api/data')
                assert after_contributions['finance']==finances_before_contributions['finance']
                assert after_contributions['expenses']==finances_before_contributions['expenses']
                assert after_contributions['orders']==finances_before_contributions['orders']
                assert state()['events']==workflow_history_before
                query="SELECT action,account,detail FROM associate_contribution_events WHERE contribution_id='"+cid.replace("'","''")+"' ORDER BY created_at,id"
                output=subprocess.run(command+['d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to',tmp,'--command',query,'--json'],cwd=ROOT,check=True,capture_output=True,text=True)
                history=json.loads(output.stdout)[0]['results']
                assert sorted(e['action'] for e in history)==['created','deleted','updated'] and all(e['account']=='tazzitwael@gmail.com' for e in history)
                modification=json.loads(next(e['detail'] for e in history if e['action']=='updated'))
                assert modification['before']['amount']==1000 and modification['after']['amount']==1250 and modification['after']['direction']=='debit'
                print('PASS: confirmation, réservation concurrente, fabrication/reprise, emballage atomique, rôles, COD, retours et pertes. Aucun test en production.')
            finally:
                import sys
                if sys.exc_info()[0]:
                    log.flush()
                    print((pathlib.Path(tmp)/'worker.log').read_text()[-7000:])
                import signal
                os.killpg(server.pid,signal.SIGTERM)
                server.wait(timeout=15)
                gateway.shutdown();gateway.server_close()
if __name__=='__main__':run()
