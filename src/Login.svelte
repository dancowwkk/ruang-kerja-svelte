<script>
 import {signIn,client} from './supabase.js';
 let busy=$state(false);
 async function enter(){busy=true;try{await signIn()}catch(e){document.getElementById('gateText').textContent=e.message}finally{busy=false}}
</script><div id="gate" class="gate"><div class="brand-icon rk-badge"><span class="rk-mark" aria-hidden="true"></span></div><h1>Ruang Kerja</h1><p class="hint">Masuk dengan akun Google yang sudah didaftarkan oleh Master.</p><p id="gateText" role="status"></p><button type="button" onclick={enter} disabled={busy || !client}>Masuk dengan Google</button></div>
