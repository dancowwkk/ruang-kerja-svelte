import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {initialize,snapshot} from '../supabase/functions/ruang-kerja/domain.js';
import {execute,load,save} from '../supabase/functions/ruang-kerja/repository.js';

test('Alur aplikasi dengan transaksi PostgreSQL lokal',async t=>{
 const pg=new PGlite();
 t.after(()=>pg.close());
 await pg.exec('create role anon; create role authenticated;');
 await pg.exec(readFileSync(new URL('../supabase/migrations/202612170001_records.sql',import.meta.url),'utf8'));
 const queryFor=tx=>async(s,p=[])=>(await tx.query(s,p)).rows;
 const company='Vilacation Uji',email='owner@example.org';
 const actor={uid:randomUUID(),email,roomId:'',expires:Date.now()+3600000};
 const call=(action,p={},person=actor)=>pg.transaction(tx=>execute(queryFor(tx),person,action,p,null));
 const send=(action,p={},person=actor)=>call(action,{requestId:randomUUID(),...p},person);
 const master={...actor,roomId:'Owner'},staff={...actor,roomId:'Karyawan'};
 const accountant={...actor,email:'finance@example.org',uid:randomUUID(),roomId:'Finance'};
 let day,booking,wiki;
 await t.test('Master terdaftar, database kosong dari transaksi',async()=>{
   const db=snapshot();initialize(db,email,company);
   await pg.transaction(tx=>save(queryFor(tx),db));
   const entry=await call('workspaceEntry');
   assert.deepEqual(entry.rooms.map(r=>r.id),['Karyawan','Owner']);
   assert.equal(entry.company,company);day=entry.gate.today;
   assert.equal(entry.gate.required,true);
   assert.throws(()=>initialize(db,email,company),/sudah/);
 });
 await t.test('Tolak email lain, UID berbeda, dan akses sebelum absen',async()=>{
   await assert.rejects(call('workspaceEntry',{},{...actor,email:'other@example.org'}),/terdaftar/);
   await assert.rejects(call('workspaceEntry',{},{...actor,uid:randomUUID()}),/Identitas/);
   await assert.rejects(call('bootstrap',{},master),/ABSEN/);
 });
 await t.test('Absen berulang mempertahankan satu shift, ruang dibatasi',async()=>{
   const first=await send('clockIn',{outlet:'OUT-01'});
   assert.equal((await send('clockIn',{outlet:'OUT-01'})).id,first.id);
   assert.equal((await call('workspaceEntry')).gate.required,false);
   assert.equal((await call('bootstrap',{},staff)).profile.email,email);
   await assert.rejects(call('settings',{},staff),/ditolak/);
   assert.ok((await call('settings',{},master)).roles.length);
 });
 await t.test('Undangan terbatas pada profil terdaftar di ruang Master',async()=>{
   const email='baru@example.org';
   const p={kind:'employee',email,name:'Karyawan Baru',role:'Karyawan',division:'PUSAT',outlet:'OUT-01',requestId:randomUUID()};
   const first=await call('configure',p,master);
   assert.equal(first.invitationEmail,email);
   assert.equal((await call('configure',p,master)).invitationEmail,undefined);
   assert.equal((await call('inviteEmployee',{id:first.id,email:'lain@example.org'},master)).invitationEmail,email);
   await assert.rejects(call('inviteEmployee',{id:first.id},staff),/ditolak|Master/);
   await assert.rejects(call('inviteEmployee',{id:'missing'},master),/ditolak/);
 });
 await t.test('Koreksi alamat Master mempertahankan profil dan mencabut akses alamat lama',async()=>{
   const previous='salah@example.org',email='benar@example.org';
   const profile=await send('configure',{kind:'employee',email:previous,name:'Direktur Dua',
     role:'Owner',division:'PUSAT',outlet:'OUT-01',companyWide:true},master);
   const former={uid:randomUUID(),email:previous,roomId:'',expires:actor.expires};
   await call('workspaceEntry',{},former);
   const correction={kind:'correctEmail',user:profile.id,previous,email,requestId:randomUUID()};
   await assert.rejects(call('configure',correction,staff),/ditolak|Master/);
   await assert.rejects(call('configure',{...correction,email:actor.email},master),/terdaftar/);
   const me=(await call('bootstrap',{},master)).profile.id;
   await assert.rejects(call('configure',{...correction,user:me,previous:actor.email},master),/Master/);
   assert.equal((await call('configure',correction,master)).id,profile.id);
   assert.equal((await call('configure',correction,master)).id,profile.id);
   await assert.rejects(call('configure',{...correction,requestId:randomUUID()},master),/berubah/);
   await assert.rejects(call('workspaceEntry',{},former),/terdaftar/);
   const updated=await call('workspaceEntry',{},{...former,uid:randomUUID(),email});
   assert.equal(updated.name,'Direktur Dua');
   assert.ok(updated.rooms.some(room=>room.id==='Owner'));
   assert.equal((await call('inviteEmployee',{id:profile.id},master)).invitationEmail,email);
 });
 await t.test('Wiki tersimpan, dapat dimuat ulang dan dihapus',async()=>{
   wiki=await send('wikiSave',{title:'Panduan',url:'https://docs.google.com/document/d/abcd12345/edit',audience:'all'},staff);
   assert.equal((await call('wikiDetail',{id:wiki.id},staff)).title,'Panduan');
   await send('wikiDelete',wiki,staff);
   await assert.rejects(call('wikiDetail',{id:wiki.id},staff),/tidak tersedia/);
 });
 await t.test('Booking, pelunasan dan checkout menghasilkan kewajiban H+3',async()=>{
   const outlet='OUT-01';
   await send('configure',{kind:'employee',email:accountant.email,name:'Finance',role:'Finance',division:'PUSAT',outlet,companyWide:true},master);
   await send('clockIn',{outlet},{...accountant,roomId:''});
   booking=(await send('otaPlan',{outlet,date:day,expected:day,number:'OTA-01',customer:'Tamu Uji',gross:1000000,shares:[
     {kind:'Vila',name:'Vila Uji',amount:800000,delay:3},{kind:'Merchant',name:'Add-on',amount:50000,delay:2}
   ]},accountant)).id;
   const detail=()=>call('otaDetail',{booking},accountant);
   const request={requestId:randomUUID(),booking,version:(await detail()).booking.version,date:day,amount:1000000,wallet:'MONETA',reference:'MON-01'};
   const one=await send('otaInstallment',request,accountant);
   assert.deepEqual(await send('otaInstallment',request,accountant),one);
   await send('otaCheckout',{booking,version:(await detail()).booking.version,date:day},accountant);
   const data=await detail(),due=new Date(day+'T00:00:00Z');
   due.setUTCDate(due.getUTCDate()+3);
   assert.equal(data.shares.find(s=>s.kind==='Vila').due,due.toISOString().slice(0,10));
   assert.equal(data.commission,150000);
 });
 await t.test('Tugas mandiri, review lintas ruang, dan lonceng',async()=>{
   const ownId=(await call('bootstrap',{},master)).profile.id;
   const employee={...accountant,roomId:'Karyawan'};
   const task=await send('taskSave',{personal:true,outlet:'OUT-01',name:'Periksa bukti',priority:'Normal',start:day,end:day},employee);
   await send('taskUpdate',{id:task.id,version:1,work:'Siap ditinjau',reviewer:ownId,status:'Perlu Review'},employee);
   assert.ok((await call('reviewQueue',{},master)).rows.some(r=>r.id===task.id));
   assert.ok((await call('notifications',{},master)).rows.length);
   await send('taskDecision',{id:task.id,version:2,decision:'Disetujui'},master);
   assert.equal((await call('workDetail',{kind:'task',id:task.id},employee)).row.status,'Selesai');
 });
 await t.test('Lampiran profil pribadi, dapat diunduh pemiliknya',async()=>{
   const file={name:'nota.png',mime:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aKNsAAAAASUVORK5CYII='};
   await send('profileFile',{file},staff);
   const [row]=(await pg.query("select id from rk_private.records where kind='Files'")).rows;
   assert.deepEqual(await call('workFile',{id:row.id},staff),file);
   await assert.rejects(call('workFile',{id:row.id},{...accountant,roomId:'Karyawan'}),/ditolak/);
 });
 await t.test('Reimburse HR, jurnal beban dan pembayaran dari bank operasional',async()=>{
   const hr={...actor,uid:randomUUID(),email:'hr@example.org',roomId:'HR'};
   await send('configure',{kind:'employee',email:hr.email,name:'HR',role:'HR',division:'PUSAT',outlet:'OUT-01',companyWide:true},master);
   await send('clockIn',{outlet:'OUT-01'},{...hr,roomId:''});
   const draft=await send('claimSave',{outlet:'OUT-01',purpose:'Transportasi',description:'Ke lokasi vila',eventDate:day,
     lines:[{date:day,category:'TRANSPORT',amount:150000,note:'Taksi'}],
     files:[{name:'nota.pdf',mime:'application/pdf',data:Buffer.from('%PDF-1.7 example').toString('base64')}]},staff);
   const submitted=await send('claimSubmit',draft,staff);
   assert.ok((await call('notifications',{},hr)).rows.some(n=>n.target===draft.id));
   const accepted=await send('claimReview',{...submitted,decision:'Disetujui HR'},hr);
   const accrued=await send('claimAccrue',{...accepted,date:day},accountant);
   await assert.rejects(send('claimPay',{...accrued,date:day,wallet:'MONETA',reference:'T-1'},accountant),/kas atau bank/);
   await send('claimPay',{...accrued,date:day,wallet:'BANK',reference:'T-1'},accountant);
   assert.equal((await call('workDetail',{kind:'claim',id:draft.id},staff)).row.status,'Dibayar');
   const trial=await call('table',{from:day,to:day,outlet:'OUT-01',report:'trial'},accountant);
   assert.equal(trial.rows.find(r=>r.code==='6104').debit,150000);
 });
 await t.test('Gagal dalam transaksi membatalkan perubahan',async()=>{
   await assert.rejects(pg.transaction(async tx=>{
     const q=queryFor(tx),db=await load(q);
     db.files.set('rollback',Buffer.from('uji').toString('base64'));
     await save(q,db);throw Error('batal');
   }),/batal/);
   assert.equal((await pg.query("select * from rk_private.files where id='rollback'")).rows.length,0);
 });
});
