-- LOTUS: checkout. A sale belongs to a booking (or stands alone, e.g. a gift card sale later).
-- Prices include 5% VAT. Discounts apply to services only; the evening surcharge and late-start fee are never discounted.
-- A paid sale is never edited: it is reversed with a credit note and a new sale is made.

create table business_settings (
  id boolean primary key default true check (id),      -- one row
  legal_name text not null default 'Derko Empire FZC',
  trading_name text not null default 'Empress Balinese Massage',
  trn text,                                            -- VAT registration number, printed on tax invoices
  address text,
  email text,
  phone text,
  invoice_footer text
);
insert into business_settings default values;

create sequence invoice_no_seq start 1;
create sequence credit_note_no_seq start 1;

create table sales (
  id uuid primary key default gen_random_uuid(),
  number text unique,                                  -- INV-000001 or CN-000001, given when paid / issued
  kind text not null default 'invoice' check (kind in ('invoice', 'credit_note')),
  status text not null default 'open' check (status in ('open', 'paid', 'credited')),
  booking_id uuid references bookings(id),
  client_id uuid references clients(id),
  credit_note_for uuid references sales(id),          -- on a credit note: the invoice it reverses
  services_aed numeric(10,2) not null default 0,      -- single prices added up
  couple_adjust_aed numeric(10,2) not null default 0, -- couple price (negative)
  discount_type text check (discount_type in ('amount', 'percent')),
  discount_value numeric(10,2),
  discount_aed numeric(10,2) not null default 0,
  discount_reason text,
  surcharge_aed numeric(10,2) not null default 0,
  late_fee_aed numeric(10,2) not null default 0,
  total_aed numeric(10,2) not null default 0,         -- incl. VAT, excl. tips
  vat_aed numeric(10,2) not null default 0,
  tips_aed numeric(10,2) not null default 0,
  part_payment_approved_by uuid references staff(id), -- only when the client pays less than the total
  notes text,
  created_by uuid references staff(id),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create unique index one_open_sale_per_booking on sales (booking_id) where status = 'open' and kind = 'invoice';
create index sales_booking on sales (booking_id);
create index sales_client on sales (client_id);
create index sales_paid_at on sales (paid_at);

create table sale_lines (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id) on delete cascade,
  kind text not null check (kind in ('service', 'couple', 'discount', 'surcharge', 'late_fee', 'tip', 'package', 'gift_card', 'product', 'other')),
  description text not null,
  booking_item_id uuid references booking_items(id),
  therapist_id uuid references staff(id),
  amount_aed numeric(10,2) not null,                  -- incl. VAT; negative for discounts and on credit notes
  earned_aed numeric(10,2),                           -- services: what this treatment earned after couple price and discount (commission base)
  position smallint not null default 0
);
create index sale_lines_sale on sale_lines (sale_id);
create index sale_lines_therapist on sale_lines (therapist_id);

create table payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id) on delete cascade,
  method text not null check (method in ('card_link', 'card_terminal', 'bank_transfer', 'cash', 'gift_card', 'package', 'other')),
  amount_aed numeric(10,2) not null,                  -- negative for refunds
  reference text,                                     -- payment link id, transfer reference, gift card code
  received_at timestamptz not null default now(),
  recorded_by uuid references staff(id),
  note text
);
create index payments_sale on payments (sale_id);
create index payments_received on payments (received_at);

-- Numbers are given in order when a sale is paid or a credit note is issued.
create or replace function assign_sale_number() returns trigger
language plpgsql as $$
begin
  if new.number is null and (new.status = 'paid' or new.kind = 'credit_note' or new.status = 'credited') then
    if new.kind = 'credit_note' then
      new.number := 'CN-' || lpad(nextval('credit_note_no_seq')::text, 6, '0');
    else
      new.number := 'INV-' || lpad(nextval('invoice_no_seq')::text, 6, '0');
    end if;
  end if;
  if new.status = 'paid' and new.paid_at is null then new.paid_at := now(); end if;
  return new;
end $$;
create trigger sales_number before insert or update on sales for each row execute function assign_sale_number();

