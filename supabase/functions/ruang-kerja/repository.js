import {dispatch,snapshot,changesData,readKinds} from './domain.js';

export async function load(query,online,kinds=null){
  const rows=kinds ? await query('select kind,body from rk_private.records where kind in (select jsonb_array_elements_text($1::text::jsonb)) order by ordinal',[JSON.stringify(kinds)]) : await query('select kind,body from rk_private.records order by ordinal');
  return snapshot(rows,online);
}
export async function save(query,db){
  if(db.removedLogin){
    const old=db.removedLogin;
    const rows=await query("delete from rk_private.records where kind='WorkspaceLogins' and id=$1 and body->>'user'=$2 returning id",[old.id,old.user]);
    if(rows.length!==1)throw Error('Email sudah berubah. Muat ulang Pengaturan.');
    await query('delete from rk_private.identities where email=$1',[old.id]);
  }
  const changes=Array.from(db.changes.values());
  if(changes.length)await query(
    'insert into rk_private.records(kind,id,body) select * from jsonb_to_recordset($1::text::jsonb) as r(kind text,id text,body jsonb) on conflict(kind,id) do update set body=excluded.body',
    [JSON.stringify(changes)]
  );
  for(const [id,base64] of db.files)await query(
    "insert into rk_private.files(id,content) values ($1,decode($2,'base64'))",[id,base64]
  );
}
export async function execute(query,actor,action,p,config){
  // Serialize changes to dependent documents, shifts and balances in one transaction.
  if(changesData(action))await query('select pg_advisory_xact_lock(18485271)');
  const online={public:config};
  if(action==='onlineTicket'){
    const [row]=await query('select signing_key from rk_online_private.config where singleton');
    online.key=row.signing_key;
  }
  const db=await load(query,online,readKinds(action,actor.roomId));
  if(!db.WorkspaceLogins.some(row=>row.id===actor.email))throw Error('Email belum terdaftar. Hubungi Master.');
  await query('insert into rk_private.identities(email,uid) values($1,$2) on conflict(email) do nothing',[actor.email,actor.uid]);
  const [binding]=await query('select uid from rk_private.identities where email=$1',[actor.email]);
  if(binding.uid!==actor.uid)throw Error('Identitas login berbeda. Hubungi Master.');
  const result=dispatch(db,actor,action,p);
  await save(query,db);
  if(result?.fileKey){
    const [file]=await query("select encode(content,'base64') as data from rk_private.files where id=$1",[result.fileKey]);
    if(!file)throw Error('Isi lampiran belum diimpor.');
    return {name:result.name,mime:result.mime,data:file.data.replace(/\s/g,'')};
  }
  return result;
}
