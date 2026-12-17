import {mount,unmount} from 'svelte';
import {actionSucceeded, clearFeedback, showFeedback} from './actionFeedback.js';
import Kanban from './Kanban.svelte';
import Wiki from './Wiki.svelte';
import WikiForm from './WikiForm.svelte';
let pageComponent=null,wikiEditor=null;
import {client,invoke} from './supabase.js';
import {rooms} from './stores.js';


'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rp=n=>'Rp'+new Intl.NumberFormat('id-ID').format(n||0);
const sections={wiki:['Wiki','▤'],home:['Ringkasan','◫'],agenda:['Jadwal Pembayaran','◷'],bookings:['Booking & Mitra','▤'],operating:['Operasional Perusahaan','▥'],attendance:['Absensi','◷'],tasks:['Tugas & Proyek','▦'],reviewQueue:['Review untuk saya','✓'],claims:['Reimburse','▣'],docs:['Transaksi','≡'],sales:['Penjualan','↗'],purchases:['Pembelian','↙'],cash:['Kas & Bank','⇄'],reconcile:['Rekonsiliasi Bank','≋'],approvals:['Persetujuan','✓'],accounting:['Akuntansi','▤'],reports:['Laporan','▥'],settings:['Pengaturan','⚙']};
const reportNames={bookingCash:'Mutasi dana booking',accounts:'Daftar Akun',journal:'Jurnal Umum',ledger:'Buku Besar',trial:'Neraca Saldo',profit:'Laba Rugi',balance:'Neraca',cash:'Mutasi Kas/Bank',ar:'Umur Piutang',ap:'Umur Utang',periods:'Tutup Periode'};
let ctx,section='home',report='trial',page=1,search='',statusFilter='',account='',epoch=0,currentDetail=null;
const pending=new Map();
const has=a=>ctx?.profile.actions.includes(a);
const finance=()=>has('fin.post');
const writer=()=>has('fin.draft');
let primaryRole='',sessionToken='';
const outletName=id=>ctx.outlets.find(o=>o.id===id)?.name||id;
const accountName=id=>{const a=ctx.accounts.find(a=>a.id===id);return a?a.code+' · '+a.name:id;};
const opt=(v,name,selected)=>'<option value="'+esc(v)+'"'+(String(v)===String(selected)?' selected':'')+'>'+esc(name)+'</option>';
const options=(arr,sel,key='id',label='name')=>arr.map(x=>opt(x[key],x[label],sel)).join('');
const button=(text,act,id='',cls='secondary')=>'<button type="button" class="'+cls+'" data-act="'+esc(act)+'" data-id="'+esc(id)+'">'+esc(text)+'</button>';
const field=(title,html)=>'<label>'+esc(title)+html+'</label>';
const input=(name,value='',type='text',attrs='')=>'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'>';
const empty=text=>'<p class="empty">'+esc(text)+'</p>';
const filt=()=>({from:$('fromFilter').value,to:$('toFilter').value,outlet:$('outletFilter').value});
async function rpc(action,p={}) {
  const generation=roomGeneration;
  const feedback = Boolean(p.requestId) || action === 'inviteEmployee';
  try {
    const value=await invoke(action,p,room?.id||'');
    if(generation!==roomGeneration) throw Error('Ruang kerja sudah berganti.');
    if(feedback)actionSucceeded(action,p,value);
    return value;
  } catch(e) {
    const m=(e.message||String(e)).replace(/^(Exception: |Error: )+/,'');
    if(generation===roomGeneration){
      if(feedback)showFeedback(m, 'error');
      if(m.includes('SESI:'))signedOut(m);
      else if(m.includes('ABSEN_HARI_INI'))login();
    }
    throw Error(m);
  }
}
function roomPreference(value) {
  if (!sessionToken) return '';
  const key = 'rk.activeRoom.' + sessionToken;
  try {
    if (value === undefined) return sessionStorage.getItem(key) || '';
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    // Room selection still works when browser storage is unavailable.
  }
  return '';
}
function signedOut(message=''){
  roomPreference('');
  resetNotices();stopOnline();
  roomGeneration++;room=null;roomEntry=null;$('roomPicker').hidden=true;if($('dailyGate').open)$('dailyGate').close();epoch++;sessionToken='';$('inspector').innerHTML='';currentDetail=null;currentWork=null;cms={};workOpts={};$('dialogBody').innerHTML='';$('dialogTitle').textContent='';closeModal();$('shell').hidden=true;$('gate').hidden=false;$('gateText').textContent=message;pending.clear();ctx=null;$('body').innerHTML='';$('printArea').innerHTML='';
  clearFeedback();
}

async function change(action,p){
  const signature=JSON.stringify([action,p]);let requestId=pending.get(signature);
  if(!requestId){requestId=(crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join(''));pending.set(signature,requestId);}
  const result=await rpc(action,{...p,requestId});pending.delete(signature);
  if(room && ['clockIn','clockOut','startOvertime','reviewOvertime','taskUpdate','taskDecision','claimSubmit','claimReview','claimAccrue','claimPay','otaCheckout','otaPayout','reverse'].includes(action))refreshNotices();
  return result;
}
function notice(msg=''){ $('message').textContent=msg; }
function modal(title,html){if(wikiEditor){unmount(wikiEditor);wikiEditor=null;}if($('dialog').open&&$('dialog').dataset?.kind==='inspect')$('dialog').close();if($('dialog').dataset)$('dialog').dataset.kind='edit';$('dialogTitle').textContent=title;$('dialogBody').innerHTML=html;$('dialogError').textContent='';if(!$('dialog').open)$('dialog').showModal();}
let selectionSeq=0;
function closeModal(){if(wikiEditor){unmount(wikiEditor);wikiEditor=null;}selectionSeq++;if($('dialog').open)$('dialog').close();}
async function guarded(fn,el){
  if(el?.disabled)return;
  if(el)el.disabled=true;
  try {await fn();}catch(e){const msg=e.message||String(e);if($('dialog').open)$('dialogError').textContent=msg;else notice(msg);}
  finally{if(el)el.disabled=false;}
}
function download(name,blob){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function tableFilter(){return {...filt(),section,report:section==='operating'?'operatingCash':['accounting','reports'].includes(section)?report:'',page,search,status:statusFilter,account};}
function roleLabel(id, stored=ctx?.profile?.roleNames?.[id]){
  if(stored && stored!==id)return stored;
  return ({Owner:'Master',Karyawan:'Staf',Kepala:'Kepala Divisi'})[id]||id;
}
function profileRoles(){
  const roles=ctx.profile.roles;
  return roles.filter(r=>r!=='Karyawan'||roles.length===1).map(r=>roleLabel(r));
}
let room=null, roomEntry=null,roomGeneration=0;
function clearRoom(){
  resetNotices();stopOnline();
  ++roomGeneration;++epoch;closeModal();closeNavFlyout();foldedGroups.clear();closeMobileMenu();room=null;ctx=null;primaryRole='';
  workOpts={};workQ={};cms={};currentWork=null;currentDetail=null;editorState=null;otaUnit='';visibleTeam=[];
  $('shell').hidden=true;
  for(const id of ['navigation','actions','body','inspector','printArea','dialogBody'])$(id).innerHTML='';
}
async function login(){
  if(!sessionToken)return;
  clearRoom();
  const generation=roomGeneration;
  try{
    const entry=await rpc('workspaceEntry');
    if(generation!==roomGeneration)return;
    roomEntry=entry;
    $('gate').hidden=true;$('roomPicker').hidden=false;
    $('roomName').textContent=entry.name+' · '+entry.email;
    $('roomStatus').textContent='';
    rooms.set(entry.rooms);
    const d=$('dailyGate');
    if(entry.gate.required){
      const g=entry.gate;
      $('dailyDay').textContent=idDate(g.today)+' · '+g.timezone;
      $('dailyNote').textContent=g.open?'Shift sebelumnya masih terbuka. Catat pulang untuk shift itu, lalu absen masuk untuk hari ini.':'Catat jam masuk untuk membuka ruang kerja hari ini.';
      $('dailyOvertime').hidden=!g.canStartOvertime;
      if(g.canStartOvertime)$('dailyNote').textContent='Shift sebelumnya masih terbuka. Mau mulai lembur atau langsung absen pulang?';
      $('dailyFields').hidden=!!g.open;
      $('dailyUnit').innerHTML=options(g.units);
      $('dailyError').textContent=g.units.length?'':'Hubungi Master untuk mengaktifkan izin absensi dan unit kerjamu.';
      $('dailySubmit').textContent=g.open?'Absen Pulang shift sebelumnya':'Absen Masuk';
      $('dailySubmit').disabled=!g.units.length;
      if(!d.open)d.showModal();
    } else {
      if (d.open) d.close();
      const previous = roomPreference();
      if (previous && entry.rooms.some(item => item.id === previous)) {
        await enterRoom(previous);
      } else {
        roomPreference('');
        $('roomCards').querySelector?.('button')?.focus();
      }
    }
  }catch(e){if(generation===roomGeneration)signedOut(e.message);}
}
async function enterRoom(id){
  const selected=roomEntry?.rooms.find(r=>r.id===id);
  if(!selected || roomEntry.gate.required)return;
  const generation=++roomGeneration;
  room=selected;
  try{
    const data=await rpc('bootstrap');
    if(generation!==roomGeneration)return;
    ctx=data;primaryRole=selected.role;
    $('company').textContent=ctx.company;$('profileRole').textContent=ctx.profile.name;
    $('profileEmail').textContent=ctx.profile.email;$('avatar').textContent=ctx.profile.name.slice(0,1).toUpperCase();
    $('profileJob').textContent=selected.label;$('shell').dataset.tone=selected.tone;
    $('outletFilter').innerHTML=opt('','Semua unit yang diizinkan')+options(ctx.outlets.filter(o=>ctx.finOutlets.includes(o.id)));
    $('fromFilter').value=ctx.today.slice(0,7)+'-01';$('toFilter').value=ctx.today;
    $('roomPicker').hidden=true;$('shell').hidden=false;
    paintNotices(data.notices);
    startOnline(data.online,data.profile.id,selected.label);
    roomPreference(selected.id);
    await navigate('home');
  } catch(e) {
    if (generation === roomGeneration) {
      roomPreference('');
      clearRoom();
      $('roomPicker').hidden = false;
      $('roomStatus').textContent = e.message;
    }
  }
}
$('roomCards').onclick=e=>{const el=e.target.closest('[data-room]');if(el)enterRoom(el.dataset.room);};
$('switchRoom').onclick=()=>{
  roomPreference('');
  login();
};
$('dailyGate').oncancel=e=>e.preventDefault();
$('dailyOvertime').onclick=()=>guarded(async()=>{
  try{await change('startOvertime',{id:roomEntry.gate.open});await login();}
  catch(error){$('dailyError').textContent=error.message;}
},$('dailyOvertime'));
$('dailySubmit').onclick=async()=>{
  const el=$('dailySubmit');if(el.disabled)return;el.disabled=true;$('dailyError').textContent='';
  try{
    const open=roomEntry.gate.open;
    if(open)await change('clockOut',{id:open,withOvertime:roomEntry.gate.inOvertime});
    else await change('clockIn',{outlet:$('dailyUnit').value,mode:$('dailyMode').value});
    await login();
  }catch(e){$('dailyError').textContent=e.message;}
  finally{el.disabled=!!roomEntry?.gate.required && !roomEntry.gate.units.length;}
};
function visibleMenus(){
  return Object.keys(sections).filter(k=>{
    if(k==='home'||k==='wiki')return true;
    if(k==='reviewQueue')return !!ctx.reviewInbox;
    if(room.division && k!=='tasks')return false;
    if(k==='attendance')return ['time.self','time.read','time.review'].some(has);
    if(k==='tasks' && room.id==='Finance')return false;
    if(k==='tasks')return ['task.read','task.manage','task.update'].some(has);
    if(k==='claims')return ctx.profile.actions.some(a=>a.startsWith('claim.'));
    if(k==='settings')return has('cms');
    return has('fin.read')&&(k!=='approvals'||finance());
  });
}
function roomMenuLabel(k){
  if(k==='claims')return ({Karyawan:'Reimburse saya',Finance:'Pembayaran reimburse',HR:'Review reimburse'})[room.id]||'Reimburse';
  return sections[k][0];
}
const navDrawing={
  home:'M3 13V4h8v9z M14 9V4h7v5z M14 12h7v8h-7z M3 16h8v4H3z',
  clock:'M12 3a9 9 0 1 1-.01 0z M12 7v5l4 2',
  list:'M8 6h12M8 12h12M8 18h12M3 6h1M3 12h1M3 18h1',
  board:'M3 4h18v16H3z M9 4v16M15 4v16M5.5 8v4M11.5 8v6M17.5 8v3',
  calendar:'M3 6h18v15H3z M7 3v6M17 3v6M3 11h18M7 15h3',
  folder:'M3 7V5h6l2 2h10v12H3z',
  work:'M4 6h16v15H4z M8 4h8v4H8z M8 14l3 3 5-6',
  people:'M9 3a3.5 3.5 0 1 1-.01 0z M2 20v-2c0-6 14-6 14 0v2 M16 4c5 0 5 7 0 7M17 14c3 0 5 2 5 5',
  receipt:'M5 3l2 1.5L9 3l3 1.5L15 3l2 1.5L19 3v18l-3-1.5-4 1.5-4-1.5L5 21z M8 9h8M8 13h6',
  villa:'M2 11l10-8 10 8M5 10v11h14V10M10 21v-7h4v7',
  wallet:'M20 8H5a2 2 0 0 1 0-4h13v4 M3 6v13a1 1 0 0 0 1 1h17V8h-1 M21 12h-6v4h6',
  book:'M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1z M12 6v14',
  journal:'M5 3h14v18H5zM8 3v18M11 8h5M11 12h5',
  bank:'M3 8l9-5 9 5zM5 11v7M10 11v7M14 11v7M19 11v7M2 21h20',
  swap:'M3 7h17l-4-4M21 17H4l4 4',
  check:'M12 2l8 4v5c0 5-3 8-8 11-5-3-8-6-8-11V6z M8 12l3 3 5-6',
  report:'M3 4v16h18M7 16v-4M12 16V8M17 16v-6',
  cart:'M2 4h3l3 11h11l3-8H6 M9 19h1M17 19h1',
  sale:'M3 17l6-6 4 3 8-10M15 4h6v6',
  settings:'M3 6h7M14 6h7M3 12h12M19 12h2M3 18h3M10 18h11 M10 3v6M15 9v6M7 15v6',
  chevron:'M9 5l7 7-7 7',down:'M5 9l7 7 7-7',menu:'M3 6h18M3 12h18M3 18h18'
};
function navIcon(name){
  return '<svg class="nav-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+navDrawing[name]+'"/></svg>';
}
function menuTree(){
  const allowed=new Set(visibleMenus());
  const link=(page,icon,view='',label=roomMenuLabel(page))=>({page,icon,view,label});
  const groups=[
    ['stay','Reservasi & mitra','villa',[link('bookings','villa'),link('agenda','calendar')]],
    ['money','Kas & operasional','wallet',[link('operating','wallet'),link('cash','bank'),link('reconcile','swap'),...(room.id==='Finance'?[link('claims','receipt')]:[])]],
    ['docs','Transaksi & dokumen','journal',[link('docs','journal'),link('sales','sale'),link('purchases','cart'),link('approvals','check')]],
    ['books','Akuntansi & laporan','report',[link('accounting','book'),link('reports','report')]],
    ['time','Kehadiran','clock',[link('attendance','clock','','Riwayat absensi'),link('attendance','clock','overtime','Lembur'),link('attendance','calendar','monthly','Rekap bulanan')]],
    ['work','Tugas & proyek','work',[link('tasks','list','Daftar','Daftar tugas'),link('tasks','board','Kanban','Papan Kanban'),link('tasks','calendar','Kalender','Kalender tugas'),link('tasks','folder','Proyek','Proyek'),link('reviewQueue','check')]]
  ];
  const tree=[link('home','home')];
  for(const [key,label,icon,items] of groups){
    const children=items.filter(x=>allowed.has(x.page));
    if(children.length)tree.push({key,label,icon,children});
  }
  if(allowed.has('claims')&&room.id!=='Finance')tree.push(link('claims','receipt'));
  tree.push(link('wiki','book'));
  if(allowed.has('settings'))tree.push(link('settings','settings'));
  return tree;
}
let foldedGroups=new Set(),flyKey='';
function currentNavView(){
  if(section==='tasks')return workQ.mode||'Daftar';
  if(section==='attendance')return workQ.monthly?'monthly':workQ.kind==='overtime'?'overtime':'';
  return '';
}
function navLink(item){
  const active=item.page===section && item.view===currentNavView();
  return '<button type="button" data-act="nav" data-id="'+esc(item.page)+'" data-view="'+esc(item.view)+'" aria-label="'+esc(item.label)+'" title="'+esc(item.label)+'"'+(active?' aria-current="page"':'')+'>'+navIcon(item.icon)+'<span>'+esc(item.label)+'</span></button>';
}
function compactNav(){return !mobileMenuQuery.matches && compactSidebar;}
function paintNavigation(){
  if(!ctx||!room)return;
  $('navRoom').textContent=room.label;
  $('navigation').innerHTML=menuTree().map(item=>{
    if(!item.children)return navLink(item);
    const rail=compactNav(),open=rail?flyKey===item.key:!foldedGroups.has(item.key);
    const current=item.children.some(x=>x.page===section);
    return '<div class="nav-group"><button type="button" class="group-trigger'+(current?' current-group':'')+'" data-nav-group="'+item.key+'" aria-controls="'+(rail?'navFlyout':'branch-'+item.key)+'" aria-expanded="'+open+'" aria-label="'+item.label+'" title="'+item.label+'">'+navIcon(item.icon)+'<span>'+esc(item.label)+'</span>'+navIcon('down')+'</button>'+
      '<div class="nav-branch" id="branch-'+item.key+'"'+(open&&!rail?'':' hidden')+'>'+item.children.map(navLink).join('')+'</div></div>';
  }).join('');
}
function closeNavFlyout(focus=false){
  if(!flyKey)return;
  const trigger=$('navigation').querySelector('[data-nav-group="'+flyKey+'"]');
  flyKey='';$('navFlyout').hidden=true;$('navFlyout').innerHTML='';
  if(trigger){trigger.setAttribute('aria-expanded','false');if(focus)trigger.focus();}
}
function showNavFlyout(trigger,focus){
  const key=trigger.dataset.navGroup,node=menuTree().find(item=>item.key===key);
  if(!node)return;
  closeNavFlyout();
  const fly=$('navFlyout');flyKey=key;trigger.setAttribute('aria-expanded','true');
  fly.innerHTML='<strong>'+esc(node.label)+'</strong>'+node.children.map(navLink).join('');
  fly.hidden=false;
  const box=trigger.getBoundingClientRect();
  fly.style.left=($('sidebar').getBoundingClientRect().right+8)+'px';
  fly.style.top=Math.max(8,Math.min(box.top,window.innerHeight-fly.offsetHeight-8))+'px';
  if(focus)fly.querySelector('button').focus();
}
$('navigation').onclick=e=>{
  const trigger=e.target.closest('[data-nav-group]');if(!trigger)return;
  const key=trigger.dataset.navGroup;
  if(compactNav()){if(flyKey===key && e.detail===0){$('navFlyout').querySelector('button')?.focus();}else showNavFlyout(trigger,e.detail===0);return;}
  const opening=foldedGroups.has(key);
  if(opening)foldedGroups.delete(key);else foldedGroups.add(key);
  trigger.setAttribute('aria-expanded',String(opening));$('branch-'+key).hidden=!opening;
};
$('navigation').onpointerover=e=>{
  if(!room || !compactNav() || e.pointerType!=='mouse')return;
  const trigger=e.target.closest('[data-nav-group]');
  if(trigger && trigger.dataset.navGroup!==flyKey)showNavFlyout(trigger,false);
  else if(!trigger && e.target.closest('[data-act=nav]'))closeNavFlyout();
};
$('navigation').onscroll=()=>closeNavFlyout();
document.addEventListener('click',e=>{if(flyKey&&!e.target.closest('#navFlyout,[data-nav-group]'))closeNavFlyout();});
document.addEventListener('focusin',e=>{if(flyKey&&!e.target.closest('#navFlyout,[data-nav-group]'))closeNavFlyout();});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && flyKey){e.preventDefault();closeNavFlyout(true);}
});

