<script>
  import { authenticate, client } from './supabase.js';

  let email = $state('');
  let password = $state('');
  let register = $state(false);
  let busy = $state(false);
  let feedback = $state('');

  function switchMode() {
    register = !register;
    password = '';
    feedback = '';
    document.getElementById('gateText').textContent = '';
  }

  async function submit(event) {
    event.preventDefault();
    if (!client || busy) return;
    busy = true;
    feedback = '';
    document.getElementById('gateText').textContent = '';
    try {
      const session = await authenticate(email, password, register);
      password = '';
      if (register && !session) {
        register = false;
        feedback = 'Periksa email untuk tautan konfirmasi. Setelah dikonfirmasi, kamu bisa masuk.';
      }
    } catch (error) {
      const messages = {
        invalid_credentials: 'Email atau password salah.',
        email_not_confirmed: 'Konfirmasi email dulu sebelum masuk.',
        weak_password: 'Pilih password yang lebih kuat.'
      };
      feedback = messages[error.code] || error.message;
    } finally {
      busy = false;
    }
  }
</script>

<div id="gate" class="gate">
  <div class="brand-icon rk-badge"><span class="rk-mark" aria-hidden="true"></span></div>
  <h1>Ruang Kerja</h1>
  <p class="hint">Gunakan email yang didaftarkan Master untuk mengakses ruang kerja.</p>
  <form onsubmit={submit}>
    <label>Email <input type="email" autocomplete="email" bind:value={email} required /></label>
    <label>Password <input type="password" autocomplete={register ? 'new-password' : 'current-password'} bind:value={password} required /></label>
    <p id="gateText" role="status"></p>
    {#if feedback}<p role="status">{feedback}</p>{/if}
    <button type="submit" disabled={busy || !client}>{busy ? 'Memproses…' : register ? 'Daftar' : 'Masuk'}</button>
    <button type="button" class="plain" onclick={switchMode} disabled={busy || !client}>{register ? 'Sudah punya akun? Masuk' : 'Belum punya akun? Daftar'}</button>
  </form>
</div>
<style>
  form, label { display: grid; gap: .45rem; }
  form { gap: .8rem; }
  #gateText:empty { display: none; }
</style>
