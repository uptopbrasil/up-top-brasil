'use strict';
// Persistência externa gratuita (Neon/Supabase/etc.) via DATABASE_URL.
// O servidor continua usando SQLite local como motor rápido, mas o arquivo
// completo do banco (cadastros, sessões, corridas, pedidos, Gestão) é
// restaurado do Postgres ao subir e salvo de volta após alterações.
// Assim, deploy/reinício no Render Free (disco /tmp temporário) não apaga
// cadastros nem logins. Sem DATABASE_URL, nada muda (SQLite local).
//
// v47 — geração monotônica anti-sobrescrita:
// - restore devolve a geração do snapshot bom; o servidor guarda essa geração.
// - backup EXIGE a próxima geração (argv[4], inteiro > geração atual salva).
//   A gravação é condicional e atômica: só substitui se a geração enviada for
//   MAIOR que a que já está no Postgres. Geração menor/igual (instância velha,
//   restauração que falhou e seguiu com banco local vazio, deploy concorrente)
//   é recusada e o snapshot bom NÃO é sobrescrito.
// - restore valida sha256/tamanho ANTES de tocar no arquivo local e grava via
//   arquivo temporário + rename, para nunca deixar um .db parcial no lugar.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('zlib'); // v80 snapshot comprimido (gzip): banco de 1 milhão de cadastros sobe/desce muito menor no plano gratuito
const mode=process.argv[2],file=process.argv[3];
const generationArg=process.argv[4]==null?null:Number(process.argv[4]);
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
    generation BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  // Bancos criados antes da v47 não têm a coluna; adiciona sem apagar nada.
  await c.query(`ALTER TABLE uptop_db_snapshot ADD COLUMN IF NOT EXISTS generation BIGINT NOT NULL DEFAULT 0`);
  if(mode==='restore'){
   const r=await c.query('SELECT data,sha256,bytes,generation,updated_at FROM uptop_db_snapshot WHERE id=1');
   if(!r.rows.length){console.log(JSON.stringify({ok:true,restored:false,generation:0,reason:'sem snapshot ainda'}));return}
   let data=r.rows[0].data;const storedSha=r.rows[0].sha256;if(data&&data.length>2&&data[0]===0x1f&&data[1]===0x8b)data=zlib.gunzipSync(data); // v80 aceita snapshot gzip e antigo sem compressão
   const sha=crypto.createHash('sha256').update(data).digest('hex');
   if(storedSha&&sha!==storedSha)throw new Error('snapshot do banco externo com integridade inválida; restauração recusada');
   if(r.rows[0].bytes&&Number(r.rows[0].bytes)!==data.length&&!(r.rows[0].data[0]===0x1f&&r.rows[0].data[1]===0x8b))throw new Error('snapshot do banco externo incompleto; restauração recusada');
   if(!data||!data.length)throw new Error('snapshot do banco externo vazio; restauração recusada');
   fs.mkdirSync(path.dirname(file),{recursive:true});
   const tmp=file+'.restore-'+process.pid;
   try{
    fs.writeFileSync(tmp,data);
    fs.renameSync(tmp,file); // troca atômica: nunca sobra .db parcial
   }finally{try{fs.unlinkSync(tmp)}catch(e){}}
   for(const suf of['-wal','-shm'])try{fs.unlinkSync(file+suf)}catch(e){}
   console.log(JSON.stringify({ok:true,restored:true,bytes:data.length,generation:Number(r.rows[0].generation||0),updated_at:r.rows[0].updated_at}));
  }else if(mode==='backup'){
   if(!Number.isSafeInteger(generationArg)||generationArg<=0)
    throw new Error('backup recusado: geração monotônica obrigatória (inteiro positivo); snapshot bom preservado');
   const raw=fs.readFileSync(file);const data=zlib.gzipSync(raw,{level:6}); // v80 comprime antes de enviar
   if(!raw.length)throw new Error('backup recusado: arquivo local vazio; snapshot bom preservado');
   const sha=crypto.createHash('sha256').update(raw).digest('hex');
   // Condicional na própria escrita: se outra instância já gravou geração
   // maior/igual, o UPDATE não acontece (0 linhas) e nada é sobrescrito.
   const r=await c.query(`INSERT INTO uptop_db_snapshot(id,data,sha256,bytes,generation,updated_at)
     VALUES(1,$1,$2,$3,$4,now())
     ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data,sha256=EXCLUDED.sha256,
       bytes=EXCLUDED.bytes,generation=EXCLUDED.generation,updated_at=now()
     WHERE uptop_db_snapshot.generation < EXCLUDED.generation
     RETURNING generation`,[data,sha,data.length,generationArg]);
   if(!r.rows.length)
    throw new Error('backup recusado: geração '+generationArg+' menor ou igual à já salva (stale); snapshot bom preservado');
   console.log(JSON.stringify({ok:true,backed_up:true,bytes:data.length,sha256:sha,generation:Number(r.rows[0].generation)}));
  }else{console.error('uso: postgres-snapshot.js restore|backup <arquivo.db> [geração]');process.exitCode=2}
 }finally{await c.end()}
})().catch(e=>{console.error('Postgres snapshot:',e.message);process.exit(1)});
