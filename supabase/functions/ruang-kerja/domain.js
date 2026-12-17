import {randomUUID, createHash, createHmac} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {unzipSync, strFromU8} from 'fflate';
import {DOMParser} from '@xmldom/xmldom';

function workbookReader(base64) {
  let total=0;
  const entries=unzipSync(Buffer.from(base64,'base64'),{filter(entry){
    if (!entry.name.startsWith('xl/') || !/\.(xml|rels)$/.test(entry.name)) return false;
    total+=entry.originalSize;
    check_(total<=16000000 && entry.originalSize<=6000000,'Komponen Excel terlalu besar.');
    return true;
  }});
  const xml=path=>{
    const data=entries[path]; check_(data,'Komponen Excel tidak tersedia.');
    const text=strFromU8(data); check_(!/<!DOCTYPE/i.test(text),'Format XML tidak didukung.');
    return new DOMParser().parseFromString(text,'application/xml').documentElement;
  };
  xml.has=path=>Object.hasOwn(entries,path);
  return xml;
}
function validateEmail(raw){
  const s=required_(raw,180).toLowerCase();
  check_(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s),'Alamat email tidak valid.');return s;
}
function decodeBytes(s){return Uint8Array.from(Buffer.from(s,'base64'));}
function digest_(v){return createHash('sha256').update(JSON.stringify(v)).digest('base64url');}
function formatDate(date,zone,pattern){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
  const day=parts.year+'-'+parts.month+'-'+parts.day;
  return pattern==='yyyy-MM-dd'?day:day+'T'+parts.hour+':'+parts.minute;
}
export function snapshot(rows=[],online={public:null}){
  const db=Object.fromEntries(Object.keys(TABLES).map(table=>[table,[]]));
  for(const {kind,body} of rows) db[kind].push(body);
  return Object.assign(db,{changes:new Map(),files:new Map(),online});
}
function put_(db,kind,fields){
  let row=unique_(db[kind],fields.id);
  if(!row){row=Object.fromEntries(headers_(kind).map(key=>[key,'']));db[kind].push(row);}
  Object.assign(row,fields);
  db.changes.set(JSON.stringify([kind,row.id]),{kind,id:row.id,body:row});
  return row;
}
export function initialize(db,owner,company){
  check_(db.Users.length===0 && db.Settings.length===0,'Database sudah diisi.');
  for(const [kind,rows] of Object.entries(seed_(owner,required_(company,120),'Asia/Jakarta',false)))
    for(const row of rows) put_(db,kind,row);
  const email=validateEmail(owner);
  createWorkspaceUser_(db,email,{name:email.split('@')[0],role:'Owner',position:'DIR',division:'PUSAT',outlet:'OUT-01',companyWide:true});
}
function onlineTicket(db,u,actor,p){
  check_(db.online.key && u.roomId && p.connection===actor.uid && /^[a-f0-9-]{36}$/i.test(p.tab),'Identitas online tidak valid.');
  const topic='rk/'+digest_(db.online.public.url).slice(0,20)+'/'+u.roomId;
  const expires=Math.min(Math.floor(actor.expires/1000),Math.floor(Date.now()/1000)+180);
  const ticket=JSON.stringify({uid:actor.uid,tab:p.tab,person:u.id,name:u.name,topic,exp:expires});
  return {ticket,signature:createHmac('sha256',db.online.key).update(ticket).digest('hex'),topic,expires};
}

export const TABLES = {
  WorkspaceLogins: 'id user', Settings: 'id value', SchemaVersion: 'id version',
  Outlets: 'id name active', Users: 'id username name active authVersion',
  Employees: 'id user division', Divisions: 'id name', Roles: 'id name',
  Permissions: 'id role action enabled scope', Assignments: 'id user role division outlet active',
  Attendance: 'id user division outlet day originalIn originalOut actualIn actualOut version',
  NoticeReads: 'id user event readAt',
  Overtime: 'id plannedEnd start status reviewer reviewedAt note',
  Corrections: 'id attendance user proposedIn proposedOut reason status version baseVersion',
  Reviews: 'id entity action actor reason stamp',
  Projects: 'id name division outlet manager start end status version',
  ProjectMembers: 'id project user', Tasks: 'id project parent name description pic priority start end status version',
  Updates: 'id task actor work obstacle next status stamp', Comments: 'id task actor body stamp',
  Claims: 'id number user division outlet date purpose project task status revision version total accrual payment paidOn reference lastEventDate',
  ClaimForms: 'id claim title description eventDate',
  ClaimLines: 'id claim revision date category amount note', ClaimHistory: 'id claim action actor reason doc stamp',
  WikiDocuments: 'id title url author audience readers createdAt updatedAt deletedAt version',
  Files: 'id entityType entity revision file name mime bytes author stamp',
  OtaBookings: 'id outlet number customer date expected gross receipt checkout closing version',
  OtaShares: 'id booking kind name amount delay due',
  WalletBooks: 'id book', BankStatements: 'id outlet wallet date reference direction amount line actor stamp',
  MonthlyBudgets: 'id outlet month amount version actor stamp', WorkPreferences: 'id goal',
  MenuExamples:'id title detail fields', HiddenExamples:'id user room example',
  ShiftModes: 'id mode',
  OrgPositions: 'id name division parent role', StaffPositions: 'id position',
  TaskReviews: 'id task requestedBy reviewer version requestedAt note status decidedAt feedback',
  TaskMetrics: 'id budget minutes milestone', BookingPlans: 'id created status reason',
  FinanceRefs: 'id wallet reference doc',
  Accounts: 'id code name group normal active',
  Categories: 'id name kind', CategoryMap: 'id category account',
  CashAccounts: 'id name account kind',
  Customers: 'id outlet name', Suppliers: 'id outlet name',
  Periods: 'id outlet month lockedBy lockedAt',
  Documents: 'id number type outlet date due party wallet target memo source status version revision creator total journal reverseOf reversedBy reason',
  DocLines: 'id doc revision seq label category account amount debit credit bill',
  Allocations: 'id payment bill date amount journal',
  Journals: 'id number doc outlet date memo author stamp',
  JournalLines: 'id journal seq account label debit credit',
  Attachments: 'id doc file name mime bytes author stamp',
  Approvals: 'id doc action actor reason stamp',
  Audit: 'id actor action entity detail stamp',
  Counters: 'id last', OperationKeys: 'id actor action digest entity response'
};
const TYPES = {
  IN:'Penerimaan kas', OUT:'Pengeluaran kas', TRANSFER:'Transfer rekening',
  CASH_SALE:'Penjualan tunai', INVOICE:'Faktur penjualan kredit', CASH_BUY:'Pembelian tunai',
  BILL:'Tagihan pembelian kredit', RECEIVE:'Penerimaan piutang', PAY:'Pembayaran utang',
  POS:'Rekap penjualan harian', QRIS:'Pencairan QRIS', OPEN:'Saldo awal umum',
  OPEN_AR:'Saldo awal per faktur pelanggan', OPEN_AP:'Saldo awal per tagihan pemasok',
  OTA_IN:'Pembayaran customer OTA', OTA_CLOSE:'Alokasi hak mitra dan komisi', OTA_PAY:'Payout mitra OTA',
  MANUAL:'Jurnal manual', RB_ACCRUE:'Pembukuan reimburse', RB_PAY:'Pembayaran reimburse', REV:'Pembalikan'
};
function menuExampleSeed_() {
  // Data pengajaran. Kolom fields berisi pasangan label dan nilai yang ditampilkan.
  const examples = [
    ['wiki','SOP check-in vila','Contoh entri Wiki untuk panduan menyambut tamu.',[['Jenis','Google Docs'],['Audiens','Semua karyawan']]],
    ['home', 'Hari kerja di kantor pusat', 'Mulai dengan absen, lalu cek pekerjaan yang perlu diselesaikan.', [['Masuk','08.55 WIB'],['Lokasi','Kantor'],['Tugas aktif','1 tugas']]],
    ['home.finance', 'Ringkasan dana booking', 'Contoh pembagian satu reservasi setelah tamu selesai menginap.', [['Dana customer','Rp5.000.000'],['Hak mitra','Rp4.300.000'],['Komisi','Rp700.000']]],
    ['home.hr', 'Tinjauan harian HR', 'Periksa kehadiran dan pengajuan yang menunggu keputusan.', [['Hadir','1 karyawan'],['Lembur menunggu HR','1 shift'],['Reimburse','Rp125.000']]],
    ['home.team', 'Pekerjaan tim minggu ini', 'Tinjau pekerjaan yang perlu dikirim ke pemilik vila.', [['Proyek','Materi vila baru'],['Tugas aktif','1 tugas'],['Status','Berjalan']]],
    ['home.master', 'Ringkasan perusahaan', 'Lihat posisi pekerjaan, kehadiran, dan dana yang perlu diteruskan.', [['Hadir','1 karyawan'],['Booking','1 reservasi'],['Hak vila','Rp4.000.000']]],
    ['attendance', 'Satu hari kerja di kantor', 'Catatan shift sesudah karyawan melakukan absen masuk dan pulang.', [['Tanggal','15 Des 2026'],['Masuk','08.55 WIB'],['Pulang','17.05 WIB'],['Lokasi','Kantor']]],
    ['attendance.overtime', 'Lembur serah terima vila', 'Waktu mulai dan selesai tercatat saat tombol absensi ditekan.', [['Mulai','17.10 WIB'],['Pulang','18.40 WIB'],['Durasi','90 menit'],['Status','Menunggu HR']]],
    ['attendance.monthly', 'Rekap kehadiran Desember', 'Contoh rekap untuk satu shift yang sudah selesai.', [['Hari hadir','1'],['Masuk','09.00 WIB'],['Pulang','17.00 WIB'],['Durasi','8 jam']]],
    ['tasks', 'Konfirmasi kesiapan vila untuk check-in', 'Hubungi pengelola vila, konfirmasi jam kedatangan, lalu tulis hasil konfirmasi pada tugas.', [['Penanggung jawab','Saya'],['Prioritas','Normal'],['Status','Belum Mulai']]],
    ['tasks.marketing', 'Siapkan konten promosi vila', 'Pilih tiga foto vila, tulis caption, lalu kirim draf ke Kepala Marketing untuk direview.', [['Penanggung jawab','Saya'],['Prioritas','Normal'],['Status','Belum Mulai']]],
    ['tasks.project', 'Persiapan vila baru', 'Kumpulkan foto dan informasi fasilitas sebelum vila dipublikasikan.', [['Unit','Marketing'],['Milestone','Materi siap'],['Tugas','Verifikasi fasilitas']]],
    ['reviewQueue', 'Periksa komisi dalam draft kontrak vila', 'Staf Akuisisi mengirim draft ke Finance. Pemeriksa membaca lampiran tugas lalu menyetujui atau meminta revisi.', [['Pengaju','Staff Akuisisi'],['Pemeriksa','Finance'],['Status','Menunggu review']]],
    ['claims', 'Transportasi survei vila', 'Kunjungan untuk verifikasi fasilitas dan dokumentasi properti.', [['Tgl reimburse','16 Des 2026'],['Tgl pelaksanaan','15 Des 2026'],['Total','Rp125.000'],['Bukti','nota-taksi.jpg + nota-parkir.jpg']]],
    ['claims.hr', 'Review transportasi survei vila', 'Cocokkan biaya perjalanan dan parkir dengan dua nota pengajuan.', [['Pelaksanaan','15 Des 2026'],['Jumlah','Rp125.000'],['Status','Diajukan']]],
    ['claims.finance', 'Pembayaran reimburse survei vila', 'Cocokkan nominal yang telah disetujui HR sebelum mencatat pembayaran.', [['Rekening','Bank operasional'],['Jumlah','Rp125.000'],['Penerima','Staf survei']]],
    ['agenda', 'Payout Villa Sela', 'Contoh H+3 kalender dari tanggal check-out yang sudah dikonfirmasi.', [['Check-out','15 Des 2026'],['Jatuh tempo','18 Des 2026'],['Hak vila','Rp4.000.000'],['Rekening','Moneta']]],
    ['agenda.task', 'Cocokkan payout vila dengan Moneta', 'Cocokkan nomor booking, nominal, dan referensi transfer sebelum menutup tugas.', [['Penanggung jawab','Saya'],['Prioritas','Tinggi'],['Status','Belum Mulai']]],
    ['bookings', 'Reservasi dua malam di Villa Sela', 'Contoh satu pembayaran customer untuk vila dan tambahan layanan antar-jemput.', [['Dana diterima','Rp5.000.000'],['Hak vila','Rp4.000.000'],['Hak merchant','Rp300.000'],['Komisi','Rp700.000']]],
    ['operating', 'Listrik kantor bulan Desember', 'Catat pengeluaran dari rekening operasional perusahaan.', [['Kategori','Bayar Listrik'],['Rekening','Bank operasional'],['Jumlah','Rp750.000']]],
    ['docs', 'Pengeluaran biaya listrik kantor', 'Satu dokumen dengan kategori yang sudah dipetakan ke akun beban.', [['Jenis','Pengeluaran kas'],['Jumlah','Rp750.000'],['Status','Draft']]],
    ['sales', 'Faktur jasa dokumentasi vila', 'Pelanggan membayar sebagian dari nilai faktur.', [['Nilai faktur','Rp1.000.000'],['Sudah dibayar','Rp400.000'],['Sisa piutang','Rp600.000']]],
    ['purchases', 'Tagihan vendor percetakan', 'Vendor mencetak materi promosi dengan termin tujuh hari.', [['Tgl tagihan','10 Des 2026'],['Jatuh tempo','17 Des 2026'],['Jumlah','Rp350.000']]],
    ['cash', 'Transfer bank operasional ke kas', 'Pindahkan dana untuk kebutuhan kas kecil kantor.', [['Dari','Bank operasional'],['Ke','Kas kecil'],['Nominal','Rp500.000']]],
    ['reconcile', 'Pencocokan pembayaran listrik', 'Satu baris rekening koran cocok dengan pengeluaran bank yang telah dibukukan.', [['Referensi','TRX-CONTOH-01'],['Mutasi keluar','Rp750.000'],['Selisih','Rp0']]],
    ['approvals', 'Periksa pembayaran listrik', 'Periksa nota dan nominal sebelum menyetujui jurnal.', [['Status','Diajukan'],['Debit Beban Listrik','Rp750.000'],['Kredit Bank','Rp750.000']]],
    ['accounting.accounts', 'Akun Beban listrik', 'Kategori pembayaran listrik dipetakan ke akun ini.', [['Kode','6101'],['Kelompok','Beban'],['Saldo normal','Debit']]],
    ['accounting.journal', 'Jurnal penerimaan piutang', 'Pembayaran parsial atas faktur jasa dokumentasi.', [['Debit Bank','Rp400.000'],['Kredit Piutang','Rp400.000'],['Selisih','Rp0']]],
    ['accounting.ledger', 'Buku besar Piutang usaha', 'Mutasi dari satu faktur dan satu penerimaan pembayaran.', [['Saldo awal','Rp0'],['Debit','Rp1.000.000'],['Kredit','Rp400.000'],['Saldo akhir debit','Rp600.000']]],
    ['accounting.trial', 'Neraca saldo setelah pembayaran parsial', 'Saldo debit dan kredit dari satu faktur dengan satu penerimaan.', [['Bank · debit','Rp400.000'],['Piutang · debit','Rp600.000'],['Penjualan · kredit','Rp1.000.000']]],
    ['accounting.profit', 'Laba rugi operasional', 'Pendapatan jasa dikurangi beban listrik dalam satu periode.', [['Pendapatan','Rp1.000.000'],['Beban','Rp750.000'],['Laba','Rp250.000']]],
    ['accounting.balance', 'Neraca per tanggal laporan', 'Contoh saldo setelah setoran modal dan perolehan laba.', [['Aset','Rp1.250.000'],['Kewajiban','Rp0'],['Modal','Rp1.000.000'],['Laba berjalan','Rp250.000']]],
    ['reports.cash', 'Mutasi rekening operasional', 'Contoh saldo bank setelah satu pembayaran listrik.', [['Saldo awal','Rp2.000.000'],['Keluar','Rp750.000'],['Saldo akhir','Rp1.250.000']]],
    ['reports.bookingCash', 'Mutasi Moneta untuk satu reservasi', 'Pembayaran tamu dikurangi payout vila dan merchant.', [['Masuk','Rp5.000.000'],['Payout vila','Rp4.000.000'],['Payout merchant','Rp300.000'],['Sisa dana','Rp700.000']]],
    ['reports.ar', 'Umur piutang pelanggan', 'Posisi per 16 Desember, sesudah pembayaran parsial.', [['Jatuh tempo','10 Des 2026'],['Lewat tempo','6 hari'],['Sisa','Rp600.000']]],
    ['reports.ap', 'Umur utang pemasok', 'Posisi per 16 Desember untuk tagihan percetakan.', [['Jatuh tempo','17 Des 2026'],['Status','Belum jatuh tempo'],['Sisa','Rp350.000']]],
    ['reports.periods', 'Penutupan bulan November', 'Finance sudah meninjau bank, piutang, utang, dan HPP.', [['Unit','Kantor pusat'],['Periode','November 2026'],['Status','Terkunci']]],
    ['settings', 'Penugasan staf pemasaran', 'Contoh profil karyawan dengan akses kerja personal dan divisi.', [['Nama','Ayu (contoh)'],['Divisi','Marketing'],['Peran','Karyawan'],['Unit','Kantor pusat']]]
  ];
  return examples.map(([id,title,detail,fields])=>({id,title,detail,fields:JSON.stringify(fields)}));
}

function seed_(owner, company, tz, fixture) {
  const accounts = [
    ['1171','Dana booking / Moneta','ASET'],['2181','Uang muka booking','KEWAJIBAN'],['2182','Utang payout mitra','KEWAJIBAN'],['4171','Komisi reservasi','PENDAPATAN'],
    ['1101','Kas','ASET'],['1102','Bank','ASET'],['1103','QRIS belum cair','ASET'],
    ['1104','Piutang usaha','ASET'],['1105','Persediaan','ASET'],['1201','Aset tetap','ASET'],
    ['2101','Utang usaha','KEWAJIBAN'],['2102','Utang reimburse karyawan','KEWAJIBAN'],['6104','Beban transportasi','BEBAN'],['3101','Modal','EKUITAS'],['3201','Saldo laba','EKUITAS'],
    ['4101','Penjualan','PENDAPATAN'],['5101','Harga pokok penjualan','HPP'],
    ['6101','Beban listrik','BEBAN'],['6102','Beban sewa','BEBAN'],['6103','Biaya layanan pembayaran','BEBAN']
  ];
  const categories = [
    ['SALES','Penjualan','IN','4101'],['CAPITAL','Setoran modal','IN','3101'],
    ['TRANSPORT','Transportasi','OUT','6104'],['POWER','Bayar Listrik','OUT','6101'],['RENT','Bayar Sewa','OUT','6102'],
    ['STOCK','Beli persediaan','OUT','1105'],['ASSET','Beli aset tetap','OUT','1201'],
    ['FEE','Biaya layanan','OUT','6103']
  ];
  return {
    MenuExamples:menuExampleSeed_(),
    Settings:[{id:'company',value:company},{id:'timezone',value:tz}],
    SchemaVersion:[{id:'schema',version:2}],Outlets:fixture?[{id:'OUT-01',name:'Utama',active:true},{id:'OUT-02',name:'Cabang',active:true}]:[{id:'OUT-01',name:'Kantor pusat',active:true}],
    ...opsSeed_(fixture),
    WalletBooks:[{id:'MONETA',book:'OTA'}],
    Accounts:accounts.map(([code,name,group])=>({id:'A'+code,code,name,group,normal:['ASET','HPP','BEBAN'].includes(group)?'D':'K',active:true})),
    Categories:categories.map(([id,name,kind])=>({id,name,kind})),
    CategoryMap:categories.map(([id,n,k,code])=>({id,category:id,account:'A'+code})),
    CashAccounts:[{id:'MONETA',name:'Dana booking / Moneta',account:'A1171',kind:'BANK'},{id:'CASH',name:'Kas tunai',account:'A1101',kind:'KAS'},{id:'BANK',name:'Bank',account:'A1102',kind:'BANK'},{id:'QR',name:'QRIS belum cair',account:'A1103',kind:'QRIS'}]
  };
}

function timezone_(s) {
  check_(['Asia/Jakarta','Asia/Makassar','Asia/Jayapura'].includes(s),'Pilih zona waktu WIB, WITA, atau WIT.'); return s;
}
function check_(condition, message) { if (!condition) throw new Error(message); }
function uid_() { return randomUUID(); }
function stamp_() { return new Date().toISOString(); }
function clean_(v, max) {
  check_(v === undefined || v === null || typeof v === 'string','Teks tidak valid.');
  const s = String(v || '').trim();
  check_(s.length <= (max || 240),'Teks terlalu panjang.');
  return s;
}
function required_(v,max) { const s = clean_(v,max); check_(s,'Isian wajib belum lengkap.'); return s; }
function day_(v) {
  check_(typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && v >= '1900-01-01' && v <= '9999-12-31','Tanggal tidak valid.');
  const d = new Date(v+'T00:00:00Z');
  check_(!isNaN(d) && d.toISOString().slice(0,10) === v,'Tanggal kalender tidak valid.'); return v;
}
function money_(v,allowZero) {
  check_(Number.isSafeInteger(v) && v >= (allowZero?0:1) && v <= 999999999999999,'Nominal wajib bilangan rupiah bulat dalam batas 15 digit.'); return v;
}
function sum_(values) { return values.reduce((a,b)=>{const r=a+b;check_(Number.isSafeInteger(r),'Total melampaui presisi bilangan.');return r;},0); }
function unique_(rows,id) { return rows.find(x=>x.id===id); }
function get_(db,table,id) { const r=unique_(db[table],id); check_(r,'Data tidak ditemukan atau akses ditolak.'); return r; }
function headers_(name) { return TABLES[name].split(' '); }
function setting_(db,k) { return get_(db,'Settings',k).value; }
function audit_(db,u,action,entity,detail) {
  put_(db,'Audit',{id:uid_(),actor:u.id,action,entity,detail:detail||'',stamp:stamp_()});
}
function number_(db,kind,date) {
  const id=kind+'-'+date.slice(0,7).replace('-',''), old=unique_(db.Counters,id);
  const last=old?old.last+1:1;
  put_(db,'Counters',{id,last});
  return id+'-'+String(last).padStart(5,'0');
}
function public_(row) {
  return Object.fromEntries(Object.entries(row).filter(([k])=>k!=='_row' && k!=='file'));
}
function proyekTugasSaya_(db,u,p) {
  const outlet=outlet_(u,p.outlet), division=personalDivision_(db,u,outlet);
  must_(db,u,'task.update',{pic:u.id,division,outlet});
  const id=(u.roomId==='Finance'?'SELF/FINANCE/':'SELF/')+[u.id,division,outlet].map(encodeURIComponent).join('/');
  const start=day_(p.start), end=day_(p.end);
  check_(end>=start,'Tenggat mendahului tanggal mulai.');
  const project=unique_(db.Projects,id);
  if (!project) {
    put_(db,'ProjectMembers',{id:id+'|'+u.id,project:id,user:u.id});
    return put_(db,'Projects',{id,name:'Tugas mandiri · '+u.name,division,outlet,
      manager:u.id,start,end,status:'Aktif',version:1});
  }
  if (start<project.start || end>project.end) {
    put_(db,'Projects',{id,start:start<project.start?start:project.start,
      end:end>project.end?end:project.end,version:project.version+1});
  }
  return project;
}


