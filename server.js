'use strict';
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),{execFile,execFileSync}=require('child_process');
let QRCode=null;try{QRCode=require('qrcode')}catch(e){}
const {DatabaseSync}=require('node:sqlite');
const PORT=process.env.PORT||3000;
const DB_PATH=process.env.DB_PATH||path.join(__dirname,'uptop.db');
// ===== Persistência: cadastro/login não podem sumir =====
// (a) Sessão no aparelho: token salvo no navegador (localStorage), longo prazo.
// (b) Cadastro no servidor: fica neste banco. No Render Free o disco é
// temporário (/tmp): deploy/reinício apaga o SQLite e, com ele, cadastros e
// sessões do servidor — foi essa a causa de "não fica salvo". Correção:
// com DATABASE_URL (Postgres gratuito, ex.: Neon/Supabase), o banco inteiro
// é restaurado do Postgres ao subir e salvo de volta após cada alteração
// (postgres-snapshot.js). Sem DATABASE_URL, continua SQLite local (teste).
const DATABASE_URL=process.env.DATABASE_URL||'';
const DB_EPHEMERAL=DB_PATH.startsWith('/tmp/');
const IS_PRODUCTION=process.env.NODE_ENV==='production'||!!process.env.RENDER||!!process.env.RENDER_EXTERNAL_URL||DB_EPHEMERAL;
// Proteção banco-servidor (v34): sincronização SEMPRE, sem travar o uso.
// A proteção é só não desconectar: DATABASE_URL nunca deve ser removida em
// produção. Se faltar, o health/log alertam, mas cadastros e corridas NÃO
// são bloqueados (nada de página de manutenção travando o passageiro).
function cleanPgDetail(t){return String(t||'').split('\n').filter(l=>!/^\s*(Warning|SECURITY|.*sslmode|.*pg-connection-string|.*verify-full|.*uselibpqcompat)/i.test(l)).join('\n').trim().slice(0,500)} // 1.5: warning SSL do pg não é erro de sincronização
let persistence={mode:DATABASE_URL?'postgres':'sqlite',persistent:!!DATABASE_URL,ephemeral_disk:DB_EPHEMERAL,production:IS_PRODUCTION,database_url_configured:!!DATABASE_URL,disconnect_protection:true,sync_always:true,registrations_blocked:false,restored:false,restore_failed:false,restore_error:null,backup_blocked:false,generation:0,backup_generation:0,last_backup_at:null,last_backup_error:null};
function persistenceStatus(){
 const realBackupError=persistence.last_backup_error&&cleanPgDetail(persistence.last_backup_error)?persistence.last_backup_error:null;const alert=(IS_PRODUCTION&&!DATABASE_URL)||!!realBackupError||!!persistence.restore_failed||!!persistence.backup_blocked;
const status=!DATABASE_URL?(IS_PRODUCTION?'alerta_sem_banco_externo':'sqlite_local'):persistence.restore_failed?'alerta_restauracao_falhou_backup_bloqueado':persistence.backup_blocked?'alerta_backup_bloqueado_geracao':realBackupError?'alerta_erro_sincronizacao':'sincronizado';
const warning=!DATABASE_URL?(IS_PRODUCTION?'ALERTA: DATABASE_URL ausente em produção — banco e servidor desconectados. Religue a DATABASE_URL (Neon) no Render; nunca remova essa variável. Cadastros seguem liberados, mas podem zerar em deploy/reinício até religar.':'Banco local (teste): sem DATABASE_URL, os dados ficam só neste aparelho/servidor de teste.'):persistence.restore_failed?'ALERTA: restauração do Postgres falhou; backup BLOQUEADO para não sobrescrever o snapshot bom. Corrija a conexão e reinicie para restaurar.':persistence.backup_blocked?'ALERTA: backup bloqueado por geração antiga/concorrente; snapshot bom preservado. Reinicie para restaurar a geração atual.':realBackupError?'ALERTA: última sincronização banco-servidor falhou e será tentada de novo automaticamente. Não remova a DATABASE_URL.':null;
 return {...persistence,status,alert,warning};
}
if(IS_PRODUCTION&&!DATABASE_URL)console.error('[persistência] ALERTA v34: DATABASE_URL ausente em produção. Banco e servidor desconectados — religue a DATABASE_URL (Neon) no Render e NUNCA remova essa variável. Uso não bloqueado.');
if(DATABASE_URL){
 try{
  const out=execFileSync(process.execPath,[path.join(__dirname,'postgres-snapshot.js'),'restore',DB_PATH],
    {env:process.env,timeout:60000,encoding:'utf8'});
  const info=JSON.parse(String(out).trim().split('\n').pop()||'{}');
  if(info.ok===false)throw new Error(info.reason||'restauração recusada');
  persistence.restored=!!info.restored;
  persistence.generation=Number(info.generation||0)||0;
  persistence.backup_generation=persistence.generation;
  console.log('[persistência] Postgres:',info.restored?'banco restaurado ('+info.bytes+' bytes)':'sem snapshot ainda, começando do banco local');
 }catch(e){const detail=cleanPgDetail((e&&e.stderr)||(e&&e.message)||e)||'falha de restauração sem detalhe';persistence.restore_failed=true;persistence.backup_blocked=true;persistence.restore_error=detail;persistence.last_backup_error='restauração: '+detail;console.error('[persistência] Falha ao restaurar do Postgres; backup BLOQUEADO para não sobrescrever o snapshot bom:',detail)}
}
const db=new DatabaseSync(DB_PATH);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-64000; PRAGMA mmap_size=268435456; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT);
CREATE TABLE IF NOT EXISTS passengers(id INTEGER PRIMARY KEY AUTOINCREMENT,matricula INTEGER UNIQUE,name TEXT,cpf TEXT UNIQUE,phone TEXT UNIQUE,city TEXT,uf TEXT,points REAL DEFAULT 0,cashback REAL DEFAULT 0,created_at TEXT);
CREATE TABLE IF NOT EXISTS drivers(id INTEGER PRIMARY KEY AUTOINCREMENT,matricula INTEGER UNIQUE,name TEXT,cpf TEXT UNIQUE,phone TEXT UNIQUE,pass_hash TEXT,category TEXT,city TEXT,vehicle TEXT,plate TEXT,vehicle_year INTEGER,insurance INTEGER,ac INTEGER,vehicle_good_condition INTEGER,inspection_sticker_current INTEGER,vehicle_color TEXT,document_color TEXT,vehicle_media_plate TEXT,vehicle_media_count INTEGER,vehicle_media_type TEXT,vehicle_approved INTEGER,status TEXT DEFAULT 'pendente',online INTEGER DEFAULT 0,lat REAL,lng REAL,loc_at TEXT,rating_sum REAL DEFAULT 0,rating_count INTEGER DEFAULT 0,created_at TEXT);
CREATE TABLE IF NOT EXISTS rides(id INTEGER PRIMARY KEY AUTOINCREMENT,passenger_id INTEGER,driver_id INTEGER,category TEXT,status TEXT,origin TEXT,dest TEXT,olat REAL,olng REAL,dlat REAL,dlng REAL,est_km REAL,est_price REAL,final_km REAL,final_price REAL,cashback_used REAL DEFAULT 0,cashback_earned REAL DEFAULT 0,points REAL DEFAULT 0,driver_share REAL,guarantee REAL,platform_share REAL,legal_share REAL,rating INTEGER,queue TEXT,created_at TEXT,finished_at TEXT);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,ride_id INTEGER,sender TEXT,sender_id INTEGER,text TEXT,created_at TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,role TEXT,uid INTEGER,device_id TEXT,created_at TEXT);
CREATE TABLE IF NOT EXISTS devices(id INTEGER PRIMARY KEY AUTOINCREMENT,role TEXT,uid INTEGER,device_id TEXT,UNIQUE(role,uid,device_id));
CREATE TABLE IF NOT EXISTS food_restaurants(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,city TEXT,phone TEXT UNIQUE,pass_hash TEXT,pix_key TEXT,pix_bank TEXT,pix_name TEXT,status TEXT DEFAULT 'pendente',created_at TEXT);
CREATE TABLE IF NOT EXISTS food_menu_items(id INTEGER PRIMARY KEY AUTOINCREMENT,restaurant_id INTEGER,name TEXT,description TEXT,price REAL,active INTEGER DEFAULT 1,created_at TEXT);
CREATE TABLE IF NOT EXISTS food_orders(id INTEGER PRIMARY KEY AUTOINCREMENT,passenger_id INTEGER,restaurant_id INTEGER,driver_id INTEGER,category TEXT,status TEXT,items TEXT,items_total REAL,delivery_fee REAL,total REAL,address TEXT,lat REAL,lng REAL,pix_payload TEXT,pix_status TEXT DEFAULT 'aguardando',queue TEXT,created_at TEXT,finished_at TEXT);
CREATE TABLE IF NOT EXISTS food_order_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id INTEGER,sender TEXT,sender_id INTEGER,text TEXT,kind TEXT DEFAULT 'text',payload TEXT,created_at TEXT);
CREATE TABLE IF NOT EXISTS cities(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,name_key TEXT,uf TEXT,population INTEGER,is_capital INTEGER DEFAULT 0,created_at TEXT,updated_at TEXT,UNIQUE(name_key,uf));
CREATE TABLE IF NOT EXISTS city_managers(id INTEGER PRIMARY KEY AUTOINCREMENT,city_id INTEGER,name TEXT,login TEXT UNIQUE,phone TEXT,pass_hash TEXT,role TEXT DEFAULT 'gestor',status TEXT DEFAULT 'ativo',created_at TEXT,revoked_at TEXT,last_login_at TEXT);
CREATE TABLE IF NOT EXISTS partners(id INTEGER PRIMARY KEY AUTOINCREMENT,brand_name TEXT,owner_name TEXT,logo TEXT,city_id INTEGER,city TEXT,uf TEXT,phone TEXT,email TEXT,manager_id INTEGER,invite_hash TEXT,invite_expires_at TEXT,status TEXT DEFAULT 'ativo',created_at TEXT,updated_at TEXT);
CREATE TABLE IF NOT EXISTS idempotency(scope TEXT NOT NULL,idem_key TEXT NOT NULL,status INTEGER,response TEXT,created_at TEXT,PRIMARY KEY(scope,idem_key));
`);
for(const sql of["ALTER TABLE drivers ADD COLUMN pix_key TEXT","ALTER TABLE drivers ADD COLUMN pix_bank TEXT","ALTER TABLE drivers ADD COLUMN pix_name TEXT","ALTER TABLE rides ADD COLUMN pix_payload TEXT","ALTER TABLE rides ADD COLUMN pix_status TEXT","ALTER TABLE messages ADD COLUMN kind TEXT DEFAULT 'text'","ALTER TABLE messages ADD COLUMN payload TEXT","ALTER TABLE passengers ADD COLUMN food_discount REAL DEFAULT 0","ALTER TABLE passengers ADD COLUMN food_discount_restaurant_id INTEGER","ALTER TABLE food_restaurants ADD COLUMN matricula INTEGER","ALTER TABLE food_orders ADD COLUMN discount REAL DEFAULT 0","ALTER TABLE food_orders ADD COLUMN food_cashback_earned REAL DEFAULT 0","ALTER TABLE food_orders ADD COLUMN payment_method TEXT DEFAULT 'pix'","ALTER TABLE drivers ADD COLUMN cnh_number TEXT","ALTER TABLE drivers ADD COLUMN cnh_category TEXT","ALTER TABLE drivers ADD COLUMN cnh_validity TEXT","ALTER TABLE drivers ADD COLUMN cnh_ear TEXT","ALTER TABLE drivers ADD COLUMN online_since TEXT","ALTER TABLE drivers ADD COLUMN availability_updated_at TEXT","ALTER TABLE drivers ADD COLUMN last_seen_at TEXT","ALTER TABLE passengers ADD COLUMN last_seen_at TEXT","ALTER TABLE passengers ADD COLUMN lat REAL","ALTER TABLE passengers ADD COLUMN lng REAL","ALTER TABLE passengers ADD COLUMN loc_at TEXT","ALTER TABLE food_menu_items ADD COLUMN photo TEXT","ALTER TABLE food_orders ADD COLUMN platform_share REAL","ALTER TABLE food_orders ADD COLUMN restaurant_net REAL","ALTER TABLE food_restaurants ADD COLUMN address TEXT","ALTER TABLE food_restaurants ADD COLUMN lat REAL","ALTER TABLE food_restaurants ADD COLUMN lng REAL","ALTER TABLE food_orders ADD COLUMN delivery_km REAL","ALTER TABLE food_orders ADD COLUMN items_count INTEGER","ALTER TABLE food_orders ADD COLUMN delivery_base REAL","ALTER TABLE food_orders ADD COLUMN delivery_km_extra REAL","ALTER TABLE food_orders ADD COLUMN delivery_items_extra REAL","ALTER TABLE food_orders ADD COLUMN delivery_extra_item_pct REAL","ALTER TABLE food_restaurants ADD COLUMN business_type TEXT DEFAULT 'restaurante'","ALTER TABLE drivers ADD COLUMN uf TEXT","ALTER TABLE food_restaurants ADD COLUMN uf TEXT","ALTER TABLE drivers ADD COLUMN partner_id INTEGER","ALTER TABLE rides ADD COLUMN partner_id INTEGER","ALTER TABLE rides ADD COLUMN call_driver_started_at TEXT","ALTER TABLE rides ADD COLUMN call_cycle_started_at TEXT","ALTER TABLE rides ADD COLUMN call_cycle INTEGER DEFAULT 1","ALTER TABLE rides ADD COLUMN call_round INTEGER DEFAULT 1","ALTER TABLE rides ADD COLUMN call_queue_meta TEXT","ALTER TABLE rides ADD COLUMN call_distance_source TEXT","ALTER TABLE rides ADD COLUMN call_driver_distance_km REAL","ALTER TABLE rides ADD COLUMN call_driver_straight_km REAL","ALTER TABLE rides ADD COLUMN call_driver_road_km REAL","ALTER TABLE rides ADD COLUMN call_driver_road_minutes INTEGER","ALTER TABLE rides ADD COLUMN call_route_status TEXT","ALTER TABLE rides ADD COLUMN rejected_driver_ids TEXT","ALTER TABLE rides ADD COLUMN call_timed_out_driver_ids TEXT","ALTER TABLE rides ADD COLUMN partner_share REAL DEFAULT 0","ALTER TABLE rides ADD COLUMN taximeter_km REAL DEFAULT 0","ALTER TABLE rides ADD COLUMN taximeter_price REAL","ALTER TABLE rides ADD COLUMN taximeter_lat REAL","ALTER TABLE rides ADD COLUMN taximeter_lng REAL","ALTER TABLE rides ADD COLUMN taximeter_at TEXT","ALTER TABLE rides ADD COLUMN taximeter_started_at TEXT","ALTER TABLE rides ADD COLUMN destination_updated_at TEXT","ALTER TABLE rides ADD COLUMN destination_updated_by TEXT","ALTER TABLE city_managers ADD COLUMN partner_id INTEGER","ALTER TABLE partners ADD COLUMN api_key_hash TEXT","ALTER TABLE partners ADD COLUMN login TEXT","ALTER TABLE partners ADD COLUMN population INTEGER","ALTER TABLE drivers ADD COLUMN external_id TEXT","ALTER TABLE drivers ADD COLUMN source TEXT","ALTER TABLE drivers ADD COLUMN email TEXT","ALTER TABLE drivers ADD COLUMN driver_initial_phase INTEGER","ALTER TABLE food_restaurants ADD COLUMN email TEXT","ALTER TABLE city_managers ADD COLUMN email TEXT","ALTER TABLE food_orders ADD COLUMN prep_minutes INTEGER","ALTER TABLE food_orders ADD COLUMN accepted_restaurant_at TEXT","ALTER TABLE food_orders ADD COLUMN delivery_called_at TEXT","ALTER TABLE food_orders ADD COLUMN pickup_deadline_at TEXT","ALTER TABLE food_orders ADD COLUMN collected_at TEXT","ALTER TABLE food_orders ADD COLUMN delivered_at TEXT","ALTER TABLE food_orders ADD COLUMN returned_at TEXT","ALTER TABLE drivers ADD COLUMN speed_kmh REAL","ALTER TABLE drivers ADD COLUMN heading REAL","ALTER TABLE drivers ADD COLUMN signup_fee_amount REAL","ALTER TABLE drivers ADD COLUMN signup_fee_status TEXT DEFAULT 'isento'","ALTER TABLE drivers ADD COLUMN signup_fee_token TEXT","ALTER TABLE drivers ADD COLUMN signup_fee_pix_payload TEXT","ALTER TABLE drivers ADD COLUMN signup_fee_paid_at TEXT","ALTER TABLE drivers ADD COLUMN signup_fee_paid_by TEXT","ALTER TABLE drivers ADD COLUMN signup_fee_due_at TEXT","ALTER TABLE drivers ADD COLUMN signup_fee_exempt_at TEXT","ALTER TABLE drivers ADD COLUMN signup_fee_exempt_reason TEXT","ALTER TABLE drivers ADD COLUMN vehicle_good_condition INTEGER","ALTER TABLE drivers ADD COLUMN vehicle_color TEXT","ALTER TABLE drivers ADD COLUMN document_color TEXT","ALTER TABLE drivers ADD COLUMN vehicle_media_plate TEXT","ALTER TABLE drivers ADD COLUMN vehicle_media_count INTEGER","ALTER TABLE drivers ADD COLUMN vehicle_media_type TEXT","ALTER TABLE drivers ADD COLUMN inspection_sticker_current INTEGER","ALTER TABLE drivers ADD COLUMN referral_code TEXT","ALTER TABLE drivers ADD COLUMN referred_by_driver_id INTEGER","ALTER TABLE drivers ADD COLUMN referral_deadline_at TEXT","ALTER TABLE drivers ADD COLUMN calls_accepted INTEGER DEFAULT 0","ALTER TABLE drivers ADD COLUMN calls_rejected INTEGER DEFAULT 0","ALTER TABLE drivers ADD COLUMN services_finished INTEGER DEFAULT 0","ALTER TABLE drivers ADD COLUMN services_cancelled INTEGER DEFAULT 0","ALTER TABLE sessions ADD COLUMN expires_at TEXT","ALTER TABLE sessions ADD COLUMN last_seen_at TEXT","ALTER TABLE devices ADD COLUMN last_seen_at TEXT","ALTER TABLE devices ADD COLUMN created_at TEXT","ALTER TABLE food_orders ADD COLUMN delivery_route_count INTEGER","ALTER TABLE food_orders ADD COLUMN delivery_route_kms TEXT","ALTER TABLE food_orders ADD COLUMN delivery_route_fees TEXT","ALTER TABLE food_orders ADD COLUMN delivery_route_avg_km REAL","ALTER TABLE food_orders ADD COLUMN delivery_route_source TEXT","ALTER TABLE food_orders ADD COLUMN ready_at TEXT","ALTER TABLE food_orders ADD COLUMN pickup_target_at TEXT","ALTER TABLE food_orders ADD COLUMN delivery_dispatch_at TEXT","ALTER TABLE food_orders ADD COLUMN delivery_dispatch_estimate_at TEXT","ALTER TABLE food_orders ADD COLUMN delivery_pickup_distance_km REAL","ALTER TABLE food_orders ADD COLUMN delivery_pickup_eta_minutes INTEGER","ALTER TABLE food_orders ADD COLUMN delivery_rejected_driver_ids TEXT","ALTER TABLE city_managers ADD COLUMN scope_type TEXT DEFAULT 'cidade'","ALTER TABLE city_managers ADD COLUMN uf TEXT","ALTER TABLE city_managers ADD COLUMN gestao_code TEXT","ALTER TABLE city_managers ADD COLUMN invite_hash TEXT","ALTER TABLE city_managers ADD COLUMN invite_expires_at TEXT","ALTER TABLE food_orders ADD COLUMN order_kind TEXT DEFAULT 'pedido'","ALTER TABLE food_orders ADD COLUMN pickup_address TEXT","ALTER TABLE food_orders ADD COLUMN pickup_lat REAL","ALTER TABLE food_orders ADD COLUMN pickup_lng REAL","ALTER TABLE food_orders ADD COLUMN pickup_city TEXT","ALTER TABLE food_orders ADD COLUMN pickup_uf TEXT","ALTER TABLE food_orders ADD COLUMN delivery_city TEXT","ALTER TABLE food_orders ADD COLUMN delivery_uf TEXT","ALTER TABLE food_orders ADD COLUMN parcel_description TEXT","ALTER TABLE food_orders ADD COLUMN recipient_name TEXT","ALTER TABLE food_restaurants ADD COLUMN owner_name TEXT","ALTER TABLE food_restaurants ADD COLUMN document TEXT","ALTER TABLE food_restaurants ADD COLUMN neighborhood TEXT","ALTER TABLE food_restaurants ADD COLUMN service_area TEXT","ALTER TABLE drivers ADD COLUMN address TEXT","ALTER TABLE drivers ADD COLUMN vehicle_type TEXT","ALTER TABLE drivers ADD COLUMN executive_terms_accepted INTEGER","ALTER TABLE food_restaurants ADD COLUMN opening_hours TEXT","ALTER TABLE drivers ADD COLUMN vehicle_photo_count INTEGER","ALTER TABLE drivers ADD COLUMN vehicle_video360_count INTEGER","ALTER TABLE drivers ADD COLUMN vehicle_photo_plate TEXT","ALTER TABLE drivers ADD COLUMN vehicle_video360_plate TEXT","ALTER TABLE drivers ADD COLUMN vehicle_ai_analysis TEXT","ALTER TABLE drivers ADD COLUMN vehicle_ai_checked_at TEXT","ALTER TABLE drivers ADD COLUMN review_reason TEXT","ALTER TABLE drivers ADD COLUMN review_documents TEXT","ALTER TABLE drivers ADD COLUMN review_requested_at TEXT","ALTER TABLE drivers ADD COLUMN review_by TEXT","ALTER TABLE drivers ADD COLUMN documents_resubmitted_at TEXT","ALTER TABLE drivers ADD COLUMN documents_resubmit_note TEXT","ALTER TABLE drivers ADD COLUMN trusted_link_code TEXT","ALTER TABLE rides ADD COLUMN preferred_driver_id INTEGER","ALTER TABLE rides ADD COLUMN call_radar_started_at TEXT"])try{db.exec(sql)}catch(e){}
db.exec(`CREATE TABLE IF NOT EXISTS ride_tracking_events(id INTEGER PRIMARY KEY AUTOINCREMENT,ride_id INTEGER NOT NULL,event_type TEXT NOT NULL,actor_role TEXT,actor_id INTEGER,driver_id INTEGER,passenger_id INTEGER,driver_name TEXT,driver_matricula INTEGER,plate TEXT,passenger_name TEXT,lat REAL,lng REAL,passenger_lat REAL,passenger_lng REAL,origin TEXT,dest TEXT,origin_city TEXT,origin_uf TEXT,status TEXT,km REAL,note TEXT,created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ride_tracking_ride ON ride_tracking_events(ride_id,id);
CREATE INDEX IF NOT EXISTS idx_ride_tracking_created ON ride_tracking_events(created_at,id);`);
db.exec(`CREATE TABLE IF NOT EXISTS driver_push_subscriptions(id INTEGER PRIMARY KEY AUTOINCREMENT,driver_id INTEGER NOT NULL,endpoint TEXT NOT NULL UNIQUE,p256dh TEXT NOT NULL,auth TEXT NOT NULL,enabled INTEGER DEFAULT 1,created_at TEXT,updated_at TEXT,last_success_at TEXT,last_error TEXT);
CREATE INDEX IF NOT EXISTS idx_driver_push_driver ON driver_push_subscriptions(driver_id,enabled);
CREATE TABLE IF NOT EXISTS driver_nearby_alerts(id INTEGER PRIMARY KEY AUTOINCREMENT,driver_id INTEGER NOT NULL,ride_id INTEGER NOT NULL,distance_km REAL,status TEXT,created_at TEXT,UNIQUE(driver_id,ride_id));
CREATE INDEX IF NOT EXISTS idx_driver_nearby_alerts_driver_time ON driver_nearby_alerts(driver_id,created_at);`); // 1.5 Web Push gratuito: assinatura no mesmo banco/snapshot sincronizado
for(const sql of["ALTER TABLE rides ADD COLUMN trip_finished_at TEXT","ALTER TABLE rides ADD COLUMN payment_accepted_at TEXT","ALTER TABLE rides ADD COLUMN paid_at TEXT","ALTER TABLE rides ADD COLUMN paid_marked_by TEXT","ALTER TABLE rides ADD COLUMN gross_price REAL","ALTER TABLE rides ADD COLUMN cancellation_fee REAL","ALTER TABLE rides ADD COLUMN cancellation_fee_status TEXT","ALTER TABLE rides ADD COLUMN cancellation_fee_paid_at TEXT","ALTER TABLE rides ADD COLUMN cancellation_fee_repasse_at TEXT","ALTER TABLE rides ADD COLUMN cancelled_by TEXT","ALTER TABLE rides ADD COLUMN cancelled_at TEXT","ALTER TABLE rides ADD COLUMN call_grace_driver_id INTEGER","ALTER TABLE rides ADD COLUMN call_grace_started_at TEXT","ALTER TABLE rides ADD COLUMN call_grace_until TEXT"])try{db.exec(sql)}catch(e){}
try{db.exec("UPDATE drivers SET signup_fee_due_at=datetime('now','+5 days'),referral_deadline_at=datetime('now','+24 hours') WHERE signup_fee_status='pendente' AND signup_fee_due_at IS NULL")}catch(e){}
db.exec(`CREATE TABLE IF NOT EXISTS password_reset_requests(id INTEGER PRIMARY KEY AUTOINCREMENT,profile TEXT,account_id INTEGER,name TEXT,city TEXT,uf TEXT,city_id INTEGER,phone TEXT,email TEXT,status TEXT DEFAULT 'pendente',token_hash TEXT,token_expires_at TEXT,link_generated_at TEXT,link_generated_by TEXT,created_at TEXT,resolved_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_drivers_referral_code ON drivers(referral_code) WHERE referral_code IS NOT NULL AND referral_code<>'';
CREATE UNIQUE INDEX IF NOT EXISTS idx_drivers_trusted_link_code ON drivers(trusted_link_code) WHERE trusted_link_code IS NOT NULL AND trusted_link_code<>'';
CREATE UNIQUE INDEX IF NOT EXISTS idx_drivers_email ON drivers(lower(email)) WHERE email IS NOT NULL AND email<>'';
CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurants_email ON food_restaurants(lower(email)) WHERE email IS NOT NULL AND email<>'';
CREATE TABLE IF NOT EXISTS driver_daily_closings(id INTEGER PRIMARY KEY AUTOINCREMENT,driver_id INTEGER,day TEXT,rides_count INTEGER DEFAULT 0,gross REAL DEFAULT 0,driver_share REAL DEFAULT 0,guarantee REAL DEFAULT 0,platform_share REAL DEFAULT 0,legal_share REAL DEFAULT 0,partner_share REAL DEFAULT 0,amount_due REAL DEFAULT 0,status TEXT DEFAULT 'aberto',pix_payload TEXT,due_at TEXT,paid_at TEXT,paid_by TEXT,created_at TEXT,updated_at TEXT,UNIQUE(driver_id,day));
CREATE TABLE IF NOT EXISTS scheduled_rides(id INTEGER PRIMARY KEY AUTOINCREMENT,passenger_id INTEGER,category TEXT,origin TEXT,dest TEXT,olat REAL,olng REAL,dlat REAL,dlng REAL,est_km REAL,est_price REAL,scheduled_at TEXT,status TEXT DEFAULT 'agendada',ride_id INTEGER,notified_at TEXT,accepted_at TEXT,created_at TEXT,cancelled_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_managers_gestao_code ON city_managers(gestao_code) WHERE gestao_code IS NOT NULL AND gestao_code<>'';
CREATE UNIQUE INDEX IF NOT EXISTS idx_managers_email ON city_managers(lower(email)) WHERE email IS NOT NULL AND email<>'';`);
try{db.exec("UPDATE sessions SET expires_at=datetime('now','+365 days') WHERE expires_at IS NULL")}catch(e){}
try{db.exec('UPDATE passengers SET matricula=NULL WHERE matricula IS NOT NULL')}catch(e){} // passageiro não tem matrícula (CPF antigo, se houver, fica só interno/oculto)
for(const sql of["ALTER TABLE drivers ADD COLUMN city_code TEXT","ALTER TABLE drivers ADD COLUMN current_city TEXT","ALTER TABLE drivers ADD COLUMN current_uf TEXT","ALTER TABLE drivers ADD COLUMN current_city_code TEXT","ALTER TABLE drivers ADD COLUMN current_city_lat REAL","ALTER TABLE drivers ADD COLUMN current_city_lng REAL","ALTER TABLE drivers ADD COLUMN current_city_at TEXT","ALTER TABLE passengers ADD COLUMN current_city TEXT","ALTER TABLE passengers ADD COLUMN current_uf TEXT","ALTER TABLE passengers ADD COLUMN current_city_code TEXT","ALTER TABLE passengers ADD COLUMN city TEXT","ALTER TABLE passengers ADD COLUMN uf TEXT","ALTER TABLE rides ADD COLUMN origin_city TEXT","ALTER TABLE rides ADD COLUMN origin_uf TEXT","ALTER TABLE rides ADD COLUMN origin_city_code TEXT","ALTER TABLE scheduled_rides ADD COLUMN origin_city TEXT","ALTER TABLE scheduled_rides ADD COLUMN origin_uf TEXT","ALTER TABLE scheduled_rides ADD COLUMN origin_city_code TEXT","ALTER TABLE cities ADD COLUMN ibge_code TEXT","ALTER TABLE rides ADD COLUMN payment_method TEXT DEFAULT 'pix'","ALTER TABLE scheduled_rides ADD COLUMN payment_method TEXT DEFAULT 'pix'"])try{db.exec(sql)}catch(e){}
// Backup automático para o Postgres externo (quando DATABASE_URL existe):
// após alterações (cadastro, login, corrida, pedido...), com debounce curto,
// a cada 60s e ao encerrar. Sem DATABASE_URL, é no-op.
try{db.exec(`CREATE INDEX IF NOT EXISTS idx_drivers_online ON drivers(online,status,category,loc_at);
CREATE INDEX IF NOT EXISTS idx_rides_passenger ON rides(passenger_id,status,id);
CREATE INDEX IF NOT EXISTS idx_rides_driver ON rides(driver_id,status,id);
CREATE INDEX IF NOT EXISTS idx_messages_ride ON messages(ride_id,id);
CREATE INDEX IF NOT EXISTS idx_food_orders_driver ON food_orders(driver_id,status,id);
CREATE INDEX IF NOT EXISTS idx_food_orders_passenger ON food_orders(passenger_id,status,id);
CREATE INDEX IF NOT EXISTS idx_scheduled_due ON scheduled_rides(status,scheduled_at);
CREATE INDEX IF NOT EXISTS idx_sessions_role_uid ON sessions(role,uid);
CREATE INDEX IF NOT EXISTS idx_drivers_scope ON drivers(status,uf,city,matricula);
CREATE INDEX IF NOT EXISTS idx_drivers_geo ON drivers(online,status,lat,lng);
CREATE INDEX IF NOT EXISTS idx_drivers_partner ON drivers(partner_id,status);
CREATE INDEX IF NOT EXISTS idx_passengers_city ON passengers(current_uf,current_city);
CREATE INDEX IF NOT EXISTS idx_rides_status_created ON rides(status,created_at,id);
CREATE INDEX IF NOT EXISTS idx_rides_origin ON rides(origin_uf,origin_city,status);
CREATE INDEX IF NOT EXISTS idx_food_status_created ON food_orders(status,created_at,id);
CREATE INDEX IF NOT EXISTS idx_closings_status ON driver_daily_closings(status,due_at);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_managers_scope ON city_managers(status,city_id);
CREATE INDEX IF NOT EXISTS idx_partners_scope ON partners(uf,city,status);
CREATE INDEX IF NOT EXISTS idx_cities_uf_name ON cities(uf,name);`)}catch(e){console.error('[banco] índices:',e.message)} // v80 escala 1 milhão: índices de escopo/geo/status
let backupTimer=null,backupRunning=false,backupDirty=false,backupPendingDuringRun=false,lastBackupStartedAt=0; // v79: coalescer snapshots (antes: backup integral a cada escrita derrubava cadastro/disponibilidade no plano gratuito)
function scheduleDbBackup(delayMs){
 if(!DATABASE_URL)return;
 backupDirty=true;
 if(backupRunning)backupPendingDuringRun=true;
 clearTimeout(backupTimer);
 let dbMB=0;try{dbMB=fs.statSync(DB_PATH).size/1048576}catch(e){}const minGap=Math.min(180000,8000+dbMB*4000);const wait=Math.max(delayMs==null?1500:delayMs,minGap-(Date.now()-lastBackupStartedAt)); // v80: intervalo do snapshot cresce com o banco (8s→até 180s), sincronização mantida
 backupTimer=setTimeout(runDbBackup,wait);
 if(backupTimer&&backupTimer.unref)backupTimer.unref();
}
function runDbBackup(){
 if(!DATABASE_URL||backupRunning||!backupDirty)return;
 if(persistence.restore_failed||persistence.backup_blocked)return; // dirty fica; snapshot bom nunca é sobrescrito
 backupRunning=true;backupPendingDuringRun=false;lastBackupStartedAt=Date.now();
 const candidate=Math.max(persistence.generation||0,persistence.backup_generation||0)+1;
 const tmp=DB_PATH+'.snapshot-'+process.pid;
 try{db.exec('PRAGMA wal_checkpoint(PASSIVE)')}catch(e){} // v79: TRUNCATE bloqueava escritas
 fs.copyFile(DB_PATH,tmp,copyErr=>{if(copyErr){backupRunning=false;persistence.last_backup_error=copyErr.message;scheduleDbBackup(30000);return}startSnapshotUpload(tmp,candidate)});return;
 function startSnapshotUpload(tmp,candidate){execFile(process.execPath,[path.join(__dirname,'postgres-snapshot.js'),'backup',tmp,String(candidate)],
  {env:process.env,timeout:120000},(err,stdout,stderr)=>{
   backupRunning=false;try{fs.unlinkSync(tmp)}catch(e){}
   if(err){
    const detail=cleanPgDetail(stderr)||cleanPgDetail(err.message)||'falha de backup sem detalhe';
    persistence.last_backup_error=detail;
    console.error('[persistência] Backup Postgres falhou:',detail);
    if(/geração|stale|snapshot bom preservado/i.test(detail)){persistence.backup_blocked=true;return} // não tenta de novo por cima
    scheduleDbBackup(30000);return; // dirty continua true: retry mantém as alterações
   }
   let gen=candidate;try{gen=Number(JSON.parse(String(stdout).trim().split('\n').pop()||'{}').generation)||candidate}catch(e){}
   persistence.generation=gen;persistence.backup_generation=gen;
   persistence.last_backup_at=new Date().toISOString();persistence.last_backup_error=null;
   if(backupPendingDuringRun){backupDirty=true;scheduleDbBackup(500)}else backupDirty=false; // dirty só limpa após sucesso
  })}
}
if(DATABASE_URL){const iv=setInterval(()=>{if(backupDirty)scheduleDbBackup(0)},60000);if(iv.unref)iv.unref();
 for(const sig of['SIGTERM','SIGINT'])process.on(sig,()=>{
  if(!persistence.restore_failed&&!persistence.backup_blocked&&backupDirty){
   try{db.exec('PRAGMA wal_checkpoint(TRUNCATE)')}catch(e){}
   const candidate=Math.max(persistence.generation||0,persistence.backup_generation||0)+1;
   try{execFileSync(process.execPath,[path.join(__dirname,'postgres-snapshot.js'),'backup',DB_PATH,String(candidate)],{env:process.env,timeout:60000})}catch(e){}
  }
  process.exit(0)});}
const DEFAULT_FARES={moto:{label:'Up Moto',base:9.90,included_km:2,per_km:2.50},economico:{label:'Up Economic',base:11.90,included_km:2,per_km:3.20},executivo:{label:'Up Executive',base:14.90,included_km:3,per_km:3.80},viagem:{label:'Up Viagem',base:40.00,included_km:10,per_km:3.50}};
const DEFAULT_FOOD_FEES={moto:{label:'Moto',base:10.00,included_km:10,per_km:0.50},economico:{label:'Economic',base:15.00,included_km:6,per_km:0.50},executivo:{label:'Executive',base:18.00,included_km:6,per_km:0.50},viagem:{label:'Viagem (outra cidade)',base:40.00,included_km:10,per_km:3.50},included_items:3,extra_item_pct:0}; // Up Food: até 3 itens mesma entrega; acima de 3, % por item extra configurável na Gestão (0 = ainda não definido/sem acréscimo)
function foodFeesSafe(){const f=getSet('food_fees');return f&&f.moto&&typeof f.moto==='object'?{...f}:JSON.parse(JSON.stringify(DEFAULT_FOOD_FEES))}
function getSet(k,d){const r=db.prepare('SELECT v FROM settings WHERE k=?').get(k);return r?JSON.parse(r.v):d}
function setSet(k,v){db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,JSON.stringify(v))}
if(!getSet('fares'))setSet('fares',DEFAULT_FARES);
else{const f=getSet('fares');if(f.moto&&f.moto.base===9.9&&f.economico&&f.economico.base===9.9&&f.executivo&&f.executivo.base===15)setSet('fares',DEFAULT_FARES)}
if(getSet('fares_version')!==2){setSet('fares',DEFAULT_FARES);setSet('food_fees',DEFAULT_FOOD_FEES);setSet('fares_version',2)}
// Tarifas v43: Up Economic R$ 11,99 e Up Executive R$ 14,90 (base até 2 km).
// Migra uma vez no banco já publicado, preservando km incluído, km extra e
// demais categorias/configurações; edições futuras da Gestão não são refeitas.
if(getSet('fares_version')!==3){const f=getSet('fares')||JSON.parse(JSON.stringify(DEFAULT_FARES));f.economico={...DEFAULT_FARES.economico,...(f.economico||{}),base:11.99};f.executivo={...DEFAULT_FARES.executivo,...(f.executivo||{}),base:14.90};setSet('fares',f);setSet('fares_version',3)}
if(getSet('fares_version')!==4){const f=getSet('fares')||JSON.parse(JSON.stringify(DEFAULT_FARES));f.moto={...DEFAULT_FARES.moto,...(f.moto||{}),base:9.90,included_km:2};f.economico={...DEFAULT_FARES.economico,...(f.economico||{}),base:11.90,included_km:2};f.executivo={...DEFAULT_FARES.executivo,...(f.executivo||{}),base:15.00,included_km:3};setSet('fares',f);setSet('fares_version',4)} // v57 tarifas confirmadas 01/01/2027: Moto 9,90/2km, Economic 11,90/2km, Executive 15,00/3km, depois per_km atual
if(getSet('fares_version')!==5){const f=getSet('fares')||JSON.parse(JSON.stringify(DEFAULT_FARES));f.viagem={...DEFAULT_FARES.viagem,...(f.viagem||{}),base:30.00,included_km:10,per_km:4.00};setSet('fares',f);setSet('fares_version',5)} // v61 Viagem outro CEP/cidade: R$30 até 10km, depois R$4/km (confirmado 01/01/2027)
if(getSet('fares_version')!==6){const f=getSet('fares')||JSON.parse(JSON.stringify(DEFAULT_FARES));f.viagem={...DEFAULT_FARES.viagem,...(f.viagem||{}),base:30.00,included_km:10,per_km:3.50};setSet('fares',f);const ff=foodFeesSafe();ff.viagem={...DEFAULT_FOOD_FEES.viagem,...(ff.viagem||{}),base:30.00,included_km:10,per_km:3.50};setSet('food_fees',ff);setSet('fares_version',6)} // v1.1 Viagem: R$30 até 10km, km excedente R$3,50 (20km=R$65) confirmado 01/01/2027 21:02; outras tarifas intactas
if(getSet('fares_version')!==7){const f=getSet('fares')||JSON.parse(JSON.stringify(DEFAULT_FARES));f.moto={...DEFAULT_FARES.moto,...(f.moto||{}),base:9.90,included_km:2,per_km:2.50};f.economico={...DEFAULT_FARES.economico,...(f.economico||{}),base:11.90,included_km:2,per_km:3.20};f.executivo={...DEFAULT_FARES.executivo,...(f.executivo||{}),base:14.90,included_km:3,per_km:3.80};f.viagem={...DEFAULT_FARES.viagem,...(f.viagem||{}),base:30.00,included_km:10,per_km:3.50};setSet('fares',f);const ff=foodFeesSafe();ff.viagem={...DEFAULT_FOOD_FEES.viagem,...(ff.viagem||{}),base:30.00,included_km:10,per_km:3.50};setSet('food_fees',ff);setSet('fares_version',7)} // v1.2 tarifas confirmadas 01/01/2027 21:57: Moto 9,90/2km+2,50 Economic 11,90/2km+3,20 Executive 14,90/3km+3,80 Viagem 30/10km+3,50; migra tarifa salva sem apagar dados
if(getSet('fares_version')!==8){const f=getSet('fares')||JSON.parse(JSON.stringify(DEFAULT_FARES));f.viagem={...DEFAULT_FARES.viagem,...(f.viagem||{}),base:40.00,included_km:10,per_km:3.50};setSet('fares',f);const ff=foodFeesSafe();ff.viagem={...DEFAULT_FOOD_FEES.viagem,...(ff.viagem||{}),base:40.00,included_km:10,per_km:3.50};setSet('food_fees',ff);setSet('fares_version',8)} // 1.5 Viagem taxa mínima R$40 até 10km + R$3,50/km excedente (20km=R$75), confirmado 02/01/2027; demais tarifas intactas
// Migração da entrega Up Food por distância: Moto R$10 até 10 km, Economic R$15 e
// Executive R$18 até 6 km, depois R$0,50/km. Aplica uma vez em banco já publicado,
// sem resetar tarifas de corrida; edições futuras da Gestão não são sobrescritas.
if(getSet('food_fees_version')!==2){setSet('food_fees',DEFAULT_FOOD_FEES);setSet('food_fees_version',2)}
// Entrega Up Food para outra cidade = Viagem (mesma métrica da corrida Viagem).
// Migração v3 só acrescenta a categoria, sem resetar valores urbanos editados.
if(getSet('food_fees_version')!==3){const ff=foodFeesSafe();if(!ff.viagem)ff.viagem=DEFAULT_FOOD_FEES.viagem;setSet('food_fees',ff);setSet('food_fees_version',3)}
// Nomes exibidos das categorias (30/12/2026): Up Economic / Up Executive.
// Só normaliza os rótulos salvos; chaves internas (economico/executivo) e
// valores de tarifa editados na Gestão ficam intactos.
{const f=getSet('fares');let changed=false;for(const k of['moto','economico','executivo','viagem'])if(f&&f[k]&&f[k].label!==DEFAULT_FARES[k].label){f[k].label=DEFAULT_FARES[k].label;changed=true}
 // Up Moto começa em R$ 9,90 (antes R$ 9,89); Economic/Executive e km extras intactos.
 if(f&&f.moto&&f.moto.base===9.89){f.moto.base=9.90;changed=true}if(changed)setSet('fares',f);
 const ff=foodFeesSafe();changed=false;for(const k of['moto','economico','executivo','viagem'])if(ff[k]&&ff[k].label!==DEFAULT_FOOD_FEES[k].label){ff[k].label=DEFAULT_FOOD_FEES[k].label;changed=true}if(changed)setSet('food_fees',ff)}
const FOOD_PLATFORM_PCT=5;
const FOOD_MIN_ORDER=19.90; // pedido mínimo em comida, antes da entrega
const FOOD_CASHBACK_MIN=49.90;
const VEHICLE_MAX_AGE_YEARS=20;const VEHICLE_IMMEDIATE_MAX_AGE_YEARS=15;const APP_VERSION='1.5'; // versão pública (health/app/site/manifest/cache); cada atualização sobe a versão (1.1, 1.2...) para a troca instantânea de cache/service worker — carros até 20 anos, em boas condições, seguro e ar-condicionado (etiqueta de revisão opcional)
const DRIVER_SIGNUP_FEE=49.99;const DRIVER_SIGNUP_FEE_DAYS=5;const DRIVER_SIGNUP_FEE_ENABLED=false; // v68: taxa inicial NÃO é cobrada agora; só após as lojas
const DRIVER_REFERRAL_HOURS=24; // taxa cadastral inicial do motorista (primeiro cadastro), para a central // compra a partir de R$ 49,90 gera 15% de desconto do estabelecimento na próxima compra
if(!getSet('food_split')||getSet('food_split').plataforma!==5)setSet('food_split',{restaurante:95,plataforma:5,entregador:'taxa_entrega_separada'});
if(getSet('cashback_pct')===undefined||getSet('cashback_pct')===null)setSet('cashback_pct',5);
if(!getSet('service_locks'))setSet('service_locks',defaultServiceLocks()); // Food/Shopping/Delivery travados por padrão
// Fase inicial dos primeiros motoristas (30/12/2026): cadastro/aprovação só com
// fotos/PDF dos documentos do motorista e do veículo; vídeo/fotos do carro
// continuam disponíveis, mas opcionais. Gestão 0001 pode desligar depois.
if(getSet('driver_initial_phase_documents_only')===undefined||getSet('driver_initial_phase_documents_only')===null)setSet('driver_initial_phase_documents_only',true);
function driverRegistrationConfig(){return{initial_phase_documents_only:true,vehicle_media_required:false,vehicle_media_optional:true,documentos_obrigatorios:['CNH (foto ou PDF)','documento do veículo (foto ou PDF)'],video_fotos_carro:'opcional',aprovacao_imediata:{idade_maxima_anos:VEHICLE_IMMEDIATE_MAX_AGE_YEARS,foto_veiculo_obrigatoria:false,video360_obrigatorio:false,analise_ia_local_gratuita:true,ia_externa:false,custo:false},economic_idade_maxima_anos:VEHICLE_MAX_AGE_YEARS,aprovacao_manual_sem_foto_video:true}}
function vehicleMediaInfo(x){x=x||{};const type=String(x.vehicle_media_type||x.type||'');let photo=+x.vehicle_photo_count||+x.photo_count||+x.foto_count||0;let video=+x.vehicle_video360_count||+x.video360_count||+x.video_count||0;const count=+x.vehicle_media_count||+x.count||0;if(!photo&&/foto/.test(type))photo=count||1;if(!video&&/video/.test(type))video=1;return{photo_count:photo,video360_count:video,photo_plate:normPlate(x.vehicle_photo_plate||x.photo_plate||(/foto/.test(type)?(x.vehicle_media_plate||x.plate):'')),video360_plate:normPlate(x.vehicle_video360_plate||x.video360_plate||(/video/.test(type)?(x.vehicle_media_plate||x.plate):'')),plate:normPlate(x.vehicle_media_plate||x.plate||x.photo_plate||x.video360_plate)}}
function immediateApprovalInfo(d){const age=d.vehicle_year?new Date().getFullYear()-d.vehicle_year:null;const m=vehicleMediaInfo(d);const reasons=[];if(age==null)reasons.push('ano do veículo não informado');else if(age>VEHICLE_IMMEDIATE_MAX_AGE_YEARS)reasons.push('veículo com mais de 15 anos: sem aprovação na hora; análise manual Up Economic até 20 anos');if(age!=null&&age>VEHICLE_MAX_AGE_YEARS)reasons.push('veículo com mais de 20 anos');const plates=[m.photo_plate,m.video360_plate,m.plate].filter(Boolean);if(plates.some(x=>x!==normPlate(d.plate)))reasons.push('placa da foto/vídeo 360° diverge do documento');return{eligible:reasons.length===0,idade_veiculo_anos:age,idade_maxima_anos:VEHICLE_IMMEDIATE_MAX_AGE_YEARS,foto_enviada:m.photo_count>0,video360_enviado:m.video360_count>0,foto_obrigatoria:false,video360_obrigatorio:false,motivos_bloqueio_imediato:reasons,analise_ia_local:d.vehicle_ai_analysis||null}}
const hash=s=>crypto.scryptSync(String(s),'uptop-brasil-salt-v1',32).toString('hex');
const tok=()=>crypto.randomBytes(24).toString('hex');
const TIME_ZONE='America/Sao_Paulo';
const now=()=>new Date().toISOString();
const BR_FMT=new Intl.DateTimeFormat('pt-BR',{timeZone:TIME_ZONE,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}); const fmtBR=iso=>iso?BR_FMT.format(new Date(iso)):null;
const serverTime=()=>{const d=new Date(),t=d.toISOString();return{server_time:t,server_time_ms:d.getTime(),server_date_br:fmtBR(t).slice(0,10),server_time_br:fmtBR(t),timezone:TIME_ZONE}};
const money=n=>Math.round(n*100)/100;
function crc16(str){let crc=0xFFFF;for(let i=0;i<str.length;i++){crc^=str.charCodeAt(i)<<8;for(let j=0;j<8;j++)crc=(crc&0x8000)?((crc<<1)^0x1021):(crc<<1);crc&=0xFFFF}return crc.toString(16).toUpperCase().padStart(4,'0')}
const emv=(id,v)=>id+String(v.length).padStart(2,'0')+v;
const normPix=(s,max)=>String(s||'UP TOP BRASIL').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9 ]/g,'').trim().toUpperCase().slice(0,max)||'UP TOP BRASIL';
function validPixKey(key){key=String(key||'').trim();if(!key)return false;if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))return true;if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key))return true;const d=key.replace(/\D/g,'');if(key.startsWith('+')&&d.length>=12&&d.length<=13)return true;if(d.length===14)return true;if(d.length!==11)return false;if(/^(\d)\1+$/.test(d))return false;let s=0;for(let i=0;i<9;i++)s+=+d[i]*(10-i);let r=(s*10)%11;if(r===10)r=0;if(r!==+d[9])return false;s=0;for(let i=0;i<10;i++)s+=+d[i]*(11-i);r=(s*10)%11;if(r===10)r=0;return r===+d[10]}
function pixPayload({key,name,city,amount,description,txid}){const mai=emv('00','br.gov.bcb.pix')+emv('01',String(key).trim())+(description?emv('02',normPix(description,50)):'');
 let p=emv('00','01')+emv('26',mai)+emv('52','0000')+emv('53','986')+(amount>0?emv('54',Number(amount).toFixed(2)):'')+emv('58','BR')+emv('59',normPix(name,25))+emv('60',normPix(city||'BRASIL',15))+emv('62',emv('05',String(txid||'UPTOP').replace(/[^A-Za-z0-9]/g,'').slice(0,25)||'UPTOP'))+'6304';return p+crc16(p)}
async function pixQr(payload){if(!QRCode||!payload)return null;try{return await QRCode.toDataURL(payload,{width:320,margin:2})}catch(e){return null}}
async function pixChat(rideId,payload,amount,who){const qr=await pixQr(payload);db.prepare('INSERT INTO messages(ride_id,sender,sender_id,text,kind,payload,created_at) VALUES(?,?,?,?,?,?,?)').run(rideId,'sistema',0,`Pix ${money(amount).toFixed(2)} para ${who}: escaneie o QR Code ou copie e cole no seu banco.`,'pix',JSON.stringify({pix_payload:payload,amount:money(amount),qr}),now());return qr}
function haversine(a,b,c,d){const R=6371,r=x=>x*Math.PI/180;const h=Math.sin(r(c-a)/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(r(d-b)/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
function price(cat,km){const f=getSet('fares')[cat];if(!f)throw new Error('categoria inválida');return money(f.base+Math.max(0,km-f.included_km)*f.per_km)}
// Taxímetro sincronizado: servidor acumula a distância do GPS do motorista
// durante a viagem (em_viagem) e calcula o preço pela mesma tarifa; motorista
// e passageiro leem o mesmo valor. Filtra tremida do GPS (<5 m) e saltos.
function offlineTrailKm(ride,body){
 const trail=body&&Array.isArray(body.gps_trail)?body.gps_trail.slice(-600):[];if(trail.length<2)return 0;
 const started=ride.taximeter_started_at?new Date(ride.taximeter_started_at).getTime()-60000:0;let total=0,prev=null;
 for(const raw of trail){const pt={lat:+raw.lat,lng:+raw.lng,at:+raw.at||new Date(raw.at_iso||raw.time||0).getTime()};if(!validGps(pt.lat,pt.lng)||!Number.isFinite(pt.at)||pt.at<started||pt.at>Date.now()+5*60000)continue;if(prev){const dist=haversine(prev.lat,prev.lng,pt.lat,pt.lng),dt=(pt.at-prev.at)/1000;if(dt>=1&&dist>=0.015&&dist<=2&&dist/(dt/3600)<=140)total+=dist}prev=pt}
 return money(total);
}
function serverFinalKm(ride,body){
 const est=Math.max(0,+ride.est_km||0),tax=Math.max(0,+ride.taximeter_km||0);
 if(ride.taximeter_started_at){const cap=est>0?est:Math.max(tax,offlineTrailKm(ride,body));return money(Math.min(Math.max(tax,offlineTrailKm(ride,body)),cap))} // 1.5 offline: trilha GPS do aparelho validada, final nunca passa da media das rotas cotada
 return money(est);
}
const CALL_ACCEPT_GRACE_MS=45000;
function acceptGraceValid(ride,driverId,body){
 if(!ride||+ride.call_grace_driver_id!==+driverId||!ride.call_grace_started_at)return false;
 const started=new Date(ride.call_grace_started_at).getTime(),deadline=started+CALL_DRIVER_MS,until=ride.call_grace_until?new Date(ride.call_grace_until).getTime():deadline+CALL_ACCEPT_GRACE_MS;
 if(Date.now()>until)return false;
 const tappedRaw=body&&(body.accept_tapped_at||body.tapped_at);const tapped=typeof tappedRaw==='number'?tappedRaw:(tappedRaw?new Date(tappedRaw).getTime():NaN);
 if(Number.isFinite(tapped))return tapped>=started-2000&&tapped<=deadline+3000;
 return Date.now()<=deadline+10000; // sem carimbo do toque, só tolerância curta de rede
}
function activeRideForPassenger(uid){
 let rows=db.prepare("SELECT * FROM rides WHERE passenger_id=? AND status IN('buscando','chamando','sem_motorista','aceita','em_viagem','aguardando_pagamento') ORDER BY id DESC").all(uid);
 rows=rows.map(r=>expireStaleRideCall(r)).filter(r=>['buscando','chamando','sem_motorista','aceita','em_viagem','aguardando_pagamento'].includes(r.status));
 return rows[0]||null;
}
function pubTaximeter(r){if(!r)return null;const running=r.status==='em_viagem'&&!!r.taximeter_started_at;const rawKm=running?money(r.taximeter_km||0):0,capKm=+r.est_km>0?+r.est_km:rawKm,km=running?money(Math.min(rawKm,capKm)):0;return{ride_id:r.id,running,km,price:running?price(r.category,km):0,category:r.category,started_at:running?r.taximeter_started_at:null,updated_at:running?r.taximeter_at:null}} // v1.3 taxímetro sempre zerado fora de viagem (cancelar/finalizar/recusar/expirar/reabrir): exibição R$0,00/0km; valor final fica em final_price/final_km
function startTaximeter(ride,drv){const t=now();db.prepare('UPDATE rides SET taximeter_km=0,taximeter_price=?,taximeter_lat=?,taximeter_lng=?,taximeter_at=?,taximeter_started_at=? WHERE id=?').run(price(ride.category,0),drv&&Number.isFinite(+drv.lat)?+drv.lat:null,drv&&Number.isFinite(+drv.lng)?+drv.lng:null,t,t,ride.id);return pubTaximeter(db.prepare('SELECT * FROM rides WHERE id=?').get(ride.id))}
function resetTaximeter(rideId){db.prepare('UPDATE rides SET taximeter_km=0,taximeter_price=NULL,taximeter_lat=NULL,taximeter_lng=NULL,taximeter_at=NULL,taximeter_started_at=NULL WHERE id=?').run(rideId)}
// 1.5 seguranca: timeline persistida da corrida (entra no snapshot Postgres
// junto do banco inteiro). Nome/placa/matricula gravados no evento para o
// historico continuar consultavel mesmo se o cadastro mudar depois.
const RIDE_EVENT_LABELS={chamada_criada:'Chamada criada',motorista_aceitou:'Motorista aceitou',passageiro_entrou:'Passageiro entrou no carro',deslocou:'Deslocou com o passageiro',chegou_destino:'Chegou ao destino',cancelada:'Corrida cancelada',destino_alterado:'Destino alterado',aguardando_pagamento:'Aguardando pagamento',cliente_aceitou_valor:'Cliente aceitou o valor',corrida_paga:'Corrida paga e finalizada',taxa_cancelamento_pendente:'Taxa de cancelamento pendente',taxa_cancelamento_paga_central:'Taxa de cancelamento paga à central',taxa_cancelamento_repassada_motorista:'Taxa de cancelamento repassada ao motorista'};
function recordRideEvent(ride,type,opts={}){try{
 const r=typeof ride==='object'&&ride?ride:db.prepare('SELECT * FROM rides WHERE id=?').get(ride);if(!r)return null;
 const d=r.driver_id?db.prepare('SELECT id,name,matricula,plate,lat,lng FROM drivers WHERE id=?').get(r.driver_id):null;
 const ps=r.passenger_id?db.prepare('SELECT id,name,lat,lng FROM passengers WHERE id=?').get(r.passenger_id):null;
 const lat=opts.lat!=null&&Number.isFinite(+opts.lat)?+opts.lat:(d&&Number.isFinite(+d.lat)?+d.lat:(Number.isFinite(+r.olat)?+r.olat:null));
 const lng=opts.lng!=null&&Number.isFinite(+opts.lng)?+opts.lng:(d&&Number.isFinite(+d.lng)?+d.lng:(Number.isFinite(+r.olng)?+r.olng:null));
 const plat=opts.passenger_lat!=null&&Number.isFinite(+opts.passenger_lat)?+opts.passenger_lat:(ps&&Number.isFinite(+ps.lat)?+ps.lat:null);
 const plng=opts.passenger_lng!=null&&Number.isFinite(+opts.passenger_lng)?+opts.passenger_lng:(ps&&Number.isFinite(+ps.lng)?+ps.lng:null);
 const info=db.prepare('INSERT INTO ride_tracking_events(ride_id,event_type,actor_role,actor_id,driver_id,passenger_id,driver_name,driver_matricula,plate,passenger_name,lat,lng,passenger_lat,passenger_lng,origin,dest,origin_city,origin_uf,status,km,note,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  .run(r.id,type,opts.actor_role||null,opts.actor_id??null,r.driver_id||null,r.passenger_id||null,d?d.name:null,d?d.matricula:null,d?d.plate:null,ps?ps.name:null,lat,lng,plat,plng,r.origin||null,r.dest||null,r.origin_city||null,r.origin_uf||null,opts.status||r.status,opts.km!=null?money(opts.km):(r.final_km??r.taximeter_km??null),opts.note||null,now());
 return info.lastInsertRowid}catch(e){return null}}
function recordRideMovement(ride,lat,lng,actorRole){try{
 if(!ride||ride.status!=='em_viagem'||!validGps(lat,lng))return null;
 const last=db.prepare("SELECT * FROM ride_tracking_events WHERE ride_id=? AND event_type IN('passageiro_entrou','deslocou') ORDER BY id DESC").get(ride.id);
 if(last&&Number.isFinite(+last.lat)&&Number.isFinite(+last.lng)){
  const dist=haversine(+last.lat,+last.lng,+lat,+lng);
  const age=last.created_at?Date.now()-new Date(last.created_at).getTime():0;
  if(dist<0.1&&!(age>=60000&&dist>=0.025))return null; // sem inflar o banco a cada heartbeat
 }
 return recordRideEvent(ride,'deslocou',{actor_role:actorRole||'motorista',actor_id:ride.driver_id,lat,lng,km:ride.taximeter_km})}catch(e){return null}}
const ADMIN_CANCEL_ACTIVE=['buscando','chamando','sem_motorista','aceita','em_viagem'];
function cancelRideByAdmin(ride,note){
 const r=typeof ride==='object'&&ride?ride:db.prepare('SELECT * FROM rides WHERE id=?').get(ride);
 if(!r||!ADMIN_CANCEL_ACTIVE.includes(r.status))return null;
 db.prepare("UPDATE rides SET status='cancelada',cancelled_by='gestao_central',cancelled_at=?,cancellation_fee=NULL,cancellation_fee_status=NULL,queue='[]',call_driver_started_at=NULL,call_grace_driver_id=NULL,call_grace_started_at=NULL,call_grace_until=NULL WHERE id=?").run(now(),r.id);
 resetTaximeter(r.id);
 try{db.prepare('INSERT INTO messages(ride_id,sender,sender_id,text,created_at) VALUES(?,?,?,?,?)').run(r.id,'sistema',0,'Corrida cancelada pela administração, sem taxa. Motorista e passageiro liberados.',now())}catch(e){}
 recordRideEvent(r.id,'cancelada',{actor_role:'gestao_central',actor_id:0,status:'cancelada',note:note||'cancelada pela administração, sem taxa'});
 scheduleDbBackup(500);
 return db.prepare('SELECT * FROM rides WHERE id=?').get(r.id);
}
// Migração única 02/01/2027: corrida teste ativa da passageira Gildomária
// Mendes com o motorista administrador 0001 (Cleilton) é cancelada pela
// administração, sem taxa/pendência, liberando os dois. Só essa corrida;
// nenhuma corrida de outro motorista/passageiro é tocada. Flag garante 1x.
function cancelCentralDriverTestRideOnce(){
 if(getSet('admin_cancel_gildomaria_0001_20270102_v1'))return 0;
 let n=0;
 const drv=db.prepare('SELECT id FROM drivers WHERE matricula=1').get();
 if(drv){
  const rides=db.prepare(`SELECT r.* FROM rides r JOIN passengers ps ON ps.id=r.passenger_id
   WHERE r.id=45 AND r.driver_id=? AND r.status IN ('buscando','chamando','sem_motorista','aceita','em_viagem')
   AND lower(ps.name) LIKE '%gildom%' ORDER BY r.id`).all(drv.id);
  for(const r of rides){if(cancelRideByAdmin(r,'cancelada pela administração — corrida teste 45 Gildomária Mendes x motorista 0001, sem taxa'))n++}
 }
 setSet('admin_cancel_gildomaria_0001_20270102_v1',true);
 if(n)scheduleDbBackup(500);
 return n;
}
function pubRideEvent(e,centralAdminView=false){return{...e,passenger_name:centralAdminView?e.passenger_name:null,label:RIDE_EVENT_LABELS[e.event_type]||e.event_type,created_at_br:fmtBR(e.created_at)}}
function rideTrackingTimeline(rideId,centralAdminView=false){return db.prepare('SELECT * FROM ride_tracking_events WHERE ride_id=? ORDER BY id').all(rideId).map(e=>pubRideEvent(e,centralAdminView))}
// 1.5 fluxo final: finalizar viagem != corrida paga. Split/cashback/pontos/
// fechamento so depois que o cliente aceita o valor e o motorista marca paga.
function applyRidePaid(rideId,actorRole,actorId){
 const ride=db.prepare('SELECT * FROM rides WHERE id=?').get(rideId);if(!ride||ride.status!=='aguardando_pagamento'||!ride.payment_accepted_at)return null;
 const km=+ride.final_km||0,gross=money((+ride.final_price||0)+(+ride.cashback_used||0));
 const earned=money(Math.min(gross*getSet('cashback_pct')/100,30));
 db.prepare('UPDATE passengers SET cashback=?,points=points+? WHERE id=?').run(earned,km,ride.passenger_id);
 const drv=ride.driver_id?db.prepare('SELECT * FROM drivers WHERE id=?').get(ride.driver_id):null;
 const partner=ride.partner_id?db.prepare('SELECT * FROM partners WHERE id=?').get(ride.partner_id):partnerOfDriver(drv);
 const t=now();
 db.prepare(`UPDATE rides SET status='finalizada',cashback_earned=?,points=?,driver_share=?,guarantee=?,platform_share=?,legal_share=?,partner_id=?,partner_share=?,pix_status=CASE WHEN pix_payload IS NOT NULL THEN 'confirmado' ELSE pix_status END,paid_at=?,paid_marked_by=?,finished_at=?,taximeter_km=0,taximeter_price=NULL,taximeter_lat=NULL,taximeter_lng=NULL,taximeter_at=NULL,taximeter_started_at=NULL WHERE id=?`)
  .run(earned,km,money(gross*.83),money(gross*.05),money(gross*(partner?.05:.10)),money(gross*.02),partner?partner.id:null,partner?money(gross*.05):0,t,actorRole||'motorista',t,ride.id);
 bumpDriverStat(ride.driver_id,'services_finished');
 recordRideEvent(ride.id,'corrida_paga',{actor_role:actorRole||'motorista',actor_id:actorId??ride.driver_id,km,note:'valor '+money(ride.final_price)});
 processDailyClosings();
 return db.prepare('SELECT * FROM rides WHERE id=?').get(ride.id)}
function cancellationFeeFor(category){const f=getSet('fares')[category];return f?money(f.base/2):0} // 50% da taxa inicial: moto 4,95 economico 5,95 executivo 7,45 viagem 20,00
function passengerPendingPayment(uid){const r=db.prepare("SELECT * FROM rides WHERE passenger_id=? AND (status='aguardando_pagamento' OR (status='cancelada' AND cancellation_fee_status='pendente')) ORDER BY id").get(uid);if(!r)return null;
 if(r.status==='cancelada')return{ride_id:r.id,tipo:'taxa_cancelamento',valor:r.cancellation_fee,final_price:r.cancellation_fee,payment_method:paymentMethod(r.payment_method)||'pix',payment_accepted:false,origin:r.origin,dest:r.dest,desde:r.cancelled_at,desde_br:fmtBR(r.cancelled_at),inadimplente:true,central:PUBLIC_CONTACT,orientacao:'Você está inadimplente na plataforma por taxa de cancelamento pendente. Pague para a central, que repassa integralmente ao motorista, e regularize junto à central para solicitar corrida novamente.'};
 return{ride_id:r.id,valor:r.final_price,final_price:r.final_price,payment_method:paymentMethod(r.payment_method)||'pix',payment_accepted:!!r.payment_accepted_at,origin:r.origin,dest:r.dest,desde:r.trip_finished_at,desde_br:fmtBR(r.trip_finished_at),inadimplente:true,central:PUBLIC_CONTACT,orientacao:'Você está inadimplente na plataforma por corrida com pagamento pendente. Ligue para a central e regularize junto à central para solicitar corrida novamente.'}}
function updateTaximeter(driverId,lat,lng){
 if(!validGps(lat,lng))return null;
 const ride=db.prepare("SELECT * FROM rides WHERE driver_id=? AND status='em_viagem' ORDER BY id DESC").get(driverId);
 if(!ride)return null;
 let km=+ride.taximeter_km||0;
 if(Number.isFinite(+ride.taximeter_lat)&&ride.taximeter_lat!==null&&Number.isFinite(+ride.taximeter_lng)&&ride.taximeter_lng!==null){
  const dist=haversine(+ride.taximeter_lat,+ride.taximeter_lng,+lat,+lng);
  const dt=ride.taximeter_at?Math.max(1,(Date.now()-new Date(ride.taximeter_at).getTime())/1000):10;
  const kmh=dist/(dt/3600);
  if(dist>=0.015&&dist<=1&&kmh<=140)km=money(km+dist); // v1.2: ignora tremida de GPS <15m (inflava km/preço)
 }
 const t=now(),capKm=+ride.est_km>0?+ride.est_km:km,pr=price(ride.category,Math.min(km,capKm)); // taximetro exibido/cobrado limitado a media cotada
 db.prepare('UPDATE rides SET taximeter_km=?,taximeter_price=?,taximeter_lat=?,taximeter_lng=?,taximeter_at=? WHERE id=?').run(km,pr,+lat,+lng,t,ride.id);recordRideMovement({...ride,taximeter_km:km},lat,lng,'motorista');
 return pubTaximeter(db.prepare('SELECT * FROM rides WHERE id=?').get(ride.id));
}
function foodFees(){const f=getSet('food_fees');return f&&f.moto&&typeof f.moto==='object'?f:DEFAULT_FOOD_FEES}
function deliveryPrice(cat,km,itemsCount){const cfg=foodFees();let f=cfg[cat];if(cat==='viagem'){const vf=(getSet('fares')||{}).viagem||{};f={label:'Viagem (outra cidade)',base:vf.base??f?.base??60,included_km:vf.included_km??f?.included_km??15,per_km:vf.per_km??f?.per_km??4}}if(!f)throw new Error('categoria de entrega inválida');const dist=money(Math.max(0,+km||0)),count=Math.max(1,Math.floor(+itemsCount||1)),includedItems=Math.max(0,Math.floor(+cfg.included_items||3)),extraPct=Math.max(0,+cfg.extra_item_pct||0);const kmExtra=money(Math.max(0,dist-(+f.included_km||0))*(+f.per_km||0));const subtotal=money((+f.base||0)+kmExtra);const extraItems=Math.max(0,count-includedItems);const itemsExtra=money(subtotal*extraItems*extraPct/100);return{category:cat,label:f.label||cat,km:dist,base:money(+f.base||0),included_km:+f.included_km||0,per_km:+f.per_km||0,km_extra:kmExtra,items_count:count,included_items:includedItems,extra_items:extraItems,extra_item_pct:extraPct,items_extra:itemsExtra,fee:money(subtotal+itemsExtra)}}

const normCityName=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
// Entrega Up Food: outra cidade entra como Viagem. Detecção, nesta ordem:
// 1) cidade/UF da entrega informada x cidade/UF cadastrada do estabelecimento;
// 2) cidade/UF escrita no endereço (ex.: "Chapecó/SC"); endereço com a cidade do
//    estabelecimento = urbana; 3) sem cidade identificável, distância: acima de
//    20 km trata como intermunicipal (conservador p/ não cobrar Viagem em entrega
//    urbana comum); até 20 km mantém a categoria urbana escolhida.
function foodDeliveryCategory(rest,requested,km,clientCity,clientUf,address){
 const req=['moto','economico','executivo'].includes(requested)?requested:'moto';
 const restCity=normCityName(rest&&rest.city),cliCity=normCityName(clientCity);
 const ufDiff=clientUf&&rest&&rest.uf&&String(clientUf).trim().toUpperCase()!==String(rest.uf).trim().toUpperCase();
 if(cliCity&&restCity)return (cliCity!==restCity||ufDiff)?{category:'viagem',intermunicipal:true,detected_by:'cidade_entrega'}:{category:req,intermunicipal:false,detected_by:'cidade_entrega'};
 const addr=String(address||'');
 if(restCity&&normCityName(addr).includes(restCity))return{category:req,intermunicipal:false,detected_by:'endereco'};
 const m=addr.match(/([^,;]{2,60})[\/-]\s*([A-Za-z]{2})\s*$/);
 if(m&&restCity){const parsed=normCityName(m[1].replace(/^\d+\s*/,''));
  if(parsed&&parsed!==restCity)return{category:'viagem',intermunicipal:true,detected_by:'endereco'};
  if(parsed===restCity)return{category:req,intermunicipal:false,detected_by:'endereco'};}
 if((+km||0)>20)return{category:'viagem',intermunicipal:true,detected_by:'distancia'};
 return{category:req,intermunicipal:false,detected_by:'distancia'};
}
const fmtKmBR=km=>new Intl.NumberFormat('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(+km||0)+' km';
const fmtMoneyBR=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(+v||0);

// ===== Entrega Up Food: rotas pelo mapa (OSRM gratuito) e média =====
// Regra 30/12/2026: havendo duas ou mais rotas estabelecimento -> cliente,
// calcula cada rota e usa a MÉDIA (distância média e valor médio resultante
// das tarifas vigentes). Independente da rota que o entregador seguir, ele
// ganha a média — e é esse mesmo valor que o cliente confirma antes de pagar.
// Sem OSRM (rede fora, timeout, sem rota), cai para a distância em linha
// reta de antes, sem quebrar o pedido. OSRM_BASE_URL permite trocar a
// instância (ex.: OSRM próprio em escala); FOOD_ROUTE_ROUTING=off desliga.
const OSRM_BASE_URL=String(process.env.OSRM_BASE_URL||'https://router.project-osrm.org').replace(/\/+$/,'');
const OSRM_TIMEOUT_MS=Math.min(10000,Math.max(500,+process.env.OSRM_TIMEOUT_MS||3500));
const foodRouteCache=new Map(); // mesma origem/destino: estimativa e pedido usam as mesmas rotas
function parseJsonArray(v){try{const a=JSON.parse(v||'[]');return Array.isArray(a)?a:[]}catch(e){return[]}}
function avgMoney(vals){return vals.length?money(vals.reduce((a,v)=>a+(+v||0),0)/vals.length):0}
function deliveryPriceRoutes(cat,routeKms,itemsCount){
 const kms=(Array.isArray(routeKms)&&routeKms.length?routeKms:[0]).map(k=>money(Math.max(0,+k||0)));
 const priced=kms.map(k=>deliveryPrice(cat,k,itemsCount));
 const first=priced[0];
 return{...first,km:avgMoney(kms),base:avgMoney(priced.map(x=>x.base)),km_extra:avgMoney(priced.map(x=>x.km_extra)),
  items_extra:avgMoney(priced.map(x=>x.items_extra)),fee:avgMoney(priced.map(x=>x.fee)),
  route_count:kms.length,route_kms:kms,route_fees:priced.map(x=>x.fee),route_avg_km:avgMoney(kms)}}
async function foodRouteKms(fromLat,fromLng,toLat,toLng){
 const straight=haversine(fromLat,fromLng,toLat,toLng);
 const fallback={kms:[],source:'fallback_distancia',straight_km:money(straight)};
 if(String(process.env.FOOD_ROUTE_ROUTING||'').toLowerCase()==='off')return fallback;
 if(![fromLat,fromLng,toLat,toLng].every(v=>Number.isFinite(+v))||Math.abs(fromLat)>90||Math.abs(toLat)>90||Math.abs(fromLng)>180||Math.abs(toLng)>180)return fallback;
 const key=[fromLat,fromLng,toLat,toLng].map(v=>(+v).toFixed(6)).join(',');
 const hit=foodRouteCache.get(key);
 if(hit&&Date.now()-hit.at<10*60000)return hit.value;
 let value=fallback;
 try{
  const url=OSRM_BASE_URL+'/route/v1/driving/'+fromLng+','+fromLat+';'+toLng+','+toLat+'?alternatives=3&overview=false&steps=false';
  const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),OSRM_TIMEOUT_MS);
  let j=null;
  try{const r=await fetch(url,{signal:ctl.signal,headers:{'User-Agent':'UpTopBrasil/1.0 (entrega Up Food; rotas OSRM)'}});
   if(r.ok)j=await r.json();}finally{clearTimeout(timer)}
  const kms=[];
  for(const route of((j&&j.routes)||[]).slice(0,3)){
   const km=money((+route.distance||0)/1000);
   if(!Number.isFinite(km)||km<0)continue;
   // Sanidade: rota absurda p/ a distância reta (snap errado) é descartada.
   if(km>straight*4+50)continue;
   if(kms.some(k=>Math.abs(k-km)<0.01))continue; // alternativa duplicada não pesa na média
   kms.push(km);
  }
  kms.sort((a,b)=>a-b);if(kms.length)value={kms,source:kms.length>1?'osrm_alternativas_media':'osrm_rota_unica',straight_km:money(straight)};
 }catch(e){value=fallback}
 if(foodRouteCache.size>500)foodRouteCache.clear();
 foodRouteCache.set(key,{at:Date.now(),value});
 return value;
}
// Cotação da entrega: rotas do mapa -> média -> categoria (Viagem outra
// cidade pela distância média) -> tarifa vigente sobre cada rota, média final.
async function foodDeliveryQuote(rest,requestedCat,lat,lng,itemsCount,city,uf,address){
 const routes=await foodRouteKms(+rest.lat,+rest.lng,+lat,+lng);
 const kms=routes.kms.length?routes.kms:[routes.straight_km];
 const avgKm=avgMoney(kms);
 const det=foodDeliveryCategory(rest,requestedCat,avgKm,city,uf,address);
 const d=deliveryPriceRoutes(det.category,kms,itemsCount);
 return{...d,category:det.category,intermunicipal:det.intermunicipal,detected_by:det.detected_by,
  route_source:routes.source,straight_km:routes.straight_km};
}
// Corrida do passageiro: preço do cliente pela rota das vias (GPS -> destino)
// no OSRM gratuito, com tempo estimado da rota. Sem OSRM/timeout/sem rota,
// cai para a linha reta sem travar a cotação/chamada.
const rideRouteCache=new Map();
async function rideRouteQuote(fromLat,fromLng,toLat,toLng){
 const straight=haversine(fromLat,fromLng,toLat,toLng);
 const fallback={km:money(straight),straight_km:money(straight),duration_min:null,distance_source:'fallback_linha_reta'};
 if(String(process.env.RIDE_ROUTE_ROUTING||'').toLowerCase()==='off')return fallback;
 if(![fromLat,fromLng,toLat,toLng].every(v=>Number.isFinite(+v))||Math.abs(fromLat)>90||Math.abs(toLat)>90||Math.abs(fromLng)>180||Math.abs(toLng)>180)return fallback;
 const key=[fromLat,fromLng,toLat,toLng].map(v=>(+v).toFixed(6)).join(',');
 const hit=rideRouteCache.get(key);
 if(hit&&Date.now()-hit.at<10*60000)return hit.value;
 let value=fallback;
 try{
  const url=OSRM_BASE_URL+'/route/v1/driving/'+fromLng+','+fromLat+';'+toLng+','+toLat+'?alternatives=2&overview=false&steps=false';
  const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),OSRM_TIMEOUT_MS);
  let j=null;
  try{const r=await fetch(url,{signal:ctl.signal,headers:{'User-Agent':'UpTopBrasil/1.0 (corrida passageiro; rota economica OSRM)'}});
   if(r.ok)j=await r.json();}finally{clearTimeout(timer)}
  // 1.5 rota economica: havendo rota secundaria, preco usa a MEDIA das duas
  // rotas validas (nunca a mais longa sozinha); rota absurda/snap errado fora.
  const validRoutes=(j&&Array.isArray(j.routes)?j.routes:[]).map(route=>({km:money((+route.distance||0)/1000),duration:+route.duration||0})).filter(route=>Number.isFinite(route.km)&&route.km>=0&&route.km<=straight*3+50&&route.km>=straight*0.85).sort((a,b)=>a.km-b.km).slice(0,2);
  if(validRoutes.length){
   const routeKms=validRoutes.map(route=>route.km),km=money(routeKms.reduce((a,k)=>a+k,0)/routeKms.length);
   const durationMin=validRoutes[0].duration>0?Math.max(1,Math.ceil(validRoutes[0].duration/60)):null;
   value={km,straight_km:money(straight),duration_min:durationMin,distance_source:validRoutes.length>1?'osrm_media_duas_rotas':'osrm_vias',route_count:validRoutes.length,route_kms:routeKms,route_avg_km:km,route_economic_km:routeKms[0]};
  }
 }catch(e){value=fallback}
 if(rideRouteCache.size>500)rideRouteCache.clear();
 rideRouteCache.set(key,{at:Date.now(),value});
 return value;
}
const SESSION_DAYS=365; // logou uma vez, fica logado: sessão longa, renovada a cada uso
const sessionExpiry=()=>new Date(Date.now()+SESSION_DAYS*86400000).toISOString();
function session(req){const t=(req.headers.authorization||'').replace('Bearer ','');if(!t)return null;const s=db.prepare('SELECT * FROM sessions WHERE token=?').get(t);if(!s)return null;
 // Sessão é daquele aparelho: cada aparelho tem um ID (UUID gerado pelo app,
 // guardado no aparelho; sem IMEI/hardware). Token copiado para outro
 // aparelho é recusado — trocar de aparelho exige login/documento de novo.
 const dev=cleanDeviceId(req.headers['x-device-id']);
 if(s.device_id&&dev!==s.device_id)return null; // v47: sessão com device_id exige o mesmo header; ausente/diferente = 401
 if(s.device_id&&dev===s.device_id){try{db.prepare('UPDATE devices SET last_seen_at=? WHERE role=? AND uid=? AND device_id=?').run(now(),s.role,s.uid,dev)}catch(e){}}
 if(s.expires_at&&new Date(s.expires_at).getTime()<Date.now()){db.prepare('DELETE FROM sessions WHERE token=?').run(t);return null}
 // Renovação deslizante (no máximo 1x/dia por sessão): quem usa nunca cai.
 if(!s.last_seen_at||Date.now()-new Date(s.last_seen_at).getTime()>86400000){
  try{db.prepare('UPDATE sessions SET last_seen_at=?,expires_at=? WHERE token=?').run(now(),sessionExpiry(),t)}catch(e){}}
 return s}
function makeSession(role,uid,device){device=cleanDeviceId(device);const t=tok();db.prepare('INSERT INTO sessions(token,role,uid,device_id,created_at,expires_at,last_seen_at) VALUES(?,?,?,?,?,?,?)').run(t,role,uid,device||'',now(),sessionExpiry(),now());scheduleDbBackup(300);if(device)db.prepare('INSERT INTO devices(role,uid,device_id,created_at,last_seen_at) VALUES(?,?,?,?,?) ON CONFLICT(role,uid,device_id) DO UPDATE SET last_seen_at=excluded.last_seen_at').run(role,uid,device,now(),now());return t}

// ===== v47: segurança/idempotência/travas de serviço =====
// Food/Shopping/Delivery: DESLIGADOS por padrão (produção não seta nada).
// Só reativam (a) pela trava da Gestão 0001 — global, por UF ou por cidade —
// ou (b) em teste local com UPTOP_SERVICES_FOOD_SHOPPING_DELIVERY=enabled.
// Não há toggle por API pública. Configuração/dados salvos nunca são apagados:
// travado = API operável responde 503 e nenhum motorista/entregador é chamado;
// a Gestão continua lendo os dados salvos (overview/mine escopado).
const FOOD_SERVICES_ENV_ENABLED=process.env.UPTOP_SERVICES_FOOD_SHOPPING_DELIVERY==='enabled';
const SERVICE_UNAVAILABLE={error:'Indisponível por enquanto para essa região.',code:'service_unavailable'};
function cleanDeviceId(v){return String(v||'').replace(/[^A-Za-z0-9._-]/g,'').slice(0,80)}
function cleanPlace(v,max){return String(v||'').replace(/[<>"'`\\;(){}[\]]/g,' ').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max||80)}
function cleanText(v,max){return String(v||'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max||160)}
function validCpf(v){const d=String(v||'').replace(/\D/g,'');if(d.length!==11||/^(\d)\1+$/.test(d))return false;let s=0;for(let i=0;i<9;i++)s+=+d[i]*(10-i);let r=(s*10)%11;if(r===10)r=0;if(r!==+d[9])return false;s=0;for(let i=0;i<10;i++)s+=+d[i]*(11-i);r=(s*10)%11;if(r===10)r=0;return r===+d[10]}
function validImageData(v,maxLen){ // antivírus/anti-hack 1.5: só imagem real por assinatura, nunca script/executável disfarçado
 if(typeof v!=='string'||v.length>(maxLen||900000))return false;
 const m=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(v);if(!m)return false;
 let b;try{b=Buffer.from(m[2],'base64')}catch(e){return false}
 if(b.length<12||b.length>700000)return false;
 if(m[1]==='png')return b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47;
 if(m[1]==='jpeg')return b[0]===0xff&&b[1]===0xd8&&b[2]===0xff;
 return b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'}
function validLogo(v){
 if(v==null||v==='')return true;
 if(typeof v!=='string'||v.length>900000||/["'<>\\\s]/.test(v))return false;
 if(v.startsWith('data:'))return validImageData(v);
 try{const u=new URL(v);return u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password}catch(e){return false}
}
const rateBuckets=new Map();
function clientIp(req){const xf=String(req.headers['x-forwarded-for']||'').split(',')[0].trim();return (xf||(req.socket&&req.socket.remoteAddress)||'').slice(0,64)}
function rateLimited(req,bucket,identifier,limit,windowMs){
 const nowMs=Date.now(),key=bucket+'|'+clientIp(req)+'|'+String(identifier||'').toLowerCase().slice(0,120);
 let arr=(rateBuckets.get(key)||[]).filter(t=>nowMs-t<windowMs);
 arr.push(nowMs);rateBuckets.set(key,arr);
 if(rateBuckets.size>5000){for(const [k,v] of rateBuckets)if(!v.length||nowMs-v[v.length-1]>windowMs)rateBuckets.delete(k)}
 return arr.length>limit;
}
function send429(res){return send(res,429,{error:'Muitas tentativas. Aguarde um pouco e tente de novo.',code:'rate_limited'})}
// Idempotência: client_request_id no body OU header x-client-request-id.
// scope inclui ator+ação+recurso; (scope,key) único. Repetição devolve a
// mesma resposta sem reaplicar efeito (corrida/chat/finish/rate/Pix/etc.).
function clientRequestId(req,b){
 const raw=String((b&&b.client_request_id)||req.headers['x-client-request-id']||'').trim();
 return /^[A-Za-z0-9._:-]{8,128}$/.test(raw)?raw:null;
}
function idemLookup(scope,key){
 if(!scope||!key)return null;
 try{const r=db.prepare('SELECT status,response FROM idempotency WHERE scope=? AND idem_key=?').get(scope,key);
  return r?{status:r.status,obj:JSON.parse(r.response)}:null}catch(e){return null}
}
function idemStore(scope,key,status,obj){
 if(!scope||!key)return;
 try{db.prepare('INSERT OR IGNORE INTO idempotency(scope,idem_key,status,response,created_at) VALUES(?,?,?,?,?)')
  .run(scope,key,status,JSON.stringify(obj),now());
  if(Math.random()<0.01)db.prepare("DELETE FROM idempotency WHERE created_at<datetime('now','-30 days')").run();
 }catch(e){}
}
function idemReplay(req,res,scope,b){
 const key=clientRequestId(req,b);if(!key)return false;
 const hit=idemLookup(scope,key);if(!hit)return false;
 send(res,hit.status,{...hit.obj,idempotent_replay:true});return true;
}
function idemSend(req,res,scope,b,status,obj){
 idemStore(scope,clientRequestId(req,b),status,obj);return send(res,status,obj);
}
// Travas por serviço/cidade/UF/global (settings.service_locks). Padrão: tudo travado.
function defaultServiceLocks(){return{food:{enabled_global:false,cities:[],ufs:[]},shopping:{enabled_global:false,cities:[],ufs:[]},delivery:{enabled_global:false,cities:[],ufs:[]}}}
function normalizeServiceLocks(raw){
 const out=defaultServiceLocks();
 if(!raw||typeof raw!=='object')return out;
 for(const svc of Object.keys(out)){
  const v=raw[svc];if(!v||typeof v!=='object')continue;
  out[svc].enabled_global=v.enabled_global===true;
  out[svc].ufs=[...new Set((Array.isArray(v.ufs)?v.ufs:[]).map(x=>String(x||'').trim().toUpperCase()).filter(x=>/^[A-Z]{2}$/.test(x)))].slice(0,27);
  const seen=new Set();
  out[svc].cities=(Array.isArray(v.cities)?v.cities:[]).map(c=>({city:cleanPlace(c&&(c.city||c.name),80),uf:String((c&&c.uf)||'').trim().toUpperCase()})).filter(c=>c.city&&/^[A-Z]{2}$/.test(c.uf)).filter(c=>{const k=normPlace(c.city)+'/'+c.uf;if(seen.has(k))return false;seen.add(k);return true}).slice(0,500);
 }
 return out;
}
function getServiceLocks(){return normalizeServiceLocks(getSet('service_locks'))}
function serviceLockState(service){
 const lock=getServiceLocks()[service]||{enabled_global:false,cities:[],ufs:[]};
 return{...lock,env_enabled:FOOD_SERVICES_ENV_ENABLED,available:FOOD_SERVICES_ENV_ENABLED||lock.enabled_global};
}
function serviceAllowed(service,ctx){
 if(FOOD_SERVICES_ENV_ENABLED)return true;
 const lock=getServiceLocks()[service];if(!lock)return false;
 if(lock.enabled_global)return true;
 const contexts=Array.isArray(ctx)?ctx:(ctx?[ctx]:[]);
 for(const c of contexts){
  if(!c)continue;
  const uf=String(c.uf||'').trim().toUpperCase(),city=cleanPlace(c.city,80);
  if(uf&&lock.ufs.includes(uf))return true;
  if(city&&lock.cities.some(x=>normPlace(x.city)===normPlace(city)&&(!uf||x.uf===uf)))return true;
 }
 return false;
}
function serviceContextsFromBody(b){
 if(!b||typeof b!=='object')return[];
 return[{city:b.city,uf:b.uf},{city:b.pickup_city,uf:b.pickup_uf},{city:b.delivery_city,uf:b.delivery_uf},{city:b.origin_city,uf:b.origin_uf}].filter(c=>c.city||c.uf);
}
function sessionCityContext(sess){
 if(!sess)return[];
 try{
  if(sess.role==='passenger'){const r=db.prepare('SELECT current_city,current_uf FROM passengers WHERE id=?').get(sess.uid);return r?[{city:r.current_city,uf:r.current_uf}]:[]}
  if(sess.role==='driver'){const r=db.prepare('SELECT city,uf,current_city,current_uf FROM drivers WHERE id=?').get(sess.uid);return r?[{city:r.current_city||r.city,uf:r.current_uf||r.uf},{city:r.city,uf:r.uf}]:[]}
  if(sess.role==='restaurant'){const r=db.prepare('SELECT city,uf FROM food_restaurants WHERE id=?').get(sess.uid);return r?[{city:r.city,uf:r.uf}]:[]}
  if(sess.role==='city_manager'){const a=gestaoActor(sess);return a?[{city:a.city?a.city.name:null,uf:a.scope?a.scope.uf:null}]:[]}
 }catch(e){}
 return[];
}
function serviceForPath(p){
 if(p.startsWith('/api/food/'))return'food';
 if(p.startsWith('/api/shopping/'))return'shopping';
 if(p.startsWith('/api/delivery/'))return'delivery';
 return null;
}
async function serviceGate(req,res,p,u){
 let service=serviceForPath(p);if(!service)return false;
 const sess=session(req);
 // Leitura escopada da Gestão dos dados salvos continua liberada.
 if(req.method==='GET'&&p==='/api/food/orders/mine'&&sess&&sess.role==='gestao')return false;
 if(FOOD_SERVICES_ENV_ENABLED)return false;
 const lock=getServiceLocks()[service];
 if(lock&&lock.enabled_global)return false;
 let b={};
 if(['POST','PUT','PATCH'].includes(req.method)){try{b=await body(req)}catch(e){throw e}}
 const queryCtx={city:u.searchParams.get('city'),uf:u.searchParams.get('uf')||u.searchParams.get('state')};
 let contexts=[...serviceContextsFromBody(b),queryCtx,...sessionCityContext(sess)];
 const authoritative=[];
 // Estabelecimento do pedido/estimativa manda no serviço e na cidade.
 const restId=b.restaurant_id||u.searchParams.get('restaurant_id');
 if(restId){const rest=db.prepare('SELECT city,uf,business_type FROM food_restaurants WHERE id=?').get(+restId);
  if(rest){authoritative.push({city:rest.city,uf:rest.uf});
   if(['loja','outro_comercio'].includes(rest.business_type))service='shopping';
   else if(rest.business_type&&rest.business_type!=='restaurante')service='delivery';}}
 const orderMatch=p.match(/^\/api\/food\/orders\/(\d+)\//);
 if(orderMatch){const o=db.prepare('SELECT * FROM food_orders WHERE id=?').get(+orderMatch[1]);
  if(o){const rest=o.restaurant_id?db.prepare('SELECT city,uf,business_type FROM food_restaurants WHERE id=?').get(o.restaurant_id):null;
   if(rest)authoritative.push({city:rest.city,uf:rest.uf});
   authoritative.push({city:o.pickup_city,uf:o.pickup_uf});
   if(o.order_kind==='encomenda')service='delivery';
   else if(rest&&['loja','outro_comercio'].includes(rest.business_type))service='shopping';}}
 if(p==='/api/food/restaurants/login'){
  const r=findByLoginId('food_restaurants',loginIdentifier(b)||b.matricula);
  if(r)authoritative.push({city:r.city,uf:r.uf});}
 if(p==='/api/food/restaurants/register'&&(b.city||b.uf))authoritative.push({city:b.city,uf:b.uf});
 if(p.startsWith('/api/delivery/parcel')&&(b.pickup_city||b.pickup_uf))authoritative.push({city:b.pickup_city,uf:b.pickup_uf});
 if(sess&&sess.role==='restaurant'&&p.startsWith('/api/food/'))authoritative.push(...sessionCityContext(sess));
 if((p==='/api/food/restaurants'||p==='/api/shopping/search')&&(queryCtx.city||queryCtx.uf))authoritative.push(queryCtx);
 if(authoritative.length)contexts=authoritative;
 if(serviceAllowed(service,contexts))return false;
 send(res,503,{...SERVICE_UNAVAILABLE});return true;
}

function pubPassenger(p){return{id:p.id,name:p.name,city:p.city||p.current_city||null,uf:p.uf||p.current_uf||null,phone:p.phone||null,points:p.points,food_discount:p.food_discount||0,food_discount_restaurant_id:p.food_discount_restaurant_id||null}} // passageiro: só nome, cidade e telefone (sem matrícula/CPF/senha)
function firstNameOnly(name){const t=String(name||'').trim().split(/\s+/).filter(Boolean);return t.length?t[0]:null}
function passengerNameForViewer(name,viewer,passengerId){const role=viewerRole(viewer),uid=viewerUid(viewer);if(role==='gestao')return name||null;if(role==='passenger'&&(uid==null||uid===+passengerId))return name||null;if(role==='city_manager'||role==='partner')return null;return firstNameOnly(name)} // LGPD: nome completo só administração central/próprio passageiro; motorista só primeiro nome
function passengerByPhone(phone){const d=normPhone(phone);if(d.length<10||d.length>11)return null;return db.prepare("SELECT * FROM passengers WHERE replace(replace(replace(replace(replace(COALESCE(phone,''),' ',''),'-',''),'(',''),')',''),'+','') IN (?,?,?)").get(d,'55'+d,'0055'+d)||null}
function passengerCityInput(b){let city=cleanPlace(b&&b.city,80),uf=ufFromState(b&&b.uf||'');const m=city.match(/^(.*?)\s*[\/,-]\s*([A-Za-z]{2})$/);if(m&&ufFromState(m[2])){city=cleanPlace(m[1],80);uf=uf||ufFromState(m[2])}return{city,uf:uf||null}}
function existingMatricula(cpf,phone){cpf=String(cpf||'').replace(/\D/g,'');phone=String(phone||'').replace(/\D/g,'');const rows=[db.prepare('SELECT matricula FROM drivers WHERE (cpf=? AND length(cpf)>0) OR (phone=? AND length(phone)>0)').get(cpf,phone),phone?db.prepare('SELECT matricula FROM food_restaurants WHERE phone=? AND matricula IS NOT NULL').get(phone):null];const f=rows.find(r=>r&&r.matricula);return f?f.matricula:null}
// v42: matrícula automática e sequencial (motorista 2 -> próximo 3): contador
// único nunca reutiliza número e nunca fica atrás do maior já emitido.
function nextMatricula(cpf,phone){/* matrícula é só de motorista/lojista/gestor; passageiro não tem matrícula. Proibido cruzamento entre serviços; exceção só administrador central motorista/gestor (1). */const max=Math.max(1000,...['drivers','food_restaurants'].map(t=>(db.prepare(`SELECT COALESCE(MAX(matricula),1000) m FROM ${t}`).get()).m));let n=Math.max(getSet('matricula_counter')||0,max+1);setSet('matricula_counter',n+1);return n}
// v75: administrador central (Gestão 0001) é a mesma pessoa como passageiro,
// motorista e gestor: mesma matrícula 1 e mesmo acesso (celular/e-mail do
// cadastro da Gestão + mesma senha no motorista/Gestão). Demais pessoas têm
// login/senha individuais. O vínculo só usa celular/e-mail já cadastrados na
// Gestão 0001; sem esses dados, nada é vinculado automaticamente.
function centralAdmin(){return getSet('gestao')}
function centralIdentityMatches(phone,email){const g=centralAdmin();if(!g)return false;return !!((g.phone&&phone&&normPhone(phone)===normPhone(g.phone))||(g.email&&email&&normEmail(email)===normEmail(g.email)))}
function centralAccount(table){const g=centralAdmin();if(!g||(!g.phone&&!g.email))return null;if(table==='passengers')return g.phone?db.prepare('SELECT * FROM passengers WHERE phone=?').get(normPhone(g.phone))||null:null;return db.prepare(`SELECT * FROM ${table} WHERE (?<>'' AND phone=?) OR (?<>'' AND lower(email)=?)`).get(g.phone?normPhone(g.phone):'',g.phone?normPhone(g.phone):'',g.email?normEmail(g.email):'',g.email?normEmail(g.email):'')||null}
function linkCentralMatricula(table,row){if(!row||!centralIdentityMatches(row.phone,row.email))return row;const conflict=db.prepare(`SELECT id FROM ${table} WHERE matricula=1 AND id<>?`).get(row.id);if(conflict)return row;if(row.matricula!==1)db.prepare(`UPDATE ${table} SET matricula=1 WHERE id=?`).run(row.id);return db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(row.id)}
// 1.5 conta motorista VERDADEIRA do administrador central (matrícula 0001),
// pedida por Cleilton em 02/01/2027 para ele entrar e ver o painel do
// motorista: Renault Duster preta 2014, placa OJP-0848, ar-condicionado e
// seguro, Up Executive por exceção SUV autorizada por ele. Idempotente na
// subida e a cada sincronização do admin (setup/login da Gestão, login
// central e troca de senha): cria se não existir, completa o que falta e
// sincroniza o HASH da senha da Gestão (nunca senha em texto/log). Telefone/
// e-mail/CPF/nome são reaproveitados do cadastro já existente do admin
// (Gestão/passageiro), nunca inventados nem expostos. Dados reais diferentes
// já cadastrados (telefone, cidade, nome) não são sobrescritos; o veículo é
// o informado por ele. Não apaga nem altera outros motoristas. Se a
// matrícula 1 estiver ocupada por outra pessoa (telefone/e-mail diferentes
// dos do admin), nada é tomado à força: retorna null e o login orienta.
const CENTRAL_DRIVER={name:'Cleilton dos Santos Souza',category:'executivo',city:'São Miguel do Oeste',uf:'SC',vehicle:'Renault Duster',plate:'OJP0848',vehicle_year:2014,vehicle_color:'preta'};
function ensureCentralDriverAccount(g,passenger){
 if(!g||!g.pass_hash)return null;
 const phone=g.phone?normPhone(g.phone):(passenger&&passenger.phone?normPhone(passenger.phone):null);
 const email=g.email?normEmail(g.email):null;
 let driver=centralAccount('drivers');
 const byMatricula=db.prepare('SELECT * FROM drivers WHERE matricula=1').get()||null;
 if(!driver&&byMatricula){
  // Matrícula 1 já existe: só assume se for do admin (telefone/e-mail batem
  // ou estão vazios); se for de outra pessoa, não toma a conta dela.
  const otherIdentity=(byMatricula.phone&&phone&&normPhone(byMatricula.phone)!==phone)||(byMatricula.email&&email&&normEmail(byMatricula.email)!==email);
  if(otherIdentity)return null;
  driver=byMatricula;
 }
 if(driver&&byMatricula&&byMatricula.id!==driver.id)return null; // matrícula 1 ocupada por outro: não força
 const cpfRaw=passenger&&passenger.cpf?String(passenger.cpf).replace(/\D/g,''):null;
 const cpfFree=cpfRaw&&!db.prepare('SELECT id FROM drivers WHERE cpf=? AND id<>?').get(cpfRaw,driver?driver.id:0)?cpfRaw:null;
 if(!driver){
  let referral=null;for(let i=0;i<20&&!referral;i++){const c=makeReferralCode();if(!db.prepare('SELECT id FROM drivers WHERE referral_code=?').get(c))referral=c}
  const info=db.prepare(`INSERT INTO drivers(matricula,name,cpf,phone,email,pass_hash,category,city,uf,vehicle,plate,vehicle_year,insurance,ac,vehicle_good_condition,vehicle_color,document_color,vehicle_type,executive_terms_accepted,vehicle_approved,status,signup_fee_status,signup_fee_exempt_at,signup_fee_exempt_reason,referral_code,source,created_at)
   VALUES(1,?,?,?,?,?,?,?,?,?,?,?,1,1,1,?,?,'carro',1,1,'aprovado','isento',?,'administrador_central',?,'administrador_central',?)`)
   .run((passenger&&passenger.name)||CENTRAL_DRIVER.name,cpfFree,phone,email,g.pass_hash,CENTRAL_DRIVER.category,CENTRAL_DRIVER.city,CENTRAL_DRIVER.uf,CENTRAL_DRIVER.vehicle,CENTRAL_DRIVER.plate,CENTRAL_DRIVER.vehicle_year,CENTRAL_DRIVER.vehicle_color,CENTRAL_DRIVER.vehicle_color,now(),referral,now());
  setSet('central_driver_duster_v1',true);
  scheduleDbBackup(500);
  return db.prepare('SELECT * FROM drivers WHERE id=?').get(info.lastInsertRowid);
 }
 // Existente: completa/sincroniza sem sobrescrever dado real diferente.
 const sets={},put=(k,v)=>{if(driver[k]!==v)sets[k]=v};
 put('matricula',1);
 put('pass_hash',g.pass_hash); // mesma senha do administrador, sempre
 if(!driver.phone&&phone)put('phone',phone);
 if(!driver.email&&email)put('email',email);
 if(!driver.name)put('name',(passenger&&passenger.name)||CENTRAL_DRIVER.name);
 if(!driver.cpf&&cpfFree)put('cpf',cpfFree);
 if(!driver.city)put('city',CENTRAL_DRIVER.city);
 if(!driver.uf)put('uf',CENTRAL_DRIVER.uf);
 // Veículo/categoria/aprovação informados por Cleilton são aplicados uma vez;
 // depois disso, edição real posterior no painel/Gestão não é revertida.
 if(!getSet('central_driver_duster_v1')){
  put('category',CENTRAL_DRIVER.category); // exceção SUV autorizada
  put('vehicle',CENTRAL_DRIVER.vehicle);
  put('plate',CENTRAL_DRIVER.plate);
  put('vehicle_year',CENTRAL_DRIVER.vehicle_year);
  put('vehicle_color',CENTRAL_DRIVER.vehicle_color);
  if(!driver.document_color)put('document_color',CENTRAL_DRIVER.vehicle_color);
  put('vehicle_type','carro');
  put('ac',1);put('insurance',1);put('vehicle_good_condition',1);
  put('executive_terms_accepted',1);
  put('vehicle_approved',1);
  // Aprovado, sem desfazer bloqueio/revogação manual (selo continua correto).
  if(!['bloqueado','revogado'].includes(driver.status)){put('status','aprovado');if(driver.review_reason)put('review_reason',null);if(driver.review_documents)put('review_documents',null)}
  if(driver.signup_fee_status==='pendente'){put('signup_fee_status','isento');put('signup_fee_exempt_at',now());put('signup_fee_exempt_reason','administrador_central')}
  setSet('central_driver_duster_v1',true);
 }
 if(!driver.source)put('source','administrador_central');
 const keys=Object.keys(sets);
 if(keys.length){db.prepare('UPDATE drivers SET '+keys.map(k=>k+'=?').join(',')+' WHERE id=?').run(...keys.map(k=>sets[k]),driver.id);scheduleDbBackup(500);driver=db.prepare('SELECT * FROM drivers WHERE id=?').get(driver.id)}
 return driver;
}
function syncCentralAccounts(){const g=centralAdmin();if(!g)return{passenger:null,driver:null};const passenger=centralAccount('passengers');let driver=null;try{driver=ensureCentralDriverAccount(g,passenger)}catch(e){console.error('[central] conta motorista 0001:',e.message)}return{passenger,driver}}
try{syncCentralAccounts()}catch(e){console.error('[central] subida conta motorista 0001:',e.message)}
try{cancelCentralDriverTestRideOnce()}catch(e){console.error('[central] cancelar corrida teste 0001:',e.message)} // idempotente na subida/migração, sem tocar em outros motoristas
function ensureDriverMatriculas(){for(const d of db.prepare('SELECT id,cpf,phone FROM drivers WHERE matricula IS NULL ORDER BY id').all()){try{db.prepare('UPDATE drivers SET matricula=? WHERE id=?').run(nextMatricula(d.cpf,d.phone),d.id)}catch(e){}}}
function matriculaNumber(v){const d=String(v||'').replace(/\D/g,'');return d?+d:null}
function normCpf(v){return String(v||'').replace(/\D/g,'')}
function normPhone(v){let d=String(v||'').replace(/\D/g,'');if((d.length===12||d.length===13)&&d.startsWith('55'))d=d.slice(2);return d}
function normEmail(v){return String(v||'').trim().toLowerCase()}
function validEmail(v){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normEmail(v))}
// Login de todos os perfis com senha: celular OU e-mail + senha (matrícula/login antigos continuam aceitos).
function loginIdentifier(b){return String((b&&(b.login_id||b.id||b.email||b.phone||b.login))||'').trim()}
function findByLoginId(table,idRaw){
 const id=String(idRaw||'').trim();if(!id)return null;
 if(id.includes('@'))return db.prepare(`SELECT * FROM ${table} WHERE lower(email)=?`).get(normEmail(id))||null;
 const phone=normPhone(id);
 if(phone.length>=10){const byPhone=db.prepare(`SELECT * FROM ${table} WHERE phone=?`).get(phone);if(byPhone)return byPhone}
 const mat=matriculaNumber(id);
 if(mat&&table!=='city_managers'){const byMat=db.prepare(`SELECT * FROM ${table} WHERE matricula=?`).get(mat);if(byMat)return byMat}
 if(table==='city_managers')return db.prepare('SELECT * FROM city_managers WHERE login=?').get(id)||null;
 return null;
}
function emailTaken(table,email,exceptId){if(!email)return false;const r=db.prepare(`SELECT id FROM ${table} WHERE lower(email)=?`).get(email);return !!(r&&r.id!==exceptId)}
function partnerOfDriver(d){return d&&d.partner_id?db.prepare("SELECT * FROM partners WHERE id=? AND status='ativo'").get(d.partner_id):null}
function pubPartner(x,scope=null){/*v70 parceiro escopado*/if(!x)return null;const city=x.city_id?db.prepare('SELECT * FROM cities WHERE id=?').get(x.city_id):null;const mgr=x.manager_id?db.prepare('SELECT * FROM city_managers WHERE id=?').get(x.manager_id):null;const drivers=db.prepare('SELECT id,matricula,name,category,city,uf,vehicle,plate,status,online FROM drivers WHERE partner_id=? ORDER BY name').all(x.id).filter(d=>!scope||scope.type==='brasil'||scopeOk(d,scope));const fin=db.prepare("SELECT * FROM rides WHERE partner_id=? AND status='finalizada'").all(x.id).filter(r=>!scope||scope.type==='brasil'||scopeOk({city:r.origin_city,uf:r.origin_uf},scope)); return{id:x.id,brand_name:x.brand_name,owner_name:x.owner_name,logo:x.logo||null,city_id:x.city_id,city:city?pubCity(city):{name:x.city,uf:x.uf},city_name:x.city,uf:x.uf,phone:x.phone||null,email:x.email||null,login:x.login||null,manager_id:x.manager_id,manager:mgr?pubCityManager(mgr):null,status:x.status,comissao_parceiro_pct:5,comissao_uptop_pct:5,split_pct:{motorista:83,fundo_garantia:5,parceiro:5,uptop:5,juridico:2},motoristas:drivers,motoristas_total:drivers.length,motoristas_online:drivers.filter(d=>d.online).length,ganhos:{corridas_finalizadas:fin.length,faturamento:money(fin.reduce((a,r)=>a+(r.final_price||0)+(r.cashback_used||0),0)),parceiro_5:money(fin.reduce((a,r)=>a+(r.partner_share||0),0)),uptop_5:money(fin.reduce((a,r)=>a+(r.platform_share||0),0))},created_at:x.created_at,created_at_br:fmtBR(x.created_at)}}
function normVehicleType(v,model){const x=normPlace(v||'');if(/moto|motocicleta|ciclomotor|motoneta/.test(x))return'moto';if(/carro|automovel|automóvel|passeio|caminhonete|utilitario|utilitário/.test(x))return'carro';const m=normPlace(model||'');if(/\b(moto|motocicleta|cg|fan|titan|biz|pop|bros|xre|fazer|factor|crosser|lander|tenere|pcx|nmax|burgman|sh ?150|elite|neo|mt ?03|mt ?07|cb ?300|twister|fazer ?250)\b/.test(m))return'moto';return m?'carro':''}
function executiveModelAdequate(model){const m=' '+normPlace(model)+' ';return /(bmw|mercedes|audi|volvo|land rover|range rover|jaguar|porsche|lexus|corolla|civic|sentra|cruze|jetta|passat|fusion|accord|camry|sonata|azera|elantra|cerato|virtus|onix plus|prisma|compass|commander|renegade|tracker|t-cross|tcross|nivus|taos|creta|hr-v|hrv|kicks|duster|captur|tiggo|equinox|territory|corolla cross|fastback|pulse|kardian|2008|3008|c4 cactus|aircross|asx|outlander|eclipse cross|rav4|cr-v|crv|sorento|sportage|tucson|santa fe|trailblazer|s10|hilux|ranger|amarok|frontier|l200|toro|montana|strada cabine dupla|saveiro cabine dupla)/.test(m)}
function driverCategoryEligibility(b,year){
 const type=normVehicleType(b.vehicle_type||(b.document_ocr&&b.document_ocr.car&&(b.document_ocr.car.vehicle_type||b.document_ocr.car.tipo||b.document_ocr.car.especie)),b.vehicle);
 const age=year?new Date().getFullYear()-year:null;
 let category=String(b.category||'').toLowerCase();
 if(type==='moto')category='moto'; // documento de moto: só modo Moto, automático
 else if(type==='carro'&&!['economico','executivo'].includes(category))category='economico';
 const executive_blocked=!!(type!=='carro'||age==null||age>15||!b.executive_terms_accepted);
 if(category==='executivo'&&executive_blocked)category='economico'; // >15 anos ou sem termos: só Economic/popular
 return{vehicle_type:type||null,category,vehicle_age_years:age,executive_eligible:category==='executivo'&&!executive_blocked,executive_blocked,executive_model_adequate:executiveModelAdequate(b.vehicle),executive_max_age_years:15};
}
function vehicleApproval(b,year){const age=new Date().getFullYear()-(+year||0);const type=normVehicleType(b.vehicle_type,b.vehicle);return !!(year&&age>=0&&age<=VEHICLE_MAX_AGE_YEARS&&b.insurance&&b.vehicle_good_condition&&(type==='moto'||b.ac))}
function normPlate(v){return String(v||'').replace(/[\s-]/g,'').toUpperCase()}
function normColor(v){const c=String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();return({prata:'prata',cinza:'prata',grafite:'cinza',preto:'preto',preta:'preto',branco:'branco',branca:'branco',vermelho:'vermelho',vermelha:'vermelho',azul:'azul',verde:'verde',amarelo:'amarelo',amarela:'amarelo',marrom:'marrom',bege:'bege',dourado:'dourado',dourada:'dourado',laranja:'laranja',roxo:'roxo',roxa:'roxo',rosa:'rosa',vinho:'vinho'})[c]||c}
function driverAutoApproval(b,year){
 const eligibility=driverCategoryEligibility(b,year);b.vehicle_type=eligibility.vehicle_type;b.category=eligibility.category;
 const ocr=b.document_ocr||{},media=b.vehicle_media||{};
 const cnhDigits=String(b.cnh_number||'').replace(/\D/g,'');
 const validity=(()=>{const v=String(b.cnh_validity||'').trim();let m=v.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return new Date(Date.UTC(+m[1],+m[2]-1,+m[3],3));m=v.match(/^(\d{2})\/(\d{2})\/(\d{4})/);return m?new Date(Date.UTC(+m[3],+m[2]-1,+m[1],3)):null})();
 const ear=/^(sim|s|yes|true|1)$/i.test(String(b.cnh_ear||'').trim());
 const cnhCat=String(b.cnh_category||'').trim().toUpperCase();const category=/^(ACC|AB|AC|AD|AE|A|B|C|D|E)$/i.test(cnhCat)&&(!eligibility.vehicle_type||(eligibility.vehicle_type==='moto'?/^(ACC|A|AB|AC|AD|AE)$/.test(cnhCat):/^(B|AB|C|AC|D|AD|E|AE)$/.test(cnhCat)));
 const plateOk=/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(normPlate(b.plate));
 const vehicle_ok=vehicleApproval(b,year); // ano<=20 + seguro + boas condições; ar só carro
 const nameOk=cleanText(b.name,120).split(' ').filter(Boolean).length>=2;
 const cpfOk=validCpf(b.cpf);
 const colorOk=!!normColor(b.vehicle_color)&&!!normColor(b.document_color)&&normColor(b.vehicle_color)===normColor(b.document_color);
 // OCR: aceita flag booleana ou objeto com dados lidos. Se vier dado lido,
 // ele tem que bater com o digitado (nome/CPF/CNH/placa/cor/veículo).
 const ocrCnh=ocr.cnh,ocrCar=ocr.car;
 const ocrFlags=!!(ocrCnh&&ocrCar);
 const divergences=[];
 const matchText=(label,ocrVal,typed,norm)=>{if(ocrVal==null||ocrVal===''||typed==null||typed==='')return;const f=norm||(x=>normPlace(x));if(f(ocrVal)!==f(typed))divergences.push(label+' do documento diverge do cadastro')};
 if(ocrCnh&&typeof ocrCnh==='object'){
  matchText('nome',ocrCnh.name||ocrCnh.nome,b.name);
  matchText('CPF',String(ocrCnh.cpf||'').replace(/\D/g,''),String(b.cpf||'').replace(/\D/g,''),x=>String(x));
  matchText('número da CNH',String(ocrCnh.cnh_number||ocrCnh.number||ocrCnh.numero||'').replace(/\D/g,''),cnhDigits,x=>String(x));
  matchText('categoria da CNH',ocrCnh.cnh_category||ocrCnh.category||ocrCnh.categoria,b.cnh_category,x=>String(x).trim().toUpperCase());
 }
 if(ocrCar&&typeof ocrCar==='object'){
  matchText('placa',ocrCar.plate||ocrCar.placa,b.plate,x=>normPlate(x));
  matchText('cor',ocrCar.color||ocrCar.cor||ocrCar.vehicle_color,b.document_color||b.vehicle_color,x=>normColor(x));
  matchText('veículo',ocrCar.vehicle||ocrCar.veiculo||ocrCar.model,b.vehicle);
 }
 const documents_ok=!!(ocrFlags&&nameOk&&cpfOk&&cnhDigits.length>=9&&category&&validity&&validity>=new Date()&&ear&&String(b.vehicle||'').trim()&&plateOk&&colorOk&&(eligibility.category!=='executivo'||eligibility.executive_model_adequate)&&!divergences.filter(x=>!/mais de 15 anos/.test(x)).length);
 if(!nameOk)divergences.push('nome completo não informado');
 if(!cpfOk)divergences.push('CPF inválido');
 if(!ocrFlags)divergences.push('documentos (CNH e documento do veículo) não lidos/confirmados');
 if(!colorOk)divergences.push('cor do carro diverge do documento ou não informada');
 if(eligibility.category==='executivo'&&!eligibility.executive_model_adequate)divergences.push('modelo Executive aguardando conferência da Gestão (modelo adequado)');
 if(eligibility.vehicle_type==='carro'&&eligibility.vehicle_age_years>15)divergences.push('carro com mais de 15 anos: somente Up Economic/popular, Executive bloqueado');
 const mediaInfo=vehicleMediaInfo({...media,vehicle_media_type:media.type||b.vehicle_media_type,vehicle_media_count:media.count||b.vehicle_media_count,vehicle_media_plate:media.plate||b.vehicle_media_plate});
 const media_plate=mediaInfo.plate||mediaInfo.photo_plate||mediaInfo.video360_plate;
 const plate_match=!!(plateOk&&media_plate&&media_plate===normPlate(b.plate));
 const color_match=colorOk;
 const media_count=mediaInfo.photo_count+mediaInfo.video360_count;
 const initialPhase=true;
 const media_sent=media_count>0,media_match=!!(media_sent&&plate_match&&color_match);
 // v74: foto/vídeo NÃO obrigatórios. Até 15 anos aprova na hora se documentos/veículo ok;
 // se enviar foto+vídeo 360°, verificação automática local gratuita (OCR no aparelho +
 // conferência placa/cor/ano no servidor, sem IA externa/chave/custo). Divergência enviada = pendente.
 const media_ok=!media_sent||media_match;
 const immediate_age_ok=eligibility.vehicle_age_years!=null&&eligibility.vehicle_age_years>=0&&eligibility.vehicle_age_years<=VEHICLE_IMMEDIATE_MAX_AGE_YEARS;
 if(!immediate_age_ok&&eligibility.vehicle_age_years>VEHICLE_IMMEDIATE_MAX_AGE_YEARS)divergences.push('veículo com mais de 15 anos: sem aprovação na hora; análise manual Up Economic até 20 anos');
 if(media_sent&&!plate_match)divergences.push('placa da foto/vídeo 360° diverge do documento');
 const ai_analysis=mediaInfo.photo_count&&mediaInfo.video360_count?(media_match?'aprovado_verificacao_automatica_local_foto_video360':'pendente_verificacao_automatica_local_foto_video360'):media_sent?'parcial_verificacao_automatica_local_midia_opcional':'nao_enviado_midia_opcional';
 return{vehicle_ok,documents_ok,media_ok,media_sent,plate_match,color_match,media_plate:media_plate||null,media_count,photo_count:mediaInfo.photo_count,video360_count:mediaInfo.video360_count,photo_plate:mediaInfo.photo_plate||null,video360_plate:mediaInfo.video360_plate||null,ai_analysis,analise_ia_local:{resultado:ai_analysis,gratuita:true,ia_externa:false,base:'OCR local no aparelho e conferência de placa/cor/ano no servidor'},
  name_ok:nameOk,cpf_ok:cpfOk,ocr_ok:ocrFlags,divergences:[...new Set(divergences)],
  auto:vehicle_ok&&documents_ok&&media_ok&&immediate_age_ok,immediate_eligible:immediate_age_ok&&media_ok,immediate_max_age_years:VEHICLE_IMMEDIATE_MAX_AGE_YEARS,vehicle_type:eligibility.vehicle_type,category:eligibility.category,vehicle_age_years:eligibility.vehicle_age_years,executive_eligible:eligibility.executive_eligible,executive_blocked:eligibility.executive_blocked,executive_model_adequate:eligibility.executive_model_adequate,executive_max_age_years:15,vehicle_max_age_years:VEHICLE_MAX_AGE_YEARS,
  initial_phase_documents_only:initialPhase,vehicle_media_required:false,vehicle_media_optional:true};
}
function driverReviewInfo(d){let docs=[];try{docs=JSON.parse(d.review_documents||'[]')}catch(e){docs=d.review_documents?[String(d.review_documents)]:[]}if(!Array.isArray(docs))docs=[String(docs)];
 return{status:d.status||'pendente',recusado:d.status==='recusado',documentos_pendentes:d.status==='documentos_pendentes',motivo:d.review_reason||null,documentos_faltantes:docs,solicitado_em:d.review_requested_at||null,solicitado_em_br:fmtBR(d.review_requested_at),solicitado_por:d.review_by||null,documentos_reenviados_em:d.documents_resubmitted_at||null,documentos_reenviados_em_br:fmtBR(d.documents_resubmitted_at),pode_reenviar:['recusado','documentos_pendentes','pendente'].includes(d.status||'pendente')}}
function driverReviewWhatsApp(driver,kind){if(!driver)return null;const info=driverReviewInfo(driver);const name=String(driver.name||'motorista').trim()||'motorista';
 const msg=kind==='recusado'?('Olá, '+name+'. Seu cadastro na Up Top Brasil foi recusado na análise'+(info.motivo?(': '+info.motivo):'')+'. Seu cadastro não foi apagado: entre na área do motorista, corrija/reenvie os documentos para nova análise.')
 :('Olá, '+name+'. A Up Top Brasil solicita documentos pendentes do seu cadastro'+(info.documentos_faltantes.length?(': '+info.documentos_faltantes.join('; ')):'')+(info.motivo?('. Motivo: '+info.motivo):'')+'. Entre na área do motorista e reenvie para nova análise.');
 let to=String(driver.phone||'').replace(/\D/g,'');if(to.startsWith('0055'))to=to.slice(2);if(to.length===10||to.length===11)to='55'+to;if(to.length<12||to.length>13)to='';return{central:'Central de Atendimento Up Top Brasil',central_phone_display:PUBLIC_CONTACT.phone_display,to_phone:driver.phone||null,message:msg,url:to?'https://wa.me/'+to+'?text='+encodeURIComponent(msg):null}}
function gestaoDriverScopeError(gActor,driver,verb){if(gActor.type!=='admin_geral'&&!scopeOk(driver,gActor.scope))return 'Você só '+verb+' motorista da sua cidade ('+scopeLabel(gActor.scope)+').';
 if(gActor.type!=='admin_geral'&&gActor.manager&&gActor.manager.partner_id&&(driver.partner_id||null)!==gActor.manager.partner_id)return 'Parceiro só '+verb+' motorista da própria base, na própria cidade.';return null}
function pubDriver(d){const partner=partnerOfDriver(d);return{phone:d.phone||null,email:d.email||null,cpf:d.cpf||null,partner_id:d.partner_id||null,partner:partner?{id:partner.id,brand_name:partner.brand_name,logo:partner.logo||null,city:partner.city,uf:partner.uf}:null,id:d.id,matricula:d.matricula,name:d.name,category:d.category,city:d.city,uf:d.uf||null,city_code:d.city_code||null,current_city:d.current_city||null,current_uf:d.current_uf||null,current_city_code:d.current_city_code||null,vehicle:d.vehicle,plate:d.plate,status:d.status,online:!!d.online,availability:d.online?'online':'offline',online_since:d.online_since||null,online_since_br:fmtBR(d.online_since),availability_updated_at:d.availability_updated_at||null,availability_updated_at_br:fmtBR(d.availability_updated_at),last_seen_at:d.last_seen_at||null,last_seen_at_br:fmtBR(d.last_seen_at),loc_at:d.loc_at||null,loc_at_br:fmtBR(d.loc_at),vehicle_approved:!!d.vehicle_approved,taxa_cadastro:{valor:DRIVER_SIGNUP_FEE_ENABLED?(d.signup_fee_amount??null):null,status:(!DRIVER_SIGNUP_FEE_ENABLED&&d.signup_fee_status==='pendente')?'suspensa_ate_lojas':(d.signup_fee_status||'isento'),cobranca_ativa:DRIVER_SIGNUP_FEE_ENABLED,somente_apos_lojas:!DRIVER_SIGNUP_FEE_ENABLED,pago_em:d.signup_fee_paid_at||null,pago_em_br:fmtBR(d.signup_fee_paid_at),vencimento_em:d.signup_fee_due_at||null,vencimento_em_br:fmtBR(d.signup_fee_due_at),prazo_dias:DRIVER_SIGNUP_FEE_DAYS,vencida:driverSignupFeeOverdue(d),isento_em:d.signup_fee_exempt_at||null,isento_motivo:d.signup_fee_exempt_reason||null},referral_code:ensureDriverReferralCode(d),trusted_link_code:ensureTrustedLinkCode(d),trusted_link:trustedDriverLink(d),link_confianca:trustedDriverLink(d),referral_deadline_at:d.referral_deadline_at||null,referral_deadline_at_br:fmtBR(d.referral_deadline_at),referred_by_driver_id:d.referred_by_driver_id||null,menu:driverMenuStats(d),cnh_category:d.cnh_category||null,cnh_validity:d.cnh_validity||null,cnh_ear:d.cnh_ear||null,has_cnh:!!d.cnh_number,pix_bank:d.pix_bank||null,has_pix:!!d.pix_key,rating:d.rating_count?money(d.rating_sum/d.rating_count):null,rating_count:d.rating_count||0,insurance:!!d.insurance,ac:!!d.ac,vehicle_good_condition:!!d.vehicle_good_condition,inspection_sticker_current:!!d.inspection_sticker_current,vehicle_color:d.vehicle_color||null,document_color:d.document_color||null,vehicle_media_plate:d.vehicle_media_plate||null,vehicle_media_count:d.vehicle_media_count||0,vehicle_media_type:d.vehicle_media_type||null,driver_initial_phase:!!d.driver_initial_phase,vehicle_media_required:!driverRegistrationConfig().initial_phase_documents_only&&!d.driver_initial_phase,vehicle_media_optional:driverRegistrationConfig().initial_phase_documents_only||!!d.driver_initial_phase,vehicle_max_age_years:VEHICLE_MAX_AGE_YEARS,vehicle_year:d.vehicle_year||null,vehicle_type:d.vehicle_type||normVehicleType('',d.vehicle)||null,executive_terms_accepted:!!d.executive_terms_accepted,executive_max_age_years:15,vehicle_photo_count:vehicleMediaInfo(d).photo_count,vehicle_video360_count:vehicleMediaInfo(d).video360_count,vehicle_ai_analysis:d.vehicle_ai_analysis||null,aprovacao_imediata:immediateApprovalInfo(d),busy:driverBusy(d.id),active_service:driverActiveService(d.id),velocidade_kmh:d.speed_kmh==null?null:money(d.speed_kmh),heading:d.heading??null,em_movimento:!!(d.online&&d.loc_at&&Date.now()-new Date(d.loc_at).getTime()<GPS_FRESH_MS&&(d.speed_kmh||0)>=6),selo:driverSelo(d),revisao:driverReviewInfo(d),disponibilidade:driverAvailabilityInfo(d)}}
function pubRestaurant(r,viewer){const own=viewer&&((viewer.role==='restaurant'&&viewer.uid===r.id)||viewer.role==='gestao');return{id:r.id,matricula:r.matricula,name:r.name,phone:own?(r.phone||null):null,email:own?(r.email||null):null,city:r.city,uf:r.uf||null,address:r.address||'',neighborhood:r.neighborhood||'',service_area:r.service_area||'',opening_hours:r.opening_hours||'',owner_name:own?(r.owner_name||''):null,document:own?(r.document||''):null,business_type:r.business_type||'restaurante',business_type_label:({restaurante:'Restaurante',conveniencia:'Conveniência',farmacia:'Farmácia',mercado:'Mercado',loja:'Loja',outro_comercio:'Outro comércio'}[r.business_type]||'Restaurante'),segment:(r.business_type||'restaurante')==='restaurante'?'up_food':'up_delivery',segment_label:(r.business_type||'restaurante')==='restaurante'?'Up Food':'Up Delivery',sales_segment:['loja','outro_comercio'].includes(r.business_type)?'up_shopping':((r.business_type||'restaurante')==='restaurante'?'up_food':'up_delivery'),sales_segment_label:['loja','outro_comercio'].includes(r.business_type)?'Up Shopping':((r.business_type||'restaurante')==='restaurante'?'Up Food':'Up Delivery'),logistics_segment:'up_delivery',logistics_label:'Up Delivery',lat:r.lat??null,lng:r.lng??null,status:r.status,pix_bank:r.pix_bank||null,has_pix:!!r.pix_key,menu:db.prepare('SELECT id,name,description,price,photo FROM food_menu_items WHERE restaurant_id=? AND active=1 ORDER BY id').all(r.id).map(m=>own?{...m,plataforma_5:money(m.price*.05),liquido_restaurante:money(m.price*.95)}:{...m})}}

function viewerRole(viewer){return typeof viewer==='string'?viewer:(viewer&&typeof viewer==='object'?viewer.role||null:null)}
function viewerUid(viewer){return viewer&&typeof viewer==='object'&&viewer.uid!=null?+viewer.uid:null}
function rideViewerAccess(r,viewer){
 const role=viewerRole(viewer),uid=viewerUid(viewer);
 if(!role)return'full'; // uso interno/parceiro (base própria já filtrada na rota)
 if(role==='gestao')return'full';
 if(role==='passenger'&&uid!=null&&r.passenger_id===uid)return'participant';
 if(role==='driver'&&uid!=null&&r.driver_id===uid)return'participant';
 if(role==='passenger'||role==='driver')return uid==null?'participant':'none';
 if(role==='city_manager'&&uid!=null&&canGestaoRide({role,uid},r))return'scoped';
 if(role==='partner')return'scoped'; // parceiro: embarque/destino operacional, sem dados pessoais do passageiro
 return'none';
}
function foodViewerAccess(o,viewer){
 const role=viewerRole(viewer),uid=viewerUid(viewer);
 if(!role)return'full';
 if(role==='gestao')return'full';
 if(role==='passenger'&&uid!=null&&o.passenger_id===uid)return'participant';
 if(role==='restaurant'&&uid!=null&&o.restaurant_id===uid)return'participant';
 if(role==='driver'&&uid!=null&&o.driver_id===uid)return'driver';
 if(['passenger','restaurant','driver'].includes(role))return uid==null?'participant':'none';
 if(role==='city_manager'&&uid!=null&&canGestaoFood({role,uid},o))return'scoped';
 return'none';
}
function pubFoodOrder(o,viewer){if(!o)return null;const isParcel=o.order_kind==='encomenda';const rest=db.prepare('SELECT name,city,address,lat,lng,pix_bank,matricula,business_type FROM food_restaurants WHERE id=?').get(o.restaurant_id);const salesSegment=isParcel?'up_delivery':(rest&&['loja','outro_comercio'].includes(rest.business_type)?'up_shopping':(rest&&rest.business_type&&rest.business_type!=='restaurante'?'up_delivery':'up_food')),salesLabel=isParcel?'Up Delivery — encomenda':(salesSegment==='up_shopping'?'Up Shopping':(salesSegment==='up_delivery'?'Up Delivery':'Up Food'));const drv=o.driver_id?db.prepare('SELECT name,vehicle,plate,lat,lng,matricula FROM drivers WHERE id=?').get(o.driver_id):null;const cli=db.prepare('SELECT name,city,uf,current_city,current_uf FROM passengers WHERE id=?').get(o.passenger_id);const items=JSON.parse(o.items||'[]');const itemsCount=o.items_count??items.reduce((a,i)=>a+(+i.qty||1),0);const cfg=foodFees(),fcfg=o.category==='viagem'?{label:'Viagem (outra cidade)',base:(getSet('fares')||{}).viagem?.base??60,included_km:(getSet('fares')||{}).viagem?.included_km??15}:(cfg[o.category]||{});const status_label=isParcel?({fila_entrega_programada:'Procurando entregador para sua encomenda',chamando_entregador:'Chamando entregador para coletar sua encomenda',sem_entregador:'Procurando entregador para sua encomenda',aceito_entregador:'Entregador a caminho da coleta da encomenda',em_entrega:'Encomenda coletada — saiu para entrega',finalizado:'Encomenda entregue'}[o.status]||o.status):({pendente_restaurante:'Aguardando o estabelecimento aceitar',preparando:salesSegment==='up_shopping'?'Loja separando seus produtos':'Preparando seu pedido',aceito_restaurante:salesSegment==='up_shopping'?'Loja separando seus produtos':'Preparando seu pedido',fila_entrega_programada:salesSegment==='up_shopping'?'Loja separando — entrega Up Delivery na fila programada':'Preparando seu pedido — entrega na fila programada',chamando_entregador:'Chamando entregador',sem_entregador:'Procurando entregador',aceito_entregador:'Entregador a caminho da coleta',em_entrega:'Saiu para entrega',retornando_estabelecimento:'Entregue — entregador retornando ao estabelecimento',finalizado:'Finalizado',recusado_restaurante:'Recusado pelo estabelecimento'}[o.status]||o.status);const routeKms=parseJsonArray(o.delivery_route_kms).map(v=>+v||0),routeFees=parseJsonArray(o.delivery_route_fees).map(v=>+v||0),routeCount=o.delivery_route_count??routeKms.length,routeAvgKm=o.delivery_route_avg_km??o.delivery_km??0;
const routeLine=routeCount>1?'Distância média das rotas (mapa) coleta → entrega: '+fmtKmBR(routeAvgKm)+' — média de '+routeCount+' rotas ('+routeKms.map(k=>fmtKmBR(k)).join(' · ')+')':(routeCount===1?'Distância pela rota do mapa: '+fmtKmBR(routeAvgKm):'Distância restaurante → cliente: '+fmtKmBR(o.delivery_km||0));
const gainLine='Você ganha nesta entrega: '+fmtMoneyBR(o.delivery_fee)+(routeCount>1?' (média de '+routeCount+' rotas pelo mapa'+(routeFees.length?' — valores por rota: '+routeFees.map(v=>fmtMoneyBR(v)).join(' · '):'')+'; independente da rota que você seguir, ganha a média)':'')+' — '+(fcfg.label||o.category)+' '+fmtMoneyBR(o.delivery_base??fcfg.base)+' até '+((fcfg.included_km??'-'))+' km'+(o.delivery_km_extra?' + '+fmtMoneyBR(o.delivery_km_extra)+' de km extra':'')+(o.delivery_items_extra?' + '+fmtMoneyBR(o.delivery_items_extra)+' por itens acima de '+(cfg.included_items??3):'');
const pickupLine=isParcel?'Coleta: estar no local de coleta em até 15 minutos'+(o.pickup_deadline_at?' (até '+fmtBR(o.pickup_deadline_at)+')':''):o.pickup_target_at&&o.ready_at&&new Date(o.ready_at).getTime()>Date.now()?'Coleta: pedido pronto às '+fmtBR(o.ready_at)+' — chegue para coletar nesse horário'+(o.pickup_deadline_at?' (limite '+fmtBR(o.pickup_deadline_at)+')':''):'Coleta: estar no estabelecimento em até 15 minutos'+(o.pickup_deadline_at?' (até '+fmtBR(o.pickup_deadline_at)+')':'');
const payLabel=({pix:'Pix',cartao:'Cartão na entrega (levar maquininha)',dinheiro:'Dinheiro na entrega'}[o.payment_method]||o.payment_method||'Pix');const call_message=isParcel?['🛵 Up Delivery — encomenda','Coletar em: '+(o.pickup_address||'Local de coleta')+((o.pickup_city)?' — '+o.pickup_city+(o.pickup_uf?'/'+o.pickup_uf:''):''),'Entregar em: '+(o.address||'Endereço de entrega')+((o.delivery_city)?' — '+o.delivery_city+(o.delivery_uf?'/'+o.delivery_uf:''):''),(o.recipient_name?'Recebe: '+passengerNameForViewer(o.recipient_name,viewer,o.passenger_id):null),(o.parcel_description?'Encomenda: '+o.parcel_description:null),routeLine,gainLine,pickupLine,'Pagamento: '+payLabel].filter(Boolean).join('\n'):['Retirar em: '+((rest&&rest.name)||'Restaurante')+((rest&&rest.address)?' — '+rest.address:''),'Entregar em: '+(o.address||'Endereço do cliente'),routeLine,gainLine,'Itens: '+itemsCount+' — '+items.map(i=>i.name+' x'+i.qty).join(', '),'Total do pedido: '+fmtMoneyBR(o.total),pickupLine,'Pagamento: '+payLabel+(o.payment_method==='cartao'?' — receber do cliente e voltar ao estabelecimento para deixar a maquininha':o.payment_method==='dinheiro'?' — receber do cliente e voltar ao estabelecimento para prestar contas':'')].join('\n');const full={...o,order_kind:o.order_kind||'pedido',is_parcel:isParcel,sales_segment:salesSegment,sales_segment_label:salesLabel,logistics_segment:'up_delivery',logistics_label:'Up Delivery',store_business_type:rest?rest.business_type||'restaurante':null,status_label,prep_minutes:o.prep_minutes??null,ready_at:o.ready_at||null,ready_at_br:fmtBR(o.ready_at),pickup_target_at:o.pickup_target_at||null,pickup_target_at_br:fmtBR(o.pickup_target_at),delivery_dispatch_at:o.delivery_dispatch_at||null,delivery_dispatch_at_br:fmtBR(o.delivery_dispatch_at),delivery_dispatch_estimate_at:o.delivery_dispatch_estimate_at||null,delivery_dispatch_estimate_at_br:fmtBR(o.delivery_dispatch_estimate_at),pickup_deadline_at:o.pickup_deadline_at||null,pickup_deadline_at_br:fmtBR(o.pickup_deadline_at),delivery_called_at_br:fmtBR(o.delivery_called_at),collected_at_br:fmtBR(o.collected_at),delivered_at_br:fmtBR(o.delivered_at),returned_at_br:fmtBR(o.returned_at),fluxo:{venda:salesLabel,logistica:'Up Delivery',encomenda:isParcel,coleta:isParcel?{address:o.pickup_address||'',city:o.pickup_city||'',uf:o.pickup_uf||'',lat:o.pickup_lat??null,lng:o.pickup_lng??null}:null,entrega_destino:isParcel?{address:o.address||'',city:o.delivery_city||'',uf:o.delivery_uf||''}:null,loja_aceita_e_separa:salesSegment==='up_shopping',entregador_sincronizado:true,preparando:['preparando','aceito_restaurante','fila_entrega_programada'].includes(o.status),fila_entrega_programada:o.status==='fila_entrega_programada',pronto_em:o.ready_at||null,chamada_estimada_em:o.delivery_dispatch_estimate_at||null,coleta_alvo_em:o.pickup_target_at||null,coleta_em_ate_min:15,pickup_deadline_at:o.pickup_deadline_at||null,pagamento:o.payment_method||'pix',retorno_necessario:!isParcel&&['cartao','dinheiro'].includes(o.payment_method),retornando:o.status==='retornando_estabelecimento'},items_count:itemsCount,created_at_br:fmtBR(o.created_at),finished_at_br:fmtBR(o.finished_at),items,queue:undefined,restaurant:rest,driver:drv,call_message,delivery:{km:o.delivery_km??null,fee:o.delivery_fee,ganho_entregador:o.delivery_fee,base:o.delivery_base??null,km_extra:o.delivery_km_extra??null,items_extra:o.delivery_items_extra??null,extra_item_pct:o.delivery_extra_item_pct??cfg.extra_item_pct??0,included_items:cfg.included_items??3,items_count:itemsCount,route_count:routeCount,route_kms:routeKms,route_fees:routeFees,route_avg_km:routeAvgKm,route_source:o.delivery_route_source||null,ready_at:o.ready_at||null,pickup_target_at:o.pickup_target_at||null,pickup_deadline_at:o.pickup_deadline_at||null,dispatch_at:o.delivery_dispatch_at||null,dispatch_estimate_at:o.delivery_dispatch_estimate_at||null,pickup_distance_km:o.delivery_pickup_distance_km??null,pickup_eta_minutes:o.delivery_pickup_eta_minutes??null},extrato:{cliente_nome:cli?passengerNameForViewer(cli.name,viewer,o.passenger_id):null,restaurante_matricula:rest?rest.matricula:null,coleta_endereco:o.pickup_address||null,descricao_encomenda:o.parcel_description||null,entregador_matricula:drv?drv.matricula:null,itens:items,valor_comida:o.items_total,desconto_cashback:o.discount||0,taxa_entrega:o.delivery_fee,distancia_entrega_km:o.delivery_km??null,entrega_base:o.delivery_base??null,entrega_km_extra:o.delivery_km_extra??null,entrega_itens_extra:o.delivery_items_extra??null,endereco_entrega:o.address||'',endereco_restaurante:(rest&&rest.address)||'',total:o.total,pagamento:o.payment_method||'pix',cashback_proxima_compra:o.food_cashback_earned||0,plataforma_pct:5,plataforma_5:o.platform_share??money(Math.max(0,(o.items_total||0)-(o.discount||0))*.05),liquido_restaurante:o.restaurant_net??money(Math.max(0,(o.items_total||0)-(o.discount||0))*.95),taxa_entregador:o.delivery_fee,ganho_entregador:o.delivery_fee,rotas_km:routeKms,rotas_valores:routeFees,rotas_quantidade:routeCount,rota_media_km:routeAvgKm,fonte_rotas:o.delivery_route_source||null,pronto_em:o.ready_at||null,fila_programada:o.status==='fila_entrega_programada',chamada_entregador_em:o.delivery_dispatch_at||null,chamada_estimada_em:o.delivery_dispatch_estimate_at||null,coleta_alvo_em:o.pickup_target_at||null,coleta_limite_em:o.pickup_deadline_at||null}};full.recipient_name=o.recipient_name?passengerNameForViewer(o.recipient_name,viewer,o.passenger_id):null;const access=foodViewerAccess(o,viewer);
 if(access==='none'){const{address,lat,lng,pickup_address,pickup_lat,pickup_lng,pix_payload,recipient_name,parcel_description,...safe}=full;return{...safe,address:null,lat:null,lng:null,pickup_address:null,pickup_lat:null,pickup_lng:null,pix_payload:null,call_message:'',restaurant:rest?{name:rest.name,city:rest.city,matricula:rest.matricula,business_type:rest.business_type}:null,driver:drv?{name:drv.name,vehicle:drv.vehicle,plate:drv.plate,matricula:drv.matricula}:null,extrato:{itens:items,total:o.total,pagamento:o.payment_method||'pix'}}}
 if(access==='scoped'||access==='driver')full.pix_payload=null;
 if(viewerRole(viewer)!=='passenger')return full;const{platform_share,restaurant_net,delivery_base,delivery_km_extra,delivery_items_extra,delivery_extra_item_pct,delivery_route_count,delivery_route_kms,delivery_route_fees,delivery_route_avg_km,delivery_route_source,delivery_dispatch_at,delivery_dispatch_estimate_at,delivery_pickup_distance_km,delivery_pickup_eta_minutes,delivery_rejected_driver_ids,queue,...clientOrder}=full;return{...clientOrder,call_message:isParcel?['Coletar em: '+(o.pickup_address||'-'),'Entregar em: '+(o.address||'-'),'Valor da entrega: '+fmtMoneyBR(o.total)].join('\n'):['Entregar em: '+(o.address||'Endereço do cliente'),'Itens: '+itemsCount+' — '+items.map(i=>i.name+' x'+i.qty).join(', '),'Total do pedido: '+fmtMoneyBR(o.total)].join('\n'),delivery:{km:o.delivery_km??null,fee:o.delivery_fee,items_count:itemsCount},extrato:{itens:items,valor_comida:o.items_total,desconto_cashback:o.discount||0,taxa_entrega:o.delivery_fee,total:o.total,pagamento:o.payment_method||'pix',cashback_proxima_compra:o.food_cashback_earned||0}}}
function foodOrderContexts(order){const rest=order&&order.restaurant_id?db.prepare('SELECT city,uf FROM food_restaurants WHERE id=?').get(order.restaurant_id):null;return[{city:order&&order.pickup_city,uf:order&&order.pickup_uf},{city:rest&&rest.city,uf:rest&&rest.uf},{city:order&&order.delivery_city,uf:order&&order.delivery_uf}]}
function nextFoodDriver(order){if(!serviceAllowed('delivery',foodOrderContexts(order)))return order;const q=JSON.parse(order.queue||'[]');let id=null;while(q.length){const cand=q.shift();const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(cand);if(driverAvailable(d,order.category,'food')){id=cand;break}}db.prepare('UPDATE food_orders SET queue=?,driver_id=?,status=? WHERE id=?').run(JSON.stringify(q),id||null,id?'chamando_entregador':'sem_entregador',order.id);return db.prepare('SELECT * FROM food_orders WHERE id=?').get(order.id)}
const GPS_FRESH_MS=90000;
// Um serviço por vez: o mesmo motorista faz corrida OU entrega Up Food.
// Fazendo um, não recebe nem aceita outro (nem corrida, nem entrega).
// v1.5 conector motorista<->passageiro: servico velho preso nao pode deixar
// motorista livre "ocupado" para sempre. Chamando alem da janela de aceite,
// aceita/em_viagem e entrega muito antigos sao encerrados com historico
// preservado (status cancelada + mensagem), liberando o radar.
const STALE_ACCEPTED_MS=3*60*60*1000,STALE_TRIP_MS=12*60*60*1000;
const staleReleaseAt=new Map();function releaseStaleDriverServices(driverId){const last=staleReleaseAt.get(driverId)||0;if(Date.now()-last<30000)return;staleReleaseAt.set(driverId,Date.now());try{const t=Date.now();
 for(const r of db.prepare("SELECT * FROM rides WHERE driver_id=? AND status IN('chamando','aceita','em_viagem')").all(driverId)){
  const started=r.call_driver_started_at?new Date(r.call_driver_started_at).getTime():0;
  const created=r.created_at?new Date(r.created_at).getTime():0;
  const stale=(r.status==='chamando'&&((started&&t-started>4*CALL_DRIVER_MS)||rideCallStale(r)))||(r.status==='aceita'&&created&&t-created>STALE_ACCEPTED_MS)||(r.status==='em_viagem'&&created&&t-created>STALE_TRIP_MS);
  if(!stale)continue;
  if(r.status==='chamando'){db.prepare("UPDATE rides SET driver_id=NULL,status='buscando',call_driver_started_at=NULL WHERE id=?").run(r.id)}
  else{db.prepare("UPDATE rides SET status='cancelada',taximeter_km=0,taximeter_price=NULL,taximeter_lat=NULL,taximeter_lng=NULL,taximeter_at=NULL,taximeter_started_at=NULL WHERE id=?").run(r.id);try{db.prepare('INSERT INTO messages(ride_id,sender,sender_id,text,created_at) VALUES(?,?,?,?,?)').run(r.id,'sistema',0,'Serviço antigo encerrado automaticamente para liberar o motorista. Histórico preservado.',now())}catch(e){}}
 }
 for(const o of db.prepare("SELECT * FROM food_orders WHERE driver_id=? AND status IN('chamando_entregador','aceito_entregador','em_entrega','retornando_estabelecimento')").all(driverId)){
  const created=o.created_at?new Date(o.created_at).getTime():0;
  if(created&&t-created>STALE_TRIP_MS)db.prepare("UPDATE food_orders SET status='cancelado',driver_id=NULL WHERE id=?").run(o.id);
 }
}catch(e){}}
function driverActiveService(id,except){releaseStaleDriverServices(id);const r=db.prepare("SELECT * FROM rides WHERE driver_id=? AND status IN('chamando','aceita','em_viagem','aguardando_pagamento') ORDER BY id").all(id).filter(x=>!rideCallStale(x)).find(x=>!(except&&except.type==='corrida'&&except.id===x.id));if(r)return{type:'corrida',id:r.id,status:r.status};const o=db.prepare("SELECT * FROM food_orders WHERE driver_id=? AND status IN('chamando_entregador','aceito_entregador','em_entrega','retornando_estabelecimento') ORDER BY id").all(id).filter(x=>x.status!=='chamando_entregador'||serviceAllowed('delivery',foodOrderContexts(x))).find(x=>!(except&&except.type==='entrega'&&except.id===x.id));if(o)return{type:'entrega',id:o.id,status:o.status};return null}
function driverBusy(id,exceptRideId){return !!driverActiveService(id,exceptRideId?{type:'corrida',id:exceptRideId}:undefined)}
// ===== Fechamento diário do motorista: o dia fecha à 00h (Brasília), o Pix do
// repasse vence às 10h do dia seguinte, com tolerância para regularizar até
// às 12h (meio-dia). Depois das 12h sem pagar: trava total (inadimplente, não
// fica online nem recebe chamada) até pagar. Pagou: libera na hora.
const daySP=iso=>new Intl.DateTimeFormat('en-CA',{timeZone:TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso));
const closingDueAt=day=>new Date(Date.parse(day+'T10:00:00-03:00')+86400000).toISOString();
const closingBlockAt=day=>new Date(Date.parse(day+'T12:00:00-03:00')+86400000).toISOString(); // v42: tolerância até 12h; depois trava total
const PAYMENT_METHODS={pix:'Pix',cartao:'Cartão',dinheiro:'Dinheiro'};
const paymentMethod=v=>{const x=String(v||'pix').trim().toLowerCase();return PAYMENT_METHODS[x]?x:null};
const paymentLabel=v=>({pix:'Pix',cartao:'Cartão (maquininha do motorista)',dinheiro:'Dinheiro'}[paymentMethod(v)||'pix']);
function platformPix(){return getSet('platform_pix')||null}
// Mapbox (v39): token público configurável por ambiente ou Gestão 0001.
// Sem token, o aplicativo usa o mapa atual (OpenStreetMap/MapLibre, Mapa/3D).
// O token nunca vai no repositório, log, health, configuração pública ou
// visão geral da Gestão; só é entregue, sem cache, a sessão logada para o
// navegador carregar o Mapbox GL JS. Usar somente token público (pk.) com
// restrição de URL/domínio no Mapbox; nunca token secreto (sk.). Nada aqui
// ativa cobrança: conta/cartão/limites são manuais do responsável no Mapbox.
function mapboxStored(){const v=getSet('mapbox');return v&&typeof v==='object'?v:{}}
function mapboxConfig(){
 const envToken=String(process.env.MAPBOX_ACCESS_TOKEN||process.env.MAPBOX_PUBLIC_TOKEN||'').trim();
 const envStyle=String(process.env.MAPBOX_STYLE_URL||'').trim();
 const stored=mapboxStored();
 const storedToken=String(stored.access_token||'').trim();
 // v47: só token público pk. Token secreto sk. (ambiente ou salvo) é recusado
 // e o Mapbox fica desligado (fallback atual), nunca é entregue ao navegador.
 const envInvalid=!!envToken&&!validMapboxToken(envToken);
 const storedInvalid=!envToken&&!!storedToken&&!validMapboxToken(storedToken);
 const accessToken=envInvalid||storedInvalid?'':(envToken||storedToken);
 const styleUrl=envStyle||String(stored.style_url||'').trim();
 const configured=!!accessToken&&validMapboxStyle(styleUrl);
 const enabled=configured&&stored.enabled!==false&&String(process.env.MAPBOX_ENABLED||'').toLowerCase()!=='false';
 return {access_token:enabled?accessToken:'',style_url:configured?styleUrl:'',configured,enabled,
  source:envInvalid?'env_invalid_token':storedInvalid?'stored_invalid_token':envToken?'env':storedToken?'gestao':'none',
  invalid_token:envInvalid||storedInvalid,style_configured:!!styleUrl&&validMapboxStyle(styleUrl)};
}
function mapboxStatus(){const c=mapboxConfig();return {configured:c.configured,enabled:c.enabled,invalid_token:!!c.invalid_token,source:c.source,style_configured:c.style_configured,provider:c.enabled?'mapbox':'atual',search_provider:c.enabled?'mapbox-search-box':'photon-nominatim',search_language:'pt',search_country:'BR',map_modes:['mapa','3d'],controls:['navigation','geolocate','fullscreen','scale','attribution'],fallback:'OpenStreetMap/MapLibre + Photon/Nominatim'}}
function validMapboxToken(v){return /^pk\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(String(v||'').trim())}
function validMapboxStyle(v){const x=String(v||'').trim();return !x||/^mapbox:\/\/styles\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(x)}
// Taxa cadastral inicial do motorista: R$ 49,99 no primeiro cadastro, para a
// central, com 5 dias para pagar. Nesse prazo o motorista já pode ficar
// online e fazer corrida/entrega; só depois do vencimento, sem pagar, ele
// perde o acesso às chamadas até pagar. Ao finalizar o cadastro gera o link
// de pagamento (Pix QR/copia e cola da chave da plataforma).
// Indicação em 24h: se um amigo se cadastrar pelo código/link de indicação
// em até 24 horas do cadastro do motorista que indicou, quem indicou fica
// isento da taxa. Depois das 24h a indicação é registrada, sem isenção.
// Motoristas já cadastrados antes desta regra ficam 'isento'; motorista
// externo de parceiro (sem cadastro Up Top) também não paga.
function addMs(iso,ms){return new Date(new Date(iso).getTime()+ms).toISOString()}
function driverSignupFeePending(d){return !!(DRIVER_SIGNUP_FEE_ENABLED&&d&&d.signup_fee_status==='pendente')}
function driverSignupFeeDueAt(d){if(!d)return null;if(d.signup_fee_due_at)return d.signup_fee_due_at;if(d.created_at)return addMs(d.created_at,DRIVER_SIGNUP_FEE_DAYS*86400000);return null}
function driverSignupFeeOverdue(d){const due=driverSignupFeeDueAt(d);return !!(driverSignupFeePending(d)&&due&&Date.now()>new Date(due).getTime())}
function driverReferralDeadlineAt(d){if(!d)return null;if(d.referral_deadline_at)return d.referral_deadline_at;if(d.created_at)return addMs(d.created_at,DRIVER_REFERRAL_HOURS*3600000);return null}
function makeReferralCode(){const chars='ABCDEFGHJKMNPQRSTUVWXYZ23456789';let code='';for(let i=0;i<8;i++)code+=chars[crypto.randomInt(chars.length)];return 'UP'+code}
function ensureDriverReferralCode(d){
 if(!d)return null;if(d.referral_code)return d.referral_code;
 for(let i=0;i<20;i++){const code=makeReferralCode();
  try{db.prepare('UPDATE drivers SET referral_code=? WHERE id=? AND (referral_code IS NULL OR referral_code=\'\')').run(code,d.id);
   const row=db.prepare('SELECT referral_code FROM drivers WHERE id=?').get(d.id);if(row&&row.referral_code)return row.referral_code}catch(e){}}
 return null;
}
// 1.5 motorista de confiança: cada motorista tem link próprio de início de
// viagem (/confianca/CODIGO). Passageiro abre, cadastra/entra normal e chama
// aquele motorista primeiro se online/disponível, categoria compatível e
// até 15 km do embarque. Longe (>15 km), offline, ocupado, recusa ou
// timeout: cai automaticamente no motorista livre mais próximo pelo radar
// normal 2/5/15 km — nunca na central. Link público só mostra primeiro
// nome, categoria e cidade; nunca telefone/CPF.
const TRUSTED_DRIVER_MAX_KM=15;
function makeTrustedLinkCode(){const chars='ABCDEFGHJKMNPQRSTUVWXYZ23456789';let code='';for(let i=0;i<10;i++)code+=chars[crypto.randomInt(chars.length)];return 'MC'+code}
function ensureTrustedLinkCode(d){
 if(!d)return null;if(d.trusted_link_code)return d.trusted_link_code;
 for(let i=0;i<20;i++){const code=makeTrustedLinkCode();
  try{db.prepare('UPDATE drivers SET trusted_link_code=? WHERE id=? AND (trusted_link_code IS NULL OR trusted_link_code=\'\')').run(code,d.id);
   const row=db.prepare('SELECT trusted_link_code FROM drivers WHERE id=?').get(d.id);if(row&&row.trusted_link_code)return row.trusted_link_code}catch(e){}}
 return null;
}
function trustedDriverLink(d){const code=ensureTrustedLinkCode(d);return code?PUBLIC_APP_URL+'confianca/'+encodeURIComponent((d.matricula?d.matricula+'-':'')+code):null} // link direcionado à matrícula daquele motorista
function trustedDriverByCode(code){const c=String(code||'').trim().toUpperCase();if(!c)return null;const m=c.match(/^(\d+)-(.+)$/);const onlyCode=m?m[2]:c;const d=db.prepare('SELECT * FROM drivers WHERE upper(trusted_link_code)=?').get(onlyCode)||null;if(!d)return null;if(m&&+m[1]!==+d.matricula)return null;return d} // matrícula do link tem que ser a daquele motorista
function publicTrustedDriver(d){if(!d)return null;const first=String(d.name||'Motorista').trim().split(/\s+/)[0];return{first_name:first,matricula:d.matricula||null,category:d.category,category_label:(typeof CAT_LABELS!=='undefined'&&CAT_LABELS[d.category])||d.category,city:d.city||null,uf:d.uf||null,code:ensureTrustedLinkCode(d),link:trustedDriverLink(d),max_km:TRUSTED_DRIVER_MAX_KM,approved:d.status==='aprovado'&&!!d.vehicle_approved,note:'Você vai chamar '+first+(d.matricula?' (matrícula '+d.matricula+')':'')+', seu motorista de confiança, se ele estiver online e a até 15 km do seu embarque. Se ele estiver longe, offline ou não aceitar, a Up Top chama automaticamente o motorista livre mais próximo de você.'}}
function trustedDriverEligible(ride,d){return !!(ride&&d&&+ride.preferred_driver_id===+d.id&&driverAvailable(d,ride.category,undefined,ride.id)&&validGps(d.lat,d.lng)&&validGps(ride.olat,ride.olng)&&haversine(+ride.olat,+ride.olng,d.lat,d.lng)<=TRUSTED_DRIVER_MAX_KM&&(!ride.partner_id||d.partner_id===ride.partner_id))}

function driverMenuStats(d){
 const accepted=d.calls_accepted||0,rejected=d.calls_rejected||0,finished=d.services_finished||0,cancelled=d.services_cancelled||0;
 const pct=(a,b)=>(a+b)>0?Math.round(a/(a+b)*100):null;
 const rides=db.prepare("SELECT COALESCE(SUM(driver_share),0) share,COALESCE(SUM(guarantee),0) guarantee,COUNT(*) n FROM rides WHERE driver_id=? AND status='finalizada'").get(d.id);
 const food=db.prepare("SELECT COALESCE(SUM(delivery_fee),0) fee,COUNT(*) n FROM food_orders WHERE driver_id=? AND status='finalizado'").get(d.id);
 const today=daySP(now());
 const ridesToday=db.prepare("SELECT COALESCE(SUM(driver_share),0) share,COUNT(*) n FROM rides WHERE driver_id=? AND status='finalizada' AND finished_at IS NOT NULL").all(d.id).filter(r=>true);
 // ganhos de hoje calculados em JS pelo dia de Brasília
 let hoje=0,hojeN=0;for(const r of db.prepare("SELECT driver_share,finished_at FROM rides WHERE driver_id=? AND status='finalizada' AND finished_at IS NOT NULL").all(d.id))if(daySP(r.finished_at)===today){hoje+=r.driver_share||0;hojeN++}
 for(const o of db.prepare("SELECT delivery_fee,finished_at FROM food_orders WHERE driver_id=? AND status='finalizado' AND finished_at IS NOT NULL").all(d.id))if(daySP(o.finished_at)===today){hoje+=o.delivery_fee||0;hojeN++}
 const indicados=db.prepare('SELECT COUNT(*) n FROM drivers WHERE referred_by_driver_id=?').get(d.id).n;
 // Fundo de garantia INDIVIDUAL: só os 5% das próprias corridas deste motorista, nunca pool/grupo/outro motorista.
 const closingsFundo=db.prepare('SELECT day,guarantee,status FROM driver_daily_closings WHERE driver_id=? ORDER BY day DESC').all(d.id);
 const fundoDestinado=money(closingsFundo.filter(c=>c.status==='pago').reduce((a,c)=>a+(c.guarantee||0),0));
 const fundoPendente=money(Math.max(0,(rides.guarantee||0)-fundoDestinado));
 const fundoIndividual={individual:true,saldo:money(rides.guarantee||0),pendente:fundoPendente,destinado:fundoDestinado,extrato:closingsFundo.map(c=>({dia:c.day,valor:money(c.guarantee||0),status:c.status==='pago'?'destinado':'pendente'})),nota:'Fundo individual: só os 5% acumulados das suas próprias corridas; cobertura limitada ao seu saldo individual.'};
 return{taxa_aceitacao:pct(accepted,rejected),taxa_finalizacao:pct(finished,cancelled),
  chamadas_aceitas:accepted,chamadas_recusadas:rejected,servicos_finalizados:finished,servicos_cancelados:cancelled,
  ganhos:{hoje:money(hoje),hoje_servicos:hojeN,total:money((rides.share||0)+(food.fee||0)),corridas:rides.n,corridas_valor:money(rides.share||0),entregas:food.n,entregas_valor:money(food.fee||0),fundo_garantia:money(rides.guarantee||0)},
  recompensas:{fundo_garantia:money(rides.guarantee||0),fundo_garantia_individual:fundoIndividual,indicados,taxa_isenta:!!(d.signup_fee_status==='isento'&&d.signup_fee_exempt_reason==='indicacao_24h')},
  indicacao:{codigo:ensureDriverReferralCode(d),prazo_horas:DRIVER_REFERRAL_HOURS,prazo_ate:driverReferralDeadlineAt(d),prazo_ate_br:fmtBR(driverReferralDeadlineAt(d)),dentro_do_prazo:!!(driverReferralDeadlineAt(d)&&Date.now()<=new Date(driverReferralDeadlineAt(d)).getTime()),indicados}};
}
function bumpDriverStat(id,col){if(!id||!['calls_accepted','calls_rejected','services_finished','services_cancelled'].includes(col))return;try{db.prepare('UPDATE drivers SET '+col+'=COALESCE('+col+',0)+1 WHERE id=?').run(id)}catch(e){}}
function ensureDriverSignupFee(d){
 if(!d)return d;
 if(driverSignupFeePending(d)&&!d.signup_fee_due_at){
  const due=addMs(now(),DRIVER_SIGNUP_FEE_DAYS*86400000),ref=addMs(now(),DRIVER_REFERRAL_HOURS*3600000);
  db.prepare('UPDATE drivers SET signup_fee_due_at=?,referral_deadline_at=COALESCE(referral_deadline_at,?) WHERE id=?').run(due,ref,d.id);
  d=db.prepare('SELECT * FROM drivers WHERE id=?').get(d.id);
 }
 ensureDriverReferralCode(d);
 if(!driverSignupFeePending(d))return db.prepare('SELECT * FROM drivers WHERE id=?').get(d.id)||d;
 let token=d.signup_fee_token,payload=d.signup_fee_pix_payload;
 if(!token)token=tok();
 const pp=platformPix();
 payload=(pp&&pp.pix_key)?pixPayload({key:pp.pix_key,name:pp.pix_name||'Up Top Brasil',city:pp.pix_city||'BRASIL',amount:DRIVER_SIGNUP_FEE,description:'Taxa cadastro motorista Up Top',txid:'TAXA'+d.id}):null;
 if(token!==d.signup_fee_token||payload!==d.signup_fee_pix_payload)
  db.prepare('UPDATE drivers SET signup_fee_token=?,signup_fee_pix_payload=? WHERE id=?').run(token,payload,d.id);
 return db.prepare('SELECT * FROM drivers WHERE id=?').get(d.id);
}
async function pubDriverSignupFee(d){
 if(!d)return null;
 d=ensureDriverSignupFee(d);
 const rawStatus=d.signup_fee_status||'isento',status=(!DRIVER_SIGNUP_FEE_ENABLED&&rawStatus==='pendente')?'suspensa_ate_lojas':rawStatus,due=driverSignupFeeDueAt(d),overdue=driverSignupFeeOverdue(d);
 const diasRestantes=status==='pendente'&&due?Math.max(0,Math.ceil((new Date(due).getTime()-Date.now())/86400000)):null;
 return{valor:(status==='isento'||status==='suspensa_ate_lojas')?null:(d.signup_fee_amount??DRIVER_SIGNUP_FEE),
  valor_br:(status==='isento'||status==='suspensa_ate_lojas')?null:fmtMoneyBR(d.signup_fee_amount??DRIVER_SIGNUP_FEE),
  status,status_label:status==='suspensa_ate_lojas'?'Taxa inicial suspensa — não cobrar agora; só após as lojas':status==='pendente'?(overdue?'Taxa de cadastro vencida':'Taxa de cadastro pendente — pode trabalhar, pague em até '+DRIVER_SIGNUP_FEE_DAYS+' dias'):({pago:'Taxa de cadastro paga',isento:d.signup_fee_exempt_reason==='indicacao_24h'?'Taxa de cadastro isenta por indicação em 24h':'Sem taxa de cadastro'}[status]||status),
  destino:'central',cobranca_ativa:DRIVER_SIGNUP_FEE_ENABLED,somente_apos_lojas:!DRIVER_SIGNUP_FEE_ENABLED,prazo_dias:DRIVER_SIGNUP_FEE_DAYS,vencimento_em:due,vencimento_em_br:fmtBR(due),dias_restantes:diasRestantes,vencida:overdue,
  pode_trabalhar:status!=='pendente'||!overdue,
  indicacao:{codigo:ensureDriverReferralCode(d),prazo_horas:DRIVER_REFERRAL_HOURS,prazo_ate:driverReferralDeadlineAt(d),prazo_ate_br:fmtBR(driverReferralDeadlineAt(d)),dentro_do_prazo:!!(driverReferralDeadlineAt(d)&&Date.now()<=new Date(driverReferralDeadlineAt(d)).getTime()),indicados:db.prepare('SELECT COUNT(*) n FROM drivers WHERE referred_by_driver_id=?').get(d.id).n,regra:'Indique um amigo em até 24h do seu cadastro: se ele se cadastrar pelo seu código/link nesse prazo, você fica isento da taxa de cadastro.'},
  isento_em:d.signup_fee_exempt_at||null,isento_em_br:fmtBR(d.signup_fee_exempt_at),isento_motivo:d.signup_fee_exempt_reason||null,
  payment_path:status==='pendente'&&d.signup_fee_token?'/pagamento/taxa-cadastro-motorista/'+d.signup_fee_token:null,
  pix_payload:status==='pendente'?d.signup_fee_pix_payload||null:null,
  pix_qr:status==='pendente'&&d.signup_fee_pix_payload?await pixQr(d.signup_fee_pix_payload):null,
  pix_disponivel:!!(status==='pendente'&&d.signup_fee_pix_payload),
  pago_em:d.signup_fee_paid_at||null,pago_em_br:fmtBR(d.signup_fee_paid_at),pago_por:d.signup_fee_paid_by||null};
}
function processDailyClosings(){
 ensureDriverMatriculas();
 const today=daySP(now());
 const rides=db.prepare("SELECT * FROM rides WHERE status='finalizada' AND driver_id IS NOT NULL AND finished_at IS NOT NULL").all();
 const groups={};
 for(const r of rides){const day=daySP(r.finished_at),k=r.driver_id+'|'+day;
  groups[k]=groups[k]||{driver_id:r.driver_id,day,rides_count:0,gross:0,driver_share:0,guarantee:0,platform_share:0,legal_share:0,partner_share:0};
  const g=groups[k];g.rides_count++;g.gross+=r.final_price||0;g.driver_share+=r.driver_share||0;g.guarantee+=r.guarantee||0;
  g.platform_share+=r.platform_share||0;g.legal_share+=r.legal_share||0;g.partner_share+=r.partner_share||0}
 for(const g of Object.values(groups)){
  // Repasse diário total 17%: plataforma 10% (ou Up Top 5% + parceiro 5%)
  // + fundo de garantia 5% + jurídico da cidade 2%, tudo no mesmo Pix.
  const amount=money(g.platform_share+g.partner_share+g.guarantee+g.legal_share),due=closingDueAt(g.day);
  let row=db.prepare('SELECT * FROM driver_daily_closings WHERE driver_id=? AND day=?').get(g.driver_id,g.day);
  if(!row){const info=db.prepare('INSERT INTO driver_daily_closings(driver_id,day,created_at) VALUES(?,?,?)').run(g.driver_id,g.day,now());row=db.prepare('SELECT * FROM driver_daily_closings WHERE id=?').get(info.lastInsertRowid)}
  let status=row.status;
  if(status!=='pago'){
   if(amount<=0)status='sem_comissao';
   else if(g.day>=today)status='aberto'; // hoje: fecha à 00h
   else if(Date.now()>new Date(closingBlockAt(g.day)).getTime())status='inadimplente'; // passou das 12h: trava total
   else if(Date.now()>new Date(due).getTime())status='tolerancia'; // 10h-12h: regularizar, ainda trabalha
   else status='aguardando_pagamento';
  }
  let payload=row.pix_payload;
  const pp=platformPix();
  if(status!=='pago'&&g.day<today&&amount>0&&pp&&pp.pix_key){
   payload=pixPayload({key:pp.pix_key,name:pp.pix_name||'Up Top Brasil',city:pp.pix_city||'BRASIL',amount,description:'Comissao Up Top '+g.day,txid:'FECH'+row.id});
  }
  db.prepare('UPDATE driver_daily_closings SET rides_count=?,gross=?,driver_share=?,guarantee=?,platform_share=?,legal_share=?,partner_share=?,amount_due=?,status=?,pix_payload=?,due_at=?,updated_at=? WHERE id=?')
   .run(g.rides_count,money(g.gross),money(g.driver_share),money(g.guarantee),money(g.platform_share),money(g.legal_share),money(g.partner_share),amount,status,payload,due,now(),row.id);
 }
 // Passou das 12h e não pagou: trava total, inadimplente sai de online e não recebe chamada
 // nova (serviço já aceito/em andamento não é interrompido).
 try{db.prepare(`UPDATE drivers SET online=0 WHERE online=1 AND id IN (SELECT driver_id FROM driver_daily_closings WHERE status='inadimplente')
  AND id NOT IN (SELECT driver_id FROM rides WHERE driver_id IS NOT NULL AND status IN ('aceita','em_viagem','aguardando_pagamento'))
  AND id NOT IN (SELECT driver_id FROM food_orders WHERE driver_id IS NOT NULL AND status IN ('aceito_entregador','em_entrega','retornando_estabelecimento'))`).run()}catch(e){}
}
function driverOverdueClosing(driverId){
 processDailyClosings();
 return db.prepare("SELECT * FROM driver_daily_closings WHERE driver_id=? AND status='inadimplente' ORDER BY day LIMIT 1").get(driverId)||null;
}
async function pubClosing(c){
 const d=db.prepare('SELECT name,city,uf,matricula,partner_id FROM drivers WHERE id=?').get(c.driver_id)||{};
 const repassePct=c.amount_due>0?17:0; // regra nominal: plataforma/parceiro 10 + fundo 5 + jurídico 2
 return{...c,driver_name:d.name||null,driver_city:d.city||null,driver_uf:d.uf||null,matricula:d.matricula||null,
  day_br:c.day.split('-').reverse().join('/'),due_at_br:fmtBR(c.due_at),block_at:closingBlockAt(c.day),block_at_br:fmtBR(closingBlockAt(c.day)),tolerancia_ate_br:fmtBR(closingBlockAt(c.day)),pendente:['aguardando_pagamento','tolerancia','inadimplente'].includes(c.status),em_tolerancia:c.status==='tolerancia',trava_total:c.status==='inadimplente',paid_at_br:fmtBR(c.paid_at),
  repasse_pct:repassePct,porcentagem_repasse:repassePct,repasse_diario_obrigatorio:true,destino_pix:'administrador',pix_administrador_obrigatorio:true,pix_administrador_cadastrado:!!(platformPix()&&platformPix().pix_key),
  plataforma_pct:c.amount_due>0?((c.partner_share||0)>0?5:10):0,
  parceiro_pct:(c.partner_share||0)>0?5:0,
  fundo_pct:c.amount_due>0?5:0,
  juridico_pct:c.amount_due>0?2:0,
  repasse_discriminado:{plataforma:c.platform_share,parceiro:c.partner_share||0,fundo_garantia:c.guarantee,juridico:c.legal_share,total:c.amount_due,total_pct:repassePct},
  pix_code:c.pix_payload||null,pix_copia_e_cola:c.pix_payload||null,
  pix_qr:c.pix_payload?await pixQr(c.pix_payload):null,
  status_label:({aberto:'Aberto — fecha à 00h; repasse diário obrigatório ao Pix do administrador',aguardando_pagamento:'Pendente — repasse diário obrigatório ao Pix do administrador, vence às 10h (tolerância até 12h)',tolerancia:'Pendente em tolerância — pague o Pix do administrador até 12h, depois trava total',inadimplente:'Inadimplente — trava total após 12h, sem acesso às corridas até pagar o Pix do administrador',pago:'Pago — liberado',sem_comissao:'Sem comissão'}[c.status]||c.status)};
}

// ===== Cidade da chamada: liberado para pedir em qualquer lugar do Brasil,
// mas a chamada só cai para motorista que está na MESMA cidade do passageiro.
// Cada cidade é identificada pelo código IBGE quando possível; sem código,
// vale nome do município + UF. Nunca chama outra cidade/região: sem ninguém
// na cidade, a chamada aguarda na mesma cidade até um motorista ficar livre.
function ufFromState(v){const s=String(v||'').trim();if(/^[A-Za-z]{2}$/.test(s))return s.toUpperCase();const n=normPlace(s);for(const [uf,name] of Object.entries(UF_NAMES))if(normPlace(name)===n)return uf;return ''}
function cityIdentity(x){if(!x)return null;const city=String(x.city||x.name||x.origin_city||x.current_city||'').trim();const uf=ufFromState(x.uf||x.state||x.origin_uf||x.current_uf||'');const code=String(x.code||x.city_code||x.ibge_code||x.origin_city_code||x.current_city_code||'').replace(/\D/g,'');return city||code||uf?{city,uf,code:code||null}:null}
function sameCity(a,b){a=cityIdentity(a);b=cityIdentity(b);if(!a||!b)return false;if(a.code&&b.code)return a.code===b.code;if(a.city&&b.city){if(normPlace(a.city)!==normPlace(b.city))return false;return !a.uf||!b.uf||a.uf===b.uf}return !!(a.uf&&b.uf&&a.uf===b.uf)}
function driverCity(d){return d?cityIdentity({city:d.current_city||d.city,uf:d.current_uf||d.uf,code:d.current_city_code||d.city_code}):null}
function rideCity(r){return r?cityIdentity({city:r.origin_city,uf:r.origin_uf,code:r.origin_city_code}):null}
function cityLabel(c){c=cityIdentity(c);return c&&c.city?c.city+(c.uf?'/'+c.uf:''):(c&&c.uf?(UF_NAMES[c.uf]||c.uf)+'/'+c.uf:'sua cidade')}
async function withIbgeCode(c){c=cityIdentity(c);if(!c||c.code||!c.city||!c.uf)return c;try{const list=await ibgeMunicipios(c.uf);const hit=(list||[]).find(x=>normPlace(x.nome)===normPlace(c.city));if(hit&&hit.id)c.code=String(hit.id)}catch(e){}return c}
async function resolveCityAt(lat,lng,fallback){
 const fb=cityIdentity(fallback);
 if(Number.isFinite(+lat)&&Number.isFinite(+lng)&&lat!==null&&lng!==null&&lat!==''&&lng!==''){
  try{const rev=await geocodeReverseCity(+lat,+lng);const c=cityIdentity({city:rev&&rev.city,uf:rev&&rev.state,code:rev&&rev.code});
   if(c&&c.city)return await withIbgeCode(c)}catch(e){}
 }
 return await withIbgeCode(fb);
}
async function saveDriverCurrentCity(uid,lat,lng){
 const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(uid);if(!d||!Number.isFinite(+lat)||!Number.isFinite(+lng))return d;
 if(d.current_city&&d.current_city_lat!=null&&d.current_city_lng!=null&&haversine(+lat,+lng,d.current_city_lat,d.current_city_lng)<3)return d;
 const c=await resolveCityAt(+lat,+lng,{city:d.city,uf:d.uf,code:d.city_code});
 if(c&&c.city)db.prepare('UPDATE drivers SET current_city=?,current_uf=?,current_city_code=?,current_city_lat=?,current_city_lng=?,current_city_at=? WHERE id=?').run(c.city,c.uf||null,c.code||null,+lat,+lng,now(),uid);
 return db.prepare('SELECT * FROM drivers WHERE id=?').get(uid);
}
async function savePassengerCurrentCity(uid,lat,lng,fallback){
 const c=await resolveCityAt(lat,lng,fallback);
 if(c&&c.city)db.prepare('UPDATE passengers SET current_city=?,current_uf=?,current_city_code=? WHERE id=?').run(c.city,c.uf||null,c.code||null,uid);
 return c;
}

const CALL_FIRST_ROUND_MAX_KM=2,CALL_SECOND_ROUND_MAX_KM=5,CALL_THIRD_ROUND_MAX_KM=15,CALL_MAX_KM=CALL_THIRD_ROUND_MAX_KM,CALL_SECOND_ROUND_AFTER_MS=15000,CALL_THIRD_ROUND_AFTER_MS=30000,CALL_WAIT_MAX_MS=120000; // 1.5 radar final: 0-15s até 2 km; 15-30s até 5 km; 30s-2min (tempo máximo) até 15 km
// Fonte única pública: aplicativo, site e sistema leem daqui (mesmo servidor/banco).
const PUBLIC_APP_URL='https://uptopbrasil.com.br/';
const PUBLIC_SITE_URL=PUBLIC_APP_URL+'site';
const PUBLIC_CONTACT={phone_display:'(49) 99996-9277',phone_e164:'+5549999969277',whatsapp_url:'https://wa.me/5549999969277?text=Ol%C3%A1%2C%20preciso%20de%20ajuda%20na%20Up%20Top',email:'contatouptopbrasil@gmail.com'};
function registrationCampaignConfig(){return{available:true,scope:'todas_as_cidades_do_brasil_com_vias',passenger:true,driver:true,population_limit:null,city_approval_required:false,label:'Corridas liberadas para todo o Brasil',note:'Corridas liberadas para todo o Brasil'}}
const PUBLIC_SERVICES={passenger:{label:'Passageiro',available:true},driver:{label:'Motorista',available:true},partner:{label:'Parceiro Up Top',available:true,path:'/parceiro'},food:{label:'Up Food',available:false},shopping:{label:'Up Shopping',available:false},delivery:{label:'Up Delivery',available:false}};
function publicConfig(){const locks=getServiceLocks();const svc=(key,label)=>{const st=serviceLockState(key);return{label,available:st.available,enabled_global:st.enabled_global,available_cities:st.cities,available_ufs:st.ufs}};return{ok:true,...serverTime(),brand:'Up Top Brasil',app_url:PUBLIC_APP_URL,site_url:PUBLIC_SITE_URL,logo_public:'/logo.png',logo_app:'/logo-app.png',contact:{...PUBLIC_CONTACT},services:{passenger:{label:'Passageiro',available:true},driver:{label:'Motorista',available:true},partner:{label:'Parceiro Up Top',available:true,path:'/parceiro'},food:svc('food','Up Food'),shopping:svc('shopping','Up Shopping'),delivery:svc('delivery','Up Delivery')},service_locks:locks,unavailable_message:'Indisponível por enquanto para essa região.',call:{gps_required:true,first_round_max_km:CALL_FIRST_ROUND_MAX_KM,second_round_max_km:CALL_SECOND_ROUND_MAX_KM,third_round_max_km:CALL_THIRD_ROUND_MAX_KM,second_round_after_seconds:15,third_round_after_seconds:30,wait_max_seconds:120,max_km:CALL_MAX_KM,ordering:'osrm_vias',test_call_without_driver:true},availability_api:'/api/public/availability',partners_api:'/api/partners',registration_campaign:registrationCampaignConfig(),driver_registration:driverRegistrationConfig(),install:{available:true,manifest:'/manifest.webmanifest',label:'⬇ Baixar / instalar aplicativo'},maps:mapboxStatus()}}
function validGps(lat,lng){return lat!==null&&lat!==undefined&&lat!==''&&lng!==null&&lng!==undefined&&lng!==''&&Number.isFinite(+lat)&&Number.isFinite(+lng)&&Math.abs(+lat)<=90&&Math.abs(+lng)<=180}
function callRoundMaxKm(round){return +round>=3?CALL_THIRD_ROUND_MAX_KM:(+round>=2?CALL_SECOND_ROUND_MAX_KM:CALL_FIRST_ROUND_MAX_KM)}
function callRoundForElapsedMs(ms){return ms>=CALL_THIRD_ROUND_AFTER_MS?3:(ms>=CALL_SECOND_ROUND_AFTER_MS?2:1)}
function rideCallElapsedMs(ride,atMs){if(!ride)return 0;const base=ride.call_radar_started_at||(ride.preferred_driver_id?null:ride.created_at);if(!base)return 0;const t=new Date(base).getTime();return Number.isFinite(t)?Math.max(0,(atMs||Date.now())-t):0} // confianca primeiro (ate 15km); fallback radar recomeca do 2km: relogio das faixas so anda a partir de call_radar_started_at
function rideCallRound(ride,atMs){if(ride&&['buscando','chamando','sem_motorista'].includes(ride.status))return callRoundForElapsedMs(rideCallElapsedMs(ride,atMs));return Math.min(3,Math.max(1,+((ride&&ride.call_round)||1)))}
const callRouteCache=new Map();
// Ordena motoristas pela distância real nas vias (OSRM Table: motorista -> passageiro).
// Elegibilidade pelo raio em linha reta da rodada (2/5/15 km); ordem da fila pelas vias, mais próximo primeiro.
// Sem OSRM/timeout/sem rota, a chamada sai sem travar e a rota é calculada em segundo plano.
async function orderDriversByRoad(lat,lng,drivers){
 const list=(drivers||[]).map(d=>({...d,straight_km:d.distance_km??money(haversine(+lat,+lng,d.lat,d.lng)),road_km:null,road_minutes:null,distance_source:'calculando_rota'})).sort((a,b)=>a.straight_km-b.straight_km);
 if(!list.length||!validGps(lat,lng)||String(process.env.CALL_ROUTE_ROUTING||'').toLowerCase()==='off')return list.map(d=>({...d,distance_km:null}));
 const candidates=list.slice(0,25),rest=list.slice(25).map(d=>({...d,distance_km:null}));
 const key=[(+lat).toFixed(4),(+lng).toFixed(4),...candidates.map(d=>d.id+':'+(+d.lat).toFixed(4)+','+(+d.lng).toFixed(4))].join('|');
 const hit=callRouteCache.get(key);
 if(hit&&Date.now()-hit.at<30000)return hit.value.map(d=>({...d}));
 let ordered=null;
 try{
  const coords=[...candidates.map(d=>(+d.lng)+','+(+d.lat)),(+lng)+','+(+lat)].join(';');
  const sources=candidates.map((d,i)=>i).join(';');
  const url=OSRM_BASE_URL+'/table/v1/driving/'+coords+'?sources='+sources+'&destinations='+candidates.length+'&annotations=distance,duration';
  const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),OSRM_TIMEOUT_MS);let j=null;
  try{const r=await fetch(url,{signal:ctl.signal,headers:{'User-Agent':'UpTopBrasil/1.0 (chamada corrida; OSRM Table)'}});if(r.ok)j=await r.json()}finally{clearTimeout(timer)}
  const distances=j&&j.distances,durations=j&&j.durations;
  if(Array.isArray(distances)&&distances.length===candidates.length){
   const enriched=candidates.map((d,i)=>{const meters=distances[i]&&distances[i][0];const secs=durations&&durations[i]&&durations[i][0];const road=Number.isFinite(+meters)&&meters!==null?money(+meters/1000):null;const sane=road!==null&&road>=0&&road<=d.straight_km*4+50;return{...d,road_km:sane?road:null,road_minutes:sane&&Number.isFinite(+secs)&&secs!==null?Math.max(road>0.05?1:0,Math.ceil(+secs/60)):null,distance_km:sane?road:null,distance_source:sane?'osrm_vias':'calculando_rota'}});
   if(enriched.some(d=>d.distance_source==='osrm_vias'))ordered=[...enriched.filter(d=>d.distance_source==='osrm_vias').sort((a,b)=>a.road_km-b.road_km||a.straight_km-b.straight_km),...enriched.filter(d=>d.distance_source!=='osrm_vias').sort((a,b)=>a.straight_km-b.straight_km),...rest];
  }
 }catch(e){ordered=null}
 if(!ordered)ordered=list.map(d=>({...d,distance_km:d.straight_km}));
 if(ordered.some(d=>d.distance_source==='osrm_vias')){if(callRouteCache.size>500)callRouteCache.clear();callRouteCache.set(key,{at:Date.now(),value:ordered.map(d=>({...d}))})}
 return ordered;
}
// Rota viária motorista -> embarque (OSRM gratuito), assíncrona: a chamada
// sai na hora com "calculando rota…" e a tela atualiza no poll quando chega.
const callRoutePending=new Map();
async function driverPickupRoute(fromLat,fromLng,toLat,toLng){
 if(!validGps(fromLat,fromLng)||!validGps(toLat,toLng)||String(process.env.CALL_ROUTE_ROUTING||'').toLowerCase()==='off')return null;
 const straight=haversine(+fromLat,+fromLng,+toLat,+toLng);
 const key='pickup:'+[fromLat,fromLng,toLat,toLng].map(v=>(+v).toFixed(4)).join(',');
 const hit=callRouteCache.get(key);if(hit&&Date.now()-hit.at<30000)return hit.value;
 try{
  const url=OSRM_BASE_URL+'/route/v1/driving/'+(+fromLng)+','+(+fromLat)+';'+(+toLng)+','+(+toLat)+'?alternatives=1&overview=false&steps=false';
  const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),OSRM_TIMEOUT_MS);let j=null;
  try{const r=await fetch(url,{signal:ctl.signal,headers:{'User-Agent':'UpTopBrasil/1.0 (chamada motorista; rota ate embarque OSRM)'}});if(r.ok)j=await r.json()}finally{clearTimeout(timer)}
  const route=j&&Array.isArray(j.routes)&&j.routes[0];
  if(route&&Number.isFinite(+route.distance)){
   const road=money(+route.distance/1000);
   if(road>=0&&road<=straight*4+50){
    const value={road_km:road,road_minutes:+route.duration>0?Math.max(road>0.05?1:0,Math.ceil(+route.duration/60)):null,distance_source:'osrm_vias'};
    if(callRouteCache.size>500)callRouteCache.clear();callRouteCache.set(key,{at:Date.now(),value});return value;
   }
  }
 }catch(e){}
 return null;
}
function enrichCallRoute(rideId,driverId){
 const key=rideId+':'+driverId;if(callRoutePending.has(key))return callRoutePending.get(key);
 const job=(async()=>{
  const r=db.prepare('SELECT * FROM rides WHERE id=?').get(rideId);
  const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(driverId);
  if(!r||!d||+r.driver_id!==+driverId||r.status!=='chamando')return;
  const route=await driverPickupRoute(d.lat,d.lng,r.olat,r.olng);
  if(route)db.prepare("UPDATE rides SET call_distance_source='osrm_vias',call_driver_distance_km=?,call_driver_road_km=?,call_driver_road_minutes=?,call_route_status='pronta' WHERE id=? AND driver_id=? AND status='chamando'").run(route.road_km,route.road_km,route.road_minutes,rideId,driverId);
 })().catch(()=>{}).finally(()=>callRoutePending.delete(key));
 callRoutePending.set(key,job);return job;
}
function applyRoadOrdering(rideId,ordered){
 const r=db.prepare('SELECT * FROM rides WHERE id=?').get(rideId);
 if(!r||!['buscando','chamando','sem_motorista'].includes(r.status))return;
 const rejected=new Set(rideRejected(r)),timedOut=new Set(rideTimedOut(r));
 const usable=(ordered||[]).filter(d=>!rejected.has(+d.id));
 const meta=usable.map(d=>({id:d.id,road_km:d.road_km??null,road_minutes:d.road_minutes??null,straight_km:d.straight_km??null,distance_km:d.road_km??null,distance_source:d.distance_source||'calculando_rota'}));
 const queue=usable.filter(d=>+d.id!==+r.driver_id&&!timedOut.has(+d.id)).map(d=>d.id);
 db.prepare('UPDATE rides SET queue=?,call_queue_meta=? WHERE id=?').run(JSON.stringify(queue),JSON.stringify(meta),rideId);
 const cur=usable.find(d=>+d.id===+r.driver_id);
 if(cur&&cur.road_km!=null)db.prepare("UPDATE rides SET call_distance_source='osrm_vias',call_driver_distance_km=?,call_driver_road_km=?,call_driver_road_minutes=?,call_route_status='pronta' WHERE id=? AND driver_id=? AND status='chamando'").run(cur.road_km,cur.road_km,cur.road_minutes??null,rideId,r.driver_id);
}
// Não segura a chamada esperando o OSRM: usa o cache/resposta rápida (400 ms);
// se demorar, chama já (provisório interno) e reordena a fila pelas vias ao chegar.
async function orderDriversQuick(ride,lat,lng,drivers){
 const provisional=(drivers||[]).map(d=>({...d,straight_km:d.distance_km??money(haversine(+lat,+lng,d.lat,d.lng)),road_km:null,road_minutes:null,distance_km:null,distance_source:'calculando_rota'})).sort((a,b)=>a.straight_km-b.straight_km);
 if(!provisional.length)return provisional;
 const roadPromise=orderDriversByRoad(lat,lng,drivers);
 const quick=await Promise.race([roadPromise,new Promise(res=>setTimeout(()=>res(null),400))]);
 if(quick)return quick;
 roadPromise.then(ordered=>applyRoadOrdering(ride.id,ordered)).catch(()=>{});
 return provisional;
}

function parseCitySearch(q,city,uf,code){
 let c=String(city||'').trim(),u=ufFromState(uf||''),text=String(q||'').trim();
 if(text&&!c&&!/[\/,]/.test(text)&&ufFromState(text)){u=u||ufFromState(text)}
 else if(text&&!c){
  const parts=text.split(/\s*(?:\/|-|,)\s*/).filter(Boolean);
  if(parts.length>1){const maybe=ufFromState(parts[parts.length-1]);if(maybe){u=u||maybe;c=parts.slice(0,-1).join(' - ')}else c=text}
  else{const words=text.split(/\s+/);const maybe=words.length>1?ufFromState(words[words.length-1]):'';if(maybe&&words[words.length-1].length===2){u=u||maybe;c=words.slice(0,-1).join(' ')}else c=text}
 }
 return cityIdentity({city:c,uf:u,code});
}
async function resolveCitySearch(q,city,uf,code){
 let target=parseCitySearch(q,city,uf,code);
 if(target&&target.city&&!target.uf){
  const rows=db.prepare("SELECT city,uf,current_city,current_uf FROM drivers WHERE city IS NOT NULL OR current_city IS NOT NULL").all();
  const ufs=[...new Set(rows.filter(d=>normPlace(d.current_city||d.city)===normPlace(target.city)).map(d=>ufFromState(d.current_uf||d.uf)).filter(Boolean))];
  if(ufs.length===1)target.uf=ufs[0];
 }
 return await withIbgeCode(target);
}
function publicCityAvailability(target,category){
 const summary=availabilitySummary(null,null,category,target);
 return {...summary,note:target&&target.city?('Disponibilidade em '+cityLabel(target)+'. Para pedir, ligue o GPS: de 0 a 15 segundos até 2 km (quem estiver nesse raio é o primeiro que pode aceitar, mais próximo primeiro), de 15 a 30 segundos até 5 km e de 30 segundos até 2 minutos (tempo máximo) até 15 km — pode ser da cidade vizinha dentro do raio, nunca além de 15 km. A ordem é pela distância nas vias (OSRM).'):('Disponibilidade em '+cityLabel(target)+'. Para pedir, ligue o GPS: 0 a 15 segundos até 2 km, 15 a 30 segundos até 5 km, 30 segundos até 2 minutos (tempo máximo) até 15 km.')};
}
function driverCategoryMatches(d,category,service){if(!category)return true;if(service==='food'){const allowedFood={moto:['moto','economico','executivo','todos','entrega'],economico:['economico','executivo','todos','entrega'],executivo:['executivo','todos','entrega'],viagem:['economico','executivo','viagem','todos','entrega']}[category]||[category,'todos','entrega'];return allowedFood.includes(d.category)}const allowed={moto:['moto','todos'],economico:['economico','executivo','todos'],executivo:['executivo','todos'],viagem:['economico','executivo','viagem','todos'],entrega:['entrega','todos']}[category]||[category,'todos'];return allowed.includes(d.category)}
function driverAvailable(d,category,service,exceptRideId){if(!d||!d.online||d.status!=='aprovado'||!d.vehicle_approved||driverSignupFeeOverdue(d))return false;if(category&&!driverCategoryMatches(d,category,service))return false;if(!validGps(d.lat,d.lng))return false;if(!d.loc_at||Date.now()-new Date(d.loc_at).getTime()>=GPS_FRESH_MS)return false;if(db.prepare("SELECT day FROM driver_daily_closings WHERE driver_id=? AND amount_due>0 AND status<>'pago'").all(d.id).some(c=>Date.now()>new Date(closingBlockAt(c.day)).getTime()))return false; // tolerância 10h-12h: ainda pode ser chamado/online; trava só após 12h
 if(service==='food'&&!serviceAllowed('delivery',[{city:d.current_city||d.city,uf:d.current_uf||d.uf},{city:d.city,uf:d.uf}]))return false; // travado: nenhuma chamada de entrega
 return !driverBusy(d.id,exceptRideId)}
function driverServeError(d,category,service){
 if(!d)return'Motorista não encontrado.';
 if(d.status!=='aprovado'||!d.vehicle_approved)return'Você ainda aguarda aprovação da Gestão/veículo para receber chamadas.';
 if(category&&!driverCategoryMatches(d,category,service))return'Sua categoria não é compatível com esta chamada.';
 if(driverSignupFeeOverdue(d))return'Taxa de cadastro vencida. Pague para voltar a receber chamadas.';
 if(driverOverdueClosing(d.id))return'Inadimplente: pague o Pix do fechamento vencido (trava após às 12h) para voltar a receber chamadas.';
 return null;
}
function driverFreshGps(d){return !!(d&&d.online&&validGps(d.lat,d.lng)&&d.loc_at&&Date.now()-new Date(d.loc_at).getTime()<GPS_FRESH_MS)}
// v1.2: motivo claro de o motorista (não) receber chamada, mostrado na tela
// dele (antes ficava genérico/escondido e parecia erro silencioso).
// v1.5 conector: toda resposta carrega categoria do motorista, categorias que
// ele recebe e ack do servidor (available/motivo/server_time/gps_age).
function driverAcceptsCategories(d){return['moto','economico','executivo','viagem'].filter(c=>driverCategoryMatches(d,c))}
function connectorAck(d,info){const i=info||driverAvailabilityInfo(d);return{connector:'motorista_passageiro',available:!!i.available,code:i.code,message:i.message,action:i.action,category:d?d.category:null,category_label:d?(CAT_LABELS[d.category]||d.category):null,accepts:d?driverAcceptsCategories(d):[],online:!!(d&&d.online),gps_age_seconds:d&&d.loc_at?Math.max(0,Math.round((Date.now()-new Date(d.loc_at).getTime())/1000)):null,last_seen_at:d?d.last_seen_at||null:null,...serverTime()}}
function driverAvailabilityInfo(d){const base=driverAvailabilityInfoInner(d);if(!d)return base;return{...base,category:d.category,category_label:CAT_LABELS[d.category]||d.category,accepts:driverAcceptsCategories(d),active_service:driverActiveService(d.id),gps_age_seconds:d.loc_at?Math.max(0,Math.round((Date.now()-new Date(d.loc_at).getTime())/1000)):null}}
function driverAvailabilityInfoInner(d){
 if(!d)return{available:false,code:'nao_encontrado',message:'Cadastro de motorista não encontrado. Entre de novo com matrícula/celular e senha.',action:'Entrar de novo'};
 if(d.status==='revogado'||d.status==='bloqueado')return{available:false,code:'bloqueado',message:'⛔ Cadastro bloqueado pelo sistema. Você não recebe chamadas; fale com a Central de Atendimento.',action:'Falar com a Central'};
 if(d.status!=='aprovado')return{available:false,code:'aguardando_aprovacao',message:'⏳ Cadastro aguardando aprovação da Gestão. Você só recebe chamadas depois de aprovado.',action:'Aguardar aprovação da Gestão'};
 if(!d.vehicle_approved)return{available:false,code:'veiculo_aguardando_aprovacao',message:'⏳ Veículo aguardando aprovação da Gestão. Você só recebe chamadas depois de o veículo ser aprovado.',action:'Aguardar aprovação do veículo'};
 if(driverSignupFeeOverdue(d))return{available:false,code:'taxa_vencida',message:'⛔ Taxa de cadastro vencida. Pague para voltar a receber chamadas.',action:'Pagar a taxa de cadastro'};
 const od=db.prepare("SELECT day FROM driver_daily_closings WHERE driver_id=? AND status='inadimplente' ORDER BY day LIMIT 1").get(d.id);
 if(od)return{available:false,code:'inadimplente_bloqueado',message:'⛔ Inadimplente: repasse do dia '+od.day.split('-').reverse().join('/')+' vencido (trava após às 12h). Pague o Pix do fechamento para voltar a receber chamadas.',action:'Pagar o Pix do fechamento'};
 if(!d.online)return{available:false,code:'offline',message:'🔴 Você está offline e não recebe chamadas. Toque em INICIAR com o GPS ligado para ficar online.',action:'Toque em INICIAR'};
 if(!validGps(d.lat,d.lng)||!d.loc_at)return{available:false,code:'sem_gps',message:'🟡 Online, mas sem GPS: ligue a localização do celular e mantenha esta tela aberta para receber chamadas.',action:'Ligar o GPS'};
 if(Date.now()-new Date(d.loc_at).getTime()>=GPS_FRESH_MS)return{available:false,code:'gps_desatualizado',message:'🟡 Online, mas o GPS está desatualizado: mantenha esta tela aberta com a localização ligada; sem GPS atual você não recebe chamada.',action:'Manter a tela aberta com GPS ligado'};
 if(driverBusy(d.id))return{available:false,code:'ocupado',message:'🟡 Online em corrida/entrega: você não recebe nova chamada até finalizar o serviço atual.',action:'Finalizar o serviço atual'};
 return{available:true,code:'disponivel',message:'🟢 Online — recebendo chamadas. Mantenha esta tela aberta com o GPS ligado.',action:'Aguardar chamada'};
}
// Iniciar viagem/coleta: exige GPS fresco do motorista a até 2 km do embarque.
// Escolha segura: sem GPS fresco do motorista NÃO inicia, mesmo com passageiro
// perto da origem — GPS do passageiro não prova que o motorista chegou.
function startProximityError(d,lat,lng){
 if(!driverFreshGps(d))return'GPS do motorista desatualizado/offline. Fique online com GPS ligado para iniciar.';
 if(validGps(lat,lng)&&haversine(+lat,+lng,d.lat,d.lng)>2)return'Você ainda está longe do embarque/coleta (mais de 2 km). Chegue perto para iniciar.';
 return null;
}
function availableDrivers(lat,lng,category,service,city,maxKm=CALL_MAX_KM,exceptRideId){processDailyClosings();const target=cityIdentity(city);const hasPos=validGps(lat,lng);const radius=Number.isFinite(+maxKm)?+maxKm:CALL_MAX_KM;return db.prepare("SELECT * FROM drivers WHERE online=1 AND status='aprovado' AND vehicle_approved=1 AND lat IS NOT NULL AND lng IS NOT NULL").all().filter(d=>driverAvailable(d,category,service,exceptRideId)).map(d=>({...d,distance_km:hasPos?money(haversine(+lat,+lng,d.lat,d.lng)):null,straight_km:hasPos?money(haversine(+lat,+lng,d.lat,d.lng)):null})).filter(d=>service==='food'?(!target||sameCity(driverCity(d),target)):(hasPos?d.distance_km<=radius:(!target||sameCity(driverCity(d),target)))).sort((x,y)=>(x.distance_km??1e9)-(y.distance_km??1e9))}
function availabilitySummary(lat,lng,category,city,includePositions=false){const target=cityIdentity(city);const hasPos=validGps(lat,lng);const all=(hasPos||target)?availableDrivers(lat,lng,category,undefined,target,CALL_THIRD_ROUND_MAX_KM):[];
 // v1.5: motorista online disponivel em OUTRA categoria nao conta como livre
 // desta categoria, mas passageiro/Gestao enxergam que ele existe no raio.
 const otherCat=(category&&(hasPos||target))?availableDrivers(lat,lng,undefined,undefined,target,CALL_THIRD_ROUND_MAX_KM).filter(d=>!driverCategoryMatches(d,category)):[];const otherBy={};for(const d of otherCat)otherBy[d.category]=(otherBy[d.category]||0)+1;const first=hasPos?all.filter(d=>d.distance_km<=CALL_FIRST_ROUND_MAX_KM):all;const second=hasPos?all.filter(d=>d.distance_km<=CALL_SECOND_ROUND_MAX_KM):all;const by={},bySecond={},byThird={};for(const d of first)by[d.category]=(by[d.category]||0)+1;for(const d of second)bySecond[d.category]=(bySecond[d.category]||0)+1;for(const d of all)byThird[d.category]=(byThird[d.category]||0)+1;
 return{...serverTime(),coverage:hasPos?'raio_2_5_15km':(target&&target.city?'cidade':'estado'),coverage_label:hasPos?('GPS obrigatório: chamada de 0 a 15 segundos até 2 km, 15 a 30 segundos até 5 km, 30 segundos até 2 minutos (tempo máximo) até 15 km'+(target&&target.city?' de '+cityLabel(target):' de você')+' — nunca além de 20 km; ordem e quilometragem pela rota nas vias (OSRM)'):(target?('Motoristas disponíveis em '+cityLabel(target)):'Busque uma cidade/estado para conferir a disponibilidade'),max_km:CALL_THIRD_ROUND_MAX_KM,first_round_max_km:CALL_FIRST_ROUND_MAX_KM,second_round_max_km:CALL_SECOND_ROUND_MAX_KM,third_round_max_km:CALL_THIRD_ROUND_MAX_KM,second_round_after_seconds:15,third_round_after_seconds:30,wait_max_seconds:120,gps_required:true,ordering:'osrm_vias',city:target?target.city||null:null,uf:target?target.uf||null:null,state:target&&target.uf?(UF_NAMES[target.uf]||target.uf):null,city_code:target?target.code||null:null,online_count:all.length,available_count:all.length,nearby_count:first.length,first_round_count:first.length,second_round_count:second.length,third_round_count:all.length,nearest_km:hasPos&&all.length?all[0].distance_km:null,nearest_first_round_km:hasPos&&first.length?first[0].distance_km:null,nearest_second_round_km:hasPos&&second.length?second[0].distance_km:null,nearest_third_round_km:hasPos&&all.length?all[0].distance_km:null,by_category:by,by_category_second_round:bySecond,by_category_third_round:byThird,other_category_online_count:otherCat.length,other_category_online_by_category:otherBy,requested_category:category||null,drivers:all.slice(0,20).map((d,i)=>({category:d.category,distance_km:d.distance_km,straight_km:d.straight_km,nearest:i===0,disponivel:true,gps_atualizado:true,call_round:d.distance_km<=CALL_FIRST_ROUND_MAX_KM?1:(d.distance_km<=CALL_SECOND_ROUND_MAX_KM?2:3),city:(driverCity(d)||{}).city||null,uf:(driverCity(d)||{}).uf||null,...(includePositions&&hasPos?{lat:Math.round(d.lat*1000)/1000,lng:Math.round(d.lng*1000)/1000,heading:d.heading==null?null:(Math.round(d.heading/15)*15)%360,approx:true}:{})}))}}
function foodDriverQueue(lat,lng,category,city){if(!serviceAllowed('delivery',city?[city]:[]))return[];return availableDrivers(lat,lng,category,'food',city).map(d=>d.id)}

// ===== Fila de entrega programada pelo tempo de preparo =====
// Restaurante aceita e informa "pronto em X min" (ex.: 20): o pedido entra
// na fila programada. O entregador NÃO fica preso esperando: o servidor só
// chama o livre mais próximo quando dá tempo de ele chegar ao restaurante
// na hora em que a comida ficar pronta (distância dele até o estabelecimento
// a ~30 km/h + 2 min de margem, mínimo 3 min). Se já estiver pronto, chama
// na hora e vale o limite operacional de coleta em até 15 minutos.
const FOOD_PICKUP_SPEED_KMH=30,FOOD_PICKUP_BUFFER_MIN=2,FOOD_PICKUP_MIN_LEAD_MIN=3,FOOD_PICKUP_LIMIT_MIN=15;
function foodPickupEtaMinutes(distanceKm){return Math.max(FOOD_PICKUP_MIN_LEAD_MIN,Math.ceil((+distanceKm||0)/FOOD_PICKUP_SPEED_KMH*60)+FOOD_PICKUP_BUFFER_MIN)}
function foodRejectedIds(order){return parseJsonArray(order&&order.delivery_rejected_driver_ids).map(v=>+v)}
function processFoodDeliveryQueue(order,opts={}){
 if(!order||!['preparando','aceito_restaurante','fila_entrega_programada','sem_entregador'].includes(order.status))return order;
 if(!serviceAllowed('delivery',foodOrderContexts(order)))return order; // travado: fila não chama entregador
 const rest=order.restaurant_id?db.prepare('SELECT * FROM food_restaurants WHERE id=?').get(order.restaurant_id):null;
 const originLat=order.order_kind==='encomenda'?order.pickup_lat:(rest&&rest.lat),originLng=order.order_kind==='encomenda'?order.pickup_lng:(rest&&rest.lng);
 if(originLat==null||originLng==null)return order;
 const nowMs=Date.now();
 let readyMs=order.ready_at?new Date(order.ready_at).getTime():NaN;
 if(!Number.isFinite(readyMs)){const base=order.accepted_restaurant_at?new Date(order.accepted_restaurant_at).getTime():nowMs;readyMs=base+(order.prep_minutes||15)*60000}
 const rejected=new Set(foodRejectedIds(order));
 const pickupCity=cityIdentity({city:order.pickup_city||(rest&&rest.city),uf:order.pickup_uf||(rest&&rest.uf)});const available=availableDrivers(+originLat,+originLng,order.category,'food',pickupCity).filter(d=>!rejected.has(d.id));
 const nearest=available[0]||null;
 const etaMin=nearest?foodPickupEtaMinutes(nearest.distance_km):null;
 const dispatchEstimateMs=nearest?readyMs-etaMin*60000:readyMs;
 const due=!!opts.force||nowMs>=dispatchEstimateMs||nowMs>=readyMs;
 if(!due){
  db.prepare("UPDATE food_orders SET status='fila_entrega_programada',ready_at=?,pickup_target_at=?,pickup_deadline_at=?,delivery_dispatch_estimate_at=?,driver_id=NULL WHERE id=?")
   .run(new Date(readyMs).toISOString(),new Date(readyMs).toISOString(),new Date(readyMs+FOOD_PICKUP_LIMIT_MIN*60000).toISOString(),new Date(dispatchEstimateMs).toISOString(),order.id);
  return db.prepare('SELECT * FROM food_orders WHERE id=?').get(order.id);
 }
 if(!nearest){
  db.prepare("UPDATE food_orders SET status=?,ready_at=?,pickup_target_at=?,delivery_dispatch_estimate_at=?,driver_id=NULL WHERE id=?")
   .run(nowMs>=readyMs?'sem_entregador':'fila_entrega_programada',new Date(readyMs).toISOString(),new Date(Math.max(readyMs,nowMs)).toISOString(),new Date(Math.max(dispatchEstimateMs,nowMs)).toISOString(),order.id);
  return db.prepare('SELECT * FROM food_orders WHERE id=?').get(order.id);
 }
 const targetMs=Math.max(readyMs,nowMs);
 db.prepare("UPDATE food_orders SET ready_at=?,pickup_target_at=?,pickup_deadline_at=?,delivery_dispatch_at=?,delivery_dispatch_estimate_at=?,delivery_pickup_distance_km=?,delivery_pickup_eta_minutes=?,queue=?,driver_id=NULL WHERE id=?")
  .run(new Date(readyMs).toISOString(),new Date(targetMs).toISOString(),new Date(targetMs+FOOD_PICKUP_LIMIT_MIN*60000).toISOString(),new Date(nowMs).toISOString(),new Date(dispatchEstimateMs).toISOString(),nearest.distance_km,etaMin,JSON.stringify(available.map(d=>d.id)),order.id);
 return nextFoodDriver(db.prepare('SELECT * FROM food_orders WHERE id=?').get(order.id));
}
function processAllFoodDeliveryQueues(){
 try{for(const o of db.prepare("SELECT * FROM food_orders WHERE status IN('fila_entrega_programada','sem_entregador') ORDER BY id").all())processFoodDeliveryQueue(o)}catch(e){}
}
const foodQueueTimer=setInterval(processAllFoodDeliveryQueues,10000);if(foodQueueTimer.unref)foodQueueTimer.unref();
const CAT_LABELS={moto:'Up Moto',economico:'Up Economic',executivo:'Up Executive',viagem:'Up Viagem',entrega:'Entrega',todos:'Todos'};
// ===== 1.5 notificações do motorista (Web Push gratuito, VAPID próprio) =====
// Sem serviço/chave paga: chaves VAPID são geradas uma vez e guardadas no
// banco sincronizado; a chave privada nunca sai em API/health/log. Motorista
// offline aprovado próximo só recebe aviso para tocar INICIAR — não aceita
// corrida offline, não vê nome/telefone/endereço do passageiro.
const PUSH_MAX_KM=15,PUSH_LOCATION_MAX_AGE_MS=12*60*60*1000,PUSH_COOLDOWN_MS=10*60*1000,PUSH_MAX_DRIVERS_PER_RIDE=10;
const b64urlBuf=b=>Buffer.from(b).toString('base64url');
const bufB64url=v=>Buffer.from(String(v||''),'base64url');
function vapidKeys(){let k=getSet('web_push_vapid');if(k&&k.publicKey&&k.privateJwk&&k.privateJwk.d&&k.privateJwk.x&&k.privateJwk.y)return k;const {publicKey,privateKey}=crypto.generateKeyPairSync('ec',{namedCurve:'P-256'});const pub=publicKey.export({format:'jwk'}),priv=privateKey.export({format:'jwk'});k={publicKey:b64urlBuf(Buffer.concat([Buffer.from([4]),bufB64url(pub.x),bufB64url(pub.y)])),privateJwk:priv,created_at:now()};setSet('web_push_vapid',k);scheduleDbBackup(500);return k}
function validPushEndpoint(endpoint){try{const u=new URL(String(endpoint||''));if(u.protocol!=='https:'||u.username||u.password)return false;const h=u.hostname.toLowerCase();return h==='fcm.googleapis.com'||h==='web.push.apple.com'||h.endsWith('.push.services.mozilla.com')||h.endsWith('.notify.windows.com')}catch(e){return false}}
function validPushSubscription(sub){return !!(sub&&validPushEndpoint(sub.endpoint)&&sub.keys&&bufB64url(sub.keys.p256dh).length===65&&bufB64url(sub.keys.p256dh)[0]===4&&bufB64url(sub.keys.auth).length>=16&&bufB64url(sub.keys.auth).length<=64)}
function pushHmac(key,data){return crypto.createHmac('sha256',key).update(data).digest()}
// RFC 8291 (aes128gcm): ECDH P-256 + HKDF/HMAC + AES-128-GCM, só Node nativo.
function encryptWebPushPayload(subscription,payload){const uaPublic=bufB64url(subscription.keys.p256dh),authSecret=bufB64url(subscription.keys.auth);const ecdh=crypto.createECDH('prime256v1');const asPublic=ecdh.generateKeys();const secret=ecdh.computeSecret(uaPublic);const prkKey=pushHmac(authSecret,secret);const keyInfo=Buffer.concat([Buffer.from('WebPush: info\0'),uaPublic,asPublic]);const ikm=pushHmac(prkKey,Buffer.concat([keyInfo,Buffer.from([1])]));const salt=crypto.randomBytes(16);const prk=pushHmac(salt,ikm);const cek=pushHmac(prk,Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'),Buffer.from([1])])).subarray(0,16);const nonce=pushHmac(prk,Buffer.concat([Buffer.from('Content-Encoding: nonce\0'),Buffer.from([1])])).subarray(0,12);const cipher=crypto.createCipheriv('aes-128-gcm',cek,nonce);const encrypted=Buffer.concat([cipher.update(Buffer.concat([Buffer.from(String(payload)),Buffer.from([2])])),cipher.final(),cipher.getAuthTag()]);const rs=Buffer.alloc(4);rs.writeUInt32BE(4096);return Buffer.concat([salt,rs,Buffer.from([asPublic.length]),asPublic,encrypted])}
function vapidAuthorization(endpoint){const k=vapidKeys(),aud=new URL(endpoint).origin;const head=b64urlBuf(JSON.stringify({typ:'JWT',alg:'ES256'})),body=b64urlBuf(JSON.stringify({aud,exp:Math.floor(Date.now()/1000)+12*60*60,sub:'mailto:contatouptopbrasil@gmail.com'}));const input=head+'.'+body;const key=crypto.createPrivateKey({key:k.privateJwk,format:'jwk'});const sig=crypto.sign('sha256',Buffer.from(input),{key,dsaEncoding:'ieee-p1363'});return 'vapid t='+input+'.'+b64urlBuf(sig)+', k='+k.publicKey}
async function sendWebPush(subscription,payload,fetchImpl){const doFetch=fetchImpl||globalThis.fetch;if(!doFetch||!validPushSubscription(subscription))return{ok:false,status:0,error:'assinatura_invalida'};try{const res=await doFetch(subscription.endpoint,{method:'POST',headers:{Authorization:vapidAuthorization(subscription.endpoint),TTL:'120',Urgency:'high','Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream'},body:encryptWebPushPayload(subscription,JSON.stringify(payload)),signal:typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(8000):undefined});return{ok:res.status>=200&&res.status<300,status:res.status}}catch(e){return{ok:false,status:0,error:String(e&&e.message||e).slice(0,160)}}}
function offlineDriverAlertDistance(d,ride,atMs){const t=atMs||Date.now();if(!d||d.online||d.status!=='aprovado'||!d.vehicle_approved||driverSignupFeeOverdue(d))return null;if(!driverCategoryMatches(d,ride.category))return null;if(ride.partner_id&&d.partner_id!==ride.partner_id)return null;if(!validGps(d.lat,d.lng)||!validGps(ride.olat,ride.olng)||!d.loc_at)return null;const locAge=t-new Date(d.loc_at).getTime();if(!(locAge>=-5*60*1000&&locAge<=PUSH_LOCATION_MAX_AGE_MS))return null;if(driverBusy(d.id,ride.id))return null;if(db.prepare("SELECT day FROM driver_daily_closings WHERE driver_id=? AND amount_due>0 AND status<>'pago'").all(d.id).some(c=>t>new Date(closingBlockAt(c.day)).getTime()))return null;const km=haversine(+ride.olat,+ride.olng,+d.lat,+d.lng);return km<=PUSH_MAX_KM?km:null}
async function notifyOfflineDriversForRide(ride,opts={}){const r=ride&&ride.id?db.prepare('SELECT * FROM rides WHERE id=?').get(ride.id):ride;if(!r||!['buscando','sem_motorista'].includes(r.status)||r.driver_id)return{considered:0,sent:0};const atMs=opts.atMs||Date.now();const subs=db.prepare('SELECT * FROM driver_push_subscriptions WHERE enabled=1').all();if(!subs.length)return{considered:0,sent:0};const byDriver=new Map();for(const sub of subs){if(!byDriver.has(sub.driver_id))byDriver.set(sub.driver_id,[]);byDriver.get(sub.driver_id).push(sub)}const candidates=[];for(const driverId of byDriver.keys()){const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(driverId);const km=offlineDriverAlertDistance(d,r,atMs);if(km===null)continue;if(db.prepare('SELECT id FROM driver_nearby_alerts WHERE driver_id=? AND ride_id=?').get(driverId,r.id))continue;const last=db.prepare('SELECT created_at FROM driver_nearby_alerts WHERE driver_id=? ORDER BY id DESC LIMIT 1').get(driverId);if(last&&atMs-new Date(last.created_at).getTime()<PUSH_COOLDOWN_MS)continue;candidates.push({d,km,subs:byDriver.get(driverId)})}candidates.sort((a,b)=>a.km-b.km);let sent=0;for(const c of candidates.slice(0,PUSH_MAX_DRIVERS_PER_RIDE)){const payload={title:'Up Top Brasil — chamada perto de você',body:'Tem uma chamada '+(CAT_LABELS[r.category]||'Up Top')+' a cerca de '+Math.max(1,Math.round(c.km))+' km. Toque INICIAR para ficar online e poder aceitar.',tag:'uptop-chamada-perto-'+r.id,url:'/motorista?notificacao=chamada-perto'};let ok=false;for(const sub of c.subs){const result=await sendWebPush({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}},payload,opts.fetchImpl);if(result.ok){ok=true;db.prepare('UPDATE driver_push_subscriptions SET last_success_at=?,last_error=NULL,updated_at=? WHERE id=?').run(now(),now(),sub.id)}else if(result.status===404||result.status===410){db.prepare('DELETE FROM driver_push_subscriptions WHERE id=?').run(sub.id)}else db.prepare('UPDATE driver_push_subscriptions SET last_error=?,updated_at=? WHERE id=?').run(String(result.error||('HTTP '+result.status)).slice(0,160),now(),sub.id)}try{db.prepare('INSERT INTO driver_nearby_alerts(driver_id,ride_id,distance_km,status,created_at) VALUES(?,?,?,?,?)').run(c.d.id,r.id,money(c.km),ok?'enviado':'falhou',new Date(atMs).toISOString())}catch(e){}if(ok)sent++}if(candidates.length)scheduleDbBackup(500);return{considered:candidates.length,sent}}

const brl=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v||0));
const kmBR=v=>new Intl.NumberFormat('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v||0))+' km';
// Mesma mensagem de chamada para passageiro e motorista (sincronizada pelo servidor).
function callMessage(r){return 'Buscar em: '+(r.origin||'Minha localização GPS')+'\nDestino: '+(r.dest||'Destino')+'\nDistância: '+kmBR(r.est_km)+'\nValor estimado: '+brl(r.est_price)+'\nCategoria: '+(CAT_LABELS[r.category]||r.category)+'\nPagamento: '+paymentLabel(r.payment_method)}
function pubRide(r,includeCashbackDetails=false,viewer){if(!r)return null;const p=db.prepare('SELECT name FROM passengers WHERE id=?').get(r.passenger_id);const d=r.driver_id?db.prepare('SELECT name,vehicle,plate,vehicle_color,rating_sum,rating_count,matricula,lat,lng,category,heading,speed_kmh,loc_at FROM drivers WHERE id=?').get(r.driver_id):null;const partner=r.partner_id?db.prepare('SELECT * FROM partners WHERE id=?').get(r.partner_id):null;const{cashback_used,cashback_earned,...ride}=r;const full={...ride,...(includeCashbackDetails?{cashback_used,cashback_earned}:{}),partner:partner?{id:partner.id,brand_name:partner.brand_name,logo:partner.logo||null}:null,preferred_driver_id:undefined,trusted_driver:r.preferred_driver_id?publicTrustedDriver(db.prepare('SELECT * FROM drivers WHERE id=?').get(r.preferred_driver_id)):null,trusted_driver_called:!!(r.preferred_driver_id&&r.driver_id&&+r.preferred_driver_id===+r.driver_id),split:r.partner_id?{motorista_pct:83,fundo_pct:5,parceiro_pct:5,parceiro:r.partner_share||0,uptop_pct:5,uptop:r.platform_share||0,juridico_pct:2,juridico:r.legal_share||0}:{motorista_pct:83,fundo_pct:5,empresa_pct:10,empresa:r.platform_share||0,juridico_pct:2,juridico:r.legal_share||0},created_at_br:fmtBR(r.created_at),finished_at_br:fmtBR(r.finished_at),queue:undefined,call_queue_meta:undefined,rejected_driver_ids:undefined,call_timed_out_driver_ids:undefined,call_grace_driver_id:undefined,call_grace_started_at:undefined,call_grace_until:undefined,taximeter_km:r.status==='em_viagem'?r.taximeter_km:0,taximeter_price:r.status==='em_viagem'?r.taximeter_price:null,taximeter_lat:undefined,taximeter_lng:undefined,taximeter_at:r.status==='em_viagem'?r.taximeter_at:null,taximeter_started_at:r.status==='em_viagem'?r.taximeter_started_at:null,call:{driver_seconds:15,cycle_seconds:120,wait_max_seconds:120,cycle:r.call_cycle||1,round:rideCallRound(r),radius_km:callRoundMaxKm(rideCallRound(r)),first_round_max_km:CALL_FIRST_ROUND_MAX_KM,second_round_max_km:CALL_SECOND_ROUND_MAX_KM,third_round_max_km:CALL_THIRD_ROUND_MAX_KM,second_round_after_seconds:15,third_round_after_seconds:30,wait_max_seconds:120,max_km:CALL_MAX_KM,elapsed_seconds:Math.floor(rideCallElapsedMs(r)/1000),radar_started_at:r.call_radar_started_at||null,trusted_phase:!!(r.preferred_driver_id&&!r.call_radar_started_at),gps_required:true,ordering:'osrm_vias',distance_source:(r.call_driver_road_km!=null?'osrm_vias':(r.status==='chamando'?'calculando_rota':r.call_distance_source||null)),driver_distance_km:r.call_driver_road_km??null,driver_road_km:r.call_driver_road_km??null,driver_road_minutes:r.call_driver_road_minutes??null,route_status:r.call_driver_road_km!=null?'pronta':(r.status==='chamando'?'calculando':r.call_route_status||null),driver_straight_km:null,driver_started_at:r.call_driver_started_at||null,driver_deadline_at:r.call_driver_started_at?new Date(new Date(r.call_driver_started_at).getTime()+15000).toISOString():null,cycle_started_at:r.call_cycle_started_at||null,cycle_deadline_at:r.call_cycle_started_at?new Date(new Date(r.call_cycle_started_at).getTime()+90000).toISOString():null},passenger_name:p?passengerNameForViewer(p.name,viewer,r.passenger_id):null,driver:d?{name:d.name,vehicle:d.vehicle,plate:d.plate,vehicle_color:d.vehicle_color||null,rating:d.rating_count?money(d.rating_sum/d.rating_count):null,rating_count:d.rating_count||0,matricula:d.matricula,lat:d.lat,lng:d.lng,category:d.category,heading:d.heading,speed_kmh:d.speed_kmh,loc_at:d.loc_at,em_movimento:!!(d.loc_at&&Date.now()-new Date(d.loc_at).getTime()<GPS_FRESH_MS&&(d.speed_kmh||0)>=6)}:null,arrival_eta:(r.status==='aceita'&&d&&validGps(d.lat,d.lng)&&validGps(r.olat,r.olng))?(()=>{const straight=haversine(d.lat,d.lng,r.olat,r.olng),road=straight*1.25,speed=(+d.speed_kmh>=8)?Math.max(15,Math.min(50,+d.speed_kmh)):28;return{minutes:straight<0.12?1:Math.max(1,Math.ceil(road/speed*60)),distance_km:money(road),straight_km:money(straight),pickup_lat:r.olat,pickup_lng:r.olng}})():null,category_label:CAT_LABELS[r.category]||r.category,payment_method:paymentMethod(r.payment_method)||'pix',payment_method_label:paymentLabel(r.payment_method),taximeter:pubTaximeter(r),pagamento:{status:r.status==='aguardando_pagamento'?'aguardando_pagamento':r.status==='finalizada'?'paga':'em_andamento',valor:r.final_price??null,cliente_aceitou:!!r.payment_accepted_at,payment_accepted_at:r.payment_accepted_at||null,paid_at:r.paid_at||null,inadimplente_passageiro:r.status==='aguardando_pagamento'||(r.status==='cancelada'&&r.cancellation_fee_status==='pendente'),taxa_cancelamento:r.cancellation_fee??null,taxa_cancelamento_status:r.cancellation_fee_status||null,taxa_cancelamento_repasse_at:r.cancellation_fee_repasse_at||null},call_message:callMessage(r),google_maps:`https://www.google.com/maps/dir/?api=1&origin=${r.olat},${r.olng}&destination=${validGps(r.dlat,r.dlng)?(r.dlat+','+r.dlng):encodeURIComponent(r.dest||'Destino')}&travelmode=driving`,dest_text_only:!validGps(r.dlat,r.dlng)};const access=rideViewerAccess(r,viewer);
 if(access==='none'){const{pix_payload,olat,olng,dlat,dlng,origin,dest,...safe}=full;return{...safe,pix_payload:null,olat:null,olng:null,dlat:null,dlng:null,origin:null,dest:null,passenger_name:null,call_message:'',google_maps:null,driver:d?{name:d.name,vehicle:d.vehicle,plate:d.plate,vehicle_color:d.vehicle_color||null,rating:d.rating_count?money(d.rating_sum/d.rating_count):null,rating_count:d.rating_count||0,category:d.category}:null,arrival_eta:null}}
 if(access==='scoped')full.pix_payload=null;
 if(viewerRole(viewer)!=='passenger')return full;const{split,driver_share,guarantee,platform_share,partner_share,legal_share,...clientRide}=full;return clientRide}
const CALL_DRIVER_MS=15000,CALL_CYCLE_MS=120000; // 1.5: chamada nao aceita expira em 2 minutos (tempo máximo do radar)
function rideCallStale(r){if(!r||!['buscando','chamando','sem_motorista'].includes(r.status))return false;if(r.call_radar_started_at)return Date.now()-new Date(r.call_radar_started_at).getTime()>=CALL_WAIT_MAX_MS;if(r.preferred_driver_id)return !!r.created_at&&Date.now()-new Date(r.created_at).getTime()>=CALL_DRIVER_MS+CALL_WAIT_MAX_MS;return !!r.created_at&&Date.now()-new Date(r.created_at).getTime()>=CALL_WAIT_MAX_MS}
function expireStaleRideCall(r){if(!rideCallStale(r))return r;db.prepare("UPDATE rides SET status='cancelada',driver_id=NULL,queue='[]',call_driver_started_at=NULL,taximeter_km=0,taximeter_price=NULL,taximeter_lat=NULL,taximeter_lng=NULL,taximeter_at=NULL,taximeter_started_at=NULL WHERE id=? AND status IN ('buscando','chamando','sem_motorista')").run(r.id);try{db.prepare('INSERT INTO messages(ride_id,sender,sender_id,text,created_at) VALUES(?,?,?,?,?)').run(r.id,'sistema',0,'Chamada encerrada automaticamente por tempo de espera. Faça uma nova chamada quando precisar.',now())}catch(e){}return db.prepare('SELECT * FROM rides WHERE id=?').get(r.id)} // 15s por motorista; radar 0-15s até 2 km, 15-30s até 5 km, 30s-2min até 15 km; ordem e km pelas vias, rota assíncrona sem travar
function rideRejected(ride){try{return JSON.parse(ride.rejected_driver_ids||'[]')}catch(e){return[]}}
function rideTimedOut(ride){try{return JSON.parse((ride&&ride.call_timed_out_driver_ids)||'[]')}catch(e){return[]}}
function rideQueueMeta(ride){try{const a=JSON.parse(ride.call_queue_meta||'[]');return Array.isArray(a)?a:[]}catch(e){return[]}}
async function restartRideQueue(ride,opts={}){const rejected=new Set(rideRejected(ride));const round=Math.min(3,Math.max(1,+(opts.round||rideCallRound(ride))));let drivers=availableDrivers(+ride.olat,+ride.olng,ride.category,undefined,rideCity(ride),callRoundMaxKm(round),ride.id).filter(d=>!rejected.has(d.id));if(ride.partner_id)drivers=drivers.filter(d=>d.partner_id===ride.partner_id);drivers=await orderDriversQuick(ride,+ride.olat,+ride.olng,drivers);const timedOut=new Set(rideTimedOut(ride));drivers=[...drivers.filter(d=>!timedOut.has(d.id)),...drivers.filter(d=>timedOut.has(d.id))];
// Motorista de confiança: primeiro da fila até 15 km, mesmo fora da faixa
// atual (2/5 km), desde que não tenha recusado nem estourado o tempo dele.
// Depois dele, a fila normal do radar (mais próximo primeiro) continua.
if(ride.preferred_driver_id&&!rejected.has(+ride.preferred_driver_id)&&!timedOut.has(+ride.preferred_driver_id)){const td=db.prepare('SELECT * FROM drivers WHERE id=?').get(ride.preferred_driver_id);if(trustedDriverEligible(ride,td)){const dist=money(haversine(+ride.olat,+ride.olng,td.lat,td.lng));drivers=[{...td,distance_km:null,straight_km:dist,road_km:null,road_minutes:null,distance_source:'calculando_rota'},...drivers.filter(d=>+d.id!==+td.id)]}}const meta=drivers.map(d=>({id:d.id,road_km:d.road_km??null,road_minutes:d.road_minutes??null,straight_km:d.straight_km??null,distance_km:d.road_km??null,distance_source:d.distance_source||'calculando_rota'}));const keepStart=opts.keepCycleStart&&ride.call_cycle_started_at;db.prepare('UPDATE rides SET queue=?,call_queue_meta=?,call_round=?,call_cycle_started_at=?,call_cycle=COALESCE(call_cycle,1)+? WHERE id=?').run(JSON.stringify(drivers.map(d=>d.id)),JSON.stringify(meta),round,keepStart?ride.call_cycle_started_at:now(),opts.incrementCycle?1:0,ride.id);return db.prepare('SELECT * FROM rides WHERE id=?').get(ride.id)}
const rideCallLocks=new Map();
async function nextDriver(ride,opts={}){const key=+ride.id;const prev=rideCallLocks.get(key)||Promise.resolve();let release;const gate=new Promise(r=>release=r);const chain=prev.then(()=>gate);rideCallLocks.set(key,chain);await prev;try{return await nextDriverInner(ride,opts)}finally{release();if(rideCallLocks.get(key)===chain)rideCallLocks.delete(key)}}
async function nextDriverInner(ride,opts={}){let r=db.prepare('SELECT * FROM rides WHERE id=?').get(ride.id)||ride;r=expireStaleRideCall(r);if(!['buscando','chamando','sem_motorista'].includes(r.status))return r;if(opts.restart&&r.status==='chamando'&&r.driver_id){const cur=db.prepare('SELECT * FROM drivers WHERE id=?').get(r.driver_id);const started=r.call_driver_started_at?new Date(r.call_driver_started_at).getTime():0;if(cur&&driverAvailable(cur,r.category,undefined,r.id)&&validGps(cur.lat,cur.lng)&&(haversine(+r.olat,+r.olng,cur.lat,cur.lng)<=callRoundMaxKm(rideCallRound(r))||trustedDriverEligible(r,cur))&&started&&Date.now()-started<CALL_DRIVER_MS)return r}if(!validGps(r.olat,r.olng)){db.prepare("UPDATE rides SET driver_id=NULL,status='sem_motorista',call_driver_started_at=NULL WHERE id=?").run(r.id);return db.prepare('SELECT * FROM rides WHERE id=?').get(r.id)}
 // Fallback do link de confianca: se o motorista de confianca nao vai
 // atender (recusou, estourou 15s, offline, ocupado ou >15 km), o radar
 // recomeca do zero: 0-15s ate 2 km, 15-30s ate 5 km, 30s-2min ate 15 km.
 // O tempo chamando o de confianca nao pula a faixa dos 2 km.
 if(r.preferred_driver_id&&!r.call_radar_started_at){const td=db.prepare('SELECT * FROM drivers WHERE id=?').get(r.preferred_driver_id);const failed=rideRejected(r).includes(+r.preferred_driver_id)||rideTimedOut(r).includes(+r.preferred_driver_id)||!trustedDriverEligible(r,td);if(failed){const t=now();db.prepare("UPDATE rides SET call_radar_started_at=?,call_cycle_started_at=?,call_round=1,queue='[]' WHERE id=?").run(t,t,r.id);r=db.prepare('SELECT * FROM rides WHERE id=?').get(r.id);opts={...opts,restart:true}}}
 const parseQueue=()=>{try{const a=JSON.parse(r.queue||'[]');return Array.isArray(a)?a:[]}catch(e){return[]}};
 let q=parseQueue();const rejected=new Set(rideRejected(r));q=q.filter(id=>!rejected.has(id));
 const desiredRound=rideCallRound(r);const storedRound=Math.min(3,Math.max(1,+(r.call_round||1)));const expandedRound=storedRound!==desiredRound;const timedOutIds=new Set(rideTimedOut(r));
 if(opts.restart||!q.length||storedRound!==desiredRound){const incrementCycle=storedRound!==desiredRound;r=await restartRideQueue(r,{round:desiredRound,incrementCycle,keepCycleStart:!incrementCycle});q=parseQueue().filter(id=>!rejected.has(id))}
 const pick=()=>{const radius=callRoundMaxKm(rideCallRound(r));while(q.length){const cand=q.shift();const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(cand);if(!timedOutIds.has(+cand)&&driverAvailable(d,r.category,undefined,r.id)&&validGps(d.lat,d.lng)&&(haversine(+r.olat,+r.olng,d.lat,d.lng)<=radius||trustedDriverEligible(r,d))&&(!r.partner_id||d.partner_id===r.partner_id))return cand}return null};
 let id=pick();
 const meta=rideQueueMeta(r).find(m=>+m.id===+id)||null;const drv=id?db.prepare('SELECT * FROM drivers WHERE id=?').get(id):null;const straight=drv?money(haversine(+r.olat,+r.olng,drv.lat,drv.lng)):null;
 db.prepare('UPDATE rides SET queue=?,driver_id=?,status=?,call_driver_started_at=?,call_distance_source=?,call_driver_distance_km=?,call_driver_straight_km=?,call_driver_road_km=?,call_driver_road_minutes=?,call_route_status=? WHERE id=?').run(JSON.stringify(q),id||null,id?'chamando':'sem_motorista',id?now():null,id?(meta&&meta.road_km!=null?'osrm_vias':'calculando_rota'):null,id?(meta?meta.road_km??null:null):null,id?(meta&&meta.straight_km!=null?meta.straight_km:straight):null,id?(meta?meta.road_km??null:null):null,id?(meta?meta.road_minutes??null:null):null,id?(meta&&meta.road_km!=null?'pronta':'calculando'):null,r.id);if(id&&!(meta&&meta.road_km!=null))enrichCallRoute(r.id,id);
 return db.prepare('SELECT * FROM rides WHERE id=?').get(r.id)}
async function processRideCall(ride){let r=db.prepare('SELECT * FROM rides WHERE id=?').get(ride.id||ride);if(!r)return r;r=expireStaleRideCall(r);if(['buscando','sem_motorista'].includes(r.status))return nextDriver(r,{restart:true});if(r.status!=='chamando')return r;const started=r.call_driver_started_at?new Date(r.call_driver_started_at).getTime():0;const cycle=r.call_cycle_started_at?new Date(r.call_cycle_started_at).getTime():0;if(!started||Date.now()-started>=CALL_DRIVER_MS){let q=[];try{q=JSON.parse(r.queue||'[]')}catch(e){}q=q.filter(id=>+id!==+r.driver_id);const timedOut=rideTimedOut(r);if(r.driver_id&&!timedOut.includes(r.driver_id))timedOut.push(r.driver_id);db.prepare('UPDATE rides SET queue=?,call_timed_out_driver_ids=?,call_grace_driver_id=?,call_grace_started_at=?,call_grace_until=? WHERE id=?').run(JSON.stringify(q),JSON.stringify(timedOut),r.driver_id||null,r.call_driver_started_at||null,r.call_driver_started_at?new Date(new Date(r.call_driver_started_at).getTime()+CALL_DRIVER_MS+CALL_ACCEPT_GRACE_MS).toISOString():null,r.id);return nextDriver(db.prepare('SELECT * FROM rides WHERE id=?').get(r.id))}return r}
const resolvingRideCities=new Set(),processingRideCalls=new Set();
async function processRideCalls(){const jobs=[];for(const r of db.prepare("SELECT * FROM rides WHERE status IN ('buscando','chamando','sem_motorista')").all()){
 if(processingRideCalls.has(r.id))continue;
 if(!rideCity(r)&&!resolvingRideCities.has(r.id)){resolvingRideCities.add(r.id);jobs.push(resolveCityAt(+r.olat,+r.olng).then(async c=>{resolvingRideCities.delete(r.id);if(c&&c.city){db.prepare('UPDATE rides SET origin_city=?,origin_uf=?,origin_city_code=? WHERE id=?').run(c.city,c.uf||null,c.code||null,r.id);const cur=db.prepare('SELECT * FROM rides WHERE id=?').get(r.id);if(cur&&['buscando','sem_motorista'].includes(cur.status))await nextDriver(cur,{restart:true})}}).catch(()=>resolvingRideCities.delete(r.id)));continue}
 processingRideCalls.add(r.id);jobs.push(processRideCall(r).then(rr=>{if(rr&&['buscando','sem_motorista'].includes(rr.status)&&!rr.driver_id)return notifyOfflineDriversForRide(rr)}).catch(e=>console.error('[chamada]',e.message)).finally(()=>processingRideCalls.delete(r.id)))}
 await Promise.all(jobs)}
const rideCallTimer=setInterval(()=>{processRideCalls().catch(e=>console.error('[chamada]',e.message))},1000);if(rideCallTimer.unref)rideCallTimer.unref();
const dailyClosingTimer=setInterval(()=>{try{processDailyClosings()}catch(e){console.error('[fechamento]',e.message)}},60000);if(dailyClosingTimer.unref)dailyClosingTimer.unref();try{processDailyClosings()}catch(e){}
async function passCallsWhenOffline(driverId){await Promise.all(db.prepare("SELECT * FROM rides WHERE driver_id=? AND status='chamando'").all(driverId).map(r=>nextDriver(r)));for(const o of db.prepare("SELECT * FROM food_orders WHERE driver_id=? AND status='chamando_entregador'").all(driverId))nextFoodDriver(o)}
function setDriverAvailability(uid,online,lat,lng,speedKmh,heading,opts={}){const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(uid);if(!d)return null;const t=now();const hasPos=Number.isFinite(+lat)&&Number.isFinite(+lng)&&lat!==null&&lat!==''&&lng!==null&&lng!=='';
 // v1.4 sincronização radar GPS: loc_at é o horário REAL da posição enviada
 // pelo aparelho (gps_at), nunca o horário de chegada de uma posição velha
 // reenviada — posição cacheada não volta a parecer GPS atual. Heartbeat de
 // presença sem posição só atualiza last_seen_at e mantém loc_at antigo.
 if(online&&opts.presenceOnly){db.prepare('UPDATE drivers SET last_seen_at=? WHERE id=?').run(t,uid);return db.prepare('SELECT * FROM drivers WHERE id=?').get(uid)}
 const gpsAtMs=opts.gpsAt?new Date(opts.gpsAt).getTime():NaN;const locT=(Number.isFinite(gpsAtMs)&&gpsAtMs<=Date.now()+5000&&gpsAtMs>=Date.now()-10*60*1000)?new Date(gpsAtMs).toISOString():t;
 if(online){const provided=Number.isFinite(+speedKmh)&&speedKmh!==null&&speedKmh!==''?Math.min(180,Math.max(0,+speedKmh)):null;let speed=provided;
  if(speed==null&&hasPos&&d.lat!=null&&d.lng!=null&&d.loc_at){const dt=(Date.now()-new Date(d.loc_at).getTime())/1000;if(dt>=3&&dt<=300)speed=Math.min(180,haversine(d.lat,d.lng,+lat,+lng)/(dt/3600));else if(dt<3)speed=d.speed_kmh??null}
  if(speed==null)speed=0;
  const head=Number.isFinite(+heading)&&heading!==null&&heading!==''?((+heading%360)+360)%360:(d.heading??null);
  db.prepare('UPDATE drivers SET online=1,lat=?,lng=?,loc_at=?,last_seen_at=?,speed_kmh=?,heading=?,online_since=CASE WHEN online=1 AND online_since IS NOT NULL THEN online_since ELSE ? END,availability_updated_at=CASE WHEN online=1 THEN availability_updated_at ELSE ? END WHERE id=?').run(+lat,+lng,locT,t,money(speed),head,t,t,uid)}
 else{db.prepare('UPDATE drivers SET online=0,speed_kmh=0,last_seen_at=?,availability_updated_at=?,online_since=NULL WHERE id=?').run(t,t,uid);passCallsWhenOffline(uid).catch(e=>console.error('[chamada]',e.message))}
 return db.prepare('SELECT * FROM drivers WHERE id=?').get(uid)}
function body(req){
 if(req._bodyPromise)return req._bodyPromise;
 req._bodyPromise=(async()=>{
  const pathOnly=String(req.url||'').split('?')[0];
  const limit=/partners\/register|gestao\/partners|food\/menu/.test(pathOnly)?2*1024*1024:1024*1024;
  const declared=+req.headers['content-length']||0;
  if(declared>limit){const e=new Error('Dados grandes demais. Envie imagem menor.');e.status=413;e.code='payload_too_large';throw e}
  const chunks=[];let total=0;
  for await(const c of req){total+=c.length;if(total>limit){const e=new Error('Dados grandes demais. Envie imagem menor.');e.status=413;e.code='payload_too_large';throw e}chunks.push(c)}
  const text=Buffer.concat(chunks).toString('utf8');
  if(!text)return{};
  try{const parsed=JSON.parse(text);return parsed&&typeof parsed==='object'?parsed:{}}catch(e){const err=new Error('JSON inválido.');err.status=400;throw err}
 })();
 return req._bodyPromise;
}
const SECURITY_HEADERS={'X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN','Referrer-Policy':'strict-origin-when-cross-origin','Permissions-Policy':'geolocation=(self), camera=(self), microphone=(self), payment=(self)','Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Resource-Policy':'same-origin','X-Permitted-Cross-Domain-Policies':'none'};
function send(res,code,obj){const body=JSON.stringify(obj);res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Server-Time':now(),'Content-Length':Buffer.byteLength(body),...SECURITY_HEADERS});res.end(body)}
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.mp4':'video/mp4','.json':'application/json','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8','.xml':'application/xml; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8'};
// ===== Gestor/Cidade: diretores/gestores limitados à própria cidade =====
// Regra: cidade até 100 mil habitantes (e não capital) = 1 diretor ativo.
// Capital ou cidade com mais de 100 mil = vários gestores ativos.
// Só o administrador geral cadastra/revoga; revogar encerra as sessões na hora.
const CAPITALS={'AC':'rio branco','AL':'maceio','AP':'macapa','AM':'manaus','BA':'salvador','CE':'fortaleza','DF':'brasilia','ES':'vitoria','GO':'goiania','MA':'sao luis','MT':'cuiaba','MS':'campo grande','MG':'belo horizonte','PA':'belem','PB':'joao pessoa','PR':'curitiba','PE':'recife','PI':'teresina','RJ':'rio de janeiro','RN':'natal','RS':'porto alegre','RO':'porto velho','RR':'boa vista','SC':'florianopolis','SP':'sao paulo','SE':'aracaju','TO':'palmas'};
const UFS=Object.keys(CAPITALS);
const UF_NAMES={AC:'Acre',AL:'Alagoas',AP:'Amapá',AM:'Amazonas',BA:'Bahia',CE:'Ceará',DF:'Distrito Federal',ES:'Espírito Santo',GO:'Goiás',MA:'Maranhão',MT:'Mato Grosso',MS:'Mato Grosso do Sul',MG:'Minas Gerais',PA:'Pará',PB:'Paraíba',PR:'Paraná',PE:'Pernambuco',PI:'Piauí',RJ:'Rio de Janeiro',RN:'Rio Grande do Norte',RS:'Rio Grande do Sul',RO:'Rondônia',RR:'Roraima',SC:'Santa Catarina',SP:'São Paulo',SE:'Sergipe',TO:'Tocantins'};
// Hierarquia da Gestão: Gestão 0001 = administrador geral (único que vê o Brasil
// inteiro). Cada gestor de estado/município recebe código próprio Gestão NN.
function gestaoCodeLabel(n){return 'Gestão '+String(n).padStart(4,'0')}
function nextGestaoCode(){const rows=db.prepare("SELECT gestao_code FROM city_managers WHERE gestao_code IS NOT NULL").all();let max=1;for(const r of rows){const n=parseInt(String(r.gestao_code).replace(/\D/g,''),10);if(n>max)max=n}return gestaoCodeLabel(max+1)}
function ensureGestaoCodes(){const rows=db.prepare("SELECT id FROM city_managers WHERE (gestao_code IS NULL OR gestao_code='') AND status='ativo' ORDER BY id").all();for(const r of rows)db.prepare('UPDATE city_managers SET gestao_code=? WHERE id=?').run(nextGestaoCode(),r.id)}
for(const r of db.prepare("SELECT id,gestao_code FROM city_managers WHERE gestao_code IS NOT NULL AND gestao_code<>''").all()){const n=parseInt(String(r.gestao_code).replace(/\D/g,''),10);if(n>1)db.prepare('UPDATE city_managers SET gestao_code=? WHERE id=?').run(gestaoCodeLabel(n),r.id)}
ensureGestaoCodes();
function managerScope(m){/*v70 fail-closed: sem gestor, sem área (nunca Brasil)*/if(!m)return{type:'cidade',city:null,uf:''}; if(m.scope_type==='estado')return{type:'estado',uf:String(m.uf||'').toUpperCase()};const city=db.prepare('SELECT * FROM cities WHERE id=?').get(m.city_id);return{type:'cidade',city:city||null,uf:city?city.uf:String(m.uf||'').toUpperCase()}}
function scopeOk(row,scope){if(!scope||scope.type==='brasil')return true;if(!row)return false;if(scope.type==='estado')return String(row.uf||'').toUpperCase()===scope.uf;return inCityScope(row,scope.city)}
function scopeLabel(scope){if(!scope||scope.type==='brasil')return 'Brasil — todos os estados e municípios';if(scope.type==='estado')return (UF_NAMES[scope.uf]||scope.uf)+'/'+scope.uf+' — estado inteiro';return scope.city?scope.city.name+'/'+scope.city.uf:'município'}
// Municípios reais do IBGE (API pública, sem chave/custo), cache longo; sem
// internet cai para municípios cadastrados/ativos na Up Top.
const IBGE_BASE=(process.env.IBGE_BASE_URL||'https://servicodados.ibge.gov.br/api/v1/localidades').replace(/\/$/,'');
const ibgeCache=new Map();
async function ibgeMunicipios(uf){const hit=ibgeCache.get(uf);if(hit&&Date.now()-hit.at<7*864e5)return hit.data;
 try{const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),4000);
  const r=await fetch(IBGE_BASE+'/estados/'+uf+'/municipios?orderBy=nome',{signal:ctl.signal});clearTimeout(t);
  if(!r.ok)throw new Error('ibge '+r.status);const j=await r.json();
  const data=(Array.isArray(j)?j:[]).map(x=>({id:x.id,nome:x.nome})).filter(x=>x.nome);
  if(data.length)ibgeCache.set(uf,{at:Date.now(),data});return data}catch(e){return null}}
function normPlace(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()}
function isCapitalCity(name,uf){return CAPITALS[String(uf||'').toUpperCase()]===normPlace(name)}
const CITY_MANAGER_AUTO_APPROVAL_POPULATION=5000;
// Corridas liberadas para todo o Brasil. A aprovação
// automática acima de 5 mil habitantes vale só para o gestor da cidade;
// gestor continua vendo somente a própria área (escopo preservado).
function cityAccessReleased(city){return !!city}
function cityManagerAutoApproved(city){return !!city&&+city.population>CITY_MANAGER_AUTO_APPROVAL_POPULATION}
function cityAccessLabel(){return 'Corridas liberadas para todo o Brasil'}
function cityMaxManagers(city){if(!city)return 1;return (city.is_capital||+city.population>100000)?null:1} // null = vários
function cityManagerLimitLabel(city){const max=cityMaxManagers(city);return max===1?'1 diretor (cidade até 100 mil habitantes)':'vários gestores (capital ou cidade grande)'}
function activeCityManagers(cityId){return db.prepare("SELECT COUNT(*) c FROM city_managers WHERE city_id=? AND status='ativo'").get(cityId).c}
function pubCity(c){if(!c)return null;const max=cityMaxManagers(c);return{id:c.id,name:c.name,uf:c.uf,population:c.population,is_capital:!!c.is_capital,max_managers:max,limit_label:cityManagerLimitLabel(c),acesso_liberado:true,cadastro_passageiro_motorista_liberado:true,limite_populacao:null,aprovacao_cidade_necessaria:false,aprovacao_automatica:cityManagerAutoApproved(c),gestor_aprovacao_automatica:cityManagerAutoApproved(c),access_label:cityAccessLabel(),active_managers:activeCityManagers(c.id),created_at:c.created_at,created_at_br:fmtBR(c.created_at),updated_at:c.updated_at||null,updated_at_br:fmtBR(c.updated_at)}}
function pubCityManager(m){if(!m)return null;ensureGestaoCodes();const mm=db.prepare('SELECT * FROM city_managers WHERE id=?').get(m.id)||m;const city=mm.city_id?db.prepare('SELECT * FROM cities WHERE id=?').get(mm.city_id):null;const scope=managerScope(mm);return{id:mm.id,city_id:mm.city_id,city:pubCity(city),scope_type:scope.type,uf:scope.uf||null,area_label:scopeLabel(scope),gestao_code:mm.gestao_code,name:mm.name,login:mm.login,phone:mm.phone||null,email:mm.email||null,role:mm.role,role_label:scope.type==='estado'?'Gestor do estado':(mm.role==='diretor'?'Diretor da cidade':'Gestor/Cidade'),status:mm.status,convite_pendente:!!mm.invite_hash,created_at:mm.created_at,created_at_br:fmtBR(mm.created_at),revoked_at:mm.revoked_at||null,revoked_at_br:fmtBR(mm.revoked_at),last_login_at:mm.last_login_at||null,last_login_at_br:fmtBR(mm.last_login_at)}}
function inCityScope(row,city){
 if(!city)return false;if(!row)return false; // v70: cidade do gestor ausente = nada visível
 const rowCity=normPlace(row.city),target=normPlace(city.name),uf=String(city.uf||'').toLowerCase(),rowUf=String(row.uf||'').toLowerCase();
 if(rowUf&&rowUf!==uf)return false;
 return rowCity===target||rowCity===target+' '+uf||rowCity===target+' '+normPlace(city.uf);
}
function gestaoActor(s){
 if(!s)return null;
 if(s.role==='gestao')return{type:'admin_geral',gestao_code:'Gestão 0001',label:'Gestão 0001 — Administrador geral',city:null,manager:null,scope:{type:'brasil'}};
 if(s.role==='city_manager'){
  const manager=db.prepare('SELECT * FROM city_managers WHERE id=?').get(s.uid);
  if(!manager||manager.status!=='ativo'||!manager.gestao_code)return null; // sem código aprovado pela Gestão 0001, sem acesso
  ensureGestaoCodes();const mgr=db.prepare('SELECT * FROM city_managers WHERE id=?').get(manager.id);
  const scope=managerScope(mgr);
  if(scope.type==='cidade'&&!scope.city)return null;
  if(scope.type==='estado'&&!UFS.includes(scope.uf))return null;
  scope.partner_id=mgr.partner_id||null;return{type:scope.type==='estado'?'gestor_estado':'gestor_cidade',gestao_code:mgr.gestao_code,label:mgr.gestao_code+' — '+scopeLabel(scope),city:scope.city||null,manager:mgr,scope};
 }
 return null;
}
function actorPayload(actor){
 if(!actor)return null;
 return{type:actor.type,matricula:actor.type==='admin_geral'?1:(actor.manager?parseInt(String(actor.gestao_code||'').replace(/\D/g,''),10)||null:null),gestao_code:actor.gestao_code||(actor.type==='admin_geral'?'Gestão 0001':null),label:actor.label,city:actor.city?pubCity(actor.city):null,
  scope:actor.scope?{type:actor.scope.type,uf:actor.scope.uf||null,city:actor.scope.city?pubCity(actor.scope.city):null,label:scopeLabel(actor.scope)}:null,
  manager:actor.manager?pubCityManager(actor.manager):null,
  can_manage_cities:actor.type==='admin_geral',can_change_fares:actor.type==='admin_geral',partner:actor.manager&&actor.manager.partner_id?pubPartner(db.prepare('SELECT * FROM partners WHERE id=?').get(actor.manager.partner_id),actor.scope):null};
}
const normGestaoLogin=v=>String(v||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
function isGestaoAdminIdentifier(g,idRaw){if(!g)return false;const id=String(idRaw||'').trim(),n=normGestaoLogin(id);
 return n==='0001'||n==='gestao 0001'||n==='administrador geral'||n==='admin geral'||(g.login&&n===normGestaoLogin(g.login))||(g.email&&normEmail(id)===normEmail(g.email))||(g.phone&&normPhone(id)===normPhone(g.phone))}
// v1.1 selo do motorista na Gestão: bloqueado (trava total/revogado/taxa
// vencida) > inadimplente (repasse pendente/tolerância) > pendente de
// aprovação (amarelo, nunca verde) > aprovado e adimplente (verde).
function driverSelo(d){const closingStatuses=db.prepare("SELECT status FROM driver_daily_closings WHERE driver_id=? AND amount_due>0 AND status IN ('aguardando_pagamento','tolerancia','inadimplente')").all(d.id).map(x=>x.status);
 if(d.status==='revogado'||d.status==='bloqueado'||closingStatuses.includes('inadimplente')||driverSignupFeeOverdue(d))return{estado:'bloqueado',label:'bloqueado',cor:'vermelho'};
 if(closingStatuses.length)return{estado:'inadimplente',label:'inadimplente',cor:'laranja'};
 if(d.status!=='aprovado'||!d.vehicle_approved)return{estado:'pendente',label:'aguardando aprovação',cor:'amarelo'};
 return{estado:'aprovado',label:'aprovado e adimplente',cor:'verde'}}
// v73: Gestão é só login inicial matrícula+senha. Nenhuma operação pede código/senha de confirmação; escopos de gestor/admin continuam valendo.
// Limpeza segura dos motoristas fictícios criados em testes: só entra quem
// tem a palavra TESTE no nome e não é motorista de parceiro. Motorista real
// sem TESTE no nome nunca é selecionado por esta rotina.
function isFictitiousDriver(d){return !!(d&&!d.partner_id&&normPlace(d.name).split(' ').includes('teste'))}
function isFictitiousPassenger(p){if(!p)return false;const t=normPlace(p.name).split(' ');return t.includes('teste')||t.includes('ficticio')||t.includes('ficticia')} // Gestão não conta/mostra passageiro TESTE como real; histórico não é apagado
function fictitiousDrivers(){return db.prepare('SELECT * FROM drivers ORDER BY matricula,id').all().filter(isFictitiousDriver)}
function fictitiousDriversSummary(){
 const drivers=fictitiousDrivers(),ids=drivers.map(d=>d.id);
 const empty={total:0,matriculas:[],online:0,online_matriculas:[],active_rides:0,active_food_orders:0,blocked:false,closings_pending:0,closings_pending_amount:0,signup_fees_pending:0,signup_fees_pending_amount:0,rides:0,food_orders:0};
 if(!ids.length)return empty;
 const marks=ids.map(()=>'?').join(',');
 const one=(sql)=>db.prepare(sql).get(...ids);
 const closings=one(`SELECT COUNT(*) c,COALESCE(SUM(amount_due),0) total FROM driver_daily_closings WHERE driver_id IN (${marks}) AND status IN ('aguardando_pagamento','tolerancia','inadimplente')`);
 const activeRides=one(`SELECT COUNT(*) c FROM rides WHERE driver_id IN (${marks}) AND status IN ('chamando','aceita','em_viagem','aguardando_pagamento')`).c;
 const activeFood=one(`SELECT COUNT(*) c FROM food_orders WHERE driver_id IN (${marks}) AND status IN ('chamando_entregador','aceito_entregador','em_entrega','retornando_estabelecimento')`).c;
 const online=drivers.filter(d=>d.online).length;
 return{total:drivers.length,matriculas:drivers.map(d=>d.matricula).filter(Boolean),online,online_matriculas:drivers.filter(d=>d.online).map(d=>d.matricula).filter(Boolean),active_rides:activeRides,active_food_orders:activeFood,blocked:!!(online||activeRides||activeFood),
  closings_pending:closings.c,closings_pending_amount:money(closings.total),
  signup_fees_pending:DRIVER_SIGNUP_FEE_ENABLED?drivers.filter(d=>d.signup_fee_status==='pendente').length:0,
  signup_fees_pending_amount:DRIVER_SIGNUP_FEE_ENABLED?money(drivers.filter(d=>d.signup_fee_status==='pendente').reduce((a,d)=>a+(d.signup_fee_amount??DRIVER_SIGNUP_FEE),0)):0,
  rides:one(`SELECT COUNT(*) c FROM rides WHERE driver_id IN (${marks})`).c,
  food_orders:one(`SELECT COUNT(*) c FROM food_orders WHERE driver_id IN (${marks})`).c};
}
// v1.1: deixar offline somente o(s) motorista(s) fictício(s) TESTE online,
// mantendo cadastro/matrícula para futuros testes. Revoga sessões/aparelhos
// desses TESTE para o heartbeat não religar; motorista real nunca é tocado.
async function offlineFictitiousDrivers(actor){
 const drivers=fictitiousDrivers().filter(d=>d.online),ids=drivers.map(d=>d.id);
 if(!ids.length)return{offline_drivers:0,matriculas:[],revoked_sessions:0,revoked_devices:0};
 const marks=ids.map(()=>'?').join(','),t=now();let revokedSessions=0,revokedDevices=0;
 db.exec('BEGIN IMMEDIATE');
 try{
  db.prepare(`UPDATE drivers SET online=0,speed_kmh=0,availability_updated_at=?,online_since=NULL WHERE id IN (${marks})`).run(t,...ids);
  revokedSessions=db.prepare(`DELETE FROM sessions WHERE role='driver' AND uid IN (${marks})`).run(...ids).changes;
  revokedDevices=db.prepare(`DELETE FROM devices WHERE role='driver' AND uid IN (${marks})`).run(...ids).changes;
  setSet('fictitious_offline_last',{at:t,by:actor&&actor.label||'Gestão 0001',matriculas:drivers.map(d=>d.matricula).filter(Boolean)});
  db.exec('COMMIT');
 }catch(e){try{db.exec('ROLLBACK')}catch(_){}throw e}
 await Promise.all(ids.map(id=>passCallsWhenOffline(id).catch(e=>console.error('[chamada]',e.message))));
 return{offline_drivers:drivers.length,matriculas:drivers.map(d=>d.matricula).filter(Boolean),revoked_sessions:revokedSessions,revoked_devices:revokedDevices};
}
// v1.5 ordem Cleilton 22:52: ao subir, TESTE ficticio online e forcado
// offline (sessoes/aparelhos revogados, heartbeat nao religa), cadastro/
// matricula mantidos, nenhum motorista real tocado (1040 preservado).
offlineFictitiousDrivers({label:'subida v1.5'}).then(()=>{const r=clearFictitiousDrivers({label:'subida v1.5'},true);if(r.removed_drivers)console.log('[v1.5] ficticios TESTE apagados na subida:',r.matriculas.join(','),'matriculas liberadas')}).catch(e=>console.error('[v1.5] limpeza ficticios na subida falhou:',e.message));
function clearFictitiousDrivers(actor,force){
 const drivers=fictitiousDrivers(),ids=drivers.map(d=>d.id),summary=fictitiousDriversSummary();
 if(!ids.length)return{...summary,removed_drivers:0,removed_closings:0,removed_rides:0,removed_food_orders:0,removed_sessions:0,removed_devices:0};
 if(summary.blocked&&!force){const e=new Error('Há motorista fictício online ou em serviço ativo. Fique offline/finalize o serviço antes de zerar; nada foi apagado.');e.code='FICTITIOUS_ACTIVE';e.summary=summary;throw e}
 const marks=ids.map(()=>'?').join(',');
 const run=(sql)=>db.prepare(sql).run(...ids).changes;
 let removedClosings=0,removedRides=0,removedFood=0,removedSessions=0,removedDevices=0;
 db.exec('BEGIN IMMEDIATE');
 try{
  run(`DELETE FROM messages WHERE ride_id IN (SELECT id FROM rides WHERE driver_id IN (${marks}))`);
  removedRides=run(`DELETE FROM rides WHERE driver_id IN (${marks})`);
  run(`DELETE FROM food_order_messages WHERE order_id IN (SELECT id FROM food_orders WHERE driver_id IN (${marks}))`);
  removedFood=run(`DELETE FROM food_orders WHERE driver_id IN (${marks})`);
  removedClosings=run(`DELETE FROM driver_daily_closings WHERE driver_id IN (${marks})`);
  removedSessions=run(`DELETE FROM sessions WHERE role='driver' AND uid IN (${marks})`);
  removedDevices=run(`DELETE FROM devices WHERE role='driver' AND uid IN (${marks})`);
  run(`DELETE FROM password_reset_requests WHERE profile IN ('motorista','driver') AND account_id IN (${marks})`);
  run(`UPDATE drivers SET referred_by_driver_id=NULL WHERE referred_by_driver_id IN (${marks})`);
  const removedDrivers=run(`DELETE FROM drivers WHERE id IN (${marks})`);
  const maxReal=Math.max(1000,...['drivers','food_restaurants'].map(t=>(db.prepare(`SELECT COALESCE(MAX(matricula),1000) m FROM ${t}`).get()).m));setSet('matricula_counter',maxReal+1);
  setSet('fictitious_cleanup_last',{at:now(),by:actor&&actor.label||'Gestão 0001',removed_drivers:removedDrivers,matriculas:summary.matriculas,removed_closings:removedClosings,removed_rides:removedRides,removed_food_orders:removedFood});
  db.exec('COMMIT');
  return{...summary,removed_drivers:removedDrivers,removed_closings:removedClosings,removed_rides:removedRides,removed_food_orders:removedFood,removed_sessions:removedSessions,removed_devices:removedDevices};
 }catch(e){try{db.exec('ROLLBACK')}catch(_){}throw e}
}

function canGestaoRide(s,ride){
 const actor=gestaoActor(s);if(!actor||!ride)return false;
 // v75: proibido cruzamento. Gestor/parceiro não entra em corrida/chat da
 // Gestão; só painel Negócios com motoristas da própria cidade.
 return actor.type==='admin_geral';
}
function canGestaoFood(s,order){
 const actor=gestaoActor(s);if(!actor||!order)return false;
 // v75: gestor/parceiro não entra em pedido/chat; só motoristas da cidade.
 return actor.type==='admin_geral';
}
function partnerByKey(req){const key=req.headers['x-partner-key']||'';if(!key)return null;return db.prepare("SELECT * FROM partners WHERE api_key_hash=? AND status='ativo'").get(hash(key))||null}
function externalDriver(partner,externalId){return db.prepare('SELECT * FROM drivers WHERE partner_id=? AND external_id=?').get(partner.id,String(externalId))}
// ===== Esqueci minha senha: cai na Gestão da cidade =====
// A pessoa pede; o Gestor/Cidade (ou administrador geral) gera um link de
// redefinição de uso único que expira e envia para o contato da pessoa
// (WhatsApp/e-mail). A Gestão nunca vê nem define a senha: quem digita a
// nova senha é a própria pessoa, no link.
const RESET_TTL_MS=2*60*60*1000; // link vale 2 horas, uso único
const RESET_PROFILE_LABELS={passageiro:'Passageiro/cliente',motorista:'Motorista/entregador',restaurante:'Restaurante/conveniência/farmácia',gestor_cidade:'Gestor/Cidade',gestao:'Administrador geral'};
function resetAccount(profile,idRaw){
 const id=String(idRaw||'').trim();if(!id)return null;
 if(profile==='motorista'){const d=findByLoginId('drivers',id);return d?{profile,account_id:d.id,name:d.name,city:d.city||'',uf:d.uf||'',phone:d.phone||null,email:d.email||null}:null}
 if(profile==='restaurante'){const r=findByLoginId('food_restaurants',id);return r?{profile,account_id:r.id,name:r.name,city:r.city||'',uf:r.uf||'',phone:r.phone||null,email:r.email||null}:null}
 if(profile==='gestor_cidade'){const m=findByLoginId('city_managers',id);if(!m)return null;const sc=managerScope(m);return{profile,account_id:m.id,name:m.name,city:sc.city?sc.city.name:'',uf:sc.uf||'',phone:m.phone||null,email:m.email||null}}
 if(profile==='gestao'){const g=getSet('gestao');if(!g)return null;
   if(isGestaoAdminIdentifier(g,id))
     return{profile,account_id:0,name:'Administrador geral',city:'',uf:'',phone:g.phone||null,email:g.email||null};
   const m=findByLoginId('city_managers',id); // na tela da Gestão também entra o Gestor/Cidade
   if(m){const sc=managerScope(m);return{profile:'gestor_cidade',account_id:m.id,name:m.name,city:sc.city?sc.city.name:'',uf:sc.uf||'',phone:m.phone||null,email:m.email||null}}
   return null}
 return null;
}
function pubResetRequest(r,actor){const hidePassenger=r.profile==='passageiro'&&!(actor&&actor.type==='admin_geral');
 const expired=r.token_expires_at&&new Date(r.token_expires_at)<new Date();
 return{id:r.id,profile:r.profile,profile_label:RESET_PROFILE_LABELS[r.profile]||r.profile,account_id:r.account_id,name:hidePassenger?null:r.name,
  city:hidePassenger?'':r.city||'',uf:hidePassenger?'':r.uf||'',city_id:r.city_id||null,phone:hidePassenger?null:r.phone||null,email:hidePassenger?null:r.email||null,
  status:r.status==='resolvido'?'resolvido':(r.token_hash?(expired?'link_expirado':'link_gerado'):'pendente'),
  created_at:r.created_at,created_at_br:fmtBR(r.created_at),
  link_generated_at:r.link_generated_at||null,link_generated_at_br:fmtBR(r.link_generated_at),
  link_expires_at:r.token_expires_at||null,link_expires_at_br:fmtBR(r.token_expires_at),
  resolved_at:r.resolved_at||null,resolved_at_br:fmtBR(r.resolved_at)};
}
function resetScopeOk(actor,r){
 if(!actor||!r)return false;
 if(actor.type==='admin_geral')return true;
 if(r.profile==='gestao')return false;
 if(r.profile==='passageiro')return false; // dados do passageiro só administração central
 if(r.profile==='gestor_cidade'&&actor.manager&&r.account_id===actor.manager.id)return false;
 return scopeOk({city:r.city,uf:r.uf},actor.scope);
}
function scopedResetRequests(actor){
 return db.prepare("SELECT * FROM password_reset_requests WHERE status<>'resolvido' ORDER BY id DESC").all()
  .filter(r=>resetScopeOk(actor,r)).map(r=>pubResetRequest(r,actor));
}
// ===== Viagem agendada/programada: o servidor guarda; na hora, o passageiro
// é chamado (vibra/toca com permissão) e, ao aceitar, o GPS dele aciona
// automaticamente o motorista livre mais próximo no mapeamento.
function pubScheduledRide(x){
 if(!x)return null;
 const due=x.status==='aguardando_confirmacao'||(x.status==='agendada'&&new Date(x.scheduled_at)<=new Date());
 return{...x,scheduled_at_br:fmtBR(x.scheduled_at),created_at_br:fmtBR(x.created_at),
  category_label:CAT_LABELS[x.category]||x.category,payment_method:paymentMethod(x.payment_method)||'pix',payment_method_label:paymentLabel(x.payment_method),due:!!due,
  call_message:'Sua viagem agendada chegou a hora!\nBuscar em: '+(x.origin||'Minha localização GPS')+'\nDestino: '+(x.dest||'Destino')+'\nHorário: '+fmtBR(x.scheduled_at)+'\nDistância: '+kmBR(x.est_km)+'\nValor estimado: '+brl(x.est_price)+'\nCategoria: '+(CAT_LABELS[x.category]||x.category)+'\nPagamento: '+paymentLabel(x.payment_method)};
}
function processScheduledRides(){
 const due=db.prepare("SELECT * FROM scheduled_rides WHERE status='agendada' AND scheduled_at<=?").all(now());
 for(const x of due)db.prepare("UPDATE scheduled_rides SET status='aguardando_confirmacao',notified_at=COALESCE(notified_at,?) WHERE id=?").run(now(),x.id);
 return due.length;
}

// ===== Autocomplete destino: proxy servidor (corrige Photon lang=pt -> 400) =====
// Photon só aceita lang default/de/en/fr; pedir "pt" derrubava toda busca.
// Servidor busca Photon (default) e, se falhar/sem resultado, Nominatim pt-BR.
// Cache curto + timeout; cliente ainda tem cache/local e fallback direto.
const GEOCODE_CACHE=new Map(),GEOCODE_TTL=10*60*1000;
const GEOCODE_PHOTON=String(process.env.GEOCODE_PHOTON_URL||'https://photon.komoot.io/api/').replace(/\/?$/,'/');
const GEOCODE_NOMINATIM=String(process.env.GEOCODE_NOMINATIM_URL||'https://nominatim.openstreetmap.org/search').replace(/\/+$/,'');
const GEOCODE_REVERSE=String(process.env.GEOCODE_NOMINATIM_REVERSE_URL||'https://nominatim.openstreetmap.org/reverse').replace(/\/+$/,'');
async function fetchJsonTimeout(url,ms){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms||4000);try{const r=await fetch(url,{signal:c.signal,headers:{Accept:'application/json','User-Agent':'UpTopBrasil/1.0 (autocomplete destino)'}});if(!r.ok)throw new Error('geocode '+r.status);return await r.json()}finally{clearTimeout(t)}}
function photonSuggestItem(f){const p=f.properties||{},c=(f.geometry&&f.geometry.coordinates)||[];if(p.countrycode&&String(p.countrycode).toUpperCase()!=='BR')return null;const street=[p.street,p.housenumber].filter(Boolean).join(', '),title=p.name||street||p.city||p.district||'Local',uf=ufFromState(p.state),parts=[p.name?street:'',p.district,p.city,uf||p.state,p.postcode].filter(Boolean),display=[title,...parts].filter((v,i,a)=>v&&a.indexOf(v)===i).join(', ');const lat=+c[1],lon=+c[0];return Number.isFinite(lat)&&Number.isFinite(lon)?{title,subtitle:parts.join(', '),display_name:display,address:street,lat,lon,city:p.city||'',state:p.state||'',uf,cep:p.postcode||'',kind:p.osm_value||p.type||p.osm_key||''}:null}
async function geocodeSuggest(q,lat,lon,current){
 q=String(q||'').replace(/^r\.?\s+/i,'Rua ').replace(/^av\.?\s+/i,'Avenida ').replace(/^rod\.?\s+/i,'Rodovia '); // R. Oiapoc = Rua Oiapoc (Photon nao acha abreviado)
 const hasGps=Number.isFinite(lat)&&Number.isFinite(lon);
 let curCity=String((current&&current.city)||'').trim(),curState=String((current&&current.state)||'').trim();
 if(hasGps&&!curCity){try{const rev=await Promise.race([geocodeReverseCity(lat,lon),new Promise(r=>setTimeout(()=>r(null),300))]);curCity=String((rev&&rev.city)||'').trim();curState=String((rev&&rev.state)||'').trim()}catch(e){}} /* reverse lento nao trava autocomplete */
 const key=q.toLowerCase()+'@'+(hasGps?lat.toFixed(2)+','+lon.toFixed(2):'br')+'|'+normPlace(curCity),hit=GEOCODE_CACHE.get(key);
 if(hit&&Date.now()-hit.t<GEOCODE_TTL)return hit.list;
 let list=[],source='photon-perimetro-urbano';
 // 1.5 regra Cleilton: rua/referencia sempre no perimetro urbano da cidade
 // atual do passageiro (GPS). Outra cidade so quando ele explicitar a
 // cidade ou o CEP na pesquisa; sem isso, nunca sugerir/cobrar outra cidade.
 const bbox=hasGps?[lon-0.25,lat-0.22,lon+0.25,lat+0.22].map(x=>x.toFixed(6)).join(','):null;
 const photonSearch=async(query,mode)=>{const params=new URLSearchParams({q:query,limit:'12',lang:'default'});if(mode==='bbox'&&bbox){params.set('bbox',bbox);params.set('lat',lat);params.set('lon',lon)}if(mode==='bias'&&hasGps){params.set('lat',lat);params.set('lon',lon);params.set('zoom','16');params.set('location_bias_scale','0.25')}const j=await fetchJsonTimeout(GEOCODE_PHOTON+'?'+params,1500); /* Photon travado nao segura a lista */return(j.features||[]).map(photonSuggestItem).filter(Boolean)};
 const nominatimSearch=async(query,bounded)=>{const params=new URLSearchParams({q:query,format:'jsonv2',limit:'12',countrycodes:'br','accept-language':'pt-BR',addressdetails:'1'});if(bounded&&bbox){params.set('viewbox',bbox);params.set('bounded','1')}const j=await fetchJsonTimeout(GEOCODE_NOMINATIM+'?'+params,1200);return(Array.isArray(j)?j:[]).map(x=>{const a=x.address||{},roadLine=[a.road,a.house_number].filter(Boolean).join(', '),title=x.name||roadLine||String(x.display_name||'Local').split(',')[0],uf=ufFromState(a.state),city=a.city||a.town||a.municipality||'',parts=[roadLine&&normPlace(roadLine)!==normPlace(title)?roadLine:'',a.suburb||a.neighbourhood,city,uf||a.state,a.postcode].filter(Boolean),display=[title,...parts].filter((v,i,arr)=>v&&arr.findIndex(y=>normPlace(y)===normPlace(v))===i).join(', ');return{title,subtitle:parts.join(', '),display_name:display||x.display_name,address:roadLine,lat:+x.lat,lon:+x.lon,city,state:a.state||'',uf,cep:a.postcode||'',kind:x.type||x.class||''}}).filter(x=>Number.isFinite(x.lat)&&Number.isFinite(x.lon))};
 const genericFull=['supermercado','mercado','hospital','farmacia','escola','padaria','restaurante','hotel','igreja','banco','posto de combustivel','shopping','upa'];const nqPrefix=normPlace(q);const searchQ=(['r','ru'].includes(nqPrefix)?'Rua':null)||(nqPrefix.length>=2&&genericFull.find(g=>g.startsWith(nqPrefix)&&g!==nqPrefix))||q; // 1.5 instantaneo desde primeiras letras: su/sup->supermercado, r/ru->Rua, farma->farmacia
 const localQuery=curCity?(searchQ+', '+curCity+(curState?', '+curState:'')):searchQ;
 const shortQuery=normPlace(q).length<=3;const jobs=hasGps?[photonSearch(searchQ,'bbox'),photonSearch(localQuery,'bias'),nominatimSearch(localQuery,true),photonSearch(searchQ,'nationwide'),...(shortQuery?[]:[nominatimSearch(searchQ,false)])]:[photonSearch(searchQ,'nationwide'),nominatimSearch(searchQ,false)]; // Nominatim tambem nas consultas curtas; tudo em paralelo
 // Responde em ~1,2s com o que ja chegou, sem esperar Photon travado.
 const settled=await new Promise(resolve=>{const out=new Array(jobs.length);let pending=jobs.length,done=false;const finish=()=>{if(!done){done=true;resolve(out.map(x=>x||{status:'rejected',reason:new Error('prazo autocomplete')}))}};const timer=setTimeout(finish,1200);jobs.forEach((job,i)=>Promise.resolve(job).then(v=>{out[i]={status:'fulfilled',value:v}},e=>{out[i]={status:'rejected',reason:e}}).finally(()=>{if(--pending<=0){clearTimeout(timer);finish()}}))});
 const localCount=hasGps?3:0;
 const localRaw=hasGps?settled.slice(0,localCount).filter(x=>x.status==='fulfilled').flatMap(x=>x.value):[];
 const nationwideRaw=hasGps?settled.slice(localCount).filter(x=>x.status==='fulfilled').flatMap(x=>x.value):settled.filter(x=>x.status==='fulfilled').flatMap(x=>x.value);
 const dedupe=arr=>{const seen=new Set();return arr.filter(x=>{const k=normPlace(x.display_name)+'|'+x.lat.toFixed(4)+'|'+x.lon.toFixed(4);if(seen.has(k))return false;seen.add(k);return true})};
 const nq=normPlace(q),tokens=nq.split(' ').filter(Boolean),qCep=nq.replace(/\D/g,'');
 const nqCore=nq.replace(/ (sc|pr|rs|sp|rj|mg|ba|go|mt|ms|to|pa|am|ac|ro|rr|ap|ma|pi|ce|rn|pb|pe|al|se|es|df)$/,'').replace(/ (santa catarina|parana|rio grande do sul|sao paulo|rio de janeiro|minas gerais|bahia|goias|mato grosso|mato grosso do sul|tocantins|para|amazonas|acre|rondonia|roraima|amapa|maranhao|piaui|ceara|rio grande do norte|paraiba|pernambuco|alagoas|sergipe|espirito santo|distrito federal)$/,'');const explicitCityItem=x=>{const city=normPlace(x.city);if(!city||city===normPlace(curCity))return false;if(nqCore===city)return true;if(!nqCore.endsWith(' '+city))return false;const before=nqCore.slice(0,nqCore.length-city.length).trim();return !/(^| )(rua|avenida|av|rodovia|estrada|travessa|alameda)$/.test(before)};
 const relevant=x=>{const stop=new Set(['rua','avenida','av','rodovia','estrada','travessa','alameda','de','do','da','dos','das','e',...normPlace(curCity).split(' '),...normPlace(curState).split(' '),...normPlace(x.city).split(' ')]);const sig=tokens.filter(t=>t&&!stop.has(t)&&!/^\d{5,}$/.test(t));if(!sig.length)return true;const hay=normPlace((x.title||'')+' '+(x.display_name||''));const hayTokens=hay.split(' ');const hits=sig.filter(t=>hayTokens.some(h=>h.startsWith(t))).length; // prefixo desde 1 letra: s/su/sup, r/ru atualizam simultaneamente
 if(hits>=Math.ceil(sig.length/2))return true;const initials=normPlace(x.title||'').split(' ').filter(t=>!['de','do','da','dos','das','e'].includes(t)).map(t=>t[0]).join('');return sig.length===1&&initials.startsWith(sig[0])}; // UPA=Unidade Pronto Atendimento; texto generico nao vira centro da cidade
 const explicitItems=dedupe([...nationwideRaw,...localRaw]).filter(x=>relevant(x)&&(explicitCityItem(x)||(qCep.length>=5&&String(x.cep||'').replace(/\D/g,'').startsWith(qCep.slice(0,5)))));
 let explicitMunicipality='';
 if(!explicitItems.length&&hasGps&&curCity){const uf=ufFromState((current&&current.uf)||curState);if(uf){try{const municipios=await Promise.race([ibgeMunicipios(uf),new Promise(r=>setTimeout(()=>r([]),300))]);explicitMunicipality=(municipios||[]).map(x=>x.nome).find(name=>{const city=normPlace(name);if(!city||city===normPlace(curCity)||!nqCore.endsWith(' '+city))return false;const before=nqCore.slice(0,nqCore.length-city.length).trim();return !/(^| )(rua|avenida|av|rodovia|estrada|travessa|alameda)$/.test(before)})||''}catch(e){}}}
 if(explicitItems.length){const sameState=explicitItems.filter(x=>curState&&normPlace(x.state)===normPlace(curState));const head=sameState.length?sameState:explicitItems;list=dedupe([...head,...localRaw,...nationwideRaw]).filter(relevant)} /* explicitada primeiro, resto abaixo */
 else if(explicitMunicipality)list=dedupe(nationwideRaw).filter(x=>normPlace(x.city)===normPlace(explicitMunicipality)); // cidade explicitada sem aquela rua: nao volta p/ rua local
 else if(hasGps){
  // Cidade do GPS / ate 25 km primeiro; outras cidades abaixo com
  // cidade/UF (modelo antigo: Bonno local, depois outros Bonno).
  // Quem manda no preco e o primeiro (local): texto livre nunca pula
  // para longe havendo local (trava anti-absurdo em resolveDestCoords).
  const tier=x=>{const dist=haversine(lat,lon,x.lat,x.lon);if(curCity&&normPlace(x.city)===normPlace(curCity))return 0;return dist<=25?0:1};
  list=dedupe([...localRaw,...nationwideRaw]).filter(relevant).sort((a,b)=>tier(a)-tier(b));
 }else list=dedupe(nationwideRaw).filter(relevant);
 {const score=x=>{const title=normPlace(x.title),display=normPlace(x.display_name),city=normPlace(x.city),state=normPlace(x.state),cep=String(x.cep||'').replace(/\D/g,''),qCep2=nq.replace(/\D/g,'');let v=0;if(title===nq)v+=160;else if(title.startsWith(nq))v+=100;else if(title.includes(nq))v+=70;if(display===nq)v+=180;else if(display.includes(nq))v+=60;if(city&&city===nq)v+=120;if(tokens.length&&tokens.every(t=>display.includes(t)))v+=90;v+=tokens.filter(t=>display.includes(t)).length*18;const nums=tokens.filter(t=>/^\d+$/.test(t));if(nums.length&&nums.every(t=>display.split(' ').includes(t)))v+=80;if(qCep2.length>=5&&cep.startsWith(qCep2.slice(0,5)))v+=100;if(state&&tokens.some(t=>t===state))v+=40;if(/city|town|village|municipality/.test(String(x.kind||''))&&city===nq)v+=60;if(hasGps)v-=Math.min(220,Math.log10(haversine(lat,lon,x.lat,x.lon)+1)*80);return v};
  const tierOf=x=>{if(!hasGps)return 0;if(explicitItems.some(y=>y===x))return 0;const dist=haversine(lat,lon,x.lat,x.lon);if(curCity&&normPlace(x.city)===normPlace(curCity))return explicitItems.length?1:0;return dist<=25?(explicitItems.length?1:0):2};list.sort((a,b)=>tierOf(a)-tierOf(b)||score(b)-score(a)||(hasGps?haversine(lat,lon,a.lat,a.lon)-haversine(lat,lon,b.lat,b.lon):0)); /* local primeiro sempre, outras abaixo */{const seenDisplay=new Set();list=list.filter(x=>{const k=normPlace(x.display_name);if(seenDisplay.has(k))return false;seenDisplay.add(k);return true})}list=list.slice(0,8)}
 GEOCODE_CACHE.set(key,{t:Date.now(),list,source});while(GEOCODE_CACHE.size>300)GEOCODE_CACHE.delete(GEOCODE_CACHE.keys().next().value);
 return list;
}

// v54: destino digitado livre — geocodifica se der; sem coordenada, a chamada
// segue só com o texto (motorista vê o destino, preço final pelo taxímetro).
function destinationLabelParts(parts){
 const out=[];
 for(const raw of parts||[]){
  const part=cleanText(raw,240);if(!part)continue;
  const np=normPlace(part);
  if(out.some(x=>{const nx=normPlace(x);return nx===np||nx.includes(np)}))continue;
  for(let i=out.length-1;i>=0;i--)if(np.includes(normPlace(out[i])))out.splice(i,1);
  out.push(part);
 }
 return cleanText(out.join(', '),240);
}
function isGenericDestinationLabel(label,city){
 const n=normPlace(label);if(!n)return true;
 const cityN=normPlace(city||'');
 if(cityN&&n===cityN)return true;
 // "São Miguel do Oeste, 89900-000, Brasil" / cidade + UF/CEP/país: genérico.
 const rest=n.replace(/\b(brasil|brazil)\b/g,' ').replace(/\b\d{5} \d{3}\b/g,' ').replace(/\b\d{8}\b/g,' ')
  .replace(/\b(ac|al|ap|am|ba|ce|df|es|go|ma|mt|ms|mg|pa|pb|pr|pe|pi|rj|rn|rs|ro|rr|sc|sp|se|to)\b/g,' ')
  .replace(/\s+/g,' ').trim();
 return !!cityN&&rest===cityN;
}
function destinationSpecificity(label,city){
 const text=cleanText(label,240),n=normPlace(text);if(!n)return -100;
 let score=Math.min(80,n.length);
 if(isGenericDestinationLabel(text,city))score-=160;
 if(/\b(rua|avenida|av|rodovia|estrada|travessa|alameda|praca|bairro|centro|hospital|mercado|supermercado|escola|hotel|restaurante|farmacia|posto|shopping|upa|rodoviaria|aeroporto)\b/.test(n))score+=45;
 if(/,\s*\d{1,6}\b/.test(text))score+=25;
 score+=(text.match(/,/g)||[]).length*8;
 return score;
}
function canonicalDestinationLabel(b,dc){
 b=b||{};dc=dc||{};
 const city=cleanText(b.dest_city||dc.city||'',80);
 const composed=destinationLabelParts([b.dest_title,b.dest_address,b.dest_subtitle||(isGenericDestinationLabel(b.dest,city)?b.dest:'')]);
 const candidates=[b.dest_display_name,composed,b.dest,dc.display_name].map(x=>cleanText(x,240)).filter(Boolean);
 if(!candidates.length)return 'Destino';
 // Nome escolhido nunca é trocado por cidade/CEP/centroide genérico.
 // Texto curto digitado ("Bonno") é completado pelo display real que o contém.
 let best=candidates[0],bestScore=destinationSpecificity(best,city);
 for(const candidate of candidates.slice(1)){
  let score=destinationSpecificity(candidate,city);
  const typed=normPlace(b.dest||'');
  if(typed&&normPlace(candidate).includes(typed))score+=35;
  if(score>bestScore){best=candidate;bestScore=score}
 }
 const title=cleanText(b.dest_title,120),address=cleanText(b.dest_address,160);
 if(title&&!normPlace(best).includes(normPlace(title)))best=destinationLabelParts([title,address,best]);
 else if(address&&!normPlace(best).includes(normPlace(address))&&!/,\s*\d{1,6}\b/.test(best))best=destinationLabelParts([best.split(',')[0],address,...best.split(',').slice(1)]);
 return best;
}
async function resolveDestination(b){
 const dc=await resolveDestCoords(b);
 let label=canonicalDestinationLabel(b,dc);
 const title=cleanText(b&&b.dest_title,120),kind=String((b&&b.dest_kind)||dc.kind||'').toLowerCase();
 const specificIntent=!!title||/poi|amenity|shop|tourism|leisure|office|healthcare|address|street|road|residential|highway|restaurant|hospital|school|hotel|supermarket/.test(kind);
 // Reverse só completa rua/bairro de local já escolhido; nunca apaga o nome
 // escolhido nem transforma destino só-cidade em estabelecimento próximo.
 if(specificIntent&&dc.lat!==null&&dc.lng!==null&&isGenericDestinationLabel(label,b&&b.dest_city||dc.city)){
  try{
   const rev=await Promise.race([geocodeReversePickup(dc.lat,dc.lng),new Promise(r=>setTimeout(()=>r(null),900))]);
   if(rev&&rev.origin_label&&!isGenericDestinationLabel(rev.origin_label,rev.city))label=destinationLabelParts([title,rev.origin_label]);
  }catch(e){}
 }
 return{...dc,display_name:label,dest_label:label};
}
async function resolveDestCoords(b){
 const selectedLabel=canonicalDestinationLabel(b,{});
 if(validGps(b.dlat,b.dlng))return{lat:+b.dlat,lng:+b.dlng,source:'lista',display_name:selectedLabel,city:cleanText(b.dest_city,80),kind:cleanText(b.dest_kind,60)};
 const dest=cleanText(b.dest,240);
 if(dest){try{const list=await geocodeSuggest(dest,+b.olat,+b.olng,{city:b.origin_city||'',state:b.origin_state||'',uf:b.origin_uf||''});const x=(list||[])[0];if(x&&validGps(x.lat,x.lon)){
  const dist=validGps(b.olat,b.olng)?haversine(+b.olat,+b.olng,+x.lat,+x.lon):0;
  const nd=normPlace(dest),explicit=(x.city&&nd.includes(normPlace(x.city)))||(x.state&&nd.includes(normPlace(x.state)))||(x.cep&&nd.replace(/\D/g,'').length>=5&&String(x.cep).replace(/\D/g,'').startsWith(nd.replace(/\D/g,'').slice(0,5)));
  if(dist>40&&!explicit)return{lat:null,lng:null,source:'texto_sem_coordenada_distante',display_name:dest};
  // Centroide de cidade/CEP só vale se foi isso que o passageiro digitou.
  const genericKind=/^(city|town|village|municipality|place|locality|postcode|region|state|country)$/i.test(String(x.kind||''));
  const typedCityOnly=!!x.city&&(nd===normPlace(x.city)||nd===normPlace(x.title||'')||(nd.replace(/\D/g,'').length>=5&&x.cep&&String(x.cep).replace(/\D/g,'').startsWith(nd.replace(/\D/g,'').slice(0,5))));
  if(genericKind&&!typedCityOnly)return{lat:null,lng:null,source:'texto_sem_coordenada_generica',display_name:dest,city:x.city||'',kind:x.kind||''};
  return{lat:+x.lat,lng:+x.lon,source:'geocode_texto',display_name:canonicalDestinationLabel({...b,dest_city:b.dest_city||x.city},x),city:x.city||'',kind:x.kind||''}}}catch(e){}}
 return{lat:null,lng:null,source:'texto_sem_coordenada',display_name:selectedLabel||dest};
}
// Cidade de um ponto (origem GPS): decide se o destino é outra cidade e
// libera a opção Up Viagem na tela de chamada. Cache por coordenada arredondada.
const REVERSE_CACHE=new Map();
const PICKUP_CACHE=new Map();
/* 1.5 embarque exato (Cleilton 02/01/2027): onde a pessoa pede o carro é o
   ponto de embarque. As coordenadas GPS gravadas NUNCA mudam; o reverse só
   dá o NOME do ponto: estabelecimento/POI confiável bem perto primeiro
   (nome + rua/número/cidade), senão a rua. Nunca mover o pino para a rua
   nem para o centroide do estabelecimento. */
function pickupLabelParts(name,street,number,district,city,uf){
 const streetLine=[street,number].filter(Boolean).join(', ');
 const parts=[name,streetLine,district,city,uf].filter(Boolean);
 return parts.filter((v,i,a)=>a.findIndex(x=>normPlace(x)===normPlace(v))===i).join(', ');
}
async function geocodeReversePickup(lat,lon){
 const key=lat.toFixed(5)+','+lon.toFixed(5),hit=PICKUP_CACHE.get(key);
 if(hit&&Date.now()-hit.t<GEOCODE_TTL)return hit.pickup;
 const candidates=[];let streetFallback=null,cityInfo={city:'',state:'',cep:''};
 const nominatimJob=(async()=>{
  const params=new URLSearchParams({lat,lon,format:'jsonv2',zoom:'18',addressdetails:'1',namedetails:'1','accept-language':'pt-BR'});
  const j=await fetchJsonTimeout(GEOCODE_REVERSE+'?'+params,1800),a=(j&&j.address)||{};
  const city=a.city||a.town||a.municipality||a.village||'',state=a.state||'',uf=ufFromState(state);
  cityInfo={city,state,cep:a.postcode||''};
  const street=a.road||a.pedestrian||a.footway||a.path||'',number=a.house_number||'';
  if(street)streetFallback={label:pickupLabelParts('',street,number,a.suburb||a.neighbourhood||'',city,uf),source:'rua'};
  const poiName=(j&&j.namedetails&&j.namedetails.name)||a.amenity||a.shop||a.tourism||a.leisure||a.office||a.healthcare||a.building||j.name||'';
  const cls=String((j&&j.class)||''),typ=String((j&&j.type)||'');
  const dist=(j&&Number.isFinite(+j.lat)&&Number.isFinite(+j.lon))?haversine(lat,lon,+j.lat,+j.lon)*1000:null;
  if(poiName&&normPlace(poiName)!==normPlace(street)&&normPlace(poiName)!==normPlace(city)&&!['highway','place','boundary','waterway','natural'].includes(cls)&&(dist===null||dist<=150))
   candidates.push({dist:dist===null?999:dist,label:pickupLabelParts(poiName,street,number,a.suburb||a.neighbourhood||'',city,uf),source:'estabelecimento'});
 })();
 const photonReverseUrl=GEOCODE_PHOTON.replace(/api\/?$/,'reverse');
 const photonJob=(async()=>{
  const params=new URLSearchParams({lat,lon,limit:'5',lang:'default'});
  const j=await fetchJsonTimeout(photonReverseUrl+'?'+params,1800);
  for(const f of (j.features||[])){
   const p=f.properties||{},c=(f.geometry&&f.geometry.coordinates)||[];
   if(p.countrycode&&String(p.countrycode).toUpperCase()!=='BR')continue;
   const dist=(Number.isFinite(+c[1])&&Number.isFinite(+c[0]))?haversine(lat,lon,+c[1],+c[0])*1000:null;
   const city=p.city||'',uf=ufFromState(p.state);
   if(!cityInfo.city&&city)cityInfo={city,state:p.state||'',cep:p.postcode||''};
   if(!streetFallback&&p.street)streetFallback={label:pickupLabelParts('',p.street,p.housenumber||'',p.district||'',city,uf),source:'rua'};
   const poiKeys=['amenity','shop','tourism','leisure','office','healthcare','craft','historic','public_transport','railway','aeroway','building'];
   if(p.name&&poiKeys.includes(String(p.osm_key||''))&&normPlace(p.name)!==normPlace(p.street||'')&&(dist===null||dist<=150))
    candidates.push({dist:dist===null?999:dist,label:pickupLabelParts(p.name,p.street||'',p.housenumber||'',p.district||'',city,uf),source:'estabelecimento'});
  }
 })();
 await Promise.allSettled([nominatimJob,photonJob]);
 candidates.sort((a,b)=>a.dist-b.dist);
 const best=candidates[0]||streetFallback;
 const pickup={...cityInfo,origin_label:best?best.label:'',pickup_source:best?best.source:'gps',pickup_lat:lat,pickup_lng:lon};
 PICKUP_CACHE.set(key,{t:Date.now(),pickup});while(PICKUP_CACHE.size>300)PICKUP_CACHE.delete(PICKUP_CACHE.keys().next().value);
 return pickup;
}
async function resolvePickupOrigin(origin,lat,lon){
 const text=cleanText(origin,240);
 if(text&&!/^(minha localiza[cç][aã]o gps|origem gps|localiza[cç][aã]o atual)$/i.test(text))return text;
 try{const rev=await geocodeReversePickup(+lat,+lon);if(rev.origin_label)return rev.origin_label}catch(e){}
 return text||'Minha localização GPS';
}
async function geocodeReverseCity(lat,lon){
 const key=lat.toFixed(3)+','+lon.toFixed(3),hit=REVERSE_CACHE.get(key);
 if(hit&&Date.now()-hit.t<GEOCODE_TTL)return hit.city;
 let city={city:'',state:'',cep:''};
 try{const rev=await geocodeReversePickup(lat,lon);city={city:rev.city||'',state:rev.state||'',cep:rev.cep||''}}catch(e){}
 REVERSE_CACHE.set(key,{t:Date.now(),city});while(REVERSE_CACHE.size>300)REVERSE_CACHE.delete(REVERSE_CACHE.keys().next().value);
 return city;
}

// Mapbox GL JS: token público do navegador,
const staticCache=new Map(); const server=http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://x');const p=u.pathname;
 if(['POST','PUT','PATCH','DELETE'].includes(req.method))res.on('finish',()=>{if(res.statusCode<400)scheduleDbBackup(['/api/location','/api/driver/availability'].includes(p)?15000:800)});
 try{
  if(p==='/api/health'){const ps=persistenceStatus();return send(res,ps.alert?503:200,{ok:!ps.alert,status:ps.status,app:'Up Top Brasil',version:APP_VERSION,time:now(),...serverTime(),db_time:(()=>{try{return db.prepare("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now') AS t").get().t}catch(e){return null}})(),alert:ps.alert,persistence:ps,capacidade:{cadastros_preparados:1000000,nota:'v80: índices+paginação+snapshot comprimido preparam o banco para 1 milhão de cadastros; plano gratuito (Render/Neon) comporta dezenas de usuários simultâneos, não milhares — escala de uso exige plano pago quando crescer',plano:'gratuito'}})}
  if(await serviceGate(req,res,p,u))return;
  if(req.method==='POST'){
   const RL={'/api/passenger/register':30,'/api/passenger/login':60,'/api/passenger/restore':30,'/api/driver/register':30,'/api/driver/login':60,'/api/food/restaurants/register':30,'/api/food/restaurants/login':60,'/api/gestao/setup':10,'/api/gestao/login':60,'/api/partners/register':30,'/api/partner/accept':30,'/api/partner/login':60,'/api/gestao/managers/accept':30,'/api/password/forgot':20,'/api/password/reset':30};
   if(RL[p]){const rb=await body(req);const ident=rb.invite_code?hash(rb.invite_code).slice(0,24):(loginIdentifier(rb)||rb.cpf||rb.phone||rb.email||rb.login||'');
    if(rateLimited(req,p,ident,RL[p],10*60*1000))return send429(res)}
  }
  const signupFeePay=p.match(/^\/api\/driver\/signup-fee\/payment\/([A-Za-z0-9_-]+)(\/paid)?$/);
  if(signupFeePay&&(req.method==='GET'||req.method==='POST')){
   let d=db.prepare('SELECT * FROM drivers WHERE signup_fee_token=?').get(signupFeePay[1]);
   if(!d)return send(res,404,{error:'Link de pagamento não encontrado.'});
   if(req.method==='POST'&&signupFeePay[2]){
    if(driverSignupFeePending(d))db.prepare("UPDATE drivers SET signup_fee_status='pago',signup_fee_paid_at=?,signup_fee_paid_by='motorista' WHERE id=?").run(now(),d.id);
    d=db.prepare('SELECT * FROM drivers WHERE id=?').get(d.id);
    return idemSend(req,res,'driver:'+d.id+':signup-fee-paid',await body(req),200,{ok:true,signup_fee:await pubDriverSignupFee(d),note:'Taxa de cadastro registrada como paga. A central pode conferir/reabrir se o Pix não cair.'});
   }
   if(req.method==='GET')return send(res,200,{...serverTime(),driver:{name:d.name,matricula:d.matricula},signup_fee:await pubDriverSignupFee(d)});
  }
  if(p==='/api/fares'){const fa=gestaoActor(session(req));if(!fa||fa.type!=='admin_geral')return send(res,403,{error:'Tabelas só na Gestão do administrador central.'});return send(res,200,{...serverTime(),fares:getSet('fares'),food_fees:foodFees(),food_min_order:FOOD_MIN_ORDER,food_split:getSet('food_split')})}
  
  if(req.method==='GET'&&p==='/api/maps/mapbox-config'){
    const ms=session(req);if(!ms||!['passenger','driver','restaurant','gestao'].includes(ms.role))return send(res,403,{error:'Mapa só na área do passageiro, motorista, lojista ou Gestão.'});
    const c=mapboxConfig();
    return send(res,200,{ok:true,configured:c.configured,enabled:c.enabled,provider:c.enabled?'mapbox':'atual',search_provider:c.enabled?'mapbox-search-box':'photon-nominatim',search_language:'pt',search_country:'BR',map_modes:['mapa','3d'],access_token:c.enabled?c.access_token:null,style_url:c.enabled?(c.style_url||null):null,fallback:'OpenStreetMap/MapLibre + Photon/Nominatim'});
  }
  if(req.method==='GET'&&p==='/api/public/config')return send(res,200,publicConfig());
  if(req.method==='GET'&&p==='/api/public/driver-registration')return send(res,200,{ok:true,...driverRegistrationConfig()});
  if(req.method==='GET'&&p==='/api/public/availability'){const cat=u.searchParams.get('category')||undefined;const target=await resolveCitySearch(u.searchParams.get('q')||u.searchParams.get('search'),u.searchParams.get('city'),u.searchParams.get('uf')||u.searchParams.get('state'),u.searchParams.get('city_code'));
   if(!target)return send(res,400,{error:'Busque por cidade/estado, por exemplo: São Miguel do Oeste/SC ou Santa Catarina.'});
   return send(res,200,publicCityAvailability(target,cat))}
  if(req.method==='GET'&&p==='/api/public/cities'){const target=parseCitySearch(u.searchParams.get('q')||'',u.searchParams.get('city'),u.searchParams.get('uf')||u.searchParams.get('state'));
   if(!target||!target.uf)return send(res,200,{cities:[],note:'Digite cidade/UF, por exemplo: Chapecó/SC.'});
   const list=await ibgeMunicipios(target.uf);const q=normPlace(target.city||'');
   const counts={};for(const d of availableDrivers(null,null,undefined,undefined,{uf:target.uf})){const dc=driverCity(d);if(dc&&dc.city)counts[normPlace(dc.city)]=(counts[normPlace(dc.city)]||0)+1}
   const cities=(list||[]).filter(x=>!q||normPlace(x.nome).includes(q)).slice(0,20).map(x=>({city:x.nome,uf:target.uf,state:UF_NAMES[target.uf]||target.uf,city_code:String(x.id),available_count:counts[normPlace(x.nome)]||0,acesso_liberado:true,cadastro_passageiro_motorista_liberado:true,limite_populacao:null,aprovacao_cidade_necessaria:false}));
   return send(res,200,{uf:target.uf,state:UF_NAMES[target.uf]||target.uf,cities,registration_campaign:registrationCampaignConfig(),fonte:list?'IBGE':'indisponível agora'})}
  if(req.method==='GET'&&(p==='/api/public/trusted-driver'||p.startsWith('/api/public/trusted-driver/'))){const code=p.startsWith('/api/public/trusted-driver/')?decodeURIComponent(p.slice('/api/public/trusted-driver/'.length)):(u.searchParams.get('code')||u.searchParams.get('codigo')||'');const td=trustedDriverByCode(code);if(!td)return send(res,404,{error:'Link de motorista de confiança não encontrado. Confira o link ou peça um novo ao motorista.'});return send(res,200,{ok:true,...serverTime(),trusted_driver:publicTrustedDriver(td),max_km:TRUSTED_DRIVER_MAX_KM,fallback:'Se o motorista de confiança estiver a mais de 15 km, offline, ocupado, recusar ou não aceitar no tempo, a chamada cai automaticamente no motorista livre mais próximo pelo radar normal recomeçando do 2 km (0-15s até 2 km, 15-30s até 5 km, 30s-2min até 15 km no máximo), não na central.'})}
  if(req.method==='GET'&&p==='/api/partners'){const rows=db.prepare("SELECT * FROM partners WHERE status='ativo' ORDER BY brand_name").all();return send(res,200,{partners:rows.map(x=>({id:x.id,brand_name:x.brand_name,logo:x.logo||null,city:x.city,uf:x.uf}))})}
  if(req.method==='POST'&&p==='/api/partners/register'){const b=await body(req);const brand=cleanText(b.brand_name,120),owner=cleanText(b.owner_name,120),login=String(b.login||'').trim().replace(/[^A-Za-z0-9._@-]/g,'').slice(0,80),cityName=cleanPlace(b.city,80),uf=String(b.uf||'').toUpperCase();if(!brand||!owner||login.length<3||!cityName||!UFS.includes(uf))return send(res,400,{error:'Informe aplicativo/marca, dono, login, cidade e UF para integrar.'});const logo=b.logo||null;if(!validLogo(logo))return send(res,400,{error:'Logo inválida: envie imagem jpeg/png/webp ou URL https válida.'});if(db.prepare('SELECT id FROM city_managers WHERE login=?').get(login)||db.prepare("SELECT id FROM partners WHERE login=? AND status IN ('pendente','ativo')").get(login))return send(res,409,{error:'Login já usado ou aguardando aprovação.'});let city=db.prepare('SELECT * FROM cities WHERE name_key=? AND uf=?').get(normPlace(cityName),uf);const pop=Math.max(0,Math.floor(+b.population||0));if(!city){const info=db.prepare('INSERT INTO cities(name,name_key,uf,population,is_capital,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(cityName,normPlace(cityName),uf,pop,isCapitalCity(cityName,uf)?1:0,now(),now());city=db.prepare('SELECT * FROM cities WHERE id=?').get(info.lastInsertRowid)}const info=db.prepare('INSERT INTO partners(brand_name,owner_name,logo,city_id,city,uf,phone,email,login,population,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(brand,owner,logo,city.id,city.name,city.uf,normPhone(b.phone)||null,normEmail(b.email)||null,login,pop||null,'pendente',now(),now());const partner=db.prepare('SELECT * FROM partners WHERE id=?').get(info.lastInsertRowid);return send(res,201,{ok:true,partner:pubPartner(partner),status:'pendente',note:'Cadastro recebido e pendente de aprovação da Gestão. Depois de aprovado, você recebe convite para criar a senha e a chave de integração do seu aplicativo.'})}
  if(req.method==='POST'&&p==='/api/partner/accept'){const b=await body(req);const code=String(b.invite_code||'').trim();if(!code)return send(res,400,{error:'Informe o código de convite do Parceiro Up Top.'});if(String(b.password||'').length<8)return send(res,400,{error:'Crie uma senha com mínimo 8 caracteres.'});const partner=db.prepare('SELECT * FROM partners WHERE invite_hash=?').get(hash(code));if(!partner||partner.status==='revogado')return send(res,404,{error:'Convite inválido ou revogado.'});if(partner.invite_expires_at&&new Date(partner.invite_expires_at)<new Date())return send(res,410,{error:'Convite vencido. Peça um novo convite à Up Top.'});const mgr=db.prepare('SELECT * FROM city_managers WHERE id=?').get(partner.manager_id);if(!mgr)return send(res,404,{error:'Gestor/Cidade do parceiro não encontrado.'});db.prepare('UPDATE city_managers SET pass_hash=?,status=?,revoked_at=NULL WHERE id=?').run(hash(b.password),'ativo',mgr.id);db.prepare("UPDATE partners SET status='ativo',invite_hash=NULL,invite_expires_at=NULL,updated_at=? WHERE id=?").run(now(),partner.id);const actor=gestaoActor({role:'city_manager',uid:mgr.id});return send(res,200,{ok:true,token:makeSession('city_manager',mgr.id,b.device_id),actor:actorPayload(actor),partner:pubPartner(db.prepare('SELECT * FROM partners WHERE id=?').get(partner.id)),note:'Parceiro Up Top ativado. Você mantém sua marca/logo e entra como Gestor/Cidade.'})}
  if(req.method==='GET'&&p==='/api/food/restaurants'){const sess=session(req);if(!sess||sess.role!=='passenger')return send(res,403,{error:'Só passageiro/cliente entra nesta área. Motorista, lojista, gestão e parceiro usam só a própria área.'});const type=u.searchParams.get('type');const area=u.searchParams.get('area');const areas={restaurantes:['restaurante'],conveniencias:['conveniencia'],farmacias:['farmacia'],mercados:['mercado'],lojas:['loja','outro_comercio'],delivery:['conveniencia','farmacia','mercado','loja','outro_comercio'],food:['restaurante']};const types=areas[area]||(['restaurante','conveniencia','farmacia','mercado','loja','outro_comercio'].includes(type)?[type]:null);let rows=types?db.prepare("SELECT * FROM food_restaurants WHERE status='aprovado' AND COALESCE(business_type,'restaurante') IN ("+types.map(()=>'?').join(',')+") ORDER BY id").all(...types):db.prepare("SELECT * FROM food_restaurants WHERE status='aprovado' ORDER BY id").all();
    rows=rows.filter(r=>serviceAllowed(['loja','outro_comercio'].includes(r.business_type)?'shopping':(r.business_type&&r.business_type!=='restaurante'?'delivery':'food'),[{city:r.city,uf:r.uf}]));
    return send(res,200,{restaurants:rows.map(r=>pubRestaurant(r,sess))})}
  if(req.method==='POST'&&p==='/api/food/restaurants/register'){const b=await body(req);const phone=normPhone(b.phone),email=normEmail(b.email);if(!b.name||(!phone&&!email)||String(b.password||'').length<8)return send(res,400,{error:'Primeiro acesso: nome, celular ou e-mail e senha mínimo 8 caracteres.'});if(email&&!validEmail(email))return send(res,400,{error:'E-mail inválido.'});if(emailTaken('food_restaurants',email))return send(res,409,{error:'E-mail já cadastrado. Entre com celular ou e-mail + senha.'});if(phone&&db.prepare('SELECT id FROM food_restaurants WHERE phone=?').get(phone))return send(res,409,{error:'Celular já cadastrado. Entre com celular ou e-mail + senha.'});if(b.pix_key&&!validPixKey(b.pix_key))return send(res,400,{error:'Chave Pix inválida.'});
    const info=db.prepare('INSERT INTO food_restaurants(matricula,name,business_type,city,uf,address,lat,lng,phone,email,pass_hash,pix_key,pix_bank,pix_name,created_at,owner_name,document,neighborhood,service_area,opening_hours) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(nextMatricula('',phone),cleanText(b.name,120),['restaurante','conveniencia','farmacia','mercado','loja','outro_comercio'].includes(b.business_type)?b.business_type:'restaurante',cleanPlace(b.city,80),String(b.uf||'').toUpperCase().slice(0,2)||null,cleanText(b.address,240),Number.isFinite(+b.lat)&&b.lat!==null&&b.lat!==''?+b.lat:null,Number.isFinite(+b.lng)&&b.lng!==null&&b.lng!==''?+b.lng:null,phone||null,email||null,hash(b.password),b.pix_key||null,b.pix_bank||null,b.pix_name||b.name,now(),String(b.owner_name||'').slice(0,160)||null,String(b.document||'').replace(/[^0-9A-Za-z.-]/g,'').slice(0,32)||null,String(b.neighborhood||'').slice(0,120)||null,String(b.service_area||'').slice(0,240)||null,String(b.opening_hours||'').slice(0,160)||null);
    const r=db.prepare('SELECT * FROM food_restaurants WHERE id=?').get(info.lastInsertRowid);return send(res,201,{token:makeSession('restaurant',r.id,b.device_id),restaurant:pubRestaurant(r,{role:'restaurant',uid:r.id}),note:({restaurante:'Restaurante',conveniencia:'Conveniência',farmacia:'Farmácia',mercado:'Mercado',loja:'Loja',outro_comercio:'Outro comércio'}[r.business_type]||'Restaurante')+' aguarda aprovação da Gestão.'})}
  if(req.method==='POST'&&p==='/api/food/restaurants/login'){const b=await body(req);const r=findByLoginId('food_restaurants',loginIdentifier(b)||b.matricula);if(!r||hash(b.password||'')!==r.pass_hash)return send(res,401,{error:'Celular/e-mail ou senha inválidos.'});return send(res,200,{token:makeSession('restaurant',r.id,b.device_id),restaurant:pubRestaurant(r,{role:'restaurant',uid:r.id})})}

  if(req.method==='GET'&&p==='/api/shopping/search'){const sess=session(req);if(!sess||sess.role!=='passenger')return send(res,403,{error:'Só passageiro/cliente entra nesta área. Motorista, lojista, gestão e parceiro usam só a própria área.'});
    const q=String(u.searchParams.get('q')||'').trim().slice(0,80),tokens=normCityName(q).split(' ').filter(Boolean);
    const lat=parseFloat(u.searchParams.get('lat')),lng=parseFloat(u.searchParams.get('lng'));
    const stores=db.prepare("SELECT * FROM food_restaurants WHERE status='aprovado' AND COALESCE(business_type,'restaurante') IN ('loja','outro_comercio') ORDER BY id").all().filter(r=>serviceAllowed('shopping',[{city:r.city,uf:r.uf}]));
    const products=[];
    for(const r of stores){const menu=db.prepare('SELECT id,name,description,price,photo FROM food_menu_items WHERE restaurant_id=? AND active=1 ORDER BY id').all(r.id);
      const drivers=(r.lat!=null&&r.lng!=null)?['entrega','moto','economico','executivo'].flatMap(c=>availableDrivers(+r.lat,+r.lng,c,'food',cityIdentity({city:r.city,uf:r.uf}))).filter((d,i,a)=>a.findIndex(x=>x.id===d.id)===i).sort((a,b)=>(a.distance_km??1e9)-(b.distance_km??1e9)):[];
      const deliveryAvailable=!!(r.lat!=null&&r.lng!=null&&drivers.length);
      for(const m of menu){const hay=normCityName([m.name,m.description,r.name,r.city,r.business_type].join(' '));
        if(tokens.length&&!tokens.every(t=>hay.includes(t)))continue;
        products.push({id:m.id,name:m.name,description:m.description||'',price:m.price,photo:m.photo||null,product_available:true,availability_label:'Produto disponível nesta loja',delivery_available:deliveryAvailable,delivery_label:deliveryAvailable?'Entrega disponível pelo Up Delivery':'Entrega: confirme no pedido — nenhum entregador livre perto da loja agora',deliverers_near_store:drivers.length,nearest_deliverer_km:drivers.length?drivers[0].distance_km:null,distance_km:(Number.isFinite(lat)&&Number.isFinite(lng)&&r.lat!=null&&r.lng!=null)?money(haversine(lat,lng,+r.lat,+r.lng)):null,store:{id:r.id,name:r.name,city:r.city,uf:r.uf||null,address:r.address||'',neighborhood:r.neighborhood||'',service_area:r.service_area||'',opening_hours:r.opening_hours||'',business_type:r.business_type,business_type_label:r.business_type==='loja'?'Loja':'Outro comércio',lat:r.lat??null,lng:r.lng??null,status:r.status}})}}
    products.sort((a,b)=>((a.distance_km??1e9)-(b.distance_km??1e9))||a.price-b.price);
    return send(res,200,{...serverTime(),query:q,products:products.slice(0,80),stores_with_results:[...new Set(products.map(x=>x.store.id))].length,note:products.length?'Produtos das lojas cadastradas no Up Shopping. O valor da entrega aparece só na confirmação do pedido, antes de pagar.':'Nenhuma loja cadastrada tem esse produto agora. Tente outra palavra, ex.: roupa, calçado, tênis, camiseta.'})}
  const parcelBody=b=>{const qty=Math.min(20,Math.max(1,Math.floor(+b.items_count||+b.quantity||1)));return{qty,pickup_address:String(b.pickup_address||'').trim().slice(0,240),pickup_city:String(b.pickup_city||'').trim().slice(0,80),pickup_uf:String(b.pickup_uf||'').trim().toUpperCase().slice(0,2),pickup_lat:+b.pickup_lat,pickup_lng:+b.pickup_lng,address:String(b.address||b.delivery_address||'').trim().slice(0,240),city:String(b.city||b.delivery_city||'').trim().slice(0,80),uf:String(b.uf||b.delivery_uf||'').trim().toUpperCase().slice(0,2),lat:+b.lat,lng:+b.lng,description:String(b.description||b.parcel_description||'Encomenda').trim().slice(0,160)||'Encomenda',recipient:String(b.recipient_name||'').trim().slice(0,100),category:['moto','economico','executivo'].includes(b.category)?b.category:'moto',payment:['pix','cartao','dinheiro'].includes(b.payment_method)?b.payment_method:'pix'}};
  const parcelValid=x=>x.pickup_address&&x.pickup_city&&x.address&&x.city&&[x.pickup_lat,x.pickup_lng,x.lat,x.lng].every(Number.isFinite)&&Math.abs(x.pickup_lat)<=90&&Math.abs(x.lat)<=90&&Math.abs(x.pickup_lng)<=180&&Math.abs(x.lng)<=180;
  if(req.method==='POST'&&p==='/api/delivery/parcel/estimate'){const sess=session(req);if(!sess||sess.role!=='passenger')return send(res,401,{error:'Entre ou faça o primeiro cadastro.'});const x=parcelBody(await body(req));
    if(!parcelValid(x))return send(res,400,{error:'Informe coleta e entrega completas: endereço, cidade e ponto no mapa/GPS dos dois locais.'});
    const d=await foodDeliveryQuote({lat:x.pickup_lat,lng:x.pickup_lng,city:x.pickup_city,uf:x.pickup_uf},x.category,x.lat,x.lng,x.qty,x.city,x.uf,x.address);
    return send(res,200,{...serverTime(),delivery:{km:d.km,fee:d.fee,total:d.fee,category:d.category,label:d.label,intermunicipal:d.intermunicipal},note:'Confira antes de pagar: este é o valor da entrega da encomenda pelas regras vigentes do Up Delivery, sem taxa nova.'})}
  if(req.method==='POST'&&p==='/api/delivery/parcel'){const sess=session(req);if(!sess||sess.role!=='passenger')return send(res,403,{error:'Só cliente logado chama entregador para encomenda.'});const rawB=await body(req);
    if(idemReplay(req,res,'passenger:'+sess.uid+':parcel-create',rawB))return;
    const x=parcelBody(rawB);
    if(!parcelValid(x))return send(res,400,{error:'Informe coleta e entrega completas: endereço, cidade e ponto no mapa/GPS dos dois locais.'});
    const d=await foodDeliveryQuote({lat:x.pickup_lat,lng:x.pickup_lng,city:x.pickup_city,uf:x.pickup_uf},x.category,x.lat,x.lng,x.qty,x.city,x.uf,x.address);
    const items=[{id:null,name:'Encomenda: '+x.description,price:0,qty:x.qty}];
    const info=db.prepare('INSERT INTO food_orders(passenger_id,restaurant_id,category,status,items,items_total,discount,delivery_fee,delivery_km,items_count,delivery_base,delivery_km_extra,delivery_items_extra,delivery_extra_item_pct,delivery_route_count,delivery_route_kms,delivery_route_fees,delivery_route_avg_km,delivery_route_source,total,payment_method,platform_share,restaurant_net,address,lat,lng,queue,created_at,order_kind,pickup_address,pickup_lat,pickup_lng,pickup_city,pickup_uf,delivery_city,delivery_uf,parcel_description,recipient_name,prep_minutes,ready_at,pickup_target_at,pickup_deadline_at,delivery_rejected_driver_ids) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(sess.uid,null,d.category,'fila_entrega_programada',JSON.stringify(items),0,0,d.fee,d.km,x.qty,d.base,d.km_extra,d.items_extra,d.extra_item_pct,d.route_count,JSON.stringify(d.route_kms),JSON.stringify(d.route_fees),d.route_avg_km,d.route_source,d.fee,x.payment,0,0,x.address,x.lat,x.lng,'[]',now(),'encomenda',x.pickup_address,x.pickup_lat,x.pickup_lng,x.pickup_city,x.pickup_uf||null,x.city,x.uf||null,x.description,x.recipient||null,0,now(),now(),new Date(Date.now()+FOOD_PICKUP_LIMIT_MIN*60000).toISOString(),'[]');
    let order=processFoodDeliveryQueue(db.prepare('SELECT * FROM food_orders WHERE id=?').get(info.lastInsertRowid),{force:true});
    return idemSend(req,res,'passenger:'+sess.uid+':parcel-create',rawB,201,{order:pubFoodOrder(order,sess),note:order.driver_id?'Entregador mais próximo chamado para coletar sua encomenda. Aceitando, o chat abre e vocês combinam a coleta.':'Encomenda registrada na fila Up Delivery: o entregador livre mais próximo será chamado automaticamente.'})}
  if(req.method==='POST'&&p==='/api/food/estimate'){const sess=session(req);if(!sess||sess.role!=='passenger')return send(res,401,{error:'Entre ou faça o primeiro cadastro.'});const b=await body(req);const rest=db.prepare("SELECT * FROM food_restaurants WHERE id=? AND status='aprovado'").get(+b.restaurant_id);if(!rest)return send(res,404,{error:'Loja/estabelecimento não aprovado/encontrado.'});if(!Number.isFinite(+b.lat)||!Number.isFinite(+b.lng)||b.lat===null||b.lng===null)return send(res,400,{error:'Ligue o GPS do cliente para calcular a distância da entrega.'});if(!Number.isFinite(+rest.lat)||!Number.isFinite(+rest.lng)||rest.lat===null||rest.lng===null)return send(res,409,{error:'Restaurante ainda não salvou endereço/GPS. Peça para o restaurante salvar a localização no Up Food.'});const d=await foodDeliveryQuote(rest,b.category,+b.lat,+b.lng,b.items_count,b.city,b.uf,b.address);return send(res,200,{...serverTime(),restaurant:{id:rest.id,name:rest.name,address:rest.address||'',lat:rest.lat,lng:rest.lng},delivery:{km:d.km,fee:d.fee,category:d.category,label:d.label,intermunicipal:d.intermunicipal},food_min_order:FOOD_MIN_ORDER})}
  if(req.method==='GET'&&p==='/api/maps/config'){return send(res,200,{provider:mapboxStatus().enabled?'mapbox':'openstreetmap_3d',map_modes:['mapa','3d'],map_3d:true,api_key_required:false,mapbox:mapboxStatus(),fallback:'OpenStreetMap/MapLibre',places:false})}
  if(req.method==='POST'&&p==='/api/gestao/maps-key'){return send(res,410,{error:'Chave de mapa removida: o Up Top usa o mapa Mapa/3D dentro do aplicativo, sem chave nem faturamento.'})}
  if(req.method==='GET'&&p==='/api/geocode/suggest'){const sess=session(req);if(!sess||!['passenger','driver','restaurant','gestao'].includes(sess.role))return send(res,401,{error:'Entre ou faça o primeiro cadastro.'});const q=String(u.searchParams.get('q')||'').trim().slice(0,120);if(q.length<1)return send(res,200,{suggestions:[]});const lat=parseFloat(u.searchParams.get('lat')),lon=parseFloat(u.searchParams.get('lon'));return send(res,200,{suggestions:await geocodeSuggest(q,lat,lon,{city:u.searchParams.get('city')||'',state:u.searchParams.get('state')||'',uf:u.searchParams.get('uf')||''})})}
  if(req.method==='GET'&&p==='/api/geocode/reverse'){const sess=session(req);if(!sess||sess.role!=='passenger')return send(res,401,{error:'Entre ou faça o primeiro cadastro.'});const lat=parseFloat(u.searchParams.get('lat')),lon=parseFloat(u.searchParams.get('lon'));if(!Number.isFinite(lat)||!Number.isFinite(lon))return send(res,400,{error:'Ligue o GPS para identificar sua cidade.'});const rev=await geocodeReversePickup(lat,lon);const c=await withIbgeCode({city:rev.city,uf:rev.state});return send(res,200,{city:c?c.city:'',state:rev.state||'',uf:c?c.uf||'':'',city_code:c?c.code||null:null,cep:rev.cep||'',origin_label:rev.origin_label||'',pickup_source:rev.pickup_source||'gps',pickup_lat:lat,pickup_lng:lon})}
  if(req.method==='POST'&&p==='/api/estimate'){const sess=session(req);if(!sess||sess.role!=='passenger')return send(res,401,{error:'Entre ou faça o primeiro cadastro.'});const b=await body(req);if(!validGps(b.olat,b.olng))return send(res,400,{error:'GPS obrigatório do passageiro: ligue o GPS/localização para pedir a corrida.'});const dc=await resolveDestination(b);const route=dc.lat!==null?await rideRouteQuote(+b.olat,+b.olng,dc.lat,dc.lng):{km:0,straight_km:null,duration_min:null,distance_source:'destino_texto_sem_coordenada'};const km=route.km;const cats=Object.keys(getSet('fares'));const cat=cats.includes(b.category)?b.category:null;let originCity=null;try{originCity=await savePassengerCurrentCity(sess.uid,+b.olat,+b.olng,{city:b.origin_city,uf:b.origin_uf,code:b.origin_city_code})}catch(e){}let avail=null;try{avail=availabilitySummary(+b.olat,+b.olng,undefined,originCity,true)}catch(e){avail={available_count:0,drivers:[]}}const out={...serverTime(),availability:avail,route,dest_lat:dc.lat,dest_lng:dc.lng,dest_display_name:dc.display_name||null,dest_source:dc.source||null,dest_text_only:dc.lat===null}; // v81: estimate nunca falha por cidade/disponibilidade; preço sempre calcula
const passCb=db.prepare('SELECT cashback FROM passengers WHERE id=?').get(sess.uid);const cbBal=money((passCb&&passCb.cashback)||0);for(const c of(cat?[cat]:cats)){const full=price(c,km),disc=money(Math.min(cbBal,full*0.05,30));out[c]={km,price:full,price_full:full,cashback_discount:disc,price_pay:money(full-disc),duration_min:route.duration_min,distance_source:route.distance_source,straight_km:route.straight_km}}out.cashback_balance=cbBal;return send(res,200,out)}
  if(req.method==='POST'&&p==='/api/passenger/register'){const b=await body(req);const name=cleanText(b.name,120),phone=normPhone(b.phone),loc=passengerCityInput(b);
    if(!name||!loc.city||phone.length<10||phone.length>11)return send(res,400,{error:'Informe só nome, cidade e celular com DDD. Passageiro não precisa de CPF, matrícula nem senha.'});
    const existing=passengerByPhone(phone);
    if(existing)return send(res,409,{error:'Cadastro já existe. Entre só com seu celular, sem senha.',already_registered:true});
    const info=db.prepare('INSERT INTO passengers(name,city,uf,phone,created_at) VALUES(?,?,?,?,?)').run(name,loc.city,loc.uf,phone,now());
    const user=db.prepare('SELECT * FROM passengers WHERE id=?').get(info.lastInsertRowid);if(centralIdentityMatches(phone,null))syncCentralAccounts();return send(res,201,{token:makeSession('passenger',user.id,b.device_id),user:pubPassenger(user),registration_campaign:registrationCampaignConfig(),note:'Corridas liberadas para todo o Brasil.'})}
  if(req.method==='POST'&&p==='/api/passenger/login'){const b=await body(req);const phone=normPhone(b.id||b.phone||b.login_id);
    if(phone.length<10||phone.length>11)return send(res,400,{error:'Informe seu celular com DDD. Passageiro não precisa de CPF, matrícula nem senha.'});
    const user=passengerByPhone(phone);if(!user)return send(res,404,{error:'Cadastro não encontrado. Faça o primeiro cadastro só com nome, cidade e celular.'});
    const recognized_device=!!(b.device_id&&db.prepare('SELECT 1 FROM devices WHERE role=? AND uid=? AND device_id=?').get('passenger',user.id,b.device_id));
    return send(res,200,{token:makeSession('passenger',user.id,b.device_id),user:pubPassenger(user),recognized_device})}
  if(req.method==='POST'&&p==='/api/passenger/restore'){
   // Recuperação do passageiro/cliente: o aparelho guarda nome, cidade e
   // telefone (sem CPF, matrícula nem senha). Se o servidor zerou e o
   // cadastro sumiu, recria com os mesmos dados; se existe, reconecta pelo
   // telefone normalizado, preservando cashback, pontos e pendências.
   const b=await body(req);const name=cleanText(b.name,120),phone=normPhone(b.phone),loc=passengerCityInput(b);
   if(phone.length<10||phone.length>11)return send(res,400,{error:'Informe seu celular com DDD.'});
   let user=passengerByPhone(phone);let recreated=false;
   if(!user){
    if(!name||!loc.city)return send(res,404,{error:'Cadastro não encontrado neste servidor. Faça o primeiro cadastro só com nome, cidade e celular.',needs_register:true});
    const info=db.prepare('INSERT INTO passengers(name,city,uf,phone,created_at) VALUES(?,?,?,?,?)').run(name,loc.city,loc.uf,phone,now());
    user=db.prepare('SELECT * FROM passengers WHERE id=?').get(info.lastInsertRowid);recreated=true;
   }else if(loc.city&&!user.city){db.prepare('UPDATE passengers SET city=?,uf=COALESCE(uf,?) WHERE id=?').run(loc.city,loc.uf,user.id);user=db.prepare('SELECT * FROM passengers WHERE id=?').get(user.id)}
   return send(res,200,{token:makeSession('passenger',user.id,b.device_id),user:pubPassenger(user),restored:true,recreated,
    note:recreated?'Seu cadastro foi restaurado neste aparelho pelo celular. Você continua logado.':'Acesso restaurado pelo celular. Você continua logado.'})}
  if(req.method==='POST'&&p==='/api/driver/register'){const b=await body(req);b.name=cleanText(b.name,120);b.city=cleanPlace(b.city,80);b.vehicle=cleanText(b.vehicle,80);b.plate=normPlate(b.plate).slice(0,10);b.vehicle_color=cleanPlace(b.vehicle_color,40);b.document_color=cleanPlace(b.document_color,40);b.address=cleanText(b.address,180);const phone=normPhone(b.phone),email=normEmail(b.email);if(!b.name||!b.cpf||(!phone&&!email)||String(b.password||'').length<8)return send(res,400,{error:'Primeiro acesso do motorista: nome, CPF, celular ou e-mail e senha mínimo 8 caracteres.'});if(!b.address)return send(res,400,{error:'Informe manualmente o endereço completo.'});if(email&&!validEmail(email))return send(res,400,{error:'E-mail inválido.'});if(emailTaken('drivers',email))return send(res,409,{error:'E-mail já cadastrado. Entre com celular ou e-mail + senha.'});if(phone&&db.prepare('SELECT id FROM drivers WHERE phone=? AND cpf<>?').get(phone,String(b.cpf).replace(/\D/g,'')))return send(res,409,{error:'Celular já cadastrado para outro motorista.'});if(b.pix_key&&!validPixKey(b.pix_key))return send(res,400,{error:'Chave Pix inválida. Confira a chave da sua conta bancária.'});
    const centralDriver=centralIdentityMatches(phone,email);if(centralDriver&&hash(b.password||'')!==centralAdmin().pass_hash)return send(res,409,{error:'Administrador central: use a mesma senha da Gestão 0001 também como motorista (mesmo acesso).'});const year=+b.vehicle_year||0;const autoApproval=driverAutoApproval(b,year);const vOk=autoApproval.vehicle_ok?1:0;const driverStatus=autoApproval.auto?'aprovado':'pendente';
    const m=centralDriver?1:nextMatricula(b.cpf,phone); // v75 central: mesma matrícula 1
    const referralCodeIn=String(b.referral_code||b.indicacao_codigo||'').trim().toUpperCase();const referrer=referralCodeIn?db.prepare('SELECT * FROM drivers WHERE upper(referral_code)=?').get(referralCodeIn):null;if(referralCodeIn&&!referrer)return send(res,400,{error:'Código de indicação não encontrado. Confira o código de quem indicou você.'});const partner=b.partner_id?db.prepare("SELECT * FROM partners WHERE id=? AND status='ativo'").get(+b.partner_id):null;if(b.partner_id&&!partner)return send(res,400,{error:'Parceiro Up Top não encontrado/ativo.'});const info=db.prepare('INSERT INTO drivers(matricula,name,cpf,phone,email,pass_hash,category,city,uf,vehicle,plate,vehicle_year,insurance,ac,vehicle_good_condition,inspection_sticker_current,vehicle_color,document_color,vehicle_media_plate,vehicle_media_count,vehicle_media_type,vehicle_approved,status,pix_key,pix_bank,pix_name,cnh_number,cnh_category,cnh_validity,cnh_ear,partner_id,signup_fee_amount,signup_fee_status,signup_fee_token,signup_fee_due_at,referral_code,referred_by_driver_id,referral_deadline_at,driver_initial_phase,address,vehicle_type,executive_terms_accepted,vehicle_photo_count,vehicle_video360_count,vehicle_photo_plate,vehicle_video360_plate,vehicle_ai_analysis,vehicle_ai_checked_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(m,b.name,String(b.cpf).replace(/\D/g,''),phone||null,email||null,hash(b.password),autoApproval.category||'economico',b.city||'',String(b.uf||'').toUpperCase().slice(0,2)||null,b.vehicle||'',b.plate||'',year,b.insurance?1:0,b.ac?1:0,b.vehicle_good_condition?1:0,b.inspection_sticker_current?1:0,String(b.vehicle_color||'').trim()||null,String(b.document_color||'').trim()||null,autoApproval.media_plate,autoApproval.media_count||null,(autoApproval.photo_count&&autoApproval.video360_count?'foto+video':autoApproval.video360_count?'video':autoApproval.photo_count?'fotos':String((b.vehicle_media||{}).type||b.vehicle_media_type||''))||null,vOk,driverStatus,b.pix_key||null,b.pix_bank||null,b.pix_name||b.name,String(b.cnh_number||'').replace(/\D/g,'')||null,b.cnh_category||null,b.cnh_validity||null,b.cnh_ear||null,partner?partner.id:null,DRIVER_SIGNUP_FEE,'pendente',tok(),addMs(now(),DRIVER_SIGNUP_FEE_DAYS*86400000),makeReferralCode(),referrer?referrer.id:null,addMs(now(),DRIVER_REFERRAL_HOURS*3600000),(autoApproval.initial_phase_documents_only?1:0),b.address,autoApproval.vehicle_type,b.executive_terms_accepted?1:0,autoApproval.photo_count||0,autoApproval.video360_count||0,autoApproval.photo_plate,autoApproval.video360_plate,autoApproval.ai_analysis,now(),now());
    let referralExemption=false;if(referrer&&referrer.signup_fee_status==='pendente'&&driverReferralDeadlineAt(referrer)&&Date.now()<=new Date(driverReferralDeadlineAt(referrer)).getTime()){db.prepare("UPDATE drivers SET signup_fee_status='isento',signup_fee_exempt_at=?,signup_fee_exempt_reason='indicacao_24h',signup_fee_paid_by='indicacao' WHERE id=?").run(now(),referrer.id);referralExemption=true}
    const user=ensureDriverSignupFee(db.prepare('SELECT * FROM drivers WHERE id=?').get(info.lastInsertRowid));return send(res,201,{token:makeSession('driver',user.id,b.device_id),user:pubDriver(user),signup_fee:await pubDriverSignupFee(user),referral:{codigo:ensureDriverReferralCode(user),indicado_por:referrer?referrer.id:null,isencao_gerada_para_quem_indicou:referralExemption,prazo_indicacao_horas:DRIVER_REFERRAL_HOURS},auto_approval:autoApproval,registration_campaign:registrationCampaignConfig(),note:(autoApproval.auto?'Aprovado na hora: veículo até 15 anos e documentos conferidos. Foto do veículo e vídeo 360° são opcionais; se enviados, a verificação automática local gratuita (OCR no aparelho + placa/cor/ano no servidor, sem IA externa) ficou registrada: '+autoApproval.ai_analysis+'.':autoApproval.vehicle_age_years>15&&autoApproval.vehicle_age_years<=20?'Veículo com mais de 15 anos: sem aprovação na hora, mas pode ser aprovado manualmente pela Gestão no Up Economic até 20 anos. Foto/vídeo 360° são opcionais e não bloqueiam cadastro nem aprovação manual.':'Cadastro pendente de análise da Gestão. Foto do veículo e vídeo 360° são opcionais e não bloqueiam cadastro nem aprovação manual; veículo até 15 anos pode ser aprovado na hora com documentos conferidos.')+' Taxa inicial do motorista suspensa: não é cobrada agora, só após as lojas. O repasse diário das corridas (17%) ao Pix do administrador é obrigatório: fecha à 00h, vence às 10h do dia seguinte, tolerância até 12h e depois trava total. Corridas liberadas para todo o Brasil.'})}
  if(req.method==='POST'&&p==='/api/driver/login'){const b=await body(req);let user=null;const lid=loginIdentifier(b);const gCentral=centralAdmin();
    // v75: administrador central entra como motorista com 0001/celular/e-mail + mesma senha da Gestão.
    if(gCentral&&isGestaoAdminIdentifier(gCentral,lid)&&hash(b.password||'')===gCentral.pass_hash){user=syncCentralAccounts().driver;if(!user)return send(res,404,{error:'Cadastro de motorista do administrador central não encontrado pelo celular/e-mail da Gestão. Cadastre o motorista com o mesmo celular/e-mail e a mesma senha.'});return send(res,200,{token:makeSession('driver',user.id,b.device_id),user:pubDriver(user),signup_fee:await pubDriverSignupFee(user),central_admin:true})}
    if(lid&&(b.login_id||b.id||b.email))user=findByLoginId('drivers',lid);
    else if(b.matricula&&b.phone)user=db.prepare('SELECT * FROM drivers WHERE matricula=? AND phone=?').get(matriculaNumber(b.matricula),normPhone(b.phone));
    else user=findByLoginId('drivers',lid||b.matricula);
    if(user&&centralIdentityMatches(user.phone,user.email)&&gCentral&&hash(b.password||'')===gCentral.pass_hash)user=syncCentralAccounts().driver||user;
    else if(user)user=linkCentralMatricula('drivers',user);
    if(!user||hash(b.password||'')!==user.pass_hash)return send(res,401,{error:'Celular/e-mail ou senha inválidos.'});return send(res,200,{token:makeSession('driver',user.id,b.device_id),user:pubDriver(user),signup_fee:await pubDriverSignupFee(user)})}
  if(req.method==='POST'&&p==='/api/partner/login'){const b=await body(req);const lid=loginIdentifier(b);const g=centralAdmin();
    // v75: Negócios/Parceiros é só gestor/parceiro, sempre com login próprio.
    // Administrador central (0001) NÃO entra por aqui; Gestão geral é só pelos
    // cinco toques no logo da página do motorista + login.
    if(!lid)return send(res,400,{error:'Informe seu login, celular, e-mail ou código de gestor/parceiro.'});
    if(String(b.password||'').length<8)return send(res,400,{error:'Senha: mínimo 8 caracteres.'});
    if(g&&isGestaoAdminIdentifier(g,lid))return send(res,403,{error:'Administrador central não entra por Negócios/Parceiros. A área administrativa é só pelos cinco toques no logo da página do motorista + login 0001.'});
    const mgr=findByLoginId('city_managers',lid)||db.prepare('SELECT * FROM city_managers WHERE lower(gestao_code)=lower(?)').get(String(lid||'').trim())||null;
    if(mgr&&mgr.status==='pendente_aprovacao')return send(res,403,{error:'Aguardando aprovação da Gestão 0001. Sem código aprovado, sem acesso.'});
    if(mgr&&hash(b.password||'')===mgr.pass_hash){
      if(mgr.status!=='ativo'||!mgr.gestao_code)return send(res,403,{error:'Acesso revogado ou sem código aprovado pela Gestão 0001.'});
      db.prepare('UPDATE city_managers SET last_login_at=? WHERE id=?').run(now(),mgr.id);
      const actor=gestaoActor({role:'city_manager',uid:mgr.id});
      if(!actor)return send(res,403,{error:'Acesso sem cidade/área válida. Fale com a Gestão 0001.'});
      return send(res,200,{ok:true,token:makeSession('city_manager',mgr.id,b.device_id),actor:actorPayload(actor),note:'Você entrou em Negócios/Parceiros. Painel só dos motoristas da sua cidade; administração geral não aparece aqui.'});
    }
    if(mgr)return send(res,401,{error:'A senha desse gestor/parceiro não confere. Confira pelo olhinho ou use “Esqueci minha senha”.'});
    return send(res,401,{error:'Não encontrei esse login de gestor/parceiro. Confira login, celular, e-mail ou código + senha individual.'})}
  if(req.method==='POST'&&p==='/api/gestao/setup'){const b=await body(req);
    if(getSet('gestao'))return send(res,409,{error:'A Gestão 0001 já está cadastrada. Não faça outro cadastro: toque em “Já tenho cadastro” e entre com 0001, celular ou e-mail + sua senha. A Gestão é só login + senha, sem código de operação/proteção separado.',needs_login:true});
    if(String(b.password||'').length<8)return send(res,400,{error:'Senha da Gestão: mínimo 8 caracteres.'});
    const email=normEmail(b.email),phone=normPhone(b.phone);
    if(email&&!validEmail(email))return send(res,400,{error:'E-mail inválido.'});
    if(phone&&phone.length<10)return send(res,400,{error:'Celular inválido: informe DDD + número.'});
    let login=String(b.login||'gestao').trim()||'gestao';if(['0001','gestao 0001'].includes(normGestaoLogin(login)))login='gestao';
    setSet('gestao',{login,phone:phone||null,email:email||null,pass_hash:hash(b.password)});syncCentralAccounts();
    return send(res,201,{ok:true,login,token:makeSession('gestao',0,b.device_id),actor:actorPayload(gestaoActor({role:'gestao',uid:0})),note:'Primeiro acesso da Gestão 0001 feito. Entre com 0001, celular ou e-mail + senha. É só login + senha, sem código de operação/proteção separado.'})}
  if(req.method==='POST'&&p==='/api/gestao/login'){const b=await body(req);const g=getSet('gestao');
    if(!g)return send(res,404,{error:'Gestão ainda não cadastrada. Toque em “Primeiro cadastro” e crie sua senha (mínimo 8). É só login + senha.',needs_setup:true});
    const lid=loginIdentifier(b);
    if(!lid)return send(res,400,{error:'Informe 0001, celular, e-mail ou login da Gestão.'});
    if(String(b.password||'').length<8)return send(res,400,{error:'Senha: mínimo 8 caracteres. Confira pelo olhinho se digitou a senha completa.'});
    const isAdminId=isGestaoAdminIdentifier(g,lid);
    if(isAdminId&&hash(b.password||'')===g.pass_hash){syncCentralAccounts();return send(res,200,{token:makeSession('gestao',0,b.device_id),actor:actorPayload(gestaoActor({role:'gestao',uid:0}))})}
    if(isAdminId)return send(res,401,{error:'A senha da Gestão 0001 não confere. Confira pelo olhinho e tente de novo. É só login + senha, sem código de operação/proteção separado.',admin_password_invalid:true});
    // v75: gestor/parceiro não entra pela área administrativa; só por Negócios.
    const mgr=findByLoginId('city_managers',lid)||db.prepare('SELECT * FROM city_managers WHERE lower(gestao_code)=lower(?)').get(String(lid||'').trim())||null;
    if(mgr)return send(res,403,{error:'Gestor/parceiro entra por Negócios — Parceiro Up Top, com login individual. A área administrativa é só do administrador central 0001.'});
    return send(res,401,{error:'Não encontrei esse acesso na área administrativa. Administrador central: entre com 0001 + sua senha. Gestor/parceiro: entre por Negócios.'})}
  if(req.method==='POST'&&p==='/api/gestao/recover-password'){
    return send(res,410,{error:'Recuperação por código de proteção foi removida: a Gestão é só login + senha, sem código de operação/proteção separado. Quem está logado troca a senha dentro da Gestão confirmando a senha atual; sem a senha e sem sessão logada, é preciso restaurar um backup do banco onde o acesso estava salvo.',operation_code_removed:true})}
  if(req.method==='POST'&&p==='/api/password/forgot'){const b=await body(req);
    const profile=String(b.profile||'').trim();
    if(profile==='passageiro'||profile==='cliente')return send(res,400,{error:'Passageiro/cliente não tem senha: entre só com seu celular.'});
    if(!RESET_PROFILE_LABELS[profile])return send(res,400,{error:'Informe o perfil: motorista, restaurante, gestor_cidade ou gestao.'});
    const acc=resetAccount(profile,loginIdentifier(b)||b.matricula);
    if(acc&&acc.profile==='gestao')return send(res,200,{ok:true,admin_recovery:true,note:'Administrador geral (Gestão 0001): a Gestão é só login + senha, sem código de operação/proteção separado. Quem está logado troca a senha dentro da Gestão; nenhum link é gerado pela cidade para a Gestão 0001.'});
    if(acc){
      const cityRow=acc.city?db.prepare('SELECT * FROM cities WHERE name_key=? AND uf=?').get(normPlace(acc.city),String(acc.uf||'').toUpperCase()):null;
      const pending=db.prepare("SELECT * FROM password_reset_requests WHERE profile=? AND account_id=? AND status<>'resolvido' ORDER BY id DESC").get(acc.profile,acc.account_id);
      if(pending)db.prepare('UPDATE password_reset_requests SET name=?,city=?,uf=?,city_id=?,phone=?,email=?,created_at=? WHERE id=?')
        .run(acc.name,acc.city,acc.uf,cityRow?cityRow.id:null,acc.phone,acc.email,now(),pending.id);
      else db.prepare('INSERT INTO password_reset_requests(profile,account_id,name,city,uf,city_id,phone,email,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(acc.profile,acc.account_id,acc.name,acc.city,acc.uf,cityRow?cityRow.id:null,acc.phone,acc.email,'pendente',now());
    }
    return send(res,200,{ok:true,note:'Pedido registrado. Se o cadastro existir, ele cai na Gestão da sua cidade: o gestor entra em contato e manda um link para você criar uma nova senha. A Gestão não vê a sua senha.'})}
  if(req.method==='GET'&&p==='/api/password/reset'){const token=String(u.searchParams.get('token')||'');
    const r=token?db.prepare("SELECT * FROM password_reset_requests WHERE token_hash=? AND status<>'resolvido'").get(hash(token)):null;
    if(!r)return send(res,404,{error:'Link inválido ou já usado. Peça um novo link à Gestão da sua cidade.'});
    if(r.token_expires_at&&new Date(r.token_expires_at)<new Date())return send(res,410,{error:'Link expirado. Peça um novo link à Gestão da sua cidade.'});
    return send(res,200,{ok:true,profile:r.profile,profile_label:RESET_PROFILE_LABELS[r.profile]||r.profile,sem_senha:r.profile==='passageiro',name:r.name,city:r.city,uf:r.uf,expires_at:r.token_expires_at,expires_at_br:fmtBR(r.token_expires_at),note:r.profile==='passageiro'?'Link seguro de reentrada: passageiro não tem senha, entra só com o celular. Toque para entrar; uso único.':'Crie sua nova senha. Este link é de uso único.'})}
  if(req.method==='POST'&&p==='/api/password/reset'){const b=await body(req);const token=String(b.token||'');
    const r=token?db.prepare("SELECT * FROM password_reset_requests WHERE token_hash=? AND status<>'resolvido'").get(hash(token)):null;
    if(!r)return send(res,404,{error:'Link inválido ou já usado. Peça um novo link à Gestão da sua cidade.'});
    if(r.token_expires_at&&new Date(r.token_expires_at)<new Date())return send(res,410,{error:'Link expirado. Peça um novo link à Gestão da sua cidade.'});
    if(r.profile==='passageiro'){const ps=db.prepare('SELECT * FROM passengers WHERE id=?').get(r.account_id);
      if(!ps)return send(res,404,{error:'Cadastro de passageiro não encontrado.'});
      db.prepare("UPDATE password_reset_requests SET status='resolvido',token_hash=NULL,token_expires_at=NULL,resolved_at=? WHERE id=?").run(now(),r.id);
      return send(res,200,{ok:true,sem_senha:true,token:makeSession('passenger',ps.id,b.device_id),user:pubPassenger(ps),note:'Entrada confirmada pelo link seguro. Passageiro continua sem senha: só nome, cidade e telefone.'})}
    if(String(b.new_password||b.password||'').length<8)return send(res,400,{error:'Nova senha: mínimo 8 caracteres.'});
    const newHash=hash(b.new_password||b.password);
    if(r.profile==='motorista'){db.prepare('UPDATE drivers SET pass_hash=? WHERE id=?').run(newHash,r.account_id);
      const drv=db.prepare('SELECT * FROM drivers WHERE id=?').get(r.account_id);
      if(drv&&drv.matricula===1&&centralIdentityMatches(drv.phone,drv.email)){const g=getSet('gestao');if(g){g.pass_hash=newHash;setSet('gestao',g)}} // 0001: mesma senha Gestão/motorista
    }
    else if(r.profile==='restaurante')db.prepare('UPDATE food_restaurants SET pass_hash=? WHERE id=?').run(newHash,r.account_id);
    else if(r.profile==='gestor_cidade')db.prepare('UPDATE city_managers SET pass_hash=? WHERE id=?').run(newHash,r.account_id);
    else if(r.profile==='gestao'){const g=getSet('gestao');if(!g)return send(res,404,{error:'Gestão não cadastrada.'});g.pass_hash=newHash;setSet('gestao',g);syncCentralAccounts()}
    const roleMap={motorista:'driver',restaurante:'restaurant',gestor_cidade:'city_manager',gestao:'gestao'};
    db.prepare('DELETE FROM sessions WHERE role=? AND uid=?').run(roleMap[r.profile],r.account_id);
    db.prepare("UPDATE password_reset_requests SET status='resolvido',token_hash=NULL,token_expires_at=NULL,resolved_at=? WHERE id=?").run(now(),r.id);
    return send(res,200,{ok:true,note:'Senha redefinida. Entre com seu celular ou e-mail + a nova senha.'})}

  // Parceiro individual da cidade, sem cadastro Up Top dos motoristas:
  // o aplicativo/base dele sincroniza localização, chamadas e gestão da viagem
  // no servidor Up Top usando a chave de integração do parceiro.
  if(p.startsWith('/api/partner/integration/')){
    const partner=partnerByKey(req);if(!partner)return send(res,401,{error:'Chave de integração do Parceiro Up Top inválida.'});
    if(req.method==='POST'&&p==='/api/partner/integration/drivers/location'){
      const b=await body(req);const ext=String(b.external_id||'').trim();
      if(!ext)return send(res,400,{error:'Informe external_id do motorista na base do parceiro.'});
      let d=externalDriver(partner,ext);
      if(!d){
        const fake='P'+partner.id+'-'+ext.replace(/[^A-Za-z0-9_-]/g,'').slice(0,40);
        const info=db.prepare('INSERT INTO drivers(matricula,name,cpf,phone,pass_hash,category,city,uf,vehicle,plate,vehicle_year,insurance,ac,vehicle_good_condition,inspection_sticker_current,vehicle_approved,status,partner_id,external_id,source,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(nextMatricula('',''),String(b.name||'Motorista '+ext).slice(0,120),fake,fake,hash(tok()),['moto','economico','executivo','viagem','entrega','todos'].includes(b.category)?b.category:'todos',partner.city,partner.uf,String(b.vehicle||''),String(b.plate||''),+b.vehicle_year||new Date().getFullYear(),1,1,1,1,1,'aprovado',partner.id,ext,'parceiro_sem_cadastro_uptop',now());
        d=db.prepare('SELECT * FROM drivers WHERE id=?').get(info.lastInsertRowid);
      }else{
        db.prepare('UPDATE drivers SET name=COALESCE(NULLIF(?,\'\'),name),category=?,vehicle=COALESCE(NULLIF(?,\'\'),vehicle),plate=COALESCE(NULLIF(?,\'\'),plate),status=?,vehicle_approved=1 WHERE id=?')
          .run(String(b.name||''),['moto','economico','executivo','viagem','entrega','todos'].includes(b.category)?b.category:d.category,String(b.vehicle||''),String(b.plate||''),'aprovado',d.id);
        d=db.prepare('SELECT * FROM drivers WHERE id=?').get(d.id);
      }
      const online=b.online!==false;
      if(online&&!validGps(b.lat,b.lng))return send(res,400,{error:'GPS obrigatório do motorista: para ficar online, envie lat/lng do GPS.'});
      let updated=setDriverAvailability(d.id,online,b.lat,b.lng,b.speed_kmh??(b.speed!=null?+b.speed*3.6:null),b.heading);if(online)updated=await saveDriverCurrentCity(d.id,b.lat,b.lng);
      return send(res,200,{ok:true,...serverTime(),partner:{id:partner.id,brand_name:partner.brand_name,logo:partner.logo||null},driver:pubDriver(updated),external_id:ext,sem_cadastro_uptop:true,available:driverAvailable(updated)});
    }
    if(req.method==='GET'&&p==='/api/partner/integration/calls'){
      const rows=db.prepare("SELECT r.* FROM rides r JOIN drivers d ON d.id=r.driver_id WHERE d.partner_id=? AND r.status IN('chamando','aceita','em_viagem','aguardando_pagamento') ORDER BY r.id").all(partner.id);
      return send(res,200,{...serverTime(),partner:{id:partner.id,brand_name:partner.brand_name,logo:partner.logo||null},calls:rows.map(r=>{const d=db.prepare('SELECT external_id FROM drivers WHERE id=?').get(r.driver_id);return{...pubRide(r,false,{role:'partner'}),external_driver_id:d?d.external_id:null}})});
    }
    if(req.method==='GET'&&p==='/api/partner/integration/rides'){
      const rows=db.prepare("SELECT r.* FROM rides r LEFT JOIN drivers d ON d.id=r.driver_id WHERE r.partner_id=? OR d.partner_id=? ORDER BY r.id DESC LIMIT 50").all(partner.id,partner.id);
      return send(res,200,{...serverTime(),partner:pubPartner(partner),rides:rows.map(pubRide)});
    }
    const im=p.match(/^\/api\/partner\/integration\/rides\/(\d+)\/(accept|reject|start|finish|cancel|mark-paid)$/);
    if(req.method==='POST'&&im){
      const ride=db.prepare('SELECT * FROM rides WHERE id=?').get(+im[1]);if(!ride)return send(res,404,{error:'Corrida não encontrada.'});
      const drv=ride.driver_id?db.prepare('SELECT * FROM drivers WHERE id=?').get(ride.driver_id):null;
      if(!drv||drv.partner_id!==partner.id)return send(res,403,{error:'Corrida não é da base deste parceiro.'});
      const act=im[2],b=await body(req);
      if(act==='accept'){if(ride.status!=='chamando')return send(res,409,{error:'Chamada já encerrada.'});
        const callStarted=ride.call_driver_started_at?new Date(ride.call_driver_started_at).getTime():0;
        if(!callStarted||Date.now()-callStarted>=CALL_DRIVER_MS){const moved=await processRideCall(ride);return send(res,409,{error:'Tempo de aceite desta chamada acabou.',code:'call_deadline_expired',ride:pubRide(moved)})}
        const serveErr=driverServeError(drv,ride.category);if(serveErr){const moved=await nextDriver(ride,{restart:true});return send(res,403,{error:serveErr,ride:pubRide(moved)})}
        const busySvc=driverActiveService(drv.id,{type:'corrida',id:ride.id});if(busySvc)return send(res,409,{error:'Motorista já está em um serviço ('+busySvc.type+'). Um serviço por vez.',active_service:busySvc});
        if(!driverFreshGps(drv))return send(res,403,{error:'Motorista offline ou sem GPS atualizado.'});if(haversine(+ride.olat,+ride.olng,drv.lat,drv.lng)>callRoundMaxKm(rideCallRound(ride))&&!trustedDriverEligible(ride,drv)){const moved=await nextDriver(ride,{restart:true});return send(res,403,{error:'Esta chamada está além do raio da rodada atual ('+callRoundMaxKm(rideCallRound(ride))+' km). 0 a 15 segundos até 2 km; 15 a 30 segundos até 5 km; 30 segundos até 2 minutos (tempo máximo) até 15 km.',ride:pubRide(moved)})}db.prepare("UPDATE rides SET status='aceita',partner_id=? WHERE id=?").run(partner.id,ride.id);resetTaximeter(ride.id);recordRideEvent(ride.id,'motorista_aceitou',{actor_role:'parceiro',actor_id:partner.id});bumpDriverStat(drv.id,'calls_accepted')}
      if(act==='reject'){if(ride.status!=='chamando')return send(res,409,{error:'Chamada já encerrada.'});bumpDriverStat(drv.id,'calls_rejected');{const rej=rideRejected(ride);if(!rej.includes(drv.id))rej.push(drv.id);db.prepare('UPDATE rides SET rejected_driver_ids=? WHERE id=?').run(JSON.stringify(rej),ride.id)}resetTaximeter(ride.id);return send(res,200,{ride:pubRide(await nextDriver(db.prepare('SELECT * FROM rides WHERE id=?').get(ride.id)))})}
      if(act==='start'){if(ride.status!=='aceita')return send(res,409,{error:'Corrida não aceita.'});
        const serveErr=driverServeError(drv,ride.category);if(serveErr)return send(res,403,{error:serveErr});
        const proxErr=startProximityError(drv,ride.olat,ride.olng);if(proxErr)return send(res,403,{error:proxErr,code:'driver_too_far'});
        db.prepare("UPDATE rides SET status='em_viagem' WHERE id=?").run(ride.id);startTaximeter(ride,drv);recordRideEvent(ride.id,'passageiro_entrou',{actor_role:'parceiro',actor_id:partner.id,km:0})}
      if(act==='mark-paid'){if(ride.status==='finalizada')return send(res,200,{ride:pubRide(ride)});
        if(ride.status!=='aguardando_pagamento')return send(res,409,{error:'Corrida não está aguardando pagamento.'});
        if(!ride.payment_accepted_at)return send(res,409,{error:'Aguardando o cliente aceitar o valor.',code:'aguardando_aceite_cliente'});
        return send(res,200,{ride:pubRide(applyRidePaid(ride.id,'parceiro',partner.id))})}
      if(act==='cancel'){if(!['chamando','aceita'].includes(ride.status))return send(res,409,{error:'Corrida já encerrada.'});db.prepare("UPDATE rides SET status='cancelada' WHERE id=?").run(ride.id);recordRideEvent(ride.id,'cancelada',{actor_role:'parceiro',actor_id:partner.id});resetTaximeter(ride.id)}
      if(act==='finish'){
        if(idemReplay(req,res,'partner:'+partner.id+':ride-finish:'+ride.id,b))return;
        if(['aguardando_pagamento','finalizada'].includes(ride.status))return idemSend(req,res,'partner:'+partner.id+':ride-finish:'+ride.id,b,200,{ride:pubRide(ride)});
        if(ride.status!=='em_viagem')return send(res,409,{error:'Corrida só finaliza em viagem.'});
        const km=serverFinalKm(ride,b),gross=price(ride.category,km),pass=db.prepare('SELECT * FROM passengers WHERE id=?').get(ride.passenger_id);
        const used=money(Math.min(pass.cashback||0,gross*0.05,30)),final=money(gross-used);
        const payload=(paymentMethod(ride.payment_method)||'pix')==='pix'&&drv.pix_key?pixPayload({key:drv.pix_key,name:drv.pix_name||drv.name,city:drv.city,amount:final,description:'Corrida '+partner.brand_name+' Up Top '+ride.id,txid:'UPTOP'+ride.id}):null;
        db.prepare("UPDATE rides SET status='aguardando_pagamento',final_km=?,final_price=?,gross_price=?,cashback_used=?,cashback_earned=0,points=0,driver_share=NULL,guarantee=NULL,platform_share=NULL,legal_share=NULL,partner_id=?,partner_share=NULL,pix_payload=?,pix_status=?,trip_finished_at=?,taximeter_km=0,taximeter_price=NULL,taximeter_lat=NULL,taximeter_lng=NULL,taximeter_at=NULL,taximeter_started_at=NULL WHERE id=?")
          .run(km,final,gross,used,partner.id,payload,payload?'aguardando':((paymentMethod(ride.payment_method)||'pix')==='pix'?'sem_pix':'nao_aplicavel'),now(),ride.id);recordRideEvent(ride.id,'chegou_destino',{actor_role:'parceiro',actor_id:partner.id,km});recordRideEvent(ride.id,'aguardando_pagamento',{actor_role:'parceiro',actor_id:partner.id,km,note:'valor '+final});
        if(payload)await pixChat(ride.id,payload,final,(drv.pix_name||drv.name));
      }
      const finalRide=pubRide(db.prepare('SELECT * FROM rides WHERE id=?').get(ride.id));
      if(act==='finish')return idemSend(req,res,'partner:'+partner.id+':ride-finish:'+ride.id,b,200,{ride:finalRide});
      return send(res,200,{ride:finalRide});
    }
    return send(res,404,{error:'Rota de integração do parceiro não encontrada.'});
  }
  if(req.method==='POST'&&p==='/api/gestao/managers/accept'){const b=await body(req);const code=String(b.invite_code||'').trim();
    if(!code)return send(res,400,{error:'Informe o código de convite da Gestão.'});
    if(String(b.password||'').length<8)return send(res,400,{error:'Crie sua senha com mínimo 8 caracteres.'});
    const mgr=db.prepare('SELECT * FROM city_managers WHERE invite_hash=?').get(hash(code));
    if(!mgr||mgr.status!=='ativo')return send(res,404,{error:'Convite inválido ou revogado.'});
    if(mgr.invite_expires_at&&new Date(mgr.invite_expires_at)<new Date())return send(res,410,{error:'Convite vencido. Peça um novo à Gestão 0001.'});
    db.prepare('UPDATE city_managers SET pass_hash=?,invite_hash=NULL,invite_expires_at=NULL,last_login_at=? WHERE id=?').run(hash(b.password),now(),mgr.id);
    const actor=gestaoActor({role:'city_manager',uid:mgr.id});
    return send(res,200,{ok:true,token:makeSession('city_manager',mgr.id,b.device_id),actor:actorPayload(actor),note:'Cadastro ativado: '+(actor?actor.label:'')+'. Você abre só a sua área.'})}
    const s=session(req);
  if(p.startsWith('/api/')&&!s)return send(res,401,{error:'Faça login.'});
  // v75: proibido serviço/login cruzado. Cada token só abre a própria área:
  // passageiro/cliente, motorista, lojista, Gestão 0001 ou Negócios
  // (gestor/parceiro, só motoristas da própria cidade). Exceção somente o
  // administrador central, com contas separadas e mesma matrícula/acesso;
  // token de passageiro/motorista nunca abre a Gestão.
  const crossForbidden=msg=>send(res,403,{error:msg||'Acesso cruzado proibido: entre somente na sua área.',code:'cross_service_forbidden'});
  if(p.startsWith('/api/driver/')&&s.role!=='driver')return crossForbidden('Só motorista entra na área do motorista.');
  if(p.startsWith('/api/passenger/')&&s.role!=='passenger')return crossForbidden('Só passageiro entra na área do passageiro.');
  if(p==='/api/availability'&&s.role!=='passenger')return crossForbidden('Disponibilidade de corrida é só para passageiro.');
  if(p==='/api/location'&&!['passenger','driver'].includes(s.role))return crossForbidden('Localização só do passageiro ou do motorista, cada um na sua área.');
  if(['/api/food/restaurant/location','/api/food/restaurants/me','/api/food/restaurants/category','/api/food/menu'].includes(p)&&s.role!=='restaurant')return crossForbidden('Só lojista/estabelecimento entra nesta área.');
  if(p==='/api/partner/overview'&&s.role!=='city_manager')return crossForbidden('Negócios/Parceiros é só para gestor/parceiro com login individual.');
  if(p.startsWith('/api/gestao/')){
    if(s.role==='city_manager'){
      const partnerAllowed=['/api/gestao/approve-driver','/api/gestao/reject-driver','/api/gestao/request-driver-documents','/api/gestao/partners/drivers','/api/gestao/change-password','/api/gestao/city-managers/change-password','/api/gestao/password-resets/generate'];
      if(!partnerAllowed.includes(p))return crossForbidden('Gestor/parceiro só entra em Negócios, com os motoristas da própria cidade. Administração geral não aparece aqui.');
    }else if(s.role!=='gestao')return crossForbidden('Gestão é só do administrador central 0001, pelos cinco toques no logo da página do motorista + login.');
  }
  if(req.method==='POST'&&p==='/api/food/restaurant/location'){const b=await body(req);if(s.role!=='restaurant')return send(res,403,{error:'Só restaurante.'});if(!Number.isFinite(+b.lat)||!Number.isFinite(+b.lng)||b.lat===null||b.lng===null)return send(res,400,{error:'Ligue o GPS no restaurante para salvar a localização.'});db.prepare('UPDATE food_restaurants SET address=?,lat=?,lng=?,city=COALESCE(NULLIF(?,\'\'),city) WHERE id=?').run(b.address||'',+b.lat,+b.lng,b.city||'',s.uid);const r=db.prepare('SELECT * FROM food_restaurants WHERE id=?').get(s.uid);return send(res,200,{ok:true,restaurant:pubRestaurant(r,s),note:'Endereço/GPS do restaurante salvo. A distância da entrega é calculada daqui até o cliente.'})}
  if(req.method==='POST'&&p==='/api/logout'){db.prepare('DELETE FROM sessions WHERE token=?').run((req.headers.authorization||'').replace('Bearer ',''));return send(res,200,{ok:true,note:'Você saiu neste aparelho. Para voltar, entre com seu documento/celular ou e-mail.'})}
  if(req.method==='GET'&&p==='/api/food/restaurants/me'){if(s.role!=='restaurant')return send(res,403,{error:'Só estabelecimento.'});const r=db.prepare('SELECT * FROM food_restaurants WHERE id=?').get(s.uid);if(!r)return send(res,401,{error:'Cadastro não encontrado neste servidor. Entre de novo com celular ou e-mail + senha.'});const orders=db.prepare('SELECT * FROM food_orders WHERE restaurant_id=?').all(s.uid),valid=orders.filter(o=>o.status!=='recusado_restaurante');const gestao_negocio={categoria:r.business_type||'restaurante',produtos_catalogo:db.prepare('SELECT COUNT(*) c FROM food_menu_items WHERE restaurant_id=? AND active=1').get(s.uid).c,pedidos_total:orders.length,pedidos_abertos:valid.filter(o=>o.status!=='finalizado').length,pedidos_finalizados:valid.filter(o=>o.status==='finalizado').length,vendas_produtos:money(valid.reduce((a,o)=>a+Math.max(0,(o.items_total||0)-(o.discount||0)),0)),seu_liquido:money(valid.reduce((a,o)=>a+(o.restaurant_net??Math.max(0,(o.items_total||0)-(o.discount||0))*.95),0))};return send(res,200,{...serverTime(),restaurant:pubRestaurant(r,s),gestao_negocio})}
  if(req.method==='POST'&&p==='/api/food/restaurants/category'){const b=await body(req);if(s.role!=='restaurant')return send(res,403,{error:'Só estabelecimento.'});const types=['restaurante','conveniencia','farmacia','mercado','loja','outro_comercio'];if(!types.includes(b.business_type))return send(res,400,{error:'Escolha a categoria do negócio.'});db.prepare('UPDATE food_restaurants SET business_type=?,owner_name=COALESCE(?,owner_name),document=COALESCE(?,document),neighborhood=COALESCE(?,neighborhood),service_area=COALESCE(?,service_area),opening_hours=COALESCE(?,opening_hours) WHERE id=?').run(b.business_type,b.owner_name==null?null:String(b.owner_name).slice(0,160),b.document==null?null:String(b.document).replace(/[^0-9A-Za-z.-]/g,'').slice(0,32),b.neighborhood==null?null:String(b.neighborhood).slice(0,120),b.service_area==null?null:String(b.service_area).slice(0,240),b.opening_hours==null?null:String(b.opening_hours).slice(0,160),s.uid);const r=db.prepare('SELECT * FROM food_restaurants WHERE id=?').get(s.uid);return send(res,200,{ok:true,restaurant:pubRestaurant(r,s),note:'Categoria e dados regionais salvos: '+(pubRestaurant(r,s).business_type_label)+' · '+(pubRestaurant(r,s).sales_segment_label)+'. Catálogo e gestão do seu negócio ficam nesta área.'})}
  if(req.method==='GET'&&p==='/api/gestao/me'){const actor=gestaoActor(s);if(!actor||actor.type!=='admin_geral')return send(res,401,{error:'Sessão da Gestão não encontrada neste servidor. Entre de novo com celular ou e-mail + senha.'});return send(res,200,{...serverTime(),actor:actorPayload(actor)})}
  if(req.method==='GET'&&p==='/api/availability'){const lat=u.searchParams.get('lat'),lng=u.searchParams.get('lng'),cat=u.searchParams.get('category')||undefined;const searchQ=u.searchParams.get('q')||u.searchParams.get('search');let city=await resolveCitySearch(searchQ,u.searchParams.get('city'),u.searchParams.get('uf')||u.searchParams.get('state'),u.searchParams.get('city_code'));
    if(lat!==null&&lng!==null&&!searchQ&&!u.searchParams.get('city'))city=await savePassengerCurrentCity(s.uid,+lat,+lng,city);
    if(!city){const me=db.prepare('SELECT current_city,current_uf,current_city_code FROM passengers WHERE id=?').get(s.uid);city=me?cityIdentity(me):null}
    const searching=!!(searchQ||u.searchParams.get('city')||u.searchParams.get('uf')||u.searchParams.get('state'));
    return send(res,200,availabilitySummary(searching?null:(lat===null?null:+lat),searching?null:(lng===null?null:+lng),cat,city,s.role==='passenger'&&!searching))}
  if(req.method==='GET'&&p==='/api/driver/me'){if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);if(!d)return send(res,401,{error:'Cadastro não encontrado neste servidor. Entre de novo com celular ou e-mail + senha.'});return send(res,200,{...serverTime(),user:pubDriver(d),signup_fee:await pubDriverSignupFee(d),busy:driverBusy(s.uid),active_service:driverActiveService(s.uid),available:driverAvailable(d),disponibilidade:driverAvailabilityInfo(d),connector:connectorAck(d)})}
  if(req.method==='GET'&&p==='/api/driver/notifications'){if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});const count=db.prepare('SELECT COUNT(*) c FROM driver_push_subscriptions WHERE driver_id=? AND enabled=1').get(s.uid).c;return send(res,200,{ok:true,enabled:count>0,subscriptions:count,public_key:vapidKeys().publicKey,web_push:true,custo:false,note:'Com notificações ligadas, motorista aprovado offline perto da chamada recebe aviso para tocar INICIAR. Offline não aceita corrida.'})}
  if(req.method==='POST'&&p==='/api/driver/notifications/subscribe'){const b=await body(req);if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});const sub=b.subscription||b;if(!validPushSubscription(sub))return send(res,400,{error:'Assinatura de notificação inválida neste aparelho.'});const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);if(!d)return send(res,401,{error:'Cadastro de motorista não encontrado.'});const t=now();db.prepare(`INSERT INTO driver_push_subscriptions(driver_id,endpoint,p256dh,auth,enabled,created_at,updated_at) VALUES(?,?,?,?,1,?,?) ON CONFLICT(endpoint) DO UPDATE SET driver_id=excluded.driver_id,p256dh=excluded.p256dh,auth=excluded.auth,enabled=1,updated_at=excluded.updated_at,last_error=NULL`).run(s.uid,String(sub.endpoint),String(sub.keys.p256dh),String(sub.keys.auth),t,t);let locationSaved=false;if(validGps(b.lat,b.lng)){db.prepare('UPDATE drivers SET lat=?,lng=?,loc_at=?,last_seen_at=? WHERE id=?').run(+b.lat,+b.lng,t,t,s.uid);locationSaved=true}scheduleDbBackup(500);return send(res,200,{ok:true,enabled:true,location_saved:locationSaved,note:locationSaved?'Notificações ligadas. Se estiver offline e perto de uma chamada, avisamos para você tocar INICIAR.':'Notificações ligadas. Ligue o GPS para sabermos se a chamada está perto de você.'})}
  if(req.method==='POST'&&p==='/api/driver/notifications/unsubscribe'){const b=await body(req);if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});if(b.endpoint)db.prepare('DELETE FROM driver_push_subscriptions WHERE driver_id=? AND endpoint=?').run(s.uid,String(b.endpoint));else db.prepare('DELETE FROM driver_push_subscriptions WHERE driver_id=?').run(s.uid);scheduleDbBackup(500);return send(res,200,{ok:true,enabled:false,note:'Notificações desligadas neste aparelho.'})}
  if(req.method==='GET'&&p==='/api/driver/signup-fee'){if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);return send(res,200,{...serverTime(),signup_fee:await pubDriverSignupFee(d)})}
  if(req.method==='POST'&&p==='/api/driver/signup-fee/paid'){if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});const fb=await body(req);if(idemReplay(req,res,'driver:'+s.uid+':signup-fee-paid',fb))return;let d=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);if(driverSignupFeePending(d))db.prepare("UPDATE drivers SET signup_fee_status='pago',signup_fee_paid_at=?,signup_fee_paid_by='motorista' WHERE id=?").run(now(),s.uid);d=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);return send(res,200,{ok:true,signup_fee:await pubDriverSignupFee(d),note:'Taxa de cadastro registrada como paga. A central pode conferir/reabrir se o Pix não cair.'})}
  if(req.method==='GET'&&p==='/api/passenger/me'){if(s.role!=='passenger')return send(res,403,{error:'Só passageiro.'});const user=db.prepare('SELECT * FROM passengers WHERE id=?').get(s.uid);if(!user)return send(res,401,{error:'Cadastro não encontrado neste servidor.'});const pend=passengerPendingPayment(s.uid);return send(res,200,{...serverTime(),user:{...pubPassenger(user),inadimplente:!!pend,pagamento_pendente:pend},pagamento_pendente:pend})}
  if(req.method==='POST'&&p==='/api/driver/availability'){const b=await body(req);if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);
    if(b.online){if(!validGps(b.lat,b.lng))return send(res,400,{error:'GPS obrigatório do motorista: para ficar online, ligue o GPS do celular.'});if(d.status!=='aprovado'||!d.vehicle_approved)return send(res,403,{error:'Você ainda aguarda aprovação da Gestão/veículo para receber chamadas.',user:pubDriver(d),signup_fee:await pubDriverSignupFee(d),...serverTime()});if(driverSignupFeeOverdue(d))return send(res,403,{error:'Taxa de cadastro de '+fmtMoneyBR(DRIVER_SIGNUP_FEE)+' vencida (prazo de '+DRIVER_SIGNUP_FEE_DAYS+' dias). Pague pelo link de pagamento para voltar a receber chamadas.',user:pubDriver(d),signup_fee:await pubDriverSignupFee(d),...serverTime()});const od=driverOverdueClosing(s.uid);if(od)return send(res,403,{error:'Inadimplente: comissão do dia '+od.day.split('-').reverse().join('/')+' vencida ('+fmtMoneyBR(od.amount_due)+'). Pague o Pix do fechamento para liberar o acesso às corridas.',closing:await pubClosing(od)})}
    let updated=setDriverAvailability(s.uid,!!b.online,b.lat,b.lng,b.speed_kmh??(b.speed!=null?+b.speed*3.6:null),b.heading,{gpsAt:b.gps_at});if(b.online)updated=await Promise.race([saveDriverCurrentCity(s.uid,b.lat,b.lng),new Promise(r=>setTimeout(()=>r(updated),1200))]);return send(res,200,{ok:true,...serverTime(),user:pubDriver(updated),busy:driverBusy(s.uid),available:driverAvailable(updated),disponibilidade:driverAvailabilityInfo(updated),connector:connectorAck(updated)})} // v79: geocode reverso não trava disponibilidade
  if(req.method==='POST'&&p==='/api/location'){const b=await body(req);
    if(s.role==='driver'){const presenceOnly=!!(b.online&&b.heartbeat&&b.presence_only);if(b.online&&!presenceOnly&&!validGps(b.lat,b.lng))return send(res,400,{error:'GPS obrigatório do motorista: para ficar online, ligue o GPS do celular.'});const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);if(b.online&&(d.status!=='aprovado'||!d.vehicle_approved))return send(res,403,{error:'Você ainda aguarda aprovação da Gestão/veículo para receber chamadas.'});if(b.online&&driverSignupFeeOverdue(d))return send(res,403,{error:'Taxa de cadastro vencida (prazo de '+DRIVER_SIGNUP_FEE_DAYS+' dias). Pague pelo link de pagamento para voltar a receber chamadas.',signup_fee:await pubDriverSignupFee(d)});if(b.online&&driverOverdueClosing(s.uid))return send(res,403,{error:'Inadimplente: pague a comissão do fechamento vencido para voltar a receber corridas.'});let updated=setDriverAvailability(s.uid,!!b.online,b.lat,b.lng,b.speed_kmh??(b.speed!=null?+b.speed*3.6:null),b.heading,{gpsAt:b.gps_at,presenceOnly});const taximeter=(b.online&&!presenceOnly)?updateTaximeter(s.uid,b.lat,b.lng):null;if(b.online&&!presenceOnly)updated=await Promise.race([saveDriverCurrentCity(s.uid,b.lat,b.lng),new Promise(r=>setTimeout(()=>r(updated),1200))]);return send(res,200,{ok:true,...serverTime(),user:pubDriver(updated),available:driverAvailable(updated),disponibilidade:driverAvailabilityInfo(updated),connector:connectorAck(updated),taximeter})}
    if(s.role==='passenger'){const t=now();let city=null;if(Number.isFinite(+b.lat)&&Number.isFinite(+b.lng)){db.prepare('UPDATE passengers SET lat=?,lng=?,loc_at=?,last_seen_at=? WHERE id=?').run(+b.lat,+b.lng,t,t,s.uid);city=await savePassengerCurrentCity(s.uid,+b.lat,+b.lng,{city:b.city,uf:b.uf,code:b.city_code});{const ar=db.prepare("SELECT * FROM rides WHERE passenger_id=? AND status='em_viagem' ORDER BY id DESC").get(s.uid);if(ar)recordRideMovement(ar,+b.lat,+b.lng,'passageiro')}}else db.prepare('UPDATE passengers SET last_seen_at=? WHERE id=?').run(t,s.uid);return send(res,200,{ok:true,...serverTime(),availability:availabilitySummary(b.lat,b.lng,undefined,city)})}
    return send(res,403,{error:'Localização só do passageiro ou do motorista, cada um na sua área.',code:'cross_service_forbidden'})}
  if(req.method==='GET'&&p==='/api/driver/closings'){if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});processDailyClosings();
    const rows=db.prepare('SELECT * FROM driver_daily_closings WHERE driver_id=? ORDER BY day DESC LIMIT 30').all(s.uid);
    const closings=[];for(const c of rows)closings.push(await pubClosing(c));
    return send(res,200,{...serverTime(),closings,inadimplente:closings.some(c=>c.status==='inadimplente'),em_tolerancia:closings.some(c=>c.status==='tolerancia'),pendente:closings.some(c=>c.pendente),
      note:'O dia fecha à 00h. O Pix do repasse diário total de 17% (plataforma/parceiro + fundo de garantia 5% + jurídico 2%) vence às 10h do dia seguinte. Não pagou até às 10h: tolerância até às 12h ainda trabalhando; depois das 12h trava total até pagar. Pagou: libera na hora.'})}
  const closingPaid=p.match(/^\/api\/driver\/closings\/(\d+)\/paid$/);
  if(req.method==='POST'&&closingPaid){if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});const cb=await body(req);
    if(idemReplay(req,res,'driver:'+s.uid+':closing:'+closingPaid[1]+':paid',cb))return;
    processDailyClosings();
    const c=db.prepare('SELECT * FROM driver_daily_closings WHERE id=? AND driver_id=?').get(+closingPaid[1],s.uid);
    if(!c)return send(res,404,{error:'Fechamento não encontrado.'});
    if(c.status==='pago')return idemSend(req,res,'driver:'+s.uid+':closing:'+c.id+':paid',cb,200,{ok:true,closing:await pubClosing(c),note:'Comissão já estava paga. Acesso liberado.'});
    if(c.day>=daySP(now())&&c.amount_due>0)return send(res,409,{error:'O fechamento de hoje ainda está aberto (fecha à 00h). Pague amanhã até às 10h, com tolerância até às 12h — pagar agora não fecha o resto do dia.',code:'closing_day_open',closing:await pubClosing(c)});
    db.prepare("UPDATE driver_daily_closings SET status='pago',paid_at=?,paid_by='motorista',updated_at=? WHERE id=?").run(now(),now(),c.id);
    return idemSend(req,res,'driver:'+s.uid+':closing:'+c.id+':paid',cb,200,{ok:true,closing:await pubClosing(db.prepare('SELECT * FROM driver_daily_closings WHERE id=?').get(c.id)),
      note:'Pagamento registrado e acesso às corridas liberado. A Gestão confere o Pix e pode reabrir se não cair.'})}
  if(req.method==='POST'&&p==='/api/driver/settings'){const b=await body(req);if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});const cat=['moto','economico','executivo','viagem','entrega','todos'].includes(b.category)?b.category:null;if(b.category&&!cat)return send(res,400,{error:'Categoria inválida.'});if(b.pix_key&&!validPixKey(b.pix_key))return send(res,400,{error:'Chave Pix inválida.'});const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);let catFinal=cat;if(cat){const el=driverCategoryEligibility({vehicle_type:d.vehicle_type,vehicle:d.vehicle,category:cat,executive_terms_accepted:b.executive_terms_accepted??d.executive_terms_accepted},d.vehicle_year);catFinal=el.category;if(cat==='executivo'&&catFinal!=='executivo')return send(res,400,{error:'Executive bloqueado: só carro até 15 anos, modelo adequado e aceite dos termos. Carro com mais de 15 anos fica só no Up Economic/popular.'});if(d.vehicle_type==='moto'&&cat!=='moto')return send(res,400,{error:'Documento de moto: somente modo Up Moto.'})}db.prepare('UPDATE drivers SET category=COALESCE(?,category),pix_key=COALESCE(?,pix_key),pix_bank=COALESCE(?,pix_bank),pix_name=COALESCE(?,pix_name) WHERE id=?').run(catFinal,b.pix_key||null,b.pix_bank||null,b.pix_name||null,s.uid);const u=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);return send(res,200,{ok:true,user:pubDriver(u),signup_fee:await pubDriverSignupFee(u),note:'Configurações do motorista salvas.'})}

  if(req.method==='POST'&&p==='/api/driver/documents/resubmit'){if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});
    const b=await body(req);const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);if(!d)return send(res,404,{error:'Motorista não encontrado.'});
    if(d.status==='aprovado')return send(res,409,{error:'Cadastro já aprovado; não há documentos pendentes para reenviar.'});
    const note=cleanText(b.note||b.observacao||b.documents_note||'',500);
    const year=b.vehicle_year?parseInt(b.vehicle_year,10):null;
    db.prepare(`UPDATE drivers SET status='pendente',vehicle_approved=0,online=0,documents_resubmitted_at=?,documents_resubmit_note=?,
      cnh_number=COALESCE(NULLIF(?,''),cnh_number),cnh_category=COALESCE(NULLIF(?,''),cnh_category),cnh_validity=COALESCE(NULLIF(?,''),cnh_validity),cnh_ear=COALESCE(NULLIF(?,''),cnh_ear),
      vehicle=COALESCE(NULLIF(?,''),vehicle),plate=COALESCE(NULLIF(?,''),plate),vehicle_year=COALESCE(?,vehicle_year),
      vehicle_color=COALESCE(NULLIF(?,''),vehicle_color),document_color=COALESCE(NULLIF(?,''),document_color),
      insurance=CASE WHEN ? IS NULL THEN insurance ELSE ? END,ac=CASE WHEN ? IS NULL THEN ac ELSE ? END,
      vehicle_good_condition=CASE WHEN ? IS NULL THEN vehicle_good_condition ELSE ? END,
      inspection_sticker_current=CASE WHEN ? IS NULL THEN inspection_sticker_current ELSE ? END WHERE id=?`)
      .run(now(),note||null,String(b.cnh_number||'').replace(/\D/g,''),cleanText(b.cnh_category,20),cleanText(b.cnh_validity,30),cleanText(b.cnh_ear,30),
        cleanText(b.vehicle,80),normPlate(b.plate).slice(0,10),Number.isFinite(year)?year:null,cleanPlace(b.vehicle_color,40),cleanPlace(b.document_color,40),
        b.insurance==null?null:(b.insurance?1:0),b.insurance?1:0,b.ac==null?null:(b.ac?1:0),b.ac?1:0,
        b.vehicle_good_condition==null?null:(b.vehicle_good_condition?1:0),b.vehicle_good_condition?1:0,
        b.inspection_sticker_current==null?null:(b.inspection_sticker_current?1:0),b.inspection_sticker_current?1:0,s.uid);
    const u=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);
    return send(res,200,{ok:true,user:pubDriver(u),revisao:driverReviewInfo(u),note:'Documentos reenviados. Seu cadastro voltou para análise da Gestão, sem apagar seus dados.'})}
  if(req.method==='POST'&&p==='/api/driver/pix'){const b=await body(req);if(s.role!=='driver')return send(res,403,{error:'Só motorista.'});if(!validPixKey(b.pix_key))return send(res,400,{error:'Chave Pix inválida.'});db.prepare('UPDATE drivers SET pix_key=?,pix_bank=?,pix_name=? WHERE id=?').run(b.pix_key,b.pix_bank||null,b.pix_name||null,s.uid);return send(res,200,{ok:true})}
  const validPhoto=v=>!v||validImageData(v);
  if(req.method==='POST'&&p==='/api/food/menu/bulk'){const b=await body(req);if(s.role!=='restaurant')return send(res,403,{error:'Só restaurante.'});const items=(b.items||[]).filter(i=>i&&String(i.name||'').trim()&&+i.price>0).slice(0,200);if(!items.length)return send(res,400,{error:'Nenhum item válido: confira nome e preço de venda.'});for(const i of items)if(!validPhoto(i.photo))return send(res,400,{error:'Foto ilustrada inválida ou grande demais.'});
    const ins=db.prepare('INSERT INTO food_menu_items(restaurant_id,name,description,price,photo,created_at) VALUES(?,?,?,?,?,?)');let created=0;for(const i of items){ins.run(s.uid,cleanText(i.name,120),cleanText(i.description,300),money(+i.price),i.photo||null,now());created++}
    return send(res,201,{ok:true,created,plataforma_pct:5,note:'Catálogo digital criado e editável. Plataforma fica só com 5% da comida; restaurante recebe 95% líquido; taxa de entrega separada ao entregador.'})}
  if(req.method==='POST'&&p==='/api/food/menu'){const b=await body(req);if(s.role!=='restaurant')return send(res,403,{error:'Só restaurante.'});if(!b.name||!(+b.price>0))return send(res,400,{error:'Nome e preço de venda do item.'});if(!validPhoto(b.photo))return send(res,400,{error:'Foto ilustrada inválida ou grande demais.'});const info=db.prepare('INSERT INTO food_menu_items(restaurant_id,name,description,price,photo,created_at) VALUES(?,?,?,?,?,?)').run(s.uid,cleanText(b.name,120),cleanText(b.description,300),money(+b.price),b.photo||null,now());const item=db.prepare('SELECT * FROM food_menu_items WHERE id=?').get(info.lastInsertRowid);return send(res,201,{item:{...item,plataforma_5:money(item.price*.05),liquido_restaurante:money(item.price*.95)}})}
  if((req.method==='PUT'||req.method==='PATCH')&&p==='/api/food/menu'){const b=await body(req);if(s.role!=='restaurant')return send(res,403,{error:'Só restaurante.'});const item=db.prepare('SELECT * FROM food_menu_items WHERE id=? AND restaurant_id=?').get(+b.id,s.uid);if(!item)return send(res,404,{error:'Item não encontrado.'});if(b.photo!==undefined&&!validPhoto(b.photo))return send(res,400,{error:'Foto ilustrada inválida ou grande demais.'});db.prepare('UPDATE food_menu_items SET name=?,description=?,price=?,photo=?,active=? WHERE id=?').run(b.name||item.name,b.description??item.description,b.price!==undefined?money(+b.price):item.price,b.photo===undefined?item.photo:b.photo,b.active===undefined?item.active:(b.active?1:0),item.id);return send(res,200,{item:db.prepare('SELECT * FROM food_menu_items WHERE id=?').get(item.id)})}
  if(req.method==='POST'&&p==='/api/food/orders'){const b=await body(req);if(s.role!=='passenger')return send(res,403,{error:'Só cliente pede no Up Food, Up Delivery ou Up Shopping.'});
    if(idemReplay(req,res,'passenger:'+s.uid+':food-order-create',b))return;const rest=db.prepare("SELECT * FROM food_restaurants WHERE id=? AND status='aprovado'").get(+b.restaurant_id);if(!rest)return send(res,404,{error:'Loja/estabelecimento não aprovado/encontrado.'});let cat=['moto','economico','executivo'].includes(b.category)?b.category:'moto';if(!Number.isFinite(+b.lat)||!Number.isFinite(+b.lng)||b.lat===null||b.lng===null)return send(res,400,{error:'Ligue o GPS do cliente para calcular a distância da entrega.'});if(!Number.isFinite(+rest.lat)||!Number.isFinite(+rest.lng)||rest.lat===null||rest.lng===null)return send(res,409,{error:'Loja/estabelecimento ainda não salvou endereço/GPS. A entrega Up Delivery precisa da distância loja → cliente.'});
    let items=[],itemsTotal=0;for(const it of(b.items||[])){const mi=db.prepare('SELECT * FROM food_menu_items WHERE id=? AND restaurant_id=? AND active=1').get(+it.id,rest.id);if(!mi)return send(res,400,{error:'Item inválido.'});const qty=Math.max(1,+it.qty||1);items.push({id:mi.id,name:mi.name,price:mi.price,qty});itemsTotal+=mi.price*qty}
    if(!items.length)return send(res,400,{error:'Carrinho vazio.'});itemsTotal=money(itemsTotal);if(itemsTotal<FOOD_MIN_ORDER)return send(res,400,{error:'Pedido mínimo de R$ 19,90 em comida (antes da entrega). Faltam '+fmtMoneyBR(money(FOOD_MIN_ORDER-itemsTotal))+' para fechar o pedido.',min_order:FOOD_MIN_ORDER,items_total:itemsTotal,falta:money(FOOD_MIN_ORDER-itemsTotal)});const itemsCount=items.reduce((a,i)=>a+i.qty,0);const delivery=await foodDeliveryQuote(rest,cat,+b.lat,+b.lng,itemsCount,b.city,b.uf,b.address);cat=delivery.category;const fee=delivery.fee;const cli=db.prepare('SELECT * FROM passengers WHERE id=?').get(s.uid);const discount=(cli.food_discount_restaurant_id===rest.id)?money(Math.min(cli.food_discount||0,itemsTotal)):0;const payment=['pix','cartao','dinheiro'].includes(b.payment_method)?b.payment_method:'pix';const total=money(itemsTotal-discount+fee);const foodBase=money(Math.max(0,itemsTotal-discount));const platformShare=money(foodBase*.05);const restaurantNet=money(foodBase-platformShare);if(discount)db.prepare('UPDATE passengers SET food_discount=0,food_discount_restaurant_id=NULL WHERE id=?').run(s.uid);
    const payload=(payment==='pix'&&rest.pix_key)?pixPayload({key:rest.pix_key,name:rest.pix_name||rest.name,city:rest.city,amount:total,description:'Pedido Up Food Up Top',txid:'FOOD'+Date.now()}):null;
    const info=db.prepare('INSERT INTO food_orders(passenger_id,restaurant_id,category,status,items,items_total,discount,delivery_fee,delivery_km,items_count,delivery_base,delivery_km_extra,delivery_items_extra,delivery_extra_item_pct,delivery_route_count,delivery_route_kms,delivery_route_fees,delivery_route_avg_km,delivery_route_source,total,payment_method,platform_share,restaurant_net,address,lat,lng,pix_payload,queue,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(s.uid,rest.id,cat,'pendente_restaurante',JSON.stringify(items),itemsTotal,discount,fee,delivery.km,itemsCount,delivery.base,delivery.km_extra,delivery.items_extra,delivery.extra_item_pct,delivery.route_count,JSON.stringify(delivery.route_kms),JSON.stringify(delivery.route_fees),delivery.route_avg_km,delivery.route_source,total,payment,platformShare,restaurantNet,b.address||'',+b.lat,+b.lng,payload,JSON.stringify(foodDriverQueue(+rest.lat,+rest.lng,cat)),now());
    const order=db.prepare('SELECT * FROM food_orders WHERE id=?').get(info.lastInsertRowid);const qr=await pixQr(payload);
    if(payload)db.prepare('INSERT INTO food_order_messages(order_id,sender,sender_id,text,kind,payload,created_at) VALUES(?,?,?,?,?,?,?)').run(order.id,'sistema',0,`Pix ${total.toFixed(2)} para ${rest.name}: escaneie o QR Code ou copie e cole no seu banco.`,'pix',JSON.stringify({pix_payload:payload,amount:total,qr}),now());
    return idemSend(req,res,'passenger:'+s.uid+':food-order-create',b,201,{order:pubFoodOrder(order,s),pix_payload:payload,pix_qr:qr})}
  if(req.method==='GET'&&p==='/api/food/orders/mine'){processAllFoodDeliveryQueues();let rows;
    if(s.role==='passenger')rows=db.prepare('SELECT * FROM food_orders WHERE passenger_id=? ORDER BY id DESC LIMIT 30').all(s.uid);
    else if(s.role==='restaurant')rows=db.prepare('SELECT * FROM food_orders WHERE restaurant_id=? ORDER BY id DESC LIMIT 30').all(s.uid);
    else if(s.role==='driver')rows=db.prepare('SELECT * FROM food_orders WHERE driver_id=? ORDER BY id DESC LIMIT 30').all(s.uid);
    else if(s.role==='gestao')rows=db.prepare('SELECT * FROM food_orders ORDER BY id DESC LIMIT 50').all();
    else return send(res,403,{error:'Sem acesso a pedidos.'});
    return send(res,200,{orders:rows.map(o=>pubFoodOrder(o,s))})}
  const foodMatch=p.match(/^\/api\/food\/orders\/(\d+)\/(accept-restaurant|reject-restaurant|call-delivery|accept-delivery|reject-delivery|start|finish|confirm-return|messages|pix-confirm)$/);
  if(foodMatch){const id=+foodMatch[1],act=foodMatch[2];let order=db.prepare('SELECT * FROM food_orders WHERE id=?').get(id);if(!order)return send(res,404,{error:'Pedido não encontrado.'});const b=req.method==='POST'?await body(req):{};
    if(act==='messages'){
      const driverAccepted=['aceito_entregador','em_entrega','retornando_estabelecimento','finalizado'].includes(order.status);
      const participant=(s.role==='passenger'&&order.passenger_id===s.uid)||(s.role==='restaurant'&&order.restaurant_id===s.uid)||(s.role==='driver'&&order.driver_id===s.uid&&driverAccepted)||canGestaoFood(s,order);
      if(!participant)return send(res,403,{error:s.role==='driver'&&order.driver_id===s.uid?'Chat abre depois que o entregador aceitar a entrega.':'Chat só para participantes do pedido e Gestão autorizada.'});
      if(req.method==='GET')return send(res,200,{...serverTime(),messages:db.prepare('SELECT * FROM food_order_messages WHERE order_id=? ORDER BY id').all(id).map(m=>({...m,created_at_br:fmtBR(m.created_at)}))});
      const text=String(b.text||'').trim().slice(0,500);if(!text)return send(res,400,{error:'Digite uma mensagem.'});
      if(idemReplay(req,res,s.role+':'+s.uid+':food-chat:'+id,b))return;
      const mi=db.prepare('INSERT INTO food_order_messages(order_id,sender,sender_id,text,created_at) VALUES(?,?,?,?,?)').run(id,s.role,s.uid,text,now());
      return idemSend(req,res,s.role+':'+s.uid+':food-chat:'+id,b,201,{ok:true,message_id:Number(mi.lastInsertRowid)})}
    if(act==='accept-restaurant'){if(s.role!=='restaurant'||order.restaurant_id!==s.uid||order.status!=='pendente_restaurante')return send(res,403,{error:'Pedido não é seu.'});const prep=Math.min(120,Math.max(0,b.prep_minutes==null||b.prep_minutes==='' ?15:Math.round(+b.prep_minutes)||0));const readyAt=new Date(Date.now()+prep*60000).toISOString();db.prepare("UPDATE food_orders SET status='fila_entrega_programada',prep_minutes=?,accepted_restaurant_at=?,ready_at=?,pickup_target_at=?,pickup_deadline_at=?,delivery_called_at=?,delivery_rejected_driver_ids='[]',queue='[]',driver_id=NULL WHERE id=?").run(prep,now(),readyAt,readyAt,new Date(Date.now()+(prep+FOOD_PICKUP_LIMIT_MIN)*60000).toISOString(),now(),id);order=processFoodDeliveryQueue(db.prepare('SELECT * FROM food_orders WHERE id=?').get(id),{force:prep===0});const pub=pubFoodOrder(order);return send(res,200,{order:pub,note:order.driver_id?'Pedido aceito e entregador acionado: coleta no estabelecimento em até 15 minutos.':'Pedido aceito, pronto em '+prep+' min e lançado na fila de entrega programada. O entregador livre mais próximo será chamado em tempo de chegar para a coleta quando ficar pronto (chamada estimada '+(pub.delivery_dispatch_estimate_at_br||'na hora de ficar pronto')+'), sem ficar esperando.'})}
    if(act==='call-delivery'){if(s.role!=='restaurant'||order.restaurant_id!==s.uid||!['preparando','aceito_restaurante','fila_entrega_programada','sem_entregador'].includes(order.status))return send(res,403,{error:'Só o estabelecimento aciona o entregador, depois de aceitar/preparar o pedido.'});const rest=db.prepare('SELECT * FROM food_restaurants WHERE id=?').get(order.restaurant_id);if(!rest||rest.lat==null||rest.lng==null)return send(res,409,{error:'Salve o endereço/GPS do estabelecimento para acionar o entregador mais próximo.'});const readyNow=b.ready_now===true||b.ready_now==='true'||+b.prep_minutes===0;let prep=order.prep_minutes||15,readyAt=order.ready_at;if(readyNow){prep=0;readyAt=now()}else if(b.prep_minutes){prep=Math.min(120,Math.max(1,Math.round(+b.prep_minutes)||15));readyAt=new Date(Date.now()+prep*60000).toISOString()}if(!readyAt)readyAt=new Date(Date.now()+prep*60000).toISOString();db.prepare("UPDATE food_orders SET status='fila_entrega_programada',prep_minutes=?,ready_at=?,pickup_target_at=?,delivery_called_at=?,delivery_rejected_driver_ids='[]',queue='[]',driver_id=NULL WHERE id=?").run(prep,readyAt,readyAt,now(),id);order=processFoodDeliveryQueue(db.prepare('SELECT * FROM food_orders WHERE id=?').get(id),{force:readyNow||new Date(readyAt).getTime()<=Date.now()});const pub=pubFoodOrder(order);return send(res,200,{order:pub,note:order.driver_id?'Entregador mais próximo acionado: coleta no estabelecimento em até 15 minutos.':(order.status==='sem_entregador'?'Nenhum entregador livre agora; o pedido continua na fila e o próximo livre mais próximo será chamado.':'Pedido na fila de entrega programada: pronto às '+(pub.ready_at_br||'')+'; o entregador mais próximo será chamado em tempo de chegar para a coleta (estimado '+(pub.delivery_dispatch_estimate_at_br||'')+').')})}
    if(act==='reject-restaurant'){if(s.role!=='restaurant'||order.restaurant_id!==s.uid)return send(res,403,{error:'Pedido não é seu.'});if(order.discount)db.prepare('UPDATE passengers SET food_discount=?,food_discount_restaurant_id=? WHERE id=?').run(order.discount,order.restaurant_id,order.passenger_id);db.prepare("UPDATE food_orders SET status='recusado_restaurante' WHERE id=?").run(id)}
    if(act==='accept-delivery'){if(s.role!=='driver'||order.driver_id!==s.uid||order.status!=='chamando_entregador')return send(res,403,{error:'Chamada não é sua.'});
      const drv=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);
      const serveErr=driverServeError(drv,order.category,'food');if(serveErr){const moved=nextFoodDriver(order);return send(res,403,{error:serveErr,order:pubFoodOrder(moved,s)})}
      const busySvc=driverActiveService(s.uid,{type:'entrega',id});if(busySvc)return send(res,409,{error:'Você já está em um serviço ('+(busySvc.type==='corrida'?'corrida':'entrega')+'). Um serviço por vez: termine o atual para aceitar outro.',active_service:busySvc});
      if(!driverFreshGps(drv))return send(res,403,{error:'Você está offline ou sem GPS atualizado. Fique online para aceitar.'});db.prepare("UPDATE food_orders SET status='aceito_entregador' WHERE id=?").run(id);bumpDriverStat(s.uid,'calls_accepted');if(order.order_kind==='encomenda'&&order.payment_method==='pix'&&drv.pix_key){const payload=pixPayload({key:drv.pix_key,name:drv.pix_name||drv.name,city:drv.city,amount:order.total,description:'Encomenda Up Delivery',txid:'DELIVERY'+order.id});const qr=await pixQr(payload);db.prepare('INSERT INTO food_order_messages(order_id,sender,sender_id,text,kind,payload,created_at) VALUES(?,?,?,?,?,?,?)').run(id,'sistema',0,'Pix da entrega para o entregador: escaneie o QR Code ou copie e cole no seu banco.','pix',JSON.stringify({pix_payload:payload,amount:order.total,qr}),now())}}
    if(act==='reject-delivery'){if(s.role!=='driver'||order.driver_id!==s.uid||order.status!=='chamando_entregador')return send(res,403,{error:'Chamada não é sua ou já foi encerrada.'});bumpDriverStat(s.uid,'calls_rejected');const rej=[...new Set([...foodRejectedIds(order),s.uid])];db.prepare('UPDATE food_orders SET delivery_rejected_driver_ids=? WHERE id=?').run(JSON.stringify(rej),id);order=nextFoodDriver(db.prepare('SELECT * FROM food_orders WHERE id=?').get(id));if(!order.driver_id)order=processFoodDeliveryQueue(order);return send(res,200,{order:pubFoodOrder(order)})}
    if(act==='start'){if(s.role!=='driver'||order.driver_id!==s.uid||order.status!=='aceito_entregador')return send(res,409,{error:'Coleta só depois de aceitar a entrega.'});
      const drv=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);
      const serveErr=driverServeError(drv,order.category,'food');if(serveErr)return send(res,403,{error:serveErr});
      const rest=order.restaurant_id?db.prepare('SELECT lat,lng FROM food_restaurants WHERE id=?').get(order.restaurant_id):null;
      const proxErr=startProximityError(drv,order.order_kind==='encomenda'?order.pickup_lat:(rest&&rest.lat),order.order_kind==='encomenda'?order.pickup_lng:(rest&&rest.lng));
      if(proxErr)return send(res,403,{error:proxErr,code:'driver_too_far'});
      db.prepare("UPDATE food_orders SET status='em_entrega',collected_at=? WHERE id=?").run(now(),id)}
    if(act==='finish'){if(s.role!=='driver'||order.driver_id!==s.uid)return send(res,403,{error:'Entrega não é sua.'});
      if(idemReplay(req,res,'driver:'+s.uid+':food-finish:'+id,b))return;
      if(['finalizado','retornando_estabelecimento'].includes(order.status))return idemSend(req,res,'driver:'+s.uid+':food-finish:'+id,b,200,{order:pubFoodOrder(order,s),note:'Entrega já finalizada; repetição sem reaplicar cashback.'});
      if(order.status!=='em_entrega')return send(res,409,{error:'Entrega só finaliza depois da coleta.'});const isParcel=order.order_kind==='encomenda';const earned=!isParcel&&order.items_total>=FOOD_CASHBACK_MIN?money(order.items_total*0.15):0;const needReturn=!isParcel&&['cartao','dinheiro'].includes(order.payment_method);if(needReturn){db.prepare("UPDATE food_orders SET status='retornando_estabelecimento',food_cashback_earned=?,delivered_at=? WHERE id=?").run(earned,now(),id);return send(res,200,{order:pubFoodOrder(db.prepare('SELECT * FROM food_orders WHERE id=?').get(id)),note:order.payment_method==='cartao'?'Entregue e pagamento recebido. Volte ao estabelecimento para deixar a maquininha; o estabelecimento confirma o retorno e aí você fica livre.':'Entregue e pagamento recebido. Volte ao estabelecimento para prestar contas; o estabelecimento confirma o retorno e aí você fica livre.'})}db.prepare("UPDATE food_orders SET status='finalizado',food_cashback_earned=?,delivered_at=?,finished_at=? WHERE id=?").run(earned,now(),now(),id);bumpDriverStat(order.driver_id,'services_finished');db.prepare('UPDATE passengers SET food_discount=?,food_discount_restaurant_id=? WHERE id=?').run(earned,earned?order.restaurant_id:null,order.passenger_id)}
    if(act==='confirm-return'){if(s.role!=='restaurant'||order.restaurant_id!==s.uid)return send(res,403,{error:'Retorno não é deste estabelecimento.'});
      if(order.status==='finalizado')return send(res,200,{order:pubFoodOrder(order,s),note:'Retorno já confirmado; repetição sem reaplicar cashback.'});
      if(order.status!=='retornando_estabelecimento')return send(res,403,{error:'Retorno não é deste estabelecimento ou já foi confirmado.'});const earned=order.food_cashback_earned||0;db.prepare("UPDATE food_orders SET status='finalizado',returned_at=?,finished_at=? WHERE id=?").run(now(),now(),id);bumpDriverStat(order.driver_id,'services_finished');db.prepare('UPDATE passengers SET food_discount=?,food_discount_restaurant_id=? WHERE id=?').run(earned,earned?order.restaurant_id:null,order.passenger_id);return send(res,200,{order:pubFoodOrder(db.prepare('SELECT * FROM food_orders WHERE id=?').get(id)),note:'Retorno confirmado (maquininha/dinheiro). Entrega finalizada e entregador livre para o próximo serviço.'})}
    if(act==='pix-confirm'){if(s.role!=='restaurant'||order.restaurant_id!==s.uid)return send(res,403,{error:'Pedido não é seu.'});
      if(idemReplay(req,res,'restaurant:'+s.uid+':food-pix-confirm:'+id,b))return;
      if(order.pix_status!=='confirmado')db.prepare("UPDATE food_orders SET pix_status='confirmado' WHERE id=?").run(id);
      return idemSend(req,res,'restaurant:'+s.uid+':food-pix-confirm:'+id,b,200,{order:pubFoodOrder(db.prepare('SELECT * FROM food_orders WHERE id=?').get(id),s)})}
    return send(res,200,{order:pubFoodOrder(db.prepare('SELECT * FROM food_orders WHERE id=?').get(id),s)})}
  if(req.method==='POST'&&p==='/api/rides'){const b=await body(req);if(s.role!=='passenger')return send(res,403,{error:'Só passageiro pede corrida.'});
    if(idemReplay(req,res,'passenger:'+s.uid+':ride-create',b))return;
    const pendPay=passengerPendingPayment(s.uid);
    if(pendPay)return send(res,403,{error:pendPay.orientacao,code:'passageiro_inadimplente',pagamento_pendente:pendPay,ride:pubRide(db.prepare('SELECT * FROM rides WHERE id=?').get(pendPay.ride_id),false,s)});
    const activeRide=activeRideForPassenger(s.uid);
    if(activeRide)return send(res,409,{error:'Você já tem uma corrida ativa. Acompanhe ou cancele antes de pedir outra.',code:'active_ride_exists',ride:pubRide(activeRide,false,s)});
    if(!getSet('fares')[b.category])return send(res,400,{error:'Categoria inválida.'});
    if(!validGps(b.olat,b.olng))return send(res,400,{error:'GPS obrigatório do passageiro: ligue o GPS/localização para pedir a corrida. A chamada é pelo GPS: de 0 a 15 segundos até 2 km, de 15 a 30 segundos até 5 km e de 30 segundos até 2 minutos (tempo máximo) até 15 km.'});
    if(!cleanText(b.dest,240))return send(res,400,{error:'Digite o destino para chamar.'});
    const payMethod=paymentMethod(b.payment_method);if(!payMethod)return send(res,400,{error:'Escolha a forma de pagamento: cartão, dinheiro ou Pix.'});
    const dc=await resolveDestination(b);const route=dc.lat!==null?await rideRouteQuote(+b.olat,+b.olng,dc.lat,dc.lng):{km:0};const km=route.km;const est=price(b.category,km);
    let originCity=null;try{originCity=await savePassengerCurrentCity(s.uid,+b.olat,+b.olng,{city:b.origin_city,uf:b.origin_uf,code:b.origin_city_code})}catch(e){}let ridePartner=null; // v81: chamada não trava por geocode de cidade
if(b.partner_id){ridePartner=db.prepare("SELECT * FROM partners WHERE id=? AND status='ativo'").get(+b.partner_id);if(!ridePartner)return send(res,400,{error:'Parceiro Up Top não encontrado/ativo.'})}
    const trustedCode=String(b.trusted_driver_code||b.preferred_driver_code||b.confianca_codigo||b.motorista_confianca||'').trim();const trustedDriver=trustedCode?trustedDriverByCode(trustedCode):null;if(trustedCode&&!trustedDriver)return send(res,400,{error:'Link de motorista de confiança não encontrado. Confira o link ou peça um novo ao motorista.'});
    const originLabel=await resolvePickupOrigin(b.origin,+b.olat,+b.olng);const info=db.prepare('INSERT INTO rides(passenger_id,category,status,origin,dest,olat,olng,dlat,dlng,est_km,est_price,queue,partner_id,preferred_driver_id,origin_city,origin_uf,origin_city_code,call_round,call_cycle,call_cycle_started_at,payment_method,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(s.uid,b.category,'buscando',originLabel,dc.display_name,+b.olat,+b.olng,dc.lat,dc.lng,money(km),est,'[]',ridePartner?ridePartner.id:null,trustedDriver?trustedDriver.id:null,originCity?originCity.city:null,originCity?originCity.uf||null:null,originCity?originCity.code||null:null,1,1,now(),payMethod,now());
    let ride=db.prepare('SELECT * FROM rides WHERE id=?').get(info.lastInsertRowid);recordRideEvent(ride,'chamada_criada',{actor_role:'passageiro',actor_id:s.uid,lat:+b.olat,lng:+b.olng,passenger_lat:+b.olat,passenger_lng:+b.olng});ride=await nextDriver(ride,{restart:true});if(['buscando','sem_motorista'].includes(ride.status)&&!ride.driver_id)notifyOfflineDriversForRide(ride).catch(e=>console.error('[push motorista]',e.message));const round=rideCallRound(ride);return idemSend(req,res,'passenger:'+s.uid+':ride-create',b,201,{...serverTime(),availability:availabilitySummary(+b.olat,+b.olng,b.category,originCity),ride:pubRide(ride,false,'passenger'),note:ride.driver_id?('Chamando na '+round+'ª rodada o motorista livre mais próximo pelas vias em até '+callRoundMaxKm(round)+' km de você ('+cityLabel(originCity)+' e cidade vizinha dentro do raio).'):('Nenhum motorista livre em até 15 km de '+cityLabel(originCity)+' agora. A chamada fica aguardando nesse raio — de 0 a 15 segundos até 2 km, 15 a 30 segundos até 5 km, 30 segundos até 2 minutos (tempo máximo) até 15 km, nunca além nem em região distante.')})}
  if(req.method==='GET'&&p==='/api/rides/mine'){await processRideCalls();let rows;
    if(s.role==='passenger')rows=db.prepare('SELECT * FROM rides WHERE passenger_id=? ORDER BY id DESC LIMIT 30').all(s.uid);
    else if(s.role==='driver')rows=db.prepare('SELECT * FROM rides WHERE driver_id=? ORDER BY id DESC LIMIT 30').all(s.uid);
    else if(s.role==='gestao')rows=db.prepare('SELECT * FROM rides ORDER BY id DESC LIMIT 50').all();
    else return send(res,403,{error:'Sem acesso a corridas.'});
    return send(res,200,{rides:rows.map(r=>pubRide(r,s.role==='gestao',s))})}
  if(req.method==='POST'&&p==='/api/scheduled-rides'){const b=await body(req);if(s.role!=='passenger')return send(res,403,{error:'Só passageiro agenda viagem.'});
    if(idemReplay(req,res,'passenger:'+s.uid+':scheduled-create',b))return;
    const when=new Date(b.scheduled_at||'');
    if(isNaN(when)||when.getTime()<=Date.now())return send(res,400,{error:'Escolha data e hora futuras para agendar a viagem.'});
    if(!validGps(b.olat,b.olng))return send(res,400,{error:'GPS obrigatório do passageiro: ligue o GPS/localização para agendar.'});if(!cleanText(b.dest,240))return send(res,400,{error:'Digite o destino para agendar.'});
    const payMethod=paymentMethod(b.payment_method);if(!payMethod)return send(res,400,{error:'Escolha a forma de pagamento: cartão, dinheiro ou Pix.'});
    const cat=getSet('fares')[b.category]?b.category:'economico';
    const dc=await resolveDestination(b);const route=dc.lat!==null?await rideRouteQuote(+b.olat,+b.olng,dc.lat,dc.lng):{km:0};const km=route.km;
    const originCity=await savePassengerCurrentCity(s.uid,+b.olat,+b.olng,{city:b.origin_city,uf:b.origin_uf,code:b.origin_city_code});const info=db.prepare('INSERT INTO scheduled_rides(passenger_id,category,origin,dest,olat,olng,dlat,dlng,est_km,est_price,scheduled_at,status,origin_city,origin_uf,origin_city_code,payment_method,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(s.uid,cat,await resolvePickupOrigin(b.origin,+b.olat,+b.olng),dc.display_name,+b.olat,+b.olng,dc.lat,dc.lng,money(km),price(cat,km),when.toISOString(),'agendada',originCity?originCity.city:null,originCity?originCity.uf||null:null,originCity?originCity.code||null:null,payMethod,now());
    const x=db.prepare('SELECT * FROM scheduled_rides WHERE id=?').get(info.lastInsertRowid);
    return idemSend(req,res,'passenger:'+s.uid+':scheduled-create',b,201,{...serverTime(),scheduled_ride:pubScheduledRide(x),note:'Viagem agendada e guardada no servidor. Na hora, com sua permissão, o aplicativo vibra/chama você; ao aceitar, seu GPS aciona o motorista livre mais próximo.'})}
  if(req.method==='GET'&&p==='/api/scheduled-rides/mine'){if(s.role!=='passenger')return send(res,403,{error:'Só passageiro.'});processScheduledRides();
    const rows=db.prepare("SELECT * FROM scheduled_rides WHERE passenger_id=? AND status IN('agendada','aguardando_confirmacao','chamada') ORDER BY scheduled_at").all(s.uid);
    return send(res,200,{...serverTime(),scheduled_rides:rows.map(pubScheduledRide),due:rows.filter(x=>x.status==='aguardando_confirmacao').map(pubScheduledRide)})}
  const schedMatch=p.match(/^\/api\/scheduled-rides\/(\d+)\/(accept|cancel)$/);
  if(req.method==='POST'&&schedMatch){if(s.role!=='passenger')return send(res,403,{error:'Só passageiro.'});processScheduledRides();
    const x=db.prepare('SELECT * FROM scheduled_rides WHERE id=? AND passenger_id=?').get(+schedMatch[1],s.uid);
    if(!x)return send(res,404,{error:'Viagem agendada não encontrada.'});
    const b=await body(req);
    if(schedMatch[2]==='cancel'){
      if(!['agendada','aguardando_confirmacao'].includes(x.status))return send(res,409,{error:'Viagem agendada já foi chamada/encerrada.'});
      db.prepare("UPDATE scheduled_rides SET status='cancelada',cancelled_at=? WHERE id=?").run(now(),x.id);
      return send(res,200,{ok:true,scheduled_ride:pubScheduledRide(db.prepare('SELECT * FROM scheduled_rides WHERE id=?').get(x.id))})}
    // aceitar na hora: GPS atual do passageiro + chamada automática ao mais próximo
    if(idemReplay(req,res,'passenger:'+s.uid+':scheduled-accept:'+x.id,b))return;
    if(x.status==='chamada'&&x.ride_id)return idemSend(req,res,'passenger:'+s.uid+':scheduled-accept:'+x.id,b,200,{...serverTime(),scheduled_ride:pubScheduledRide(x),ride:pubRide(db.prepare('SELECT * FROM rides WHERE id=?').get(x.ride_id),false,s)});
    const pendPay2=passengerPendingPayment(s.uid);
    if(pendPay2)return send(res,403,{error:pendPay2.orientacao,code:'passageiro_inadimplente',pagamento_pendente:pendPay2});
    const activeRide=activeRideForPassenger(s.uid);
    if(activeRide)return send(res,409,{error:'Você já tem uma corrida ativa.',code:'active_ride_exists',ride:pubRide(activeRide,false,s)});
    if(x.status!=='aguardando_confirmacao')return send(res,409,{error:'Ainda não chegou a hora da viagem agendada ('+fmtBR(x.scheduled_at)+').',scheduled_ride:pubScheduledRide(x)});
    if(!validGps(b.lat,b.lng))return send(res,400,{error:'GPS obrigatório do passageiro: ligue o GPS/localização atual para aceitar e chamar o motorista. A chamada é pelo GPS: de 0 a 15 segundos até 2 km, de 15 a 30 segundos até 5 km e de 30 segundos até 2 minutos (tempo máximo) até 15 km.'});const olat=+b.lat,olng=+b.lng;
    const route=validGps(x.dlat,x.dlng)?await rideRouteQuote(olat,olng,x.dlat,x.dlng):{km:0},km=route.km,est=price(x.category,km);
    const originCity=await savePassengerCurrentCity(s.uid,olat,olng,{city:b.origin_city||x.origin_city,uf:b.origin_uf||x.origin_uf,code:b.origin_city_code||x.origin_city_code});
    const info=db.prepare('INSERT INTO rides(passenger_id,category,status,origin,dest,olat,olng,dlat,dlng,est_km,est_price,queue,origin_city,origin_uf,origin_city_code,call_round,call_cycle,call_cycle_started_at,payment_method,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(s.uid,x.category,'buscando',await resolvePickupOrigin(x.origin,olat,olng),x.dest,olat,olng,x.dlat,x.dlng,money(km),est,'[]',originCity?originCity.city:null,originCity?originCity.uf||null:null,originCity?originCity.code||null:null,1,1,now(),paymentMethod(x.payment_method)||'pix',now());
    let ride=db.prepare('SELECT * FROM rides WHERE id=?').get(info.lastInsertRowid);recordRideEvent(ride,'chamada_criada',{actor_role:'passageiro',actor_id:s.uid,lat:olat,lng:olng,passenger_lat:olat,passenger_lng:olng,note:'viagem agendada'});ride=await nextDriver(ride,{restart:true});
    db.prepare("UPDATE scheduled_rides SET status='chamada',ride_id=?,accepted_at=?,olat=?,olng=? WHERE id=?").run(ride.id,now(),olat,olng,x.id);
    return idemSend(req,res,'passenger:'+s.uid+':scheduled-accept:'+x.id,b,201,{...serverTime(),scheduled_ride:pubScheduledRide(db.prepare('SELECT * FROM scheduled_rides WHERE id=?').get(x.id)),
      availability:availabilitySummary(olat,olng,x.category,originCity),ride:pubRide(ride,false,s),
      note:ride.driver_id?('Chamada automática pelo seu GPS: '+rideCallRound(ride)+'ª rodada, motorista livre mais próximo pelas vias em até '+callRoundMaxKm(rideCallRound(ride))+' km ('+cityLabel(originCity)+' e vizinha dentro do raio) acionado.'):('Nenhum motorista livre em até 15 km de '+cityLabel(originCity)+' agora. A chamada aguarda nesse raio — de 0 a 15 segundos até 2 km, 15 a 30 segundos até 5 km, 30 segundos até 2 minutos (tempo máximo) até 15 km, sem cair além/região distante.')})}
  const rideGet=p.match(/^\/api\/rides\/(\d+)$/);
  if(req.method==='GET'&&rideGet){await processRideCall(+rideGet[1]);const ride=db.prepare('SELECT * FROM rides WHERE id=?').get(+rideGet[1]);if(!ride)return send(res,404,{error:'Corrida não encontrada.'});const mine=(s.role==='passenger'&&ride.passenger_id===s.uid)||(s.role==='driver'&&ride.driver_id===s.uid)||canGestaoRide(s,ride);if(!mine)return send(res,403,{error:'Corrida não é sua.'});return send(res,200,{...serverTime(),ride:pubRide(ride,false,s.role)})}
  const rideMatch=p.match(/^\/api\/rides\/(\d+)\/(accept|reject|silence|start|finish|cancel|rate|messages|pix-confirm|edit-destination|accept-payment|mark-paid)$/);
  if(rideMatch){const id=+rideMatch[1],act=rideMatch[2];let ride=db.prepare('SELECT * FROM rides WHERE id=?').get(id);if(!ride)return send(res,404,{error:'Corrida não encontrada.'});const b=req.method==='POST'?await body(req):{};
    if(act==='messages'){
      if(!['chamando','buscando','aceita','em_viagem','aguardando_pagamento','finalizada'].includes(ride.status)||!ride.driver_id)return send(res,403,{error:'Chat abre quando um motorista é chamado.'}); // 1.5 chamada via chat: durante chamando e após aceite, só participantes
      const participant=(s.role==='passenger'&&ride.passenger_id===s.uid)||(s.role==='driver'&&ride.driver_id===s.uid)||canGestaoRide(s,ride);
      if(!participant)return send(res,403,{error:'Chat só para participantes da corrida e Gestão autorizada.'});
      if(req.method==='GET')return send(res,200,{...serverTime(),messages:db.prepare('SELECT * FROM messages WHERE ride_id=? ORDER BY id').all(id).map(m=>({...m,created_at_br:fmtBR(m.created_at)}))});
      const text=String(b.text||'').trim().slice(0,500);if(!text)return send(res,400,{error:'Digite uma mensagem.'});
      if(idemReplay(req,res,s.role+':'+s.uid+':ride-chat:'+id,b))return;
      const mi=db.prepare('INSERT INTO messages(ride_id,sender,sender_id,text,created_at) VALUES(?,?,?,?,?)').run(id,s.role,s.uid,text,now());
      return idemSend(req,res,s.role+':'+s.uid+':ride-chat:'+id,b,201,{ok:true,message_id:Number(mi.lastInsertRowid)})}
    if(act==='pix-confirm'){if(s.role!=='driver'||ride.driver_id!==s.uid)return send(res,403,{error:'Corrida não é sua.'});
      if(idemReplay(req,res,'driver:'+s.uid+':ride-pix-confirm:'+id,b))return;
      if(ride.pix_status!=='confirmado'){db.prepare("UPDATE rides SET pix_status='confirmado' WHERE id=?").run(id);db.prepare('INSERT INTO messages(ride_id,sender,sender_id,text,kind,created_at) VALUES(?,?,?,?,?,?)').run(id,'sistema',0,'Pix confirmado pelo motorista. Obrigado!','text',now())}
      return idemSend(req,res,'driver:'+s.uid+':ride-pix-confirm:'+id,b,200,{ride:pubRide(db.prepare('SELECT * FROM rides WHERE id=?').get(id),false,s)})}
    if(act==='edit-destination'){
      // Editar corrida/destino: somente o motorista da corrida. Passageiro não tem esta opção.
      if(s.role!=='driver'||ride.driver_id!==s.uid)return send(res,403,{error:'Só o motorista da corrida pode editar o destino.'});
      if(!['aceita','em_viagem'].includes(ride.status))return send(res,409,{error:'Destino só pode ser editado depois do aceite e antes de finalizar.'});
      const dest=String(b.dest||'').trim().slice(0,240);
      if(!dest)return send(res,400,{error:'Digite o novo destino.'});const dc=await resolveDestination({dest,dlat:b.dlat,dlng:b.dlng,olat:ride.olat,olng:ride.olng,dest_title:b.dest_title,dest_address:b.dest_address,dest_subtitle:b.dest_subtitle,dest_display_name:b.dest_display_name,dest_city:b.dest_city,dest_kind:b.dest_kind});
      const destLabel=dc.display_name||dest;const drv=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);
      const inTrip=ride.status==='em_viagem';
      const fromLat=inTrip&&validGps(drv&&drv.lat,drv&&drv.lng)?+drv.lat:+ride.olat;
      const fromLng=inTrip&&validGps(drv&&drv.lat,drv&&drv.lng)?+drv.lng:+ride.olng;
      const route=dc.lat!==null?await rideRouteQuote(fromLat,fromLng,dc.lat,dc.lng):{km:0};
      const drivenKm=inTrip?money(ride.taximeter_km||0):0;
      const estKm=money(drivenKm+route.km);
      // Regra vigente: outra cidade ou rota longa vira Up Viagem; senão mantém a categoria da corrida.
      const destCity=String(b.dest_city||'').trim(),destUfRaw=String(b.dest_uf||'').trim().toUpperCase(),destUf=destUfRaw.length===2?destUfRaw:'';
      const otherCity=!!(destCity&&ride.origin_city&&normCityName(destCity)!==normCityName(ride.origin_city))||!!(destUf&&ride.origin_uf&&destUf!==String(ride.origin_uf).toUpperCase());
      const category=otherCity?'viagem':ride.category;
      const estPrice=price(category,estKm);
      db.prepare('UPDATE rides SET dest=?,dlat=?,dlng=?,est_km=?,est_price=?,category=?,destination_updated_at=?,destination_updated_by=? WHERE id=?')
        .run(destLabel,dc.lat,dc.lng,estKm,estPrice,category,now(),'motorista',id);
      db.prepare('INSERT INTO messages(ride_id,sender,sender_id,text,kind,created_at) VALUES(?,?,?,?,?,?)')
        .run(id,'sistema',0,'Destino alterado pelo motorista para: '+destLabel+'. Nova distância estimada: '+fmtKmBR(estKm)+' · valor estimado: '+fmtMoneyBR(estPrice)+' ('+(CAT_LABELS[category]||category)+').','text',now());
      recordRideEvent(id,'destino_alterado',{actor_role:'motorista',actor_id:s.uid,note:destLabel});const updated=db.prepare('SELECT * FROM rides WHERE id=?').get(id);
      return send(res,200,{ride:pubRide(updated,false,'driver'),route:{km:route.km,driven_km:drivenKm,est_km:estKm,est_price:estPrice,duration_min:route.duration_min,distance_source:route.distance_source},note:'Destino atualizado e sincronizado com passageiro e Gestão. Rota e preço recalculados pelas regras vigentes.'})}
    if(act==='accept'){const graceAccept=s.role==='driver'&&['chamando','sem_motorista'].includes(ride.status)&&acceptGraceValid(ride,s.uid,b);if(s.role!=='driver'||(ride.driver_id!==s.uid&&!graceAccept)||!['chamando','sem_motorista'].includes(ride.status))return send(res,403,{error:'Chamada não é sua.'});
      ride=expireStaleRideCall(ride);if(ride.status!=='chamando')return send(res,409,{error:'Chamada encerrada por tempo de espera.',ride:pubRide(ride,false,s)});
      const callStarted=ride.call_driver_started_at?new Date(ride.call_driver_started_at).getTime():0;
      if(!graceAccept&&(!callStarted||Date.now()-callStarted>=CALL_DRIVER_MS)){ride=await processRideCall(ride);return send(res,409,{error:'Tempo de aceite desta chamada acabou; ela passou ao próximo motorista.',code:'call_deadline_expired',ride:pubRide(ride,false,s)})}
      let drv=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);if(validGps(+b.lat,+b.lng)){db.prepare('UPDATE drivers SET lat=?,lng=?,loc_at=?,last_seen_at=? WHERE id=?').run(+b.lat,+b.lng,now(),now(),s.uid);drv=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid)}
      const serveErr=driverServeError(drv,ride.category);if(serveErr){ride=await nextDriver(ride,{restart:true});return send(res,403,{error:serveErr,ride:pubRide(ride,false,s)})}
      const busySvc=driverActiveService(s.uid,{type:'corrida',id});if(busySvc)return send(res,409,{error:'Você já está em um serviço ('+(busySvc.type==='corrida'?'corrida':'entrega Up Food')+'). Um serviço por vez: termine o atual para aceitar outro.',active_service:busySvc});
      if(!driverFreshGps(drv))return send(res,403,{error:'Você está offline ou sem GPS atualizado. Fique online para aceitar.'});if(!validGps(drv.lat,drv.lng)||haversine(+ride.olat,+ride.olng,drv.lat,drv.lng)>callRoundMaxKm(rideCallRound(ride))&&!trustedDriverEligible(ride,drv)){ride=await nextDriver(ride,{restart:true});return send(res,403,{error:'Esta chamada está além do raio da rodada atual ('+callRoundMaxKm(rideCallRound(ride))+' km). 0 a 15 segundos até 2 km; 15 a 30 segundos até 5 km; 30 segundos até 2 minutos (tempo máximo) até 15 km.',ride:pubRide(ride,false,'driver')})}db.prepare("UPDATE rides SET status='aceita',driver_id=?,call_grace_driver_id=NULL,call_grace_started_at=NULL,call_grace_until=NULL WHERE id=?").run(s.uid,id);resetTaximeter(id);recordRideEvent(id,'motorista_aceitou',{actor_role:'motorista',actor_id:s.uid});bumpDriverStat(s.uid,'calls_accepted')}
    if(act==='silence'){if(s.role!=='driver'||ride.driver_id!==s.uid||ride.status!=='chamando')return send(res,403,{error:'Chamada não é sua ou já foi encerrada.'});const q=JSON.parse(ride.queue||'[]');if(!q.includes(s.uid))q.push(s.uid);db.prepare('UPDATE rides SET queue=? WHERE id=?').run(JSON.stringify(q),id);resetTaximeter(id);ride=await nextDriver(db.prepare('SELECT * FROM rides WHERE id=?').get(id));return send(res,200,{ride:pubRide(ride),silenced:true,note:ride.driver_id===s.uid?'Chamada silenciada e continua disponível para você aceitar.':'Chamada silenciada sem recusar: passou ao próximo e volta para você se ele não aceitar.'})}
    if(act==='reject'){if(s.role!=='driver'||ride.driver_id!==s.uid||ride.status!=='chamando')return send(res,403,{error:'Chamada não é sua ou já foi encerrada.'});bumpDriverStat(s.uid,'calls_rejected');{const rej=rideRejected(ride);if(!rej.includes(s.uid))rej.push(s.uid);db.prepare('UPDATE rides SET rejected_driver_ids=? WHERE id=?').run(JSON.stringify(rej),id)}resetTaximeter(id);ride=await nextDriver(db.prepare('SELECT * FROM rides WHERE id=?').get(id));return send(res,200,{ride:pubRide(ride)})}
    if(act==='start'){if(s.role!=='driver'||ride.driver_id!==s.uid||ride.status!=='aceita')return send(res,403,{error:'Corrida não aceita.'});
      const drv=db.prepare('SELECT * FROM drivers WHERE id=?').get(s.uid);
      const serveErr=driverServeError(drv,ride.category);if(serveErr)return send(res,403,{error:serveErr});
      const pass=db.prepare('SELECT lat,lng,loc_at FROM passengers WHERE id=?').get(ride.passenger_id);
      const passFresh=pass&&validGps(pass.lat,pass.lng)&&pass.loc_at&&Date.now()-new Date(pass.loc_at).getTime()<GPS_FRESH_MS;
      const proxErr=startProximityError(drv,passFresh?pass.lat:ride.olat,passFresh?pass.lng:ride.olng);
      if(proxErr)return send(res,403,{error:proxErr,code:'driver_too_far'});
      db.prepare("UPDATE rides SET status='em_viagem' WHERE id=?").run(id);startTaximeter(ride,drv);recordRideEvent(id,'passageiro_entrou',{actor_role:'motorista',actor_id:s.uid,km:0})}
    if(act==='cancel'){const mine=(s.role==='passenger'&&ride.passenger_id===s.uid)||(s.role==='driver'&&ride.driver_id===s.uid)||canGestaoRide(s,ride);if(!mine)return send(res,403,{error:'Corrida não é sua.'});if(!['buscando','chamando','sem_motorista','aceita'].includes(ride.status))return send(res,409,{error:'Corrida já encerrada.'});
      const fee=(s.role==='passenger'&&ride.driver_id&&ride.status==='aceita')?cancellationFeeFor(ride.category):0; // taxa so com motorista ja aceito/comprometido; cancelar chamando/buscando sem aceite nao cobra
      db.prepare("UPDATE rides SET status='cancelada',cancelled_by=?,cancelled_at=?,cancellation_fee=?,cancellation_fee_status=? WHERE id=?").run(s.role,now(),fee||null,fee?'pendente':null,id);
      recordRideEvent(id,'cancelada',{actor_role:s.role,actor_id:s.uid,note:fee?'taxa de cancelamento '+fee+' pendente para a central repassar ao motorista':null});
      if(fee)recordRideEvent(id,'taxa_cancelamento_pendente',{actor_role:'sistema',actor_id:0,note:'valor '+fee+' (50% da taxa inicial), repasse integral ao motorista via central'});
      resetTaximeter(id);if(s.role==='driver'&&ride.status==='aceita')bumpDriverStat(s.uid,'services_cancelled')}
    if(act==='rate'){
      if(s.role!=='passenger'||ride.passenger_id!==s.uid)return send(res,403,{error:'Só o passageiro da corrida avalia.'});
      if(idemReplay(req,res,'passenger:'+s.uid+':ride-rate:'+id,b))return;
      if(ride.status!=='finalizada')return send(res,409,{error:'Avaliação só depois de finalizar a corrida.'});
      if(ride.rating!=null)return idemSend(req,res,'passenger:'+s.uid+':ride-rate:'+id,b,200,{ride:pubRide(ride,false,s),note:'Corrida já avaliada; repetição sem somar de novo.'});
      const r=Math.round(+b.stars);if(!(r>=1&&r<=5))return send(res,400,{error:'Avalie de 1 a 5 estrelas.'});
      const upd=db.prepare('UPDATE rides SET rating=? WHERE id=? AND rating IS NULL').run(r,id);
      if(upd.changes&&ride.driver_id)db.prepare('UPDATE drivers SET rating_sum=rating_sum+?,rating_count=rating_count+1 WHERE id=?').run(r,ride.driver_id);
      return idemSend(req,res,'passenger:'+s.uid+':ride-rate:'+id,b,200,{ride:pubRide(db.prepare('SELECT * FROM rides WHERE id=?').get(id),false,s)})}
    if(act==='accept-payment'){if(s.role!=='passenger'||ride.passenger_id!==s.uid)return send(res,403,{error:'Só o cliente da corrida aceita o valor.'});
      if(ride.status==='finalizada')return send(res,200,{ride:pubRide(ride,false,s),note:'Corrida já paga e finalizada.'});
      if(ride.status!=='aguardando_pagamento')return send(res,409,{error:'Valor ainda não está aguardando aceite.'});
      if(b.amount!=null&&Math.abs(+b.amount-(+ride.final_price||0))>0.009)return send(res,409,{error:'Valor divergente: o valor sincronizado da corrida é '+ride.final_price+'. Confira e aceite o mesmo valor.',final_price:ride.final_price});
      if(!ride.payment_accepted_at){db.prepare('UPDATE rides SET payment_accepted_at=? WHERE id=?').run(now(),id);recordRideEvent(id,'cliente_aceitou_valor',{actor_role:'passageiro',actor_id:s.uid,km:ride.final_km,note:'valor '+ride.final_price})}
      return send(res,200,{ride:pubRide(db.prepare('SELECT * FROM rides WHERE id=?').get(id),false,s),note:'Valor aceito. Faça o pagamento; o motorista marca a corrida como paga para finalizar tudo.'})}
    if(act==='mark-paid'){if(s.role!=='driver'||ride.driver_id!==s.uid)return send(res,403,{error:'Corrida não é sua.'});
      if(idemReplay(req,res,'driver:'+s.uid+':ride-mark-paid:'+id,b))return;
      if(ride.status==='finalizada')return idemSend(req,res,'driver:'+s.uid+':ride-mark-paid:'+id,b,200,{ride:pubRide(ride,false,s),note:'Corrida já paga e finalizada.'});
      if(ride.status!=='aguardando_pagamento')return send(res,409,{error:'Corrida não está aguardando pagamento.'});
      if(!ride.payment_accepted_at)return send(res,409,{error:'Aguardando o cliente aceitar o valor no aplicativo dele antes de marcar como paga.',code:'aguardando_aceite_cliente'});
      const paid=applyRidePaid(id,'motorista',s.uid);
      return idemSend(req,res,'driver:'+s.uid+':ride-mark-paid:'+id,b,200,{ride:pubRide(paid,false,s),note:'Corrida paga e finalizada. Passageiro liberado.'})}
    if(act==='finish'){if(s.role!=='driver'||ride.driver_id!==s.uid)return send(res,403,{error:'Corrida não é sua.'});
      if(idemReplay(req,res,'driver:'+s.uid+':ride-finish:'+id,b))return;
      if(['aguardando_pagamento','finalizada'].includes(ride.status))return idemSend(req,res,'driver:'+s.uid+':ride-finish:'+id,b,200,{ride:pubRide(ride,false,s),note:ride.status==='finalizada'?'Corrida já paga e finalizada.':'Viagem já encerrada: aguardando o cliente aceitar o valor e pagar; depois marque a corrida como paga.'});
      if(ride.status!=='em_viagem')return send(res,409,{error:'Corrida só finaliza em viagem (depois de iniciar com o passageiro).'});
      const km=serverFinalKm(ride,b); // final_km solto ignorado; trilha offline validada e limitada ao cotado
      const gross=price(ride.category,km);const pass=db.prepare('SELECT * FROM passengers WHERE id=?').get(ride.passenger_id);
      const used=money(Math.min(pass.cashback||0,gross*0.05,30));const final=money(gross-used);
      const drv=db.prepare('SELECT * FROM drivers WHERE id=?').get(ride.driver_id);
      const payload=(paymentMethod(ride.payment_method)||'pix')==='pix'&&drv&&drv.pix_key?pixPayload({key:drv.pix_key,name:drv.pix_name||drv.name,city:drv.city,amount:final,description:'Corrida Up Top '+id,txid:'UPTOP'+id}):null;
      const partner=partnerOfDriver(drv);db.prepare(`UPDATE rides SET status='aguardando_pagamento',final_km=?,final_price=?,gross_price=?,cashback_used=?,cashback_earned=0,points=0,driver_share=NULL,guarantee=NULL,platform_share=NULL,legal_share=NULL,partner_id=?,partner_share=NULL,pix_payload=?,pix_status=?,trip_finished_at=?,taximeter_km=0,taximeter_price=NULL,taximeter_lat=NULL,taximeter_lng=NULL,taximeter_at=NULL,taximeter_started_at=NULL WHERE id=?`)
        .run(km,final,gross,used,partner?partner.id:null,payload,payload?'aguardando':((paymentMethod(ride.payment_method)||'pix')==='pix'?'sem_pix':'nao_aplicavel'),now(),id);recordRideEvent(id,'chegou_destino',{actor_role:'motorista',actor_id:s.uid,km});recordRideEvent(id,'aguardando_pagamento',{actor_role:'motorista',actor_id:s.uid,km,note:'valor '+final});
      if(payload)await pixChat(id,payload,final,(drv.pix_name||drv.name)+(drv.pix_bank?' ('+drv.pix_bank+')':''))}
    const finalRide=pubRide(db.prepare('SELECT * FROM rides WHERE id=?').get(id),false,s);
    if(act==='finish')return idemSend(req,res,'driver:'+s.uid+':ride-finish:'+id,b,200,{ride:finalRide});
    return send(res,200,{ride:finalRide})}

// ===== Gestão / administrador: painel com dados reais do servidor =====
const SPLIT={motorista:83,fundo_garantia:5,empresa:10,juridico:2};
function spKey(iso){return new Intl.DateTimeFormat('en-CA',{timeZone:TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso))}
function spHour(iso){return +new Intl.DateTimeFormat('en-US',{timeZone:TIME_ZONE,hour:'2-digit',hour12:false}).format(new Date(iso))%24}
function tzOffsetMs(date){const parts={};for(const x of new Intl.DateTimeFormat('en-US',{timeZone:TIME_ZONE,hour12:false,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(date))parts[x.type]=x.value;return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour%24,+parts.minute,+parts.second)-Math.floor(date.getTime()/1000)*1000}
function spMidnight(y,m,d){const utc=Date.UTC(y,m-1,d);return new Date(utc-tzOffsetMs(new Date(utc)))}
function parseValidity(v){if(!v)return null;const s=String(v).trim();let m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return new Date(Date.UTC(+m[1],+m[2]-1,+m[3],3));m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);if(m)return new Date(Date.UTC(+m[3],+m[2]-1,+m[1],3));return null}
function waDigits(phone){let d=String(phone||'').replace(/\D/g,'');if(d.startsWith('0055'))d=d.slice(2);if(d.length===10||d.length===11)d='55'+d;return d.length>=12&&d.length<=13?d:''}
function driverApprovedWhatsApp(driver){if(!driver)return null;const rawName=String(driver.name||'').trim();const name=rawName&&!/^\d{1,2}[\/-]\d{1,2}([\/-]\d{2,4})?(\s+\d{1,2}:\d{2}(:\d{2})?)?$/.test(rawName)&&!/^\d{1,2}:\d{2}(:\d{2})?$/.test(rawName)?rawName:'motorista';const msg='Olá, '+name+'. Seu cadastro na Up Top Brasil foi aprovado. Agora você está apto a receber chamadas para fazer corridas.';const to=waDigits(driver.phone);return{central:'Central de Atendimento Up Top Brasil',central_phone_display:PUBLIC_CONTACT.phone_display,to_phone:driver.phone||null,message:msg,url:to?'https://wa.me/'+to+'?text='+encodeURIComponent(msg):null}}

function gestaoDashboard(scope=null,includeCashbackDetails=!scope||scope.type==='brasil'){const centralAdminView=!!includeCashbackDetails;const scopeCity=scope&&scope.type==='cidade'?scope.city:null; // LGPD: dados pessoais do passageiro só central 0001
 const nowD=new Date(),todayKey=spKey(nowD),[ty,tm,td]=todayKey.split('-').map(Number);
 const dayStart=spMidnight(ty,tm,td);
 const dow=(new Date(Date.UTC(ty,tm-1,td)).getUTCDay()+6)%7; // segunda=0
 const weekStart=spMidnight(ty,tm,td-dow),monthStart=spMidnight(ty,tm,1);
 const allDrivers=db.prepare('SELECT * FROM drivers ORDER BY id DESC').all();
 const allRestaurants=db.prepare('SELECT * FROM food_restaurants ORDER BY id DESC').all();
 const drivers=scope?allDrivers.filter(d=>scopeOk(d,scope)):allDrivers; // v70 sem atalho parceiro
 const restaurants=scope?allRestaurants.filter(r=>scopeOk(r,scope)):allRestaurants;
 const driverIds=new Set(drivers.map(d=>d.id)),restaurantIds=new Set(restaurants.map(r=>r.id));
 const rides=db.prepare('SELECT * FROM rides ORDER BY id DESC').all().filter(r=>!scope||scope.type==='brasil'||scopeOk({city:r.origin_city,uf:r.origin_uf},scope)); // v70 só origem na cidade
 const food=db.prepare('SELECT * FROM food_orders ORDER BY id DESC').all().filter(o=>!scope||scope.type==='brasil'||restaurantIds.has(o.restaurant_id)||scopeOk({city:o.pickup_city,uf:o.pickup_uf},scope)||scopeOk({city:o.delivery_city,uf:o.delivery_uf},scope));
 const passengerIds=new Set([...rides.map(r=>r.passenger_id),...food.map(o=>o.passenger_id)]);
 const passengers=db.prepare('SELECT * FROM passengers').all().filter(p=>!isFictitiousPassenger(p)).filter(p=>!scope||scope.type==='brasil'||passengerIds.has(p.id)||scopeOk({city:p.city||p.current_city,uf:p.uf||p.current_uf},scope));
 const finR=rides.filter(r=>r.status==='finalizada'&&r.finished_at);
 const finF=food.filter(o=>o.status==='finalizado'&&o.finished_at);
 const gross=r=>money((r.final_price||0)+(r.cashback_used||0));
 function period(start){const rs=finR.filter(r=>new Date(r.finished_at)>=start),fs=finF.filter(o=>new Date(o.finished_at)>=start);
  return{desde:start.toISOString(),desde_br:fmtBR(start.toISOString()),
   corridas:rs.length,faturamento_corridas:money(rs.reduce((a,r)=>a+gross(r),0)),recebido_corridas:money(rs.reduce((a,r)=>a+(r.final_price||0),0)),
   motorista_83:money(rs.reduce((a,r)=>a+(r.driver_share||0),0)),fundo_5:money(rs.reduce((a,r)=>a+(r.guarantee||0),0)),
   empresa_10:money(rs.filter(r=>!r.partner_id).reduce((a,r)=>a+(r.platform_share||0),0)),uptop_5_parceiro:money(rs.filter(r=>r.partner_id).reduce((a,r)=>a+(r.platform_share||0),0)),parceiro_5:money(rs.reduce((a,r)=>a+(r.partner_share||0),0)),corridas_parceiro:rs.filter(r=>r.partner_id).length,juridico_2:money(rs.reduce((a,r)=>a+(r.legal_share||0),0)),
   cashback_gerado:includeCashbackDetails?money(rs.reduce((a,r)=>a+(r.cashback_earned||0),0)):null,cashback_usado:includeCashbackDetails?money(rs.reduce((a,r)=>a+(r.cashback_used||0),0)):null,
   pontos:money(rs.reduce((a,r)=>a+(r.points||0),0)),km:money(rs.reduce((a,r)=>a+(r.final_km||0),0)),
   food_pedidos:fs.length,food_faturamento:money(fs.reduce((a,o)=>a+(o.total||0),0)),food_comida:money(fs.reduce((a,o)=>a+(o.items_total||0),0)),
   food_taxas_entrega:money(fs.reduce((a,o)=>a+(o.delivery_fee||0),0)),food_descontos:money(fs.reduce((a,o)=>a+(o.discount||0),0)),
   food_cashback_gerado:money(fs.reduce((a,o)=>a+(o.food_cashback_earned||0),0)),food_plataforma_5:money(fs.reduce((a,o)=>a+(o.platform_share??Math.max(0,(o.items_total||0)-(o.discount||0))*.05),0)),food_restaurante_liquido:money(fs.reduce((a,o)=>a+(o.restaurant_net??Math.max(0,(o.items_total||0)-(o.discount||0))*.95),0)),
   faturamento_total:money(rs.reduce((a,r)=>a+gross(r),0)+fs.reduce((a,o)=>a+(o.total||0),0))}}
 const byStatus=(rows)=>{const o={};for(const r of rows)o[r.status]=(o[r.status]||0)+1;return o};
 const byCat=(rows)=>{const o={};for(const r of rows){o[r.category]=o[r.category]||{quantidade:0,faturamento:0};o[r.category].quantidade++;if(r.status==='finalizada')o[r.category].faturamento=money(o[r.category].faturamento+gross(r))}return o};
 // Séries para gráficos: dia = horas de hoje; semana = últimos 7 dias; mês = dias do mês
 function bucket(label){return{label,corridas:0,food:0,total:0,quantidade:0}}
 const daySeries=Array.from({length:24},(_,h)=>bucket(String(h).padStart(2,'0')+'h'));
 for(const r of finR)if(spKey(r.finished_at)===todayKey){const b=daySeries[spHour(r.finished_at)];b.corridas=money(b.corridas+gross(r));b.quantidade++}
 for(const o of finF)if(spKey(o.finished_at)===todayKey){const b=daySeries[spHour(o.finished_at)];b.food=money(b.food+(o.total||0));b.quantidade++}
 daySeries.forEach(b=>b.total=money(b.corridas+b.food));
 const weekSeries=[];for(let i=6;i>=0;i--){const d=new Date(dayStart.getTime()-i*864e5);const k=spKey(d);const b=bucket(k.slice(8,10)+'/'+k.slice(5,7));
  for(const r of finR)if(spKey(r.finished_at)===k){b.corridas=money(b.corridas+gross(r));b.quantidade++}
  for(const o of finF)if(spKey(o.finished_at)===k){b.food=money(b.food+(o.total||0));b.quantidade++}
  b.total=money(b.corridas+b.food);weekSeries.push(b)}
 const monthSeries=[];for(let d=1;d<=td;d++){const k=ty+'-'+String(tm).padStart(2,'0')+'-'+String(d).padStart(2,'0');const b=bucket(String(d).padStart(2,'0'));
  for(const r of finR)if(spKey(r.finished_at)===k){b.corridas=money(b.corridas+gross(r));b.quantidade++}
  for(const o of finF)if(spKey(o.finished_at)===k){b.food=money(b.food+(o.total||0));b.quantidade++}
  b.total=money(b.corridas+b.food);monthSeries.push(b)}
 // Motoristas: online, pendências de documento e fundo por motorista
 const yearNow=ty;
 function docIssues(d){const issues=[];if(!d.cnh_number)issues.push('CNH não informada');if(!d.cnh_category)issues.push('categoria da CNH não informada');
  const val=parseValidity(d.cnh_validity);if(!d.cnh_validity)issues.push('validade da CNH não informada');else if(!val)issues.push('validade da CNH ilegível: '+d.cnh_validity);
  else if(val<nowD)issues.push('CNH vencida em '+d.cnh_validity);else if(val-nowD<30*864e5)issues.push('CNH vence em até 30 dias ('+d.cnh_validity+')');
  if(!d.cnh_ear)issues.push('EAR não informado');if(!d.vehicle)issues.push('veículo não informado');if(!d.plate)issues.push('placa não informada');
  if(!d.vehicle_year)issues.push('ano do veículo não informado');else if(yearNow-d.vehicle_year>VEHICLE_MAX_AGE_YEARS)issues.push('veículo com mais de 20 anos ('+d.vehicle_year+')');
  if(!d.insurance)issues.push('sem seguro informado');if(!d.ac)issues.push('sem ar-condicionado informado');if(!d.vehicle_good_condition)issues.push('boas condições do carro não confirmadas');const mediaInfo=vehicleMediaInfo(d);if(d.status!=='aprovado'&&d.vehicle_year&&yearNow-d.vehicle_year>15&&yearNow-d.vehicle_year<=20)issues.push('veículo com mais de 15 anos: sem aprovação na hora; análise manual Up Economic até 20 anos');if(mediaInfo.photo_count||mediaInfo.video360_count){const plates=[mediaInfo.photo_plate,mediaInfo.video360_plate,mediaInfo.plate].filter(Boolean);if(plates.some(x=>x!==normPlate(d.plate)))issues.push('placa da foto/vídeo 360° diverge do documento');if(!normColor(d.vehicle_color)||normColor(d.vehicle_color)!==normColor(d.document_color))issues.push('cor do carro diverge do documento')}if(!d.vehicle_approved)issues.push('veículo não aprovado');if(!d.pix_key)issues.push('sem chave Pix para receber');return issues}
 const guaranteeByDriver={},earnByDriver={},ridesByDriver={};
 for(const r of finR){if(r.driver_id){guaranteeByDriver[r.driver_id]=money((guaranteeByDriver[r.driver_id]||0)+(r.guarantee||0));earnByDriver[r.driver_id]=money((earnByDriver[r.driver_id]||0)+(r.driver_share||0));ridesByDriver[r.driver_id]=(ridesByDriver[r.driver_id]||0)+1}}
 const activeRideByDriver={};for(const r of rides)if(r.driver_id&&['chamando','aceita','em_viagem','aguardando_pagamento'].includes(r.status)&&!activeRideByDriver[r.driver_id]){const ps=db.prepare('SELECT name,lat,lng,loc_at FROM passengers WHERE id=?').get(r.passenger_id);activeRideByDriver[r.driver_id]={id:r.id,status:r.status,com_passageiro:r.status==='em_viagem',passenger_name:centralAdminView&&ps?ps.name:null,passenger_lat:ps?ps.lat:null,passenger_lng:ps?ps.lng:null,origin:r.origin,dest:r.dest,origin_city:r.origin_city,origin_uf:r.origin_uf,est_km:r.est_km,taximeter_km:r.status==='em_viagem'?r.taximeter_km:0,created_at:r.created_at,created_at_br:fmtBR(r.created_at)}}
 const gDriver=d=>{const fresh=!!(d.loc_at&&Date.now()-new Date(d.loc_at).getTime()<GPS_FRESH_MS);const busy=driverBusy(d.id);const dispInfo=driverAvailabilityInfo(d);const dispLabel=dispInfo.available?'disponível para chamada':(dispInfo.code==='ocupado'?'ocupado':((dispInfo.code==='gps_desatualizado'||dispInfo.code==='sem_gps')?'online sem GPS atual — não recebe chamada':dispInfo.message));
  const selo=driverSelo(d);
  return{...pubDriver(d),selo,phone:d.phone||null,vehicle_year:d.vehicle_year||null,insurance:!!d.insurance,ac:!!d.ac,vehicle_good_condition:!!d.vehicle_good_condition,inspection_sticker_current:!!d.inspection_sticker_current,
   gps_atualizado:fresh,gps_age_seconds:d.loc_at?Math.max(0,Math.round((Date.now()-new Date(d.loc_at).getTime())/1000)):null,ocupado:busy,disponivel:driverAvailable(d),disponibilidade_code:dispInfo.code,disponibilidade_label:dispLabel,connector:connectorAck(d,dispInfo),accepts:driverAcceptsCategories(d),lat:d.lat,lng:d.lng,velocidade_kmh:d.speed_kmh==null?null:money(d.speed_kmh),em_movimento:!!(d.online&&fresh&&(d.speed_kmh||0)>=6),movimento:(d.online&&fresh&&(d.speed_kmh||0)>=6)?'em movimento':'parado',corrida:activeRideByDriver[d.id]||null,em_corrida:!!activeRideByDriver[d.id],com_passageiro:!!(activeRideByDriver[d.id]&&activeRideByDriver[d.id].com_passageiro),localizacao:{lat:d.lat,lng:d.lng,loc_at:d.loc_at||null,gps_atualizado:fresh},
   pendencias_documento:docIssues(d),documentacao:{cnh_numero:d.cnh_number||null,cnh_categoria:d.cnh_category||null,cnh_validade:d.cnh_validity||null,cnh_ear:d.cnh_ear||null,veiculo:d.vehicle||null,placa:d.plate||null,ano:d.vehicle_year||null,cor:d.vehicle_color||null,cor_documento:d.document_color||null,seguro:!!d.insurance,ar_condicionado:!!d.ac,boas_condicoes:!!d.vehicle_good_condition,revisao_em_dia:!!d.inspection_sticker_current,veiculo_aprovado:!!d.vehicle_approved,midia_tipo:d.vehicle_media_type||null,midia_quantidade:d.vehicle_media_count||0,midia_placa:d.vehicle_media_plate||null,foto_veiculo_enviada:vehicleMediaInfo(d).photo_count>0,foto_veiculo_quantidade:vehicleMediaInfo(d).photo_count,video360_enviado:vehicleMediaInfo(d).video360_count>0,video360_quantidade:vehicleMediaInfo(d).video360_count,foto_video_obrigatorios:false,analise_ia_local:d.vehicle_ai_analysis||null,analise_ia_local_em:d.vehicle_ai_checked_at||null,aprovacao_imediata:immediateApprovalInfo(d),pix_cadastrado:!!d.pix_key,cidade:d.city||null,uf:d.uf||null,telefone:d.phone||null,email:d.email||null},fundo_garantia_retido:guaranteeByDriver[d.id]||0,ganhos_83:earnByDriver[d.id]||0,corridas_finalizadas:ridesByDriver[d.id]||0}};
 const gDrivers=drivers.map(gDriver).sort((a,b)=>(a.matricula??1e9)-(b.matricula??1e9)); // v42: pendentes/lista pela matrícula
 const online=gDrivers.filter(d=>d.online);
 const porCidadeMap={};for(const d of online){const city=((d.current_city||d.city)||'Sem cidade informada').trim()||'Sem cidade informada';const uf=((d.current_uf||d.uf)||'').trim().toUpperCase();const k=(city+'/'+uf).toLowerCase();const x=porCidadeMap[k]=porCidadeMap[k]||{cidade:city,uf:uf||null,total:0,livres:0,ocupados:0,em_movimento:0,parados:0,gps_atualizado:0,gps_desatualizado:0};x.total++;if(d.disponivel)x.livres++;if(d.ocupado)x.ocupados++;if(d.em_movimento)x.em_movimento++;else x.parados++;if(d.gps_atualizado)x.gps_atualizado++;else x.gps_desatualizado++}
 const porCidade=Object.values(porCidadeMap).sort((a,b)=>b.total-a.total||a.cidade.localeCompare(b.cidade,'pt-BR'));
 // Inadimplência real registrada: Pix de corrida/pedido finalizado aguardando confirmação (sem inventar dívida)
 const inadMap={};
 for(const r of rides)if(r.status==='finalizada'&&r.pix_status==='aguardando'&&r.driver_id){const d=drivers.find(x=>x.id===r.driver_id);const k='motorista:'+r.driver_id;
  inadMap[k]=inadMap[k]||{tipo:'corrida',id:r.driver_id,nome:d?d.name:'Motorista '+r.driver_id,matricula:d?d.matricula:null,quantidade:0,valor:0,mais_antigo:r.finished_at};
  inadMap[k].quantidade++;inadMap[k].valor=money(inadMap[k].valor+(r.final_price||0));if(r.finished_at<inadMap[k].mais_antigo)inadMap[k].mais_antigo=r.finished_at}
 for(const o of food)if(o.pix_status==='aguardando'&&o.payment_method==='pix'&&['preparando','aceito_restaurante','fila_entrega_programada','sem_entregador','chamando_entregador','aceito_entregador','em_entrega','retornando_estabelecimento','finalizado'].includes(o.status)){const rest=restaurants.find(x=>x.id===o.restaurant_id);const k='restaurante:'+o.restaurant_id;
  inadMap[k]=inadMap[k]||{tipo:'food',id:o.restaurant_id,nome:rest?rest.name:'Restaurante '+o.restaurant_id,matricula:rest?rest.matricula:null,quantidade:0,valor:0,mais_antigo:o.created_at};
  inadMap[k].quantidade++;inadMap[k].valor=money(inadMap[k].valor+(o.total||0));if(o.created_at<inadMap[k].mais_antigo)inadMap[k].mais_antigo=o.created_at}
 processDailyClosings();for(const c of db.prepare("SELECT c.*,d.name,d.matricula,d.city,d.uf FROM driver_daily_closings c JOIN drivers d ON d.id=c.driver_id WHERE c.status IN('aguardando_pagamento','tolerancia','inadimplente')").all()){if(scope&&!scopeOk(c,scope))continue;const k='fechamento:'+c.driver_id;inadMap[k]=inadMap[k]||{tipo:'comissao_fechamento',id:c.driver_id,nome:c.name,matricula:c.matricula,status:c.status,trava_total:c.status==='inadimplente',em_tolerancia:c.status==='tolerancia',quantidade:0,valor:0,mais_antigo:c.due_at};if(c.status==='inadimplente'){inadMap[k].status='inadimplente';inadMap[k].trava_total=true;inadMap[k].em_tolerancia=false}else if(c.status==='tolerancia'&&inadMap[k].status!=='inadimplente'){inadMap[k].status='tolerancia';inadMap[k].em_tolerancia=true}inadMap[k].quantidade++;inadMap[k].valor=money(inadMap[k].valor+c.amount_due);if(c.due_at<inadMap[k].mais_antigo)inadMap[k].mais_antigo=c.due_at}
 const inadimplentes=Object.values(inadMap).map(x=>({...x,mais_antigo_br:fmtBR(x.mais_antigo)})).sort((a,b)=>(a.matricula??1e9)-(b.matricula??1e9)); // pendentes pela matrícula, em ordem
 const topPoints=passengers.map(p=>({name:centralAdminView?p.name:'Passageiro',cidade:centralAdminView?(p.city||p.current_city||null):null,uf:centralAdminView?(p.uf||p.current_uf||null):null,telefone:centralAdminView?p.phone||null:null,points:p.points||0,...(includeCashbackDetails?{cashback:p.cashback||0}:{})})).sort((a,b)=>b.points-a.points).slice(0,10);
 const porEstadoMap={};for(const d of online){const uf=String(d.current_uf||d.uf||'').toUpperCase()||'--';const x=porEstadoMap[uf]=porEstadoMap[uf]||{uf,nome:UF_NAMES[uf]||'Sem UF informada',total:0,livres:0,ocupados:0,em_movimento:0,parados:0,gps_atualizado:0,gps_desatualizado:0,cidades_com_veiculos:new Set()};x.total++;if(d.disponivel)x.livres++;if(d.ocupado)x.ocupados++;if(d.em_movimento)x.em_movimento++;else x.parados++;if(d.gps_atualizado)x.gps_atualizado++;else x.gps_desatualizado++;if(d.current_city||d.city)x.cidades_com_veiculos.add(normPlace(d.current_city||d.city))}
 const porEstado=Object.values(porEstadoMap).map(x=>({...x,cidades_com_veiculos:x.cidades_com_veiculos.size})).sort((a,b)=>b.total-a.total||a.uf.localeCompare(b.uf));
 const cidadesCadastradas=db.prepare('SELECT * FROM cities ORDER BY uf,name').all().filter(c=>scopeOk({city:c.name,uf:c.uf},scope));
 const gestoresArea=db.prepare('SELECT * FROM city_managers ORDER BY id').all().filter(m=>{const ms=managerScope(m);if(!scope||scope.type==='brasil')return true;if(scope.type==='estado')return ms.uf===scope.uf;return ms.type==='cidade'&&ms.city&&scope.city&&ms.city.id===scope.city.id});
 const scopedRideIds=new Set(rides.map(r=>r.id));
 const trackingEvents=db.prepare('SELECT * FROM ride_tracking_events ORDER BY id DESC LIMIT 500').all().filter(e=>scopedRideIds.has(e.ride_id)).slice(0,200).map(e=>pubRideEvent(e,centralAdminView));
 const trackingSummary={em_corrida:gDrivers.filter(d=>d.corrida).map(d=>({name:d.name,plate:d.plate||null,matricula:d.matricula,city:d.current_city||d.city||null,uf:d.current_uf||d.uf||null,lat:d.lat,lng:d.lng,loc_at:d.loc_at||null,gps_atualizado:d.gps_atualizado,corrida:d.corrida})),historico_recente:trackingEvents,passageiros_inadimplentes:rides.filter(r=>r.status==='aguardando_pagamento'||(r.status==='cancelada'&&r.cancellation_fee_status==='pendente')).filter(r=>{const ps=db.prepare('SELECT name FROM passengers WHERE id=?').get(r.passenger_id);return !isFictitiousPassenger(ps)}).map(r=>{const ps=db.prepare('SELECT name,city,uf,current_city,current_uf,phone FROM passengers WHERE id=?').get(r.passenger_id);const d=r.driver_id?db.prepare('SELECT name,matricula,plate FROM drivers WHERE id=?').get(r.driver_id):null;return{ride_id:r.id,passenger_name:centralAdminView&&ps?ps.name:null,passenger_city:centralAdminView&&ps?(ps.city||ps.current_city||null):null,passenger_uf:centralAdminView&&ps?(ps.uf||ps.current_uf||null):null,passenger_phone:centralAdminView&&ps?ps.phone||null:null,valor:r.status==='cancelada'?r.cancellation_fee:r.final_price,tipo:r.status==='cancelada'?'taxa_cancelamento':'corrida',payment_accepted:!!r.payment_accepted_at,driver_name:d?d.name:null,driver_matricula:d?d.matricula:null,plate:d?d.plate:null,origin:r.origin,dest:r.dest,desde_br:fmtBR(r.trip_finished_at)}}),nota:'Rastreio de seguranca: chamada, aceite, passageiro entrou, deslocamento e chegada ao destino, com nome/cidade/telefone do passageiro e nome/placa/matricula do motorista e localizacao. Historico completo por corrida em /api/gestao/rides/:id/tracking.'};

 // ===== Gestão em tirinhas (02/01/2027): presença agora, clientes, ganhos
 // por cidade/estado/geral, cidades com disponibilidade e situações.
 const PRESENCE_MS=2*60*1000;
 const recentMs=v=>{const t=v?new Date(v).getTime():0;return t&&Date.now()-t<=PRESENCE_MS&&t-Date.now()<=5*60*1000};
 const driversAtivosAgora=gDrivers.filter(d=>d.online&&recentMs(d.last_seen_at||d.loc_at));
 const passageirosAtivosAgora=passengers.filter(x=>recentMs(x.last_seen_at));
 const usuariosAgora={janela_segundos:120,atualizado_em:now(),atualizado_em_br:fmtBR(now()),
  passageiros_ativos:passageirosAtivosAgora.length,motoristas_online_ativos:driversAtivosAgora.length,
  total:passageirosAtivosAgora.length+driversAtivosAgora.length,
  passageiros_lista:passageirosAtivosAgora.slice(0,1000).map(x=>({id:x.id,name:centralAdminView?x.name:'Passageiro',cidade:centralAdminView?(x.city||x.current_city||null):null,uf:centralAdminView?(x.uf||x.current_uf||null):null,telefone:centralAdminView?x.phone||null:null,ultimo_acesso_br:fmtBR(x.last_seen_at)})),
  motoristas_lista:driversAtivosAgora.slice(0,1000).map(d=>({id:d.id,matricula:d.matricula,name:d.name,placa:d.plate||null,categoria:d.category,cidade:d.current_city||d.city||null,uf:d.current_uf||d.uf||null,disponivel:!!d.disponivel,ocupado:!!d.ocupado,selo:d.selo})),
  nota:'Ativo agora = sistema aberto com sinal recente (heartbeat/poll) nos últimos 2 minutos.'};
 const pendPassageiro={};for(const r of rides){if(r.status==='aguardando_pagamento'||(r.status==='cancelada'&&r.cancellation_fee_status==='pendente')){const x=pendPassageiro[r.passenger_id]=pendPassageiro[r.passenger_id]||{quantidade:0,valor:0,tipos:[]};x.quantidade++;x.valor=money(x.valor+(r.status==='cancelada'?(r.cancellation_fee||0):(r.final_price||0)));x.tipos.push(r.status==='cancelada'?'taxa_cancelamento':'pagamento_corrida')}}
 const clientesLista=passengers.map(x=>({id:x.id,name:centralAdminView?x.name:'Passageiro',telefone:centralAdminView?x.phone||null:null,cidade:centralAdminView?(x.city||x.current_city||null):null,uf:centralAdminView?(x.uf||x.current_uf||null):null,
  ativo_agora:!!recentMs(x.last_seen_at),ultimo_acesso_br:fmtBR(x.last_seen_at),pontos:x.points||0,
  ...(includeCashbackDetails?{cashback:x.cashback||0}:{}),
  pendencias:pendPassageiro[x.id]||{quantidade:0,valor:0,tipos:[]},inadimplente:!!pendPassageiro[x.id]}))
  .sort((a,b)=>(b.inadimplente-a.inadimplente)||(b.ativo_agora-a.ativo_agora)||String(a.name||'').localeCompare(String(b.name||''),'pt-BR'));
 const clientes={total:clientesLista.length,ativos_agora:passageirosAtivosAgora.length,
  com_pendencia:clientesLista.filter(x=>x.inadimplente).length,lista:clientesLista.slice(0,1000)};
 const ganhoBase=()=>({corridas:0,faturamento:0,motorista_83:0,fundo_5:0,plataforma:0,parceiro_5:0,juridico_2:0});
 const ganhoAdd=(x,r)=>{x.corridas++;x.faturamento=money(x.faturamento+gross(r));x.motorista_83=money(x.motorista_83+(r.driver_share||0));x.fundo_5=money(x.fundo_5+(r.guarantee||0));x.plataforma=money(x.plataforma+(r.platform_share||0));x.parceiro_5=money(x.parceiro_5+(r.partner_share||0));x.juridico_2=money(x.juridico_2+(r.legal_share||0))};
 const ganhosGeral=ganhoBase(),gCidadeMap={},gEstadoMap={};
 for(const r of finR){ganhoAdd(ganhosGeral,r);
  const cidade=(r.origin_city||'Sem cidade informada').trim()||'Sem cidade informada',uf=String(r.origin_uf||'').trim().toUpperCase()||'--';
  const ck=(cidade+'/'+uf).toLowerCase();const cx=gCidadeMap[ck]=gCidadeMap[ck]||{cidade,uf:uf==='--'?null:uf,...ganhoBase()};ganhoAdd(cx,r);
  const ex=gEstadoMap[uf]=gEstadoMap[uf]||{uf,nome:UF_NAMES[uf]||'Sem UF informada',...ganhoBase()};ganhoAdd(ex,r)}
 const ganhosGeo={geral:ganhosGeral,
  por_cidade:Object.values(gCidadeMap).sort((a,b)=>b.faturamento-a.faturamento),
  por_estado:Object.values(gEstadoMap).sort((a,b)=>b.faturamento-a.faturamento),
  nota:'Ganhos reais das corridas finalizadas: faturamento bruto, motorista 83%, fundo de garantia individual 5%, plataforma/parceiro e jurídico 2% que fica com a plataforma.'};
 const cidadesMap={};
 const cidadeSlot=(cidade,uf)=>{const c=String(cidade||'').trim();if(!c)return null;const u=String(uf||'').trim().toUpperCase();const k=(c+'/'+u).toLowerCase();
  return cidadesMap[k]=cidadesMap[k]||{cidade:c,uf:u||null,motoristas_aprovados:0,online:0,livres:0,ocupados:0,total_motoristas:0}};
 for(const c of cidadesCadastradas)cidadeSlot(c.name,c.uf);
 for(const d of gDrivers){const x=cidadeSlot(d.current_city||d.city,d.current_uf||d.uf);if(!x)continue;x.total_motoristas++;
  if(d.status==='aprovado')x.motoristas_aprovados++;if(d.online&&recentMs(d.last_seen_at||d.loc_at))x.online++;if(d.disponivel)x.livres++;if(d.ocupado)x.ocupados++}
 const cidadesDisponibilidade=Object.values(cidadesMap).sort((a,b)=>b.online-a.online||b.motoristas_aprovados-a.motoristas_aprovados||a.cidade.localeCompare(b.cidade,'pt-BR'));
 const inadDriverIds=new Set(inadimplentes.filter(x=>x.tipo==='comissao_fechamento'||x.tipo==='corrida').map(x=>x.id));
 const situacaoIds={
  ativos:gDrivers.filter(d=>d.status==='aprovado').map(d=>d.id),
  online:driversAtivosAgora.map(d=>d.id),
  pendentes:gDrivers.filter(d=>d.status==='pendente').map(d=>d.id),
  inadimplentes:gDrivers.filter(d=>inadDriverIds.has(d.id)||(d.selo&&d.selo.estado==='inadimplente')).map(d=>d.id),
  bloqueados:gDrivers.filter(d=>d.selo&&d.selo.estado==='bloqueado').map(d=>d.id),
  recusados:gDrivers.filter(d=>d.status==='recusado').map(d=>d.id),
  documentos_pendentes:gDrivers.filter(d=>d.status==='documentos_pendentes').map(d=>d.id)};
 const motoristasSituacoes=Object.fromEntries(Object.entries(situacaoIds).map(([k,ids])=>[k,{quantidade:ids.length,ids}]));
 return{usuarios_agora:usuariosAgora,clientes,ganhos_geo:ganhosGeo,cidades_disponibilidade:cidadesDisponibilidade,motoristas_situacoes:motoristasSituacoes,rastreio:trackingSummary,scope:scope?{type:scope.type,uf:scope.uf||null,city:scopeCity?pubCity(scopeCity):null,label:scopeLabel(scope)}:{type:'brasil',label:scopeLabel(null)},scope_city:scopeCity?pubCity(scopeCity):null,
  brasil:{estados:UFS.filter(uf=>!scope||scope.type==='brasil'||(scope.type==='estado'&&scope.uf===uf)).map(uf=>({uf,nome:UF_NAMES[uf],veiculos_online:(porEstadoMap[uf]||{}).total||0,livres:(porEstadoMap[uf]||{}).livres||0,ocupados:(porEstadoMap[uf]||{}).ocupados||0,em_movimento:(porEstadoMap[uf]||{}).em_movimento||0,parados:(porEstadoMap[uf]||{}).parados||0,gps_atualizado:(porEstadoMap[uf]||{}).gps_atualizado||0,municipios_cadastrados:cidadesCadastradas.filter(c=>c.uf===uf).length,gestores:gestoresArea.filter(m=>managerScope(m).uf===uf).length})),
   municipios_cadastrados:cidadesCadastradas.map(pubCity),gestores:gestoresArea.map(pubCityManager)},split_pct:(!scope||scope.type==='brasil')?SPLIT:null,split_parceiro_pct:(!scope||scope.type==='brasil')?{motorista:83,fundo_garantia:5,parceiro:5,uptop:5,juridico:2}:null,geral_restrito_administrador:!!(scope&&scope.type!=='brasil'),parceiros:db.prepare('SELECT * FROM partners ORDER BY brand_name').all().filter(x=>scopeOk({city:x.city,uf:x.uf},scope)).map(x=>pubPartner(x,scope)),
  periodos:{dia:period(dayStart),semana:period(weekStart),mes:period(monthStart),total:period(new Date(0))},
  graficos:{dia:daySeries,semana:weekSeries,mes:monthSeries},
  online:{atualizado_em:now(),atualizado_em_br:fmtBR(now()),total:online.length,disponiveis:online.filter(d=>d.disponivel).length,ocupados:online.filter(d=>d.ocupado).length,
   em_movimento:online.filter(d=>d.em_movimento).length,parados:online.filter(d=>!d.em_movimento).length,
   gps_atualizado:online.filter(d=>d.gps_atualizado).length,
   gps_desatualizado:online.filter(d=>!d.gps_atualizado).length,por_estado:porEstado,por_cidade:porCidade,carros:online},
  motoristas:{total:gDrivers.length,ativos:gDrivers.filter(d=>d.status==='aprovado').length,ativos_lista:gDrivers.filter(d=>d.status==='aprovado').slice(0,1000).map(d=>({name:d.name,plate:d.plate||null,matricula:d.matricula,city:d.city||null,uf:d.uf||null,selo:d.selo,online:!!d.online,lat:d.lat,lng:d.lng,loc_at:d.loc_at||null,gps_atualizado:d.gps_atualizado,em_corrida:d.em_corrida,com_passageiro:d.com_passageiro,corrida:d.corrida})),ativos_por_cidade:Object.values(gDrivers.filter(d=>d.status==='aprovado').reduce((m,d)=>{const cidade=(d.city||'Sem cidade informada').trim()||'Sem cidade informada',uf=(d.uf||'').trim().toUpperCase(),k=(cidade+'/'+uf).toLowerCase();(m[k]=m[k]||{cidade,uf:uf||null,total:0}).total++;return m},{})).sort((a,b)=>b.total-a.total||a.cidade.localeCompare(b.cidade,'pt-BR')),pendentes_aprovacao:gDrivers.filter(d=>d.status!=='aprovado').length,
   online:online.length,com_pendencia_documento:gDrivers.filter(d=>d.pendencias_documento.length).length,
   pendencias:gDrivers.filter(d=>d.pendencias_documento.length).slice(0,1000),pendentes_aprovacao_lista:gDrivers.filter(d=>d.status!=='aprovado').slice(0,1000),lista:gDrivers.slice(0,1000),lista_total:gDrivers.length,lista_limite:1000,paginacao:'v80: lista da Gestão limitada a 1000 por vez (total em lista_total); pendentes primeiro pela matrícula'}, // v80 paginação Gestão
  inadimplentes,inadimplencia_definicao:'Pendentes pela matrícula: repasse do fechamento diário (dia fecha à 00h, Pix vence às 10h do dia seguinte, tolerância até 12h; depois das 12h trava total até pagar) e Pix de corrida/pedido aguardando confirmação. Não é dívida inventada: é o que está registrado no sistema.',pendentes_por_matricula:inadimplentes,
  ficticios_motoristas:(!scope||scope.type==='brasil')?fictitiousDriversSummary():{total:0,matriculas:[],online:0,online_matriculas:[],active_rides:0,active_food_orders:0,blocked:false,closings_pending:0,closings_pending_amount:0,signup_fees_pending:0,signup_fees_pending_amount:0,rides:0,food_orders:0},
  fundo_garantia:{individual:true,nota:'Fundo de garantia individual e bem definido: 5% de cada corrida finalizada daquele motorista, valor depositado/acumulado na conta dele, com saldo visível para o próprio motorista; sem pool/grupo e cobertura limitada ao saldo de cada um. Jurídico: os 2% ficam com a plataforma; se o motorista precisar de um advogado, a plataforma busca um advogado naquela cidade para defender o motorista.',retido_total:money(finR.reduce((a,r)=>a+(r.guarantee||0),0)),por_motorista:gDrivers.filter(d=>d.fundo_garantia_retido>0).map(d=>({id:d.id,matricula:d.matricula,name:d.name,retido:d.fundo_garantia_retido,corridas:d.corridas_finalizadas})).sort((a,b)=>b.retido-a.retido)},
  cashback:{restrito_administrador_geral:!includeCashbackDetails,
   descricao:includeCashbackDetails?'Cashback do passageiro: 5% gerado ao finalizar a corrida, sem acumular; o saldo é abatido automaticamente na corrida seguinte, até o valor dela. A divisão da corrida continua calculada sobre o valor bruto, sem reduzir os percentuais do motorista, fundo de garantia, empresa/parceiro e jurídico.':null,
   saldo_passageiros:includeCashbackDetails?money(passengers.reduce((a,p)=>a+(p.cashback||0),0)):null,gerado_corridas:includeCashbackDetails?money(finR.reduce((a,r)=>a+(r.cashback_earned||0),0)):null,
   usado_corridas:includeCashbackDetails?money(finR.reduce((a,r)=>a+(r.cashback_used||0),0)):null,food_saldo_desconto:money(passengers.reduce((a,p)=>a+(p.food_discount||0),0)),
   food_gerado:money(finF.reduce((a,o)=>a+(o.food_cashback_earned||0),0)),food_usado:money(food.reduce((a,o)=>a+(o.discount||0),0)),pct_corrida:includeCashbackDetails?getSet('cashback_pct'):null},
  pontos:{total_passageiros:money(passengers.reduce((a,p)=>a+(p.points||0),0)),emitidos:money(finR.reduce((a,r)=>a+(r.points||0),0)),
   km_total:money(finR.reduce((a,r)=>a+(r.final_km||0),0)),regra:'1 ponto por km rodado',top:topPoints},
  corridas:{total:rides.length,por_status:byStatus(rides),por_categoria:byCat(rides),finalizadas:finR.length},
  food:(()=>{const base=o=>money(Math.max(0,(o.items_total||0)-(o.discount||0)));const plat=o=>o.platform_share??money(base(o)*.05);const net=o=>o.restaurant_net??money(base(o)-plat(o));
   const porRest={};for(const o of finF){const r=restaurants.find(x=>x.id===o.restaurant_id);porRest[o.restaurant_id]=porRest[o.restaurant_id]||{id:o.restaurant_id,name:r?r.name:'Restaurante '+o.restaurant_id,matricula:r?r.matricula:null,pedidos_finalizados:0,comida:0,plataforma_5:0,liquido:0,taxas_entrega:0};
    const x=porRest[o.restaurant_id];x.pedidos_finalizados++;x.comida=money(x.comida+base(o));x.plataforma_5=money(x.plataforma_5+plat(o));x.liquido=money(x.liquido+net(o));x.taxas_entrega=money(x.taxas_entrega+(o.delivery_fee||0))}
   return{plataforma_pct:5,pedido_minimo:FOOD_MIN_ORDER,entrega:foodFees(),comida_total:money(finF.reduce((a,o)=>a+base(o),0)),plataforma_5_total:money(finF.reduce((a,o)=>a+plat(o),0)),
   restaurante_liquido_total:money(finF.reduce((a,o)=>a+net(o),0)),taxas_entrega_total:money(finF.reduce((a,o)=>a+(o.delivery_fee||0),0)),
   descontos_total:money(finF.reduce((a,o)=>a+(o.discount||0),0)),por_restaurante:Object.values(porRest).sort((a,b)=>b.liquido-a.liquido),
   pedidos:food.length,por_status:byStatus(food),finalizados:finF.length,
   restaurantes_total:restaurants.length,restaurantes_aprovados:restaurants.filter(r=>r.status==='aprovado').length,
   restaurantes_pendentes:restaurants.filter(r=>r.status!=='aprovado').length,
   itens_cardapio:db.prepare('SELECT restaurant_id FROM food_menu_items WHERE active=1').all().filter(m=>!scope||scope.type==='brasil'||restaurantIds.has(m.restaurant_id)).length,por_tipo:{restaurante:restaurants.filter(r=>(r.business_type||'restaurante')==='restaurante').length,conveniencia:restaurants.filter(r=>r.business_type==='conveniencia').length,farmacia:restaurants.filter(r=>r.business_type==='farmacia').length,mercado:restaurants.filter(r=>r.business_type==='mercado').length,loja:restaurants.filter(r=>['loja','outro_comercio'].includes(r.business_type)).length}}})(),
  passageiros:{total:passengers.length},
  aprovacoes:{motoristas:gDrivers.filter(d=>d.status!=='aprovado'),restaurantes:restaurants.filter(r=>r.status!=='aprovado').map(r=>pubRestaurant(r,scope&&scope.type!=='brasil'?null:{role:'gestao'}))}}}

const gActor=gestaoActor(s);
  if(req.method==='GET'&&p==='/api/partner/overview'){
    // v75: painel Negócios/Parceiros: só gestor/parceiro logado, só motoristas
    // da própria cidade (parceiro: só a própria base nessa cidade), nunca geral.
    if(!gActor||s.role!=='city_manager'||gActor.type==='admin_geral')return send(res,403,{error:'Negócios/Parceiros é só para gestor/parceiro com login individual. Administração geral não aparece aqui.'});
    const city=gActor.city||(gActor.manager&&gActor.manager.city_id?db.prepare('SELECT * FROM cities WHERE id=?').get(gActor.manager.city_id):null);
    const partnerId=gActor.manager&&gActor.manager.partner_id?gActor.manager.partner_id:null;
    // v76: base do gestor/parceiro = cidade, região (cidade vinculada) ou estado;
    // parceiro só a própria base dentro desse escopo. Nunca Brasil/geral.
    const drivers=db.prepare('SELECT * FROM drivers ORDER BY name').all().filter(d=>scopeOk(d,gActor.scope)&&(!partnerId||d.partner_id===partnerId));
    return send(res,200,{ok:true,actor:actorPayload(gActor),city:city?pubCity(city):null,geral:false,administracao_geral:false,
      drivers:drivers.map(d=>{const x=pubDriver(d);return{id:x.id,matricula:x.matricula,name:x.name,category:x.category,city:x.city,uf:x.uf,vehicle:x.vehicle,plate:x.plate,status:x.status,online:x.online,vehicle_approved:x.vehicle_approved,partner_id:x.partner_id,selo:driverSelo(d),revisao:x.revisao}}),
      totals:{drivers:drivers.length,online:drivers.filter(d=>d.online).length,pending:drivers.filter(d=>d.status!=='aprovado').length},
      rastreio:(()=>{const dids=new Set(drivers.map(d=>d.id));const act=db.prepare("SELECT * FROM rides WHERE status IN('chamando','aceita','em_viagem','aguardando_pagamento') ORDER BY id DESC").all().filter(r=>dids.has(r.driver_id));const rids=new Set(db.prepare('SELECT id,driver_id FROM rides ORDER BY id DESC LIMIT 2000').all().filter(r=>dids.has(r.driver_id)).map(r=>r.id));return{em_corrida:act.map(r=>{const d=drivers.find(x=>x.id===r.driver_id);const ps=db.prepare('SELECT name,lat,lng FROM passengers WHERE id=?').get(r.passenger_id);return{ride_id:r.id,status:r.status,com_passageiro:r.status==='em_viagem',name:d?d.name:null,plate:d?d.plate:null,matricula:d?d.matricula:null,lat:d?d.lat:null,lng:d?d.lng:null,loc_at:d?d.loc_at:null,passenger_name:null,origin:r.origin,dest:r.dest}}),historico_recente:db.prepare('SELECT * FROM ride_tracking_events ORDER BY id DESC LIMIT 500').all().filter(e=>rids.has(e.ride_id)).slice(0,100).map(e=>pubRideEvent(e,false))}})(),
      note:'Painel só dos motoristas da sua base ('+scopeLabel(gActor.scope)+'). Sair da tela exige login+senha de novo.'})}
  if(gActor&&req.method==='GET'&&p==='/api/gestao/backup/status'){
   if(gActor.type!=='admin_geral')return send(res,403,{error:'Só o administrador geral vê o backup.'});
   const count=t=>{try{return db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c}catch(e){return 0}};
   let bytes=0;try{bytes=fs.statSync(DB_PATH).size}catch(e){}
   return send(res,200,{persistence:{...persistence,db_bytes:bytes},
    dados:{passageiros:count('passengers'),motoristas:count('drivers'),lojas:count('food_restaurants'),
     itens_cardapio:count('food_menu_items'),corridas:count('rides'),pedidos_food:count('food_orders'),
     mensagens_corrida:count('messages'),rastreio_corridas:count('ride_tracking_events'),mensagens_food:count('food_order_messages'),
     viagens_agendadas:count('scheduled_rides'),fechamentos_motorista:count('driver_daily_closings'),
     sessoes:count('sessions'),aparelhos:count('devices'),gestores_cidade:count('city_managers'),
     parceiros:count('partners'),cidades:count('cities')},
    aviso:persistence.persistent?'Banco externo configurado: atualização/reinício restaura todos os dados do Postgres.'
     :'SEM banco externo: os dados estão em disco temporário e atualização/reinício pode apagar clientes, cashback, pontos, ganhos, Gestão, lojas, pedidos e corridas. Configure DATABASE_URL (Neon gratuito recomendado) no Render.'})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/backup/now'){
   if(gActor.type!=='admin_geral')return send(res,403,{error:'Só o administrador geral salva o backup.'});
   const b=await body(req);
   if(!DATABASE_URL)return send(res,409,{error:'Banco externo ainda não configurado (DATABASE_URL). Exporte o backup completo e configure o Neon gratuito no Render.'});
   scheduleDbBackup(0);return send(res,202,{ok:true,note:'Backup completo sendo salvo agora no banco externo (Postgres).'})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/backup/export'){
   if(gActor.type!=='admin_geral')return send(res,403,{error:'Só o administrador geral exporta o backup.'});
   const b=await body(req);
   try{db.exec('PRAGMA wal_checkpoint(TRUNCATE)')}catch(e){}
   const data=fs.readFileSync(DB_PATH);
   res.writeHead(200,{'Content-Type':'application/octet-stream',
    'Content-Disposition':'attachment; filename="up-top-backup-completo.db"','Content-Length':data.length});
   return res.end(data)}
  if(gActor&&req.method==='GET'&&p==='/api/gestao/devices'){
   if(gActor.type!=='admin_geral')return send(res,403,{error:'Só o administrador geral vê os aparelhos vinculados. Gestor de cidade só vê os dados da cidade dele.'}); // v70
   const rows=db.prepare('SELECT role,uid,device_id,created_at,last_seen_at FROM devices ORDER BY last_seen_at DESC LIMIT 200').all();
   const nameOf=(role,uid)=>{try{const t={passenger:'passengers',driver:'drivers',restaurant:'food_restaurants',city_manager:'city_managers'}[role];if(!t)return role==='gestao'?'Gestão (administrador geral)':role;const r=db.prepare(`SELECT name FROM ${t} WHERE id=?`).get(uid);return r?r.name:role+' #'+uid}catch(e){return role}};
   return send(res,200,{devices:rows.map(d=>({...d,name:nameOf(d.role,d.uid),last_seen_at_br:fmtBR(d.last_seen_at),created_at_br:fmtBR(d.created_at)}))})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/devices/revoke'){
   if(gActor.type!=='admin_geral')return send(res,403,{error:'Só o administrador geral revoga aparelho.'});
   const b=await body(req);
   const role=String(b.role||''),uid=+b.uid,deviceId=String(b.device_id||'');
   if(!role||!deviceId)return send(res,400,{error:'Informe perfil e aparelho.'});
   db.prepare('DELETE FROM sessions WHERE role=? AND uid=? AND device_id=?').run(role,uid,deviceId);
   db.prepare('DELETE FROM devices WHERE role=? AND uid=? AND device_id=?').run(role,uid,deviceId);
   return send(res,200,{ok:true,note:'Aparelho revogado: a sessão dele foi encerrada. Para voltar, a pessoa entra de novo com documento/celular ou e-mail + senha naquele aparelho.'})}
  if(gActor&&req.method==='GET'&&p==='/api/gestao/brasil/estados'){
    const scope=gActor.scope||{type:'brasil'};
    const dash=gestaoDashboard(scope,gActor.type==='admin_geral');
    return send(res,200,{ok:true,actor:actorPayload(gActor),scope:dash.scope,estados:dash.brasil.estados,fonte:'IBGE (municípios) + cadastros Up Top'})}
  if(gActor&&req.method==='GET'&&p==='/api/gestao/brasil/municipios'){
    const scope=gActor.scope||{type:'brasil'};
    let uf=String(u.searchParams.get('uf')||'').trim().toUpperCase();
    if(scope.type!=='brasil')uf=scope.uf||uf;
    if(!UFS.includes(uf))return send(res,400,{error:'Informe a UF do estado.'});
    const q=normPlace(u.searchParams.get('q')||'');
    const ibge=await ibgeMunicipios(uf);
    const cadastradas=db.prepare('SELECT * FROM cities WHERE uf=? ORDER BY name').all(uf);
    const online=db.prepare("SELECT city,uf,online FROM drivers WHERE online=1").all().filter(d=>String(d.uf||'').toUpperCase()===uf);
    const gestores=db.prepare('SELECT * FROM city_managers').all().filter(m=>managerScope(m).uf===uf);
    const byKey={};
    const add=(nome,extra)=>{const k=normPlace(nome);if(!k)return;byKey[k]=byKey[k]||{nome,uf,cadastrada:false,ativa:false,veiculos_online:0,gestores:[],populacao:null,capital:isCapitalCity(nome,uf),acesso_liberado:true,cadastro_passageiro_motorista_liberado:true,limite_populacao:null,aprovacao_cidade_necessaria:false,aprovacao_automatica:false,gestor_aprovacao_automatica:false,access_label:cityAccessLabel()};Object.assign(byKey[k],extra||{})};
    if(ibge)for(const x of ibge)add(x.nome,{ibge_id:x.id});
    for(const c of cadastradas)add(c.name,{cadastrada:true,populacao:c.population,capital:!!c.is_capital,city_id:c.id,acesso_liberado:true,cadastro_passageiro_motorista_liberado:true,limite_populacao:null,aprovacao_cidade_necessaria:false,aprovacao_automatica:cityManagerAutoApproved(c),gestor_aprovacao_automatica:cityManagerAutoApproved(c),access_label:cityAccessLabel()});
    for(const d of online){if(!d.city)continue;add(d.city,{});byKey[normPlace(d.city)].veiculos_online++;byKey[normPlace(d.city)].ativa=true}
    for(const m of gestores){const ms=managerScope(m);if(ms.type==='cidade'&&ms.city){add(ms.city.name,{});byKey[normPlace(ms.city.name)].gestores.push({gestao_code:m.gestao_code,name:m.name,status:m.status});byKey[normPlace(ms.city.name)].ativa=true}}
    let list=Object.values(byKey);
    if(scope.type==='cidade'&&scope.city)list=list.filter(x=>normPlace(x.nome)===normPlace(scope.city.name));
    if(q)list=list.filter(x=>normPlace(x.nome).includes(q));
    list.sort((a,b)=>(b.veiculos_online-a.veiculos_online)||a.nome.localeCompare(b.nome,'pt-BR'));
    return send(res,200,{ok:true,uf,estado:UF_NAMES[uf],fonte:ibge?'IBGE':'cadastros Up Top (IBGE indisponível agora)',total:list.length,municipios:list.slice(0,300)})}
  const regularizeMatch=p.match(/^\/api\/gestao\/rides\/(\d+)\/regularize-payment$/);
  if(gActor&&req.method==='POST'&&regularizeMatch){const b=await body(req);const ride=db.prepare('SELECT * FROM rides WHERE id=?').get(+regularizeMatch[1]);
    if(!ride)return send(res,404,{error:'Corrida não encontrada.'});
    if(!(gActor.type==='admin_geral'||scopeOk({city:ride.origin_city,uf:ride.origin_uf},gActor.scope)))return send(res,403,{error:'Regularização só da sua cidade/base. Administração geral regulariza todas.'});
    if(ride.status==='finalizada')return send(res,200,{ok:true,ride:pubRide(ride,false,s),note:'Corrida já paga/finalizada; histórico preservado.'});
    const isFee=ride.status==='cancelada'&&ride.cancellation_fee_status==='pendente';
    if(ride.status!=='aguardando_pagamento'&&!isFee)return send(res,409,{error:'Corrida não está com pagamento pendente.'});
    if(b.pagamento_confirmado!==true&&b.confirmed!==true)return send(res,400,{error:'Confirme o pagamento recebido pela central para regularizar e liberar o passageiro.',code:'confirmar_pagamento_central'});
    if(isFee){const t=now();db.prepare("UPDATE rides SET cancellation_fee_status='repassada_motorista',cancellation_fee_paid_at=?,cancellation_fee_repasse_at=? WHERE id=?").run(t,t,ride.id);
      recordRideEvent(ride.id,'taxa_cancelamento_paga_central',{actor_role:'gestao_central',actor_id:0,note:'valor '+ride.cancellation_fee});
      recordRideEvent(ride.id,'taxa_cancelamento_repassada_motorista',{actor_role:'gestao_central',actor_id:0,note:'repasse integral '+ride.cancellation_fee+' ao motorista'});
      return send(res,200,{ok:true,ride:pubRide(db.prepare('SELECT * FROM rides WHERE id=?').get(ride.id),false,s),note:'Taxa de cancelamento paga à central e repassada integralmente ao motorista. Passageiro liberado. Histórico preservado.'})}
    if(!ride.payment_accepted_at){db.prepare('UPDATE rides SET payment_accepted_at=? WHERE id=?').run(now(),ride.id);recordRideEvent(ride.id,'cliente_aceitou_valor',{actor_role:'gestao_central',actor_id:0,km:ride.final_km,note:'regularizado junto à central, valor '+ride.final_price})}
    const paid=applyRidePaid(ride.id,'gestao_central',0);
    return send(res,200,{ok:true,ride:pubRide(paid,false,s),note:'Pagamento regularizado junto à central. Passageiro liberado para solicitar corrida novamente. Histórico/rastreio preservados.'})}
  const gestaoCancelMatch=p.match(/^\/api\/gestao\/rides\/(\d+)\/cancel$/);
  if(gActor&&req.method==='POST'&&gestaoCancelMatch){
    if(gActor.type!=='admin_geral')return send(res,403,{error:'Só a administração central 0001 cancela corrida ativa.'});
    await body(req);
    const ride=db.prepare('SELECT * FROM rides WHERE id=?').get(+gestaoCancelMatch[1]);
    if(!ride)return send(res,404,{error:'Corrida não encontrada.'});
    const cancelled=cancelRideByAdmin(ride,'cancelada pela administração central, sem taxa');
    if(!cancelled)return send(res,409,{error:'Corrida não está ativa (status '+ride.status+').'});
    return send(res,200,{ok:true,ride:pubRide(cancelled,false,s),note:'Corrida cancelada pela administração, sem taxa. Motorista e passageiro liberados, taxímetro zerado, histórico preservado.'})}
  const trackingMatch=p.match(/^\/api\/gestao\/rides\/(\d+)\/tracking$/);
  if(gActor&&req.method==='GET'&&(trackingMatch||p==='/api/gestao/tracking')){
    const rideId=trackingMatch?+trackingMatch[1]:+u.searchParams.get('ride_id');
    if(rideId){const ride=db.prepare('SELECT * FROM rides WHERE id=?').get(rideId);if(!ride)return send(res,404,{error:'Corrida não encontrada.'});
      const inScope=gActor.type==='admin_geral'||scopeOk({city:ride.origin_city,uf:ride.origin_uf},gActor.scope);
      if(!inScope)return send(res,403,{error:'Rastreio só da sua cidade/base. Administração geral vê todas.'});
      const drv=ride.driver_id?db.prepare('SELECT name,matricula,plate,lat,lng,loc_at,city,uf FROM drivers WHERE id=?').get(ride.driver_id):null;
      const ps=db.prepare('SELECT name,lat,lng,loc_at FROM passengers WHERE id=?').get(ride.passenger_id);
      return send(res,200,{ok:true,ride:{id:ride.id,status:ride.status,origin:ride.origin,dest:ride.dest,origin_city:ride.origin_city,origin_uf:ride.origin_uf,est_km:ride.est_km,final_km:ride.final_km,created_at:ride.created_at,created_at_br:fmtBR(ride.created_at),finished_at:ride.finished_at,finished_at_br:fmtBR(ride.finished_at)},motorista:drv?{name:drv.name,matricula:drv.matricula,plate:drv.plate,lat:drv.lat,lng:drv.lng,loc_at:drv.loc_at,city:drv.city,uf:drv.uf}:null,passageiro:ps?{name:gActor.type==='admin_geral'?ps.name:null,lat:ps.lat,lng:ps.lng,loc_at:ps.loc_at}:null,timeline:rideTrackingTimeline(ride.id,gActor.type==='admin_geral')})}
    const limit=Math.min(200,Math.max(1,+u.searchParams.get('limit')||100));
    const scoped=db.prepare('SELECT * FROM rides ORDER BY id DESC LIMIT 2000').all().filter(r=>gActor.type==='admin_geral'||scopeOk({city:r.origin_city,uf:r.origin_uf},gActor.scope));
    const ids=new Set(scoped.map(r=>r.id));
    const events=db.prepare('SELECT * FROM ride_tracking_events ORDER BY id DESC LIMIT 1000').all().filter(e=>ids.has(e.ride_id)).slice(0,limit).map(e=>pubRideEvent(e,gActor.type==='admin_geral'));
    return send(res,200,{ok:true,escopo:gActor.type==='admin_geral'?'geral':'cidade',eventos:events})}
  if(gActor&&req.method==='GET'&&p==='/api/gestao/overview'){
    if(gActor.type!=='admin_geral')return send(res,403,{error:'Administração geral é só do administrador central 0001. Gestor/parceiro usa Negócios, só com os motoristas da própria cidade.'});
    const scope=gActor.scope||{type:'brasil'};
    const allDrivers=db.prepare('SELECT * FROM drivers ORDER BY id DESC').all();
    const allRestaurants=db.prepare('SELECT * FROM food_restaurants ORDER BY id DESC').all();
    const drivers=allDrivers.filter(d=>scopeOk(d,scope)); // v70
    const restaurants=allRestaurants.filter(r=>scopeOk(r,scope));
    const driverIds=new Set(drivers.map(d=>d.id)),restaurantIds=new Set(restaurants.map(r=>r.id));
    const rides=db.prepare('SELECT * FROM rides ORDER BY id DESC').all().filter(r=>scope.type==='brasil'||canGestaoRide(s,r));
    processAllFoodDeliveryQueues();const foodOrders=db.prepare('SELECT * FROM food_orders ORDER BY id DESC').all().filter(o=>scope.type==='brasil'||canGestaoFood(s,o));
    const finRides=rides.filter(r=>r.status==='finalizada');
    const cities=db.prepare('SELECT * FROM cities ORDER BY uf,name').all().filter(c=>scopeOk({city:c.name,uf:c.uf},scope));
    const managers=db.prepare('SELECT * FROM city_managers ORDER BY id').all().filter(m=>{const ms=managerScope(m);if(scope.type==='brasil')return true;if(scope.type==='estado')return ms.uf===scope.uf;return ms.type==='cidade'&&ms.city&&scope.city&&ms.city.id===scope.city.id});
    return send(res,200,{...serverTime(),actor:actorPayload(gActor),scope_city:scope.type==='cidade'?pubCity(scope.city):null,
      cities:cities.map(pubCity),city_managers:managers.map(pubCityManager),password_reset_requests:scopedResetRequests(gActor),partners:db.prepare('SELECT * FROM partners ORDER BY brand_name').all().filter(x=>scopeOk({city:x.city,uf:x.uf},scope)).map(x=>pubPartner(x,scope)),
      drivers:drivers.map(d=>({...pubDriver(d),selo:driverSelo(d)})),rides:rides.slice(0,50).map(r=>pubRide(r,gActor.type==='admin_geral',s)),
      restaurants:restaurants.map(r=>pubRestaurant(r,gActor.type==='admin_geral'?{role:'gestao'}:null)),food_orders:foodOrders.slice(0,50).map(o=>pubFoodOrder(o,s)),service_locks:gActor.type==='admin_geral'?getServiceLocks():null,geral_restrito_administrador:gActor.type!=='admin_geral',
      fares:gActor.type==='admin_geral'?getSet('fares'):null,food_fees:gActor.type==='admin_geral'?foodFees():null,food_min_order:gActor.type==='admin_geral'?FOOD_MIN_ORDER:null,food_split:gActor.type==='admin_geral'?getSet('food_split'):null,driver_registration:gActor.type==='admin_geral'?driverRegistrationConfig():null,registration_campaign:gActor.type==='admin_geral'?registrationCampaignConfig():null,cashback_pct:gActor.type==='admin_geral'?getSet('cashback_pct'):null,
      driver_closings:await (async()=>{processDailyClosings();const rows=db.prepare('SELECT * FROM driver_daily_closings ORDER BY day DESC,id DESC LIMIT 100').all().filter(c=>driverIds.has(c.driver_id));const out=[];for(const c of rows)out.push(await pubClosing(c));return out})(),platform_pix_cadastrado:gActor.type==='admin_geral'?!!platformPix():null,mapbox:gActor.type==='admin_geral'?mapboxStatus():null,auth_mode:'login_senha',operation_code_required:false,dashboard:gestaoDashboard(scope,gActor.type==='admin_geral'),
      totals:{rides:finRides.length,revenue:money(finRides.reduce((a,r)=>a+(r.final_price||0),0)),drivers:money(finRides.reduce((a,r)=>a+(r.driver_share||0),0)),guarantee:money(finRides.reduce((a,r)=>a+(r.guarantee||0),0)),platform:money(finRides.reduce((a,r)=>a+(r.platform_share||0),0)),legal:money(finRides.reduce((a,r)=>a+(r.legal_share||0),0)),partner:money(finRides.reduce((a,r)=>a+(r.partner_share||0),0))}})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/protection-code'){
    return send(res,410,{error:'Código de operação/proteção removido: a Gestão é só login inicial matrícula+senha, sem código/senha de confirmação nas operações.',operation_code_removed:true})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/platform-pix'){const b=await body(req);if(gActor.type!=='admin_geral')return send(res,403,{error:'Só administrador geral cadastra a chave Pix da plataforma.'});
    
    if(!validPixKey(b.pix_key))return send(res,400,{error:'Chave Pix inválida.'});
    setSet('platform_pix',{pix_key:String(b.pix_key).trim(),pix_name:b.pix_name||'Up Top Brasil',pix_city:b.pix_city||'BRASIL'});
    processDailyClosings();for(const d of db.prepare("SELECT * FROM drivers WHERE signup_fee_status='pendente'").all())ensureDriverSignupFee(d);return send(res,200,{ok:true,note:'Chave Pix da plataforma salva. Os fechamentos e as taxas de cadastro de motorista pendentes já geram o Pix para a central.'})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/mapbox'){const b=await body(req);if(gActor.type!=='admin_geral')return send(res,403,{error:'Só administrador geral configura o Mapbox.'});
    
    if(b.clear){setSet('mapbox',{access_token:'',style_url:'',enabled:false});return send(res,200,{ok:true,mapbox:mapboxStatus(),note:'Token do Mapbox removido da Gestão. O mapa atual volta a ser usado.'})}
    const accessToken=String(b.access_token||b.api_key||'').trim(),styleUrl=String(b.style_url||'').trim();
    if(accessToken&&!validMapboxToken(accessToken))return send(res,400,{error:'Token do Mapbox inválido. Cole só o token público (começa com pk.), sem espaços; nunca use token secreto sk.'});
    if(!validMapboxStyle(styleUrl))return send(res,400,{error:'Estilo Mapbox inválido. Use mapbox://styles/usuario/estilo ou deixe vazio.'});
    const old=mapboxStored();const finalToken=accessToken||String(old.access_token||'').trim();
    if(finalToken&&!validMapboxToken(finalToken))return send(res,400,{error:'Token do Mapbox inválido. Cole só o token público (começa com pk.); nunca use token secreto sk.'});
    setSet('mapbox',{access_token:finalToken,style_url:styleUrl,enabled:b.enabled!==false});
    const st=mapboxStatus();
    return send(res,200,{ok:true,mapbox:st,note:st.enabled?'Mapbox configurado. Mapa, 3D e busca digitável de destino passam a usar o Mapbox; se ele falhar, o mapa/busca atual assume.':st.configured?'Token salvo, mas Mapbox desligado. O mapa/busca atual continua em uso.':'Sem token do Mapbox: o mapa/busca atual continua em uso.'})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/fictitious-drivers/offline'){await body(req);
    if(gActor.type!=='admin_geral')return send(res,403,{error:'Só o administrador geral (Gestão 0001) pode deixar motorista TESTE offline.'});
    const result=await offlineFictitiousDrivers(gActor);return send(res,200,{ok:true,...result,note:result.offline_drivers?('Motorista(s) TESTE online deixado(s) offline: matrícula(s) '+result.matriculas.join(', ')+'. Cadastro mantido para futuros testes; motoristas reais não foram tocados.'):'Nenhum motorista TESTE online agora. Nada foi alterado.'})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/fictitious-drivers/clear'){const b=await body(req);
    if(gActor.type!=='admin_geral')return send(res,403,{error:'Só o administrador geral (Gestão 0001) pode zerar motoristas fictícios.'});
    
    try{const result=clearFictitiousDrivers(gActor);return send(res,200,{ok:true,...result,note:result.removed_drivers?('Fictícios zerados com segurança: '+result.removed_drivers+' motorista(s) TESTE removido(s), '+result.removed_closings+' fechamento(s)/inadimplência(s) e taxas fictícias apagados. Motoristas reais não foram tocados.'):'Nenhum motorista fictício TESTE encontrado. Nada foi apagado.'})}
    catch(e){if(e.code==='FICTITIOUS_ACTIVE')return send(res,409,{error:e.message,ficticios_motoristas:e.summary});throw e}}
  const closingGestao=p.match(/^\/api\/gestao\/driver-closings\/(\d+)\/(paid|reopen)$/);
  if(gActor&&req.method==='POST'&&closingGestao){const b=await body(req);
    if(closingGestao[2]==='paid'&&idemReplay(req,res,'gestao:closing:'+closingGestao[1]+':paid',b))return;
    processDailyClosings();
    const c=db.prepare('SELECT * FROM driver_daily_closings WHERE id=?').get(+closingGestao[1]);
    if(!c)return send(res,404,{error:'Fechamento não encontrado.'});
    const drv=db.prepare('SELECT * FROM drivers WHERE id=?').get(c.driver_id);
    if(gActor.type!=='admin_geral'&&!scopeOk(drv,gActor.scope))return send(res,403,{error:'Fechamento de motorista fora da sua área ('+scopeLabel(gActor.scope)+').'});
    if(closingGestao[2]==='paid'&&c.day>=daySP(now())&&c.amount_due>0&&c.status!=='pago')return send(res,409,{error:'O fechamento de hoje ainda está aberto (fecha à 00h); pagar agora apagaria o resto do dia.',code:'closing_day_open',closing:await pubClosing(c)});
    if(closingGestao[2]==='paid')db.prepare("UPDATE driver_daily_closings SET status='pago',paid_at=?,paid_by='gestao',updated_at=? WHERE id=?").run(now(),now(),c.id);
    else db.prepare("UPDATE driver_daily_closings SET status='aguardando_pagamento',paid_at=NULL,paid_by=NULL,updated_at=? WHERE id=?").run(now(),c.id);
    processDailyClosings();
    if(closingGestao[2]==='paid')return idemSend(req,res,'gestao:closing:'+c.id+':paid',b,200,{ok:true,closing:await pubClosing(db.prepare('SELECT * FROM driver_daily_closings WHERE id=?').get(c.id))});
    return send(res,200,{ok:true,closing:await pubClosing(db.prepare('SELECT * FROM driver_daily_closings WHERE id=?').get(c.id))})}
  const signupFeeGestao=p.match(/^\/api\/gestao\/drivers\/(\d+)\/signup-fee\/(paid|reopen)$/);
  if(gActor&&req.method==='POST'&&signupFeeGestao){
    if(gActor.type!=='admin_geral')return send(res,403,{error:'A taxa de cadastro do motorista vai para a central: só o administrador geral confirma/reabre.'});
    const fb=await body(req);
    if(signupFeeGestao[2]==='paid'&&idemReplay(req,res,'gestao:signup-fee-paid:'+signupFeeGestao[1],fb))return;
    let drv=db.prepare('SELECT * FROM drivers WHERE id=?').get(+signupFeeGestao[1]);
    if(!drv)return send(res,404,{error:'Motorista não encontrado.'});
    if(signupFeeGestao[2]==='paid')db.prepare("UPDATE drivers SET signup_fee_status='pago',signup_fee_paid_at=?,signup_fee_paid_by='central' WHERE id=?").run(now(),drv.id);
    else db.prepare("UPDATE drivers SET signup_fee_status='pendente',signup_fee_paid_at=NULL,signup_fee_paid_by=NULL,signup_fee_exempt_at=NULL,signup_fee_exempt_reason=NULL,signup_fee_due_at=?,referral_deadline_at=? WHERE id=?").run(addMs(now(),DRIVER_SIGNUP_FEE_DAYS*86400000),addMs(now(),DRIVER_REFERRAL_HOURS*3600000),drv.id);
    drv=db.prepare('SELECT * FROM drivers WHERE id=?').get(drv.id);
    if(signupFeeGestao[2]==='paid')return idemSend(req,res,'gestao:signup-fee-paid:'+drv.id,fb,200,{ok:true,signup_fee:await pubDriverSignupFee(drv)});
    return send(res,200,{ok:true,signup_fee:await pubDriverSignupFee(drv)});
  }
  if(gActor&&req.method==='GET'&&p==='/api/gestao/password-resets'){
    return send(res,200,{...serverTime(),actor:actorPayload(gActor),password_reset_requests:scopedResetRequests(gActor),
      note:'Pedidos de "esqueci minha senha" da sua cidade. Gere o link e envie para o contato da pessoa; ela cria a nova senha e você não vê a senha.'})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/password-resets/link'){
    const b=await body(req);
    const r=db.prepare("SELECT * FROM password_reset_requests WHERE id=? AND status<>'resolvido'").get(+b.request_id);
    if(!r)return send(res,404,{error:'Pedido de redefinição não encontrado ou já resolvido.'});
    if(r.profile==='passageiro'&&gActor.type!=='admin_geral')return send(res,403,{error:'Dados do passageiro só a administração central 0001 acessa.'});if(!resetScopeOk(gActor,r))return send(res,403,{error:'Este pedido é de outra cidade (ou é o seu próprio acesso). Só a Gestão daquela cidade gera o link.'});
    const token=crypto.randomBytes(24).toString('hex');
    const expires=new Date(Date.now()+RESET_TTL_MS).toISOString();
    db.prepare('UPDATE password_reset_requests SET token_hash=?,token_expires_at=?,link_generated_at=?,link_generated_by=? WHERE id=?')
      .run(hash(token),expires,now(),gActor.label,r.id);
    const origin=String(b.origin||'').replace(/\/+$/,'');
    const resetPath='/redefinir-senha?token='+token;
    const resetUrl=origin?origin+resetPath:resetPath;
    const msg='Olá, '+r.name+'! Aqui é a Gestão Up Top'+(r.city?' de '+r.city+(r.uf?'/'+r.uf:''):'')+'. Para criar uma nova senha, abra este link (vale 2 horas e só pode ser usado uma vez): '+resetUrl;
    const phoneDigits=String(r.phone||'').replace(/\D/g,'');
    const waPhone=phoneDigits?(phoneDigits.startsWith('55')?phoneDigits:'55'+phoneDigits):null;
    return send(res,200,{ok:true,request:pubResetRequest(db.prepare('SELECT * FROM password_reset_requests WHERE id=?').get(r.id),gActor),
      reset_url:resetUrl,reset_path:resetPath,expires_at:expires,expires_at_br:fmtBR(expires),
      contato:{phone:r.phone||null,email:r.email||null,
        whatsapp_url:waPhone?'https://wa.me/'+waPhone+'?text='+encodeURIComponent(msg):null,
        email_url:r.email?'mailto:'+r.email+'?subject='+encodeURIComponent('Up Top Brasil — criar nova senha')+'&body='+encodeURIComponent(msg):null},
      note:'Envie o link para o contato da pessoa (WhatsApp ou e-mail). Ela cria a nova senha; você não vê a senha. Link de uso único, expira em 2 horas. Gerar outro link invalida o anterior.'})}

  if(gActor&&req.method==='POST'&&p==='/api/gestao/password-resets/generate'){
    // Gestão gera direto (Clientes/Motoristas): token aleatório, só hash no
    // banco, expira em 2h, uso único. Motorista cria nova senha sem a Gestão
    // ver; passageiro recebe link seguro de reentrada, sem criar senha.
    const b=await body(req);const profile=String(b.profile||'').trim();const accountId=+b.account_id;
    if(!['motorista','passageiro'].includes(profile)||!accountId)return send(res,400,{error:'Informe profile motorista/passageiro e account_id.'});if(profile==='passageiro'&&gActor.type!=='admin_geral')return send(res,403,{error:'Dados do passageiro só a administração central 0001 acessa.'});
    let acc=null;
    if(profile==='motorista'){const d=db.prepare('SELECT * FROM drivers WHERE id=?').get(accountId);
      if(!d)return send(res,404,{error:'Motorista não encontrado.'});
      if(gActor.type!=='admin_geral'&&!scopeOk(d,gActor.scope))return send(res,403,{error:'Você só gera link para motorista da sua cidade ('+scopeLabel(gActor.scope)+').'});
      acc={name:d.name,city:d.current_city||d.city||'',uf:d.current_uf||d.uf||'',phone:d.phone||null,email:d.email||null}}
    else{const ps=db.prepare('SELECT * FROM passengers WHERE id=?').get(accountId);
      if(!ps)return send(res,404,{error:'Passageiro não encontrado.'});
      const inScope=gActor.type==='admin_geral'||scopeOk({city:ps.city||ps.current_city,uf:ps.uf||ps.current_uf},gActor.scope)
        ||db.prepare('SELECT origin_city,origin_uf FROM rides WHERE passenger_id=?').all(ps.id).some(r=>scopeOk({city:r.origin_city,uf:r.origin_uf},gActor.scope));
      if(!inScope)return send(res,403,{error:'Você só gera link para cliente da sua cidade ('+scopeLabel(gActor.scope)+').'});
      acc={name:ps.name,city:ps.city||ps.current_city||'',uf:ps.uf||ps.current_uf||'',phone:ps.phone||null,email:null}}
    const cityRow=acc.city?db.prepare('SELECT * FROM cities WHERE name_key=? AND uf=?').get(normPlace(acc.city),String(acc.uf||'').toUpperCase()):null;
    let reqRow=db.prepare("SELECT * FROM password_reset_requests WHERE profile=? AND account_id=? AND status<>'resolvido' ORDER BY id DESC").get(profile,accountId);
    if(reqRow)db.prepare('UPDATE password_reset_requests SET name=?,city=?,uf=?,city_id=?,phone=?,email=? WHERE id=?')
      .run(acc.name,acc.city,acc.uf,cityRow?cityRow.id:null,acc.phone,acc.email,reqRow.id);
    else{const info=db.prepare('INSERT INTO password_reset_requests(profile,account_id,name,city,uf,city_id,phone,email,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(profile,accountId,acc.name,acc.city,acc.uf,cityRow?cityRow.id:null,acc.phone,acc.email,'pendente',now());
      reqRow=db.prepare('SELECT * FROM password_reset_requests WHERE id=?').get(info.lastInsertRowid)}
    const token=crypto.randomBytes(24).toString('hex');
    const expires=new Date(Date.now()+RESET_TTL_MS).toISOString();
    db.prepare('UPDATE password_reset_requests SET token_hash=?,token_expires_at=?,link_generated_at=?,link_generated_by=? WHERE id=?')
      .run(hash(token),expires,now(),gActor.label,reqRow.id);
    const origin=String(b.origin||'').replace(/\/+$/,'');
    const resetPath='/redefinir-senha?token='+token;
    const resetUrl=origin?origin+resetPath:resetPath;
    const msg=profile==='passageiro'
      ?'Olá, '+acc.name+'! Aqui é a Gestão Up Top. Para entrar de novo na sua conta de passageiro (sem senha, só com seu celular), abra este link seguro (vale 2 horas e só pode ser usado uma vez): '+resetUrl
      :'Olá, '+acc.name+'! Aqui é a Gestão Up Top'+(acc.city?' de '+acc.city+(acc.uf?'/'+acc.uf:''):'')+'. Para criar uma nova senha, abra este link (vale 2 horas e só pode ser usado uma vez): '+resetUrl;
    const phoneDigits=String(acc.phone||'').replace(/\D/g,'');
    const waPhone=phoneDigits?(phoneDigits.startsWith('55')?phoneDigits:'55'+phoneDigits):null;
    return send(res,200,{ok:true,profile,sem_senha:profile==='passageiro',
      request:pubResetRequest(db.prepare('SELECT * FROM password_reset_requests WHERE id=?').get(reqRow.id),gActor),
      reset_url:resetUrl,reset_path:resetPath,expires_at:expires,expires_at_br:fmtBR(expires),
      contato:{phone:acc.phone,email:acc.email,whatsapp_url:waPhone?'https://wa.me/'+waPhone+'?text='+encodeURIComponent(msg):null},
      note:profile==='passageiro'?'Link seguro de reentrada gerado: passageiro não cria senha. Uso único, expira em 2 horas. Gerar outro invalida o anterior.'
        :'Link de redefinição gerado: a pessoa cria a nova senha e você não vê a senha. Uso único, expira em 2 horas. Gerar outro invalida o anterior.'})}
  if(gActor&&gActor.type==='admin_geral'&&req.method==='POST'&&p==='/api/gestao/cities'){
    const b=await body(req);
    
    const name=String(b.name||'').trim(),uf=String(b.uf||'').trim().toUpperCase(),population=Math.floor(+b.population||0);
    if(!name||!UFS.includes(uf)||population<=0)return send(res,400,{error:'Informe cidade, UF válida e população maior que zero.'});
    const capital=isCapitalCity(name,uf)||!!b.is_capital;
    const existing=db.prepare('SELECT * FROM cities WHERE name_key=? AND uf=?').get(normPlace(name),uf);
    const candidate={population,is_capital:capital?1:0};
    if(existing&&cityMaxManagers(candidate)===1&&activeCityManagers(existing.id)>1)
      return send(res,409,{error:'Esta cidade passaria a ter limite de 1 diretor, mas já tem vários gestores ativos. Revogue os excedentes antes de salvar.'});
    if(existing){
      db.prepare('UPDATE cities SET name=?,population=?,is_capital=?,updated_at=? WHERE id=?').run(name,population,capital?1:0,now(),existing.id);
      const city=db.prepare('SELECT * FROM cities WHERE id=?').get(existing.id);
      return send(res,200,{ok:true,city:pubCity(city),note:'Cidade atualizada: '+cityManagerLimitLabel(city)+' · '+cityAccessLabel(city)+'.'});
    }
    const info=db.prepare('INSERT INTO cities(name,name_key,uf,population,is_capital,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
      .run(name,normPlace(name),uf,population,capital?1:0,now(),now());
    const city=db.prepare('SELECT * FROM cities WHERE id=?').get(info.lastInsertRowid);
    return send(res,201,{ok:true,city:pubCity(city),note:'Cidade cadastrada: '+cityManagerLimitLabel(city)+' · '+cityAccessLabel(city)+'.'});
  }
  if(gActor&&gActor.type==='admin_geral'&&req.method==='POST'&&p==='/api/gestao/city-managers'){
    const b=await body(req);
    
    const scopeType=b.scope_type==='estado'?'estado':'cidade';
    const city=scopeType==='cidade'?db.prepare('SELECT * FROM cities WHERE id=?').get(+b.city_id):null;
    const uf=scopeType==='estado'?String(b.uf||'').trim().toUpperCase():(city?city.uf:null);
    const name=String(b.name||'').trim(),login=String(b.login||'').trim();
    if(scopeType==='cidade'&&!city)return send(res,400,{error:'Cadastre/selecione o município primeiro.'});
    if(scopeType==='estado'&&!UFS.includes(uf))return send(res,400,{error:'Selecione o estado (UF) do gestor.'});
    if(!name||login.length<3)return send(res,400,{error:'Informe nome e login do gestor.'});
    const hasPass=String(b.password||'').length>=8;
    if(b.password&&!hasPass)return send(res,400,{error:'Senha inicial do gestor: mínimo 8 caracteres — ou deixe em branco para gerar convite e ele criar a própria senha.'});
    const g=getSet('gestao');if(g&&login===g.login)return send(res,409,{error:'Este login é do administrador geral (Gestão 0001). Escolha outro.'});
    if(db.prepare('SELECT id FROM city_managers WHERE login=?').get(login))return send(res,409,{error:'Login já usado por outro gestor.'});
    const mgrEmail=normEmail(b.email);if(mgrEmail&&!validEmail(mgrEmail))return send(res,400,{error:'E-mail inválido.'});
    if(emailTaken('city_managers',mgrEmail))return send(res,409,{error:'E-mail já usado por outro gestor.'});
    let role='gestor';
    const autoApproved=scopeType==='cidade'&&cityManagerAutoApproved(city);
    const approved=b.approve===true||b.approve==='true'||autoApproved;
    if(scopeType==='cidade'){const max=cityMaxManagers(city);
      if(approved&&max!==null&&activeCityManagers(city.id)>=max)
        return send(res,409,{error:city.name+'/'+city.uf+' tem até 100 mil habitantes e já tem 1 diretor ativo. Revogue o atual antes de cadastrar outro.'});
      role=max===1?'diretor':'gestor';}
    const inviteCode=approved&&!hasPass?'UPTOP-GESTAO-'+crypto.randomBytes(6).toString('hex').toUpperCase():null;
    const code=approved?nextGestaoCode():null;
    const info=db.prepare('INSERT INTO city_managers(city_id,name,login,phone,email,pass_hash,role,status,created_at,scope_type,uf,gestao_code,invite_hash,invite_expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(city?city.id:null,name,login,normPhone(b.phone)||null,mgrEmail||null,hasPass?hash(b.password):hash(tok()),role,approved?'ativo':'pendente_aprovacao',now(),scopeType,uf,code,inviteCode?hash(inviteCode):null,inviteCode?new Date(Date.now()+30*864e5).toISOString():null);
    const manager=db.prepare('SELECT * FROM city_managers WHERE id=?').get(info.lastInsertRowid);
    const area=scopeType==='estado'?(UF_NAMES[uf]+'/'+uf+' (estado inteiro)'):(city.name+'/'+city.uf);
    return send(res,201,{ok:true,manager:pubCityManager(manager),gestao_code:code,invite_code:inviteCode,approved,auto_approved:autoApproved,
      note:approved?(code+(autoApproved?' liberado automaticamente como gestor — cidade acima de 5 mil habitantes — para ':' aprovado e liberado para ')+area+'. Ele abre só a área dele.'+(inviteCode?' Envie o código de convite: ele ativa e cria a própria senha.':'')):('Gestor cadastrado para '+area+', aguardando aprovação da Gestão 0001. Sem código aprovado, sem acesso de gestor — Corridas liberadas para todo o Brasil.')});
  }
  if(gActor&&gActor.type==='admin_geral'&&req.method==='POST'&&p==='/api/gestao/city-managers/approve'){
    const b=await body(req);
    
    const manager=db.prepare('SELECT * FROM city_managers WHERE id=?').get(+b.manager_id);
    if(!manager)return send(res,404,{error:'Gestor não encontrado.'});
    if(manager.status==='ativo'&&manager.gestao_code)return send(res,409,{error:'Gestor já aprovado com '+manager.gestao_code+'.'});
    if(manager.scope_type!=='estado'&&manager.city_id){const city=db.prepare('SELECT * FROM cities WHERE id=?').get(manager.city_id);const max=cityMaxManagers(city);
      if(max!==null&&activeCityManagers(city.id)>=max)return send(res,409,{error:city.name+'/'+city.uf+' já tem 1 diretor ativo. Revogue o atual antes de aprovar outro.'});}
    const code=manager.gestao_code||nextGestaoCode();
    const needsInvite=!manager.invite_hash&&b.with_invite!==false;
    const inviteCode=needsInvite?'UPTOP-GESTAO-'+crypto.randomBytes(6).toString('hex').toUpperCase():null;
    db.prepare("UPDATE city_managers SET status='ativo',revoked_at=NULL,gestao_code=?,invite_hash=COALESCE(?,invite_hash),invite_expires_at=COALESCE(?,invite_expires_at) WHERE id=?")
      .run(code,inviteCode?hash(inviteCode):null,inviteCode?new Date(Date.now()+30*864e5).toISOString():null,manager.id);
    const updated=db.prepare('SELECT * FROM city_managers WHERE id=?').get(manager.id);
    return send(res,200,{ok:true,manager:pubCityManager(updated),gestao_code:code,invite_code:inviteCode,
      note:code+' aprovado e liberado pela Gestão 0001 para '+scopeLabel(managerScope(updated))+'.'+(inviteCode?' Envie o convite: ele ativa e cria a própria senha.':'')});
  }
  if(gActor&&gActor.type==='admin_geral'&&req.method==='POST'&&(p==='/api/gestao/city-managers/revoke'||p==='/api/gestao/city-managers/reactivate')){
    const b=await body(req);
    
    const manager=db.prepare('SELECT * FROM city_managers WHERE id=?').get(+b.manager_id);
    if(!manager)return send(res,404,{error:'Gestor/Cidade não encontrado.'});
    if(p.endsWith('/revoke')){
      db.prepare("UPDATE city_managers SET status='revogado',revoked_at=? WHERE id=?").run(now(),manager.id);
      db.prepare("DELETE FROM sessions WHERE role='city_manager' AND uid=?").run(manager.id);
    }else{
      const city=manager.city_id?db.prepare('SELECT * FROM cities WHERE id=?').get(manager.city_id):null,max=city?cityMaxManagers(city):null;
      if(city&&max!==null&&activeCityManagers(city.id)>=max)
        return send(res,409,{error:city.name+'/'+city.uf+' já tem 1 diretor ativo. Revogue o atual antes de reativar outro.'});
      db.prepare("UPDATE city_managers SET status='ativo',revoked_at=NULL WHERE id=?").run(manager.id);
    }
    const updated=db.prepare('SELECT * FROM city_managers WHERE id=?').get(manager.id);
    return send(res,200,{ok:true,manager:pubCityManager(updated),note:updated.status==='ativo'?'Acesso reativado.':'Acesso revogado e sessões encerradas.'});
  }
  if(gActor&&req.method==='POST'&&(p==='/api/gestao/change-password'||p==='/api/gestao/city-managers/change-password')){
    const b=await body(req);
    
    if(String(b.new_password||'').length<8)return send(res,400,{error:'Nova senha: mínimo 8 caracteres.'});
    if(gActor.type==='admin_geral'){const g=getSet('gestao');setSet('gestao',{...g,pass_hash:hash(b.new_password)});syncCentralAccounts()}
    else db.prepare('UPDATE city_managers SET pass_hash=? WHERE id=?').run(hash(b.new_password),gActor.manager.id);
    const curToken=(req.headers.authorization||'').replace('Bearer ','');
    db.prepare('DELETE FROM sessions WHERE role=? AND uid=? AND token<>?').run(s.role,s.uid,curToken);
    return send(res,200,{ok:true,note:'Senha da Gestão alterada. Outras sessões foram encerradas; esta continua logada.'});
  }

  // ===== Parceiro Up Top: dono de outro aplicativo mantém marca/logo, vira
  // Gestor/Cidade, base de motoristas separada sincronizada no mesmo servidor.
  // Corridas da base dele: motorista 83, fundo 5, parceiro 5, Up Top 5, jurídico 2.
  // Sem parceiro: 83/5/10/2.
  if(gActor&&gActor.type==='admin_geral'&&req.method==='POST'&&p==='/api/gestao/partners'){
    const b=await body(req);
    
    const brand=cleanText(b.brand_name||b.name,120),owner=cleanText(b.owner_name||b.name,120),login=String(b.login||'').trim().replace(/[^A-Za-z0-9._@-]/g,'').slice(0,80);
    if(!brand||!owner||login.length<3)return send(res,400,{error:'Informe marca do parceiro, dono e login do Gestor/Cidade.'});
    const logo=b.logo||null;
    if(!validLogo(logo))return send(res,400,{error:'Logo inválida: envie imagem jpeg/png/webp ou URL https válida.'});
    let city=b.city_id?db.prepare('SELECT * FROM cities WHERE id=?').get(+b.city_id):null;
    if(!city&&b.city&&b.uf){
      const uf=String(b.uf).toUpperCase(),pop=Math.floor(+b.population||0);
      if(!UFS.includes(uf)||pop<=0)return send(res,400,{error:'Informe cidade/UF/população do parceiro.'});
      city=db.prepare('SELECT * FROM cities WHERE name_key=? AND uf=?').get(normPlace(b.city),uf);
      if(!city){const info=db.prepare('INSERT INTO cities(name,name_key,uf,population,is_capital,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(String(b.city).trim(),normPlace(b.city),uf,pop,isCapitalCity(b.city,uf)?1:0,now(),now());city=db.prepare('SELECT * FROM cities WHERE id=?').get(info.lastInsertRowid)}
    }
    if(!city)return send(res,400,{error:'Selecione/cadastre a cidade do parceiro.'});
    const g=getSet('gestao');if(g&&login===g.login)return send(res,409,{error:'Este login é do administrador geral.'});
    if(db.prepare('SELECT id FROM city_managers WHERE login=?').get(login))return send(res,409,{error:'Login já usado.'});
    const max=cityMaxManagers(city);
    if(max!==null&&activeCityManagers(city.id)>=max)return send(res,409,{error:city.name+'/'+city.uf+' já tem 1 diretor ativo (cidade até 100 mil).'});
    const inviteCode='UPTOP-'+crypto.randomBytes(6).toString('hex').toUpperCase();
    const apiKey='uptop_'+crypto.randomBytes(24).toString('hex');
    const hasPass=String(b.password||'').length>=8;
    const role=max===1?'diretor':'gestor';
    const minfo=db.prepare('INSERT INTO city_managers(city_id,name,login,phone,email,pass_hash,role,status,created_at,scope_type,uf,gestao_code) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(city.id,owner,login,normPhone(b.phone)||null,normEmail(b.email)||null,hash(hasPass?b.password:tok()),role,'ativo',now(),'cidade',city.uf,nextGestaoCode());
    const pinfo=db.prepare('INSERT INTO partners(brand_name,owner_name,logo,city_id,city,uf,phone,email,manager_id,invite_hash,invite_expires_at,api_key_hash,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(brand,owner,logo,city.id,city.name,city.uf,String(b.phone||'').replace(/\D/g,'')||null,String(b.email||'').trim()||null,minfo.lastInsertRowid,hasPass?null:hash(inviteCode),hasPass?null:new Date(Date.now()+30*864e5).toISOString(),hash(apiKey),'ativo',now(),now());
    db.prepare('UPDATE city_managers SET partner_id=? WHERE id=?').run(pinfo.lastInsertRowid,minfo.lastInsertRowid);
    const partner=db.prepare('SELECT * FROM partners WHERE id=?').get(pinfo.lastInsertRowid);
    return send(res,201,{ok:true,partner:pubPartner(partner),invite_code:hasPass?null:inviteCode,api_key:apiKey,
      access:{login,cidade:city.name+'/'+city.uf,area:'Gestor/Cidade',convite:hasPass?'Senha inicial já definida pelo administrador.':'Envie o código de convite: o parceiro ativa e cria a própria senha em /api/partner/accept.'},
      integracao:{sem_cadastro_uptop:true,header:'x-partner-key: <api_key>',localizacao:'POST /api/partner/integration/drivers/location',chamadas:'GET /api/partner/integration/calls',gestao_viagem:'POST /api/partner/integration/rides/:id/accept|reject|start|finish|cancel'},
      note:'Parceiro Up Top cadastrado mantendo marca/logo próprios. Base separada sincronizada no mesmo servidor; comissão parceiro 5% e Up Top 5% nas corridas da base dele.'});
  }
  if(gActor&&req.method==='POST'&&p==='/api/gestao/partners/drivers'){
    const b=await body(req);
    const partner=db.prepare('SELECT * FROM partners WHERE id=?').get(+b.partner_id);
    if(!partner)return send(res,404,{error:'Parceiro não encontrado.'});
    if(gActor.type!=='admin_geral'&&(!gActor.manager||gActor.manager.partner_id!==partner.id))return send(res,403,{error:'Gestor/Cidade só mexe na base do próprio parceiro.'});
    const driver=b.driver_id?db.prepare('SELECT * FROM drivers WHERE id=?').get(+b.driver_id):db.prepare('SELECT * FROM drivers WHERE matricula=?').get(matriculaNumber(b.matricula));
    if(!driver)return send(res,404,{error:'Motorista não encontrado pela matrícula/id.'});
    if(b.action==='remove'){db.prepare('UPDATE drivers SET partner_id=NULL WHERE id=? AND partner_id=?').run(driver.id,partner.id)}
    else{
      if(driver.partner_id&&driver.partner_id!==partner.id)return send(res,409,{error:'Motorista já está na base de outro parceiro.'});
      db.prepare('UPDATE drivers SET partner_id=?,city=COALESCE(NULLIF(city,\'\'),?),uf=COALESCE(uf,?) WHERE id=?').run(partner.id,partner.city,partner.uf,driver.id);
    }
    return send(res,200,{ok:true,partner:pubPartner(db.prepare('SELECT * FROM partners WHERE id=?').get(partner.id)),driver:pubDriver(db.prepare('SELECT * FROM drivers WHERE id=?').get(driver.id))});
  }
  if(gActor&&gActor.type==='admin_geral'&&req.method==='POST'&&(p==='/api/gestao/partners/revoke'||p==='/api/gestao/partners/reactivate'||p==='/api/gestao/partners/invite'||p==='/api/gestao/partners/api-key'||p==='/api/gestao/partners/approve')){
    const b=await body(req);
    
    const partner=db.prepare('SELECT * FROM partners WHERE id=?').get(+b.partner_id);
    if(!partner)return send(res,404,{error:'Parceiro não encontrado.'});
    if(p.endsWith('/approve')){if(partner.status!=='pendente')return send(res,409,{error:'Parceiro não está pendente de aprovação.'});const login=String(partner.login||'').trim();if(login.length<3)return send(res,400,{error:'Parceiro pendente sem login.'});if(db.prepare('SELECT id FROM city_managers WHERE login=?').get(login))return send(res,409,{error:'Login já usado.'});let city=partner.city_id?db.prepare('SELECT * FROM cities WHERE id=?').get(partner.city_id):db.prepare('SELECT * FROM cities WHERE name_key=? AND uf=?').get(normPlace(partner.city),partner.uf);if(!city)return send(res,400,{error:'Cidade do parceiro não encontrada.'});const max=cityMaxManagers(city);if(max!==null&&activeCityManagers(city.id)>=max)return send(res,409,{error:city.name+'/'+city.uf+' já tem 1 diretor ativo (cidade até 100 mil).'});const inviteCode='UPTOP-'+crypto.randomBytes(6).toString('hex').toUpperCase();const apiKey='uptop_partner_'+crypto.randomBytes(24).toString('hex');const role=max===1?'diretor':'gestor';const minfo=db.prepare('INSERT INTO city_managers(city_id,name,login,phone,email,pass_hash,role,status,created_at,scope_type,uf,gestao_code) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(city.id,partner.owner_name,login,partner.phone||null,partner.email||null,hash(tok()),role,'ativo',now(),'cidade',city.uf,nextGestaoCode());db.prepare('UPDATE partners SET manager_id=?,invite_hash=?,invite_expires_at=?,api_key_hash=?,status=?,updated_at=? WHERE id=?').run(minfo.lastInsertRowid,hash(inviteCode),new Date(Date.now()+30*864e5).toISOString(),hash(apiKey),'ativo',now(),partner.id);db.prepare('UPDATE city_managers SET partner_id=? WHERE id=?').run(partner.id,minfo.lastInsertRowid);return send(res,200,{ok:true,partner:pubPartner(db.prepare('SELECT * FROM partners WHERE id=?').get(partner.id)),invite_code:inviteCode,api_key:apiKey,access:{login,cidade:city.name+'/'+city.uf,area:'Gestor/Cidade'},integracao:{header:'x-partner-key: <api_key>',localizacao:'POST /api/partner/integration/drivers/location',chamadas:'GET /api/partner/integration/calls',gestao_viagem:'POST /api/partner/integration/rides/:id/accept|reject|start|finish|cancel'},note:'Parceiro aprovado pela Gestão. Envie o convite para ele criar a senha e a chave para integrar o aplicativo.'})}
    if(p.endsWith('/revoke')){db.prepare("UPDATE partners SET status='revogado',api_key_hash=NULL,invite_hash=NULL,updated_at=? WHERE id=?").run(now(),partner.id);if(partner.manager_id){db.prepare("UPDATE city_managers SET status='revogado',revoked_at=? WHERE id=?").run(now(),partner.manager_id);db.prepare("DELETE FROM sessions WHERE role='city_manager' AND uid=?").run(partner.manager_id)}return send(res,200,{ok:true,partner:pubPartner(db.prepare('SELECT * FROM partners WHERE id=?').get(partner.id)),note:'Parceiro revogado; integração e acesso encerrados.'})}
    if(p.endsWith('/reactivate')){db.prepare("UPDATE partners SET status='ativo',updated_at=? WHERE id=?").run(now(),partner.id);if(partner.manager_id)db.prepare("UPDATE city_managers SET status='ativo',revoked_at=NULL WHERE id=?").run(partner.manager_id);return send(res,200,{ok:true,partner:pubPartner(db.prepare('SELECT * FROM partners WHERE id=?').get(partner.id)),note:'Parceiro reativado. Gere nova chave de integração se precisar.'})}
    if(p.endsWith('/invite')){const inviteCode='UPTOP-'+crypto.randomBytes(6).toString('hex').toUpperCase();db.prepare('UPDATE partners SET invite_hash=?,invite_expires_at=?,updated_at=? WHERE id=?').run(hash(inviteCode),new Date(Date.now()+30*864e5).toISOString(),now(),partner.id);return send(res,200,{ok:true,invite_code:inviteCode,note:'Novo convite gerado (30 dias). Envie ao parceiro para ele criar a senha.'})}
    if(p.endsWith('/api-key')){const apiKey='uptop_'+crypto.randomBytes(24).toString('hex');db.prepare('UPDATE partners SET api_key_hash=?,updated_at=? WHERE id=?').run(hash(apiKey),now(),partner.id);return send(res,200,{ok:true,api_key:apiKey,note:'Nova chave de integração gerada. A anterior deixou de valer.'})}
  }

  if(gActor&&(p==='/api/gestao/service-locks'||p==='/api/gestao/services/locks')){
    if(gActor.type!=='admin_geral')return send(res,403,{error:'Só o administrador geral (Gestão 0001) vê/altera as travas de Food/Shopping/Delivery.'});
    if(req.method==='GET')return send(res,200,{ok:true,service_locks:getServiceLocks(),env_enabled:FOOD_SERVICES_ENV_ENABLED,note:'Padrão: tudo travado. Libere por cidade/UF/global quando for a hora; configuração e dados salvos são preservados.'});
    if(req.method==='POST'){
      const b=await body(req);
      
      const current=getServiceLocks();
      const incoming=b.service_locks||b.services||b.locks||(b.service?{[b.service]:{enabled_global:b.enabled_global,cities:b.cities,ufs:b.ufs}}:b);
      const merged={...current};
      for(const svc of['food','shopping','delivery'])if(incoming&&incoming[svc])merged[svc]=incoming[svc];
      const locks=normalizeServiceLocks(merged);
      for(const svc of['food','shopping','delivery']){
        locks[svc].ufs=locks[svc].ufs.filter(uf=>UFS.includes(uf));
        locks[svc].cities=locks[svc].cities.filter(c=>UFS.includes(c.uf));
      }
      setSet('service_locks',locks);
      return send(res,200,{ok:true,service_locks:locks,services:publicConfig().services,note:'Travas atualizadas. Nada foi apagado: só muda onde Food/Shopping/Delivery operam e chamam entregador.'});
    }
  }
  if(gActor&&req.method==='POST'&&p==='/api/gestao/approve-driver'){
    const b=await body(req),driver=db.prepare('SELECT * FROM drivers WHERE id=?').get(+b.driver_id);
    if(!driver)return send(res,404,{error:'Motorista não encontrado.'});
    if(gActor.type!=='admin_geral'&&!scopeOk(driver,gActor.scope))return send(res,403,{error:'Você só aprova motorista da sua cidade ('+scopeLabel(gActor.scope)+').'});
    if(gActor.type!=='admin_geral'&&gActor.manager&&gActor.manager.partner_id&&(driver.partner_id||null)!==gActor.manager.partner_id)return send(res,403,{error:'Parceiro só aprova motorista da própria base, na própria cidade.'});
    // v73/v74: sem código/senha; foto/vídeo opcionais. Imediata só até 15 anos;
    // manual Gestão não bloqueia sem mídia e aceita Economic 16-20 anos.
    const immediate=b.immediate===true||b.approval_mode==='imediata'||b.approval_mode==='immediate';
    const imm=immediateApprovalInfo(driver);
    if(driver.vehicle_year&&new Date().getFullYear()-driver.vehicle_year>VEHICLE_MAX_AGE_YEARS)return send(res,400,{error:'Veículo com mais de 20 anos não pode ser aprovado.',aprovacao_imediata:imm});
    if(immediate&&!imm.eligible)return send(res,400,{error:'Aprovação na hora bloqueada: '+imm.motivos_bloqueio_imediato.join('; '),aprovacao_imediata:imm});
    const catFinal=driver.vehicle_year&&new Date().getFullYear()-driver.vehicle_year>15&&driver.category==='executivo'?'economico':driver.category;
    db.prepare("UPDATE drivers SET status='aprovado',vehicle_approved=1,category=?,review_reason=NULL,review_documents=NULL,review_requested_at=NULL,review_by=NULL WHERE id=?").run(catFinal,driver.id);
    const approved=pubDriver(db.prepare('SELECT * FROM drivers WHERE id=?').get(driver.id));
    return send(res,200,{ok:true,approval_mode:immediate?'imediata':'manual_gestao',aprovacao_imediata:imm,driver:approved,whatsapp_central:driverApprovedWhatsApp(approved),note:'Motorista aprovado. Use o botão WhatsApp da Central para enviar a mensagem de aprovação ao motorista.'})}

  if(gActor&&req.method==='POST'&&(p==='/api/gestao/reject-driver'||p==='/api/gestao/request-driver-documents')){
    const b=await body(req),driver=db.prepare('SELECT * FROM drivers WHERE id=?').get(+b.driver_id);
    if(!driver)return send(res,404,{error:'Motorista não encontrado.'});
    const reject=p.endsWith('/reject-driver');
    const scopeErr=gestaoDriverScopeError(gActor,driver,reject?'recusa':'solicita documentos de');
    if(scopeErr)return send(res,403,{error:scopeErr});
    const reason=cleanText(b.reason||b.motivo||'',500);
    let docs=Array.isArray(b.documents)?b.documents:(Array.isArray(b.documentos)?b.documentos:String(b.documents||b.documentos||b.documentos_faltantes||'').split(/[;\n]/));
    docs=docs.map(x=>cleanText(x,160)).filter(Boolean).slice(0,20);
    if(reject&&!reason)return send(res,400,{error:'Informe o motivo da recusa do motorista.'});
    if(!reject&&!docs.length&&!reason)return send(res,400,{error:'Informe os documentos pendentes ou o motivo da solicitação.'});
    const status=reject?'recusado':'documentos_pendentes';
    db.prepare('UPDATE drivers SET status=?,vehicle_approved=0,online=0,review_reason=?,review_documents=?,review_requested_at=?,review_by=?,documents_resubmitted_at=NULL WHERE id=?')
      .run(status,reason||null,JSON.stringify(docs),now(),gActor.label||gActor.gestao_code||'Gestão',driver.id);
    const updated=pubDriver(db.prepare('SELECT * FROM drivers WHERE id=?').get(driver.id));
    return send(res,200,{ok:true,driver:updated,revisao:updated.revisao,whatsapp_central:driverReviewWhatsApp(updated,reject?'recusado':'documentos_pendentes'),
      note:reject?'Motorista recusado, sem apagar o cadastro. Ele vê o motivo e pode corrigir/reenviar documentos para nova análise.':'Documentos pendentes solicitados, sem apagar o cadastro. O motorista vê a pendência e pode reenviar para nova análise.'})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/approve-restaurant'){
    const b=await body(req),rest=db.prepare('SELECT * FROM food_restaurants WHERE id=?').get(+b.restaurant_id);
    if(!rest)return send(res,404,{error:'Estabelecimento não encontrado.'});
    if(gActor.type!=='admin_geral')return send(res,403,{error:'Gestor/parceiro só aprova motorista da própria cidade em Negócios. Estabelecimento é só da Gestão 0001.'});
    db.prepare("UPDATE food_restaurants SET status='aprovado' WHERE id=?").run(rest.id);return send(res,200,{ok:true})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/driver-registration'){
    if(gActor.type!=='admin_geral')return send(res,403,{error:'Só o administrador geral (Gestão 0001) altera a fase inicial de cadastro de motoristas.'});
    const b=await body(req);return send(res,200,{ok:true,driver_registration:driverRegistrationConfig(),note:'v74: foto do veículo e vídeo 360° são opcionais; veículo até 15 anos pode aprovar na hora e sem mídia a Gestão aprova manualmente. Economic manual até 20 anos.'})}
  if(gActor&&req.method==='POST'&&p==='/api/gestao/fares'){
    if(gActor.type!=='admin_geral')return send(res,403,{error:'Gestor/Cidade não altera tarifas gerais. Só o administrador geral.'});
    const b=await body(req);if(b.fares)setSet('fares',b.fares);if(b.food_fees){const cur=foodFees();const nf={...cur,...b.food_fees};for(const c of['moto','economico','executivo','viagem'])if(b.food_fees[c]&&typeof b.food_fees[c]==='object')nf[c]={...cur[c],...b.food_fees[c]};nf.included_items=Math.max(0,Math.floor(+nf.included_items||0));nf.extra_item_pct=Math.max(0,+nf.extra_item_pct||0);setSet('food_fees',nf)}if(b.food_split)setSet('food_split',b.food_split);if(b.cashback_pct!==undefined)setSet('cashback_pct',+b.cashback_pct);return send(res,200,{ok:true,fares:getSet('fares'),food_fees:foodFees(),food_min_order:FOOD_MIN_ORDER})}
  if(p.startsWith('/api/'))return send(res,404,{error:'Rota não encontrada.'});
  const file=p==='/'?'index.html':(p==='/site'||p==='/site/'?'site.html':p.slice(1));let full=path.join(__dirname,'public',file);
  if(!full.startsWith(path.join(__dirname,'public'))||!fs.existsSync(full)||fs.statSync(full).isDirectory())full=path.join(__dirname,'public','index.html');
  const st=fs.statSync(full),etag='"'+st.size+'-'+Math.floor(st.mtimeMs)+'"';const baseName=path.basename(full);const isIndex=['index.html','site.html','service-worker.js','manifest.webmanifest','pwa-install.js'].includes(baseName);
  const headers={...SECURITY_HEADERS,'Content-Type':MIME[path.extname(full)]||'application/octet-stream','ETag':etag,'Cache-Control':isIndex?'no-store, no-cache, must-revalidate':'public, max-age=86400','X-Server-Time':now()};if(baseName==='service-worker.js')headers['Service-Worker-Allowed']='/';
  if(req.headers['if-none-match']===etag){res.writeHead(304,headers);return res.end()}
  if(path.extname(full)==='.mp4'){headers['Accept-Ranges']='bytes';const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||'');if(range&&(range[1]||range[2])){let start=range[1]?+range[1]:Math.max(0,st.size-+range[2]);let end=range[1]&&range[2]?Math.min(st.size-1,+range[2]):st.size-1;if(start>end||start>=st.size){headers['Content-Range']='bytes */'+st.size;res.writeHead(416,headers);return res.end()}headers['Content-Range']=`bytes ${start}-${end}/${st.size}`;headers['Content-Length']=end-start+1;res.writeHead(206,headers);return fs.createReadStream(full,{start,end}).pipe(res)}headers['Content-Length']=st.size;res.writeHead(200,headers);return fs.createReadStream(full).pipe(res)}
  let data=staticCache.get(full);if(!data||data.mtimeMs!==st.mtimeMs){const raw=fs.readFileSync(full);data={mtimeMs:st.mtimeMs,raw,gz:require('zlib').gzipSync(raw,{level:6})};staticCache.set(full,data)}
  if(/gzip/.test(req.headers['accept-encoding']||'')){headers['Content-Encoding']='gzip';headers['Vary']='Accept-Encoding';headers['Content-Length']=data.gz.length;res.writeHead(200,headers);return res.end(data.gz)}
  headers['Content-Length']=data.raw.length;res.writeHead(200,headers);res.end(data.raw);
 }catch(e){send(res,e.status||400,{error:e.message,...(e.code?{code:e.code}:{})})}
});
server.keepAliveTimeout=65000;server.headersTimeout=66000;server.requestTimeout=120000;server.on('clientError',(e,sock)=>{try{sock.end('HTTP/1.1 400 Bad Request\r\n\r\n')}catch(_){}});process.on('unhandledRejection',e=>console.error('[v79] unhandledRejection (servidor segue):',e&&e.message)); // v79: conexão fechada/307 em troca de instância não derruba processo
if(require.main===module)server.listen(PORT,()=>console.log(`Up Top Brasil em http://localhost:${PORT}`));
module.exports={server,db,DRIVER_SIGNUP_FEE,price,deliveryPrice,deliveryPriceRoutes,foodRouteKms,foodDeliveryQuote,rideRouteQuote,processFoodDeliveryQueue,foodPickupEtaMinutes,foodDeliveryCategory,driverRegistrationConfig,publicConfig,foodFees,FOOD_MIN_ORDER,haversine,pixPayload,validPixKey,DEFAULT_FARES,DEFAULT_FOOD_FEES,TIME_ZONE,fmtBR,serverTime,driverAvailable,driverAvailabilityInfo,connectorAck,releaseStaleDriverServices,driverAcceptsCategories,processDailyClosings,paymentMethod,paymentLabel,vehicleApproval,VEHICLE_MAX_AGE_YEARS,availabilitySummary,validGps,orderDriversByRoad,CALL_MAX_KM,CALL_FIRST_ROUND_MAX_KM,CALL_SECOND_ROUND_MAX_KM,CALL_THIRD_ROUND_MAX_KM,CALL_SECOND_ROUND_AFTER_MS,CALL_THIRD_ROUND_AFTER_MS,callRoundMaxKm,callRoundForElapsedMs,rideCallElapsedMs,rideCallRound,restartRideQueue,sameCity,cityIdentity,driverCity,rideCity,nextDriver,processRideCall,processRideCalls,CALL_DRIVER_MS,CALL_CYCLE_MS,CALL_WAIT_MAX_MS,rideCallStale,expireStaleRideCall,cityMaxManagers,cityAccessReleased,cityManagerAutoApproved,registrationCampaignConfig,isCapitalCity,inCityScope,gestaoActor,pubPartner,partnerOfDriver,serviceAllowed,getServiceLocks,serviceLockState,validLogo,validImageData,validCpf,serverFinalKm,offlineTrailKm,acceptGraceValid,CALL_ACCEPT_GRACE_MS,persistenceStatus,driverAutoApproval,driverCategoryEligibility,vehicleMediaInfo,immediateApprovalInfo,VEHICLE_IMMEDIATE_MAX_AGE_YEARS,APP_VERSION,normVehicleType,executiveModelAdequate,DRIVER_SIGNUP_FEE_ENABLED,scopeOk,managerScope,recordRideEvent,rideTrackingTimeline,vapidKeys,validPushEndpoint,validPushSubscription,encryptWebPushPayload,vapidAuthorization,sendWebPush,offlineDriverAlertDistance,notifyOfflineDriversForRide,PUSH_MAX_KM,PUSH_COOLDOWN_MS,TRUSTED_DRIVER_MAX_KM,ensureTrustedLinkCode,trustedDriverLink,trustedDriverByCode,publicTrustedDriver,trustedDriverEligible,syncCentralAccounts,ensureCentralDriverAccount,CENTRAL_DRIVER,cancelRideByAdmin,cancelCentralDriverTestRideOnce};
