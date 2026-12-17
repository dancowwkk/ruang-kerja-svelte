<script>
  import {onMount} from 'svelte';
  import {createClient} from '@supabase/supabase-js';

  let client, userId;
  let email=$state(''), password=$state(''), confirmation=$state('');
  let status=$state('Memeriksa tautan…'), ready=$state(false), busy=$state(false), done=$state(false);

  onMount(async()=>{
    const params=new URLSearchParams(location.hash.slice(1));
    history.replaceState(null,'',location.pathname);
    try {
      if(!['invite','recovery'].includes(params.get('type')) ||
          !params.get('access_token') || !params.get('refresh_token'))throw Error();
      client=createClient(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,{
        auth:{storageKey:'rk-invitation',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
      });
      const session=await client.auth.setSession({
        access_token:params.get('access_token'),refresh_token:params.get('refresh_token')
      });
      if(session.error)throw session.error;
      const {data,error}=await client.auth.getUser();
      if(error || !data.user?.email)throw Error();
      userId=data.user.id;
      email=data.user.email;
      status='';
      ready=true;
    } catch {
      status='Tautan tidak berlaku atau sudah dipakai. Minta Master mengirim tautan baru.';
    }
  });

  async function save(event){
    event.preventDefault();
    if(!ready || busy)return;
    if(password!==confirmation){status='Kedua password harus sama.';return;}
    busy=true;
    try {
      const {data,error}=await client.auth.updateUser({password});
      if(error || data.user?.id!==userId){
        status=error?.code==='weak_password' ? 'Pilih password yang lebih kuat.' :
          'Password belum tersimpan. Periksa ketentuan password atau minta tautan baru.';
        return;
      }
      password=''; confirmation=''; ready=false; done=true;
      status='Password tersimpan. Masuk dengan email dan password barumu.';
      await client.auth.signOut({scope:'local'}).catch(()=>{});
    } catch {
      status='Periksa koneksi lalu coba lagi.';
    } finally {busy=false;}
  }
</script>

<div class="gate">
  <div class="brand-icon rk-badge"><span class="rk-mark" aria-hidden="true"></span></div>
  <h1>Atur password</h1>
  {#if ready}
    <p>{email}</p>
    <form onsubmit={save}>
      <label>Password baru <input type="password" autocomplete="new-password" minlength="8" bind:value={password} required /></label>
      <label>Ulangi password <input type="password" autocomplete="new-password" bind:value={confirmation} required /></label>
      <button disabled={busy}>{busy?'Menyimpan…':'Simpan password'}</button>
    </form>
  {/if}
  <p role="status">{status}</p>
  {#if done}<a href="/">Masuk ke Ruang Kerja</a>{/if}
</div>
<style>form,label{display:grid;gap:.5rem} form{gap:1rem}</style>
