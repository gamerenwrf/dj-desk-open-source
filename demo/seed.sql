-- Fictional records for a disposable database. Never run this against production.
UPDATE settings SET brand_name = 'DJ DESK DEMO', dj_name = 'Демо-диджей', timezone = 'UTC' WHERE id = 1;
INSERT INTO contacts(id,name,category,notes) VALUES ('demo-contact','Демо: организатор','organizer','Вымышленная запись');
INSERT INTO events(id,title,type,start_at,end_at,venue,fee_kopecks,status) VALUES
 ('demo-gig-1','Демо: летняя вечеринка','birthday',strftime('%Y-%m-%dT18:00:00.000Z','now','+5 days'),strftime('%Y-%m-%dT22:00:00.000Z','now','+5 days'),'Демо-площадка',1200000,'confirmed'),
 ('demo-gig-2','Демо: корпоратив','corporate',strftime('%Y-%m-%dT17:00:00.000Z','now','-7 days'),strftime('%Y-%m-%dT22:00:00.000Z','now','-7 days'),'Демо-зал',1800000,'completed');
INSERT INTO event_contacts VALUES ('demo-gig-1','demo-contact','other');
INSERT INTO financial_transactions(id,event_id,kind,category,amount_kopecks,occurred_at) VALUES
 ('demo-tx-1','demo-gig-1','income','deposit',400000,strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')),
 ('demo-tx-2','demo-gig-2','income','fee',1800000,strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')),
 ('demo-tx-3','demo-gig-2','expense','transport',100000,strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days'));
INSERT INTO tracks(id,title,artist,bpm,musical_key,genre,duration_seconds) VALUES
 ('demo-track-1','Sample Track 01','Fictional Artist',124,'8A','House',240),
 ('demo-track-2','Sample Track 02','Fictional Artist',126,'9A','House',300);
INSERT INTO setlists(id,name,description) VALUES ('demo-set','Демо: вечерний сет','Вымышленные метаданные');
INSERT INTO setlist_tracks VALUES ('demo-set','demo-track-1',0),('demo-set','demo-track-2',1);
INSERT INTO checklist_templates(id,name) VALUES ('demo-template','Демо: подготовка');
INSERT INTO checklist_items(id,template_id,category,title,position) VALUES ('demo-item-1','demo-template','Аппаратура','Проверить кабели',0),('demo-item-2','demo-template','Музыка','Проверить плейлисты',1);
