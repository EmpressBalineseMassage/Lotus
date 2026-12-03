import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = url && key ? createClient(url, key) : null;

// Sample data until staff logins are switched on (NEXT_PUBLIC_LOTUS_REQUIRE_LOGIN = "1"):
// once the login is on, LOTUS always uses the real database, whatever NEXT_PUBLIC_LOTUS_DEMO says.
export const isDemo = !supabase || (process.env.NEXT_PUBLIC_LOTUS_DEMO === "1" && process.env.NEXT_PUBLIC_LOTUS_REQUIRE_LOGIN !== "1");
