<script>
 import {onMount} from 'svelte';
 import Login from './Login.svelte';
 import RoomPicker from './RoomPicker.svelte';
 import Attendance from './Attendance.svelte';
 import Workspace from './Workspace.svelte';
 import Dialogs from './Dialogs.svelte';
 onMount(()=>{import('./workspace.js').catch(()=>{document.getElementById('gateText').textContent='Gagal memuat aplikasi. Muat ulang halaman.'})});
</script>
<Login/><RoomPicker/><Attendance/><Workspace/><Dialogs/>
