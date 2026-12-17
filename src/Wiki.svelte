<script>
 let {data,search}=$props();
 const pages=$derived(Math.max(1,Math.ceil(data.count/data.size)));
</script>
<form id="wikiSearch" class="buttons">
 <label>Cari judul atau penambah<input type="search" name="q" value={search} maxlength="120"/></label><button>Cari</button>
</form>
<section class="panel"><h2>Dokumen</h2>
 {#each data.rows as row (row.id)}
  <div class="row wiki-row"><div><button class="link" data-act="wikiOpen" data-id={row.id}>{row.title}</button>
   <small>{row.author} · {row.audience==='all'?'Semua karyawan':'Orang pilihan'}</small></div>
   {#if row.editable}<div class="buttons">
    <button class="secondary" data-act="wikiEdit" data-id={row.id}>Ubah</button>
    <button class="secondary" data-act="wikiRemove" data-id={row.id}>Hapus</button>
   </div>{/if}
  </div>
 {:else}
  <p class="empty">{search?'Tidak ada dokumen yang cocok.':'Belum ada tautan Wiki yang dapat kamu lihat.'}</p>
 {/each}
</section>
{#if pages>1}<div class="buttons">
 {#if data.page>1}<button data-act="wikiPage" data-id={data.page-1}>Sebelumnya</button>{/if}
 <span>{data.page} / {pages}</span>
 {#if data.page<pages}<button data-act="wikiPage" data-id={data.page+1}>Berikutnya</button>{/if}
</div>{/if}
