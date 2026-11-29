INSERT INTO workflow_events(id,order_id,action,actor,account,detail,created_at)
SELECT 'opening_cash_balance_2026_10_30',NULL,'opening_balance_set','Saad','sahennane@gmail.com','{"amount":29,"currency":"MAD","operationDate":"2026-10-30","label":"Ancien solde non enregistré"}',strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE NOT EXISTS(SELECT 1 FROM workflow_settings WHERE key='opening_cash_balance')
ON CONFLICT(id) DO NOTHING;
--> statement-breakpoint
INSERT INTO workflow_settings(key,value) VALUES('opening_cash_balance','{"amount":29,"currency":"MAD","operationDate":"2026-10-30","label":"Solde initial"}')
ON CONFLICT(key) DO NOTHING;