function currentExample(){
  let key=section;
  if(section==='home')key=room.division?'home.team':({Finance:'home.finance',Owner:'home.master',HR:'home.hr'})[room.id]||'home';
  if(section==='claims')key=({Finance:'claims.finance',HR:'claims.hr'})[room.id]||'claims';
  if(section==='attendance' && currentNavView())key+='.'+currentNavView();
  if(section==='tasks' && workQ.mode==='Proyek')key='tasks.project';
  else if(section==='tasks' && room.tone==='marketing')key='tasks.marketing';
  if(section==='agenda' && agendaBucket==='mine')key='agenda.task';
  if(section==='reports' || section==='accounting')key+='.'+report;
  return ctx.examples?.find(item=>item.id===key);
}
function exampleCard(){
  const item=currentExample();
  if(!item)return '';
  const copyTask=['tasks','tasks.marketing','agenda.task'].includes(item.id)&&has('task.update');
  return '<article class="menu-example" aria-label="Contoh terisi"><div class="example-top"><span>Contoh terisi</span>'+
    button('Hapus contoh','hideExample',item.id,'link')+'</div><h2>'+esc(item.title)+'</h2><p>'+esc(item.detail)+'</p><dl>'+
    item.fields.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'+
    (copyTask?button('Gunakan untuk tugas saya','copyExample',item.id,'secondary'):'')+'</article>';
}

async function navigate(next,sub){
  if(!room || !ctx || !visibleMenus().includes(next))return;
  if(next==='tasks' && section==='tasks' && ['Daftar','Kanban','Kalender','Proyek'].includes(sub)){
    closeNavFlyout();closeMobileMenu();closeModal();return workAction('workMode',sub);
  }
  closeModal();section=next;page=1;search='';statusFilter='';account='';
  if(['agenda','bookings','operating'].includes(section)) { agendaBucket=sub||'open'; }
  if(section==='accounting')report=sub||'trial';
  if(section==='reports')report=sub||'cash';
  if(section==='accounting' && report==='ledger')account=ctx.accounts[0]?.id||'';
  closeNavFlyout();closeMobileMenu();resetWork();
  if(section==='tasks' && ['Daftar','Kanban','Kalender','Proyek'].includes(sub)){
    workQ.mode=sub;workQ.kind=sub==='Proyek'?'projects':'tasks';
  }
  if(section==='attendance' && sub==='overtime')workQ.kind='overtime';
  if(section==='attendance' && sub==='monthly')workQ.monthly=true;
  await render();
}
function tabs(){
  const names=section==='accounting'?['accounts','journal','ledger','trial','profit','balance']:['cash','bookingCash','ar','ap','periods'];
  return '<div class="tabs">'+names.map(k=>button(reportNames[k],'tab',k,report===k?'on':'')).join('')+(section==='accounting'?button('Laporan pendukung & tutup periode','nav','reports',''):'')+'</div>';
}
function smallRow(id,name,sub,right){return '<div class="row"><div>'+button(name,'detail',id,'link')+'<small>'+esc(sub)+'</small></div><b>'+esc(right)+'</b></div>';}
async function render(){
  const token=++epoch, name=roomMenuLabel(section),isReport=['accounting','reports'].includes(section);
  $('shell').dataset.taskPage=['tasks','reviewQueue'].includes(section)?'yes':'no';
  paintNavigation();
  $('title').textContent=name;$('crumb').textContent=name;
  $('subtitle').textContent={wiki:'Tautan dokumen kerja yang dibagikan tim.',agenda:'Jadwal payout dan tagihan berdasarkan tanggal jatuh tempo.',bookings:'Pembayaran customer, check-out, dan hak setiap mitra.',operating:'Mutasi rekening dari dokumen operasional pada periode terpilih.',attendance:'Kehadiran, jam pulang, dan durasi lembur.',tasks:'Proyek, tugas, dan perkembangan pekerjaan tim.',reviewQueue:'Tugas yang dikirim kepada Anda untuk diperiksa.',claims:'Pengajuan biaya hingga pembayaran.',home:primaryRole==='Karyawan'?'Absensi, tugas, dan pengajuan pribadi.':'Aktivitas perusahaan sesuai tanggung jawab Anda.',docs:'Dokumen dari draft hingga pembukuan.',sales:'Penjualan, faktur pelanggan, dan penerimaan piutang.',purchases:'Pembelian, tagihan pemasok, dan pembayaran utang.',cash:'Penerimaan, pengeluaran, transfer, dan pencairan QRIS.',approvals:'Periksa bukti dan pratinjau jurnal sebelum membukukan.',accounting:'Telusuri saldo hingga ke jurnal dan dokumen sumber.',reports:'Pantau rekening, jatuh tempo, dan periode pembukuan.',reconcile:'Cocokkan mutasi rekening koran dengan jurnal yang sudah dibukukan.',settings:'Perusahaan, akun karyawan, dan akses unit.'}[section];
  $('actions').innerHTML=writer()&&['home','docs','sales','purchases','cash'].includes(section)?button('+ Catat transaksi','new',section==='sales'?'CASH_SALE':section==='purchases'?'CASH_BUY':'OUT',''):isReport&&report==='accounts'&&has('fin.master')?button('Master keuangan','masters','',''):isReport&&report==='journal'&&has('fin.draft')?button('+ Buat Jurnal Manual','new','MANUAL',''):'';
  if(section==='wiki' && room.id!=='Viewer')$('actions').innerHTML=button('+ Tambah tautan','wikiEdit','','');
  if(section==='accounting' && report==='accounts' && ctx.canImportAccounts)$('actions').innerHTML+=button('Impor dari Accurate','accurateImport');
  $('inspector').innerHTML='';$('filters').hidden=['wiki','home','attendance','tasks','reviewQueue','claims','settings','agenda','bookings'].includes(section) && !(section==='home'&&has('fin.read'));
  if(pageComponent){unmount(pageComponent);pageComponent=null;}
  $('body').innerHTML=empty('Memuat data…');notice('');
  try{
    let html='',financeData=null,homeData=null,wikiData=null;
    if(section==='home'){
      const overview=await rpc('overview',{view:primaryRole});
      homeData=overview;html=teamCards(overview)+overviewHtml(overview);
      if(has('fin.read')){
        const dashboard=await rpc('dashboard',filt());
        financeData=dashboard.pulse;html='<div class="home-grid">'+chartShell(financeData)+html+dashboardHtml(dashboard)+agendaHome(dashboard.agenda)+'</div>';
      }
      if(room.division)html=personalActionsHtml()+html;
    }
    else if(section==='agenda'||section==='bookings')html=await otaPage();
    else if(section==='reconcile'){html=await bankScreen();}
    else if(section==='operating'){
      const result=await rpc('table',{...tableFilter(),report:'operatingCash'});
      html=(writer()?button('Catat tagihan operasional','new','BILL')+button('Catat pengeluaran','new','OUT'):'')+toolsHtml(true)+renderTable(result);
    }
    else if(['attendance','tasks','claims'].includes(section))html=await workPageHtml(token);
    else if(section==='reviewQueue')html=reviewInboxHtml(await rpc('reviewQueue',{page:workQ.page}));
    else if(section==='wiki'){wikiData=await rpc('wikiList',{page,search});html='<div id="wiki-page"></div>';}
    else if(section==='settings')html=cmsHtml(await rpc('settings'));
    else if(isReport && report==='periods')html=tabs()+periodsHtml(await rpc('periods'));
    else {
      const result=await rpc('table',tableFilter());html=(isReport?tabs():'')+toolsHtml(isReport)+renderTable(result);
    }
    if(section==='docs'||section==='approvals'){financeData=await rpc('financePulse',filt());if(section==='docs')html=chartShell(financeData)+html;}
    if(token===epoch){$('body').innerHTML=(section==='settings'?html+exampleCard():(section==='tasks'?'':exampleCard())+html);const host=document.getElementById('task-board');
    if(host)pageComponent=mount(Kanban,{target:host,props:JSON.parse(host.dataset.props)});
    if(wikiData)pageComponent=mount(Wiki,{target:$('wiki-page'),props:{data:wikiData,search}});
    paintInspector(homeData,financeData);syncHeader();}
  }catch(e){if(token===epoch){$('body').innerHTML=button('Muat ulang','refresh');notice(e.message);}}
}
function dashboardHtml(d){
  const f=filt(),position='Per '+idDate(f.to),range=idDate(f.from)+' — '+idDate(f.to);
  const cards=[['Omzet',d.sales,range],['Beban',d.expense,range],['Laba / rugi',d.profit,range],['Piutang',d.ar,position],['Utang',d.ap,position]];
  if(d.sales>0)cards.push(['Margin laba',new Intl.NumberFormat('id-ID',{style:'percent',maximumFractionDigits:1}).format(d.profit/d.sales),range]);
  const draft='<div class="panel"><h2>Draft dan perbaikan</h2>'+(d.drafts.length?d.drafts.map(x=>smallRow(x.id,x.number+' · '+ctx.types[x.type],x.reason||outletName(x.outlet),x.status)).join(''):empty('Tidak ada draft yang perlu ditindaklanjuti.'))+'</div>';
  const due='<div class="panel"><h2>Jatuh tempo terdekat</h2>'+(d.due.length?d.due.map(x=>smallRow(x.doc,x.party+' · '+x.number,x.side+' · '+x.due,rp(x.balance))).join(''):empty('Tidak ada tagihan terbuka per '+f.to+'.'))+'</div>';
  return '<div class="metric"><div>Saldo kas dan bank<strong>'+esc(rp(d.cash))+'</strong><small>'+position+' · '+esc(f.outlet?outletName(f.outlet):'Seluruh outlet yang diizinkan')+'</small></div><span class="metric-mark" aria-hidden="true">Rp</span></div><div class="grid">'+cards.map(([k,v,l])=>'<div class="card">'+k+'<strong>'+(typeof v==='number'?rp(v):esc(v))+'</strong><small>'+l+'</small></div>').join('')+'</div><div class="panels">'+due+draft+'</div>';
}
function toolsHtml(isReport){
  let extra='';
  if(isReport && ['ledger','journal','cash'].includes(report)){
    const choices=report==='cash'?ctx.accounts.filter(a=>ctx.wallets.some(w=>w.account===a.id)):ctx.accounts;
    extra=field('Akun','<select id="chooseAccount">'+(report==='ledger'?'':opt('','Semua akun',account))+choices.map(a=>opt(a.id,accountName(a.id),account)).join('')+'</select>');
  }else if(!isReport && section!=='approvals')extra=field('Status','<select id="chooseStatus">'+opt('','Semua status',statusFilter)+['Draft','Dikembalikan','Diajukan','Dibukukan','Dibatalkan'].map(s=>opt(s,s,statusFilter)).join('')+'</select>');
  return '<form id="searchForm" class="toolbar">'+field('Cari','<input id="findText" maxlength="120" placeholder="Nomor, akun, atau uraian" value="'+esc(search)+'">')+extra+'<button class="secondary">Cari</button>'+button('Ekspor CSV','csv')+'</form>';
}
function renderTable(data){
  const {columns,rows,footer,summary}=data;
  const value=(c,v)=>c.format==='idr'?rp(v):c.format==='outlet'?outletName(v):['date','due'].includes(c.key)&&v?idDate(v):v??'';
  const summaryHtml=summary.length?'<div class="grid">'+summary.map(([k,v])=>'<div class="card">'+esc(k)+'<strong>'+rp(v)+'</strong></div>').join('')+'</div>':'';
  return summaryHtml+'<div class="tablebox"><table><thead><tr>'+columns.map(c=>'<th class="'+(c.format==='idr'?'num':'')+'">'+esc(c.label)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+columns.map(c=>{
    const v=value(c,r[c.key]);let cell=esc(v);
    if(r.doc && ['journal','number'].includes(c.key))cell=button(v,'detail',r.doc,'link');
    if(r.account && c.key==='code')cell=button(v,'ledger',r.account,'link');
    if(c.key==='status')cell='<span class="pill">'+cell+'</span>';
    return '<td class="'+(c.format==='idr'?'num':'')+'">'+cell+'</td>';
  }).join('')+'</tr>').join('')+(!rows.length?'<tr><td colspan="'+columns.length+'">Tidak ada data untuk filter ini.</td></tr>':'')+'</tbody>'+
  (Object.keys(footer).length?'<tfoot><tr>'+columns.map((c,i)=>'<td class="'+(c.format==='idr'?'num':'')+'">'+(c.key in footer?esc(value(c,footer[c.key])):i===0?'Total':'')+'</td>').join('')+'</tr></tfoot>':'')+'</table></div>'+
  '<div class="pager">'+data.count+' baris · '+data.page+' / '+Math.max(1,Math.ceil(data.count/data.size))+(data.page>1?button('Kembali','page',data.page-1):'')+(data.page*data.size<data.count?button('Berikutnya','page',data.page+1):'')+'</div>';
}
function periodsHtml(rows){
  return '<section class="panel"><h2>Periode terkunci</h2><p class="hint">Penguncian berlaku per outlet sampai akhir bulan terpilih. Tinjau HPP, kas, piutang, dan utang lebih dahulu.</p>'+
  (has('fin.close')?button('Kunci periode','closePeriod'):'')+((filt().outlet?rows.filter(r=>r.outlet===filt().outlet):rows).map(r=>'<p class="listline">'+esc(outletName(r.outlet)+' · '+r.month+' · '+r.lockedBy)+'</p>').join('')||empty('Belum ada periode terkunci.'))+'</section>';
}
async function reloadContext(){
  ctx=await rpc('bootstrap');const outlet=$('outletFilter').value;
  $('outletFilter').innerHTML=opt('','Semua unit yang diizinkan',outlet)+options(ctx.outlets.filter(o=>ctx.finOutlets.includes(o.id)),outlet);
  $('company').textContent=ctx.company;
}
$('filters').onsubmit=e=>{e.preventDefault();page=1;render();};
const mobileMenuQuery=window.matchMedia('(max-width:850px)');
const sidebarPreference='rk-sidebar-labels';
let compactSidebar=false, mobileMenuOpen=false;
try{compactSidebar=window.localStorage.getItem(sidebarPreference)==='compact';}catch(e){/* Storage can be unavailable in embedded apps. */}
function syncMenu(){
  const mobile=mobileMenuQuery.matches, expanded=mobile?mobileMenuOpen:!compactSidebar;
  $('shell').classList.toggle('compact-sidebar',compactSidebar);
  $('sidebar').classList.toggle('open',mobile&&mobileMenuOpen);
  $('sidebar').inert=mobile&&!mobileMenuOpen;
  const button=$('menu'), label=mobile?(expanded?'Tutup menu':'Buka menu'):(expanded?'Ringkas menu':'Tampilkan nama menu');
  button.setAttribute('aria-expanded',String(expanded));
  button.setAttribute('aria-label',label);
  button.title=label;
  const fold=$('navFold');fold.setAttribute('aria-expanded',String(expanded));fold.setAttribute('aria-label',label);fold.title=label;
  if(!fold.innerHTML)fold.innerHTML=navIcon('chevron');
  closeNavFlyout();paintNavigation();
}
function closeMobileMenu(){
  if(!mobileMenuOpen)return;
  const returnFocus=$('sidebar').contains(document.activeElement);
  mobileMenuOpen=false;syncMenu();
  if(returnFocus)$('menu').focus();
}
$('menu').onclick=()=>{
  if(mobileMenuQuery.matches)mobileMenuOpen=!mobileMenuOpen;
  else {
    compactSidebar=!compactSidebar;
    try{window.localStorage.setItem(sidebarPreference,compactSidebar?'compact':'expanded');}catch(e){/* Keep the chosen layout for this page. */}
  }
  syncMenu();
  if(mobileMenuQuery.matches&&mobileMenuOpen)$('navigation').querySelector('[aria-current="page"]')?.focus();
};
document.addEventListener('click',e=>{if(mobileMenuOpen&&!e.target.closest('#sidebar,#menu'))closeMobileMenu();});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&mobileMenuOpen&&!$('dialog').open){closeMobileMenu();$('menu').focus();}
});
$('navFold').onclick=()=>$('menu').onclick();
$('navProfile').onclick=()=>$('profileBtn').onclick();
mobileMenuQuery.addEventListener('change',()=>{mobileMenuOpen=false;syncMenu();});
syncMenu();
$('dismiss').onclick=closeModal;
window.addEventListener('offline',()=>{const m='Koneksi terputus. Isian tetap tersedia selama halaman ini terbuka.';if($('dialog').open)$('dialogError').textContent=m;else notice(m);});