function workspaces_(db, u) {
  const rooms = [];
  for (const role of u.roles) {
    if (role === 'Kepala') continue;
    const label = {Karyawan:'Karyawan', Owner:'Master', Viewer:'Laporan'}[role] || role;
    rooms.push({id:role, label, role, tone:role.toLowerCase()});
  }
  const jobs = db.Assignments.filter(j => j.active && j.user === u.id);
  for (const d of db.Divisions) {
    const head = jobs.some(j => j.role === 'Kepala' && (j.division === d.id || (j.division === '*' && u.division === d.id)));
    const marketing = d.id === 'MKT' || d.name.toLowerCase() === 'marketing';
    const member = marketing && jobs.some(j => j.role === 'Karyawan' && j.division === d.id);
    if (head || member) rooms.push({id:'div/'+d.id, label:d.name, role:head?'Kepala':'Karyawan', division:d.id, tone:marketing?'marketing':'divisi'});
  }
  return rooms;
}
function workspaceUser_(db, u, room) {
  const rules = u.rules.filter(r => {
    if (!room.division) return r.role === room.role ||
      (room.id === 'Finance' && r.role === 'Karyawan' && ['task.read','task.update'].includes(r.action));
    return (r.division === room.division || (r.division === '*' && u.division === room.division))
      && (r.role === room.role || r.role === 'Karyawan') && (r.action.startsWith('task.') || r.action === 'team.view');
  });
  return {...u, roomId:room.id, roomTone:room.tone, roles:[room.role], rules, division:room.division || u.division,
    outlets:u.outlets.filter(id => rules.some(r => r.outlet === '*' || r.outlet === id))};
}
function attendanceGate_(db, u) {
  const today = financeToday_(db);
  const entry = db.Attendance.find(r => r.user === u.id && (r.day === today || (r.originalIn && localClock_(db,r.originalIn).slice(0,10) === today)));
  const open = db.Attendance.find(r => r.user === u.id && !r.actualOut);
  const shift = open ? shiftState_(db,open) : null;
  const continuing = shift && (shift.overtimeStart || localClock_(db,shift.plannedEnd).slice(0,10)===today) && today <= otaDue_(open.day,1);
  const required = u.roles.includes('Karyawan') && !entry && !continuing;
  const units = db.Outlets.filter(o => o.active && u.rules.some(r => r.action === 'time.self' && r.outlet === o.id));
  return {today, required, existing:entry?.id || '', open:open?.id || '', canStartOvertime:!!shift?.canStartOvertime, inOvertime:!!shift?.overtimeStart, units:units.map(o=>({id:o.id,name:o.name})), timezone:setting_(db,'timezone')};
}

function financialWrites_(){return {bookingEdit:'fin.post',bookingCancel:'fin.post',budgetSave:'fin.post',bankUnmatch:'fin.pay',bankRecord:'fin.pay',bankMatch:'fin.pay',otaPlan:'fin.post',otaInstallment:'fin.pay',otaReceive:'fin.post',otaCheckout:'fin.post',otaPayout:'fin.pay',agendaPayBill:'fin.pay',master:'fin.master',save:'fin.draft',voidDraft:'fin.draft',submit:'fin.draft',upload:'fin.draft',party:'fin.draft',return:'fin.post',post:'fin.post',reverse:'fin.reverse',close:'fin.close'};}
// Satu pembacaan untuk papan kerja. Tab akses tetap dibaca pada setiap permintaan.
const TASK_PAGE_TABLES = ['WorkspaceLogins','Settings','Outlets','Users','Employees','Divisions',
  'Permissions','Assignments','Attendance','Overtime','Projects','ProjectMembers','Tasks','TaskMetrics'];
// Daftar dihitung dari catatan kerja asli dan hak ruang saat ini. Setiap akun menyimpan tanda bacanya sendiri.
const NOTICE_TABLES = TASK_PAGE_TABLES.concat(['TaskReviews','Claims','ClaimHistory','NoticeReads']);
const WIKI_TABLES=['WorkspaceLogins','Settings','Outlets','Users','Employees','Divisions','Permissions','Assignments','Attendance','Overtime','WikiDocuments'];
function roomNotices_(db,u){
  const notices=[];
  const seen=new Set(db.NoticeReads.filter(r=>r.user===u.id).map(r=>r.event));
  function add(key,kind,target,title,detail,stamp){
    notices.push({key,kind,target,title,detail,stamp,unread:!seen.has(key)});
  }
  const now=stamp_();
  if(has_(u,'time.self')||has_(u,'time.review')){
    const records=new Map(db.Overtime.map(o=>[o.id,o]));
    for(const row of db.Attendance){
      const own=row.user===u.id && allowed_(db,u,'time.self',row);
      const record=records.get(row.id);
      if(own && !row.actualOut && !record?.start){
        const end=record?.plannedEnd||plannedShiftEnd_(db,row);
        if(end && now>=end)add('shift-end/'+row.id,'shift',row.id,'Sudah waktunya pulang','Pilih absen pulang atau mulai lembur.',end);
      }
      if(!row.actualOut || !record?.start)continue;
      const minutes=Math.floor((Date.parse(row.actualOut)-Date.parse(record.start))/60000);
      if(record.status==='Menunggu HR' && row.user!==u.id && allowed_(db,u,'time.review',row)){
        add('ot-review/'+row.id,'attendance',row.id,'Periksa lembur '+people_(db,row.user),row.day+' · '+minutes+' menit',row.actualOut);
      }else if(own && record.reviewedAt){
        add('ot-result/'+row.id,'attendance',row.id,'Lembur '+record.status.toLowerCase(),row.day+' · '+minutes+' menit',record.reviewedAt);
      }
    }
  }
  const tasks=new Map(db.Tasks.map(t=>[t.id,t]));
  for(const r of db.TaskReviews){
    const t=tasks.get(r.task);
    if(!t)continue;
    if(r.status==='Menunggu' && t.status==='Perlu Review' && r.reviewer===u.id && canReviewTask_(db,u,t)){
      add('task-review/'+r.id,'task',t.id,'Tugas perlu kamu periksa',t.name,r.requestedAt);
    }else if(r.decidedAt && ['Disetujui','Perlu Revisi'].includes(r.status) && t.pic===u.id && has_(u,'task.update') && taskVisible_(db,u,t)){
      add('task-result/'+r.id,'task',t.id,'Tugas '+r.status.toLowerCase(),t.name,r.decidedAt);
    }
  }
  const claims=new Map(db.Claims.filter(c=>claimVisible_(db,u,c)).map(c=>[c.id,c]));
  const last=new Map();
  for(const h of db.ClaimHistory){
    const c=claims.get(h.claim);
    if(!c)continue;
    if(!last.has(c.id)||h.stamp>last.get(c.id).stamp)last.set(c.id,h);
    if(c.user===u.id && allowed_(db,u,'claim.self',c) && ['Disetujui HR','Ditolak','Perlu Revisi','Dibayar'].includes(h.action)){
      add('claim-result/'+h.id,'claim',c.id,'Reimburse '+h.action.toLowerCase(),c.number+' · '+c.purpose,h.stamp);
    }
  }
  const checks={
      'Diajukan ke HR':['claim.review','Periksa reimburse'],
      'Menunggu Pembukuan':['claim.accrue','Reimburse siap dibukukan','fin.post'],
      'Menunggu Pembayaran':['claim.pay','Reimburse siap dibayar','fin.pay']
  };
  for(const c of claims.values()){
    if(c.user===u.id)continue;
    const rule=checks[c.status],h=last.get(c.id);
    if(rule && h && allowed_(db,u,rule[0],c) && (!rule[2]||allowed_(db,u,rule[2],c))){
      add('claim-action/'+c.id+'/'+c.version,'claim',c.id,rule[1],c.number+' · '+people_(db,c.user),h.stamp);
    }
  }
  if(u.roomId==='Finance' && has_(u,'fin.pay') && has_(u,'fin.read')){
    const today=financeToday_(db),bookings=new Map(db.OtaBookings.map(b=>[b.id,b]));
    const payments=paidByShare_(db.Documents);
    for(const share of db.OtaShares){
      const b=bookings.get(share.booking);
      if(!b?.closing || !share.due || share.due>today || !allowed_(db,u,'fin.read',b) || !allowed_(db,u,'fin.pay',b))continue;
      const balance=share.amount-(payments.get(share.id)||0);
      if(balance<=0)continue;
      const label=share.due===today?'jatuh tempo hari ini':'lewat jatuh tempo';
      add('payout/'+b.closing+'/'+share.id,'booking',b.id,'Payout '+share.name+' '+label,b.number+' · sisa Rp'+balance.toLocaleString('id-ID'),share.due);
    }
  }
  return notices.sort((a,b)=>b.stamp.localeCompare(a.stamp)||a.key.localeCompare(b.key));
}
function noticesPage_(items,page){
  const size=12,pages=Math.max(1,Math.ceil(items.length/size));
  const current=Math.max(1,Math.min(Number.isSafeInteger(page)?page:1,pages));
  return {rows:items.slice((current-1)*size,current*size),page:current,pages,unread:items.filter(n=>n.unread).length};
}
const operationWrites=new Set(['wikiSave','wikiDelete','hideExample','configure','profileGoal','profileFile','clockIn','clockOut','startOvertime','reviewOvertime','projectSave','taskSave','taskUpdate','taskDecision','comment','claimSave','claimSubmit','claimReview','claimAccrue','claimPay','accurateApply']);
export function changesData(action){
  return Object.hasOwn(financialWrites_(),action)||operationWrites.has(action)||action==='readNotification';
}
export function readKinds(action,room){
  const auth=['WorkspaceLogins','Settings','Outlets','Users','Employees','Divisions','Permissions','Assignments','Attendance','Overtime','StaffPositions','OrgPositions'];
  if(['workspaceEntry','onlineTicket','inviteEmployee'].includes(action))return auth;
  if(['wikiList','wikiDetail','wikiPeople'].includes(action))return [...auth,...WIKI_TABLES];
  if(action==='notifications'||action==='readNotification')return [...auth,...NOTICE_TABLES,...(room==='Finance'?['OtaBookings','OtaShares','Documents']:[])];
  if(action==='taskPage'||action==='reviewQueue')return [...auth,...TASK_PAGE_TABLES,'TaskReviews'];
  return null;
}
export function dispatch(db, actor, action, p){
  const folder=null;
  const financeActions=financialWrites_();
  const write=changesData(action) && action!=='readNotification';
  const work=()=>{
    const link=unique_(db.WorkspaceLogins,actor.email);
    check_(link,'Akses ditolak. Minta Master mendaftarkan email ini.');
    const actorRef={id:link.user, email:actor.email, roomId:actor.roomId, version:get_(db,'Users',link.user).authVersion, expires:actor.expires};
    const user=typeof actorRef==='string'?actorRef:actorRef.id;let u=identity_(db,user);
    if(typeof actorRef!=='string')check_(unique_(db.WorkspaceLogins,actorRef.email)?.user===user && get_(db,'Users',user).authVersion===actorRef.version,'SESI: Akses berubah. Silakan masuk kembali.');
    if(typeof actorRef !== 'string' && 'roomId' in actorRef){
      const rooms=workspaces_(db,u), gate=attendanceGate_(db,u);
      if(action==='workspaceEntry')return {name:u.name, company:setting_(db,'company'), email:actorRef.email, rooms, gate};
      if(!actorRef.roomId && ['clockIn','clockOut','startOvertime'].includes(action)){
        const personal=rooms.find(r=>r.id==='Karyawan');
        check_(personal,'Akses absensi ditolak.');
        u=workspaceUser_(db,u,personal);
        if(action==='clockIn' && gate.existing)return {id:gate.existing};
        if(action!=='clockIn'){
          const previous=get_(db,'Attendance',p.id);
          must_(db,u,'time.self',previous);
          if(action==='clockOut' && previous.user===u.id && previous.actualOut)return {id:previous.id};
          check_(gate.open===p.id && (gate.required || (action==='startOvertime' && unique_(db.Overtime,p.id)?.start)),'Periksa kembali shift yang terbuka.');
        }
        if(action==='clockIn')check_(!gate.open,'Tutup shift sebelumnya terlebih dahulu.');
      }else{
        const room=rooms.find(r=>r.id===actorRef.roomId);
        check_(room,'Pilih ruang kerja yang diizinkan.');
        check_(!gate.required,'ABSEN_HARI_INI: Catat kehadiran sebelum masuk ruang kerja.');
        u=workspaceUser_(db,u,room);
      }
      if(action==='claimSave'){
        check_(has_(u,'claim.self'),'Akses reimburse pribadi ditolak.');required_(p.description,1500);day_(p.eventDate);

      }
    }
    if(action==='notifications'||action==='readNotification'){
      check_(u.roomId,'Pilih ruang kerja.');
      const items=roomNotices_(db,u);
      if(action==='readNotification'){
        const item=items.find(n=>n.key===p.key);
        check_(item,'Notifikasi sudah ditangani atau aksesnya berubah.');
        if(item.unread){

          put_(db,'NoticeReads',{id:u.id+'|'+item.key,user:u.id,event:item.key,readAt:stamp_()});

          item.unread=false;
        }
      }
      return noticesPage_(items,p.page);
    }
    if(action==='correct'||action==='reviewTime')throw new Error('Koreksi jam telah ditutup. Gunakan menu Lembur.');
    if(action==='accuratePreview'||action==='accurateApply')check_(canImportAccounts_(u),'Izin impor akun ditolak.');
    if(write){
      if(financeActions[action]){
        u=finScope_(db,u,financeActions[action]);finance_(u);
        if (isAgendaWrite_(action)) agendaWriteScope_(db,u,action,p);
        if(p.outlet)outlet_(u,p.outlet);
        if(['bankMatch','bankUnmatch'].includes(action))outlet_(u,get_(db,'BankStatements',p.statement).outlet);
        if(p.id){
          const d=document_(db,u,p.id);
          if(action==='post' && ['RECEIVE','PAY'].includes(d.type))must_(db,u,'fin.pay',d);
        }
      }
      const run=()=>writeDispatch_(db,u,action,p,folder);
      const request=required_(p.requestId,80);check_(/^[A-Za-z0-9_-]{12,80}$/.test(request),'ID permintaan tidak valid.');
      const key=u.id+'|'+request,signature=digest_(p),old=unique_(db.OperationKeys,key);
      if(old){
        check_(old.action===action && old.digest===signature,'Kunci percobaan ulang dipakai dengan isi berbeda.');
        replayScope_(db,u,action,p,JSON.parse(old.response));return JSON.parse(old.response);
      }
      const r=run();put_(db,'OperationKeys',{id:key,actor:u.id,action,digest:signature,entity:r.id||action,response:JSON.stringify(r)});
      // Return the delivery instruction only on the first successful registration.
      if(action==='configure' && ['employee','linkEmail'].includes(p.kind) && u.roomId==='Owner'){
        const email=db.WorkspaceLogins.find(link=>link.user===r.id)?.id;
        if(email && get_(db,'Users',r.id).active)return {...r,invitationEmail:email};
      }
      return r;
    }
    switch(action){
      case 'inviteEmployee':{
        must_(db,u,'cms');
        check_(u.roomId==='Owner','Kirim undangan dari ruang Master.');
        const employee=get_(db,'Users',p.id);
        check_(employee.active,'Karyawan sudah nonaktif.');
        const email=db.WorkspaceLogins.find(link=>link.user===employee.id)?.id;
        check_(email,'Hubungkan email karyawan terlebih dahulu.');
        return {id:employee.id,invitationEmail:email};
      }
      case 'bootstrap':{const result=bootstrap_(db,u);if(typeof actorRef!=='string'){result.profile.email=actorRef.email;result.notices=noticesPage_(roomNotices_(db,u),1);result.online=db.online.public;}return result;}
      case 'accuratePreview':return accurateImport_(db,u,p,false);
      case 'wikiList':case 'wikiDetail':case 'wikiPeople':
        check_(u.roomId,'Pilih ruang kerja.');
        if(action==='wikiPeople')return wikiDirectory_(db,u);
        if(action==='wikiDetail')return wikiDetail_(db,u,p.id);
        return wikiList_(db,u,p);
      case 'settings':return cmsView_(db,u);
      case 'onlineTicket':return onlineTicket(db,u,actor,p);
      case 'taskPage':{
        check_(['tasks','projects'].includes(p.kind) && !p.export,'Tampilan tugas tidak valid.');
        check_(['task.read','task.manage','task.update'].some(a=>has_(u,a)),'Akses tugas ditolak.');
        const list=workList_(db,u,p);
        if(p.kind==='tasks' && p.mode==='Kanban'){
          list.rows=list.rows.map(({id,name,pic,person,status,version})=>({id,name,pic,person,status,version}));
        }
        return {options:taskOptions_(db,u),list};
      }
      case 'reviewQueue':return reviewQueue_(db,u,p);
      case 'workOptions':return workOptions_(db,u);
      case 'workList':return workList_(db,u,p);
      case 'workDetail':check_(['task','claim','attendance','correction'].includes(p.kind),'Jenis detail tidak valid.');return workDetail_(db,u,p);
      case 'workFile':return operFile_(db,u,p.id);
      case 'overview':return overview_(db,u,p);
    }
    u=finScope_(db,u,'fin.read');
    switch(action){
    case 'agendaItem': {
      if(p.share){
        const s=get_(db,'OtaShares',p.share),b=get_(db,'OtaBookings',s.booking);
        const data=otaDetail_(db,u,b.id),item=data.shares.find(row=>row.id===s.id);
        check_(b.closing && item.balance>0,'Pembayaran mitra sudah selesai atau belum jatuh hak.');
        return {id:s.id,name:s.name,balance:item.balance,version:b.version,minDate:b.checkout};
      }
      const b=document_(db,u,p.bill);
      check_(invoiceSide_(b.type)==='AP' && b.status==='Dibukukan' && !b.reversedBy,'Tagihan tidak tersedia.');
      const balance=b.total-sum_(db.Allocations.filter(a=>a.bill===b.id).map(a=>a.amount));
      return {id:b.id,name:get_(db,'Suppliers',b.party).name,balance,version:b.version,minDate:b.date};
    }
    case 'bankReview':return bankReview_(db,u,p);
    case 'agenda':return agendaList_(db,u,p);
    case 'otaBookings':return otaBookings_(db,u,p);
    case 'otaDetail':return otaDetail_(db,u,p.booking);
    case 'financePulse':return pulseFinance_(db,u,p);
    case 'dashboard':return dashboard_(db,u,p);
    case 'table':return table_(db,u,p,false);
    case 'csv':return table_(db,u,p,true);
    case 'detail':return detail_(db,u,p.id);
    case 'evidence':return evidence_(db,u,p.id);
    case 'periods':return db.Periods.filter(r=>u.outlets.includes(r.outlet)).map(public_);
    case 'preview':{
      const d=document_(db,u,p.id);
      if(d.journal)return {lines:journalRows_(db,d.journal).map(public_),total:d.total};
      return postings_(db,d,activeLines_(db,d));
    }
    case 'bills':{
      check_(['AR','AP'].includes(p.side),'Jenis tagihan tidak valid.');
      const period={outlets:[outlet_(u,p.outlet)],to:day_(p.date)};
      return aging_(db,period,p.side).filter(b=>b.partyId===p.party);
    }
    case 'invoice':{
      const d=document_(db,u,p.id);check_(['INVOICE','CASH_SALE','OPEN_AR'].includes(d.type) && d.status==='Dibukukan','Pilih faktur penjualan yang sudah dibukukan.');
      const customer=d.party?get_(db,'Customers',d.party):null;
      check_(!customer||customer.outlet===d.outlet,'Mitra salah outlet.');
      const party=customer?customer.name:'Pelanggan tunai';
      return {company:setting_(db,'company'),outlet:get_(db,'Outlets',d.outlet).name,party,doc:public_(d),lines:activeLines_(db,d).map(public_)};
    }
    default:throw new Error('Operasi tidak dikenal.');
    }
  };
  return work();
}
function replayScope_(db,u,a,p,result){
  if(a==='wikiSave'||a==='wikiDelete'){check_(wikiCanWrite_(u)&&get_(db,'WikiDocuments',result.id).author===u.id,'Akses Wiki ditolak.');return;}
  if(a==='hideExample'){check_(ownExampleKey_(db,u,p)===result.id,'Akses contoh ditolak.');return;}
  if(a==='accurateApply'){check_(canImportAccounts_(u),'Izin impor akun ditolak.');return;}
  if(['profileGoal','profileFile'].includes(a)){check_(has_(u,'time.self') && result.id===u.id,'Akses profil ditolak.');return;}
  if(a==='configure'){must_(db,u,'cms');return;}
  if(financialWrites_()[a])return;
  if(['clockIn','clockOut','startOvertime','reviewOvertime'].includes(a)){
    const row=get_(db,'Attendance',a==='clockIn'?result.id:p.id);
    must_(db,u,a==='reviewOvertime'?'time.review':'time.self',row);
    check_(a==='reviewOvertime'?row.user!==u.id:row.user===u.id,'Akses ditolak.');
    return;
  }
  if(a.startsWith('claim')){
    const row=get_(db,'Claims',result.id),perm={claimReview:'claim.review',claimPay:'claim.pay',claimAccrue:'claim.accrue'}[a]||'claim.self';
    must_(db,u,perm,row);if(a==='claimPay'||a==='claimAccrue')must_(db,u,a==='claimPay'?'fin.pay':'fin.post',row);return;
  }
  if(a==='projectSave'){must_(db,u,'task.manage',get_(db,'Projects',result.id));return;}
  const t=get_(db,'Tasks',result.id);
  if(a==='taskDecision'){
    const round=get_(db,'TaskReviews',result.review);
    check_(round.task===t.id && round.reviewer===u.id && canReviewTask_(db,u,t),'Akses review ditolak.');
    return;
  }
  if(a==='taskSave'&&p.personal===true)outlet_(u,taskContext_(db,t).outlet);
  must_(db,u,{taskSave:p.personal===true?'task.update':'task.manage',taskUpdate:'task.update',comment:'task.comment'}[a],taskContext_(db,t));
}
function writeDispatch_(db,u,action,p,folder){
  switch(action){
    case 'wikiSave':case 'wikiDelete':return wikiWrite_(db,u,action,p);
    case 'hideExample':{
      const id=ownExampleKey_(db,u,p);
      if(!unique_(db.HiddenExamples,id))put_(db,'HiddenExamples',{id,user:u.id,room:u.roomId,example:p.example});
      return {id};
    }
    case 'profileGoal':case 'profileFile':{
      check_(has_(u,'time.self'),'Perlu penugasan karyawan.');
      if(action==='profileGoal')put_(db,'WorkPreferences',{id:u.id,goal:clean_(p.goal,400)});
      else fileWrite_(db,u,p.file,'employee',u.id,uid_(),folder);
      audit_(db,u,action,u.id);return {id:u.id};
    }
    case 'accurateApply':return accurateImport_(db,u,p,true);
    case 'budgetSave':{
      const unit=outlet_(u,p.outlet),month=required_(p.month,7),date=day_(month+'-01');
      periodOpen_(db,unit,date);const id=unit+'|'+month,old=unique_(db.MonthlyBudgets,id);
      check_(Number(p.version)===(old?.version||0),'Anggaran berubah. Buka ulang formulir.');
      put_(db,'MonthlyBudgets',{id,outlet:unit,month,amount:money_(p.amount,true),version:(old?.version||0)+1,actor:u.id,stamp:stamp_()});
      audit_(db,u,'Anggaran bulanan',id,String(p.amount));return {id};
    }
    case 'bankUnmatch':case 'bankRecord':case 'bankMatch':return bankOp_(db,u,action,p);
    case 'bookingEdit':case 'bookingCancel':return editBooking_(db,u,action,p);
    case 'otaPlan':return otaReceive_(db,u,p,true);
    case 'otaInstallment':return bookingInstallment_(db,u,p);
    case 'otaReceive':return otaReceive_(db,u,p);
    case 'otaCheckout':return otaCheckout_(db,u,p);
    case 'otaPayout':return otaPayout_(db,u,p);
    case 'agendaPayBill':return agendaPayBill_(db,u,p);
    case 'master':return masterWrite_(db,u,p);
    case 'save':return saveDraft_(db,u,p);
    case 'post':case 'submit':case 'return':{
      const d=document_(db,u,p.id);
      if(action==='post'&&d.status==='Dibukukan')return {id:d.id,journal:d.journal,version:d.version};
      return step_(db,u,p,action);
    }
    case 'reverse':{const d=document_(db,u,p.id);if (d.type.startsWith('OTA_')) return reverseOta_(db,u,d,p);return ['RB_PAY','RB_ACCRUE'].includes(d.type)?reverseClaim_(db,u,d,p):reverse_(db,u,p);}
    case 'voidDraft':{
      const d=document_(db,u,p.id);version_(d,p);periodOpen_(db,d.outlet,d.date);
      check_(['Draft','Dikembalikan','Diajukan'].includes(d.status)&&!d.journal,'Hanya dokumen belum dibukukan yang dapat dibatalkan.');
      const reason=required_(p.reason,500);put_(db,'Documents',{id:d.id,status:'Dibatalkan',reason,version:d.version+1});
      approval_(db,u,d,'Dibatalkan',reason);return {id:d.id,version:d.version};
    }
    case 'upload':return attach_(db,u,p,folder);
    case 'close':return closePeriod_(db,u,p);
    case 'party':return addParty_(db,u,p);
    case 'configure':return cmsSave_(db,u,p);
    case 'clockIn':case 'clockOut':case 'startOvertime':case 'reviewOvertime':return attOp_(db,u,action,p);
    case 'projectSave':case 'taskSave':case 'taskUpdate':case 'taskDecision':case 'comment':return taskOp_(db,u,action,p,folder);
    default:return claimOp_(db,u,action,p,folder);
  }
}
// Daftar batas peran. CMS boleh mempersempit / mengaktifkan kembali dalam daftar ini.
function policy_(){
  return {
    Viewer:{'fin.read':['outlet','all']},
    Karyawan:{'task.receive':['named'],'time.self':['own'],'task.read':['project','own'],'task.update':['own'],'claim.self':['own']},
    Kepala:{'task.review':['division'],'task.read':['division','project'],'task.manage':['division'],'task.comment':['division'],'team.view':['division']},
    HR:{'task.receive':['named'],'time.read':['all','outlet','division'],'time.review':['all','outlet','division'],'claim.read':['all','outlet','division'],'claim.review':['all','outlet','division']},
    Finance:{'task.receive':['named'],'fin.master':['all'],'fin.read':['all','outlet'],'fin.draft':['all','outlet'],'fin.post':['all','outlet'],'fin.pay':['all','outlet'],'fin.reverse':['all','outlet'],'fin.close':['all','outlet'],'claim.queue':['all','outlet'],'claim.accrue':['all','outlet'],'claim.pay':['all','outlet']},
    Owner:{'task.review':['all','division','outlet'],'cms':['all'],'fin.read':['all','outlet'],'time.read':['all','outlet','division'],'claim.read':['all','outlet','division'],'team.view':['all','division'],'task.read':['all','division','project']}
  };
}
function orgPositionSeed_(){
  return [
    ['DIR','Master / Direktur','PUSAT','','Owner'],
    ['MGR-OPS','Manager Ops','OPS','DIR','Kepala'],
    ['FIN','Finance','OPS','MGR-OPS','Finance'],
    ['HR','HR','OPS','MGR-OPS','HR'],
    ['OPS-STAFF','Staff Operasional','OPS','MGR-OPS','Karyawan'],
    ['MGR-MKT','Manager Marketing','MKT','DIR','Kepala'],
    ['MKT-DESIGN','Design Marketing','MKT','MGR-MKT','Karyawan'],
    ['MKT-ADMIN','Staff Admin','MKT','MGR-MKT','Karyawan'],
    ['MKT-STAFF-DESIGN','Staff Design','MKT','MGR-MKT','Karyawan'],
    ['MGR-ACQ','Manager Akuisisi','ACQ','DIR','Kepala'],
    ['ACQ-STAFF','Staff Akuisisi','ACQ','MGR-ACQ','Karyawan']
  ].map(([id,name,division,parent,role])=>({id,name,division,parent,role}));
}
function opsSeed_(fixture){
  const pol=policy_();
  return {
    Divisions:[{id:'PUSAT',name:'Kantor pusat'},{id:'MKT',name:'Marketing'},{id:'OPS',name:'Operasional'},{id:'ACQ',name:'Akuisisi'}],
    OrgPositions:orgPositionSeed_(),
    Roles:Object.keys(pol).map(id=>({id,name:id==='Kepala'?'Kepala Divisi':id})),
    Permissions:Object.entries(pol).flatMap(([role,actions])=>Object.entries(actions).map(([action,scopes])=>({id:role+'|'+action,role,action,scope:scopes[0],enabled:true}))),
    };
}
function identity_(db,id){
  const user=unique_(db.Users,id);check_(user && user.active===true,'SESI: Akun nonaktif. Hubungi pengelola.');
  const jobs=db.Assignments.filter(x=>x.user===id && x.active===true),rules=[],policy=policy_();
  jobs.forEach(j=>db.Permissions.filter(p=>p.role===j.role && p.enabled===true && policy[j.role]?.[p.action]?.includes(p.scope)).forEach(p=>rules.push({...j,action:p.action,scope:p.scope})));
  check_(jobs.length,'SESI: Belum ada penugasan aktif. Hubungi pengelola.');
  const emp=get_(db,'Employees',id);
  return {id,name:user.name,username:user.username,division:emp.division,roles:[...new Set(jobs.map(j=>j.role))],rules,
    outlets:db.Outlets.filter(o=>o.active===true && jobs.some(j=>j.outlet==='*'||j.outlet===o.id)).map(o=>o.id)};
}
function has_(u,a){return u.rules.some(r=>r.action===a);}
function allowed_(db,u,action,row){
  if(u.roomId && action.startsWith('task.') && row && (row.project || row.manager)){
    const project=row.project || row.id;
    if(u.roomId==='Finance' && !project.startsWith('SELF/FINANCE/'))return false;
    if(u.roomId==='Karyawan' && project.startsWith('SELF/FINANCE/'))return false;
  }
  return u.rules.some(g=>{
    if(g.action!==action)return false;
    if(g.outlet!=='*' && row.outlet && row.outlet!==g.outlet)return false;
    if(g.division!=='*' && row.division && row.division!==g.division)return false;
    if(g.scope==='own')return row.user===u.id || row.pic===u.id;
    if(g.scope==='project')return row.manager===u.id || db.ProjectMembers.some(m=>m.project===(row.project||row.id) && m.user===u.id);
    if(g.scope==='division')return !!row.division && row.division===(g.division==='*'?u.division:g.division);
    if(g.scope==='outlet')return !!row.outlet && (g.outlet!=='*'?g.outlet===row.outlet:(g.role==='Viewer' || db.Assignments.some(j=>j.user===u.id && j.active && j.outlet===row.outlet)));
    return g.scope==='all';
  });
}
function must_(db,u,a,row){check_(allowed_(db,u,a,row||{}),'Data tidak ditemukan atau akses ditolak.');}
function finScope_(db,u,action){
  check_(has_(u,action),'Akses keuangan ditolak.');
  return {...u,outlets:db.Outlets.filter(o=>o.active && allowed_(db,u,action,{outlet:o.id})).map(o=>o.id)};
}
function canFinance_(u){return u.roles.includes('Finance');}
function finance_(u){check_(canFinance_(u),'Memerlukan penugasan Finance.');}
function write_(u){finance_(u);}
function outlet_(u,id){check_(u.outlets.includes(id),'Data tidak ditemukan atau akses ditolak.');return id;}
function document_(db,u,id){const d=get_(db,'Documents',id);outlet_(u,d.outlet);return d;}
function scope_(u,id){return id?[outlet_(u,id)]:u.outlets;}
function personalDivision_(db,u,outlet){
  const jobs=db.Assignments.filter(j=>j.active&&j.user===u.id&&j.role==='Karyawan'&&j.outlet===outlet);
  check_(jobs.length,'Outlet di luar penugasan pribadi.');
  return (jobs.find(j=>j.division===u.division)||jobs[0]).division;
}
function exampleAllowed_(u,id) {
  if(!u.roomId)return false;
  const [page,variant]=id.split('.');
  if(page==='wiki')return true;
  const team=u.roomId.startsWith('div/');
  if(page==='home'){
    const homeVariant=team?'team':({Owner:'master',Finance:'finance',HR:'hr'})[u.roomId];
    return variant===homeVariant;
  }
  if(page==='claims'){
    const claimVariant=({Finance:'finance',HR:'hr'})[u.roomId];
    return variant===claimVariant && u.rules.some(r=>r.action.startsWith('claim.'));
  }
  if(page==='reviewQueue')return has_(u,'task.review')||has_(u,'task.receive');
  if(page==='tasks'){
    if(u.roomId==='Finance' || !u.rules.some(r=>r.action.startsWith('task.')))return false;
    if(variant==='project')return true;
    return variant===(team && u.roomTone==='marketing'?'marketing':undefined);
  }
  if(team)return false;
  if(page==='attendance')return ['time.self','time.read','time.review'].some(a=>has_(u,a));
  if(page==='settings')return has_(u,'cms');
  if(page==='approvals')return has_(u,'fin.post');
  if(id==='agenda.task')return has_(u,'fin.read') && has_(u,'task.update');
  return has_(u,'fin.read');
}
function menuExamples_(db,u){
  const hidden=new Set(db.HiddenExamples.filter(r=>r.user===u.id && r.room===u.roomId).map(r=>r.example));
  return db.MenuExamples.filter(r=>exampleAllowed_(u,r.id) && !hidden.has(r.id))
    .map(r=>({id:r.id,title:r.title,detail:r.detail,fields:JSON.parse(r.fields)}));
}
function ownExampleKey_(db,u,p){
  const example=get_(db,'MenuExamples',p.example);
  check_(u.roomId && u.roomId===p.room && exampleAllowed_(u,example.id),'Akses contoh ditolak.');
  return digest_([u.id,u.roomId,example.id]);
}