-- Paid invoices and issued credit notes cannot be changed, only reversed.
create or replace function protect_paid_sale() returns trigger
language plpgsql as $$
begin
  if old.status in ('paid', 'credited') or old.kind = 'credit_note' then
    if tg_op = 'DELETE' then raise exception 'A paid invoice cannot be deleted. Issue a credit note instead.'; end if;
    if new.status = 'credited' and old.status = 'paid' then return new; end if;  -- only allowed change
    if (new.total_aed, new.discount_aed, new.services_aed, new.tips_aed) is distinct from (old.total_aed, old.discount_aed, old.services_aed, old.tips_aed) then
      raise exception 'A paid invoice cannot be changed. Issue a credit note instead.';
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger sales_protect before update or delete on sales for each row execute function protect_paid_sale();

create trigger log_sales after insert or update or delete on sales for each row execute function log_activity();
create trigger log_payments after insert or update or delete on payments for each row execute function log_activity();

-- Complete a checkout in one go: lines, payments, totals, booking checked out.
-- p_sale: { booking_id, client_id, services_aed, couple_adjust_aed, discount_type, discount_value, discount_aed, discount_reason,
--           surcharge_aed, late_fee_aed, total_aed, vat_aed, tips_aed, notes, part_payment_approved }
-- p_lines: [{ kind, description, booking_item_id, therapist_id, amount_aed, earned_aed }]
-- p_payments: [{ method, amount_aed, reference, note }]
create or replace function checkout_booking(p_sale jsonb, p_lines jsonb, p_payments jsonb, p_finish boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  sid uuid;
  paid numeric;
  due numeric := (p_sale->>'total_aed')::numeric + coalesce((p_sale->>'tips_aed')::numeric, 0);
  approver uuid;
begin
  if not is_office() then raise exception 'Only the office can check out.'; end if;

  -- reuse the open sale (e.g. one that already holds a prepayment), else start one
  select id into sid from sales where booking_id = (p_sale->>'booking_id')::uuid and status = 'open' and kind = 'invoice' for update;
  if sid is null then
    insert into sales (booking_id, client_id, created_by) values ((p_sale->>'booking_id')::uuid, (p_sale->>'client_id')::uuid, my_staff_id()) returning id into sid;
  end if;

  insert into payments (sale_id, method, amount_aed, reference, note, recorded_by)
  select sid, x->>'method', (x->>'amount_aed')::numeric, nullif(x->>'reference', ''), nullif(x->>'note', ''), my_staff_id()
  from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) x
  where (x->>'amount_aed')::numeric <> 0;

  select coalesce(sum(amount_aed), 0) into paid from payments where sale_id = sid;

  if not p_finish then
    -- prepayment only: booking becomes confirmed once something is paid
    if paid > 0 then
      update bookings set status = 'confirmed' where id = (p_sale->>'booking_id')::uuid and status = 'booked_unpaid';
    end if;
    return sid;
  end if;

  if paid < due then
    if coalesce((p_sale->>'part_payment_approved')::boolean, false) and my_role() = 'owner' then
      approver := my_staff_id();
    else
      raise exception 'AED % is still open. Part payments need an owner''s approval.', due - paid;
    end if;
  end if;

  delete from sale_lines where sale_id = sid;
  insert into sale_lines (sale_id, kind, description, booking_item_id, therapist_id, amount_aed, earned_aed, position)
  select sid, x->>'kind', x->>'description', nullif(x->>'booking_item_id', '')::uuid, nullif(x->>'therapist_id', '')::uuid,
         (x->>'amount_aed')::numeric, nullif(x->>'earned_aed', '')::numeric, (ord - 1)::smallint
  from jsonb_array_elements(p_lines) with ordinality as t(x, ord);

  update sales set
    services_aed = (p_sale->>'services_aed')::numeric,
    couple_adjust_aed = coalesce((p_sale->>'couple_adjust_aed')::numeric, 0),
    discount_type = nullif(p_sale->>'discount_type', ''),
    discount_value = nullif(p_sale->>'discount_value', '')::numeric,
    discount_aed = coalesce((p_sale->>'discount_aed')::numeric, 0),
    discount_reason = nullif(p_sale->>'discount_reason', ''),
    surcharge_aed = coalesce((p_sale->>'surcharge_aed')::numeric, 0),
    late_fee_aed = coalesce((p_sale->>'late_fee_aed')::numeric, 0),
    total_aed = (p_sale->>'total_aed')::numeric,
    vat_aed = (p_sale->>'vat_aed')::numeric,
    tips_aed = coalesce((p_sale->>'tips_aed')::numeric, 0),
    notes = nullif(p_sale->>'notes', ''),
    part_payment_approved_by = approver,
    status = 'paid'
  where id = sid;

  update bookings set status = 'checked_out', late_start_fee_aed = coalesce((p_sale->>'late_fee_aed')::numeric, 0)
  where id = (p_sale->>'booking_id')::uuid;
  return sid;