let bankStatementId='',cashChart=null;
function inspect(title,html){
  const d=$('dialog');
  if(d.open)d.close();
  if(d.dataset)d.dataset.kind='inspect';
  $('dialogTitle').textContent=title;$('dialogBody').innerHTML=html;$('dialogError').textContent='';
  if(d.show && window.matchMedia?.('(min-width:1100px)').matches)d.show();else d.showModal();
}
function syncHeader(){
  if(!ctx)return;
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:ctx.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  $('wallClock').textContent=parts;
  if($('timeFill').style)$('timeFill').style.width=(Number(parts.slice(0,2))*60+Number(parts.slice(3)))/14.4+'%';
  $('headerDate').disabled=['settings','agenda','bookings','claims'].includes(section)||(section==='home'&&!has('fin.read'));
  $('headerDate').value=section==='attendance'&&workQ.to?workQ.to:section==='tasks'&&workQ.mode==='Kalender'?workQ.week:($('toFilter').value||ctx.today);
}
if(typeof setInterval==='function')setInterval(syncHeader,60000);
$('headerDate').onchange=async function(){
  if(!this.value)return;
  const date=this.value;
  if(section==='tasks'){workQ.mode='Kalender';workQ.kind='tasks';workQ.week=date;workQ.page=1;}
  else if(section==='attendance'){workQ.from=date;workQ.to=date;workQ.page=1;}
  else if(['home','docs','approvals','accounting','reports','cash','operating','reconcile','purchases','sales'].includes(section)){
    $('fromFilter').value=date.slice(0,7)+'-01';$('toFilter').value=date;
  }else return;
  await render();
};
let noticeData=null,noticeSequence=0,noticeBusy=0;
function resetNotices(){
  ++noticeSequence;noticeBusy=0;noticeData=null;
  if($('noticeDialog').open)$('noticeDialog').close();
  $('noticeBadge').hidden=true;$('alertBtn').setAttribute('aria-label','Notifikasi');
  $('noticeItems').innerHTML='';$('noticePager').innerHTML='';$('noticeStatus').textContent='';
}
function paintNotices(data){
  if(!data)return;
  noticeData=data;
  $('noticeBadge').textContent=data.unread>99?'99+':String(data.unread);
  $('noticeBadge').hidden=!data.unread;
  $('alertBtn').setAttribute('aria-label','Notifikasi · '+data.unread+' belum dibaca');
  if(!$('noticeDialog').open)return;
  $('noticeTitle').textContent='Notifikasi · '+room.label;
  $('noticeStatus').textContent=data.rows.length?data.unread+' belum dibaca':'Belum ada notifikasi di ruang ini.';
  $('noticeItems').innerHTML=data.rows.map(n=>'<button type="button" class="notice-item '+(n.unread?'unread':'')+'" data-notice="'+esc(n.key)+'"><strong>'+esc(n.title)+'</strong><small>'+esc(n.detail)+'</small><small>'+esc(n.kind==='booking'?idDate(n.stamp):localTime(n.stamp))+(n.unread?' · Baru':' · Dibaca')+'</small></button>').join('');
  $('noticePager').innerHTML=(data.page>1?'<button type="button" data-notice-page="'+(data.page-1)+'">Sebelumnya</button>':'')+
    (data.page<data.pages?'<button type="button" data-notice-page="'+(data.page+1)+'">Berikutnya</button>':'');
}
async function refreshNotices(page,background=false){
  if(!room||!ctx||background && (noticeBusy || document.visibilityState==='hidden'))return;
  const seq=++noticeSequence;noticeBusy=seq;
  try{
    const data=await rpc('notifications',{page:page||($('noticeDialog').open?noticeData?.page:1)||1});
    if(seq===noticeSequence)paintNotices(data);
  }catch(error){
    if(seq===noticeSequence && $('noticeDialog').open)$('noticeStatus').textContent='Gagal memuat notifikasi. '+error.message;
  }finally{if(noticeBusy===seq)noticeBusy=0;}
}
$('alertBtn').onclick=()=>{
  if(!room)return;
  if(!$('noticeDialog').open)$('noticeDialog').showModal();
  paintNotices(noticeData);$('noticeStatus').textContent='Memuat notifikasi…';refreshNotices(1);
};
$('noticeClose').onclick=()=>$('noticeDialog').close();
$('noticePager').onclick=e=>{const b=e.target.closest('[data-notice-page]');if(b)refreshNotices(Number(b.dataset.noticePage));};
async function openNotice(key){
  const item=noticeData?.rows.find(n=>n.key===key);
  if(!item)return;
  const generation=roomGeneration;
  $('noticeDialog').close();
  if(item.kind==='shift'||item.kind==='attendance')await navigate('attendance',item.kind==='attendance'?'overtime':'');
  else if(item.kind==='booking')await navigate('bookings');
  else if(item.kind==='claim')await navigate('claims');
  else if(item.kind==='task' && key.startsWith('task-review/'))await navigate('reviewQueue');
  if(generation!==roomGeneration)return;
  if(item.kind==='shift'){
    // Membuka pengingat hanya menampilkan pilihan, termasuk ketika shift sudah berubah di tab lain.
    const detail=await rpc('workDetail',{kind:'attendance',id:item.target});
    if(detail.row.actualOut||detail.row.overtimeStart){await refreshNotices();return;}
    shiftChoice(detail.row);
  }else if(item.kind==='booking')await otaOpenDetail(item.target);
  else await oDetail(item.kind,item.target);
  if(item.unread && generation===roomGeneration){
    const seq=++noticeSequence;
    const data=await rpc('readNotification',{key:item.key,page:1});
    if(seq===noticeSequence)paintNotices(data);
  }
}
$('noticeItems').onclick=e=>{const b=e.target.closest('[data-notice]');if(b)guarded(()=>openNotice(b.dataset.notice),b);};
if(typeof setInterval==='function')setInterval(()=>refreshNotices(undefined,true),60000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshNotices(undefined,true);});
$('remindersLink').onclick=()=>guarded(async()=>{
  $('noticeDialog').close();
  const rows=await rpc('overview',{view:primaryRole});
  let html=panel('Tugas terbuka',rows.tasks.map(t=>button(t.name+' · '+idDate(t.end),'taskDetail',t.id,'link')).join(' ')||empty('Tidak ada tugas terbuka.'));
  if(has('fin.read')){const q=await rpc('agenda',{summaryOnly:true});html+=agendaHome(q);}
  modal('Pengingat saya',html);
},$('remindersLink'));
$('profileBtn').onclick=()=>{if(ctx)modal('Profil saya',pair('Nama',ctx.profile.name)+pair('Email login',ctx.profile.email)+pair('Peran',profileRoles().join(', '))+pair('Zona waktu',ctx.timezone));};
let visibleTeam=[];
function teamCards(d){
  if(!d.team?.length)return '';
  visibleTeam=d.team;
  return panel('Kehadiran hari ini','<div class="toolbar"><label>Cari karyawan<input type="search" id="teamSearch"></label><label>Status<select id="teamStatus"><option value="">Semua</option><option>Aktif</option><option>Remote</option><option>Terlambat</option><option>Pulang</option></select></label></div><div class="team-cards" id="teamCards">'+teamItems('','')+'</div>');
}
function teamItems(search,status){
  return visibleTeam.filter(r=>r.name.toLowerCase().includes(search.toLowerCase())&&(!status||(status==='Aktif'&&!r.actualOut)||(status==='Pulang'&&r.actualOut)||(status==='Terlambat'&&r.late)||(status==='Remote'&&r.mode==='Remote'))).map(r=>
    '<button class="staff-card" data-act="timeDetail" data-id="'+esc(r.id)+'"><b class="initial">'+esc(r.name.slice(0,1))+'</b><strong>'+esc(r.name)+'</strong><small>'+esc(outletName(r.outlet))+' · '+esc(r.mode)+'</small><span>'+esc(r.actualOut?'Sudah pulang':'Sedang bekerja')+(r.late?' · Terlambat':'')+'</span></button>').join('')||empty('Tidak ada karyawan untuk filter ini.');
}
document.addEventListener('input',e=>{if(['teamSearch','teamStatus'].includes(e.target.id))$('teamCards').innerHTML=teamItems($('teamSearch').value,$('teamStatus').value);});
function paintInspector(home,fin){
  const mine=home?.tasks||[],q=fin?.approvals||[];
  const rows=items=>items.join('');
  let details='';
  if(fin&&has('fin.post'))details+=panel('Perlu persetujuan · '+fin.count,rows(q.map(x=>button(x.number+' · '+rp(x.total),'detail',x.id,'inspect-link')))||empty('Antrean persetujuan kosong.'));
  if(home&&mine.length)details+=panel('Tenggat terdekat',rows(mine.slice(0,4).map(t=>button(t.name+' · '+idDate(t.end),'taskDetail',t.id,'inspect-link'))));
  if(home&&has('time.self')){
    details+=panel('Target kerja', '<p>'+esc(home.goal||'Belum ada target.')+'</p>'+button('Ubah target','profileGoal','','inspect-link'))+
      panel('Dokumen saya',filesHtml(home.files||[])+button('+ Dokumen','profileFile','','inspect-link'));
  }
  if(section==='tasks')details+=panel('Detail pekerjaan',empty('Pilih tugas untuk melihat subtugas, anggaran, waktu dan riwayatnya.'));
  else if(section==='attendance')details+=panel('Detail kehadiran',empty('Pilih catatan untuk melihat waktu masuk, pulang, dan durasi lembur.'));
  else if(section==='bookings'||section==='agenda')details+=panel('Jadwal mitra',button('Lihat jatuh tempo hari ini','ota-open','today','inspect-link')+button('Lihat payout terlambat','ota-open','late','inspect-link'));
  $('inspector').innerHTML='<div class="identity"><span class="id-bubble">'+esc(ctx.profile.name.slice(0,1))+'</span><strong>'+esc(ctx.profile.name)+'</strong><small>'+esc(room.label)+'</small></div>'+details;
}
function bars(mode){
  const budget=mode==='budget';
  const months=cashChart.months.map(m=>({income:budget?m.budget:m.income,expense:budget?m.actual:m.expense}));
  const cap=Math.max(1,...months.map(m=>Math.max(mode==='expense'?0:m.income,mode==='income'?0:Math.abs(m.expense))));
  const names=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  return months.map((m,i)=>'<div class="barcol" tabindex="0" aria-label="'+names[i]+(budget?' anggaran ':' masuk ')+rp(m.income)+(budget?' realisasi ':' keluar ')+rp(m.expense)+'" title="'+names[i]+' · '+rp(m.income)+(budget?' anggaran / ':' masuk / ')+rp(m.expense)+(budget?' realisasi':' keluar')+'"><div>'+
    (mode==='expense'?'':'<i style="height:'+100*m.income/cap+'%"></i>')+(mode==='income'?'':'<i class="out" style="height:'+100*Math.abs(m.expense)/cap+'%"></i>')+'</div><small>'+names[i]+'</small></div>').join('');
}
function chartShell(data){
  cashChart=data;
  return '<section class="panel chart"><div class="chart-head"><div><h2>Arus kas · '+esc(data.year)+'</h2><small>Mutasi eksternal hingga '+idDate($('toFilter').value)+'</small></div><label>Tampilkan<select id="chartMode"><option value="both">Masuk dan keluar</option><option value="budget">Anggaran vs realisasi</option><option value="income">Dana masuk</option><option value="expense">Dana keluar</option></select></label></div><div class="bars" id="cashBars">'+bars('both')+'</div><small id="chartLegend"><b class="legend-in">●</b> Dana masuk　● Dana keluar</small>'+(has('fin.post')?button('Atur anggaran','budgetForm'):'')+'</section>';
}
document.addEventListener('change',e=>{if(e.target.id==='chartMode'){
    $('cashBars').innerHTML=bars(e.target.value);
    $('chartLegend').innerHTML=e.target.value==='budget'?'<b class="legend-in">●</b> Anggaran　● Beban dan HPP dibukukan':'<b class="legend-in">●</b> Dana masuk　● Dana keluar';
  }});
async function bankScreen(){
  const data=await rpc('bankReview',{...filt(),page});
  return (has('fin.pay')?button('+ Mutasi rekening koran','bankAdd','',''):'')+panel('Mutasi rekening koran',data.rows.map(r=>'<div class="row"><div>'+button(r.reference,'bankRow',r.id,'link')+'<small>'+idDate(r.date)+' · '+esc(ctx.wallets.find(w=>w.id===r.wallet)?.name)+'</small></div><div>'+esc(r.direction)+' '+rp(r.amount)+'<small>'+(r.line?'Cocok':'Belum dicocokkan')+'</small></div></div>').join('')||empty('Belum ada mutasi untuk periode ini.'))+otaPager(data);
}
function budgetEntry(){
  const units=ctx.outlets.filter(o=>ctx.finOutlets.includes(o.id));
  oform('Anggaran bulanan','budgetSave',field('Unit pembukuan',select('outlet',options(units,filt().outlet)))+
    field('Bulan',input('month',$('toFilter').value.slice(0,7),'month','required'))+
    field('Batas anggaran (Rp)',moneyInput('amount',0,true))+'<input type="hidden" name="version">',{base:{}});
  const form=$('opsForm');
  function prefill(){
    const old=cashChart.budgets.find(b=>b.month===form.elements.month.value&&b.outlet===form.elements.outlet.value);
    form.elements.amount.value=old?.amount||0;form.elements.version.value=old?.version||0;
  }
  form.elements.month.onchange=form.elements.outlet.onchange=prefill;prefill();
}
function bankEntry(){
  oform('Mutasi dari rekening koran','bankRecord',otaUnitField('outlet',filt().outlet,false)+field('Rekening',select('wallet',options(ctx.wallets.filter(w=>w.kind==='BANK'))))+
    field('Tanggal menurut bank',input('date',ctx.today,'date','required'))+field('Referensi mutasi',input('reference','','text','required maxlength="140"'))+
    field('Arah',choices('direction',['Masuk','Keluar']))+field('Nominal (Rp)',moneyInput('amount','')),{base:{}});
}
async function bankDetail(id){
  const data=await rpc('bankReview',{statement:id}),r=data.row;bankStatementId=id;
  inspect(r.reference,(r.line&&has('fin.pay')?button('Batalkan pencocokan','bankUnmatch',r.line):'')+pair('Tanggal',idDate(r.date))+pair(r.direction,rp(r.amount))+panel(r.line?'Jurnal yang cocok':'Kandidat jurnal',
    data.candidates.filter(l=>!r.line||r.line===l.id).map(l=>'<div class="row">'+button(l.number,'detail',l.doc,'link')+
      (!r.line&&has('fin.pay')?button('Cocokkan','bankMatch',l.id):'')+'</div>').join('')||empty('Belum ada jurnal pada rekening dengan tanggal, arah, dan nominal yang sama.')));
}


