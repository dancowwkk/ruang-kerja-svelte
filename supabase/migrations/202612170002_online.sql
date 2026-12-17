-- Jalankan di SQL Editor proyek Supabase Ruang Kerja sebagai pemilik.
-- Eksekusi ulang mempertahankan kunci, koneksi dan kebijakan proyek lainnya.
begin;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists rk_online_private;
revoke all on schema rk_online_private from public, anon, authenticated;

create table if not exists rk_online_private.config (
  singleton boolean primary key default true check (singleton),
  signing_key text not null
);
insert into rk_online_private.config(signing_key)
values (encode(extensions.gen_random_bytes(32),'hex')) on conflict do nothing;

create table if not exists rk_online_private.connections (
  actor uuid not null, tab uuid not null, topic text not null,
  person text not null, display_name text not null, valid_until timestamptz not null,
  seen_at timestamptz not null, closed boolean not null default false,
  primary key (actor, tab)
);
create index if not exists rk_online_lookup on rk_online_private.connections(topic, seen_at);
create index if not exists rk_online_expiry on rk_online_private.connections(valid_until);
alter table rk_online_private.config enable row level security;
alter table rk_online_private.connections enable row level security;
revoke all on all tables in schema rk_online_private from public, anon, authenticated;

-- Pemutakhiran daftar tetap tersedia selama kanal WebSocket menyambung ulang.
create or replace function rk_online_private.changed(room_topic text)
returns void language plpgsql set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb,'changed',room_topic,true);
exception when others then
  raise log 'RK Online: notifikasi ditunda (%)', SQLSTATE;
end;
$$;
revoke all on function rk_online_private.changed(text) from public, anon, authenticated;

-- Setiap koneksi memerlukan tiket ruang dari server Ruang Kerja.
create or replace function public.rk_online_enter(p_ticket text, p_signature text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  claim jsonb; signer text; moment timestamptz := clock_timestamp();
  caller uuid := auth.uid(); page_id uuid; expiry timestamptz;
  previous rk_online_private.connections%rowtype;
begin
  if caller is null or p_ticket is null or octet_length(p_ticket)>2000
     or p_signature is null or p_signature !~ '^[a-f0-9]{64}$' then
    raise exception 'Tiket online tidak valid'; end if;
  select signing_key into strict signer from rk_online_private.config where singleton;
  if extensions.digest(decode(p_signature,'hex'),'sha256') <>
     extensions.digest(extensions.hmac(convert_to(p_ticket,'UTF8'),convert_to(signer,'UTF8'),'sha256'),'sha256') then
    raise exception 'Tiket online tidak valid'; end if;
  claim := p_ticket::jsonb;
  page_id := (claim->>'tab')::uuid;
  expiry := to_timestamp((claim->>'exp')::bigint);
  if (claim->>'uid')::uuid is distinct from caller or page_id is null or expiry is null
     or expiry <= moment or expiry > moment + interval '190 seconds'
     or coalesce(claim->>'topic','') not like 'rk/%'
     or coalesce(claim->>'person','')='' or coalesce(claim->>'name','')='' then
    raise exception 'Tiket ruang kedaluwarsa atau tidak sesuai'; end if;
  delete from rk_online_private.connections where valid_until < moment - interval '10 minutes';
  perform pg_advisory_xact_lock(hashtext(caller::text), hashtext(page_id::text));
  select * into previous from rk_online_private.connections where actor=caller and tab=page_id;
  if found and (previous.closed or previous.topic<>claim->>'topic' or previous.person<>claim->>'person') then
    raise exception 'Koneksi ruang sudah ditutup'; end if;
  insert into rk_online_private.connections(actor,tab,topic,person,display_name,valid_until,seen_at)
  values(caller,page_id,claim->>'topic',claim->>'person',claim->>'name',expiry,moment)
  on conflict(actor,tab) do update set display_name=excluded.display_name,
    valid_until=greatest(excluded.valid_until,rk_online_private.connections.valid_until),seen_at=excluded.seen_at;
  if previous.actor is null or previous.seen_at < moment-interval '75 seconds' then
    perform rk_online_private.changed(claim->>'topic'); end if;
end;
$$;

create or replace function public.rk_online_roster(p_tab uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid(); moment timestamptz := clock_timestamp();
  current_row rk_online_private.connections%rowtype; people jsonb;
begin
  if caller is null or p_action is null or p_action not in ('read','beat','leave') then
    raise exception 'Koneksi tidak valid'; end if;
  select * into current_row from rk_online_private.connections where actor=caller and tab=p_tab for update;
  if not found or current_row.closed or current_row.valid_until<=moment then raise exception 'Koneksi ruang berakhir'; end if;
  if p_action='leave' then
    update rk_online_private.connections set closed=true where actor=caller and tab=p_tab;
    perform rk_online_private.changed(current_row.topic);
    return '[]'::jsonb;
  end if;
  if p_action='beat' then
    update rk_online_private.connections set seen_at=moment where actor=caller and tab=p_tab;
    if current_row.seen_at < moment-interval '75 seconds' then
      perform rk_online_private.changed(current_row.topic); end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',person,'name',display_name)
    order by lower(display_name),person),'[]'::jsonb) into people from (
    select distinct on (person) person,display_name from rk_online_private.connections
    where topic=current_row.topic and not closed and valid_until>moment and seen_at>moment-interval '75 seconds'
    order by person,seen_at desc,tab
  ) visible;
  return people;