end $$;

-- Reopen a paid checkout: a credit note reverses every line and payment, the booking goes back to Finished.
create or replace function credit_sale(p_sale uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare s sales; cn uuid;
begin
  if not is_office() then raise exception 'Only the office can issue credit notes.'; end if;
  select * into s from sales where id = p_sale for update;
  if s.id is null or s.status <> 'paid' or s.kind <> 'invoice' then raise exception 'Only a paid invoice can be credited.'; end if;
  insert into sales (kind, status, booking_id, client_id, credit_note_for, services_aed, couple_adjust_aed, discount_type, discount_value,
    discount_aed, discount_reason, surcharge_aed, late_fee_aed, total_aed, vat_aed, tips_aed, notes, created_by, paid_at)
  values ('credit_note', 'paid', s.booking_id, s.client_id, s.id, -s.services_aed, -s.couple_adjust_aed, s.discount_type, s.discount_value,
    -s.discount_aed, s.discount_reason, -s.surcharge_aed, -s.late_fee_aed, -s.total_aed, -s.vat_aed, -s.tips_aed, p_reason, my_staff_id(), now())
  returning id into cn;
  insert into sale_lines (sale_id, kind, description, booking_item_id, therapist_id, amount_aed, earned_aed, position)
    select cn, kind, description, booking_item_id, therapist_id, -amount_aed, -earned_aed, position from sale_lines where sale_id = s.id;
  -- the money stays with Empress unless refunded: carry it to the new checkout as a prepayment
  insert into payments (sale_id, method, amount_aed, reference, note, recorded_by)
    select cn, method, -amount_aed, reference, 'Moved to the new checkout', my_staff_id() from payments where sale_id = s.id;
  update sales set status = 'credited' where id = s.id;
  insert into sales (booking_id, client_id, created_by, notes) values (s.booking_id, s.client_id, my_staff_id(), 'Reopened after ' || coalesce(s.number, 'invoice'))
    returning id into cn;
  insert into payments (sale_id, method, amount_aed, reference, note, recorded_by)
    select cn, method, amount_aed, reference, 'Paid on ' || coalesce(s.number, 'the earlier invoice'), my_staff_id() from payments where sale_id = s.id;
  update bookings set status = 'finished' where id = s.booking_id and status = 'checked_out';
  return cn;
end $$;

revoke all on function checkout_booking(jsonb, jsonb, jsonb, boolean), credit_sale(uuid, text) from public, anon;
grant execute on function checkout_booking(jsonb, jsonb, jsonb, boolean), credit_sale(uuid, text) to authenticated;

alter table business_settings enable row level security;
alter table sales enable row level security;
alter table sale_lines enable row level security;
alter table payments enable row level security;
create policy "office reads settings" on business_settings for select to authenticated using (is_office());
create policy "owner edits settings" on business_settings for update to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');
create policy "office reads sales" on sales for select to authenticated using (is_office());
create policy "office reads sale lines" on sale_lines for select to authenticated using (is_office());
create policy "office reads payments" on payments for select to authenticated using (is_office());
-- writes go through checkout_booking and credit_sale, which check the rules

notify pgrst, 'reload schema';