const manualTypes=['MANUAL','OPEN','OPEN_AR','OPEN_AP'],customerTypes=['INVOICE','OPEN_AR','RECEIVE'],supplierTypes=['BILL','OPEN_AP','PAY'];
let editDoc=null,bills=[],billToken=0,flow=null;
const moneyInput=(n,v,zero=false)=>input(n,v??'','number','min="'+(zero?0:1)+'" step="1" max="999999999999999" inputmode="numeric" required');
const select=(n,body,attrs='')=>'<select name="'+n+'" '+attrs+'>'+body+'</select>';
const listWallets=(kind)=>ctx.wallets.filter(w=>(kind==='TRANSFER'||w.book==='OPS') && (kind==='QRIS'?w.kind==='BANK':w.kind!=='QRIS'));
async function editor(type,detail){
  editDoc=detail||null;flow={saved:null,signature:'',uploadKey:''};bills=[];
  const d=detail?.doc||{},out=d.outlet||filt().outlet||ctx.outlets[0].id;
  const allowed=Object.entries(ctx.types).filter(([k])=>!k.startsWith('OTA_') && !['RB_ACCRUE','RB_PAY','REV'].includes(k) && (finance()||!manualTypes.includes(k)));
  const t=d.type||type||'OUT';
  const form='<form id="entryForm"><div class="formgrid">'+
    field('Jenis transaksi',select('type',allowed.map(([k,l])=>opt(k,l,t)).join(''),detail?'disabled':''))+
    field('Unit kerja',select('outlet',options(ctx.outlets.filter(o=>ctx.finOutlets.includes(o.id)),out),detail?'disabled':''))+
    field('Tanggal pembukuan',input('date',d.date||ctx.today,'date','required'))+'</div><div id="specific"></div>'+
    field('Uraian',input('memo',d.memo||'','text','maxlength="500" placeholder="Keperluan transaksi"'))+
    '<h3 class="gap">Rincian</h3><div id="entries"></div>'+button('+ Tambah baris','addLine')+
    '<div class="gap">'+field('Bukti transaksi · JPEG, PNG, PDF · maks. 2 MiB','<input type="file" id="draftFile" accept="image/jpeg,image/png,application/pdf">')+'</div>'+
    '<div class="buttons"><button name="mode" value="draft" class="secondary">Simpan draft</button><button name="mode" value="submit">Simpan &amp; ajukan</button></div></form>';
  modal(detail?'Perbaiki '+d.number:'Catat transaksi',form);specific(t,d,out,detail?.lines);
  if(['RECEIVE','PAY'].includes(t))await fetchBills();
}
function specific(t,d,out,lines){
  const form=$('entryForm'), partyType=customerTypes.includes(t)?'Customer':supplierTypes.includes(t)?'Supplier':'';
  const wallets=['OUT','IN','CASH_SALE','CASH_BUY','TRANSFER','PAY','RECEIVE','QRIS'].includes(t);
  let html='';
  if(wallets)html+=field(t==='QRIS'?'Bank tujuan':'Rekening kas/bank',select('wallet',options(listWallets(t),d.wallet||'BANK')));
  if(t==='TRANSFER')html+=field('Rekening tujuan',select('target',options(listWallets(t),d.target||'CASH')));
  if(partyType){
    const data=(partyType==='Customer'?ctx.customers:ctx.suppliers).filter(x=>x.outlet===out);
    html+=field(partyType==='Customer'?'Pelanggan':'Pemasok',select('party',opt('','Pilih mitra',d.party)+options(data,d.party),'required'))+button('+ Mitra baru','party',partyType);
  }
  if(['INVOICE','BILL','OPEN_AR','OPEN_AP'].includes(t))html+=field('Jatuh tempo',input('due',d.due||form.elements.date.value,'date','required'));
  if(t==='POS')html+=field('Referensi unik laporan POS',input('source',d.source||'','text','maxlength="140" required placeholder="Nomor laporan dari POS"'));
  $('specific').innerHTML='<div class="formgrid gap">'+html+'</div><div id="partyInline"></div>';
  $('entries').innerHTML='';(lines?.length?lines:[{}]).forEach(l=>addLine(l));
  form.querySelector('[data-act="addLine"]').hidden=t==='QRIS';
}
function addLine(l={}){
  const t=$('entryForm').elements.type.value;
  const row=document.createElement('div');row.className='entry';
  let html=field('Keterangan baris',input('label',l.label||'','text','maxlength="180"'));
  if(['MANUAL','OPEN'].includes(t)){
    html+=field('Akun',select('account',ctx.accounts.filter(a=>a.active&&!['A2101','A1104','A2102','A2181','A2182'].includes(a.id) && (t!=='OPEN'||['ASET','KEWAJIBAN','EKUITAS'].includes(a.group))).map(a=>opt(a.id,accountName(a.id),l.account)).join('')))+
      field('Debit (Rp)',moneyInput('debit',l.debit||0,true))+field('Kredit (Rp)',moneyInput('credit',l.credit||0,true));
  }else{
    if(['IN','OUT','CASH_BUY','BILL'].includes(t))html+=field('Kategori',select('category',options(ctx.categories.filter(c=>c.kind===(t==='IN'?'IN':'OUT')),l.category||(t==='OUT'?'POWER':t==='IN'?'SALES':'STOCK'))));
    if(t==='POS')html+=field('Metode penerimaan',select('account',options(ctx.wallets.filter(w=>w.book==='OPS'),l.account)));
    if(['PAY','RECEIVE'].includes(t))html+=field('Alokasi ke tagihan','<select name="bill" data-initial="'+esc(l.bill||'')+'" required>'+billOptions(l.bill)+'</select>');
    html+=field(t==='QRIS'?'Bruto QRIS (Rp)':'Nominal (Rp)',moneyInput('amount',l.amount));
    if(t==='QRIS')html+=field('Biaya layanan (Rp)',moneyInput('debit',l.debit||0,true));
  }
  row.innerHTML='<div class="formgrid">'+html+'</div>'+(t==='QRIS'?'':button('Hapus baris','removeLine','','link'));$('entries').append(row);
}
function billOptions(selected){return opt('','Pilih tagihan',selected)+bills.map(b=>opt(b.doc,b.number+' · sisa '+rp(b.balance),selected)).join('');}
async function fetchBills(){
  const token=++billToken,form=$('entryForm');if(!form)return;
  const f=form.elements,t=f.type.value;if(!['RECEIVE','PAY'].includes(t))return;
  const rows=f.party.value&&f.date.value?await rpc('bills',{side:t==='RECEIVE'?'AR':'AP',outlet:f.outlet.value,party:f.party.value,date:f.date.value}):[];
  if(token!==billToken||form!==$('entryForm'))return;bills=rows;
  form.querySelectorAll('[name=bill]').forEach(s=>{s.innerHTML=billOptions(s.value||s.dataset.initial);s.dataset.initial='';});
}
function fields_(parent){
  const r={};parent.querySelectorAll('input[name],select[name],textarea[name]').forEach(el=>{r[el.name]=el.type==='number'?Number(el.value):el.value;});return r;
}
async function filePayload(file){
  if(!file)return null;if(file.size>2097152)throw new Error('Berkas melebihi 2 MiB.');
  const data=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result.split(',')[1]);r.onerror=()=>rej(new Error('Gagal membaca berkas.'));r.readAsDataURL(file);});
  return {name:file.name,mime:file.type,data};
}
async function sendForm(submit){
  const form=$('entryForm'),f=form.elements;
  const p={type:f.type.value,outlet:f.outlet.value,date:f.date.value,memo:f.memo.value,lines:Array.from($('entries').children).map(fields_)};
  ['wallet','target','due','source','party'].forEach(k=>{if(f[k])p[k]=f[k].value;});
  const file=$('draftFile').files[0],attachment=await filePayload(file),signature=JSON.stringify(p);
  if(!flow.saved||flow.signature!==signature){
    const base=flow.saved||editDoc?.doc;if(base){p.id=base.id;p.version=base.version;}
    flow.saved=await change('save',p);flow.signature=signature;
  }
  const fileKey=file?[file.name,file.size,file.lastModified].join('|'):'';
  if(attachment && flow.uploadKey!==fileKey){
    flow.saved=await change('upload',{id:flow.saved.id,version:flow.saved.version,...attachment});flow.uploadKey=fileKey;
  }
  if(submit && !flow.submitted)flow.submitted=await change('submit',{id:flow.saved.id,version:flow.saved.version});
  await showDetail(flow.saved.id);await render();
}
function bookedTable(lines){
  return '<div class="tablebox"><table><thead><tr><th>Akun</th><th>Uraian</th><th>Debit</th><th>Kredit</th></tr></thead><tbody>'+lines.map(l=>'<tr><td>'+esc(accountName(l.account))+'</td><td>'+esc(l.label)+'</td><td class="num">'+rp(l.debit)+'</td><td class="num">'+rp(l.credit)+'</td></tr>').join('')+'</tbody></table></div>';
}
async function showDetail(id){
  const selection=++selectionSeq,r=await rpc('detail',{id});if(selection!==selectionSeq||!ctx)return;currentDetail=r;const d=r.doc;
  const editable=writer() && ['Draft','Dikembalikan'].includes(d.status) && (finance()||d.creator===ctx.profile.id);
  const buttons=[];
  if(editable)buttons.push(button('Edit draft','edit'),button('Ajukan','submitDoc','',''));
  if(finance() && d.status==='Diajukan')buttons.push(button('Kembalikan','returnDoc'));
  if(has('fin.draft')&&['Draft','Dikembalikan','Diajukan'].includes(d.status))buttons.push(button('Batalkan dokumen','voidDoc'));
  if(!d.journal&&d.status!=='Dibatalkan')buttons.push(button('Pratinjau jurnal','preview'));
  if(has('fin.reverse') && d.status==='Dibukukan' && !d.reversedBy&&!d.reverseOf)buttons.push(button('Buat pembalikan','reverseDoc'));
  if(d.status==='Dibukukan' && ['INVOICE','CASH_SALE','OPEN_AR'].includes(d.type))buttons.push(button('Cetak invoice','print'));
  let rel=[['Dokumen asli',d.reverseOf],['Dokumen pembalik',d.reversedBy]].filter(x=>x[1]).map(([k,v])=>button(k,'detail',v)).join('');
  if(r.booking)rel+=button('Buka booking','ota-detail',r.booking);
  if(['RB_ACCRUE','RB_PAY'].includes(d.type))rel+=button('Pengajuan & bukti reimburse','claimDetail',d.source);
  const party=[...ctx.customers,...ctx.suppliers].find(x=>x.id===d.party);
  const lines=r.lines.map(l=>'<div class="row"><span>'+esc(l.label||ctx.categories.find(c=>c.id===l.category)?.name||ctx.wallets.find(w=>w.id===l.account)?.name||accountName(l.account)||'Rincian')+'</span><b>'+rp(l.amount||l.debit||l.credit)+'</b></div>').join('');
  inspect(d.number,'<p class="meta">'+esc(ctx.types[d.type]+' · '+outletName(d.outlet)+' · '+d.date)+'</p><p class="gap"><span class="pill">'+esc(d.status)+'</span> <strong>'+rp(d.total)+'</strong></p><p class="gap">'+esc(d.memo)+'</p>'+
    (party?'<p class="meta">'+esc(party.name)+(d.due?' · jatuh tempo '+esc(d.due):'')+'</p>':'')+(d.source?'<p>Referensi '+esc(d.source)+'</p>':'')+
    (d.reason?'<p class="error">'+esc(d.reason)+'</p>':'')+lines+rel+
    '<div class="panel"><h3>Bukti transaksi</h3>'+(r.attachments.map(a=>button(a.name,'file',a.id,'link')).join(' ')||empty('Belum ada lampiran.'))+'</div>'+
    (r.allocations.length?'<div class="panel"><h3>Alokasi pembayaran</h3>'+r.allocations.map(a=>'<div class="row">'+button(a.paymentNumber,'detail',a.payment,'link')+button(a.billNumber,'detail',a.bill,'link')+rp(a.amount)+'</div>').join('')+'</div>':'')+
    (r.journal?'<div class="panel"><h3>Jurnal '+esc(r.journal.number)+'</h3>'+bookedTable(r.entries)+'</div>':'')+'<div id="previewBox"></div>'+
    (r.history.length?'<div class="panel"><h3>Riwayat</h3>'+r.history.map(a=>'<p class="listline">'+esc(a.action+' · '+a.actor+' · '+a.stamp+(a.reason?' · '+a.reason:''))+'</p>').join('')+'</div>':'')+
    '<div class="buttons">'+buttons.join('')+'</div><div id="inlineAction"></div>');
}
async function doStep(action,extra={}){
  const d=currentDetail.doc,r=await change(action,{id:d.id,version:d.version,...extra});
  await showDetail(r.id);await render();
}
function actionForm(kind){
  const d=currentDetail?.doc;
  if(['returnDoc','reverseDoc','voidDoc'].includes(kind)){
    $('inlineAction').innerHTML='<form id="stepForm" data-kind="'+kind+'" class="panel">'+(kind==='reverseDoc'?field('Tanggal pembalikan',input('date',ctx.today,'date','required min="'+esc(d.date)+'"')):'')+field('Alasan',input('reason','','text','required maxlength="500"'))+'<button class="gap">Konfirmasi</button></form>';return;
  }
  modal('Kunci periode','<form id="configForm">'+field('Unit kerja',select('outlet',options(ctx.outlets.filter(o=>ctx.finOutlets.includes(o.id)),filt().outlet)))+
    field('Bulan terakhir yang akan dikunci',input('month',filt().to.slice(0,7),'month','required'))+
    '<p class="hint">Semua tanggal sampai akhir bulan ini akan terkunci untuk outlet terpilih.</p><label class="checks"><input type="checkbox" required> Saya sudah meninjau laporan dan HPP.</label><div class="buttons"><button>Kunci periode</button></div></form>');
}
async function handle(act,id,el){
  if(act.startsWith('ota-'))return otaAction(act,id,el);
  switch(act){
    case 'wikiEdit':return wikiForm(id);
    case 'wikiOpen':return wikiOpen(id);
    case 'wikiPage':page=Number(id);return render();
    case 'wikiRemove':{
      const row=await rpc('wikiDetail',{id});
      if(section!=='wiki')return;
      if(!row.editable)throw Error('Hanya penambah tautan yang dapat menghapusnya.');
      return oform('Hapus tautan Wiki?','wikiDelete','<p>Hapus <b>'+esc(row.title)+'</b> dari Wiki? File asli tetap tersimpan di Google Drive.</p>',{base:{id,version:row.version},submitLabel:'Hapus tautan'});
    }
    case 'nav':return navigate(id,el?.dataset?.view);
    case 'viewTaskExample':{
      if(currentExample()?.id===id)modal('Contoh tugas',exampleCard());
      return;
    }
    case 'taskFilters':{
      workQ.filtersOpen=!workQ.filtersOpen;
      $('taskFilters').hidden=!workQ.filtersOpen;
      el.setAttribute('aria-expanded',String(workQ.filtersOpen));
      return;
    }
    case 'hideExample':{
      const origin=ctx,selected=currentExample();
      if(!selected || selected.id!==id)return;
      await change('hideExample',{example:id,room:room.id});
      if(origin!==ctx)return;
      ctx.examples=ctx.examples.filter(item=>item.id!==id);if($('dialog').open && $('dialogTitle').textContent==='Contoh tugas')closeModal();return render();
    }
    case 'copyExample':{
      const item=currentExample();
      if(item?.id!==id || !['tasks','tasks.marketing','agenda.task'].includes(id) || !has('task.update'))return;
      return formTugasSaya(null,null,{name:item.title,description:item.detail,priority:id==='agenda.task'?'Tinggi':'Normal',end:dayShift(ctx.today,1)});
    }
    case 'tab':return navigate(section,id);
    case 'profileGoal':return oform('Target kerja saya','profileGoal',field('Target',input('goal',(await rpc('overview',{view:primaryRole})).goal,'text','maxlength="400"')),{base:{}});
    case 'profileFile':return oform('Dokumen pribadi','profileFile',fileField('Dokumen (PDF, JPG, PNG, maks. 2 MiB)'),{base:{}});
    case 'budgetForm':return budgetEntry();
    case 'bankUnmatch':return oform('Batalkan pencocokan','bankUnmatch',field('Alasan',input('reason','','text','required maxlength="350"')),{base:{statement:bankStatementId,line:id}});
    case 'bankAdd':return bankEntry();
    case 'accurateImport':return accurateDialog();
    case 'bankRow':return bankDetail(id);
    case 'bankMatch':await change('bankMatch',{statement:el.dataset.statement||bankStatementId,line:id});closeModal();return render();
    case 'page':page=+id;return render();
    case 'refresh':return render();
    case 'new':return editor(id);
    case 'detail':return showDetail(id);
    case 'edit':return editor(currentDetail.doc.type,currentDetail);
    case 'addLine':return addLine();
    case 'removeLine':if($('entries').children.length<2)throw new Error('Sisakan minimal satu baris.');el.closest('.entry').remove();updateClaimTotal();return;
    case 'ledger':await navigate('accounting','ledger');account=id;page=1;return render();
    case 'csv':{const r=await rpc('csv',tableFilter());download(r.name,new Blob([r.data],{type:'text/csv;charset=utf-8'}));return;}
    case 'file':{const a=await rpc('evidence',{id});download(a.name,new Blob([Uint8Array.from(atob(a.data),c=>c.charCodeAt(0))],{type:a.mime}));return;}
    case 'preview':{const d=currentDetail.doc,r=await rpc('preview',{id:d.id});$('previewBox').innerHTML='<div class="panel"><h3>Pratinjau jurnal</h3>'+bookedTable(r.lines)+'<p class="gap">Total tiap sisi · '+rp(r.total)+'</p>'+(finance()&&d.status==='Diajukan'?button('Bukukan jurnal','postDoc','',''):'')+'</div>';return;}
    case 'submitDoc':return doStep('submit');
    case 'postDoc':return doStep('post');
    case 'returnDoc':case 'voidDoc':case 'reverseDoc':case 'closePeriod':return actionForm(act);
    case 'party':$('partyInline').innerHTML='<div class="toolbar">'+field('Nama mitra',input('inlineName','','text','maxlength="100"'))+button('Simpan mitra','saveParty',id)+'</div>';return;
    case 'saveParty':{const f=$('entryForm').elements,r=await change('party',{kind:id,outlet:f.outlet.value,name:f.inlineName.value});await reloadContext();const data=(id==='Customer'?ctx.customers:ctx.suppliers).filter(p=>p.outlet===f.outlet.value);f.party.innerHTML=options(data,r.id);$('partyInline').innerHTML='';return fetchBills();}
    case 'print':{const r=await rpc('invoice',{id:currentDetail.doc.id}),d=r.doc;
      $('printArea').innerHTML='<h2>'+esc(r.company)+'</h2><h1>Invoice</h1><p>'+esc(d.number+' · '+d.date+' · '+r.outlet)+'</p><p>Kepada '+esc(r.party)+'</p><p>'+esc(d.due?'Jatuh tempo '+d.due:'Penjualan tunai')+'</p>'+(d.reversedBy?'<h2>SUDAH DIBALIK</h2>':'')+'<table><tr><th>Uraian</th><th>Jumlah</th></tr>'+r.lines.map(l=>'<tr><td>'+esc(l.label||ctx.types[d.type])+'</td><td>'+rp(l.amount)+'</td></tr>').join('')+'</table><h2 class="gap">Total '+rp(d.total)+'</h2><p>'+esc(d.memo)+'</p>';window.print();return;}
    default:return workAction(act,id,el);
  }
}
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-act]');if(!el)return;
  guarded(async()=>{
    const act=el.dataset.act,clock=act==='clockIn'||act==='clockOut',label=el.textContent;
    if(clock){el.textContent='Memproses absensi…';el.setAttribute('aria-busy','true');}
    try{await handle(act,el.dataset.id,el);}
    finally{if(clock){el.textContent=label;el.removeAttribute('aria-busy');}}
  },el);
});
document.addEventListener('change',e=>guarded(async()=>{
  const form=e.target.closest('#entryForm');if(!form)return;
  if(['type','outlet'].includes(e.target.name)){bills=[];specific(form.elements.type.value,{},form.elements.outlet.value);await fetchBills();}
  if(['party','date'].includes(e.target.name))await fetchBills();
}));
document.addEventListener('submit',e=>{
  if(['filters','loginForm','opsForm','opsQuery','cmsForm','otaForm','agendaQuery'].includes(e.target.id))return;e.preventDefault();const form=e.target,submitter=e.submitter;
  if(form.dataset.busy==='yes')return;form.dataset.busy='yes';
  guarded(async()=>{
    if(form.id==='entryForm')await sendForm(submitter?.value==='submit');
    if(form.id==='wikiSearch'){search=form.elements.q.value.trim();page=1;await render();}
    if(form.id==='searchForm'){search=$('findText').value;statusFilter=$('chooseStatus')?.value||'';account=$('chooseAccount')?.value||'';page=1;await render();}
    if(form.id==='stepForm')await doStep({reverseDoc:'reverse',returnDoc:'return',voidDoc:'voidDraft'}[form.dataset.kind],fields_(form));
    if(form.id==='configForm'){await change('close',fields_(form));closeModal();await render();}
  },submitter).finally(()=>{delete form.dataset.busy;});
});
function accurateDialog(){
  modal('Impor akun perkiraan Accurate',
    '<form id="accurateForm">'+field('Excel Accurate (.xlsx)',input('xlsx','','file','required accept=".xlsx"'))+
    '<p class="hint">Pilih ekspor Daftar Akun. Periksa akun induk, padanan kode lama, dan akun baru sebelum menyimpan.</p>'+
    '<button type="submit">Lihat pratinjau</button><section id="accurateReview" aria-live="polite"></section></form>');
  const form=$('accurateForm'), fileInput=form.elements.xlsx, review=$('accurateReview');
  let selection=0;
  fileInput.onchange=()=>{selection++;review.innerHTML='';$('dialogError').textContent='';};
  form.onsubmit=event=>{
    event.preventDefault();
    const file=fileInput.files[0], version=++selection;
    review.innerHTML='';$('dialogError').textContent='';
    guarded(async()=>{
      if(!file || !/\.xlsx$/i.test(file.name) || file.size>1048576)throw Error('Pilih ekspor .xlsx hingga 1 MB.');
      const payload=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onerror=()=>reject(Error('File Excel gagal dibaca. Coba pilih ulang.'));
        reader.onload=()=>resolve(String(reader.result).split(',')[1]);
        reader.readAsDataURL(file);
      });
      const plan=await rpc('accuratePreview',{file:payload});
      if(version!==selection||!form.isConnected)return;
      const changes=plan.moves.map(m=>'<li>'+esc(m.old)+' → '+esc(m.code)+' · '+esc(m.name)+'</li>').join('');
      const rows=plan.rows.map(r=>'<tr><td>'+esc(r.code)+'</td><td>'+esc(r.name)+'</td><td>'+esc(r.parent||'—')+'</td><td>'+esc(r.kind)+'</td><td>'+esc(r.action)+(r.old && r.old!==r.code?' · '+esc(r.old)+' → '+esc(r.code):'')+'</td></tr>').join('');
      review.innerHTML='<h3>Pratinjau '+plan.total+' akun</h3><p>'+plan.added+' baru · '+plan.reused+' terhubung ke akun lama · '+plan.same+' sudah ada · '+plan.parents+' induk.</p>'+
        '<p>'+plan.opening+' baris berisi saldo awal di Excel. Impor ini hanya menyimpan master akun.</p>'+
        (changes?'<p>Kode lama berikut mendapat awalan RK- agar kedua akun tetap terpisah. Riwayat jurnal tetap memakai ID semula.</p><ul>'+changes+'</ul>':'')+
        '<details><summary>Rincian kode dan padanan</summary><div class="tablebox"><table><thead><tr><th>Kode</th><th>Nama</th><th>Induk</th><th>Jenis</th><th>Tindakan</th></tr></thead><tbody>'+rows+'</tbody></table></div></details>'+
        (plan.added||plan.reused||plan.moves.length?'<button type="button" id="accurateSave">Simpan master akun</button>':'<p>Seluruh akun sudah terdaftar.</p>');
      const btn=$('accurateSave');
      if(btn)btn.onclick=()=>guarded(async()=>{
        $('dialogError').textContent='';
        fileInput.disabled=true;
        try{
          const result=await change('accurateApply',{file:payload,signature:plan.signature});
          closeModal();await reloadContext();page=1;await render();
          notice(result.total+' akun Accurate terdaftar. '+result.added+' baru, '+result.reused+' dihubungkan.');
        }finally{fileInput.disabled=false;}
      },btn);
    },form.querySelector('[type="submit"]'));
  };
}


