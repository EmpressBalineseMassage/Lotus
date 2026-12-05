-- LOTUS: online tips use the Ziina key that is already saved on the website (Settings > Gift vouchers),
-- so the key never has to be copied anywhere. LOTUS keeps the payment message and return link per tip.
alter table tip_payments add column if not exists message text, add column if not exists return_url text;
notify pgrst, 'reload schema';
