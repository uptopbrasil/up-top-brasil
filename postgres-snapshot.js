'use strict';
// Persistência externa gratuita (Neon/Supabase/etc.) via DATABASE_URL.
// O servidor continua usando SQLite local como motor rápido, mas o arquivo
// completo do banco (cadastros, sessões, corridas, pedidos, Gestão) é
// restaurado do Postgres ao subir e salvo de volta após alterações.
// Assim, deploy/reinício no Render Free (disco /tmp temporário) não apaga
// cadastros nem logins. Sem DATABASE_URL, nada muda (SQLite local).
const fs=require('fs'),crypto=require('crypto');
const mode=process.argv[2],file=process.argv[3];
const url=process.env.DATABASE_URL||'';
if(!url){console.log(JSON.stringify({ok:false,skipped:true,reason:'sem DATABASE_URL'}));process.exit(0)}
let Client;try{({Client}=require('pg'))}catch(e){console.error('Pacote pg não instalado; rode npm install.');process.exit(2)}
const ssl=/sslmode=require|neon\.tech|supabase\.co|render\.com/.test(url)?{rejectUnauthorized:false}:undefined;
(async()=>{
 const c=new Client({connectionString:url,ssl,connectionTimeoutMillis:20000});
 await c.connect();
 try{
  await c.query(`CREATE TABLE IF NOT EXISTS uptop_db_snapshot(
    id INT PRIMARY KEY, data BYTEA NOT NULL, sha256 TEXT, bytes BIGINT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  if(mode==='restore'){
   const r=await c.query('SELECT data,sha256,bytes,updated_at FROM uptop_db_snapshot WHERE id=1');
   if(!r.rows.length){console.log(JSON.stringify({ok:true,restored:false,reason:'sem snapshot ainda'}));return}
   const data=r.rows[0].data;
   fs.mkdirSync(require('path').dirname(file),{recursive:true});
   fs.writeFileSync(file,data);
   for(const suf of['-wal','-shm'])try{fs.unlinkSync(file+suf)}catch(e){}
   console.log(JSON.stringify({ok:true,restored:true,bytes:data.length,updated_at:r.rows[0].updated_at}));
  }else if(mode==='backup'){
   const data=fs.readFileSync(file);
   const sha=crypto.createHash('sha256').update(data).digest('hex');
   await c.query(`INSERT INTO uptop_db_snapshot(id,data,sha256,bytes,updated_at)
     VALUES(1,$1,$2,$3,now())
     ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data,sha256=EXCLUDED.sha256,
       bytes=EXCLUDED.bytes,updated_at=now()`,[data,sha,data.length]);
   console.log(JSON.stringify({ok:true,backed_up:true,bytes:data.length,sha256:sha}));
  }else{console.error('uso: postgres-snapshot.js restore|backup <arquivo.db>');process.exitCode=2}
 }finally{await c.end()}
})().catch(e=>{console.error('Postgres snapshot:',e.message);process.exit(1)});