let agendaBucket='open',otaUnit='',otaFormState=null;
const agendaLabels={open:'Semua terbuka',planned:'Menunggu check-out',late:'Lewat jatuh tempo',today:'Hari ini',next:'Berikutnya',done:'Selesai'};
const otaBanks=(book='OTA')=>ctx.wallets.filter(w=>w.kind==='BANK'&&w.book===book);
const agendaBankPay=()=>has('fin.post') && has('fin.pay');
function otaUnitField(id,current,all){
  const units=ctx.outlets.filter(o=>ctx.finOutlets.includes(o.id));
  return field('Unit pembukuan',select(id,(all?opt('','Semua unit',current):'')+options(units,current)));
}
function agendaHome(data){
  if(!data)return '';
  return panel('Timeline Finance','<p class="meta">Per '+idDate(data.today)+'</p>'+
    '<div class="tabs">'+['late','today','next','planned'].map(k=>button(agendaLabels[k]+' · '+data.counts[k],'ota-open',k)).join('')+'</div>'+
    (data.rows.map(r=>'<div class="row"><div>'+button(r.name,r.booking?'ota-detail':'detail',r.booking||r.id,'link')+
      '<small>'+esc(r.kind+' · '+r.number)+' · '+(r.bucket==='planned'?'Perkiraan ':'')+idDate(r.due)+'</small></div><b>'+rp(r.balance)+'</b></div>').join('')||
      empty('Seluruh pembayaran sudah ditindaklanjuti.')));
}
function otaPager(data){
  return '<div class="pager">'+data.count+' catatan · Halaman '+data.page+
    (data.page>1?button('Kembali','page',data.page-1):'')+(data.page*data.size<data.count?button('Berikutnya','page',data.page+1):'')+'</div>';
}
async function otaPage(){
  const agenda=section==='agenda',query={search,outlet:otaUnit,page,bucket:agendaBucket};
  const selfTools=agenda && has('task.update')
    ? '<div class="buttons">'+button('+ Tugas saya','ownTask','','')+button('Daftar tugas saya','ota-open','mine')+'</div>':'';
  if(agenda && agendaBucket==='mine' && selfTools){
    const data=await rpc('workList',{kind:'tasks',personal:true,page});
    return selfTools+button('Kembali ke jadwal pembayaran','ota-open','open')+
      panel('Tugas saya',data.rows.map(t=>'<div class="row">'+button(t.name,'taskDetail',t.id,'link')+
        '<span>'+esc(t.status)+' · '+idDate(t.end)+'</span></div>').join('')||empty('Belum ada tugas.'))+otaPager(data);
  }
  const data=await rpc(agenda?'agenda':'otaBookings',query);
  const toolbar='<form id="agendaQuery" class="toolbar">'+field('Cari',input('query',search,'search','maxlength="120" placeholder="Nomor atau nama"'))+
    otaUnitField('unit',otaUnit,true)+'<button class="secondary">Terapkan</button></form>';
  if(!agenda){
    const buttons=(agendaBankPay()?button('+ Booking','ota-new','',''):'')+button('Laporan dana booking','ota-cash');
    return '<div class="buttons">'+buttons+'</div>'+toolbar+panel('Booking & mitra',data.rows.map(b=>'<div class="row"><div>'+
      button(b.number,'ota-detail',b.id,'link')+' · '+esc(b.customer)+'<small>'+esc(b.partners)+' · '+idDate(b.date)+'</small></div>'+
      '<div>'+rp(b.gross)+'<small>'+(b.cancelled?'Dibatalkan':b.closing?'Check-out dikonfirmasi':'Menunggu check-out')+'</small></div></div>').join('')||empty('Belum ada booking yang cocok.'))+otaPager(data);
  }
  const tabs='<div class="tabs">'+Object.entries(agendaLabels).map(([k,v])=>button(v+(k==='open'?'':' · '+data.counts[k]),'ota-open',k,agendaBucket===k?'on':'')).join('')+'</div>';
  return selfTools+(writer()?button('+ Tagihan operasional','new','BILL'):'')+tabs+toolbar+panel('Jadwal per '+idDate(data.today),
    data.rows.map(r=>'<div class="row"><div>'+button(r.name,r.booking?'ota-detail':'detail',r.booking||r.id,'link')+
      '<small>'+esc(r.kind+' · '+r.number)+' · '+idDate(r.due)+'</small><small>'+esc(agendaLabels[r.bucket])+
      (r.bucket==='planned'?' · Tanggal perkiraan':!r.posted?' · Perlu dibukukan':r.balance>0&&r.balance<r.amount?' · Sebagian dibayar':'')+'</small></div>'+
      '<div><b>'+rp(r.balance)+'</b><small>'+(r.posted&&r.balance&&agendaBankPay()?button(r.booking?'Catat payout':'Catat pembayaran',
      r.booking?'ota-pay':'ota-opay',r.id,'link'):'')+'</small></div></div>').join('')||empty('Belum ada pembayaran untuk pilihan ini.'))+otaPager(data);
}
function otaForm(title,mode,body,state,submit){
  otaFormState={mode,...state};modal(title,'<form id="otaForm">'+body+'<div class="buttons"><button>'+esc(submit)+'</button></div></form>');
}
function otaPartRow(kind){
  return '<fieldset class="entry"><legend>'+esc(kind)+'</legend><div class="formgrid">'+
    '<input type="hidden" name="kind" value="'+esc(kind)+'">'+field('Nama '+kind,input('partner','','text','required maxlength="120"'))+
    field('Hak mitra (Rp)',moneyInput('amount',''))+field('Jeda dari check-out (hari kalender)',input('delay',3,'number','required min="0" max="365" step="1"'))+
    '</div>'+(kind==='Merchant'?button('Hapus merchant','ota-remove'):'')+'</fieldset>';
}
function otaNew(){
  otaForm('Booking baru','otaPlan','<div class="formgrid">'+otaUnitField('outlet',otaUnit,false)+
    field('Nomor booking',input('number','','text','required maxlength="80"'))+field('Nama customer',input('customer','','text','required maxlength="120"'))+
    field('Tanggal reservasi',input('date',ctx.today,'date','required max="'+esc(ctx.today)+'"'))+
    field('Rencana check-out',input('expected',ctx.today,'date','required'))+field('Nilai reservasi (Rp)',moneyInput('gross',''))+
    '</div><h3 class="gap">Pembagian menurut perjanjian</h3><div id="otaParts">'+otaPartRow('Vila')+'</div>'+
    button('Tambah merchant add-on','ota-add')+'<p class="hint">Selisih pembayaran dan hak mitra dicatat sebagai komisi saat check-out dikonfirmasi.</p>',{},'Simpan booking');
}
async function otaOpenDetail(id){
  const selection=++selectionSeq,d=await rpc('otaDetail',{booking:id}),b=d.booking;if(selection!==selectionSeq||!ctx)return;
  modal('Booking '+b.number,pair('Customer',b.customer)+(!d.cancelled&&d.editable&&has('fin.post')?button('Ubah reservasi','ota-edit',id)+(d.received===0?button('Batalkan reservasi','ota-cancel',id):''):'')+pair('Nilai reservasi',rp(b.gross))+pair('Diterima dari customer',rp(d.received))+pair('Sisa pembayaran',rp(b.gross-d.received))+(!d.cancelled&&!b.closing&&d.received<b.gross&&agendaBankPay()?button('Catat DP / pelunasan','ota-instalment',id):'')+
    pair(b.closing?'Check-out terkonfirmasi':'Rencana check-out',idDate(b.checkout||b.expected))+
    pair(b.closing?'Komisi dibukukan':'Estimasi komisi',rp(d.commission))+
    panel('Pembayaran mitra',d.shares.map(s=>'<div class="listline"><b>'+esc(s.kind+' · '+s.name)+'</b>'+
      '<p>Hak '+rp(s.amount)+' · Dibayar '+rp(s.paid)+' · Sisa '+rp(s.balance)+'</p>'+
      (d.cancelled?'':'<p>'+(b.closing?'Jatuh tempo '+idDate(s.due):'Perkiraan payout '+idDate(dayShift(b.expected,s.delay)))+'</p>')+
      (b.closing&&s.balance&&agendaBankPay()?button('Catat payout','ota-pay',s.id):'')+'</div>').join(''))+
    (d.cancelled?'<p>Booking dibatalkan.</p>':!b.closing&&d.received===b.gross&&has('fin.post')?button('Konfirmasi check-out','ota-checkout',id,''):'')+
    panel('Riwayat dan jurnal',d.docs.map(x=>'<div class="row"><div>'+button(x.number,'detail',x.id,'link')+' · '+esc(x.memo)+
      '<small>'+idDate(x.date)+(x.reversedBy?' · Dibalik':'')+'</small></div><b>'+rp(x.total)+'</b></div>').join('')));
}
function otaCloseForm(data){
  const b=data.booking,date=b.expected<=ctx.today&&b.expected>=b.date?b.expected:ctx.today;
  otaForm('Konfirmasi check-out · '+b.number,'otaCheckout',field('Tanggal check-out aktual',input('date',date,'date','required min="'+esc(b.date)+'" max="'+esc(ctx.today)+'"'))+
    '<h3 class="gap">Jadwal menurut perjanjian</h3>'+data.shares.map(s=>field(s.name+' · jatuh tempo',input(s.id,dayShift(date,s.delay),'date','required'))).join('')+
    '<p class="hint">Tanggal awal dihitung dalam hari kalender. Sesuaikan jika kontrak memakai hari kerja atau hari libur.</p>',
    {booking:b.id,version:b.version,shares:data.shares},'Konfirmasi dan bukukan pembagian');
}
function otaPaymentForm(item,booking){
  otaForm((booking?'Catat payout · ':'Catat pembayaran · ')+item.name,booking?'otaPayout':'agendaPayBill',
    pair('Sisa sebelum transfer',rp(item.balance))+field('Tanggal transfer berhasil',input('date',ctx.today,'date','required min="'+esc(item.minDate)+'" max="'+esc(ctx.today)+'"'))+
    field('Jumlah yang ditransfer (Rp)',input('amount',item.balance,'number','required min="1" max="'+esc(item.balance)+'" step="1"'))+
    field('Rekening sumber',select('wallet',options(otaBanks(booking?'OTA':'OPS'),booking?'MONETA':'BANK')))+
    field('Referensi transfer Moneta / bank',input('reference','','text','required maxlength="140"')),
    booking?{share:item.id,version:item.version}:{bill:item.id,balance:item.balance,version:item.version},'Catat transfer berhasil');
}
async function otaAction(action,id,el){
  switch(action){
    case 'ota-open':return navigate('agenda',id);
    case 'ota-cash':return navigate('reports','bookingCash');
    case 'ota-new':return otaNew();
    case 'ota-add':$('otaParts').insertAdjacentHTML('beforeend',otaPartRow('Merchant'));return;
    case 'ota-remove':el.closest('fieldset').remove();return;
    case 'ota-detail':return otaOpenDetail(id);
    case 'ota-cancel':case 'ota-edit':{
      const d=await rpc('otaDetail',{booking:id}),b=d.booking,state={booking:id,version:b.version,shares:d.shares};
      if(action==='ota-cancel')return otaForm('Batalkan '+b.number,'bookingCancel',field('Alasan',input('reason','','text','required maxlength="450"')),state,'Batalkan reservasi');
      return otaForm('Ubah '+b.number,'bookingEdit',field('Nama customer',input('customer',b.customer,'text','required'))+
        field('Rencana check-out',input('expected',b.expected,'date','required'))+field('Nilai reservasi',moneyInput('gross',b.gross))+
        d.shares.map(s=>'<fieldset class="entry"><legend>'+esc(s.kind)+'</legend>'+field('Nama mitra',input('name_'+s.id,s.name,'text','required'))+
          field('Hak mitra',moneyInput('amt_'+s.id,s.amount))+field('Jeda (hari)',input('days_'+s.id,s.delay,'number','required min="0" max="365"'))+'</fieldset>').join(''),state,'Simpan perubahan');
    }
    case 'ota-instalment':{
      const d=await rpc('otaDetail',{booking:id}),sisa=d.booking.gross-d.received;
      otaForm('Terima pembayaran · '+d.booking.number,'otaInstallment',
        field('Nominal diterima (Rp)',input('amount',sisa,'number','required min="1" max="'+sisa+'"'))+
        field('Tanggal masuk',input('date',ctx.today,'date','required'))+field('Rekening penerima',select('wallet',options(otaBanks())))+
        field('Referensi bank atau Moneta',input('reference','','text','required maxlength="140"')),
        {booking:id,version:d.booking.version},'Catat pembayaran');
      return;
    }
    case 'ota-checkout':return otaCloseForm(await rpc('otaDetail',{booking:id}));
    case 'ota-pay':{
      const state=await rpc('agendaItem',{share:id});
      return otaPaymentForm(state,true);
    }
    case 'ota-opay':return otaPaymentForm(await rpc('agendaItem',{bill:id}),false);
  }
}
document.addEventListener('change',e=>{
  const f=e.target.form;
  if(f?.id==='otaForm'&&otaFormState.mode==='otaCheckout'&&e.target.name==='date'&&e.target.value){
    for(const s of otaFormState.shares)f.elements.namedItem(s.id).value=dayShift(e.target.value,s.delay);
  }
});
document.addEventListener('submit',e=>{
  const f=e.target;
  if(f.id==='agendaQuery'){e.preventDefault();search=f.elements.query.value;otaUnit=f.elements.unit.value;page=1;render();return;}
  if(f.id!=='otaForm')return;
  e.preventDefault();
  if(f.dataset.busy==='yes')return;
  f.dataset.busy='yes';
  guarded(async()=>{
    const state=otaFormState,raw=Object.fromEntries(new FormData(f)),mode=state.mode;
    let p;
    if(mode==='otaPlan'){
      p={number:raw.number,customer:raw.customer,date:raw.date,expected:raw.expected,gross:Number(raw.gross),wallet:raw.wallet,outlet:raw.outlet,reference:raw.reference,
        shares:Array.from(f.querySelectorAll('#otaParts fieldset')).map(row=>{
          const val=name=>row.querySelector('[name="'+name+'"]').value;
          return {kind:val('kind'),name:val('partner'),amount:Number(val('amount')),delay:Number(val('delay'))};
        })};
    }else if(mode==='bookingEdit'||mode==='bookingCancel'){
      p={booking:state.booking,version:state.version};
      if(mode==='bookingCancel')p.reason=raw.reason;
      else Object.assign(p,{customer:raw.customer,expected:raw.expected,gross:Number(raw.gross),shares:state.shares.map(s=>({id:s.id,name:raw['name_'+s.id],amount:Number(raw['amt_'+s.id]),delay:Number(raw['days_'+s.id])}))});
    }else if(mode==='otaCheckout'){
      p={booking:state.booking,version:state.version,date:raw.date,dates:Object.fromEntries(state.shares.map(s=>[s.id,raw[s.id]]))};
    }else{
      p={date:raw.date,reference:raw.reference,wallet:raw.wallet,amount:Number(raw.amount),version:state.version};
      if(mode==='otaInstallment')p.booking=state.booking;else if(mode==='otaPayout')p.share=state.share;else Object.assign(p,{bill:state.bill,balance:state.balance});
    }
    const signature=JSON.stringify(p);
    const result=state.done?.signature===signature?state.done.result:await change(mode,p);
    state.done={signature,result};
    if(mode==='agendaPayBill')await showDetail(result.doc);else await otaOpenDetail(result.id);
    await render();
  },e.submitter).finally(()=>{delete f.dataset.busy;});
});

let workQ={},workOpts={},currentWork=null,cms={},editorState=null;
const idDate=v=>v?new Intl.DateTimeFormat('id-ID',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(v.slice(0,10)+'T00:00:00Z')):'—';
const localTime=v=>v?new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:ctx.timezone}).format(new Date(v)):'—';
const states=['Belum Mulai','Dikerjakan','Perlu Review','Terkendala','Selesai'];
const dayShift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);
const pbtn=(label,act,id)=>button(label,act,id,'link');
const pair=(label,value)=>'<div class="row"><span>'+esc(label)+'</span><b>'+esc(value)+'</b></div>';
const panel=(title,html)=>'<section class="panel"><h2>'+esc(title)+'</h2>'+html+'</section>';
const badges=(items)=>'<div class="grid">'+items.map(([k,v])=>'<div class="card">'+esc(k)+'<strong>'+esc(v)+'</strong></div>').join('')+'</div>';
function resetWork(){workQ={kind:{attendance:'attendance',tasks:'tasks',claims:'claims'}[section],personal:primaryRole==='Karyawan'||(section==='tasks'&&primaryRole==='Finance'),page:1,mode:'Daftar',week:ctx.today,search:'',from:'',to:'',outlet:'',user:'',division:'',status:'',monthly:false};}
function navPill(label,act,id,on){return button(label,act,id,on?'':'secondary');}
function tombolAbsen(open){
  const status=open?.overtimeStart?'Sedang lembur sejak '+localTime(open.overtimeStart):open?'Sedang bekerja · masuk '+localTime(open.actualIn):'Siap memulai sesi kerja';
  return '<div class="shift">'+button(open?.overtimeStart?'Selesai lembur & pulang':open?'Absen Pulang':'Absen Masuk',open?'clockOut':'clockIn',
    open?.id||'',open?'shift-out':'shift-in')+'<small>'+esc(status)+'</small></div>';
}
async function formTugasSaya(old,parent,sample){
  const opts=await rpc('workOptions'), r=old||sample||{}, fixed=!!(old||parent);
  const unit=fixed?currentWork.project.outlet:'';
  if(!opts.personalOutlets.length)throw Error('Hubungi Owner untuk penugasan unit kerja.');
  oform(old?'Edit tugas saya':parent?'Tambah subtugas':'Tambah tugas saya','taskSave',
    field('Nama tugas',input('name',r.name,'text','required maxlength="180" autofocus'))+
    field('Unit kerja',select('outlet',options(opts.personalOutlets,unit),fixed?'disabled':''))+
    field('Detail pekerjaan','<textarea name="description" maxlength="1500">'+esc(r.description||'')+'</textarea>')+
    field('Prioritas',choices('priority',['Rendah','Normal','Tinggi'],r.priority||'Normal'))+
    field('Mulai',input('start',r.start||(parent&&parent.end<ctx.today?parent.end:ctx.today),'date','required'))+
    field('Tenggat',input('end',r.end||parent?.end||ctx.today,'date','required'))+taskExtras(r)+fileField('Lampiran (opsional)'),
    {base:{personal:true,parent:parent?.id||r.parent||'',...(fixed?{outlet:unit}:{}),...(old?{id:r.id,version:r.version}:{})}});
}
function taskExtras(r){
  return field('Anggaran tugas (Rp)',input('budget',r.budget||0,'number','min="0" step="1"'))+
    field('Jenis tugas',select('milestone',opt('','Tugas biasa',r.milestone?'yes':'')+opt('yes','Tonggak proyek',r.milestone?'yes':'')));
}
function personalActionsHtml(){
  const buttons=(has('task.update')?button('+ Tugas saya','ownTask','','')+button('Tugas saya','myTasks'):'')+
    (has('claim.self')?button('Ajukan reimburse','newClaim'):'');
  return buttons?'<div class="buttons personal-actions">'+buttons+'</div>':'';
}
function overviewHtml(d){
  const role=primaryRole,detail=(r)=>pbtn(r.name,'taskDetail',r.id)+' · '+esc(r.status)+' · '+idDate(r.end);
  let html='';
  if(room.division && role==='Karyawan')return panel('Tugas '+room.label,d.tasks.map(t=>'<p>'+detail(t)+'</p>').join('')||empty('Belum ada tugas aktif.'));
  if(role==='Karyawan'){
    html='<div class="metric"><div>Ruang pribadi<strong>'+esc(ctx.profile.name)+'</strong><small>'+idDate(d.today)+'</small></div></div><div class="buttons">'+
    (has('task.update')?button('+ Tugas saya','ownTask','','')+button('Laporkan Pengerjaan','myTasks'):'')+(has('claim.self')?button('Ajukan Reimburse','newClaim'):'')+'</div>'+
    panel('Tugas dan tenggat',d.tasks.map(t=>'<p class="listline">'+detail(t)+'</p>').join('')||empty('Belum ada tugas aktif.'))+
    panel('Reimburse saya',d.recentClaims.map(c=>'<div class="row">'+pbtn(c.number,'claimDetail',c.id)+'<span>'+esc(c.status)+'</span></div>').join('')||empty('Belum ada pengajuan.'));
  }else if(role==='Kepala'||role==='Owner'){
    html=badges([['Proyek',d.projectCount],['Tugas terlambat',d.late],['Terkendala',d.blocked],...(role==='Owner'?[['Hadir hari ini',d.presence]]:[])])+
      '<div class="panels">'+panel(role==='Owner'?'Progres per divisi':'Beban tugas per anggota', (role==='Owner'?d.divisions.map(x=>pair(x.name,x.done+' / '+x.total+' selesai')):Object.entries(d.workload).map(([k,v])=>pair(k,v+' tugas'))).join('')||empty('Belum ada tugas.'))+
      panel('Update pekerjaan terbaru',d.recent.map(h=>'<p class="listline">'+pbtn(h.name,'taskDetail',h.task)+'<br>'+esc(h.work)+' · '+esc(h.status)+'</p>').join('')||empty('Belum ada laporan pengerjaan.'))+'</div>';
    if(role==='Owner')html+=panel('Status reimburse',Object.entries(d.counts).map(([k,v])=>pair(k,v)).join('')||empty('Belum ada pengajuan.'));
  }else if(role==='HR'){
    html=badges([['Hadir hari ini',d.presence],['Lembur menunggu HR',d.overtimePending],['Periksa reimburse',d.counts['Diajukan ke HR']||0],['Diserahkan ke Finance',(d.counts['Menunggu Pembukuan']||0)+(d.counts['Menunggu Pembayaran']||0)+(d.counts.Dibayar||0)]])+
      '<div class="buttons">'+button('Periksa lembur','goOvertime')+button('Periksa reimburse','goClaims','Diajukan ke HR')+'</div>';
  }else if(role==='Finance'){
    html='<div class="buttons finance-queue">'+button('Menunggu pembukuan · '+(d.counts['Menunggu Pembukuan']||0),'goClaims','Menunggu Pembukuan')+button('Menunggu pembayaran · '+(d.counts['Menunggu Pembayaran']||0),'goClaims','Menunggu Pembayaran')+'</div>';
  }
  return html;
}
function taskToolbar(q,options,filters){
  const mode=q.mode,projectMode=mode==='Proyek';
  const scopeButton=(label,id,active)=>'<button type="button" data-act="personal" data-id="'+id+'" aria-pressed="'+active+'">'+esc(label)+'</button>';
  const scope='<div class="task-scope" role="group" aria-label="Cakupan tugas">'+scopeButton('Tugas saya','yes',q.personal)+scopeButton('Semua yang diizinkan','no',!q.personal&&!q.reviewInbox)+(ctx.reviewInbox?scopeButton('Review untuk saya','review',!!q.reviewInbox):'')+'</div>';
  const views=[['Daftar','list'],['Kanban','board'],['Kalender','calendar'],['Proyek','folder']];
  const pages=views.map(([label,icon])=>'<button type="button" data-act="workMode" data-id="'+label+'" aria-pressed="'+(label===mode)+'">'+navIcon(icon)+'<span>'+label+'</span></button>').join('');
  let actions=has('task.update')?button('+ Tugas saya','ownTask','','task-add'):'';
  if(has('task.manage')){
    actions+=button('+ Proyek','newProject');
    if(options.projects.some(p=>!p.id.startsWith('SELF/')))actions+=button('+ Tugas tim','newTask');
  }
  const first='<div class="task-tools-main">'+(projectMode?'':scope)+'<div class="task-tools-actions">'+actions+'</div></div>';
  const activeFilters=!!(q.search||q.outlet||q.status||q.project||q.milestones||q.overdue||workQ.from||workQ.to);
  return '<section class="task-tools" aria-label="Pilihan tugas dan tampilan">'+first+
    '<div class="task-viewbar"><div class="task-views" role="group" aria-label="Tampilan pekerjaan">'+pages+'</div>'+
    '<button type="button" class="task-filter-toggle" data-act="taskFilters" aria-controls="taskFilters" aria-expanded="'+!!q.filtersOpen+'">'+navIcon('settings')+' Filter'+(activeFilters?' <span class="filter-dot" aria-label="Filter aktif"></span>':'')+'</button></div>'+
    '<div id="taskFilters"'+(q.filtersOpen?'':' hidden')+'>'+filters+'</div></section>';
}

