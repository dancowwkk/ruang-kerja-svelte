<script>
 let {tasks,columns,viewer,editable,example,person}=$props();
 function initials(name){
   const words=name.trim().split(/[\s._-]+/).filter(Boolean);
   return [words[0],words.length>1?words.at(-1):''].filter(Boolean).map(s=>Array.from(s)[0]).join('').toUpperCase();
 }
</script>
{#snippet card(title,name,sample=false)}
 <span class="board-title">{title}</span><span class="board-person">
 <span class="board-avatar" aria-hidden="true">{initials(name)}</span><span class="board-name">{name}</span>
 {#if sample}<span class="board-demo">Contoh</span>{/if}</span>
{/snippet}
<div class="kanban">
 {#each columns as lane (lane)}
  {@const rows=tasks.filter(t=>t.status===lane || (lane==='Dikerjakan' && t.status==='Terkendala'))}
  <section class="panel task-lane" data-lane={lane}><h2>{lane} <small>{rows.length}</small></h2>
   {#if lane==='Belum Mulai' && example}
    <article class="task-card board-sample"><button class="board-open" data-act="viewTaskExample" data-id={example.id}>{@render card(example.title,person,true)}</button></article>
   {/if}
   {#each rows as t (t.id)}
    <article class="task-card" data-status={t.status} data-task={t.id} data-version={t.version} draggable={editable && t.pic===viewer}>
     <button class="board-open" type="button" title={t.name+' · '+t.status} data-act="taskDetail" data-id={t.id}>
      {@render card(t.name,t.person || 'Belum ditugaskan')}
     </button>
    </article>
   {/each}
   {#if !rows.length && !(lane==='Belum Mulai' && example)}<p class="empty">Belum ada tugas.</p>{/if}
  </section>
 {/each}
</div>
