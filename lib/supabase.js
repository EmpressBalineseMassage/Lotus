import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = url && key ? createClient(url, key) : null;

// The calendar shows sample data until staff logins and access rules are in place,
// or while NEXT_PUBLIC_LOTUS_DEMO is "1". The Requests list always uses the database when connected.
export const isDemo = !supabase || process.env.NEXT_PUBLIC_LOTUS_DEMO === "1";
