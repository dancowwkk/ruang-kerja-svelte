import {createClient} from '@supabase/supabase-js';

const url=import.meta.env.VITE_SUPABASE_URL;
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const client=url && key ? createClient(url,key,{auth:{flowType:'pkce'}}) : null;

export async function signIn(){
  const {error}=await client.auth.signInWithOAuth({provider:'google',options:{
    redirectTo:location.origin+'/',queryParams:{prompt:'select_account'}
  }});
  if(error)throw error;
}

export async function invoke(action,p,room){
  const {data,error}=await client.functions.invoke('ruang-kerja',{body:{action,p,room}});
  if(error){
    const detail=await error.context?.json?.().catch(()=>null);
    throw new Error(detail?.error || error.message);
  }
  return data.data;
}
