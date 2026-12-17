import {createClient} from '@supabase/supabase-js';
import postgres from 'postgres';
import {execute} from './repository.js';
import {deliverInvitation} from './invitation.js';

const env=(name:string)=>Deno.env.get(name)||'';
const url=env('SUPABASE_URL');
const key=env('SUPABASE_ANON_KEY');
const auth=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const pool=postgres(env('RK_DATABASE_URL')||env('SUPABASE_DB_URL'),{prepare:false,max:1,idle_timeout:10});
const allowed=new Set(env('RK_ALLOWED_ORIGINS').split(',').map(s=>s.trim()));
Deno.serve(async req=>{
  const origin=req.headers.get('origin')||'';
  if(origin && !allowed.has(origin))return new Response(null,{status:403});
  const headers={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'};
  const reply=(obj:unknown,status=200)=>Response.json(obj,{status,headers});
  if(req.method==='OPTIONS')return new Response(null,{headers,status:204});
  if(req.method!=='POST')return reply({error:'Gunakan POST.'},405);
  const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if(!token)return reply({error:'Silakan masuk.'},401);
  const {data:{user},error}=await auth.auth.getUser(token);
  const emailIdentity = user?.identities?.some(identity => identity.provider === 'email');
  if (error || !user?.email || !emailIdentity || !user.email_confirmed_at || user.is_anonymous) {
    return reply({error:'Masuk dengan email dan password yang sudah dikonfirmasi.'},401);
  }
  let input;
  try {input=await req.json()} catch{return reply({error:'Permintaan JSON tidak valid.'},400)}
  if(!input || !/^[a-zA-Z][a-zA-Z0-9]{0,48}$/.test(input.action) || Object.hasOwn(Object.prototype,input.action) || !input.p || typeof input.p!=='object' || Array.isArray(input.p))return reply({error:'Permintaan tidak valid.'},400);
  try{
    const claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
    const actor={uid:user.id,email:user.email.toLowerCase(),roomId:input.room||'',expires:claims.exp*1000};
    const config={url:env('RK_PUBLIC_URL')||url,key:env('RK_PUBLISHABLE_KEY')||key};
    const data=await pool.begin(tx=>execute((sql:string,args=[])=>tx.unsafe(sql,args),actor,input.action,input.p,config));
    if(data?.invitationEmail){
      const invitation=await deliverInvitation({
        email:data.invitationEmail, appUrl:env('RK_APP_URL'),
        explicit:input.action==='inviteEmployee',
        invite:(email:string,redirectTo:string)=>{
          const admin=createClient(url,env('SUPABASE_SERVICE_ROLE_KEY'),{
            auth:{autoRefreshToken:false,persistSession:false}
          });
          return admin.auth.admin.inviteUserByEmail(email,{redirectTo});
        },
        recover:(email:string,redirectTo:string)=>auth.auth.resetPasswordForEmail(email,{redirectTo})
      });
      return reply({data:{id:data.id,invitation}});
    }
    return reply({data});
  }catch(e){
    if(e instanceof Error && e.constructor===Error)return reply({error:e.message},400);
    console.error('Kesalahan permintaan',input.action,e instanceof Error?e.name:'unknown');
    return reply({error:'Permintaan gagal diproses server.'},500);
  }
});
