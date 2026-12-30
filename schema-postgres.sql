-- Espelho Postgres das tabelas SQLite usadas no teste gratuito.
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v JSONB);
CREATE TABLE IF NOT EXISTS passengers(id BIGSERIAL PRIMARY KEY,matricula BIGINT UNIQUE,name TEXT,cpf TEXT UNIQUE,phone TEXT UNIQUE,points NUMERIC DEFAULT 0,cashback NUMERIC DEFAULT 0,food_discount NUMERIC DEFAULT 0,food_discount_restaurant_id BIGINT,lat DOUBLE PRECISION,lng DOUBLE PRECISION,loc_at TIMESTAMPTZ,last_seen_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS drivers(id BIGSERIAL PRIMARY KEY,matricula BIGINT UNIQUE,name TEXT,cpf TEXT UNIQUE,phone TEXT UNIQUE,pass_hash TEXT,category TEXT,city TEXT,uf TEXT,vehicle TEXT,plate TEXT,vehicle_year INT,insurance BOOLEAN,ac BOOLEAN,vehicle_good_condition BOOLEAN,inspection_sticker_current BOOLEAN,vehicle_approved BOOLEAN,status TEXT DEFAULT 'pendente',online BOOLEAN DEFAULT false,lat DOUBLE PRECISION,lng DOUBLE PRECISION,loc_at TIMESTAMPTZ,rating_sum NUMERIC DEFAULT 0,rating_count INT DEFAULT 0,pix_key TEXT,pix_bank TEXT,pix_name TEXT,cnh_number TEXT,cnh_category TEXT,cnh_validity TEXT,cnh_ear TEXT,online_since TIMESTAMPTZ,availability_updated_at TIMESTAMPTZ,last_seen_at TIMESTAMPTZ,signup_fee_amount NUMERIC,signup_fee_status TEXT DEFAULT 'isento',signup_fee_token TEXT,signup_fee_pix_payload TEXT,signup_fee_paid_at TIMESTAMPTZ,signup_fee_paid_by TEXT,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS rides(id BIGSERIAL PRIMARY KEY,passenger_id BIGINT REFERENCES passengers(id),driver_id BIGINT REFERENCES drivers(id),category TEXT,status TEXT,origin TEXT,dest TEXT,olat DOUBLE PRECISION,olng DOUBLE PRECISION,dlat DOUBLE PRECISION,dlng DOUBLE PRECISION,est_km NUMERIC,est_price NUMERIC,final_km NUMERIC,final_price NUMERIC,cashback_used NUMERIC DEFAULT 0,cashback_earned NUMERIC DEFAULT 0,points NUMERIC DEFAULT 0,driver_share NUMERIC,guarantee NUMERIC,platform_share NUMERIC,legal_share NUMERIC,rating INT,pix_payload TEXT,pix_status TEXT,queue JSONB,prep_minutes INTEGER,accepted_restaurant_at TIMESTAMPTZ,delivery_called_at TIMESTAMPTZ,pickup_deadline_at TIMESTAMPTZ,collected_at TIMESTAMPTZ,delivered_at TIMESTAMPTZ,returned_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT now(),finished_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS messages(id BIGSERIAL PRIMARY KEY,ride_id BIGINT REFERENCES rides(id),sender TEXT,sender_id BIGINT,text TEXT,kind TEXT DEFAULT 'text',payload TEXT,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS food_restaurants(id BIGSERIAL PRIMARY KEY,matricula BIGINT,name TEXT,city TEXT,uf TEXT,phone TEXT UNIQUE,pass_hash TEXT,pix_key TEXT,pix_bank TEXT,pix_name TEXT,status TEXT DEFAULT 'pendente',created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS food_menu_items(id BIGSERIAL PRIMARY KEY,restaurant_id BIGINT REFERENCES food_restaurants(id),name TEXT,description TEXT,price NUMERIC,active BOOLEAN DEFAULT true,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS food_orders(id BIGSERIAL PRIMARY KEY,passenger_id BIGINT,restaurant_id BIGINT,driver_id BIGINT,category TEXT,status TEXT,items JSONB,items_total NUMERIC,discount NUMERIC DEFAULT 0,food_cashback_earned NUMERIC DEFAULT 0,delivery_fee NUMERIC,total NUMERIC,payment_method TEXT DEFAULT 'pix',address TEXT,lat DOUBLE PRECISION,lng DOUBLE PRECISION,pix_payload TEXT,pix_status TEXT DEFAULT 'aguardando',queue JSONB,prep_minutes INTEGER,accepted_restaurant_at TIMESTAMPTZ,delivery_called_at TIMESTAMPTZ,pickup_deadline_at TIMESTAMPTZ,collected_at TIMESTAMPTZ,delivered_at TIMESTAMPTZ,returned_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT now(),finished_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS food_order_messages(id BIGSERIAL PRIMARY KEY,order_id BIGINT REFERENCES food_orders(id),sender TEXT,sender_id BIGINT,text TEXT,kind TEXT DEFAULT 'text',payload TEXT,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,role TEXT,uid BIGINT,device_id TEXT,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS devices(id BIGSERIAL PRIMARY KEY,role TEXT,uid BIGINT,device_id TEXT,UNIQUE(role,uid,device_id));
CREATE TABLE IF NOT EXISTS cities(id BIGSERIAL PRIMARY KEY,name TEXT,name_key TEXT,uf TEXT,population BIGINT,is_capital BOOLEAN DEFAULT false,created_at TIMESTAMPTZ DEFAULT now(),updated_at TIMESTAMPTZ DEFAULT now(),UNIQUE(name_key,uf));
CREATE TABLE IF NOT EXISTS city_managers(id BIGSERIAL PRIMARY KEY,city_id BIGINT REFERENCES cities(id),name TEXT,login TEXT UNIQUE,phone TEXT,pass_hash TEXT,role TEXT DEFAULT 'gestor',status TEXT DEFAULT 'ativo',created_at TIMESTAMPTZ DEFAULT now(),revoked_at TIMESTAMPTZ,last_login_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS partners(id BIGSERIAL PRIMARY KEY,brand_name TEXT,owner_name TEXT,logo TEXT,city_id BIGINT REFERENCES cities(id),city TEXT,uf TEXT,phone TEXT,email TEXT,manager_id BIGINT,invite_hash TEXT,invite_expires_at TIMESTAMPTZ,api_key_hash TEXT,status TEXT DEFAULT 'ativo',created_at TIMESTAMPTZ DEFAULT now(),updated_at TIMESTAMPTZ DEFAULT now());
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS partner_id BIGINT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS external_id TEXT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS partner_id BIGINT;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS partner_share NUMERIC DEFAULT 0;
ALTER TABLE city_managers ADD COLUMN IF NOT EXISTS partner_id BIGINT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE food_restaurants ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE city_managers ADD COLUMN IF NOT EXISTS email TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_drivers_email ON drivers(lower(email)) WHERE email IS NOT NULL AND email<>'';
CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurants_email ON food_restaurants(lower(email)) WHERE email IS NOT NULL AND email<>'';
CREATE UNIQUE INDEX IF NOT EXISTS idx_managers_email ON city_managers(lower(email)) WHERE email IS NOT NULL AND email<>'';
CREATE TABLE IF NOT EXISTS password_reset_requests(id BIGSERIAL PRIMARY KEY,profile TEXT,account_id BIGINT,name TEXT,city TEXT,uf TEXT,city_id BIGINT,phone TEXT,email TEXT,status TEXT DEFAULT 'pendente',token_hash TEXT,token_expires_at TIMESTAMPTZ,link_generated_at TIMESTAMPTZ,link_generated_by TEXT,resolved_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT now(),updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS scheduled_rides(id BIGSERIAL PRIMARY KEY,passenger_id BIGINT,category TEXT,origin TEXT,dest TEXT,olat DOUBLE PRECISION,olng DOUBLE PRECISION,dlat DOUBLE PRECISION,dlng DOUBLE PRECISION,est_km NUMERIC,est_price NUMERIC,scheduled_at TIMESTAMPTZ,status TEXT DEFAULT 'agendada',ride_id BIGINT,notified_at TIMESTAMPTZ,accepted_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT now(),cancelled_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS driver_daily_closings(id BIGSERIAL PRIMARY KEY,driver_id BIGINT,day DATE,rides_count INT DEFAULT 0,gross NUMERIC DEFAULT 0,driver_share NUMERIC DEFAULT 0,guarantee NUMERIC DEFAULT 0,platform_share NUMERIC DEFAULT 0,legal_share NUMERIC DEFAULT 0,partner_share NUMERIC DEFAULT 0,amount_due NUMERIC DEFAULT 0,status TEXT DEFAULT 'aberto',pix_payload TEXT,due_at TIMESTAMPTZ,paid_at TIMESTAMPTZ,paid_by TEXT,created_at TIMESTAMPTZ DEFAULT now(),updated_at TIMESTAMPTZ DEFAULT now(),UNIQUE(driver_id,day));
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS signup_fee_due_at TIMESTAMPTZ;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS signup_fee_exempt_at TIMESTAMPTZ;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS signup_fee_exempt_reason TEXT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS referral_code TEXT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS referred_by_driver_id BIGINT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS referral_deadline_at TIMESTAMPTZ;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS calls_accepted INT DEFAULT 0;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS calls_rejected INT DEFAULT 0;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS services_finished INT DEFAULT 0;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS services_cancelled INT DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_drivers_referral_code ON drivers(referral_code) WHERE referral_code IS NOT NULL AND referral_code<>'';

-- Persistência usada pelo servidor com DATABASE_URL: snapshot completo do
-- banco (todos os dados) restaurado ao subir e salvo após alterações,
-- para deploy/reinício no Render Free não apagar cadastros nem sessões.
CREATE TABLE IF NOT EXISTS uptop_db_snapshot(
  id INT PRIMARY KEY, data BYTEA NOT NULL, sha256 TEXT, bytes BIGINT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

-- Cidade da chamada (mesma cidade/código IBGE quando possível)
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS city_code TEXT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS current_city TEXT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS current_uf TEXT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS current_city_code TEXT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS current_city_lat DOUBLE PRECISION;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS current_city_lng DOUBLE PRECISION;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS current_city_at TIMESTAMPTZ;
ALTER TABLE passengers ADD COLUMN IF NOT EXISTS current_city TEXT;
ALTER TABLE passengers ADD COLUMN IF NOT EXISTS current_uf TEXT;
ALTER TABLE passengers ADD COLUMN IF NOT EXISTS current_city_code TEXT;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS origin_city TEXT;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS origin_uf TEXT;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS origin_city_code TEXT;
ALTER TABLE scheduled_rides ADD COLUMN IF NOT EXISTS origin_city TEXT;
ALTER TABLE scheduled_rides ADD COLUMN IF NOT EXISTS origin_uf TEXT;
ALTER TABLE scheduled_rides ADD COLUMN IF NOT EXISTS origin_city_code TEXT;
ALTER TABLE cities ADD COLUMN IF NOT EXISTS ibge_code TEXT;

-- Chamada por GPS em rodadas: 1ª até 15 km, 2ª até 20 km; ordem pelas vias (OSRM)
ALTER TABLE rides ADD COLUMN IF NOT EXISTS call_round INTEGER DEFAULT 1;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS call_queue_meta TEXT;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS call_distance_source TEXT;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS call_driver_distance_km DOUBLE PRECISION;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS call_driver_straight_km DOUBLE PRECISION;
