import {createClient} from '@supabase/supabase-js';

const url=import.meta.env.VITE_SUPABASE_URL;
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const client=url && key ? createClient(url,key,{auth:{flowType:'pkce'}}) : null;

export async function authenticate(email, password, register) {
  const credentials = { email: email.trim(), password };
  const result = register
    ? await client.auth.signUp({
        ...credentials,
        options: { emailRedirectTo: location.origin + '/' }
      })
    : await client.auth.signInWithPassword(credentials);
  if (result.error) throw result.error;
  return result.data.session;
}

export async function invoke(action,p,room){
  const {data,error}=await client.functions.invoke('ruang-kerja',{body:{action,p,room}});
  if(error){
    const detail=await error.context?.json?.().catch(()=>null);
    throw new Error(detail?.error || error.message);
  }
  return data.data;
}
