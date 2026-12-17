import postgres from 'postgres';
import {load,save} from '../supabase/functions/ruang-kerja/repository.js';
import {initialize} from '../supabase/functions/ruang-kerja/domain.js';
const {RK_DATABASE_URL:url,RK_OWNER_EMAIL:email,RK_COMPANY:company}=process.env;
if(!url || !email || !company)throw Error('Isi RK_DATABASE_URL, RK_OWNER_EMAIL, dan RK_COMPANY di .env.admin.local');
const pool=postgres(url,{max:1,prepare:false});
try{
 await pool.begin(async tx=>{
   const query=(s,p=[])=>tx.unsafe(s,p);
   await query('select pg_advisory_xact_lock(18485271)');
   const db=await load(query);
   initialize(db,email.trim(),company);
   await save(query,db);
 });
 console.log('Master dan perusahaan tersimpan.');
}finally{await pool.end()}
