-- LOTUS: gift vouchers paid on the website go straight into LOTUS (sale, payment and gift card with the
-- website's code), without anyone typing them in. The website calls LOTUS with a shared secret; only its
-- hash is stored here.

alter table business_settings add column if not exists website_secret_hash text;

create or replace function import_website_gift_card(p_secret text, p jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare
  st business_settings; gc gift_cards; cid uuid; sid uuid;
  v_code text := upper(trim(p->>'code'));
  val numeric := round((p->>'value')::numeric, 2);
  paid numeric := round(coalesce((p->>'total')::numeric, (p->>'value')::numeric), 2);
  v_email text := lower(nullif(trim(p->>'buyer_email'), ''));
  digits text := regexp_replace(coalesce(p->>'buyer_phone', ''), '\D', '', 'g');
  v_phone text;
  nm text := nullif(trim(p->>'buyer_name'), '');
  extra numeric;
  method text := case when p->>'method' = 'tabby' then 'other' else 'card_link' end;
begin
  select * into st from business_settings;
  if st.website_secret_hash is null or p_secret is null
     or encode(sha256(convert_to(p_secret, 'UTF8')), 'hex') <> st.website_secret_hash then
    raise exception 'Not allowed';
  end if;
  if v_code is null or v_code = '' or val is null or val <= 0 then raise exception 'Code and value are needed'; end if;

  -- already in LOTUS (sent twice, or typed in by hand): nothing to do
  select * into gc from gift_cards where code = upper(trim(p->>'code'));
  if gc.id is not null then return json_build_object('ok', true, 'existing', true, 'gift_card', gc.id); end if;

  -- the buyer: by e-mail, then by phone, else a new client
  if digits <> '' then
    v_phone := case when digits like '971%' then '+' || digits
                  when digits like '05%' then '+971' || substr(digits, 2)
                  when digits like '5%' and length(digits) = 9 then '+971' || digits
                  else '+' || digits end;
  end if;
  if v_email is not null then
    select id into cid from clients where lower(clients.email) = v_email and merged_into is null order by created_at limit 1;
  end if;
  if cid is null and v_phone is not null then
    select c.id into cid from client_phones p2 join clients c on c.id = p2.client_id where p2.number = v_phone and c.merged_into is null order by c.created_at limit 1;
  end if;
  if cid is null then
    insert into clients (first_name, last_name, email, source)
      values (coalesce(nullif(split_part(nm, ' ', 1), ''), 'Website buyer'), nullif(substr(nm, length(split_part(nm, ' ', 1)) + 2), ''), v_email, 'website gift voucher')
      returning id into cid;
    if v_phone is not null then insert into client_phones (client_id, number, kind) values (cid, v_phone, 'whatsapp') on conflict do nothing; end if;
  elsif v_email is not null then
    update clients set email = coalesce(clients.email, v_email) where id = cid;
  end if;

  -- the sale: the voucher value, plus or minus what the buyer actually paid (12-month validity, extras, upsell discount)
  extra := paid - val;
  insert into sales (client_id, services_aed, total_aed, vat_aed, status, paid_at)
    values (cid, 0, paid, case when extra > 0 then round(extra * 5 / 105, 2) else 0 end, 'open', coalesce((p->>'paid_at')::timestamptz, now()))
    returning id into sid;
  insert into sale_lines (sale_id, kind, description, amount_aed)
    values (sid, 'gift_card', 'Gift card ' || v_code || coalesce(' (' || nullif(p->>'title', '') || ')', ''), val);
  if extra > 0 then
    insert into sale_lines (sale_id, kind, description, amount_aed) values (sid, 'other', case when (p->>'extend')::int = 1 then 'Gift card valid 12 months' else 'Gift card extras' end, extra);
  elsif extra < 0 then
    insert into sale_lines (sale_id, kind, description, amount_aed) values (sid, 'discount', 'Website gift card discount', extra);
  end if;
  insert into payments (sale_id, method, amount_aed, reference)
    values (sid, method, paid, concat_ws(' ', 'Website', case when p->>'method' = 'tabby' then 'Tabby' else 'Ziina' end, nullif(p->>'payment_ref', '')));
  update sales set status = 'paid' where id = sid;

  insert into gift_cards (code, issued_value_aed, balance_aed, issued_on, expires_on, purchaser_client_id, recipient_name, message, sale_id, source)
    values (v_code, val, val, coalesce((p->>'paid_at')::timestamptz, now())::date,
      coalesce(nullif(p->>'expires', '')::date, (now() at time zone 'Asia/Dubai')::date + interval '6 months'),
      cid, nullif(p->>'to', ''), concat_ws(E'\n', nullif(p->>'title', ''), nullif(p->>'msg', ''), case when p->>'from' <> '' then 'From: ' || (p->>'from') end), sid, 'website')
    returning * into gc;
  return json_build_object('ok', true, 'gift_card', gc.id, 'sale', sid, 'client', cid);
end $$;

revoke all on function import_website_gift_card(text, jsonb) from public;
grant execute on function import_website_gift_card(text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