function bootstrap_(db,u){
  const fin=has_(u,'fin.read')?finScope_(db,u,'fin.read').outlets:[],scope=u.outlets;
  return {reviewInbox:reviewRoomAllowed_(db,u),examples:menuExamples_(db,u),canImportAccounts:canImportAccounts_(u),profile:{roleNames:Object.fromEntries(db.Roles.map(r=>[r.id,r.name])),id:u.id,username:u.username,name:u.name,division:u.division,roles:u.roles,actions:[...new Set(u.rules.filter(r=>r.action!=='fin.master'||(r.outlet==='*'&&r.division==='*')).map(r=>r.action))]},
    company:setting_(db,'company'),timezone:setting_(db,'timezone'),today:formatDate(new Date(),setting_(db,'timezone'),'yyyy-MM-dd'),
    types:TYPES,outlets:db.Outlets.filter(o=>scope.includes(o.id)).map(public_),finOutlets:fin,
    accounts:fin.length?db.Accounts.map(public_):[],wallets:fin.length?db.CashAccounts.map(w=>({...public_(w),book:walletBook_(db,w.id)})):[],
    maps:fin.length?db.CategoryMap.map(public_):[],
    expenses:db.Categories.filter(c=>expenseCat_(db,c.id)).map(c=>({id:c.id,name:c.name,account:fin.length?get_(db,'CategoryMap',c.id).account:''})),
    categories:(fin.length?db.Categories:db.Categories.filter(c=>expenseCat_(db,c.id))).map(public_),
    customers:db.Customers.filter(r=>fin.includes(r.outlet)).map(public_),suppliers:db.Suppliers.filter(r=>fin.includes(r.outlet)).map(public_)};
}
// Hak melihat tautan Wiki berlaku lintas ruang, setelah akun dan ruang aktif diverifikasi.
function wikiViewers_(row){
  return row.audience==='selected'?JSON.parse(row.readers):[];
}
function wikiVisible_(row,u){
  return !row.deletedAt && (row.author===u.id || row.audience==='all' || wikiViewers_(row).includes(u.id));
}
function wikiCanWrite_(u){
  return !!u.roomId && u.roomId!=='Viewer';
}
function wikiDirectory_(db,u){
  check_(wikiCanWrite_(u),'Ruang ini hanya dapat membaca Wiki.');
  const registered=new Set(db.WorkspaceLogins.map(r=>r.user));
  const assigned=new Set(db.Assignments.filter(r=>r.active===true).map(r=>r.user));
  const employees=new Map(db.Employees.map(r=>[r.user,r.division]));
  const divisions=new Map(db.Divisions.map(r=>[r.id,r.name]));
  return db.Users.filter(r=>r.active===true && r.id!==u.id && registered.has(r.id) && assigned.has(r.id))
    .map(r=>({id:r.id,name:r.name,division:divisions.get(employees.get(r.id))||''})).sort((a,b)=>a.name.localeCompare(b.name,'id'));
}
function wikiUrl_(value){
  const url=required_(value,2500);
  // Batasi ke jalur berkas/folder Google. Pertahankan resourcekey, tab dan fragmen dari tautan asli.
  const docs=/^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation|forms|drawings)\/(?:u\/\d+\/)?d\/(?:e\/)?[\w-]+(?:[/?#]|$)/i;
  const drive=/^https:\/\/drive\.google\.com\/(?:file\/(?:u\/\d+\/)?d\/|(?:drive\/)?(?:u\/\d+\/)?folders\/)[\w-]+(?:[/?#]|$)/i;
  const legacy=/^https:\/\/drive\.google\.com\/(?:open|folderview)\?(?:[\w-]+=[^&#]*&)*id=[\w-]+(?:[&#]|$)/i;
  check_(!/\/(?:\.|%2e){1,2}(?:\/|$)/i.test(url.split(/[?#]/)[0]) && !/[\s\\\u0000-\u001f\u007f]/.test(url) && (docs.test(url)||drive.test(url)||legacy.test(url)),'Tempel tautan berbagi Google Docs, Sheets, Slides, Forms, atau berkas/folder Drive.');
  return url;
}
function wikiList_(db,u,p){
  const q=clean_(p.search,120).toLowerCase();
  const names=new Map(db.Users.map(person=>[person.id,person.name]));
  const rows=db.WikiDocuments.filter(r=>wikiVisible_(r,u)).map(r=>({
    id:r.id,title:r.title,author:names.get(r.author)||r.author,mine:r.author===u.id,
    editable:wikiCanWrite_(u)&&r.author===u.id,version:r.version,audience:r.audience,updatedAt:r.updatedAt
  })).filter(r=>(r.title+' '+r.author).toLowerCase().includes(q))
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id));
  return financePage_(rows,p.page);
}
function wikiDetail_(db,u,id){
  const row=unique_(db.WikiDocuments,id);
  check_(row && wikiVisible_(row,u),'Dokumen tidak tersedia untuk akun ini.');
  const editable=wikiCanWrite_(u)&&row.author===u.id;
  return {id:row.id,title:row.title,url:wikiUrl_(row.url),audience:row.audience,version:row.version,editable,readers:editable?wikiViewers_(row):[]};
}
function wikiWrite_(db,u,act,p){
  check_(wikiCanWrite_(u),'Ruang ini hanya dapat membaca Wiki.');
  const old=p.id?unique_(db.WikiDocuments,p.id):null;
  if(p.id || act==='wikiDelete'){
    check_(old && !old.deletedAt && old.author===u.id,'Hanya penambah tautan yang dapat mengelolanya.');
    rev_(old,p);
  }
  const id=old?old.id:uid_(),now=stamp_(),version=old?old.version+1:1;
  if(act==='wikiDelete'){
    put_(db,'WikiDocuments',{id,title:'',url:'',audience:'selected',readers:'[]',updatedAt:now,deletedAt:now,version});
  }else{
    const title=required_(p.title,180),url=wikiUrl_(p.url);
    check_(['all','selected'].includes(p.audience),'Pilih siapa yang dapat melihat tautan.');
    let readers=[];
    if(p.audience==='selected'){
      check_(Array.isArray(p.readers) && p.readers.length>0,'Pilih minimal satu penerima.');
      const active=new Set(wikiDirectory_(db,u).map(r=>r.id));
      readers=[...new Set(p.readers)];
      check_(readers.every(id=>active.has(id)),'Pilih karyawan aktif yang terdaftar.');
    }
    put_(db,'WikiDocuments',{id,title,url,author:u.id,audience:p.audience,readers:JSON.stringify(readers),
      createdAt:old?old.createdAt:now,updatedAt:now,deletedAt:'',version});
  }
  audit_(db,u,act,id);
  return {id,version};
}

function expenseCat_(db,id){const map=unique_(db.CategoryMap,id);return map && get_(db,'Accounts',map.account).group==='BEBAN';}
function cmsView_(db,u){
  must_(db,u,'cms');return {positions:db.OrgPositions.map(public_),staffPositions:db.Users.map(user=>{
    const position=orgPosition_(db,user.id);
    return {user:user.id,position:position?.id||''};
  }),workStart:unique_(db.Settings,'shiftStart')?.value||'',workEnd:unique_(db.Settings,'shiftEnd')?.value||'',users:db.Users.map(r=>({...public_(r),email:db.WorkspaceLogins.find(l=>l.user===r.id)?.id||''})),employees:db.Employees.map(public_),assignments:db.Assignments.map(public_),
    roles:db.Roles.map(public_),permissions:db.Permissions.filter(p=>policy_()[p.role]?.[p.action]).map(public_),divisions:db.Divisions.map(public_),outlets:db.Outlets.map(public_),policy:policy_()};
}
function cmsSave_(db,u,p){
  must_(db,u,'cms');let table,row;
  if(p.kind==='correctEmail'){
    check_(u.roomId==='Owner' && u.id!==p.user,'Perubahan email ini memerlukan Master lain.');
    const employee=get_(db,'Users',p.user);
    const old=db.WorkspaceLogins.find(link=>link.user===employee.id);
    check_(old && old.id===p.previous,'Email sudah berubah. Muat ulang Pengaturan.');
    const email=validateEmail(p.email);
    check_(email!==old.id,'Alamat baru masih sama.');
    check_(!unique_(db.WorkspaceLogins,email) && !db.Users.some(x=>x.id!==employee.id && x.username===email),'Alamat email sudah terdaftar.');
    db.removedLogin=old;
    db.WorkspaceLogins.splice(db.WorkspaceLogins.indexOf(old),1);
    put_(db,'WorkspaceLogins',{id:email,user:employee.id});
    put_(db,'Users',{...employee,username:employee.username===old.id?email:employee.username,
      authVersion:Number(employee.authVersion)+1});
    audit_(db,u,'Ubah email karyawan',employee.id,JSON.stringify({before:old.id,after:email}));
    return {id:employee.id};
  }
  if(p.kind==='employee' || p.kind==='linkEmail'){
    const email=validateEmail(p.email);
    check_(!unique_(db.WorkspaceLogins,email),'Alamat email sudah terdaftar.');
    let id;
    if(p.kind==='employee') id=createWorkspaceUser_(db,email,p);
    else {
      const staff=get_(db,'Users',p.user);
      check_(!db.WorkspaceLogins.some(l=>l.user===staff.id),'Profil sudah terhubung.');
      put_(db,'WorkspaceLogins',{id:email,user:staff.id});id=staff.id;
    }
    audit_(db,u,'Daftar akun karyawan',id,email);return {id};
  }
  if(p.kind==='company'||p.kind==='schedule'){
    const schedule=()=>({workStart:unique_(db.Settings,'shiftStart')?.value||'',workEnd:unique_(db.Settings,'shiftEnd')?.value||''});
    const before={name:setting_(db,'company'),timezone:setting_(db,'timezone'),...schedule()};
    const start=p.workStart===undefined?before.workStart:p.workStart,end=p.workEnd===undefined?before.workEnd:p.workEnd;
    const valid=v=>typeof v==='string' && (v===''||/^([01]\d|2[0-3]):[0-5]\d$/.test(v));
    check_(valid(start)&&valid(end),'Pakai format jam 00.00 sampai 23.59.');
    check_(!end || start!==end,'Jam masuk dan pulang harus berbeda.');
    if(p.kind==='schedule'){
      check_(p.workStart!==undefined && p.workEnd!==undefined,'Isi pengaturan jam kerja.');
      if(p.previous)check_(p.previous.workStart===before.workStart && p.previous.workEnd===before.workEnd,'Jadwal sudah berubah. Buka kembali pengaturan.');
    }
    if(p.workStart!==undefined)put_(db,'Settings',{id:'shiftStart',value:start});
    if(p.workEnd!==undefined)put_(db,'Settings',{id:'shiftEnd',value:end});
    if(p.kind==='company'){
      put_(db,'Settings',{id:'company',value:required_(p.name,120)});
      put_(db,'Settings',{id:'timezone',value:timezone_(p.timezone)});
    }
    const after={name:setting_(db,'company'),timezone:setting_(db,'timezone'),...schedule()};
    audit_(db,u,'CMS',p.kind,JSON.stringify({before,after}));return {ok:true};
  }
  if(['outlet','division','role'].includes(p.kind)){
    table={outlet:'Outlets',division:'Divisions',role:'Roles'}[p.kind];
    const id=p.id?get_(db,table,p.id).id:uid_();
    check_(p.kind!=='role'||p.id,'Gunakan salah satu peran bisnis.');
    row={id,name:required_(p.name,100)};if(table==='Outlets')row.active=true;
    check_(!db[table].some(x=>x.id!==id&&x.name.toLowerCase()===row.name.toLowerCase()),'Nama sudah terpakai.');
  }else if(p.kind==='profile'){
    const usr=get_(db,'Users',p.user);check_(usr.id!==u.id || (p.active===true && p.division===get_(db,'Employees',u.id).division),'Akun sendiri wajib aktif dan tetap pada divisinya.');get_(db,'Divisions',p.division);
    check_(typeof p.active==='boolean','Status tidak valid.');
    const prev=get_(db,'Employees',p.user).division;
    put_(db,'Employees',{id:p.user,division:p.division});audit_(db,u,'CMS divisi karyawan',p.user,JSON.stringify({before:prev,after:p.division}));
    table='Users';row={...usr,name:required_(p.name,100),active:p.active,authVersion:usr.authVersion+(usr.active&&!p.active?1:0)};
    if(p.position!==undefined){
      const position=p.position?get_(db,'OrgPositions',p.position):null;
      if(position)check_(db.Assignments.some(j=>j.active && j.user===usr.id && j.role===position.role &&
        (j.role!=='Kepala'||j.division===position.division||(j.division==='*'&&p.division===position.division))),
        'Tambahkan peran dan divisi yang sesuai melalui Penugasan sebelum memilih jabatan ini.');
      put_(db,'StaffPositions',{id:usr.id,position:position?.id||''});
      audit_(db,u,'Jabatan organisasi',usr.id,position?.name||'');
    }
  }else if(p.kind==='assignment'){
    const usr=get_(db,'Users',p.user),old=p.id?get_(db,'Assignments',p.id):null;
    check_(usr.id!==u.id && (!old||old.user===usr.id),'Penugasan sendiri dilindungi.');
    get_(db,'Roles',p.role);if(p.outlet!=='*')get_(db,'Outlets',p.outlet);if(p.division!=='*')get_(db,'Divisions',p.division);
    check_(p.role!=='Karyawan'||(p.outlet!=='*' && p.division!=='*'),'Penugasan pribadi membutuhkan outlet dan divisi.');
    check_(p.role!=='Kepala'||p.division!=='*','Kepala membutuhkan divisi tertentu.');
    check_(typeof p.active==='boolean','Status tidak valid.');
    table='Assignments';row={id:old?old.id:uid_(),user:usr.id,role:p.role,outlet:p.outlet,division:p.division,active:p.active};
  }else if(p.kind==='permission'){
    const old=get_(db,'Permissions',p.id);check_(policy_()[old.role][old.action].includes(p.scope) && typeof p.enabled==='boolean','Di luar batas peran.');
    check_(old.action!=='cms','Izin pengelola terakhir dilindungi.');
    if(u.roles.includes(old.role))check_((!p.enabled||old.enabled) && p.scope===old.scope,'Perlu pengelola lain untuk memperluas izin sendiri.');
    table='Permissions';row={...old,enabled:p.enabled,scope:p.scope};
  }else throw new Error('Jenis konfigurasi tidak valid.');
  const old=unique_(db[table],row.id),before=old?public_(old):null;
  const saved=put_(db,table,row);
  check_(db.Assignments.some(a=>a.active && a.role==='Owner' && unique_(db.Users,a.user)?.active),'Owner pengelola terakhir wajib aktif.');
  audit_(db,u,'CMS '+p.kind,row.id,JSON.stringify({before,after:public_(saved)}));return {id:row.id};
}
function addParty_(db,u,p){
  finance_(u);const outlet=outlet_(u,p.outlet),table=p.kind==='Customer'?'Customers':p.kind==='Supplier'?'Suppliers':'';
  check_(table,'Jenis mitra tidak valid.');const name=required_(p.name,100),old=db[table].find(r=>r.outlet===outlet&&r.name===name);
  if(old)return {id:old.id};const id=uid_();put_(db,table,{id,outlet,name});audit_(db,u,'Mitra',id,name);return {id};
}

function createWorkspaceUser_(db,email,p){
  const position=p.position?get_(db,'OrgPositions',p.position):null;
  if(position)p={...p,role:position.role,division:position.division,companyWide:position.role==='Owner'||p.companyWide===true};
  const name=required_(p.name,100),role=get_(db,'Roles',p.role).id;
  const division=get_(db,'Divisions',p.division).id,unit=get_(db,'Outlets',p.outlet);
  check_(unit.active && !db.Users.some(r=>r.username===email) && !unique_(db.WorkspaceLogins,email),'Unit nonaktif atau akun sudah terdaftar.');
  const id=uid_();
  put_(db,'Users',{id,username:email,name,active:true,authVersion:1});
  put_(db,'WorkspaceLogins',{id:email,user:id});
  if(position)put_(db,'StaffPositions',{id,position:position.id});
  put_(db,'Employees',{id,user:id,division});
  if(role!=='Viewer')put_(db,'Assignments',{id:uid_(),user:id,role:'Karyawan',outlet:unit.id,division,active:true});
  if(role!=='Karyawan')put_(db,'Assignments',{id:uid_(),user:id,role,division:role==='Kepala'?division:'*',
    outlet:p.companyWide===true && role!=='Kepala'? '*':unit.id,active:true});
  return id;
}


function masterWrite_(db,u,p){
  finance_(u);check_(u.rules.some(g=>g.action==='fin.master'&&g.outlet==='*'&&g.division==='*'),'Master perusahaan memerlukan Finance lintas outlet.');
  if(p.editKey){
    const table={account:'Accounts',wallet:'CashAccounts',category:'Categories'}[p.kind];
    check_(table,'Jenis master tidak valid.');const old=get_(db,table,p.editKey),name=required_(p.name,120);
    const previousMap=table==='Categories'?get_(db,'CategoryMap',old.id).account:'';
    check_(p.previous===old.name && (table!=='Categories'||p.previousAccount===previousMap),'Master berubah. Buka kembali detail terbaru.');
    check_(!db[table].some(r=>r.id!==old.id&&r.name.toLowerCase()===name.toLowerCase()),'Nama sudah terpakai.');
    if(table==='Categories'){
      const a=get_(db,'Accounts',p.account);check_(a.active&&!['A1104','A2101','A2102','A2181','A2182'].includes(a.id)&&!db.CashAccounts.some(w=>w.account===a.id),'Pemetaan kategori tidak valid.');
      put_(db,'CategoryMap',{id:old.id,account:a.id});
    }
    const oldName=old.name;put_(db,table,{id:old.id,name});audit_(db,u,'Ubah master '+table,old.id,JSON.stringify({old:oldName,name,previousMap,account:p.account||''}));return {id:old.id};
  }
  const name=required_(p.name,120),id=uid_();let table,row;
  if(p.kind==='account'){
    const code=required_(p.code,16),group=p.group;
    check_(/^[0-9][0-9.-]{1,15}$/.test(code)&&!db.Accounts.some(a=>a.code===code),'Kode akun sudah terpakai atau tidak valid.');
    check_(['ASET','KEWAJIBAN','EKUITAS','PENDAPATAN','HPP','BEBAN'].includes(group),'Kelompok tidak valid.');
    table='Accounts';row={id,code,name,group,normal:['ASET','HPP','BEBAN'].includes(group)?'D':'K',active:true};
  }else if(p.kind==='wallet'){
    const a=get_(db,'Accounts',p.account);
    check_(a.active&&a.group==='ASET'&&!['A1103','A1104','A1105','A1201'].includes(a.id)&&!db.CashAccounts.some(w=>w.account===a.id)&&!db.CategoryMap.some(m=>m.account===a.id)&&['KAS','BANK'].includes(p.walletKind),'Pilih akun aset khusus kas/bank yang belum dipetakan.');
    check_(!p.book || ['OTA','OPS'].includes(p.book),'Kelompok rekening tidak valid.');
    if(p.book==='OTA'){check_(p.walletKind==='BANK','Pilih bank untuk OTA.');put_(db,'WalletBooks',{id,book:'OTA'});}
    table='CashAccounts';row={id,name,account:a.id,kind:p.walletKind};
  }else if(p.kind==='category'){
    const a=get_(db,'Accounts',p.account),kind=p.direction;
    check_(a.active && ['IN','OUT'].includes(kind) && !['A1104','A2101','A2102','A2181','A2182'].includes(a.id) && !db.CashAccounts.some(w=>w.account===a.id),'Akun kategori tidak valid.');
    table='Categories';row={id,name,kind};put_(db,'CategoryMap',{id,category:id,account:a.id});
  }else throw new Error('Jenis master tidak valid.');
  check_(!db[table].some(r=>r.name.toLowerCase()===name.toLowerCase()),'Nama master sudah terpakai.');
  put_(db,table,row);audit_(db,u,'Tambah master '+table,id,name);return {id};
}


function editable_(u,d) {
  write_(u);
  check_(['Draft','Dikembalikan'].includes(d.status),'Dokumen tidak dapat diedit pada status ini.');
  check_(canFinance_(u) || d.creator===u.id,'Hanya pembuat draft atau Finance yang dapat mengedit.');
}
function version_(d,p){check_(Number.isInteger(p.version) && d.version===p.version,'Versi berubah. Buka kembali detail dokumen.');}
function approval_(db,u,d,action,reason){
  put_(db,'Approvals',{id:uid_(),doc:d.id,action,actor:u.id,reason:reason||'',stamp:stamp_()});
  audit_(db,u,action,d.id,reason);
}
function saveDraft_(db,u,p) {
  write_(u);const old=p.id?document_(db,u,p.id):null;
  if(old){editable_(u,old);version_(old,p);periodOpen_(db,old.outlet,old.date);}
  const type=p.type,outlet=outlet_(u,p.outlet);
  check_(Object.keys(TYPES).includes(type) && !type.startsWith('OTA_') && !['REV','RB_ACCRUE','RB_PAY'].includes(type),'Tipe tidak valid.');
  check_(!old || (old.outlet===outlet && old.type===type),'Outlet dan jenis dokumen bersifat tetap.');
  if(['MANUAL','OPEN','OPEN_AR','OPEN_AP'].includes(type))finance_(u);
  const date=day_(p.date);periodOpen_(db,outlet,date);
  check_(Array.isArray(p.lines) && p.lines.length>=1 && p.lines.length<=80,'Dokumen memerlukan 1–80 baris.');
  const revision=uid_();
  const d={id:old?old.id:uid_(),number:old?old.number:number_(db,'DK',date),type,outlet,date,
    due:clean_(p.due,10),party:clean_(p.party,100),wallet:clean_(p.wallet,80),target:clean_(p.target,80),
    memo:clean_(p.memo,500),source:clean_(p.source,140),status:'Draft',version:old?old.version+1:1,
    revision,creator:old?old.creator:u.id,journal:'',reason:old?old.reason:'',reversedBy:'',reverseOf:''};
  if(!invoiceSide_(type) && !['RECEIVE','PAY','CASH_SALE'].includes(type))d.party='';
  if(type==='CASH_SALE' && d.party)check_(get_(db,'Customers',d.party).outlet===outlet,'Mitra salah outlet.');
  const lines=p.lines.map((l,i)=>({id:uid_(),doc:d.id,revision,seq:i+1,label:clean_(l.label,180),category:clean_(l.category,80),
    account:clean_(l.account,80),bill:clean_(l.bill,80),amount:money_(l.amount===undefined?0:l.amount,true),
    debit:money_(l.debit===undefined?0:l.debit,true),credit:money_(l.credit===undefined?0:l.credit,true)}));
  d.total=postings_(db,d,lines).total;sourceUnique_(db,d);
  put_(db,'Documents',d);lines.forEach(l=>put_(db,'DocLines',l));
  audit_(db,u,'Simpan draft',d.id,'v'+d.version);return {id:d.id,version:d.version};
}
function step_(db,u,p,action){
  const d=document_(db,u,p.id);
  if(action==='submit'){editable_(u,d);if(['MANUAL','OPEN','OPEN_AR','OPEN_AP'].includes(d.type))finance_(u);}else finance_(u);
  version_(d,p);periodOpen_(db,d.outlet,d.date);
  if(action!=='submit')check_(d.status==='Diajukan','Dokumen harus berstatus Diajukan.');
  let status='Diajukan',journal='',reason='';
  if(action==='return'){status='Dikembalikan';reason=required_(p.reason,500);}
  else {
    const plan=postings_(db,d,activeLines_(db,d));sourceUnique_(db,d);
    if(action==='post'){
      check_(!db.Journals.some(j=>j.doc===d.id),'Dokumen sudah memiliki jurnal.');
      status='Dibukukan';journal=recordJournal_(db,u,d,plan);
    }
  }
  put_(db,'Documents',{id:d.id,status,journal,reason,version:d.version+1});
  approval_(db,u,d,status,reason);return {id:d.id,version:d.version,journal};
}
function reverse_(db,u,p){
  finance_(u); const orig=document_(db,u,p.id);version_(orig,p);
  check_(orig.status==='Dibukukan' && !orig.reversedBy && !orig.reverseOf,'Dokumen tidak dapat dibalik.');
  const date=day_(p.date),reason=required_(p.reason,500);
  check_(date>=orig.date,'Tanggal pembalikan mendahului dokumen.');periodOpen_(db,orig.outlet,date);
  const linked=db.Allocations.filter(a=>a.bill===orig.id);
  check_(sum_(linked.map(a=>a.amount))===0 && linked.every(a=>a.date<=date),'Balik pembayaran terkait lebih dahulu, urut tanggal.');
  const applied=db.Allocations.filter(a=>a.payment===orig.id);
  check_(applied.every(a=>db.Allocations.filter(b=>b.bill===a.bill).every(b=>b.date<=date)),'Tanggal mendahului alokasi terakhir.');
  const lines=journalRows_(db,orig.journal).map(l=>({account:l.account,label:l.label,debit:l.credit,credit:l.debit}));
  const d={id:uid_(),number:number_(db,'BL',date),type:'REV',outlet:orig.outlet,date,party:orig.party,
    memo:'Pembalikan '+orig.number+' · '+reason,status:'Dibukukan',version:1,revision:uid_(),creator:u.id,
    reverseOf:orig.id,total:orig.total,reason};
  const allocations=applied.map(a=>({bill:a.bill,amount:-a.amount}));
  d.journal=recordJournal_(db,u,d,{lines,allocations});
  put_(db,'Documents',d);put_(db,'Documents',{id:orig.id,reversedBy:d.id,version:orig.version+1});
  approval_(db,u,d,'Pembalikan',reason);audit_(db,u,'Dibalik oleh',orig.id,d.id);return {id:d.id,journal:d.journal};
}
function detail_(db,u,id){
  const d=document_(db,u,id),j=d.journal?get_(db,'Journals',d.journal):null;
  const source=d.reverseOf?document_(db,u,d.reverseOf):d;
  const booking=source.type==='OTA_PAY'?get_(db,'OtaShares',source.source).booking:
    ['OTA_IN','OTA_CLOSE'].includes(source.type)?source.source:'';
  return {doc:public_(d),booking,lines:activeLines_(db,d).map(public_),journal:j?public_(j):null,
    entries:j?journalRows_(db,j.id).map(public_):[],attachments:db.Attachments.filter(a=>a.doc===id).map(public_),
    history:db.Approvals.filter(a=>a.doc===id).map(public_),
    allocations:db.Allocations.filter(a=>a.payment===id || a.bill===id).map(a=>({...public_(a),billNumber:get_(db,'Documents',a.bill).number,paymentNumber:get_(db,'Documents',a.payment).number}))};
}
function attach_(db,u,p,folder){
  const d=document_(db,u,p.id);editable_(u,d);version_(d,p);periodOpen_(db,d.outlet,d.date);
  check_(db.Attachments.filter(a=>a.doc===d.id).length<5,'Maksimal 5 lampiran per dokumen.');
  check_(typeof p.data==='string' && p.data.length<=2796204 && /^[A-Za-z0-9+/]+={0,2}$/.test(p.data),'Bukti harus berukuran maksimal 2 MiB.');
  const bytes=decodeBytes(p.data);check_(bytes.length>8 && bytes.length<=2097152,'Ukuran berkas tidak valid.');
  const b=bytes.slice(0,8).map(n=>n&255);
  const marks={'image/jpeg':[255,216,255],'image/png':[137,80,78,71,13,10,26,10],'application/pdf':[37,80,68,70,45]};
  check_(Object.hasOwnProperty.call(marks,p.mime) && marks[p.mime].every((v,i)=>v===b[i]),'Format dan isi bukti harus JPEG, PNG, atau PDF.');
  const name=required_(p.name,160),id=uid_();
  db.files.set(id,p.data);
  put_(db,'Attachments',{id,doc:d.id,file:id,name,mime:p.mime,bytes:bytes.length,author:u.id,stamp:stamp_()});
  put_(db,'Documents',{id:d.id,version:d.version+1});
  audit_(db,u,'Unggah bukti',d.id,id);return {id:d.id,attachment:id,version:d.version};
}
function evidence_(db,u,id){
  const a=get_(db,'Attachments',id);document_(db,u,a.doc);
  return {name:a.name,mime:a.mime,data:null, fileKey:a.file};
}


function invoiceSide_(type){
  if(['INVOICE','OPEN_AR'].includes(type))return 'AR';
  if(['BILL','OPEN_AP'].includes(type))return 'AP';
  return '';
}
function postings_(db,d,lines) {
  const out=[], allocations=[], type=d.type;
  const wallet=(id)=>{const w=get_(db,'CashAccounts',id);check_(d.type==='TRANSFER'||walletBook_(db,id)==='OPS','Pilih rekening operasional.');return w;};
  const bank=()=>{const w=wallet(d.wallet);check_(w.kind!=='QRIS','Gunakan rekening kas atau bank.');return w.account;};
  const add=(account,debit,credit,label)=>{
    const a=get_(db,'Accounts',account);
    check_(a.active===true,'Akun nonaktif.');
    money_(debit,true);money_(credit,true);check_((debit>0)!==(credit>0),'Pilih tepat satu sisi debit/kredit.');
    out.push({account,label:label||d.memo||TYPES[type],debit,credit});
  };
  const pos=(acc,v,dr,label)=>{money_(v,false);add(acc,dr?v:0,dr?0:v,label);};
  const party=(table)=>{check_(get_(db,table,d.party).outlet===d.outlet,'Mitra salah outlet.');};
  const side=invoiceSide_(type);
  if(side || ['RECEIVE','PAY'].includes(type)) party(side==='AR'||type==='RECEIVE'?'Customers':'Suppliers');
  if(d.due) check_(day_(d.due)>=d.date,'Jatuh tempo mendahului tanggal dokumen.');
  if(side)check_(d.due,'Jatuh tempo wajib diisi.');
  const total=()=>money_(sum_(lines.map(l=>money_(l.amount,false))),false);
  if(['MANUAL','OPEN'].includes(type)){
    lines.forEach(l=>{
      check_(!['A1104','A2101','A2102','A2181','A2182'].includes(l.account),'Gunakan dokumen per tagihan untuk akun kontrol piutang/utang.');
      if(type==='OPEN')check_(['ASET','KEWAJIBAN','EKUITAS'].includes(get_(db,'Accounts',l.account).group),'Saldo awal umum hanya untuk akun neraca.');
      add(l.account,l.debit,l.credit,l.label);
    });
  }else if(['IN','OUT','CASH_SALE','INVOICE','CASH_BUY','BILL'].includes(type)){
    const sale=['IN','CASH_SALE','INVOICE'].includes(type);
    lines.forEach(l=>{
      let account='A4101';
      if(!['CASH_SALE','INVOICE'].includes(type)){
        const cat=get_(db,'Categories',l.category);
        check_(cat.kind===(sale?'IN':'OUT'),'Kategori tidak sesuai transaksi.');
        account=get_(db,'CategoryMap',cat.id).account;
      }
      check_(!['A1104','A2101','A2102','A2181','A2182'].includes(account) && !db.CashAccounts.some(w=>w.account===account),'Pemetaan kategori tidak valid.');
      pos(account,l.amount,!sale,l.label);
    });
    pos(type==='INVOICE'?'A1104':type==='BILL'?'A2101':bank(),total(),sale);
  }else if(type==='OPEN_AR'||type==='OPEN_AP'){
    pos(side==='AR'?'A1104':'A2101',total(),side==='AR');pos('A3101',total(),side==='AP');
  }else if(type==='TRANSFER'){
    const target=wallet(d.target);
    check_(target.kind!=='QRIS' && target.account!==bank(),'Pilih dua rekening kas/bank berbeda.');
    pos(target.account,total(),true);pos(bank(),total(),false);
  }else if(type==='POS'){
    check_(d.source,'Referensi batch/laporan POS wajib diisi.');
    lines.forEach(l=>pos(wallet(l.account).account,l.amount,true,l.label));
    pos('A4101',total(),false);
  }else if(type==='QRIS'){
    check_(wallet(d.wallet).kind==='BANK','Pilih rekening bank tujuan pencairan.');
    check_(lines.length===1,'Pencairan memerlukan satu baris bruto dan biaya.');
    const gross=total(),fee=money_(lines[0].debit,true);
    check_(fee<gross,'Biaya harus lebih kecil dari bruto.');
    pos(bank(),gross-fee,true);if(fee)pos('A6103',fee,true);pos('A1103',gross,false);
  }else if(type==='RECEIVE'||type==='PAY'){
    const seen=new Set(),receipt=type==='RECEIVE';
    lines.forEach(l=>{
      const bill=get_(db,'Documents',l.bill);
      check_(bill.outlet===d.outlet && bill.party===d.party && invoiceSide_(bill.type)===(receipt?'AR':'AP') && bill.status==='Dibukukan' && !bill.reversedBy,'Tagihan tidak tersedia.');
      check_(!seen.has(l.bill),'Tagihan berulang pada pembayaran.');seen.add(l.bill);
      const history=db.Allocations.filter(a=>a.bill===bill.id);
      check_(bill.date<=d.date && history.every(a=>a.date<=d.date),'Tanggal mendahului tagihan atau alokasi terakhir.');
      check_(money_(l.amount,false)<=bill.total-sum_(history.map(a=>a.amount)),'Pembayaran melampaui sisa tagihan.');
      allocations.push({bill:l.bill,amount:l.amount});
    });
    pos(bank(),total(),receipt);pos(receipt?'A1104':'A2101',total(),!receipt);
  }else throw new Error('Jenis dokumen tidak didukung.');
  const debit=sum_(out.map(r=>r.debit)),credit=sum_(out.map(r=>r.credit));
  check_(debit>0 && debit===credit,'Jurnal belum seimbang. Total debit dan kredit harus sama.');
  return {lines:out,allocations,total:money_(debit,false)};
}
function periodOpen_(db,outlet,date){
  const month=day_(date).slice(0,7);
  check_(!db.Periods.some(p=>p.outlet===outlet && month<=p.month),'Periode outlet ini sudah dikunci.');
}
function sourceUnique_(db,d){
  if(d.type==='POS'){
    const norm=v=>v.trim().normalize('NFKC').toLowerCase();
    check_(!db.Documents.some(r=>r.id!==d.id && r.status!=='Dibatalkan' && r.outlet===d.outlet && r.type==='POS' && norm(r.source)===norm(d.source)),
      'Referensi sumber POS sudah tercatat di outlet ini.');
  }
}
function activeLines_(db,d){return db.DocLines.filter(l=>l.doc===d.id && l.revision===d.revision).sort((a,b)=>a.seq-b.seq);}
function journalRows_(db,j){return db.JournalLines.filter(l=>l.journal===j).sort((a,b)=>a.seq-b.seq);}
function recordJournal_(db,u,d,plan){
  const id=uid_(),number=number_(db,'JU',d.date);
  put_(db,'Journals',{id,number,doc:d.id,outlet:d.outlet,date:d.date,memo:d.memo||TYPES[d.type],author:u.id,stamp:stamp_()});
  plan.lines.forEach((l,i)=>put_(db,'JournalLines',{...l,id:uid_(),journal:id,seq:i+1}));
  plan.allocations.forEach(a=>put_(db,'Allocations',{...a,id:uid_(),payment:d.id,date:d.date,journal:id}));
  return id;
}


function columns_(spec) {return spec.map(s=>{const [key,label,format]=s.split('|');return {key,label,format:format||'text'};});}
function between_(db,u,f){
  const from=day_(f.from),to=day_(f.to),outlets=scope_(u,f.outlet);
  check_(from<=to,'Tanggal awal melewati tanggal akhir.');return {from,to,outlets};
}
function rawLedger_(db,period){
  const journals=new Map(db.Journals.filter(j=>period.outlets.includes(j.outlet) && j.date<=period.to).map(j=>[j.id,j]));
  const accounts=new Map(db.Accounts.map(a=>[a.id,a])),docs=new Map(db.Documents.map(d=>[d.id,d]));
  return db.JournalLines.filter(l=>journals.has(l.journal)).map(l=>{
    const j=journals.get(l.journal),d=docs.get(j.doc),a=accounts.get(l.account);
    return {id:l.id,doc:d.id,number:d.number,journal:j.number,date:j.date,outlet:j.outlet,account:a.id,code:a.code,name:a.name,
      group:a.group,normal:a.normal,label:l.label||j.memo,memo:j.memo,debit:l.debit,credit:l.credit,seq:l.seq};
  }).sort((a,b)=>a.date.localeCompare(b.date)||a.journal.localeCompare(b.journal)||a.seq-b.seq);
}
function trial_(db,period,ledger){
  const index=new Map(db.Accounts.map(a=>[a.id,{account:a.id,code:a.code,name:a.name,group:a.group,start:0,debit:0,credit:0}]));
  ledger.forEach(l=>{
    const r=index.get(l.account);
    if(l.date<period.from)r.start=sum_([r.start,l.debit,-l.credit]);
    else {r.debit=sum_([r.debit,l.debit]);r.credit=sum_([r.credit,l.credit]);}
  });
  return Array.from(index.values()).sort((a,b)=>a.code.localeCompare(b.code)).map(r=>{
    const end=sum_([r.start,r.debit,-r.credit]);
    return {...r,end,sd:Math.max(0,r.start),sc:Math.max(0,-r.start),ed:Math.max(0,end),ec:Math.max(0,-end)};
  });
}
function aging_(db,period,side){
  const asof=period.to, parties=side==='AR'?db.Customers:db.Suppliers;
  const allocations=new Map(),revDates=new Map(db.Documents.filter(d=>d.type==='REV').map(r=>[r.reverseOf,r.date]));
  db.Allocations.filter(a=>a.date<=asof).forEach(a=>allocations.set(a.bill,sum_([allocations.get(a.bill)||0,a.amount])));
  return db.Documents.filter(d=>d.status==='Dibukukan' && invoiceSide_(d.type)===side && period.outlets.includes(d.outlet) && d.date<=asof &&
    (!revDates.has(d.id)||revDates.get(d.id)>asof)).map(d=>{
    const paid=allocations.get(d.id)||0,over=Math.round((Date.parse(asof)-Date.parse(d.due))/86400000);
    return {doc:d.id,number:d.number,outlet:d.outlet,party:unique_(parties,d.party).name,partyId:d.party,date:d.date,due:d.due,
      gross:d.total,paid,balance:d.total-paid,days:Math.max(0,over),bucket:over<=0?'Belum lewat tempo':over<=30?'1–30 hari':over<=60?'31–60 hari':over<=90?'61–90 hari':'>90 hari'};
  }).filter(r=>r.balance!==0).sort((a,b)=>a.due.localeCompare(b.due)||a.number.localeCompare(b.number));
}
function groupSum_(trial,groups,key){return sum_(trial.filter(r=>groups.includes(r.group)).map(r=>r[key]));}
function subtotal_(rows,keys){return Object.fromEntries(keys.map(k=>[k,sum_(rows.map(r=>r[k]))]));}
function report_(db,u,f){
  const p=between_(db,u,f),ledger=rawLedger_(db,p),trial=trial_(db,p,ledger);
  let spec=[],rows=[],footer={},summary=[];
  const mutations=ledger.filter(l=>l.date>=p.from);
  const base=['date|Tanggal','journal|No. jurnal','outlet|Outlet|outlet','number|Dokumen','label|Uraian'];
  if(['operatingCash','bookingCash'].includes(f.report)){
    spec=[...base,'code|Akun','name|Rekening','debit|Masuk|idr','credit|Keluar|idr'];
    const wallets=new Set(db.CashAccounts.map(w=>w.account)),docs=new Map(db.Documents.map(d=>[d.id,d]));
    rows=mutations.filter(l=>{
      const d=docs.get(l.doc),source=d.reverseOf?docs.get(d.reverseOf):d;
      return wallets.has(l.account) && source.type!=='TRANSFER' && (source.type.startsWith('OTA_') === (f.report==='bookingCash'));
    });
    footer=subtotal_(rows,['debit','credit']);
    if(f.report==='bookingCash'){
      const fees=mutations.filter(l=>l.account==='A4171' && (docs.get(l.doc).type==='OTA_CLOSE' ||
        (docs.get(l.doc).reverseOf && docs.get(docs.get(l.doc).reverseOf).type==='OTA_CLOSE')));
      summary=[['Dana masuk',footer.debit],['Dana keluar',footer.credit],['Komisi periode ini',sum_(fees.map(l=>l.credit-l.debit))]];
    }
  }else if(f.report==='accounts'){
    spec=['code|Kode','name|Nama akun','group|Kelompok','normal|Saldo normal','status|Status'];
    const imported=new Map(db.Settings.filter(s=>s.id.startsWith('accurate.account.')).map(s=>[s.id.slice('accurate.account.'.length),JSON.parse(s.value)]));
    if(imported.size)spec.push('sourceType|Tipe Accurate','parentCode|Kode induk');
    rows=db.Accounts.map(a=>{
      const source=imported.get(a.id);
      return {...public_(a),account:a.id,sourceType:source?.type||'',parentCode:source?.parent||'',
        status:source?.header?'Induk':a.active?'Aktif':'Nonaktif'};
    }).sort((a,b)=>String(a.code).localeCompare(String(b.code)));
  }else if(f.report==='journal'||f.report==='cash'){
    spec=[...base,'code|Akun','name|Nama akun','debit|Debit|idr','credit|Kredit|idr'];
    const cash=new Set(db.CashAccounts.map(w=>w.account));
    rows=mutations.filter(l=>(!f.account||l.account===f.account) && (f.report!=='cash'||cash.has(l.account)));
    footer=subtotal_(rows,['debit','credit']);
  }else if(f.report==='ledger'){
    const a=get_(db,'Accounts',f.account),r=trial.find(t=>t.account===a.id),sign=a.normal==='D'?1:-1;
    let running=r.start*sign;
    spec=[...base,'debit|Debit|idr','credit|Kredit|idr','running|Saldo berjalan|idr'];
    rows=mutations.filter(l=>l.account===a.id).map(l=>{
      running=sum_([running,sign*l.debit,-sign*l.credit]);return {...l,running};
    });
    summary=[['Saldo awal ('+a.normal+')',r.start*sign],['Saldo akhir ('+a.normal+')',running]];
    footer=subtotal_(rows,['debit','credit']);
  }else if(f.report==='trial'){
    spec=['code|Kode','name|Nama akun','sd|Awal D|idr','sc|Awal K|idr','debit|Mutasi D|idr','credit|Mutasi K|idr','ed|Akhir D|idr','ec|Akhir K|idr'];
    rows=trial;footer=subtotal_(rows,['sd','sc','debit','credit','ed','ec']);
  }else if(f.report==='profit'){
    spec=['group|Kelompok','code|Kode','name|Akun','value|Periode ini|idr'];
    rows=trial.filter(r=>['PENDAPATAN','HPP','BEBAN'].includes(r.group)).map(r=>({...r,value:(r.debit-r.credit)*(r.group==='PENDAPATAN'?-1:1)}));
    const group=g=>sum_(rows.filter(r=>r.group===g).map(r=>r.value));
    summary=[['Pendapatan',group('PENDAPATAN')],['HPP',group('HPP')],['Beban',group('BEBAN')],['Laba / rugi',group('PENDAPATAN')-group('HPP')-group('BEBAN')]];
  }else if(f.report==='balance'){
    spec=['group|Kelompok','code|Kode','name|Akun','value|Saldo posisi|idr'];
    rows=trial.filter(r=>['ASET','KEWAJIBAN','EKUITAS'].includes(r.group)).map(r=>({...r,value:r.end*(r.group==='ASET'?1:-1)}));
    const result=-groupSum_(trial,['PENDAPATAN','HPP','BEBAN'],'end');
    rows.push({group:'EKUITAS',name:'Hasil usaha kumulatif belum dipindahbukukan',value:result});
    const assets=groupSum_(trial,['ASET'],'end'),liab=-groupSum_(trial,['KEWAJIBAN'],'end'),equity=-groupSum_(trial,['EKUITAS'],'end')+result;
    summary=[['Aset',assets],['Kewajiban',liab],['Ekuitas termasuk hasil usaha',equity],['Selisih neraca',assets-liab-equity]];
  }else if(['ar','ap'].includes(f.report)){
    const ar=f.report==='ar';rows=aging_(db,p,ar?'AR':'AP');
    spec=['number|Tagihan','outlet|Outlet|outlet','party|Mitra','date|Tanggal','due|Jatuh tempo','bucket|Umur','gross|Nilai|idr','paid|Dibayar|idr','balance|Sisa|idr'];
    footer=subtotal_(rows,['gross','paid','balance']);
    const control=trial.find(r=>r.account===(ar?'A1104':'A2101')).end*(ar?1:-1);
    summary=[['Saldo akun kontrol',control],['Rincian tagihan',footer.balance],['Selisih rekonsiliasi',control-footer.balance]];
  }else throw new Error('Laporan tidak dikenal.');
  return {columns:columns_(spec),rows,footer,summary};
}
function docList_(db,u,f) {
  const p=between_(db,u,f);
  const groups={sales:['INVOICE','CASH_SALE','POS','RECEIVE','OPEN_AR'],purchases:['BILL','CASH_BUY','PAY','OPEN_AP'],
    cash:['OTA_IN','OTA_PAY','IN','OUT','TRANSFER','QRIS','RECEIVE','PAY','CASH_SALE','CASH_BUY','POS']};
  if(f.section==='approvals')finance_(u);
  const rows=db.Documents.filter(d=>p.outlets.includes(d.outlet) && d.date>=p.from && d.date<=p.to &&
    (!f.status||d.status===f.status) && (!f.type||d.type===f.type) && (f.section!=='approvals'||d.status==='Diajukan') &&
    (!groups[f.section]||groups[f.section].includes(d.type))).map(d=>({doc:d.id,number:d.number,date:d.date,outlet:d.outlet,kind:TYPES[d.type],memo:d.memo,status:d.status,total:d.total}))
    .sort((a,b)=>b.date.localeCompare(a.date)||b.number.localeCompare(a.number));
  return {columns:columns_(['number|Nomor dokumen','date|Tanggal','kind|Jenis','outlet|Outlet|outlet','memo|Uraian','status|Status','total|Nominal|idr']),rows,summary:[],footer:{}};
}
function table_(db,u,f,exporting){
  const result=f.report?report_(db,u,f):docList_(db,u,f);
  const search=clean_(f.search,120).toLowerCase();
  const outletNames=Object.fromEntries(db.Outlets.map(o=>[o.id,o.name]));
  if(search)result.rows=result.rows.filter(r=>result.columns.some(c=>String(c.format==='outlet'?outletNames[r[c.key]]:r[c.key]??'').toLowerCase().includes(search)));
  // Subtotal covers all matching rows, even across pages. Headline balances retain period scope.
  if(search)result.footer=subtotal_(result.rows,Object.keys(result.footer));
  const count=result.rows.length,size=25,page=Math.min(Math.max(1,Number.isSafeInteger(f.page)?f.page:1),Math.max(1,Math.ceil(count/size)));
  if(exporting){
    const csv=v=>{
      const s=String(v??'');return '"'+(typeof v==='string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(s)?"'":'')+s.replace(/"/g,'""')+'"';
    };
    const c=result.columns, lines=[c.map(x=>x.label)];
    result.rows.forEach(r=>lines.push(c.map(x=>x.format==='outlet'?outletNames[r[x.key]]:r[x.key])));
    if(Object.keys(result.footer).length)lines.push(c.map((x,i)=>result.footer[x.key]??(i===0?'Total':'')));
    result.summary.forEach(pair=>lines.push(pair));
    return {name:(f.report||'transaksi')+'-'+f.to+'.csv',data:'\uFEFF'+lines.map(l=>l.map(csv).join(',')).join('\r\n')};
  }
  return {...result,rows:result.rows.slice((page-1)*size,page*size),page,count,size};
}
function dashboard_(db,u,f){
  const p=between_(db,u,f),trial=trial_(db,p,rawLedger_(db,p)),ar=aging_(db,p,'AR'),ap=aging_(db,p,'AP');
  const flow=g=>groupSum_(trial,[g],'debit')-groupSum_(trial,[g],'credit');
  const cash=trial.filter(r=>db.CashAccounts.some(w=>w.kind!=='QRIS'&&w.account===r.account));
  return {pulse:pulseFinance_(db,u,f),agenda:agendaList_(db,u,{outlet:f.outlet,summaryOnly:true}),cash:sum_(cash.map(r=>r.end)),sales:-flow('PENDAPATAN'),expense:flow('BEBAN'),cogs:flow('HPP'),profit:-flow('PENDAPATAN')-flow('HPP')-flow('BEBAN'),
    ar:sum_(ar.map(r=>r.balance)),ap:sum_(ap.map(r=>r.balance)),due:[...ar.map(r=>({...r,side:'Piutang'})),...ap.map(r=>({...r,side:'Utang'}))].sort((a,b)=>a.due.localeCompare(b.due)).slice(0,8),
    drafts:db.Documents.filter(d=>p.outlets.includes(d.outlet) && ['Draft','Dikembalikan'].includes(d.status))
      .sort((a,b)=>Number(b.status==='Dikembalikan')-Number(a.status==='Dikembalikan') || b.date.localeCompare(a.date)).slice(0,12).map(public_)};
}
function closePeriod_(db,u,p){
  finance_(u);const outlet=outlet_(u,p.outlet),month=required_(p.month,7);
  day_(month+'-01');const end=new Date(Date.UTC(+month.slice(0,4),+month.slice(5,7),0)).toISOString().slice(0,10);
  periodOpen_(db,outlet,end);
  check_(end<=formatDate(new Date(),setting_(db,'timezone'),'yyyy-MM-dd'),'Periode belum selesai.');
  check_(!db.Documents.some(d=>d.outlet===outlet && d.date<=end && !['Dibukukan','Dibatalkan'].includes(d.status)),'Selesaikan seluruh draft dan pengajuan sampai akhir bulan ini.');
  const filters={from:month+'-01',to:end,outlet};
  ['ar','ap','balance'].forEach(report=>{const s=report_(db,u,{...filters,report}).summary;check_(s[s.length-1][1]===0,'Rekonsiliasi laporan belum seimbang.');});
  put_(db,'Periods',{id:outlet+'|'+month,outlet,month,lockedBy:u.id,lockedAt:stamp_()});audit_(db,u,'Kunci periode',outlet,month);return {ok:true};
}

function pulseFinance_(db,u,p){
  const to=day_(p.to),year=to.slice(0,4),outlets=scope_(u,p.outlet);
  const months=Array.from({length:12},()=>({income:0,expense:0,budget:0,actual:0}));
  const budgets=db.MonthlyBudgets.filter(b=>outlets.includes(b.outlet)&&b.month.slice(0,4)===year);
  for(const b of budgets)months[Number(b.month.slice(5,7))-1].budget+=b.amount;
  const walletAccounts=new Set(db.CashAccounts.map(w=>w.account));
  const docs=new Map(db.Documents.map(d=>[d.id,d]));
  for(const l of rawLedger_(db,{outlets,to})){
    if(l.date.slice(0,4)!==year)continue;
    const m=months[Number(l.date.slice(5,7))-1];
    if(l.group==='BEBAN'||l.group==='HPP')m.actual+=l.debit-l.credit;
    const doc=docs.get(l.doc),source=doc.reverseOf?docs.get(doc.reverseOf):doc;
    if(source.type==='TRANSFER')continue;
    if(source.type==='QRIS'){if(l.group==='BEBAN'){m.expense+=l.debit;m.income+=l.credit;}continue;}
    if(!walletAccounts.has(l.account))continue;
    m.income+=l.debit;m.expense+=l.credit;
  }
  const queue=db.Documents.filter(d=>outlets.includes(d.outlet)&&d.status==='Diajukan'&&allowed_(db,u,'fin.post',d))
    .sort((a,b)=>a.date.localeCompare(b.date));
  return {year,months,budgets:budgets.map(public_),count:queue.length,approvals:queue.slice(0,5).map(d=>({id:d.id,number:d.number,memo:d.memo,total:d.total}))};
}


function rev_(r,p){check_(Number.isInteger(p.version)&&p.version===r.version,'Versi berubah. Buka detail terbaru.');}
function localClock_(db,iso){return iso?formatDate(new Date(iso),setting_(db,'timezone'),"yyyy-MM-dd'T'HH:mm"):'';}
function localIso_(db,v){
  if(!v)return '';check_(/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(v),'Jam lokal tidak valid.');day_(v.slice(0,10));
  const offset={'Asia/Jakarta':'+07:00','Asia/Makassar':'+08:00','Asia/Jayapura':'+09:00'}[setting_(db,'timezone')];
  return new Date(v+offset).toISOString();
}
function attVisible_(db,u,r){return allowed_(db,u,'time.self',r)||allowed_(db,u,'time.read',r)||allowed_(db,u,'time.review',r);}
function plannedShiftEnd_(db,attendance){
  const end=unique_(db.Settings,'shiftEnd')?.value;
  if(!end)return '';
  const start=unique_(db.Settings,'shiftStart')?.value;
  const local=localClock_(db,attendance.originalIn || attendance.actualIn);
  let day=local.slice(0,10);
  // Untuk shift malam, absen setelah tengah malam sebelum jam pulang masih satu shift.
  if(start && start>end && local.slice(11,16)>=end)day=otaDue_(day,1);
  return localIso_(db,day+'T'+end);
}
function shiftState_(db,row){
  const record=unique_(db.Overtime,row.id);
  const plannedEnd=record?.plannedEnd || (!row.actualOut?plannedShiftEnd_(db,row):'');
  const overtimeStart=record?.start || '';
  const overtimeMinutes=overtimeStart && row.actualOut ? Math.floor((Date.parse(row.actualOut)-Date.parse(overtimeStart))/60000) : 0;
  return {plannedEnd,overtimeStart,overtimeMinutes,overtimeStatus:record?.status||'',
    canStartOvertime:!!(!row.actualOut && !overtimeStart && plannedEnd && stamp_()>=plannedEnd)};
}
function attOp_(db,u,act,p){
  const now=stamp_();
  if(act==='clockIn'){
    const open=db.Attendance.find(r=>r.user===u.id&&!r.actualOut);
    const r={id:uid_(),user:u.id,division:personalDivision_(db,u,p.outlet),outlet:p.outlet,day:localClock_(db,now).slice(0,10),originalIn:now,originalOut:'',actualIn:now,actualOut:'',version:1};
    get_(db,'Outlets',p.outlet);must_(db,u,'time.self',r);
    if(open){check_(open.outlet===p.outlet,'Masih ada absen terbuka di outlet lain.');return {id:open.id};}
    const mode=p.mode||'Kantor';check_(['Kantor','Remote'].includes(mode),'Lokasi kerja tidak valid.');
    const plannedEnd=plannedShiftEnd_(db,r);
    if(plannedEnd)put_(db,'Overtime',{id:r.id,plannedEnd});
    put_(db,'ShiftModes',{id:r.id,mode});put_(db,'Attendance',r);audit_(db,u,'Absen masuk',r.id);return {id:r.id};
  }
  const row=get_(db,'Attendance',p.id),record=unique_(db.Overtime,row.id);
  if(act==='reviewOvertime'){
    must_(db,u,'time.review',row);
    check_(row.user!==u.id,'Lembur sendiri harus diperiksa petugas HR lain.');
    check_(row.actualOut && record?.status==='Menunggu HR','Lembur sudah diproses atau belum selesai.');
    check_(['Disetujui','Ditolak'].includes(p.decision),'Keputusan tidak valid.');
    const note=p.decision==='Ditolak'?required_(p.reason,500):clean_(p.reason,500);
    put_(db,'Overtime',{id:row.id,status:p.decision,reviewer:u.id,reviewedAt:now,note});
    audit_(db,u,'Lembur '+p.decision,row.id,note);
    return {id:row.id};
  }
  must_(db,u,'time.self',row);check_(row.user===u.id,'Akses ditolak.');
  if(act==='startOvertime'){
    check_(!row.actualOut,'Shift sudah ditutup.');
    if(record?.start)return {id:row.id};
    const plannedEnd=record?.plannedEnd||plannedShiftEnd_(db,row);
    check_(plannedEnd,'Minta Master mengatur jam pulang standar.');
    check_(now>=plannedEnd && now>=row.actualIn,'Lembur bisa dimulai setelah jam pulang terjadwal.');
    put_(db,'Overtime',{id:row.id,plannedEnd,start:now,status:'Berlangsung'});
    audit_(db,u,'Mulai lembur',row.id);
  }else{
    if(row.actualOut)return {id:row.id};
    if(p.withOvertime!==undefined)check_(p.withOvertime===!!record?.start,'Status lembur berubah. Buka kembali absensi.');
    check_(now>=(record?.start||row.actualIn),'Waktu pulang mendahului awal sesi.');
    put_(db,'Attendance',{id:row.id,originalOut:now,actualOut:now,version:row.version+1});
    if(record?.start)put_(db,'Overtime',{id:row.id,status:'Menunggu HR'});
    audit_(db,u,'Absen pulang',row.id);
  }
  return {id:row.id};
}
function projectVisible_(db,u,r){return allowed_(db,u,'task.read',r)||allowed_(db,u,'task.manage',r)||allowed_(db,u,'team.view',r);}
function taskContext_(db,t){const pr=get_(db,'Projects',t.project);return {...pr,id:t.id,project:pr.id,pic:t.pic};}
function taskVisible_(db,u,t){const r=taskContext_(db,t);return projectVisible_(db,u,r)||allowed_(db,u,'task.update',r);}
function projectMembers_(db,id){return db.ProjectMembers.filter(m=>m.project===id).map(m=>m.user);}
function taskStates_(){return ['Belum Mulai','Dikerjakan','Perlu Review','Terkendala','Selesai'];}
function reviewHistory_(db,task){
  return db.TaskReviews.filter(r=>r.task===task).sort((a,b)=>b.version-a.version);
}
// Jabatan menyatakan garis pelaporan. Penugasan aktif tetap mengendalikan akses.
function orgPosition_(db,id){
  const jobs=db.Assignments.filter(j=>j.active && j.user===id);
  const owner=jobs.some(j=>j.role==='Owner');
  if(owner)return db.OrgPositions.find(p=>p.role==='Owner');
  const saved=unique_(db.StaffPositions,id);
  if(saved){
    const p=unique_(db.OrgPositions,saved.position);
    return p && jobs.some(j=>j.role===p.role && (j.role!=='Kepala'||j.division===p.division||j.division==='*'))?p:null;
  }
  const home=unique_(db.Employees,id)?.division;
  for(const role of ['Kepala','Finance','HR','Karyawan']){
    const matches=db.OrgPositions.filter(p=>p.role===role && jobs.some(j=>j.role===role &&
      (role==='Finance'||role==='HR'||p.division===(j.division==='*'?home:j.division))));
    if(matches.length===1)return matches[0];
    if(matches.length>1)return null;
  }
  return null;
}
function reviewRoomAllowed_(db,u){
  if(!u.roomId)return false;
  if(u.roomId==='Owner'||(u.roomId.startsWith('div/') && u.roles.includes('Kepala')))return has_(u,'task.review');
  if(!['Karyawan','Finance','HR'].includes(u.roomId)||!has_(u,'task.receive'))return false;
  if(u.roomId!=='Karyawan')return true;
  return !db.Assignments.some(j=>j.active && j.user===u.id && ['Owner','Kepala','Finance','HR'].includes(j.role));
}
function canReviewTask_(db,u,t){
  return u.id!==t.pic && reviewRoomAllowed_(db,u);
}
function namedPendingReview_(db,u,t){
  if(t.status!=='Perlu Review'||!canReviewTask_(db,u,t))return null;
  return db.TaskReviews.find(r=>r.task===t.id && r.status==='Menunggu' && r.reviewer===u.id);
}
function taskReviewers_(db,t){
  const sender=orgPosition_(db,t.pic);
  const division=sender?.division || get_(db,'Employees',t.pic).division;
  const registered=new Set(db.WorkspaceLogins.map(l=>l.user));
  const assigned=new Set(db.Assignments.filter(j=>j.active).map(j=>j.user));
  const result=[];
  for(const person of db.Users){
    if(!person.active || person.id===t.pic || !registered.has(person.id) || !assigned.has(person.id))continue;
    const user=identity_(db,person.id);
    const rooms=workspaces_(db,user).filter(r=>reviewRoomAllowed_(db,workspaceUser_(db,user,r)));
    if(!rooms.length)continue;
    const position=orgPosition_(db,user.id), otherDivision=position?.division||user.division;
    let group;
    if(rooms.some(r=>r.id==='Owner'))group='Master / Direktur';
    else if((sender?.parent && sender.parent===position?.id) ||
      (!sender && rooms.some(r=>r.role==='Kepala' && r.division===division)))group='Atasan langsung';
    else if(otherDivision!==division)group='Lintas divisi';
    else continue;
    const department=unique_(db.Divisions,otherDivision)?.name||otherDivision;
    result.push({id:user.id,group,name:[user.name,position?.name||rooms[0].label,department].join(' · ')});
  }
  return result.sort((a,b)=>a.name.localeCompare(b.name,'id')||a.id.localeCompare(b.id));
}
function reviewQueue_(db,u,p){
  check_(reviewRoomAllowed_(db,u),'Akses antrean review ditolak.');
  const tasks=new Map(db.Tasks.map(t=>[t.id,t]));
  const rows=db.TaskReviews.filter(r=>r.reviewer===u.id && r.status==='Menunggu')
    .sort((a,b)=>a.requestedAt.localeCompare(b.requestedAt)||a.id.localeCompare(b.id))
    .flatMap(r=>{
      const t=tasks.get(r.task);
      if(!t||t.status!=='Perlu Review'||t.pic===u.id)return [];
      return [{id:t.id,name:t.name,pic:t.pic,person:people_(db,t.pic),end:t.end,status:t.status,requestedAt:r.requestedAt}];
    });
  return workPage_(rows,{page:p.page});
}
function requestTaskReview_(db,u,t,p,last){
  check_(taskReviewers_(db,t).some(candidate=>candidate.id===p.reviewer),'Pilih nama atasan atau pemeriksa yang tersedia.');
  const now=stamp_(),note=required_(p.work,1500);
  if(last?.status==='Menunggu'){
    check_(last.reviewer!==p.reviewer,'Tugas sudah menunggu atasan tersebut.');
    put_(db,'TaskReviews',{id:last.id,status:'Dialihkan',decidedAt:now});
  }
  put_(db,'TaskReviews',{id:uid_(),task:t.id,requestedBy:u.id,reviewer:p.reviewer,version:t.version+1,
    requestedAt:now,note,status:'Menunggu',decidedAt:'',feedback:''});
}
function decideTaskReview_(db,u,t,p){
  check_(canReviewTask_(db,u,t),'Akses review ditolak.');
  const round=reviewHistory_(db,t.id)[0];
  check_(round?.reviewer===u.id && round.status==='Menunggu' && t.status==='Perlu Review','Tugas tidak menunggu review Anda.');
  rev_(t,p);
  check_(['Disetujui','Perlu Revisi'].includes(p.decision),'Keputusan review tidak valid.');
  const approved=p.decision==='Disetujui';
  const feedback=approved?clean_(p.feedback,1500):required_(p.feedback,1500);
  put_(db,'TaskReviews',{id:round.id,status:p.decision,decidedAt:stamp_(),feedback});
  put_(db,'Tasks',{id:t.id,status:approved?'Selesai':'Dikerjakan',version:t.version+1});
  audit_(db,u,'Review tugas · '+p.decision,t.id,round.id);
  return {id:t.id,review:round.id};
}
function validatedFile_(p){
  check_(p && typeof p.data==='string' && p.data.length<=2796204 && /^[A-Za-z0-9+/]+={0,2}$/.test(p.data),'Bukti maksimal 2 MiB.');
  const bytes=decodeBytes(p.data),sigs={'image/jpeg':[255,216,255],'image/png':[137,80,78,71,13,10,26,10],'application/pdf':[37,80,68,70,45]};
  check_(bytes.length>=8&&bytes.length<=2097152&&Object.prototype.hasOwnProperty.call(sigs,p.mime)&&sigs[p.mime].every((v,i)=>(bytes[i]&255)===v),'Gunakan JPEG, PNG, atau PDF yang valid.');
  return {bytes,name:required_(p.name,150),mime:p.mime};
}
function fileWrite_(db,u,p,entityType,entity,revision,folder){
  const f=validatedFile_(p), id=uid_();
  db.files.set(id,p.data);
  put_(db,'Files',{id,entityType,entity,revision,file:id,name:f.name,mime:f.mime,bytes:f.bytes.length,author:u.id,stamp:stamp_()});
  return id;
}
function claimReceipts_(db,u,p,r){
  const files=p.files || (p.file?[p.file]:[]);
  check_(Array.isArray(files) && files.length + db.Files.filter(f=>f.entityType==='claim' && f.entity===r.id).length<=8,'Maksimal delapan nota per pengajuan.');
  for(const file of files) fileWrite_(db,u,file,'claim',r.id,r.revision);
}
function taskOp_(db,u,act,p,folder){
  if(act==='projectSave'){
    const old=p.id?get_(db,'Projects',p.id):null;
    if(old){check_(!old.id.startsWith('SELF/'),'Kelompok tugas mandiri dikelola otomatis.');must_(db,u,'task.manage',old);rev_(old,p);}
    const r={id:old?.id||uid_(),name:required_(p.name,140),division:p.division,outlet:p.outlet,manager:p.manager,start:day_(p.start),end:day_(p.end),status:p.status,version:old?old.version+1:1};
    get_(db,'Divisions',r.division);get_(db,'Outlets',r.outlet);must_(db,u,'task.manage',r);
    check_(r.end>=r.start && ['Aktif','Selesai'].includes(r.status),'Rentang atau status proyek salah.');
    check_(!old ||(old.division===r.division&&old.outlet===r.outlet),'Cakupan proyek bersifat tetap.');
    check_(Array.isArray(p.members) && p.members.length<=100,'Anggota proyek tidak valid.');
    const members=[...new Set([r.manager,...p.members])];
    members.forEach(id=>check_(get_(db,'Users',id).active&&get_(db,'Employees',id).division===r.division,'Anggota harus aktif dalam divisi proyek.'));
    check_(db.Tasks.filter(t=>t.project===r.id).every(t=>members.includes(t.pic)&&t.start>=r.start&&t.end<=r.end),'Tanggal/PIC tugas lama harus tetap tercakup.');
    put_(db,'Projects',r);db.ProjectMembers.filter(m=>m.project===r.id&&m.user&&!members.includes(m.user)).forEach(m=>put_(db,'ProjectMembers',{id:m.id,user:''}));
    members.forEach(user=>put_(db,'ProjectMembers',{id:r.id+'|'+user,project:r.id,user}));audit_(db,u,'Simpan proyek',r.id);return {id:r.id};
  }
  if(act==='taskSave'){
    const self=p.personal===true;
    const pr=self?proyekTugasSaya_(db,u,p):get_(db,'Projects',p.project);
    if(self) {
      check_(!p.project && (!p.pic||p.pic===u.id),'Tugas mandiri hanya untuk diri sendiri.');
      p={...p,pic:u.id};
    } else {
      check_(!pr.id.startsWith('SELF/'),'Gunakan formulir tugas mandiri.');
      must_(db,u,'task.manage',pr);
    }
    const old=p.id?get_(db,'Tasks',p.id):null;
    if(old){
      check_(reviewHistory_(db,old.id)[0]?.status!=='Menunggu','Tugas sedang diperiksa atasan.');
      check_(old.project===pr.id,'Proyek tetap.');
      if(self) check_(old.pic===u.id && old.parent===(p.parent||''),'Induk atau pemilik tugas berubah.');
      rev_(old,p);
    }
    const r={id:old?.id||uid_(),project:pr.id,parent:clean_(p.parent,100),name:required_(p.name,180),description:clean_(p.description,1500),pic:p.pic,
      priority:p.priority,start:day_(p.start),end:day_(p.end),status:old?.status||'Belum Mulai',version:old?old.version+1:1};
    if(r.parent){const parent=get_(db,'Tasks',r.parent);check_(parent.id!==r.id&&!parent.parent&&parent.project===pr.id,'Induk subtugas tidak valid.');}
    check_(!r.parent||!db.Tasks.some(t=>t.parent===r.id),'Tugas induk sudah memiliki subtugas.');
    check_(projectMembers_(db,pr.id).includes(r.pic)&&get_(db,'Users',r.pic).active && ['Rendah','Normal','Tinggi'].includes(r.priority),'PIC atau prioritas salah.');
    check_(r.start>=pr.start&&r.end<=pr.end&&r.end>=r.start,'Rentang tugas harus berada dalam proyek.');
    const m=unique_(db.TaskMetrics,r.id);
    if(p.budget!==undefined||p.milestone!==undefined)put_(db,'TaskMetrics',{id:r.id,budget:money_(p.budget??m?.budget??0,true),milestone:p.milestone??m?.milestone??false,minutes:m?.minutes||0});
    put_(db,'Tasks',r);if(p.file)fileWrite_(db,u,p.file,'task',r.id,String(r.version),folder);
    audit_(db,u,'Simpan tugas',r.id);return {id:r.id};
  }
  const t=get_(db,'Tasks',p.id),scope=taskContext_(db,t);
  if(act==='taskDecision')return decideTaskReview_(db,u,t,p);
  if(act==='taskUpdate'){
    must_(db,u,'task.update',scope);check_(t.pic===u.id,'Hanya PIC dapat melaporkan pekerjaan.');rev_(t,p);
    check_(taskStates_().includes(p.status),'Status tugas tidak valid.');
    const last=reviewHistory_(db,t.id)[0];
    if(p.status==='Perlu Review'){
      requestTaskReview_(db,u,t,p,last);
    }else{
      check_(last?.status!=='Menunggu','Tunggu keputusan atasan atau alihkan review.');
      check_(!(last?.status==='Perlu Revisi' && p.status==='Selesai'),'Ajukan kembali hasil revisi untuk disetujui.');
    }
    const minutes=p.minutes??0;check_(Number.isSafeInteger(minutes)&&minutes>=0&&minutes<=1440,'Durasi maksimal 1.440 menit per laporan.');
    if(minutes){const m=unique_(db.TaskMetrics,t.id);put_(db,'TaskMetrics',{id:t.id,minutes:sum_([m?.minutes||0,minutes]),budget:m?.budget||0,milestone:m?.milestone||false});}
    const id=uid_();put_(db,'Updates',{id,task:t.id,actor:u.id,work:required_(p.work,1500),obstacle:clean_(p.obstacle,800),next:clean_(p.next,800),status:p.status,stamp:stamp_()});
    if(p.file)fileWrite_(db,u,p.file,'task',t.id,id,folder);
    put_(db,'Tasks',{id:t.id,status:p.status,version:t.version+1});audit_(db,u,'Laporkan pengerjaan',t.id,id);
  }else{
    must_(db,u,'task.comment',scope);put_(db,'Comments',{id:uid_(),task:t.id,actor:u.id,body:required_(p.body,1200),stamp:stamp_()});audit_(db,u,'Komentar tugas',t.id);
  }
  return {id:t.id};
}


function claimVisible_(db,u,c){
  return allowed_(db,u,'claim.self',c) || (c.status!=='Draft' && (allowed_(db,u,'claim.read',c)||allowed_(db,u,'claim.review',c))) ||
   (['Menunggu Pembukuan','Menunggu Pembayaran','Dibayar'].includes(c.status)&&['claim.queue','claim.accrue','claim.pay'].some(a=>allowed_(db,u,a,c)));
}
function claimLines_(db,c){return db.ClaimLines.filter(l=>l.claim===c.id && l.revision===c.revision);}
function claimEvent_(db,u,c,action,reason,doc){
  put_(db,'ClaimHistory',{id:uid_(),claim:c.id,action,actor:u.id,reason:reason||'',doc:doc||'',stamp:stamp_()});audit_(db,u,action,c.id,reason||doc);
}
function claimOp_(db,u,act,p,folder){
  const c=p.id?get_(db,'Claims',p.id):null;
  if(act==='claimSave'){
    if(c){must_(db,u,'claim.self',c);rev_(c,p);check_(c.user===u.id && ['Draft','Perlu Revisi'].includes(c.status),'Pengajuan tidak bisa diedit.');}
    const date=c?.date || financeToday_(db),r={id:c?.id||uid_(),user:u.id,division:personalDivision_(db,u,p.outlet),outlet:p.outlet,date,project:clean_(p.project,100),task:clean_(p.task,100),
      number:c?.number||number_(db,'RB',date),purpose:required_(p.purpose,500),status:'Draft',version:c?c.version+1:1,revision:uid_()};
    get_(db,'Outlets',r.outlet);must_(db,u,'claim.self',r);
    if(r.task){const t=get_(db,'Tasks',r.task);check_(taskVisible_(db,u,t)&&(!r.project||r.project===t.project),'Tugas tidak tersedia.');r.project=t.project;}
    if(r.project){const pr=get_(db,'Projects',r.project);check_(pr.outlet===r.outlet && projectVisible_(db,u,pr),'Proyek tidak tersedia di outlet ini.');}
    check_(Array.isArray(p.lines)&&p.lines.length>=1&&p.lines.length<=40,'Isi 1–40 rincian biaya.');
    const lines=p.lines.map(l=>{
      check_(expenseCat_(db,l.category),'Kategori harus dipetakan ke akun beban.');
      return {id:uid_(),claim:r.id,revision:r.revision,date:day_(l.date),category:l.category,amount:money_(l.amount,false),note:required_(l.note,240)};
    });
    r.total=money_(sum_(lines.map(l=>l.amount)),false);
    const description=clean_(p.description,1500),eventDate=day_(p.eventDate || lines[0].date);
    put_(db,'ClaimForms',{id:r.revision,claim:r.id,title:r.purpose,description,eventDate});
    claimReceipts_(db,u,p,r,folder);
    put_(db,'Claims',r);lines.forEach(l=>put_(db,'ClaimLines',l));claimEvent_(db,u,r,'Simpan draft reimburse');return {id:r.id,version:r.version};
  }
  check_(c && claimVisible_(db,u,c),'Data tidak ditemukan atau akses ditolak.');rev_(c,p);
  let status,doc='',reason='',patch={};
  if(act==='claimSubmit'){
    must_(db,u,'claim.self',c);check_(c.user===u.id && ['Draft','Perlu Revisi'].includes(c.status),'Status pengajuan tidak valid.');
    check_(db.Files.some(f=>f.entityType==='claim'&&f.entity===c.id),'Lampirkan minimal satu bukti biaya.');status='Diajukan ke HR';
  }else if(act==='claimReview'){
    must_(db,u,'claim.review',c);check_(c.user!==u.id,'Dilarang menyetujui pengajuan sendiri.');check_(c.status==='Diajukan ke HR','Pengajuan sudah diproses.');
    check_(['Perlu Revisi','Ditolak','Disetujui HR'].includes(p.decision),'Keputusan HR tidak valid.');
    reason=p.decision==='Disetujui HR'?clean_(p.reason,500):required_(p.reason,500);
    status=p.decision==='Disetujui HR'?'Menunggu Pembukuan':p.decision;
  }else{
    const pay=act==='claimPay';must_(db,u,pay?'claim.pay':'claim.accrue',c);finance_(u);
    must_(db,u,pay?'fin.pay':'fin.post',c);check_(c.user!==u.id,'Dilarang memproses reimburse sendiri.');
    check_(c.status===(pay?'Menunggu Pembayaran':'Menunggu Pembukuan'),'Status reimburse berubah.');
    const date=day_(p.date);check_(date>=c.date && (!c.lastEventDate||date>=c.lastEventDate),'Tanggal mendahului pengajuan atau pembukuan terakhir.');periodOpen_(db,c.outlet,date);
    const type=pay?'RB_PAY':'RB_ACCRUE',entries=[];
    const d={id:uid_(),number:number_(db,'DK',date),type,outlet:c.outlet,date,memo:TYPES[type]+' '+c.number,source:c.id,status:'Dibukukan',
      version:1,revision:uid_(),creator:u.id,total:c.total};
    if(pay){
      const wallet=get_(db,'CashAccounts',p.wallet);check_(wallet.kind!=='QRIS' && walletBook_(db,wallet.id)==='OPS','Pilih kas atau bank.');
      d.wallet=wallet.id;patch.reference=required_(p.reference,150);d.memo+=' · '+patch.reference;
      entries.push({account:'A2102',debit:c.total,credit:0,label:d.memo},{account:wallet.account,debit:0,credit:c.total,label:d.memo});
      patch.payment=d.id;patch.paidOn=date;status='Dibayar';
    }else{
      claimLines_(db,c).forEach(l=>{
        const account=p.accounts?.[l.id]||get_(db,'CategoryMap',l.category).account,a=get_(db,'Accounts',account);
        check_(a.active && a.group==='BEBAN','Gunakan akun beban aktif.');entries.push({account,debit:l.amount,credit:0,label:l.note});
      });
      entries.push({account:'A2102',debit:0,credit:c.total,label:d.memo});patch.accrual=d.id;status='Menunggu Pembayaran';
    }
    check_(sum_(entries.map(e=>e.debit))===c.total&&sum_(entries.map(e=>e.credit))===c.total,'Jurnal reimburse tidak seimbang.');
    d.journal=recordJournal_(db,u,d,{lines:entries,allocations:[]});put_(db,'Documents',d);approval_(db,u,d,'Dibukukan',c.number);doc=d.id;patch.lastEventDate=date;
  }
  put_(db,'Claims',{id:c.id,status,version:c.version+1,...patch});
  claimEvent_(db,u,c,act==='claimReview'?p.decision:status,reason,doc);return {id:c.id,version:c.version,doc};
}
function reverseClaim_(db,u,d,p){
  const c=get_(db,'Claims',d.source),pay=d.type==='RB_PAY';must_(db,u,pay?'claim.pay':'claim.accrue',c);
  check_(u.id!==c.user && p.date>=c.lastEventDate,'Tanggal atau pelaku pembalikan tidak valid.');
  check_(pay?(c.payment===d.id&&c.status==='Dibayar'):(c.accrual===d.id&&c.status==='Menunggu Pembayaran'),'Balik pembayaran terkait lebih dahulu.');
  const r=reverse_(db,u,p),patch=pay?{payment:'',paidOn:'',reference:'',status:'Menunggu Pembayaran'}:{accrual:'',status:'Menunggu Pembukuan'};
  put_(db,'Claims',{id:c.id,...patch,lastEventDate:p.date,version:c.version+1});claimEvent_(db,u,c,'Pembalikan '+TYPES[d.type],p.reason,r.id);return r;
}
function operFile_(db,u,id){
  const file=get_(db,'Files',id);
  const ok=file.entityType==='employee'?file.entity===u.id&&has_(u,'time.self'):file.entityType==='task'?(taskVisible_(db,u,get_(db,'Tasks',file.entity)) || namedPendingReview_(db,u,get_(db,'Tasks',file.entity))):claimVisible_(db,u,get_(db,'Claims',file.entity));
  check_(ok,'Data tidak ditemukan atau akses ditolak.');return {name:file.name,mime:file.mime,data:null, fileKey:file.file};
}


function people_(db,id){return unique_(db.Users,id)?.name||id;}
function taskOptions_(db,u){
  const own=db.Assignments.filter(a=>a.active && a.user===u.id && a.role==='Karyawan').map(a=>a.outlet);
  const divisions=db.Divisions.filter(d=>u.rules.some(g=>g.action==='task.manage'&&(g.division==='*'?u.division:g.division)===d.id));
  const team=db.Employees.filter(e=>divisions.some(d=>d.id===e.division)&&get_(db,'Users',e.user).active).map(e=>({id:e.user,division:e.division,name:people_(db,e.user)}));
  return {personalOutlets:db.Outlets.filter(o=>o.active&&own.includes(o.id)).map(public_),divisions:divisions.map(public_),team,
    projects:db.Projects.filter(p=>projectVisible_(db,u,p)).map(p=>({...public_(p),members:projectMembers_(db,p.id).filter(Boolean)}))};
}
function workOptions_(db,u){
  const visible=db.Employees.filter(e=>db.Assignments.some(j=>j.active&&j.role==='Karyawan'&&j.user===e.user&&attVisible_(db,u,{user:e.user,division:e.division,outlet:j.outlet})));
  const open=db.Attendance.find(r=>r.user===u.id&&!r.actualOut&&allowed_(db,u,'time.self',r));
  return {...taskOptions_(db,u),open:open?{...public_(open),...shiftState_(db,open)}:null,
    timePeople:visible.map(e=>({id:e.user,name:people_(db,e.user)})),
    timeDivisions:db.Divisions.filter(d=>visible.some(e=>e.division===d.id)).map(public_)};
}
function domainRows_(db,u,p){
  let rows=[],mode=p.personal===true;
  switch(p.kind){
    case 'overtime':
    case 'attendance': rows=db.Attendance.filter(r=>attVisible_(db,u,r)&&(!mode||r.user===u.id)).map(r=>({...public_(r),...shiftState_(db,r),name:people_(db,r.user),date:r.day,status:r.actualOut?'Lengkap':'Terbuka',
      hours:r.actualOut?+( (Date.parse(r.actualOut)-Date.parse(r.actualIn))/3600000).toFixed(2):0}));
      if(p.kind==='overtime')rows=rows.filter(r=>r.overtimeStart).map(r=>({...r,status:r.overtimeStatus}));
      break;
    case 'corrections': rows=db.Corrections.map(c=>({c,r:get_(db,'Attendance',c.attendance)})).filter(({r})=>attVisible_(db,u,r)&&(!mode||r.user===u.id)).map(({r,c})=>({...public_(c),date:r.day,division:r.division,outlet:r.outlet,name:people_(db,r.user)}));break;
    case 'claims':rows=db.Claims.filter(c=>claimVisible_(db,u,c)&&(!mode||c.user===u.id)).map(c=>({...public_(c),name:people_(db,c.user)}));break;
    case 'tasks':rows=db.Tasks.filter(t=>taskVisible_(db,u,t)&&(!mode||t.pic===u.id)).map(t=>({...taskMetadata_(db,t),outlet:taskContext_(db,t).outlet,division:taskContext_(db,t).division,user:t.pic,person:people_(db,t.pic),projectName:get_(db,'Projects',t.project).name,date:t.end}));break;
    case 'projects':rows=db.Projects.filter(r=>!r.id.startsWith('SELF/')&&projectVisible_(db,u,r)).map(r=>({...public_(r),user:r.manager,person:people_(db,r.manager),date:r.end}));break;
    default:throw new Error('Jenis data tidak dikenal.');
  }
  if(p.from)day_(p.from);if(p.to)day_(p.to);
  const q=clean_(p.search,120).toLowerCase();
  const today=financeToday_(db);return rows.filter(r=>(!p.milestones||r.milestone===true)&&(!p.overdue||r.end<today&&r.status!=='Selesai')&&(!p.outlet||r.outlet===p.outlet)&&(!p.division||r.division===p.division)&&(!p.user||p.user===r.user)&&(!p.project||r.project===p.project||r.id===p.project)&&
    (!p.status||r.status===p.status)&&(!p.from||r.date>=p.from)&&(!p.to||(r.start||r.date)<=p.to)&&(!q||[r.name,r.person,r.projectName,r.number,r.purpose,r.reason,r.status].join(' ').toLowerCase().includes(q)))
    .sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}
function workList_(db,u,p){
  if(p.kind==='tasks' && p.reviewInbox===true)return reviewQueue_(db,u,p);
  const rows=domainRows_(db,u,p);
  if(p.kind==='attendance' && p.monthly){
    const totals=new Map();rows.forEach(r=>{
      const key=[r.user,r.outlet,r.day.slice(0,7)].join('|'),v=totals.get(key)||{id:key,name:r.name,user:r.user,outlet:r.outlet,month:r.day.slice(0,7),days:new Set(),minutes:0,overtimeMinutes:0,approvedOvertimeMinutes:0,open:0};
      v.overtimeMinutes+=r.overtimeMinutes;
      if(r.overtimeStatus==='Disetujui')v.approvedOvertimeMinutes+=r.overtimeMinutes;
      v.days.add(r.day);if(r.actualOut)v.minutes+=(Date.parse(r.actualOut)-Date.parse(r.actualIn))/60000;else v.open++;totals.set(key,v);
    });
    return workPage_(Array.from(totals.values()).map(v=>({...v,days:v.days.size,minutes:Math.round(v.minutes)})),p);
  }
  return workPage_(rows,p);
}
function workPage_(rows,p){
  const size=24,page=Math.max(1,Math.min(Number.isSafeInteger(p.page)?p.page:1,Math.ceil(rows.length/size)));
  if(p.export){
    const keys=p.monthly?['month','name','outlet','days','minutes','overtimeMinutes','approvedOvertimeMinutes','open']:['day','name','division','outlet','originalIn','originalOut','actualIn','actualOut','hours','overtimeStart','overtimeMinutes','overtimeStatus','status'];
    check_(p.kind==='attendance','Ekspor ini khusus absensi.');
    const csv=v=>'"'+(/^[\s]*[=+@-]/.test(String(v))?"'":'')+String(v??'').replace(/"/g,'""')+'"';
    return {name:'absensi.csv',data:'\uFEFF'+[keys,...rows.map(r=>keys.map(k=>r[k]))].map(v=>v.map(csv).join(',')).join('\r\n')};
  }
  return {rows:rows.slice((page-1)*size,page*size),count:rows.length,page,size};
}
function workDetail_(db,u,p){
  if(p.kind==='claim'){
    const c=get_(db,'Claims',p.id);check_(claimVisible_(db,u,c),'Data tidak ditemukan atau akses ditolak.');
    const form=unique_(db.ClaimForms,c.revision);
    return {row:{...public_(c),description:form?.description||'',eventDate:form?.eventDate||claimLines_(db,c)[0]?.date||c.date},name:people_(db,c.user),lines:claimLines_(db,c).map(public_),history:db.ClaimHistory.filter(h=>h.claim===c.id).map(h=>({...public_(h),person:people_(db,h.actor)})),
      files:db.Files.filter(f=>f.entityType==='claim'&&f.entity===c.id).map(public_)};
  }
  if(p.kind==='task'){
    const t=get_(db,'Tasks',p.id),pr=get_(db,'Projects',t.project);
    if(!taskVisible_(db,u,t)){
      const round=namedPendingReview_(db,u,t);
      check_(round,'Data tidak ditemukan atau akses ditolak.');
      return {reviewOnly:true,canDecide:true,row:{id:t.id,name:t.name,description:t.description,pic:t.pic,
        status:t.status,end:t.end,version:t.version},person:people_(db,t.pic),note:round.note,requestedAt:round.requestedAt,
        files:db.Files.filter(f=>f.entityType==='task'&&f.entity===t.id).map(f=>({id:f.id,name:f.name}))};
    }
    const reviews=reviewHistory_(db,t.id),last=reviews[0];
    const own=t.pic===u.id && allowed_(db,u,'task.update',taskContext_(db,t));
    return {reviewers:own?taskReviewers_(db,t):[],
      canDecide:last?.status==='Menunggu' && last.reviewer===u.id && canReviewTask_(db,u,t),
      reviews:reviews.map(r=>({...public_(r),fromName:people_(db,r.requestedBy),toName:people_(db,r.reviewer)})),
      row:taskMetadata_(db,t),project:public_(pr),person:people_(db,t.pic),children:db.Tasks.filter(x=>x.parent===t.id&&taskVisible_(db,u,x)).map(public_),
      history:[...db.Updates.filter(h=>h.task===t.id),...db.Comments.filter(h=>h.task===t.id)].map(h=>({...public_(h),person:people_(db,h.actor)})).sort((a,b)=>a.stamp.localeCompare(b.stamp)),
      files:db.Files.filter(f=>f.entityType==='task'&&f.entity===t.id).map(public_)};
  }
  const c=p.kind==='correction'?get_(db,'Corrections',p.id):null,r=get_(db,'Attendance',c?c.attendance:p.id);
  check_(attVisible_(db,u,r),'Data tidak ditemukan atau akses ditolak.');
  const corrections=db.Corrections.filter(x=>x.attendance===r.id);
  const ot=unique_(db.Overtime,r.id);
  return {row:{...public_(r),...shiftState_(db,r)},reviewNote:ot?.note||'',reviewer:ot?.reviewer?people_(db,ot.reviewer):'',name:people_(db,r.user),correction:c?public_(c):null,corrections:corrections.map(public_),
    reviews:db.Reviews.filter(h=>corrections.some(x=>x.id===h.entity)).map(h=>({...public_(h),person:people_(db,h.actor)}))};
}
function overview_(db,u,p){
  const view=p.view||'Karyawan';check_(u.roles.includes(view),'Tampilan tidak tersedia.');
  const today=localClock_(db,stamp_()).slice(0,10);
  const tasks=domainRows_(db,u,{kind:'tasks',personal:view==='Karyawan'}).filter(t=>view!=='Kepala'||allowed_(db,u,'team.view',t));
  const claims=domainRows_(db,u,{kind:'claims',personal:view==='Karyawan'});const time=domainRows_(db,u,{kind:'attendance',personal:view==='Karyawan'});
  const open=db.Attendance.find(r=>r.user===u.id&&!r.actualOut&&attVisible_(db,u,r));
  const groups=(rows,key)=>rows.reduce((a,r)=>{const k=r[key];a[k]=(a[k]||0)+1;return a;},Object.create(null));
  const projects=db.Projects.filter(x=>!x.id.startsWith('SELF/')&&projectVisible_(db,u,x)),visible=new Set(tasks.map(t=>t.id));
  const scheduled=unique_(db.Settings,'shiftStart')?.value||'';
  const daily=new Map();
  for(const r of time.filter(r=>r.day===today).sort((a,b)=>a.actualIn.localeCompare(b.actualIn))){
    const previous=daily.get(r.user);
    daily.set(r.user,{...r,mode:unique_(db.ShiftModes,r.id)?.mode||'Kantor',late:previous?previous.late:!!scheduled&&localClock_(db,r.actualIn).slice(11,16)>scheduled});
  }
  return {today,goal:has_(u,'time.self')?(unique_(db.WorkPreferences,u.id)?.goal||''):'',files:db.Files.filter(f=>has_(u,'time.self')&&f.entityType==='employee'&&f.entity===u.id).map(public_),team:Array.from(daily.values()),open:open?{...public_(open),...shiftState_(db,open)}:null,presence:new Set(time.filter(r=>r.date===today).map(r=>r.user)).size,
    overtimePending:time.filter(r=>r.overtimeStatus==='Menunggu HR').length,counts:groups(claims,'status'),recentClaims:claims.slice(0,6),
    tasks:tasks.filter(t=>t.status!=='Selesai').sort((a,b)=>a.end.localeCompare(b.end)).slice(0,8),
    blocked:tasks.filter(t=>t.status==='Terkendala').length,late:tasks.filter(t=>t.end<today&&t.status!=='Selesai').length,
    workload:groups(tasks.filter(t=>t.status!=='Selesai'),'person'),divisions:db.Divisions.map(d=>({name:d.name,total:tasks.filter(t=>t.division===d.id).length,
      done:tasks.filter(t=>t.division===d.id&&t.status==='Selesai').length})).filter(d=>d.total),projectCount:projects.length,
    recent:db.Updates.filter(h=>visible.has(h.task)).sort((a,b)=>b.stamp.localeCompare(a.stamp)).slice(0,6).map(h=>({...public_(h),name:get_(db,'Tasks',h.task).name}))};
}

function taskMetadata_(db,t){
  const m=unique_(db.TaskMetrics,t.id);
  return {...public_(t),budget:m?.budget||0,minutes:m?.minutes||0,milestone:m?.milestone===true};
}


// Booking agen OTA. Satu penerimaan penuh per booking, sejumlah penerima sesuai kontrak.
function isAgendaWrite_(action) {
  return ['bookingEdit','bookingCancel','otaPlan','otaInstallment','otaReceive','otaCheckout','otaPayout','agendaPayBill'].includes(action);
}
function agendaWriteScope_(db,u,action,p) {
  let target;
  if (['otaReceive','otaPlan'].includes(action)) target = {outlet:required_(p.outlet,100)};
  else if (action === 'agendaPayBill') target = get_(db,'Documents',p.bill);
  else {
    const booking = ['bookingEdit','bookingCancel','otaCheckout','otaInstallment'].includes(action) ? p.booking : get_(db,'OtaShares',p.share).booking;
    target = get_(db,'OtaBookings',booking);
  }
  outlet_(u,target.outlet);
  must_(db,u,'fin.post',target);
  if (!['bookingEdit','bookingCancel','otaCheckout','otaPlan'].includes(action)) must_(db,u,'fin.pay',target);
}
function financeToday_(db) {
  return formatDate(new Date(),setting_(db,'timezone'),'yyyy-MM-dd');
}
function financeDate_(db,outlet,value) {
  const date=day_(value);
  check_(date<=financeToday_(db),'Gunakan tanggal kejadian yang sudah berlangsung.');
  periodOpen_(db,outlet,date);
  return date;
}
function walletBook_(db,id){return unique_(db.WalletBooks,id)?.book || 'OPS';}
function otaWallet_(db,id,book='OTA') {
  const wallet=get_(db,'CashAccounts',id);
  check_(wallet.kind==='BANK' && walletBook_(db,id)===book && get_(db,'Accounts',wallet.account).active,'Pilih rekening bank aktif.');
  return wallet;
}
function registerReference_(db,wallet,reference,doc) {
  const normalized=reference.normalize('NFKC').trim().toUpperCase();
  const id=digest_([wallet,normalized]),old=unique_(db.FinanceRefs,id);
  check_(!old || get_(db,'Documents',old.doc).reversedBy,'Referensi transfer ini sudah dicatat pada rekening yang sama.');
  put_(db,'FinanceRefs',{id,wallet,reference,doc});
}
function otaDoc_(db,u,type,outlet,date,memo,source,wallet) {
  return {id:uid_(),number:number_(db,'DK',date),type,outlet,date,memo,source,wallet:wallet||'',
    status:'Dibukukan',version:1,revision:uid_(),creator:u.id};
}
function postFinanceDoc_(db,u,d,lines,allocations) {
  lines.forEach(l=>{
    check_(get_(db,'Accounts',l.account).active,'Akun pembukuan tidak aktif.');
    money_(l.debit,true);money_(l.credit,true);
    check_((l.debit>0)!==(l.credit>0),'Baris jurnal tidak valid.');
  });
  d.total=money_(sum_(lines.map(l=>l.debit)),false);
  check_(d.total===sum_(lines.map(l=>l.credit)),'Jurnal tidak seimbang.');
  d.journal=recordJournal_(db,u,d,{lines,allocations:allocations||[]});
  put_(db,'Documents',d);approval_(db,u,d,'Dibukukan',d.memo);
}
function otaEntry_(account,debit,credit,label) { return {account,debit,credit,label}; }
function otaReceive_(db,u,p,planOnly=false) {
  const outlet=outlet_(u,p.outlet),date=financeDate_(db,outlet,p.date);
  const number=required_(p.number,80),customer=required_(p.customer,120);
  const normalized=number.normalize('NFKC').toUpperCase();
  check_(!db.OtaBookings.some(b=>b.number.normalize('NFKC').toUpperCase()===normalized &&
    !bookingCancelled_(db,b)),'Nomor booking sudah tercatat.');
  const gross=money_(p.gross,false),expected=day_(p.expected);
  check_(Array.isArray(p.shares) && p.shares.length>=1 && p.shares.length<=30,'Masukkan 1–30 penerima.');
  const booking=uid_();
  const shares=p.shares.map(s=>{
    check_(['Vila','Merchant'].includes(s.kind),'Jenis mitra tidak valid.');
    check_(Number.isInteger(s.delay) && s.delay>=0 && s.delay<=365,'Jeda payout harus 0–365 hari.');
    return {id:uid_(),booking,kind:s.kind,name:required_(s.name,120),amount:money_(s.amount,false),delay:s.delay,due:''};
  });
  check_(shares.some(s=>s.kind==='Vila'),'Masukkan vila yang dipesan.');
  check_(sum_(shares.map(s=>s.amount))<=gross,'Total hak mitra melampaui pembayaran customer.');
  if(planOnly){
    put_(db,'OtaBookings',{id:booking,outlet,number,customer,date,expected,gross,version:1});
    shares.forEach(s=>put_(db,'OtaShares',s));
    put_(db,'BookingPlans',{id:booking,created:stamp_()});audit_(db,u,'Reservasi',booking,number);
    return {id:booking};
  }
  const wallet=otaWallet_(db,p.wallet),ref=required_(p.reference,140);
  const d=otaDoc_(db,u,'OTA_IN',outlet,date,'Pembayaran '+number+' · '+ref,booking,wallet.id);
  registerReference_(db,wallet.id,ref,d.id);
  postFinanceDoc_(db,u,d,[otaEntry_(wallet.account,gross,0,ref),otaEntry_('A2181',0,gross,number)]);
  put_(db,'OtaBookings',{id:booking,outlet,number,customer,date,expected,gross,receipt:d.id,checkout:'',closing:'',version:1});
  shares.forEach(s=>put_(db,'OtaShares',s));
  return {id:booking,doc:d.id};
}
function bookingCancelled_(db,b){const plan=unique_(db.BookingPlans,b.id);return plan?plan.status==='Dibatalkan':!!get_(db,'Documents',b.receipt).reversedBy;}
function editBooking_(db,u,action,p){
  const b=get_(db,'OtaBookings',p.booking),plan=unique_(db.BookingPlans,b.id);
  version_(b,p);check_(plan&&!bookingCancelled_(db,b)&&!b.closing,'Reservasi sudah ditutup atau dibatalkan.');
  periodOpen_(db,b.outlet,b.date);
  check_(!db.Documents.some(d=>d.type==='OTA_CLOSE'&&d.source===b.id),'Reservasi dengan riwayat check-out dikoreksi melalui pembalikan.');
  if(action==='bookingCancel'){
    check_(receivedBooking_(db,b)===0,'Balik penerimaan customer terlebih dahulu.');
    const reason=required_(p.reason,450);put_(db,'BookingPlans',{id:b.id,status:'Dibatalkan',reason});
    audit_(db,u,'Batalkan reservasi',b.id,reason);
  }else{
    const expected=day_(p.expected),customer=required_(p.customer,120),gross=money_(p.gross,false);
    const parts=db.OtaShares.filter(s=>s.booking===b.id);check_(Array.isArray(p.shares)&&p.shares.length===parts.length,'Periksa daftar mitra.');
    const rows=parts.map(s=>{const v=p.shares.find(r=>r.id===s.id);check_(v&&Number.isInteger(v.delay)&&v.delay>=0&&v.delay<=365,'Periksa jadwal mitra.');
      return {id:s.id,name:required_(v.name,120),amount:money_(v.amount,false),delay:v.delay};});
    check_(sum_(rows.map(s=>s.amount))<=gross&&receivedBooking_(db,b)<=gross,'Nilai booking di bawah hak mitra atau dana yang sudah masuk.');
    rows.forEach(s=>put_(db,'OtaShares',s));put_(db,'OtaBookings',{id:b.id,expected,customer,gross});
    audit_(db,u,'Edit reservasi',b.id,JSON.stringify({expected,customer,gross,shares:rows}));
  }
  put_(db,'OtaBookings',{id:b.id,version:b.version+1});return {id:b.id};
}
function receivedBooking_(db,b){
  return sum_(db.Documents.filter(d=>d.type==='OTA_IN'&&d.source===b.id&&!d.reversedBy).map(d=>d.total));
}
function bookingInstallment_(db,u,p){
  const b=get_(db,'OtaBookings',p.booking);version_(b,p);
  const date=financeDate_(db,b.outlet,p.date),amount=money_(p.amount,false);
  check_(!b.closing && !bookingCancelled_(db,b) && date>=b.date,'Periksa status dan tanggal reservasi.');
  check_(amount<=b.gross-receivedBooking_(db,b),'Nominal melebihi sisa pembayaran customer.');
  const wallet=otaWallet_(db,p.wallet),ref=required_(p.reference,140);
  const d=otaDoc_(db,u,'OTA_IN',b.outlet,date,'Terima '+b.number+' · '+ref,b.id,wallet.id);
  registerReference_(db,wallet.id,ref,d.id);
  postFinanceDoc_(db,u,d,[otaEntry_(wallet.account,amount,0,ref),otaEntry_('A2181',0,amount,b.number)]);
  put_(db,'OtaBookings',{id:b.id,receipt:b.receipt||d.id,version:b.version+1});
  return {id:b.id,doc:d.id};
}
function otaDue_(date,days) {
  return new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
}
function otaCheckout_(db,u,p) {
  const b=get_(db,'OtaBookings',p.booking),date=financeDate_(db,b.outlet,p.date);
  version_(b,p);
  check_(!b.closing && !bookingCancelled_(db,b),'Booking sudah ditutup atau dibatalkan.');
  check_(receivedBooking_(db,b)===b.gross,'Lunasi pembayaran customer sebelum membukukan pembagian.');
  check_(db.Documents.filter(d=>d.source===b.id && d.type==='OTA_IN').every(d=>(d.reversedBy?get_(db,'Documents',d.reversedBy).date:d.date)<=date),'Penerimaan atau koreksi melewati tanggal check-out.');
  const previous=db.Documents.filter(d=>d.type==='OTA_CLOSE'&&d.source===b.id&&d.reversedBy);
  check_(date>=b.date && previous.every(d=>get_(db,'Documents',d.reversedBy).date<=date),'Tanggal mendahului penerimaan atau koreksi terakhir.');
  const shares=db.OtaShares.filter(s=>s.booking===b.id);
  const lines=[otaEntry_('A2181',b.gross,0,b.number)];
  for (const s of shares) {
    const due=day_(p.dates?.[s.id] || otaDue_(date,s.delay));
    check_(due>=date,'Jatuh tempo mendahului check-out.');
    put_(db,'OtaShares',{id:s.id,due});
    lines.push(otaEntry_('A2182',0,s.amount,s.kind+' · '+s.name));
  }
  const commission=b.gross-sum_(shares.map(s=>s.amount));
  if (commission) lines.push(otaEntry_('A4171',0,commission,'Komisi '+b.number));
  const d=otaDoc_(db,u,'OTA_CLOSE',b.outlet,date,'Check-out '+b.number,b.id);
  postFinanceDoc_(db,u,d,lines);
  put_(db,'OtaBookings',{id:b.id,checkout:date,closing:d.id,version:b.version+1});
  return {id:b.id,doc:d.id};
}
function otaPayout_(db,u,p) {
  const s=get_(db,'OtaShares',p.share),b=get_(db,'OtaBookings',s.booking);
  const date=financeDate_(db,b.outlet,p.date),amount=money_(p.amount,false);
  version_(b,p);
  check_(b.closing && date>=b.checkout,'Konfirmasikan check-out dan periksa tanggal transfer.');
  const history=db.Documents.filter(d=>d.type==='OTA_PAY' && d.source===s.id);
  check_(history.every(d=>(d.reversedBy?get_(db,'Documents',d.reversedBy).date:d.date)<=date),'Tanggal mendahului mutasi payout sebelumnya.');
  const paid=sum_(history.filter(d=>!d.reversedBy).map(d=>d.total));
  check_(amount<=s.amount-paid,'Pembayaran melampaui sisa hak mitra.');
  const wallet=otaWallet_(db,p.wallet),ref=required_(p.reference,140);
  const d=otaDoc_(db,u,'OTA_PAY',b.outlet,date,'Payout '+s.name+' · '+b.number+' · '+ref,s.id,wallet.id);
  registerReference_(db,wallet.id,ref,d.id);
  postFinanceDoc_(db,u,d,[otaEntry_('A2182',amount,0,s.name),otaEntry_(wallet.account,0,amount,ref)]);
  put_(db,'OtaBookings',{id:b.id,version:b.version+1});
  return {id:b.id,doc:d.id};
}
function agendaPayBill_(db,u,p) {
  const bill=get_(db,'Documents',p.bill);
  version_(bill,p);
  check_(invoiceSide_(bill.type)==='AP' && bill.status==='Dibukukan' && !bill.reversedBy,'Tagihan perlu dibukukan sebelum dibayar.');
  const wallet=otaWallet_(db,p.wallet,'OPS'),date=financeDate_(db,bill.outlet,p.date);
  const amount=money_(p.amount,false),ref=required_(p.reference,140);
  const applied=sum_(db.Allocations.filter(a=>a.bill===bill.id).map(a=>a.amount));
  check_(p.balance===bill.total-applied,'Sisa tagihan berubah. Buka kembali Timeline Finance.');
  const d=otaDoc_(db,u,'PAY',bill.outlet,date,'Bayar '+bill.number+' · '+ref,'',wallet.id);
  d.party=bill.party;
  const line={id:uid_(),doc:d.id,revision:d.revision,seq:1,bill:bill.id,amount,label:ref};
  const plan=postings_(db,d,[line]);
  registerReference_(db,wallet.id,ref,d.id);put_(db,'DocLines',line);
  postFinanceDoc_(db,u,d,plan.lines,plan.allocations);
  return {id:bill.id,doc:d.id};
}
function reverseOta_(db,u,d,p) {
  const share=d.type==='OTA_PAY'?get_(db,'OtaShares',d.source):null;
  const b=get_(db,'OtaBookings',share?share.booking:d.source);
  financeDate_(db,b.outlet,p.date);
  if (d.type==='OTA_IN') check_(!b.closing,'Balik alokasi check-out lebih dahulu.');
  const shareIds=new Set(db.OtaShares.filter(s=>s.booking===b.id).map(s=>s.id));
  const children=db.Documents.filter(row=>
    (d.type==='OTA_CLOSE' && row.type==='OTA_PAY' && shareIds.has(row.source)) ||
    (d.type==='OTA_IN' && row.type==='OTA_CLOSE' && row.source===b.id));
  check_(children.every(row=>row.reversedBy && get_(db,'Documents',row.reversedBy).date<=p.date),
    'Balik transaksi terkait terlebih dahulu, sesuai urutan tanggal.');
  if (share) must_(db,u,'fin.pay',b);
  const result=reverse_(db,u,p);
  const patch=d.type==='OTA_CLOSE'?{closing:'',checkout:''}:{};
  put_(db,'OtaBookings',{id:b.id,...patch,version:b.version+1});
  return result;
}
function otaDetail_(db,u,id) {
  const b=get_(db,'OtaBookings',id);outlet_(u,b.outlet);
  const shares=db.OtaShares.filter(s=>s.booking===id);
  const ids=new Set(shares.map(s=>s.id));
  const docs=db.Documents.filter(d=>d.type.startsWith('OTA_') && (d.source===id || ids.has(d.source)));
  const paid=paidByShare_(docs);
  const gross=b.gross,shareTotal=sum_(shares.map(s=>s.amount));
  return {booking:public_(b),editable:!!unique_(db.BookingPlans,b.id)&&!b.closing&&!docs.some(d=>d.type==='OTA_CLOSE'),received:receivedBooking_(db,b),cancelled:bookingCancelled_(db,b),
    commission:gross-shareTotal,shares:shares.map(s=>({...public_(s),paid:paid.get(s.id)||0,balance:s.amount-(paid.get(s.id)||0)})),
    docs:docs.map(d=>({id:d.id,number:d.number,date:d.date,memo:d.memo,total:d.total,reversedBy:d.reversedBy||''}))};
}
function financePage_(rows,page) {
  const size=25,count=rows.length;
  page=Math.min(Math.max(1,Number.isSafeInteger(page)?page:1),Math.max(1,Math.ceil(count/size)));
  return {rows:rows.slice((page-1)*size,page*size),count,page,size};
}
function otaBookings_(db,u,p) {
  const outlets=scope_(u,p.outlet),query=clean_(p.search,120).toLowerCase();
  const shares=new Map();
  for (const s of db.OtaShares) {
    if(!shares.has(s.booking))shares.set(s.booking,[]);
    shares.get(s.booking).push(s);
  }
  const docs=new Map(db.Documents.map(d=>[d.id,d]));
  const rows=db.OtaBookings.filter(b=>outlets.includes(b.outlet)).map(b=>{
    const parts=shares.get(b.id)||[],names=parts.map(s=>s.name).join(', ');
    return {...public_(b),partners:names,shareTotal:sum_(parts.map(s=>s.amount)),received:receivedBooking_(db,b),cancelled:bookingCancelled_(db,b)};
  }).filter(b=>(b.number+' '+b.customer+' '+b.partners).toLowerCase().includes(query))
    .sort((a,b)=>b.date.localeCompare(a.date)||a.number.localeCompare(b.number));
  return financePage_(rows,p.page);
}
function paidByShare_(documents){
  const paid=new Map();
  for(const d of documents)if(d.type==='OTA_PAY' && !d.reversedBy)paid.set(d.source,sum_([paid.get(d.source)||0,d.total]));
  return paid;
}
function agendaList_(db,u,p) {
  const today=financeToday_(db),outlets=scope_(u,p.outlet),docs=new Map(db.Documents.map(d=>[d.id,d]));
  const bookings=new Map(db.OtaBookings.filter(b=>outlets.includes(b.outlet)&&!bookingCancelled_(db,b) && (receivedBooking_(db,b)>0 || b.closing)).map(b=>[b.id,b]));
  const payments=paidByShare_(db.Documents),allocations=new Map(),rows=[];
  for(const a of db.Allocations)allocations.set(a.bill,sum_([allocations.get(a.bill)||0,a.amount]));
  for(const s of db.OtaShares){
    const b=bookings.get(s.booking);
    if(b)rows.push({kind:'Payout '+s.kind,id:s.id,booking:b.id,number:b.number,name:s.name,due:b.closing?s.due:otaDue_(b.expected,s.delay),
      amount:s.amount,balance:s.amount-(payments.get(s.id)||0),version:b.version,posted:!!b.closing,outlet:b.outlet});
  }
  const suppliers=new Map(db.Suppliers.map(s=>[s.id,s.name]));
  for(const d of docs.values()){
    if(invoiceSide_(d.type)!=='AP'||!outlets.includes(d.outlet)||d.status==='Dibatalkan'||d.reversedBy)continue;
    rows.push({kind:'Operasional',id:d.id,booking:'',number:d.number,name:suppliers.get(d.party)||d.memo,
      memo:d.memo,due:d.due,amount:d.total,balance:d.total-(allocations.get(d.id)||0),version:d.version,
      posted:d.status==='Dibukukan',outlet:d.outlet});
  }
  const query=clean_(p.search,120).toLowerCase();
  const filtered=rows.filter(r=>(r.name+' '+r.number+' '+(r.memo||'')+' '+r.kind).toLowerCase().includes(query));
  const counts={planned:0,late:0,today:0,next:0,done:0};
  for(const r of filtered){
    r.bucket=r.booking&&!r.posted?'planned':r.balance===0?'done':r.due<today?'late':r.due===today?'today':'next';
    counts[r.bucket]++;
  }
  const open=filtered.filter(r=>r.bucket!=='done');
  open.sort((a,b)=>Number(a.bucket==='planned')-Number(b.bucket==='planned')||a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
  if (p.summaryOnly) return {today,counts,rows:open.slice(0,4)};
  const tab=p.bucket||'open';
  check_(['open','planned','late','today','next','done'].includes(tab),'Filter timeline tidak valid.');
  const chosen=tab==='open'?open:filtered.filter(r=>r.bucket===tab).sort((a,b)=>a.due.localeCompare(b.due)||a.number.localeCompare(b.number));
  return {...financePage_(chosen,p.page),today,counts};
}

function bankCandidates_(db,row) {
  const ledger=rawLedger_(db,{outlets:[row.outlet],to:row.date}),account=get_(db,'CashAccounts',row.wallet).account;
  const used=new Set(db.BankStatements.filter(s=>s.line&&s.id!==row.id).map(s=>s.line));
  return ledger.filter(l=>l.date===row.date && l.account===account &&
    l[row.direction==='Masuk'?'debit':'credit']===row.amount && !used.has(l.id));
}
function bankOp_(db,u,action,p){
  if(action==='bankRecord'){
    const outlet=outlet_(u,p.outlet), wallet=get_(db,'CashAccounts',p.wallet);
    const date=day_(p.date),reference=required_(p.reference,140),amount=money_(p.amount,false);
    check_(wallet.kind==='BANK' && date<=financeToday_(db) && ['Masuk','Keluar'].includes(p.direction),'Pilih rekening bank, tanggal dan arah mutasi.');
    const id=digest_([wallet.id,reference.normalize('NFKC').toUpperCase()]);
    check_(!unique_(db.BankStatements,id),'Referensi mutasi ini sudah ada.');
    put_(db,'BankStatements',{id,outlet,wallet:wallet.id,date,reference,direction:p.direction,amount,actor:u.id,stamp:stamp_()});
    audit_(db,u,'Catat rekening koran',id,reference);return {id};
  }
  const row=get_(db,'BankStatements',p.statement);outlet_(u,row.outlet);
  if(action==='bankUnmatch'){
    check_(row.line && p.line===row.line,'Pasangan jurnal sudah berubah.');
    const reason=required_(p.reason,350);
    put_(db,'BankStatements',{id:row.id,line:'',actor:u.id,stamp:stamp_()});audit_(db,u,'Batalkan pencocokan',row.id,reason);
    return {id:row.id};
  }
  check_(!row.line && bankCandidates_(db,row).some(l=>l.id===p.line),'Pencocokan berubah. Periksa kembali tanggal, rekening dan nominal.');
  put_(db,'BankStatements',{id:row.id,line:p.line,actor:u.id,stamp:stamp_()});
  audit_(db,u,'Cocokkan rekening koran',row.id,p.line);return {id:row.id};
}
function bankReview_(db,u,p){
  if(p.statement){
    const row=get_(db,'BankStatements',p.statement);outlet_(u,row.outlet);
    return {row:public_(row),candidates:bankCandidates_(db,row)};
  }
  const f=between_(db,u,p),rows=db.BankStatements.filter(s=>f.outlets.includes(s.outlet)&&s.date>=f.from&&s.date<=f.to&&(!p.wallet||s.wallet===p.wallet)).sort((a,b)=>b.date.localeCompare(a.date));
  return financePage_(rows.map(public_),p.page);
}


// Master akun Accurate. Jurnal dan saldo awal tidak ditulis oleh impor ini.
function canImportAccounts_(u) {
  return u.rules.some(rule => rule.scope === 'all' && rule.division === '*' && rule.outlet === '*' &&
    ((rule.role === 'Owner' && rule.action === 'cms') || (rule.role === 'Finance' && rule.action === 'fin.master')));
}

function accurateWorkbook_(base64) {
  check_(typeof base64 === 'string' && base64.length > 0 && base64.length <= 1400000, 'Pilih file .xlsx maksimal 1 MB.');
  const xml=workbookReader(base64);
  const children=(n,name)=>Array.from(n?.childNodes||[]).filter(e=>e.nodeType===1 && e.localName===name);
  const child=(n,name)=>children(n,name)[0];
  const attr=(n,name)=>n.getAttribute(name)||'';
  const wb = xml('xl/workbook.xml');
  const sheet = children(child(wb, 'sheets'), 'sheet').find(s => attr(s, 'name').trim().toLowerCase() === 'daftar akun');
  check_(sheet, 'Sheet Daftar Akun tidak ditemukan.');
  const relId = Array.from(sheet.attributes).find(a=>a.localName==='id')?.value;
  const rel = children(xml('xl/_rels/workbook.xml.rels'), 'Relationship').find(r => relId && attr(r, 'Id') === relId);
  const target = rel && attr(rel, 'Target').replace(/^\/?xl\//, '');
  check_(rel && !attr(rel, 'TargetMode') && /^worksheets\/[\w.-]+\.xml$/.test(target), 'Referensi sheet Accurate tidak valid.');
  const text = node => {
    if (!node) return '';
    const plain = child(node, 't');
    return plain ? plain.textContent : children(node, 'r').map(run => child(run, 't')?.textContent || '').join('');
  };
  const strings = xml.has('xl/sharedStrings.xml') ? children(xml('xl/sharedStrings.xml'), 'si').map(text) : [];
  const rows = children(child(xml('xl/' + target), 'sheetData'), 'row');
  check_(rows.length > 1 && rows.length <= 1501, 'Daftar Akun harus berisi 1–1.500 akun.');
  const grid = rows.map(row => {
    const values = {};
    for (const cell of children(row, 'c')) {
      const col = attr(cell, 'r').match(/^([A-Z]+)\d+$/)?.[1];
      if (!col) continue;
      const raw = child(cell, 'v')?.textContent || '';
      const type = attr(cell, 't');
      if (type === 's') check_(/^\d+$/.test(raw) && Number(raw) < strings.length, 'Indeks teks Excel tidak valid.');
      values[col] = (type === 's' ? strings[Number(raw)] : type === 'inlineStr' ? text(child(cell, 'is')) : raw).trim();
    }
    return values;
  });
  const header = Object.fromEntries(Object.entries(grid.shift()).map(([key,v]) => [v.toLowerCase(),key]));
  for (const key of ['kode perkiraan','nama','tipe akun','akun induk','mata uang']) check_(header[key], 'Kolom Accurate belum lengkap: ' + key);
  const list = [];
  let opening = 0;
  for (const row of grid) {
    const get = k => row[header[k]] || '';
    if (!Object.values(row).some(Boolean)) continue;
    list.push({code:get('kode perkiraan'), name:get('nama'), type:get('tipe akun'), parent:get('akun induk'), currency:get('mata uang')});
    if (get('saldo awal') !== '') opening++;
  }
  check_(list.length, 'Daftar akun kosong.');
  return {list, opening};
}

function accuratePlan_(db, file) {
  const {list,opening} = file;
  const groups = {BANK:'ASET',OCAS:'ASET',FASS:'ASET',DEPR:'ASET',INTR:'ASET',AREC:'ASET',OASS:'ASET',
    APAY:'KEWAJIBAN',OCLY:'KEWAJIBAN',LTLY:'KEWAJIBAN',EQTY:'EKUITAS',REVE:'PENDAPATAN',OINC:'PENDAPATAN',COGS:'HPP',EXPS:'BEBAN',OEXP:'BEBAN'};
  const codes = new Map(), parents = new Set();
  for (const r of list) {
    check_(/^[0-9][0-9.-]{0,19}$/.test(r.code) && !codes.has(r.code), 'Kode kosong, tidak valid atau ganda: ' + r.code);
    check_(r.name && r.name.length <= 120 && Object.prototype.hasOwnProperty.call(groups,r.type) && r.currency === 'IDR', 'Nama, tipe, atau mata uang tidak didukung pada ' + r.code);
    codes.set(r.code,r);
    if (r.parent) parents.add(r.parent);
  }
  for (const row of list) {
    let parent = row.parent;
    const seen = new Set([row.code]);
    while (parent) {
      check_(!seen.has(parent) && codes.has(parent), 'Induk hilang atau berulang pada ' + row.code);
      seen.add(parent);
      parent = codes.get(parent).parent;
    }
  }
  // Padanan semantik ke ID bawaan. Cabang/bank/kategori kas generik tetap terpisah.
  const aliases = new Map(Object.entries({'AREC|piutang usaha idr':'A1104','APAY|utang usaha idr':'A2101','APAY|hutang usaha idr':'A2101',
    'INTR|persediaan':'A1105','REVE|penjualan':'A4101','COGS|beban pokok penjualan':'A5101','EXPS|beban listrik':'A6101','EQTY|laba ditahan':'A3201'}));
  const norm = s => s.trim().replace(/\s+/g,' ').toLowerCase();
  const seeds = new Map(seed_('','','Asia/Jakarta',false).Accounts.map(a=>[a.id,a]));
  const current = new Map(db.Accounts.map(a=>[a.id,a]));
  const original = db.Settings.filter(s=>s.id.startsWith('accurate.account.'));
  const linked = new Map(original.map(s=>[JSON.parse(s.value).code,s.id.slice('accurate.account.'.length)]));
  const claimed = new Set(), writes = [], meta = [], rows = [], moves = [];
  let same = 0, reused = 0, added = 0;
  for (const r of list) {
    const parent = parents.has(r.code), group = groups[r.type];
    const normal = r.type === 'DEPR' ? 'K' :
      r.type === 'REVE' && /^(diskon|retur) penjualan\b/i.test(r.name) ? 'D' :
      ['ASET','BEBAN','HPP'].includes(group) ? 'D' : 'K';
    const info = {code:r.code,name:r.name,type:r.type,parent:r.parent,currency:r.currency,header:parent};
    const prior = linked.get(r.code);
    const alias = parent ? null : aliases.get(r.type+'|'+norm(r.name));
    const id = prior || (alias && current.has(alias) ? alias : 'ACC-'+r.code);
    check_(!claimed.has(id),'Lebih dari satu akun menunjuk padanan yang sama: '+r.code);
    claimed.add(id);
    const old = current.get(id);
    let action;
    if (prior) {
      const oldSource = unique_(db.Settings,'accurate.account.'+id);
      check_(old && old.code === r.code && oldSource.value === JSON.stringify(info), 'Definisi akun sebelumnya berbeda pada '+r.code+'. Periksa master sebelum mengimpor revisi.');
      action = 'Sudah ada'; same++;
    } else {
      if (old) {
        const seed = seeds.get(id);
        check_(alias && seed && old.code===seed.code && old.name===seed.name && old.group===group && old.normal===normal,
          'Padanan akun '+r.code+' bertabrakan dengan master yang telah disunting. Periksa '+id+'.');
        action = 'Hubungkan'; reused++;
      } else { action = 'Tambah'; added++; }
      const next = {id,code:r.code,name:r.name,group,normal,active:old ? old.active : !parent};
      writes.push(next);
      meta.push({id:'accurate.account.'+id,value:JSON.stringify(info)});
    }
    rows.push({code:r.code,name:r.name,type:r.type,parent:r.parent,kind:parent?'Induk':'Rincian',action,old:old?.code || ''});
  }
  for (const old of db.Accounts) {
    if (claimed.has(old.id) || !codes.has(old.code)) continue;
    const seed = seeds.get(old.id);
    check_(seed && seed.code===old.code && seed.name===old.name && seed.group===old.group && seed.normal===old.normal,
      'Kode '+old.code+' sudah dipakai akun lain ('+old.name+'). Impor dibatalkan.');
    const code = 'RK-'+old.code;
    writes.push({...old,code}); moves.push({old:old.code,code,name:old.name});
  }
  const finalCodes = new Set(), projected = new Map(current);
  for (const w of writes) projected.set(w.id,w);
  for (const row of projected.values()) {
    check_(!finalCodes.has(row.code),'Kode akhir akan ganda: '+row.code+'. Impor dibatalkan.'); finalCodes.add(row.code);
  }
  const summary = {total:rows.length,parents:parents.size,opening,added,reused,same,moves,rows};
  // Tolak pratinjau lama bila rencana dampak berubah sebelum klik simpan.
  summary.signature = digest_(summary);
  return {summary,writes,meta};
}

function accurateImport_(db,u,p,apply) {
  check_(canImportAccounts_(u),'Impor akun memerlukan Owner atau Finance dengan akses master seluruh perusahaan.');
  const plan = accuratePlan_(db,accurateWorkbook_(p.file));
  if (!apply) return plan.summary;
  check_(p.signature===plan.summary.signature,'Master berubah. Buat pratinjau baru.');
  for (const account of plan.writes) put_(db,'Accounts',account);
  for (const row of plan.meta) put_(db,'Settings',row);
  const {total,added,reused,same,moves} = plan.summary;
  const result = {total,added,reused,same,moved:moves.length};
  if (plan.writes.length) audit_(db,u,'Impor master akun Accurate','Accounts',JSON.stringify(result));
  return result;
}
