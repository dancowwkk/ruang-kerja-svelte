import test from 'node:test';
import assert from 'node:assert/strict';
import {deliverInvitation} from '../supabase/functions/ruang-kerja/invitation.js';

test('Undangan memakai tujuan tetap, dan pemulihan akun lama hanya atas permintaan Master',async()=>{
  const calls=[];
  const base={appUrl:'https://test.example',email:'staff@example.org',explicit:false,
    async invite(...args){calls.push(args);return {error:null}},async recover(){throw Error()}};
  assert.match(await deliverInvitation(base),/telah dikirim/);
  assert.deepEqual(calls,[['staff@example.org','https://test.example/undangan.html']]);
  const existing={...base,invite:async()=>({error:{code:'email_exists'}})};
  assert.match(await deliverInvitation(existing),/sudah memiliki akun/);
  assert.match(await deliverInvitation({...existing,explicit:true,recover:async()=>({error:null})}),/telah diminta/);
  assert.match(await deliverInvitation({...base,invite:async()=>({error:{status:429}})}),/Batas/);
  assert.match(await deliverInvitation({...base,appUrl:''}),/Atur RK_APP_URL/);
});