end;
$$;

create or replace function public.rk_online_can_listen(p_topic text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from rk_online_private.connections
    where actor=(select auth.uid()) and topic=p_topic and not closed and valid_until>now());
$$;
revoke all on function public.rk_online_enter(text,text), public.rk_online_roster(uuid,text),
  public.rk_online_can_listen(text) from public, anon, authenticated;
grant execute on function public.rk_online_enter(text,text), public.rk_online_roster(uuid,text),
  public.rk_online_can_listen(text) to authenticated;
drop policy if exists rk_online_room_listener on realtime.messages;
create policy rk_online_room_listener on realtime.messages for select to authenticated
using (extension='broadcast' and public.rk_online_can_listen((select realtime.topic())));
-- Pemeriksaan otomatis dengan data sementara. Seluruh baris uji dikembalikan
-- melalui subtransaksi sebelum konfigurasi disimpan.
do $test$
declare
  caller uuid:=gen_random_uuid(); page_a uuid:=gen_random_uuid(); page_b uuid:=gen_random_uuid();
  page_c uuid:=gen_random_uuid(); room_a text:='rk/test/'||gen_random_uuid()::text;
  room_b text:='rk/test/'||gen_random_uuid()::text; key_text text; raw text; signature text;
  ids uuid[]:=array[page_a,page_b,page_c]; i integer; denied boolean; people jsonb;
begin
  if has_function_privilege('anon','public.rk_online_roster(uuid,text)','EXECUTE')
     or has_table_privilege('authenticated','rk_online_private.config','SELECT')
     or has_table_privilege('authenticated','rk_online_private.connections','SELECT') then
    raise exception 'Periksa izin akses tabel online'; end if;
  begin
    perform set_config('request.jwt.claim.sub',caller::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',caller)::text,true);
    select signing_key into strict key_text from rk_online_private.config where singleton;
    for i in 1..3 loop
      raw:=jsonb_build_object('uid',caller,'tab',ids[i],'person',case when i=3 then 'B' else 'A' end,
        'name',case when i=3 then 'Karyawan B' else 'Karyawan A' end,
        'topic',case when i=3 then room_b else room_a end,
        'exp',floor(extract(epoch from clock_timestamp()))::bigint+170)::text;
      signature:=encode(extensions.hmac(convert_to(raw,'UTF8'),convert_to(key_text,'UTF8'),'sha256'),'hex');
      perform public.rk_online_enter(raw,signature);
    end loop;
    people:=public.rk_online_roster(page_a,'beat');
    if jsonb_array_length(people)<>1 or people->0->>'id'<>'A' then raise exception 'Uji pemisahan ruang atau dua tab gagal'; end if;
    perform public.rk_online_roster(page_a,'leave');
    people:=public.rk_online_roster(page_b,'read');
    if jsonb_array_length(people)<>1 then raise exception 'Uji tutup satu tab gagal'; end if;
    update rk_online_private.connections set seen_at=clock_timestamp()-interval '80 seconds' where tab=page_b;
    if jsonb_array_length(public.rk_online_roster(page_b,'read'))<>0 then raise exception 'Uji koneksi kedaluwarsa gagal'; end if;
    denied:=false;
    begin perform public.rk_online_enter(raw,repeat('0',64)); exception when raise_exception then denied:=true; end;
    if not denied then raise exception 'Uji tanda tangan gagal'; end if;
    caller:=gen_random_uuid();
    perform set_config('request.jwt.claim.sub',caller::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',caller)::text,true);
    denied:=false;
    begin perform public.rk_online_enter(raw,signature); exception when raise_exception then denied:=true; end;
    if not denied then raise exception 'Uji identitas gagal'; end if;
    if public.rk_online_can_listen(room_b) then raise exception 'Uji kanal ruang gagal'; end if;
    denied:=false;
    begin perform public.rk_online_roster(page_c,'read'); exception when raise_exception then denied:=true; end;
    if not denied then raise exception 'Uji akses daftar gagal'; end if;
    raise exception using errcode='P1450',message='Pemeriksaan selesai';
  exception when sqlstate 'P1450' then null;
  end;
end;
$test$;

commit;