async function workPageHtml(token){
  const taskPage=section==='tasks',q={...workQ};
  if(q.mode==='Kalender'){q.from=q.week;q.to=dayShift(q.week,6);}
  let data,pageOptions;
  if(taskPage){
    const result=await rpc('taskPage',q);
    data=result.list;pageOptions=result.options;
  }else{
    pageOptions=await rpc('workOptions');
    if(token!==epoch)return '';
    data=await rpc('workList',q);
  }
  if(token!==epoch)return '';
  workOpts=pageOptions;
  const kind=q.kind;
  let toolbar='';
  if(section==='attendance'){
    const shift=has('time.self')?(!pageOptions.open?field('Lokasi kerja',select('shiftMode',opt('Kantor','Kantor')+opt('Remote','Remote'),'id="shiftMode"')):'')+tombolAbsen(pageOptions.open):'';
    toolbar='<div class="work-toolbar-row"><div class="buttons work-actions">'+shift+'</div></div><div class="buttons">'+
      navPill('Kehadiran','kind','attendance',kind==='attendance'&&!q.monthly)+navPill('Lembur','kind','overtime',kind==='overtime')+
      navPill('Rekap bulanan','kind','monthly',q.monthly)+(kind==='attendance'?button('Ekspor CSV','timeCSV'):'')+'</div>';
  }else if(section==='claims'){
    toolbar='<div class="buttons">'+(has('claim.self')?button('+ Ajukan reimburse','newClaim','',''):'')+'</div>';
  }
  const attrs=' maxlength="120"';const optBlank=(text,value,rows)=>opt('',text,value)+options(rows,value);
  const statuses=kind==='claims'?['Draft','Diajukan ke HR','Perlu Revisi','Ditolak','Menunggu Pembukuan','Menunggu Pembayaran','Dibayar']:kind==='tasks'?states:kind==='overtime'?['Berlangsung','Menunggu HR','Disetujui','Ditolak']:kind==='projects'?['Aktif','Selesai']:['Terbuka','Lengkap'];
  const focus=q.milestones?'mile':q.overdue?'late':'all';
  const focusField=taskPage && kind==='tasks'?field('Tampilkan',select('taskFocus',opt('all','Semua tenggat',focus)+opt('mile','Tonggak proyek',focus)+opt('late','Terlambat',focus))):'';
  const filters='<form id="opsQuery" class="toolbar">'+focusField+field('Cari',input('search',q.search,'search',attrs))+
    field('Unit kerja',select('outlet',optBlank('Semua unit',q.outlet,ctx.outlets)))+field('Status',select('status',opt('','Semua status')+statuses.map(s=>opt(s,s,q.status)).join('')))+
    (kind==='tasks'?field('Proyek',select('project',optBlank('Semua proyek',q.project,workOpts.projects))):'')+
    (q.mode==='Kalender'?'':field('Dari',input('from',q.from,'date'))+field('Sampai',input('to',q.to,'date')))+
    (section==='attendance'?field('Divisi',select('division',optBlank('Semua divisi',q.division,workOpts.timeDivisions||[])))+field('Karyawan',select('user',optBlank('Semua karyawan',q.user,workOpts.timePeople||[]))):'')+'<button>Terapkan</button></form>';
  if(taskPage)toolbar=taskToolbar(q,pageOptions,filters);
  else toolbar+='<details class="panel" '+(q.search||q.from||q.to||q.user||q.outlet||q.division||q.status?'open':'')+'><summary>Filter dan pencarian</summary>'+filters+'</details>';
  const rows=data.rows;
  function listing(r){
    if(q.monthly)return pair(r.name+' · '+outletName(r.outlet)+' · '+r.month,r.days+' hari · hadir '+r.minutes+' menit · lembur tercatat '+r.overtimeMinutes+' menit · lembur disetujui '+r.approvedOvertimeMinutes+' menit · '+r.open+' shift terbuka');
    if(kind==='attendance')return '<div class="row"><div>'+pbtn(r.name,'timeDetail',r.id)+'<small>'+idDate(r.day)+' · '+esc(outletName(r.outlet))+'</small></div><span>'+localTime(r.actualIn)+' — '+localTime(r.actualOut)+'</span></div>';
    if(kind==='overtime')return '<div class="row">'+pbtn(r.name+' · '+r.status,'timeDetail',r.id)+'<small>'+esc(idDate(r.day))+'</small><span>'+esc(r.actualOut?r.overtimeMinutes+' menit':'Sejak '+localTime(r.overtimeStart))+'</span></div>';
    if(kind==='claims')return '<div class="row"><div>'+pbtn(r.number+' · '+r.purpose,'claimDetail',r.id)+'<small>'+esc(r.name)+' · '+idDate(r.date)+'</small></div><div>'+esc(r.status)+'<small>'+rp(r.total)+'</small></div></div>';
    if(kind==='projects')return '<div class="row"><div>'+pbtn(r.name,'projectDetail',r.id)+'<small>'+esc(r.person)+' · '+esc(r.status)+'</small></div><span>'+idDate(r.start)+' — '+idDate(r.end)+'</span></div>';
    return '<div class="row"><div>'+pbtn((r.parent?'↳ ':'')+r.name,'taskDetail',r.id)+'<small>'+esc(r.person+' · '+r.projectName+' · '+r.priority)+'</small></div><span>'+esc(r.status)+'<small>'+idDate(r.end)+'</small></span></div>';
  }
  const sample=taskPage&&!q.reviewInbox&&q.mode!=='Kanban'?exampleCard():'';
  let list='';
  if(q.mode==='Kanban'){
    const props={tasks:rows,columns:states.filter(s=>s!=='Terkendala'),viewer:ctx.profile.id,editable:has('task.update'),
      example:taskPage&&!q.reviewInbox?currentExample():null,person:ctx.profile.name};
    list='<div id="task-board" data-props="'+esc(JSON.stringify(props))+'"></div>';
  }
  else if(q.mode==='Kalender'){
    const days=Array.from({length:7},(_,i)=>dayShift(q.week,i));
    const cell=(t,d)=>{const inRange=d>=t.start&&d<=t.end;
      return '<td class="gantt-day '+(inRange?'scheduled':'')+'" title="'+esc(t.name+' · '+d)+'">'+(inRange?
        '<button type="button" data-act="taskDetail" data-id="'+esc(t.id)+'" aria-label="'+esc(t.name+' '+d)+'" class="gantt-bar '+(d===t.start?'begin ':'')+(d===t.end?'end':'')+'">'+(t.milestone&&d===t.end?'◆':'')+'</button>':'')+'</td>';};
    list='<div class="toolbar">'+button('‹ Minggu','week','-7')+'<b>'+idDate(q.week)+' — '+idDate(days[6])+'</b>'+button('Minggu ›','week','7')+'</div><div class="tablebox"><table><thead><tr><th>Proyek / tugas</th>'+days.map(d=>'<th>'+idDate(d).split(' ').slice(0,2).join(' ')+'</th>').join('')+'<th>Status</th></tr></thead><tbody>'+(sample?'<tr><td colspan="9">'+sample+'</td></tr>':'')+rows.map(t=>'<tr><td>'+esc(t.projectName)+'<br>'+pbtn(t.name,'taskDetail',t.id)+'</td>'+days.map(d=>cell(t,d)).join('')+'<td>'+esc(t.status)+'</td></tr>').join('')+'</tbody></table></div>';
  }else list='<div class="panel">'+(sample+rows.map(listing).join('')||empty('Belum ada data yang cocok.'))+'</div>';
  return toolbar+list+'<div class="pager">'+data.count+' baris · Halaman '+data.page+(data.page>1?button('Kembali','workPage',data.page-1):'')+(data.page*data.size<data.count?button('Berikutnya','workPage',data.page+1):'')+'</div>';
}
async function pindahKartu(card,status){
  if(!card || !states.includes(status) || (card.dataset.status||card.closest('[data-lane]')?.dataset.lane)===status)return;
  if(card.dataset.busy)return;
  card.dataset.busy='1';
  try{
    if(status==='Perlu Review'){
      const seq=selectionSeq+1;
      await oDetail('task',card.dataset.task);
      if(seq===selectionSeq && currentWork?.row?.id===card.dataset.task)openTaskReview(currentWork);
      return;
    }
    await change('taskUpdate',{id:card.dataset.task,version:Number(card.dataset.version),status,
      work:'Mengubah status menjadi '+status+'.'});
    await render();
  }finally{delete card.dataset.busy;}
}
let kartuDiseret=null;
document.addEventListener('dragstart',e=>{
  const card=e.target.closest('.task-card[draggable="true"]');
  if(card){kartuDiseret=card;e.dataTransfer.setData('text/plain',card.dataset.task);}
});
document.addEventListener('dragend',()=>{kartuDiseret=null;});
document.addEventListener('dragover',e=>{if(kartuDiseret&&e.target.closest('[data-lane]'))e.preventDefault();});
document.addEventListener('drop',e=>{
  const lane=e.target.closest('[data-lane]');if(!lane||!kartuDiseret)return;
  e.preventDefault();const card=kartuDiseret;kartuDiseret=null;
  guarded(()=>pindahKartu(card,lane.dataset.lane));
});
document.addEventListener('change',e=>{
  const control=e.target;
  if(control.form?.id==='opsForm' && control.name==='status' && control.form.elements.reviewer){
    const reviewer=control.form.elements.reviewer;
    reviewer.disabled=control.value!=='Perlu Review';reviewer.required=!reviewer.disabled;
    reviewer.closest('[data-review-picker]').hidden=reviewer.disabled;
  }
  if(control.name!=='boardStatus')return;
  const task=currentWork?.row;
  if(!task || task.id!==control.dataset.task || control.value===task.status)return;
  const generation=roomGeneration, selection=selectionSeq;
  const status=control.value;
  if(status==='Perlu Review'){control.value=task.status;openTaskReview(currentWork);return;}
  guarded(async()=>{
    try{
      await change('taskUpdate',{id:task.id,version:task.version,status,work:'Mengubah status menjadi '+status+'.'});
    }catch(error){control.value=task.status;throw error;}
    if(generation!==roomGeneration)return;
    if(selection===selectionSeq && $('dialog').open)await oDetail('task',task.id);
    if(generation===roomGeneration)await render();
  },control);
});
function reviewInboxHtml(data){
  if(!data.count)return empty('Belum ada tugas yang menunggu review Anda.');
  const list=data.rows.map(t=>'<div class="row"><div>'+pbtn(t.name,'taskDetail',t.id)+
    '<small>'+esc(t.person)+' · '+localTime(t.requestedAt)+'</small></div><span>Tenggat '+idDate(t.end)+'</span></div>').join('');
  return panel('Menunggu review · '+data.count,list)+'<div class="pager">Halaman '+data.page+
    (data.page>1?button('Kembali','workPage',data.page-1):'')+
    (data.page*data.size<data.count?button('Berikutnya','workPage',data.page+1):'')+'</div>';
}
function reviewerOptions(detail,search='',chosen=''){
  const pending=detail.reviews?.find(r=>r.status==='Menunggu');
  const text=search.trim().toLocaleLowerCase('id');
  const choices=(detail.reviewers||[]).filter(r=>r.id!==pending?.reviewer && r.name.toLocaleLowerCase('id').includes(text));
  const groups=['Atasan langsung','Lintas divisi','Master / Direktur'].map(group=>{
    const people=choices.filter(p=>p.group===group);
    return people.length?'<optgroup label="'+esc(group)+'">'+options(people,chosen)+'</optgroup>':'';
  }).join('');
  return opt('',choices.length?'Pilih nama pemeriksa…':'Tidak ada pemeriksa yang cocok',chosen)+groups;
}
function reviewerField(detail,enabled=true){
  return '<div data-review-picker'+(enabled?'':' hidden')+'>'+
    field('Cari pemeriksa','<input type="search" data-review-search placeholder="Nama, jabatan, atau divisi" maxlength="100">')+
    field('Pemeriksa',select('reviewer',reviewerOptions(detail),enabled?'required':'disabled'))+'</div>';
}
document.addEventListener('input',e=>{
  if(!e.target.hasAttribute?.('data-review-search') || !currentWork)return;
  const picker=e.target.form.elements.reviewer;
  picker.innerHTML=reviewerOptions(currentWork,e.target.value,picker.value);
});
function openTaskReview(detail){
  const pending=detail.reviews?.find(r=>r.status==='Menunggu');
  const title=pending?'Alihkan review':'Ajukan review';
  if(!(detail.reviewers||[]).some(r=>r.id!==pending?.reviewer)){
    return modal(title,'<p>Tidak ada pemeriksa lain yang dapat dipilih. Hubungi Master untuk memeriksa penugasan dan izin review tugas.</p>');
  }
  oform(title,'taskUpdate',reviewerField(detail)+field('Catatan untuk pemeriksa (opsional)','<textarea name="work" maxlength="1500"></textarea>'),
    {submitLabel:pending?'Alihkan review':'Kirim untuk review',base:{id:detail.row.id,version:detail.row.version,status:'Perlu Review'}});
}
function reviewPanel(detail){
  if(!detail.reviews?.length)return '';
  return panel('Riwayat review',detail.reviews.map(r=>'<div class="listline"><b>'+esc(r.status)+' · '+esc(r.toName)+'</b>'+
    '<small>'+esc(r.fromName)+' mengajukan · '+localTime(r.requestedAt)+'</small><p>'+esc(r.note)+'</p>'+
    (r.decidedAt?'<small>'+localTime(r.decidedAt)+'</small>':'')+(r.feedback?'<p>'+esc(r.feedback)+'</p>':'')+'</div>').join(''));
}
function oform(title,act,html,extra={}){
  editorState={act,...extra};modal(title,'<form id="opsForm">'+html+'<div class="buttons"><button>'+esc(extra.submitLabel||'Simpan')+'</button></div></form>');
}
const reasonField=()=>field('Alasan',input('reason','','text','maxlength="500"'));
const fileField=(label)=>field(label,'<input name="attachment" type="file" accept="image/png,image/jpeg,application/pdf">');
const filesHtml=files=>files.length?files.map(f=>button(f.name,'workFile',f.id,'link')).join(' '):empty('Belum ada lampiran.');
function choices(name,items,selected){return select(name,items.map(x=>opt(x,x,selected)).join(''));}
function historyHtml(rows){
  return rows.map(h=>'<div class="listline"><strong>'+esc(h.person||h.actor)+'</strong> · '+esc(h.action||h.status||'Komentar')+'<small> · '+localTime(h.stamp)+'</small><p>'+esc(h.work||h.body||h.reason||'')+'</p>'+(h.obstacle?'<p>Kendala · '+esc(h.obstacle)+'</p>':'')+(h.next?'<p>Berikutnya · '+esc(h.next)+'</p>':'')+'</div>').join('')||empty('Belum ada riwayat.');
}
async function oDetail(kind,id){
  const selection=++selectionSeq,o=await rpc('workDetail',{kind,id});if(selection!==selectionSeq||!ctx)return;currentWork=o;const r=o.row;
  if(kind==='task'){
    if(o.reviewOnly){
      inspect(r.name,pair('Penanggung jawab',o.person)+pair('Tenggat',idDate(r.end))+
        '<p>'+esc(r.description)+'</p>'+panel('Permintaan review',esc(o.note))+
        panel('Lampiran tugas',filesHtml(o.files))+'<div class="buttons">'+
        button('Setujui & selesaikan','decideTaskReview','Disetujui')+button('Minta revisi','decideTaskReview','Perlu Revisi')+'</div>');
      return;
    }
    const own=has('task.update')&&r.pic===ctx.profile.id;
    const last=o.reviews?.[0],pending=last?.status==='Menunggu';
    const availableStates=states.filter(s=>s!=='Selesai'||last?.status!=='Perlu Revisi');
    const quickStatus=own&&!pending?field('Status tugas',select('boardStatus',availableStates.map(s=>opt(s,s,r.status)).join(''),'data-task="'+esc(r.id)+'"')):'';
    inspect(r.name,quickStatus+pair('Waktu tercatat',r.minutes+' menit')+pair('Anggaran',rp(r.budget))+'<p>'+esc(o.project.name+' · '+o.person+' · '+r.priority)+'</p><p>'+idDate(r.start)+' — '+idDate(r.end)+' · '+esc(r.status)+'</p><p class="gap">'+esc(r.description)+'</p>'+
    '<div class="buttons">'+(own&&!pending?button('Laporkan Pengerjaan','updateTask','',''):'')+
    (own&&(!pending||o.reviewers.some(x=>x.id!==last.reviewer))?button(pending?'Alihkan review':'Ajukan review','requestTaskReview'):'')+
    (o.canDecide?button('Setujui & selesaikan','decideTaskReview','Disetujui')+button('Minta revisi','decideTaskReview','Perlu Revisi'):'')+
    (pending?'':o.project.id.startsWith('SELF/')?(has('task.update')&&r.pic===ctx.profile.id?button('Edit tugas saya','editOwnTask')+(!r.parent?button('+ Subtugas','newOwnChild'):''):''):has('task.manage')?button('Edit tugas','editTask')+(!r.parent?button('+ Subtugas','subtask'):''):'')+(has('task.comment')?button('Komentari','commentTask'):'')+
    (has('claim.self')?button('Ajukan reimburse tugas','taskClaim'):'')+'</div>'+reviewPanel(o)+panel('Riwayat pengerjaan',historyHtml(o.history))+panel('Lampiran tugas dan hasil',filesHtml(o.files))+
    (o.children.length?panel('Subtugas',o.children.map(t=>'<div class="row">'+pbtn(t.name,'taskDetail',t.id)+(t.pic===ctx.profile.id&&has('task.update')&&t.status!=='Selesai'?button('Tandai selesai','finishChild',t.id):esc(t.status))+'</div>').join('')):''));
  }else if(kind==='claim'){
    const own=r.user===ctx.profile.id;
    modal(r.number,pair('Pengaju',o.name)+pair('Status',r.status)+pair('Tanggal reimburse',idDate(r.date))+pair('Tanggal pelaksanaan',idDate(r.eventDate))+pair('Deskripsi',r.description||'—')+pair('Total reimburse',rp(r.total))+'<p class="gap">'+esc(r.purpose)+'</p>'+
    o.lines.map(l=>pair(idDate(l.date)+' · '+l.note,rp(l.amount))).join('')+panel('Bukti pengajuan',filesHtml(o.files))+
    (r.paidOn?pair('Tanggal dan referensi bayar',idDate(r.paidOn)+' · '+r.reference):'')+
    '<div class="buttons">'+(own&&['Draft','Perlu Revisi'].includes(r.status)&&has('claim.self')?button('Edit draft','editClaim')+button('Ajukan ke HR','submitClaim','',''):'')+
    (!own&&r.status==='Diajukan ke HR'&&has('claim.review')?button('Periksa sebagai HR','reviewClaim','',''):'')+
    (!own&&r.status==='Menunggu Pembukuan'&&has('claim.accrue')&&has('fin.post')?button('Bukukan kewajiban','accrueClaim','',''):'')+
    (!own&&r.status==='Menunggu Pembayaran'&&has('claim.pay')&&has('fin.pay')?button('Catat pembayaran','payClaim','',''):'')+
    (has('fin.read')?[r.accrual,r.payment].filter(Boolean).map(id=>button('Buka dokumen jurnal','detail',id)).join(''):'')+'</div>'+panel('Riwayat pengajuan',historyHtml(o.history)));
  }else{
    const overtime=r.overtimeStart?pair('Mulai lembur',localTime(r.overtimeStart))+pair('Durasi lembur',r.actualOut?r.overtimeMinutes+' menit':'Berlangsung')+pair('Status lembur',r.overtimeStatus)+(o.reviewer?pair('Diperiksa oleh',o.reviewer):'')+(o.reviewNote?pair('Catatan HR',o.reviewNote):''):'';
    inspect('Kehadiran · '+o.name,pair('Unit kerja',outletName(r.outlet))+pair('Masuk asli',localTime(r.originalIn))+pair('Pulang asli',localTime(r.originalOut))+pair('Masuk berlaku',localTime(r.actualIn))+pair('Pulang berlaku',localTime(r.actualOut))+
    overtime+(o.corrections.length?'<h3>Riwayat koreksi terdahulu</h3>':'')+o.corrections.map(v=>'<p class="listline">'+esc(v.status+' · '+v.reason)+'<br>'+localTime(v.proposedIn)+' — '+localTime(v.proposedOut)+'</p>').join('')+
    (o.reviews.length?historyHtml(o.reviews):'')+'<div class="buttons">'+(r.user===ctx.profile.id&&!r.actualOut&&has('time.self')?button(r.overtimeStart?'Selesai lembur & pulang':'Absen Pulang','clockOut',r.id):'')+
    (r.user!==ctx.profile.id&&r.overtimeStatus==='Menunggu HR'&&has('time.review')?button('Periksa lembur','reviewOvertime'):'')+'</div>');
  }
}
function projectForm(old){
  const r=old||{},div=r.division||workOpts.divisions[0]?.id;
  oform(old?'Edit proyek':'Proyek baru','projectSave',field('Nama proyek',input('name',r.name,'text','required'))+
    '<div class="formgrid">'+field('Divisi',select('division',options(workOpts.divisions,div)))+field('Unit kerja',select('outlet',options(ctx.outlets,r.outlet)))+
    field('Mulai',input('start',r.start||ctx.today,'date','required'))+field('Target selesai',input('end',r.end||ctx.today,'date','required'))+
    field('Status',choices('status',['Aktif','Selesai'],r.status))+'</div><div id="memberFields"></div>',{base:old?{id:r.id,version:r.version}:{},old:r});
  memberFields(div,r);
}
function memberFields(div,r){const people=workOpts.team.filter(t=>t.division===div);
  $('memberFields').innerHTML=field('Penanggung jawab',select('manager',options(people,r.manager||ctx.profile.id)))+'<p class="gap">Anggota proyek</p><div class="checks">'+people.map(x=>'<label><input type="checkbox" name="member" value="'+esc(x.id)+'" '+(r.members?.includes(x.id)?'checked':'')+'>'+esc(x.name)+'</label>').join('')+'</div>';
}
function taskForm(old,parent){
  const r=old||{},projs=workOpts.projects.filter(j=>!j.id.startsWith('SELF/')&&workOpts.divisions.some(d=>d.id===j.division)),project=parent?.project||r.project||projs.find(j=>j.id===workQ.project)?.id||projs[0]?.id;
  if(!project)throw Error('Buat satu proyek di divisi Anda dahulu.');
  const pr=projs.find(j=>j.id===project);if(!pr)throw Error('Proyek di luar penugasan.');
  oform(parent?'Subtugas baru':old?'Edit tugas':'Tugas baru','taskSave',field('Proyek',select('project',options(projs,project),old||parent?'disabled':''))+
    field('Nama tugas',input('name',r.name,'text','required'))+field('Deskripsi','<textarea name="description" maxlength="1500">'+esc(r.description||'')+'</textarea>')+
    '<div class="formgrid">'+field('PIC',select('pic',options(workOpts.team.filter(x=>pr.members.includes(x.id)),r.pic)))+field('Prioritas',choices('priority',['Rendah','Normal','Tinggi'],r.priority||'Normal'))+
    field('Mulai',input('start',r.start||pr.start,'date','required'))+field('Tenggat',input('end',r.end||pr.end,'date','required'))+'</div>'+taskExtras(r)+fileField('Lampiran tugas (opsional)'),{base:{...(old?{id:r.id,version:r.version}:{}),parent:parent?.id||r.parent||''}});
}
function updateClaimTotal(){
  const box=$('claimLines');if(!box)return;
  const total=Array.from(box.querySelectorAll('[name=amount]')).reduce((sum,e)=>sum+Number(e.value||0),0);
  $('claimTotal').textContent=rp(total);
}
function claimLine(l={}){
  const e=document.createElement('div');e.className='entry';
  e.innerHTML='<div class="formgrid">'+field('Kategori beban',select('category',options(ctx.expenses,l.category)))+
    field('Nominal (Rp)',moneyInput('amount',l.amount))+field('Rincian (opsional)',input('note',l.note||'','text','maxlength="240"'))+
    field('Tanggal nota (opsional)',input('date',l.date||'','date'))+'</div>'+button('Hapus','delClaimLine','','link');
  $('claimLines').append(e);updateClaimTotal();
}
document.addEventListener('input',e=>{if(e.target.name==='amount' && e.target.closest('#claimLines'))updateClaimTotal();});
async function claimForm(old,task){
  workOpts=await rpc('workOptions');const r=old?.row||{},pr=task?.project||r.project||'';
  const outlet=task?workOpts.projects.find(p=>p.id===pr)?.outlet:r.outlet;
  oform(old?'Perbaiki reimburse':'Pengajuan reimburse','claimSave','<div class="formgrid">'+
    field('Tanggal reimburse',input('claimDate',r.date||ctx.today,'date','readonly'))+
    field('Tanggal pelaksanaan',input('eventDate',r.eventDate||'','date','required'))+
    field('Unit kerja',select('outlet',options(workOpts.personalOutlets,outlet)))+
    field('Proyek (opsional)',select('project',opt('','Tanpa proyek',pr)+options(workOpts.projects,pr),task||r.task?'disabled':''))+'</div>'+
    field('Judul',input('purpose',r.purpose||'','text','required maxlength="500"'))+
    field('Deskripsi','<textarea name="description" required maxlength="1500">'+esc(r.description||'')+'</textarea>')+
    '<div id="claimLines"></div>'+button('+ Tambah biaya','addClaimLine')+
    '<p>Total reimburse <strong id="claimTotal" aria-live="polite"></strong></p>'+
    field('Kumpulan nota (JPG, PNG atau PDF)', '<input type="file" name="receipts" multiple accept="image/jpeg,image/png,application/pdf">')+
    '<small>Maksimal 8 nota per pengajuan, masing-masing 2 MiB. Lampirkan minimal satu sebelum mengajukan ke HR.</small>'+
    (old?filesHtml(old.files):''),{base:{...(old?{id:r.id,version:r.version}:{}),task:task?.id||r.task||''}});
  (old?.lines||[{}]).forEach(claimLine);
}
function orgChartHtml(data){
  const members=new Map();
  for(const slot of data.staffPositions){
    const person=data.users.find(u=>u.id===slot.user && u.active && u.email);
    if(!person||!slot.position)continue;
    if(!members.has(slot.position))members.set(slot.position,[]);
    members.get(slot.position).push(person.name);
  }
  function title(p){return '<strong>'+esc(p.name)+'</strong><small>'+esc((members.get(p.id)||[]).join(', ')||'Belum terisi')+'</small>';}
  const bosses=data.positions.filter(p=>!p.parent);
  return panel('Struktur organisasi',bosses.map(boss=>'<div class="org-lead">'+title(boss)+'</div><div class="org-columns">'+
    data.positions.filter(p=>p.parent===boss.id).map(manager=>'<section>'+title(manager)+'<ul>'+
      data.positions.filter(p=>p.parent===manager.id).map(p=>'<li>'+title(p)+'</li>').join('')+'</ul></section>').join('')+'</div>').join(''));
}
function orgSelect(data,chosen,blank){
  return field('Jabatan organisasi',select('position',opt('',blank,chosen)+options(data.positions,chosen)));
}
// Buka tautan setelah server memeriksa akses terkini. Akses berkas tetap dikelola pemiliknya di Drive.
async function wikiForm(id){
  const [entry,people]=await Promise.all([id?rpc('wikiDetail',{id}):Promise.resolve(null),rpc('wikiPeople')]);
  if(section!=='wiki')return;
  if(entry && !entry.editable)throw Error('Hanya penambah tautan yang dapat mengubahnya.');
  editorState={act:'wikiSave',base:entry?{id:entry.id,version:entry.version}:{}};
  modal(entry?'Ubah tautan Wiki':'Tambah tautan Wiki','');
  wikiEditor=mount(WikiForm,{target:$('dialogBody'),props:{entry,people}});
}
async function wikiOpen(id){
  const tab=window.open('about:blank','_blank');
  if(tab)tab.opener=null;
  try{
    const entry=await rpc('wikiDetail',{id});
    if(section!=='wiki'){if(tab)tab.close();return;}
    if(tab && !tab.closed)tab.location.replace(entry.url);
    else modal(entry.title,'<a class="link" target="_blank" rel="noopener noreferrer" href="'+esc(entry.url)+'">Buka di Google Drive ↗</a>');
  }catch(error){if(tab && !tab.closed)tab.close();throw error;}
}


