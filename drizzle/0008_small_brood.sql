ALTER TABLE `expenses` ADD `deleted_at` text;--> statement-breakpoint
INSERT INTO workflow_settings(key,value) VALUES('dashboard_hidden_reason_references','["VD-0003"]')
ON CONFLICT(key) DO UPDATE SET value=CASE
 WHEN EXISTS(SELECT 1 FROM json_each(workflow_settings.value) WHERE value='VD-0003') THEN workflow_settings.value
 ELSE json_insert(workflow_settings.value,'$[#]','VD-0003') END;
