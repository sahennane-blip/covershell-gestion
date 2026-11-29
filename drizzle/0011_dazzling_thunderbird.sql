ALTER TABLE `orders` ADD `finance_excluded_at` text;--> statement-breakpoint
INSERT INTO workflow_events(id,order_id,action,actor,account,detail,created_at)
SELECT 'finance_exclusion_'||o.manual_reference||'_20261030',o.id,'order_finance_excluded','Saad','sahennane@gmail.com',
 json_object('reference',o.manual_reference,'cashReceived',COALESCE(json_extract(w.payload,'$.cashReceived'),0),'cashCollected',COALESCE(json_extract(w.payload,'$.cashCollected'),0),'reason','Ancienne commande supprimée : retrait du calcul financier demandé par Saad'),strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM orders o LEFT JOIN workflow_orders w ON w.order_id=o.id
WHERE ((o.id=7 AND o.manual_reference='VD-0001') OR (o.id=8 AND o.manual_reference='VD-0002')) AND o.deleted_at IS NOT NULL AND o.finance_excluded_at IS NULL
ON CONFLICT(id) DO NOTHING;
--> statement-breakpoint
UPDATE orders SET finance_excluded_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE ((id=7 AND manual_reference='VD-0001') OR (id=8 AND manual_reference='VD-0002')) AND deleted_at IS NOT NULL AND finance_excluded_at IS NULL;