function cmsHtml(data){
  cms=data;
  const roleName=id=>roleLabel(id,data.roles.find(r=>r.id===id)?.name);
  const userRows=data.users.map(x=>{
    const jobs=[...new Set(data.assignments.filter(a=>a.active&&a.user===x.id).map(a=>a.role))];
    const divisionId=data.employees.find(e=>e.user===x.id)?.division;
    const division=data.divisions.find(d=>d.id===divisionId)?.name||'';
    const roleText=jobs.filter(r=>r!=='Karyawan'||jobs.length===1).map(roleName).join(' · ');
    const legacyStaff=!x.email && jobs.length===1 && jobs[0]==='Karyawan' && x.name==='Staf '+division && x.username==='staf.'+division.toLowerCase();
    // Unlinked sample records share the staff role. The registered person's name stays editable.
    const title=legacyStaff?roleName('Karyawan'):x.name;
    return '<div class="row"><div>'+pbtn(title,'cmsProfile',x.id)+'<small>'+esc([roleText,division].filter(Boolean).join(' · '))+'</small><small>'+
      esc(x.email||'Email belum terhubung')+' · '+(x.active?'Aktif':'Nonaktif')+'</small></div>'+
      (room?.id==='Owner' && x.email && x.id!==ctx.profile.id ? button('Ubah email','cmsCorrectEmail',x.id) : '')+
      (room?.id==='Owner' && x.email && x.active ? button('Kirim undangan','cmsInvite',x.id) : '')+
      (!x.email?button('Hubungkan email','cmsLinkEmail',x.id):'')+button('Penugasan','cmsJobs',x.id)+'</div>';
  }).join('');
  return panel('Jam kerja & lembur',pair('Jam masuk standar',data.workStart||'Belum diatur')+pair('Jam pulang untuk mulai lembur',data.workEnd||'Belum diatur')+pair('Zona waktu',ctx.timezone)+button('Atur jam lembur','cmsSchedule','',''))+orgChartHtml(data)+panel('Perusahaan',pair(ctx.company,ctx.timezone)+button('Ubah perusahaan','cmsCompany'))+
    '<div class="panels">'+panel('Karyawan dan akses',button('+ Daftarkan karyawan','cmsNewEmployee')+userRows)+panel('Divisi dan unit kerja',data.divisions.map(d=>pbtn(d.name,'cmsDivision',d.id)).join(' · ')+
    '<div class="buttons">'+button('+ Divisi','cmsDivision')+'</div><hr>'+data.outlets.map(o=>pbtn(o.name,'cmsOutlet',o.id)).join(' · ')+'<div class="buttons">'+button('+ Unit kerja','cmsOutlet')+'</div>')+'</div>'+
    panel('Peran dan izin tindakan',data.roles.map(r=>'<div class="row"><b>'+esc(roleName(r.id))+'</b><div>'+button('Nama peran','cmsRole',r.id)+' '+button('Izin tindakan','cmsPerms',r.id)+'</div></div>').join(''));
}
const actionLabels={'fin.master':'Kelola master keuangan','time.self':'Absen pribadi','task.read':'Baca tugas','task.update':'Laporkan pengerjaan','claim.self':'Ajukan reimburse','task.manage':'Kelola proyek dan tugas','task.review':'Periksa hasil tugas','task.receive':'Review tugas yang ditujukan kepada saya','task.comment':'Komentar tindak lanjut','team.view':'Pantau divisi','time.read':'Lihat kehadiran','time.review':'Periksa lembur','claim.read':'Baca pengajuan','claim.review':'Putuskan sebagai HR','fin.read':'Lihat pembukuan','fin.draft':'Kelola draft keuangan','fin.post':'Bukukan jurnal','fin.pay':'Posting pelunasan','fin.reverse':'Balik jurnal','fin.close':'Kunci periode','claim.queue':'Baca antrean Finance','claim.accrue':'Akui kewajiban reimburse','claim.pay':'Bayar reimburse','cms':'Kelola CMS'};
const scopeLabels={named:'Satu tugas yang dikirim khusus',own:'Milik sendiri',all:'Perusahaan',outlet:'Unit kerja',division:'Divisi',project:'Proyek yang diikuti'};
function cmsForm(kind,id,user){
  let html='',base={kind},title='CMS';
  const active=v=>'<label class="checks gap"><input type="checkbox" name="active" '+(v?'checked':'')+'> Aktif</label>';
  if(kind==='profile'){
    const r=cms.users.find(x=>x.id===id),em=cms.employees.find(x=>x.user===id);base.user=id;title=r.username;
    html=field('Nama karyawan',input('name',r.name,'text','required'))+orgSelect(cms,cms.staffPositions.find(x=>x.user===id)?.position,'Belum ditentukan')+field('Divisi profil',select('division',options(cms.divisions,em.division)))+active(r.active);
  }else if(kind==='assignment'){
    const r=cms.assignments.find(x=>x.id===id)||{};base.user=r.user||user;if(id)base.id=id;title='Penugasan · '+cms.users.find(x=>x.id===base.user).name;
    html=field('Peran bisnis',select('role',cms.roles.map(role=>opt(role.id,roleLabel(role.id,role.name),r.role||'Karyawan')).join('')))+field('Divisi',select('division',opt('*','Semua divisi',r.division)+options(cms.divisions,r.division)))+
      field('Unit kerja',select('outlet',opt('*','Semua unit',r.outlet)+options(cms.outlets,r.outlet)))+active(r.active!==false);
  }else if(kind==='permission'){
    const r=cms.permissions.find(x=>x.id===id);base.id=id;title=actionLabels[r.action];
    html=field('Cakupan',select('scope',cms.policy[r.role][r.action].map(s=>opt(s,scopeLabels[s],r.scope)).join('')))+active(r.enabled);
  }else if(kind==='schedule'){
    title='Atur jam lembur';base.previous={workStart:cms.workStart,workEnd:cms.workEnd};
    html=field('Jam masuk standar',input('workStart',cms.workStart,'time'))+field('Jam pulang standar',input('workEnd',cms.workEnd,'time'))+'<p class="hint">Jam mengikuti '+esc(ctx.timezone)+'. Kosongkan jam pulang untuk menonaktifkan lembur pada shift baru. Untuk shift malam, isi kedua jam.</p>';
  }else if(kind==='company'){
    title='Perusahaan';html=field('Nama',input('name',ctx.company,'text','required'))+field('Zona waktu',choices('timezone',['Asia/Jakarta','Asia/Makassar','Asia/Jayapura'],ctx.timezone));
  }else{
    const data={outlet:cms.outlets,division:cms.divisions,role:cms.roles}[kind],r=data.find(x=>x.id===id);if(id)base.id=id;
    title={outlet:'Unit kerja',division:'Divisi',role:'Peran'}[kind];html=field('Nama',input('name',r?.name,'text','required'));
  }
  oform(title,'configure',html,{base});
}
function shiftChoice(shift){
  const id=shift.id;
  const note=shift.canStartOvertime?'Pilih mulai lembur untuk mencatat waktu mulai sekarang.':
    shift.plannedEnd?'Lembur tersedia mulai '+localTime(shift.plannedEnd)+'.':'Master belum mengatur jam pulang standar untuk lembur.';
  return modal(shift.canStartOvertime?'Apakah kamu akan lembur?':'Absen pulang?',
    '<p>'+esc(note)+'</p><div class="buttons">'+(shift.canStartOvertime?button('Ya, mulai lembur','startOvertime',id):'')+
    button(shift.canStartOvertime?'Tidak, absen pulang':'Absen pulang sekarang','finishShift',id,'secondary')+'</div>');
}
async function workAction(a,id,el){
  const r=currentWork?.row;
  switch(a){
    case 'kind':workQ.kind=id==='monthly'?'attendance':id;workQ.monthly=id==='monthly';workQ.page=1;workQ.status='';return render();
    case 'personal':
      if(id==='review')return navigate('reviewQueue');
      workQ.reviewInbox=id==='review';workQ.personal=id==='yes';workQ.page=1;return render();
    case 'taskFocus':workQ.milestones=id==='mile';workQ.overdue=id==='late';workQ.kind='tasks';if(workQ.mode==='Proyek')workQ.mode='Daftar';workQ.page=1;return render();
    case 'workMode':workQ.mode=id;if(id==='Proyek'){workQ.milestones=false;workQ.overdue=false;}workQ.kind=id==='Proyek'?'projects':'tasks';workQ.page=1;workQ.status='';return render();
    case 'workPage':workQ.page=+id;return render();
    case 'week':workQ.week=dayShift(workQ.week,+id);workQ.page=1;return render();
    case 'myTasks':await navigate('tasks');workQ.personal=true;workQ.reviewInbox=false;return render();
    case 'goClaims':await navigate('claims');workQ.status=id;workQ.personal=false;return render();
    case 'goOvertime':await navigate('attendance','overtime');workQ.kind='overtime';workQ.status='Menunggu HR';workQ.personal=false;return render();
    case 'clockIn':{
      const o=await rpc('workOptions');
      if(o.open)return render();
      if(!o.personalOutlets.length)throw Error('Hubungi Owner untuk penugasan absensi.');
      if(o.personalOutlets.length===1){
        await change('clockIn',{outlet:o.personalOutlets[0].id,mode:$('shiftMode')?.value||'Kantor'});
        return render();
      }
      return oform('Absen masuk','clockIn',field('Outlet penugasan',select('outlet',options(o.personalOutlets)))+'<p class="hint">Jam masuk dicatat oleh server.</p>',{base:{mode:$('shiftMode')?.value||'Kantor'}});}
    case 'clockOut':{
      const detail=await rpc('workDetail',{kind:'attendance',id}),shift=detail.row;
      if(shift.actualOut){closeModal();return render();}
      if(shift.overtimeStart){
        await change('clockOut',{id,withOvertime:true});closeModal();return render();
      }
      return shiftChoice(shift);}
    case 'startOvertime':case 'finishShift':
      if(a==='startOvertime')await change('startOvertime',{id});
      else await change('clockOut',{id,withOvertime:false});
      closeModal();return render();
    case 'timeCSV':{const v=await rpc('workList',{...workQ,export:true});return download(v.name,new Blob([v.data],{type:'text/csv;charset=utf-8'}));}
    case 'timeDetail':return oDetail('attendance',id);
    case 'reviewOvertime':return oform('Periksa lembur',a,field('Keputusan',choices('decision',['Disetujui','Ditolak']))+field('Catatan (wajib jika ditolak)',input('reason','','text','maxlength="500"')),{base:{id:r.id}});
    case 'ownTask':return formTugasSaya();
    case 'editOwnTask':return formTugasSaya(r);
    case 'finishChild':{
      const child=currentWork.children.find(t=>t.id===id),parent=currentWork.row.id;
      await change('taskUpdate',{id,version:child.version,status:'Selesai',work:'Subtugas diselesaikan.'});
      await oDetail('task',parent);return render();
    }
    case 'newOwnChild':return formTugasSaya(null,r);
    case 'newProject':return projectForm();
    case 'projectDetail':{const pr=workOpts.projects.find(p=>p.id===id);if(!pr)throw Error('Proyek tidak tersedia.');return modal(pr.name,pair('Rentang',idDate(pr.start)+' — '+idDate(pr.end))+pair('Status',pr.status)+button('Lihat tugas proyek','projectTasks',id)+(!pr.id.startsWith('SELF/')&&has('task.manage')?button('Edit proyek','editProject',id):''));}
    case 'projectTasks':closeModal();workQ.mode='Daftar';workQ.kind='tasks';workQ.project=id;workQ.page=1;return render();
    case 'editProject':return projectForm(workOpts.projects.find(p=>p.id===id));
    case 'newTask':return taskForm();
    case 'subtask':workOpts=await rpc('workOptions');return taskForm(null,r);
    case 'editTask':workOpts=await rpc('workOptions');return taskForm(r);
    case 'taskDetail':return oDetail('task',id);
    case 'requestTaskReview':return openTaskReview(currentWork);
    case 'decideTaskReview':{
      const revise=id==='Perlu Revisi';
      return oform(revise?'Minta revisi':'Setujui tugas','taskDecision',
        field(revise?'Apa yang perlu diperbaiki?':'Catatan untuk karyawan (opsional)','<textarea name="feedback" maxlength="1500" '+(revise?'required':'')+'></textarea>'),
        {submitLabel:revise?'Kirim revisi':'Setujui & selesaikan',base:{id:r.id,version:r.version,decision:id}});
    }
    case 'updateTask':return oform('Laporkan pengerjaan','taskUpdate',field('Waktu dikerjakan kali ini (menit)',input('minutes',0,'number','min="0" max="1440" step="1"'))+field('Pekerjaan hari ini','<textarea name="work" required maxlength="1500"></textarea>')+field('Kendala',input('obstacle'))+field('Langkah berikutnya',input('next'))+
      field('Status',choices('status',states.filter(s=>s!=='Selesai'||currentWork.reviews?.[0]?.status!=='Perlu Revisi'),r.status))+reviewerField(currentWork,r.status==='Perlu Review')+fileField('Hasil kerja (opsional)'),{base:{id:r.id,version:r.version}});
    case 'commentTask':return oform('Komentar tindak lanjut','comment',field('Komentar','<textarea name="body" required maxlength="1200"></textarea>'),{base:{id:r.id}});
    case 'newClaim':return claimForm();
    case 'taskClaim':return claimForm(null,r);
    case 'editClaim':return claimForm(currentWork);
    case 'claimDetail':return oDetail('claim',id);
    case 'addClaimLine':return claimLine();
    case 'delClaimLine':if($('claimLines').children.length===1)throw Error('Sisakan satu biaya.');el.closest('.entry').remove();updateClaimTotal();return;
    case 'submitClaim':await change('claimSubmit',{id:r.id,version:r.version});await oDetail('claim',r.id);return render();
    case 'reviewClaim':return oform('Keputusan HR','claimReview',field('Keputusan',choices('decision',['Disetujui HR','Perlu Revisi','Ditolak']))+reasonField(),{base:{id:r.id,version:r.version}});
    case 'accrueClaim':return oform('Bukukan kewajiban '+r.number,'claimAccrue',field('Tanggal jurnal',input('date',ctx.today,'date','required'))+currentWork.lines.map(l=>field(l.note+' · '+rp(l.amount),select('acc_'+l.id,options(ctx.accounts.filter(x=>x.active&&x.group==='BEBAN'),ctx.expenses.find(c=>c.id===l.category)?.account)))).join('')+pair('Kredit Utang Reimburse Karyawan',rp(r.total)),{base:{id:r.id,version:r.version}});
    case 'payClaim':return oform('Catat pembayaran '+r.number,'claimPay',field('Tanggal bayar',input('date',ctx.today,'date','required'))+field('Kas/bank',select('wallet',options(listWallets('PAY'),'BANK')))+field('Referensi pembayaran',input('reference','','text','required maxlength="150"'))+pair('Jumlah bayar',rp(r.total)),{base:{id:r.id,version:r.version}});
    case 'workFile':{const f=await rpc('workFile',{id});return download(f.name,new Blob([Uint8Array.from(atob(f.data),c=>c.charCodeAt(0))],{type:f.mime}));}
    case 'accountEdit':case 'categoryEdit':case 'walletEdit':{
      const kind={accountEdit:'account',categoryEdit:'category',walletEdit:'wallet'}[a];
      const old=({account:ctx.accounts,category:ctx.categories,wallet:ctx.wallets})[kind].find(r=>r.id===id);
      const mapping=ctx.maps.find(m=>m.category===id)?.account||'';
      return oform('Ubah '+old.name,'master',field('Nama',input('name',old.name,'text','required maxlength="120"'))+
        (kind==='category'?field('Akun pemetaan',select('account',options(ctx.accounts.filter(a=>a.active&&!['A1104','A2101','A2102','A2181','A2182'].includes(a.id)&&!ctx.wallets.some(w=>w.account===a.id)),mapping))):''),
        {base:{kind,editKey:id,previous:old.name,previousAccount:mapping}});
    }
    case 'masters':return modal('Master keuangan',panel('Daftar akun',ctx.accounts.map(a=>button(a.code+' · '+a.name,'accountEdit',a.id,'link')).join(' · '))+panel('Rekening kas / bank',ctx.wallets.map(w=>'<div class="row">'+button(w.name,'walletEdit',w.id,'link')+'<small>'+esc(w.book+' · '+accountName(w.account))+'</small></div>').join(''))+
      panel('Pemetaan kategori',ctx.categories.map(c=>'<div class="row">'+button(c.name,'categoryEdit',c.id,'link')+'<small>'+esc(accountName(ctx.maps.find(m=>m.category===c.id)?.account))+'</small></div>').join(''))+
      '<div class="buttons">'+button('+ Akun','newMaster','account')+button('+ Rekening','newMaster','wallet')+button('+ Kategori','newMaster','category')+'</div>');
    case 'newMaster':return oform('Tambah '+({account:'akun',wallet:'rekening',category:'kategori'}[id]),'master',field('Nama',input('name','','text','required'))+
       (id==='account'?field('Kode akun',input('code','','text','required'))+field('Kelompok',choices('group',['ASET','KEWAJIBAN','EKUITAS','PENDAPATAN','HPP','BEBAN'])):
       field('Akun terkait',select('account',ctx.accounts.filter(a=>a.active&&!ctx.wallets.some(w=>w.account===a.id)&&!['A1104','A2101','A2102','A2181','A2182'].includes(a.id)&&(id!=='wallet'||a.group==='ASET')).map(a=>opt(a.id,accountName(a.id))).join('')))+
       (id==='wallet'?field('Jenis rekening',choices('walletKind',['KAS','BANK']))+field('Buku rekening',select('book',opt('OPS','Operasional')+opt('OTA','Booking OTA'))):field('Arah transaksi',select('direction',opt('OUT','Pengeluaran')+opt('IN','Penerimaan'))))),{base:{kind:id}});
    case 'cmsCorrectEmail':{
      const employee=cms.users.find(person=>person.id===id);
      return oform('Ubah email · '+employee.name,'configure',
        pair('Email saat ini',employee.email)+field('Email baru',input('email','','email','required maxlength="180"'))+
        '<p class="hint">Setelah disimpan, gunakan Kirim undangan untuk mengirim tautan ke alamat baru.</p>',
        {base:{kind:'correctEmail',user:id,previous:employee.email},submitLabel:'Simpan email'});
    }
    case 'cmsInvite':{
      const label=el.textContent;
      el.textContent='Mengirim…';
      try { return await rpc('inviteEmployee',{id}); }
      finally { el.textContent=label; }
    }
    case 'cmsProfile':return cmsForm('profile',id);
    case 'cmsDivision':return cmsForm('division',id);
    case 'cmsOutlet':return cmsForm('outlet',id);
    case 'cmsRole':return cmsForm('role',id);
    case 'cmsCompany':return cmsForm('company');
    case 'cmsSchedule':return cmsForm('schedule');
    case 'cmsLinkEmail':return oform('Hubungkan profil lama','configure',field('Email login',input('email','','email','required')),{base:{kind:'linkEmail',user:id}});
    case 'cmsNewEmployee':return oform('Daftarkan karyawan','configure',
      field('Nama lengkap',input('name','','text','required maxlength="100"'))+field('Email login',input('email','','email','required maxlength="180"'))+
      orgSelect(cms,'','Pilih jabatan atau atur peran sendiri')+field('Divisi',select('division',options(cms.divisions)))+field('Unit kerja',select('outlet',options(cms.outlets.filter(o=>o.active))))+
      field('Peran',select('role',cms.roles.map(role=>opt(role.id,roleLabel(role.id,role.name),'Karyawan')).join('')))+
      '<label class="checks gap"><input type="checkbox" name="companyWide"> Akses lintas unit untuk jabatan ini</label>',{base:{kind:'employee'}});
    case 'cmsJobs':return modal('Penugasan pengguna',cms.assignments.filter(x=>x.user===id).map(x=>pair(roleLabel(x.role,cms.roles.find(r=>r.id===x.role)?.name)+' · '+x.division+' · '+x.outlet,x.active?'Aktif':'Nonaktif')+button('Ubah penugasan','cmsEditJob',x.id)).join('')+button('+ Penugasan','cmsNewJob',id));
    case 'cmsNewJob':return cmsForm('assignment','',id);
    case 'cmsEditJob':return cmsForm('assignment',id);
    case 'cmsPerms':return modal('Izin · '+id,cms.permissions.filter(x=>x.role===id).map(x=>'<div class="row"><b>'+esc(actionLabels[x.action])+'</b>'+button((x.enabled?'Aktif':'Nonaktif')+' · '+scopeLabels[x.scope],'cmsEditPerm',x.id)+'</div>').join(''));
    case 'cmsEditPerm':return cmsForm('permission',id);
  }
}
document.addEventListener('change',e=>{
  if(e.target.form?.id!=='opsForm')return;
  if(editorState.act==='configure'&&editorState.base?.kind==='employee'&&e.target.name==='position'){
    const job=cms.positions.find(p=>p.id===e.target.value),f=e.target.form.elements;
    f.role.disabled=!!job;f.division.disabled=!!job;
    if(job){f.role.value=job.role;f.division.value=job.division;}
    if(job?.role==='Owner')f.companyWide.checked=true;
    f.companyWide.disabled=job?.role==='Owner';
  }
  if(editorState.act==='projectSave'&&e.target.name==='division')memberFields(e.target.value,editorState.old||{});
  if(editorState.act==='taskSave'&&e.target.name==='project'){const pr=workOpts.projects.find(p=>p.id===e.target.value),f=e.target.form.elements;f.pic.innerHTML=options(workOpts.team.filter(x=>pr.members.includes(x.id)));f.start.value=pr.start;f.end.value=pr.end;}
});
document.addEventListener('submit',e=>{
  const f=e.target;if(!['opsQuery','opsForm'].includes(f.id))return;e.preventDefault();
  if(f.id==='opsQuery'){
    const {taskFocus,...filters}=fields_(f);
    if(taskFocus){workQ.milestones=taskFocus==='mile';workQ.overdue=taskFocus==='late';}
    Object.assign(workQ,filters,{page:1});render();return;
  }
  if(f.dataset.busy==='yes')return;f.dataset.busy='yes';
  guarded(async()=>{
    const {act,base}=editorState,p={...fields_(f),...base};delete p.attachment;delete p.member;
    const file=f.elements.attachment?.files[0];if(file)p.file=await filePayload(file);
    if(act==='claimSave'){
      const selected=Array.from(f.elements.receipts.files);
      if(selected.length>8)throw Error('Maksimal delapan nota per pengajuan.');
      p.files=await Promise.all(selected.map(filePayload));delete p.receipts;delete p.date;
      p.lines=Array.from($('claimLines').children).map(el=>{const l=fields_(el);return {...l,date:l.date||p.eventDate,note:l.note||p.purpose.slice(0,240)};});
      ['claimDate','note','amount','category'].forEach(k=>delete p[k]);
    }
    if(act==='wikiSave'){delete p.wikiReader;p.readers=p.audience==='selected'?Array.from(f.querySelectorAll('[name=wikiReader]:checked'),box=>box.value):[];}
    if(act==='projectSave')p.members=Array.from(f.querySelectorAll('[name=member]:checked')).map(x=>x.value);
    if(act==='bankRecord'||act==='budgetSave')p.amount=Number(p.amount);
    if(act==='configure'&&base.kind==='employee')p.companyWide=!!f.elements.companyWide.checked;
    if(act==='configure'&&f.elements.active){if(base.kind==='permission'){p.enabled=f.elements.active.checked;delete p.active;}else p.active=f.elements.active.checked;}
    if(act==='claimAccrue'){p.accounts={};for(const k of Object.keys(p))if(k.startsWith('acc_')){p.accounts[k.slice(4)]=p[k];delete p[k];}}
    if(act==='taskSave'){p.budget=Number(p.budget||0);p.milestone=p.milestone==='yes';}
    if(act==='taskUpdate'){p.minutes=Number(p.minutes||0);if(base.status==='Perlu Review'&&!p.work?.trim())p.work='Diajukan untuk review.';}
    const sig=JSON.stringify(p);
    const result=editorState.done?.sig===sig?editorState.done.result:await change(act,p);editorState.done={sig,result};
    if(act.startsWith('claim'))await oDetail('claim',result.id);
    else if(act==='taskDecision'&&currentWork?.reviewOnly){closeModal();currentWork=null;}
    else if(['taskSave','taskUpdate','taskDecision','comment'].includes(act))await oDetail('task',result.id);
    else if(act==='clockIn')closeModal();
    else if(act==='reviewOvertime')await oDetail('attendance',result.id);
    else {closeModal();if(['configure','master'].includes(act))await reloadContext();}
    await render();
  },e.submitter).finally(()=>{delete f.dataset.busy;});
});
// Status koneksi ruang, terpisah dari absensi harian.
let onlineRoom = null;
function drawOnline(state, people, message) {
  if (onlineRoom !== state) return;
  const list = $('onlinePeople');
  const label = people ? people.length + ' online' : 'Status online';
  $('onlineLabel').textContent = label;
  $('onlineButton').dataset.live = people ? 'yes' : 'no';
  $('onlineButton').setAttribute('aria-label', label + ' · ' + state.roomLabel);
  $('onlineTitle').textContent = 'Sedang online · ' + state.roomLabel;
  $('onlineNote').textContent = message || (people.length ? '' : 'Belum ada koneksi aktif.');
  if (list.replaceChildren) list.replaceChildren(); else list.textContent='';
  for (const p of people || []) {
    const row = document.createElement('li'), badge = document.createElement('span');
    badge.className = 'online-avatar';
    badge.textContent = p.name.trim().split(/\s+/).slice(0,2).map(w=>w.charAt(0)).join('').toUpperCase();
    badge.setAttribute('aria-hidden','true');
    row.append(badge, document.createTextNode(p.name));
    list.append(row);
  }
}
async function onlineRequest(state, path, body, access, keepalive=false) {
  const headers = {'apikey':state.config.key, 'Content-Type':'application/json'};
  if (access) headers.Authorization = 'Bearer ' + access;
  const controller = new AbortController();
  const timeout = setTimeout(()=>controller.abort(),12000);
  let res, raw;
  try {
    res = await fetch(state.config.url + path, {
    method:'POST', headers, body:JSON.stringify(body), keepalive,
    credentials:'omit', referrerPolicy:'no-referrer', signal:controller.signal
    });
    raw = await res.text();
  } finally {clearTimeout(timeout);}
  if (!res.ok) {
    let tip = 'Koneksi online belum tersedia (' + res.status + ').';
    if (path.includes('rk_online_enter')) tip = 'Periksa migrasi status online (' + res.status + ').';
    const error = new Error(tip);
    error.httpStatus = res.status;
    throw error;
  }
  return raw ? JSON.parse(raw) : null;
}
async function onlineIdentity() {
  const {data,error}=await client.auth.getSession();
  if(error || !data.session) throw Error('Masuk lagi untuk melihat status online.');
  return {id:data.session.user.id,access:data.session.access_token,expires:data.session.expires_at};
}
function onlineRoster(state, action, keepalive=false) {
  return onlineRequest(state, '/rest/v1/rpc/rk_online_roster', {p_tab:state.tab,p_action:action},state.identity.access,keepalive);
}
function onlineSocket(state) {
  if (state.socket || onlineRoom !== state || !state.topic) return;
  const url = new URL(state.config.url);
  url.protocol=url.protocol==='http:'?'ws:':'wss:';url.pathname='/realtime/v1/websocket';
  url.searchParams.set('apikey',state.config.key);url.searchParams.set('vsn','1.0.0');
  const ws = state.socket = new WebSocket(url.href);
  const topic = 'realtime:' + state.topic;
  let ref=0;
  const send=(channel,event,payload)=>ws.send(JSON.stringify({topic:channel,event,payload,ref:String(++ref)}));
  ws.onopen=()=>{
    if (onlineRoom !== state) {ws.close();return;}
    send(topic,'phx_join',{config:{private:true,broadcast:{ack:false,self:false},
      presence:{enabled:false,key:''},postgres_changes:[]},access_token:state.identity.access});
  };
  ws.onmessage=e=>{
    if (onlineRoom!==state) return;
    let msg;try {msg=JSON.parse(e.data);} catch (_) {return;}
    if (msg.topic!==topic) return;
    if (msg.event==='phx_error'||msg.event==='phx_close'||(msg.event==='phx_reply'&&msg.payload?.status==='error')) {ws.close();return;}
    if (msg.event==='broadcast' && msg.payload?.event==='changed') {
      clearTimeout(state.notify);
      state.notify=setTimeout(()=>onlineTick(state,true),200);
    }
  };
  ws.onclose=()=>{if(state.socket===ws)state.socket=null;};
  ws.onerror=()=>ws.close();
  state.heartbeat=()=>{
    if(ws.readyState===WebSocket.OPEN)send('phoenix','heartbeat',{});
  };
  state.refreshSocket=()=>{
    if(ws.readyState===WebSocket.OPEN)send(topic,'access_token',{access_token:state.identity.access});
  };
}
async function onlineTick(state, readOnly=false) {
  if (state!==onlineRoom || state.busy || Date.now() < (state.retryAt || 0)) return;
  state.busy=true;
  try {
    const old=state.identity;
    state.identity=await onlineIdentity(state);
    if (state!==onlineRoom) return;
    if (old && old.access!==state.identity.access) {
      if (old.id!==state.identity.id) {state.expires=0;state.socket?.close();}
      else state.refreshSocket?.();
    }
    if (!state.expires || Date.now()/1000 > state.expires-45) {
      const grant=await rpc('onlineTicket',{connection:state.identity.id,tab:state.tab});
      if (state!==onlineRoom) return;
      await onlineRequest(state,'/rest/v1/rpc/rk_online_enter',
        {p_ticket:grant.ticket,p_signature:grant.signature},state.identity.access);
      if (state!==onlineRoom) {onlineRoster(state,'leave',true).catch(()=>{});return;}
      state.expires=grant.expires;state.topic=grant.topic;
    }
    const people=await onlineRoster(state,readOnly?'read':'beat');
    if (state!==onlineRoom) return;
    drawOnline(state,people);
    onlineSocket(state);
    if (!readOnly) state.heartbeat?.();
  } catch (error) {
    if (state===onlineRoom) {
      state.expires=0;
      if(error.httpStatus===429) state.retryAt=Date.now()+120000;
      state.socket?.close();
      drawOnline(state,null,error.message || 'Sambungan terputus. Mencoba lagi…');
    }
  } finally {state.busy=false;}
}
function stopOnline(){
  const s=onlineRoom;
  onlineRoom=null;
  $('onlineButton').hidden=true;
  if ($('onlineDialog').open) $('onlineDialog').close();
  if (!s) return;
  clearInterval(s.timer);clearTimeout(s.notify);s.socket?.close();
  if (s.identity && s.topic) onlineRoster(s,'leave',true).catch(()=>{});
}
function onlineTabId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6] & 15) | 64;
  bytes[8]=(bytes[8] & 63) | 128;
  const hex=Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
