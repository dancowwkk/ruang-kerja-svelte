import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';

test('Migrasi status online, tiket dan pemisahan ruang',async()=>{
 const db=new PGlite({extensions:{pgcrypto}});
 try{
   await db.exec(`create role anon;create role authenticated;create schema extensions;create schema auth;create schema realtime;
   create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function realtime.topic() returns text language sql as $$select ''::text$$;
   create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$select$$;
   create table realtime.messages(extension text);`);
   const sql=readFileSync(new URL('../supabase/migrations/202612170002_online.sql',import.meta.url),'utf8');
   await db.exec(sql);await db.exec(sql);
   assert.equal((await db.query('select * from rk_online_private.connections')).rows.length,0);
 }finally{await db.close()}
});
