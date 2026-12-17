<script>
 import {untrack} from 'svelte';
 let {entry,people}=$props();
 let audience=$state(untrack(()=>entry?.audience || 'all'));
 let term=$state('');
</script>
<form id="opsForm">
 <label>Judul dokumen<input name="title" value={entry?.title || ''} required maxlength="180" placeholder="Misalnya SOP check-in vila"/></label>
 <label>Tautan Google Drive<input name="url" type="url" value={entry?.url || ''} required maxlength="2500" placeholder="https://docs.google.com/…"/></label>
 <label>Tampilkan di Wiki kepada<select name="audience" bind:value={audience}><option value="all">Semua karyawan</option><option value="selected">Orang pilihan</option></select></label>
 <fieldset hidden={audience!=='selected'}><legend>Pilih penerima</legend>
  <input type="search" aria-label="Cari penerima" placeholder="Cari nama atau divisi" bind:value={term}/>
  <div class="wiki-people">{#each people as p (p.id)}
   <label class="checks" hidden={!(p.name+' '+p.division).toLowerCase().includes(term.toLowerCase())}>
    <input type="checkbox" name="wikiReader" value={p.id} checked={entry?.readers?.includes(p.id) || false}/>
    <span>{p.name}{p.division?' · '+p.division:''}</span>
   </label>
  {:else}<p class="empty">Belum ada karyawan lain yang terdaftar.</p>{/each}</div>
 </fieldset>
 <p class="hint">Penerima juga perlu akses dari pemilik file di Google Drive.</p>
 <div class="buttons"><button>Simpan</button></div>
</form>