function startOnline(config,person,roomLabel) {
  stopOnline();
  if (!config) return;
  const state=onlineRoom={config,roomLabel,tab:onlineTabId(),store:'rk-online:'+config.url+':'+person};
  $('onlineButton').hidden=false;
  drawOnline(state,null,'Menyambungkan…');
  onlineTick(state);
  state.timer=setInterval(()=>onlineTick(state),25000);
}
$('onlineButton').onclick=()=>{
  if (!onlineRoom) return;
  if (!$('onlineDialog').open) $('onlineDialog').showModal();
  onlineTick(onlineRoom,true);
};
$('onlineClose').onclick=()=>$('onlineDialog').close();
window.addEventListener('pagehide',stopOnline);
window.addEventListener('online',()=>{if(onlineRoom)onlineTick(onlineRoom);});
document.addEventListener('visibilitychange',()=>{
  if (document.visibilityState==='visible' && onlineRoom) onlineTick(onlineRoom);
});

$('logout').onclick=()=>guarded(async()=>{
 const {error}=await client.auth.signOut({scope:'local'});
 if(error)throw error;
 signedOut('Anda telah keluar.');
},$('logout'));
$('roomLogout').onclick=$('dailyLogout').onclick=$('logout').onclick;
if(client){
 client.auth.onAuthStateChange((_event,s)=>queueMicrotask(()=>{
   const uid=s?.user.id;
   if(uid && uid===sessionToken)return;
   signedOut('');
   if(uid){
     sessionToken=uid;
     if (_event !== 'INITIAL_SESSION') roomPreference('');
     login();
   }
 }));
}else $('gateText').textContent='Isi URL dan publishable key Supabase di .env.local, lalu jalankan ulang aplikasi.';
