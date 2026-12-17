import fs from 'node:fs/promises';
import path from 'node:path';
import XLSX from 'xlsx';
import postgres from 'postgres';
import {TABLES,snapshot} from '../supabase/functions/ruang-kerja/domain.js';
import {save} from '../supabase/functions/ruang-kerja/repository.js';

// One transaction for the complete export. Keep legacy document and person IDs.
const [workbookPath,attachmentsDir]=process.argv.slice(2);
if(!workbookPath || !process.env.RK_DATABASE_URL)throw Error('Isi RK_DATABASE_URL lalu berikan path workbook dan folder lampiran.');
const workbook=XLSX.read(await fs.readFile(workbookPath),{type:'buffer'});
const db=snapshot();
for(const [kind,header] of Object.entries(TABLES)){
  const sheet=workbook.Sheets[kind];
  if(!sheet)throw Error('Sheet wajib belum tersedia: '+kind);
  const [columns,...rows]=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:''});
  if(JSON.stringify(columns)!==JSON.stringify(header.split(' ')))throw Error('Header berbeda: '+kind);
  for(const values of rows){
    if(values.every(v=>v===''))continue;
    const body=Object.fromEntries(columns.map((c,i)=>[c,values[i]??'']));
    const key=JSON.stringify([kind,body.id]);
    if(typeof body.id!=='string' || !body.id || db.changes.has(key))throw Error('ID kosong atau ganda pada '+kind);
    db.changes.set(key,{kind,id:body.id,body});
    db[kind].push(body);
  }
}
const owner=db.Users.find(u=>u.active && db.Assignments.some(a=>a.user===u.id && a.active && a.role==='Owner') && db.WorkspaceLogins.some(l=>l.user===u.id));
if(!owner)throw Error('Ekspor harus memuat minimal satu Master aktif dengan email terhubung.');
const pool=postgres(process.env.RK_DATABASE_URL,{max:1,prepare:false});
try{
 await pool.begin(async tx=>{
   const q=(s,p=[])=>tx.unsafe(s,p);
   await q('select pg_advisory_xact_lock(18485271)');
   if((await q('select 1 from rk_private.records limit 1')).length)throw Error('Tujuan harus kosong untuk mengimpor workbook.');
   await save(q,db);
   const seen=new Set();
   for(const f of [...db.Files,...db.Attachments]){
     if(seen.has(f.file))continue;
     if(!attachmentsDir || !/^[a-zA-Z0-9_-]+$/.test(f.file))throw Error('Folder bukti atau ID berkas tidak valid.');
     const bytes=await fs.readFile(path.join(attachmentsDir,f.file));
     if(bytes.length!==Number(f.bytes))throw Error('Ukuran lampiran berbeda: '+f.id);
     await q('insert into rk_private.files(id,content) values($1,$2)',[f.file,bytes]);
     seen.add(f.file);
   }
 });
 console.log('Impor selesai. Jumlah baris:',db.changes.size);
}finally{await pool.end()}
