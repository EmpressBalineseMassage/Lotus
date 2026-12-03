"""Turn the Fresha exports into LOTUS data.

Usage:
  python3 -I scripts/fresha_import.py <folder with Fresha exports> <private output folder> [merge_decisions.xlsx]

Writes, into the output folder (never into the repo, it holds client data):
  duplicates_to_check.xlsx  possible duplicate clients, for Amna to mark Yes/No
  import_NN.sql             numbered SQL files to run in order in Supabase
  summary.txt               counts and anything that could not be matched

IDs are derived from Fresha IDs, so running it again gives the same LOTUS IDs.
"""
import glob
import os
import re
import sys
import uuid
from collections import defaultdict
from datetime import datetime, timedelta

import pandas as pd

NS = uuid.UUID("6f1b6d2e-5e1a-4c39-9d0e-1a7a2c0b5e11")
CHUNK = 1500  # rows per INSERT file, small enough for the SQL editor


def uid(*parts):
    return str(uuid.uuid5(NS, "|".join(str(p) for p in parts)))


def norm_name(s):
    return re.sub(r"\s+", " ", str(s or "")).strip().lower()


def norm_phone(s):
    if s is None or (isinstance(s, float) and pd.isna(s)):
        return None
    d = re.sub(r"\D", "", str(s))
    if not d:
        return None
    if d.startswith("00"):
        d = d[2:]
    if d.startswith("05") and len(d) == 10:  # local UAE mobile
        d = "971" + d[1:]
    return "+" + d if len(d) >= 8 else None


def clean(v):
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return None
    s = str(v).strip()
    return s or None


def q(v):
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def arr(items):
    return "'{}'" if not items else "array[" + ",".join(q(i) for i in items) + "]::text[]"


def read(folder, pattern):
    files = glob.glob(os.path.join(folder, pattern))
    if not files:
        raise SystemExit(f"Missing export: {pattern}")
    return pd.read_excel(files[0], dtype=str)


def bday(v):
    """Returns (full date or None, MM-DD or None). Fresha leaves the year out when the client did."""
    s = (clean(v) or "")[:10]
    if re.fullmatch(r"\d{4}-\d\d-\d\d", s):
        return (s if s[:4] > "1900" else None), s[5:]
    if re.fullmatch(r"\d\d-\d\d", s):
        return None, s
    return None, None


def dubai(ts):
    return ts.strftime("%Y-%m-%dT%H:%M:%S+04:00")


def parse_dt(s):
    s = clean(s)
    return datetime.strptime(s[:19], "%Y-%m-%d %H:%M:%S") if s else None


THERAPIST_ALIASES = {"tini .": "Tini", "putu .": "Putu", "yuli .": "Yuli", "dewi .": "Dewi", "luh putu": "Putu"}
CURRENT_THERAPISTS = {"Ni Made", "Siti", "Ari", "Wina", "Yuli", "Putu", "Dewi", "Tini"}

STATUS = {
    "Completed": ("checked_out", []),
    "Cancelled": ("cancelled", []),
    "No Show": ("no_show", []),
    "Confirmed": ("confirmed", []),
    "New": ("booked_unpaid", []),
    "Confirmed - giftcard": ("confirmed", ["gift_card"]),
    "Influencer": ("confirmed", ["influencer"]),
}
STATUS_RANK = ["checked_out", "confirmed", "booked_unpaid", "no_show", "cancelled"]


def therapist_name(raw):
    n = clean(raw) or "Unassigned"
    key = n.lower()
    if key in THERAPIST_ALIASES:
        return THERAPIST_ALIASES[key]
    return n.rstrip(" .").strip() or n


def main(src, out, decisions_path=None):
    os.makedirs(out, exist_ok=True)
    cust = read(src, "*export_customer_list*")
    report = read(src, "*report_client-list*")
    appts = read(src, "*appointment-list*")

    # ---------- clients ----------
    clients = {}
    for _, r in cust.iterrows():
        fid = clean(r["Client ID"])
        phones = []
        for col, kind in (("Mobile Number", "whatsapp"), ("Telephone", "local_mobile")):
            p = norm_phone(r[col])
            if p and p not in [x[0] for x in phones]:
                phones.append((p, kind))
        first = clean(r["First Name"]) or clean(r["Full Name"]) or "Unknown"
        clients[fid] = {
            "id": uid("client", fid), "fid": fid, "first": first, "last": clean(r["Last Name"]),
            "full": clean(r["Full Name"]) or first, "name": norm_name(r["Full Name"] or first),
            "gender": clean(r["Gender"]), "email": (clean(r["Email"]) or "").lower() or None,
            "consent": (clean(r["Accepts Marketing"]) == "Yes") or (clean(r["Accepts SMS Marketing"]) == "Yes"),
            "birthday": bday(r["Date of Birth"]),
            "added": (clean(r["Added"]) or "")[:10] or None,
            "notes": clean(r["Staff alert"]), "source": clean(r["Referral Source"]),
            "tags": [t.strip() for t in (clean(r["Tags"]) or "").split(",") if t.strip()],
            "blocked": clean(r["Blocked"]) == "Yes", "block_reason": clean(r["Block Reason"]),
            "phones": phones,
            "address": ", ".join(x for x in (clean(r["Apartement Suite"]), clean(r["Address"]), clean(r["Area"]), clean(r["City"])) if x) or None,
            "area": clean(r["Area"]), "first_appt": None, "last_appt": None, "points": 0,
        }

    # loyalty points, source and first/last visit from the client report, matched on name + phone
    by_name_phone = {(c["name"], (c["phones"][0][0] if c["phones"] else None)): c for c in clients.values()}
    for _, r in report.iterrows():
        c = by_name_phone.get((norm_name(r["Client"]), norm_phone(r["Mobile number"])))
        if not c:
            continue
        c["first_appt"] = (clean(r["First appt."]) or "")[:10] or None
        c["last_appt"] = (clean(r["Last appt."]) or "")[:10] or None
        try:
            c["points"] = int(float(clean(r["Loyalty points balance"]) or 0))
        except ValueError:
            pass
        c["source"] = c["source"] or clean(r["Client source"])

    # ---------- possible duplicates (same phone, email or name) ----------
    parent = {f: f for f in clients}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    reasons = defaultdict(set)
    for key_fn, label in ((lambda c: [p for p, _ in c["phones"]], "same phone"),
                          (lambda c: [c["email"]] if c["email"] else [], "same email"),
                          (lambda c: [c["name"]], "same name")):
        seen = {}
        for f, c in clients.items():
            for k in key_fn(c):
                if k in seen:
                    a, b = find(seen[k]), find(f)
                    parent[b] = a
                    reasons[f].add(label)
                    reasons[seen[k]].add(label)
                else:
                    seen[k] = f
    groups = defaultdict(list)
    for f in clients:
        groups[find(f)].append(f)
    dup_groups = [g for g in groups.values() if len(g) > 1]

    appt_count = defaultdict(int)
    for n in appts["Client"].map(norm_name):
        appt_count[n] += 1

    # Amna's decisions: one row per client, "Merge" = Yes merges it into the group's "Keep" client
    merge_into = {}
    if decisions_path:
        sheets = pd.read_excel(decisions_path, dtype=str, sheet_name=None)
        d = sheets.get("Check", next(iter(sheets.values())))
        for gid, g in d.groupby("Group"):
            keep = g[g["Keep"].fillna("").str.strip().str.lower().isin(["yes", "y", "keep"])]
            if len(keep) != 1:
                continue
            k = keep.iloc[0]["Fresha ID"]
            for _, row in g.iterrows():
                if row["Fresha ID"] != k and (clean(row.get("Merge")) or "").lower() in ("yes", "y"):
                    merge_into[row["Fresha ID"]] = k
    else:
        rows = []
        for i, g in enumerate(sorted(dup_groups, key=lambda g: -max(appt_count[clients[f]["name"]] for f in g)), 1):
            keep = max(g, key=lambda f: (bool(clients[f]["phones"]), bool(clients[f]["email"]), -(int(clients[f]["added"].replace("-", "")) if clients[f]["added"] else 0)))
            kp = {p for p, _ in clients[keep]["phones"]}
            for f in g:
                c = clients[f]
                shares = bool(kp & {p for p, _ in c["phones"]}) or (c["email"] and c["email"] == clients[keep]["email"])
                rows.append({"Group": i, "Fresha ID": f, "Name": c["full"], "Phone": ", ".join(p for p, _ in c["phones"]),
                             "Email": c["email"], "Added": c["added"], "Last visit": c["last_appt"],
                             "Visits with this name": appt_count[c["name"]], "Why flagged": ", ".join(sorted(reasons[f])),
                             "Keep": "Yes" if f == keep else "", "Merge": "" if f == keep else ("Yes" if shares else "No")})
        path = os.path.join(out, "duplicates_to_check.xlsx")
        pd.DataFrame(rows).to_excel(path, index=False, sheet_name="Check")
        from openpyxl import load_workbook
        from openpyxl.styles import Font, PatternFill
        wb = load_workbook(path)
        ws = wb["Check"]
        for col, w in zip("ABCDEFGHIJK", (7, 12, 28, 30, 30, 11, 11, 10, 30, 7, 8)):
            ws.column_dimensions[col].width = w
        for cell in ws[1]:
            cell.font = Font(bold=True)
        ws.freeze_panes = "C2"
        shade = PatternFill("solid", fgColor="F6EEF0")
        for row in ws.iter_rows(min_row=2):
            if int(row[0].value) % 2 == 0:
                for cell in row:
                    cell.fill = shade
        info = wb.create_sheet("How to use", 0)
        for line in (
            "Possible duplicate clients from Fresha. One group = cards that might be the same person.",
            "Keep = Yes marks the card that stays. Merge = Yes folds that card (visits, phone numbers) into the kept one.",
            "Merge is already Yes where the cards share a phone number or email, and No where only the name matches.",
            "Change any Yes/No you disagree with, or move Keep to another card in the group, then send the file back.",
        ):
            info.append([line])
        info.column_dimensions["A"].width = 110
        wb.save(path)

    def final(fid):
        seen = set()
        while fid in merge_into and fid not in seen:
            seen.add(fid)
            fid = merge_into[fid]
        return fid

    # ---------- appointments: link to clients ----------
    name_to_fids = defaultdict(list)
    for f, c in clients.items():
        name_to_fids[c["name"]].append(f)
    extra_clients = {}
    unmatched, guessed = defaultdict(int), defaultdict(int)

    def client_for(name, when):
        fids = sorted({final(f) for f in name_to_fids.get(name, [])})
        if len(fids) == 1:
            return clients[fids[0]]["id"]
        if len(fids) > 1:  # same name, different people: pick the one whose visits span this date
            day = when.strftime("%Y-%m-%d")
            fit = [f for f in fids if clients[f]["first_appt"] and clients[f]["first_appt"] <= day <= (clients[f]["last_appt"] or day)]
            guessed[name] += 1
            return clients[(fit or fids)[0]]["id"]
        unmatched[name] += 1
        if name not in extra_clients:
            extra_clients[name] = {"id": uid("client-name", name), "first": name.title() or "Walk-in"}
        return extra_clients[name]["id"]

    rows = []
    for _, r in appts.iterrows():
        start = parse_dt(r["Scheduled date"])
        slot = clean(r["Appt. slot"]) or ""
        m = re.match(r"(\d\d:\d\d:\d\d)-(\d\d:\d\d:\d\d)", slot)
        if m:
            s = datetime.strptime(start.strftime("%Y-%m-%d ") + m.group(1), "%Y-%m-%d %H:%M:%S")
            e = datetime.strptime(start.strftime("%Y-%m-%d ") + m.group(2), "%Y-%m-%d %H:%M:%S")
            if e <= s:
                e += timedelta(days=1)
        else:
            s, e = start, start + timedelta(hours=1)
        status, labels = STATUS.get(clean(r["Status"]), ("checked_out", []))
        cat = clean(r["Category"]) or ""
        rows.append({
            "ref": clean(r["Appt. ref."]), "client": client_for(norm_name(r["Client"]), s), "therapist": therapist_name(r["Team member"]),
            "start": s, "end": e, "status": status, "labels": labels, "category": cat, "service": clean(r["Service"]),
            "kind": "fee" if cat == "Service charges" else "service", "price": float(clean(r["Net sales"]) or 0),
            "fees": float(clean(r["Fees charged"]) or 0), "created": parse_dt(r["Created date"]), "created_by": clean(r["Created by"]),
            "cancelled_at": parse_dt(r["Cancelled date"]), "cancel_reason": clean(r["Cancellation reason"]),
        })

    # one LOTUS booking per client visit: same client, same day, overlapping or back-to-back times,
    # and live and cancelled lines kept apart (a couple booking becomes one booking with two therapists)
    rows.sort(key=lambda x: (x["client"], x["status"] == "cancelled", x["start"]))
    bookings, items = [], []
    cur = None
    for x in rows:
        gap = timedelta(minutes=5)
        same = cur and cur["client"] == x["client"] and cur["cancelled"] == (x["status"] == "cancelled") \
            and x["start"] <= cur["end"] + gap and x["start"].date() == cur["start"].date()
        if not same:
            cur = {"id": uid("booking", x["ref"]), "ref": x["ref"], "client": x["client"], "start": x["start"], "end": x["end"],
                   "cancelled": x["status"] == "cancelled", "statuses": [], "labels": set(), "fees": 0.0,
                   "created": x["created"], "created_by": x["created_by"], "cancelled_at": x["cancelled_at"],
                   "cancel_reason": x["cancel_reason"], "therapists": set()}
            bookings.append(cur)
        cur["end"] = max(cur["end"], x["end"])
        cur["statuses"].append(x["status"])
        cur["labels"].update(x["labels"])
        cur["fees"] += x["fees"]
        if x["kind"] == "service":
            cur["therapists"].add(x["therapist"])
        items.append({**x, "booking": cur["id"], "id": uid("item", x["ref"])})
    for b in bookings:
        b["status"] = min(b["statuses"], key=STATUS_RANK.index)
        b["couple"] = len(b["therapists"]) > 1

    # ---------- staff who are not in LOTUS yet (former therapists) ----------
    therapists = sorted({x["therapist"] for x in rows})
    former = [t for t in therapists if t not in CURRENT_THERAPISTS]

    # ---------- SQL ----------
    files = []

    def write(name, sql):
        path = os.path.join(out, name)
        with open(path, "w") as fh:
            fh.write(sql)
        files.append(name)

    head = ["-- Former team members, kept inactive so their past bookings stay linked.",
            "insert into staff (full_name, display_name, role, active) select v.n, v.n, 'therapist', false from (values "
            + ",".join(f"({q(t)})" for t in former) + ") v(n) where not exists (select 1 from staff s where s.display_name = v.n);"]
    write("import_00_staff.sql", "\n".join(head) + "\n")

    all_clients = [c for f, c in clients.items() if f not in merge_into]
    crow = [f"({q(c['id'])},{q(c['first'])},{q(c['last'])},{q(c['gender'])},{q(c['birthday'][0])},{q(c['birthday'][1])},{q(c['email'])},{q(c['consent'])},"
            f"{q(c['source'])},{q(c['notes'])},{q(c['fid'])},{q((c['added'] or '2020-01-01') + 'T12:00:00+04:00')},{arr(c['tags'])},"
            f"{q(c['blocked'])},{q(c['block_reason'])},{c['points']})" for c in all_clients]
    crow += [f"({q(c['id'])},{q(c['first'])},null,null,null,null,null,false,null,'Added from Fresha appointments (no client card)',null,now(),'{{}}',false,null,0)"
             for c in extra_clients.values()]
    phones, addrs = [], []
    for c in all_clients:
        for p, kind in c["phones"]:
            phones.append((uid("phone", c["fid"], p), c["id"], p, kind))
        if c["address"]:
            addrs.append(f"({q(uid('address', c['fid']))},{q(c['id'])},'Home',{q(c['address'])},{q(c['area'])},true)")
    # phones of merged clients move to the kept client
    for f, k in merge_into.items():
        kept = clients[final(k)]
        have = {p for p, _ in kept["phones"]}
        for p, kind in clients[f]["phones"]:
            if p not in have:
                phones.append((uid("phone", kept["fid"], p), kept["id"], p, "sms_work" if kind == "whatsapp" else kind))
                have.add(p)

    def chunks(seq, n=CHUNK):
        for i in range(0, len(seq), n):
            yield seq[i:i + n]

    for i, part in enumerate(chunks(crow), 1):
        write(f"import_01_clients_{i:02d}.sql",
              "insert into clients (id, first_name, last_name, gender, birthday, birthday_md, email, marketing_consent, source, team_notes, "
              "fresha_client_id, created_at, tags, blocked, block_reason, loyalty_points) values\n" + ",\n".join(part)
              + "\non conflict (id) do nothing;\n")
    prow = [f"({q(a)},{q(b)},{q(c)},{q(d)})" for a, b, c, d in phones]
    for i, part in enumerate(chunks(prow), 1):
        write(f"import_02_phones_{i:02d}.sql", "insert into client_phones (id, client_id, number, kind) values\n" + ",\n".join(part)
              + "\non conflict do nothing;\n")
    if addrs:
        write("import_03_addresses.sql", "insert into client_addresses (id, client_id, label, address_text, area, is_default) values\n"
              + ",\n".join(addrs) + "\non conflict (id) do nothing;\n")

    brow = [f"({q(b['id'])},{q('F-' + b['ref'])},{q(b['client'])},{q(b['status'])},{arr(sorted(b['labels']))},{q(b['couple'])},"
            f"{q(dubai(b['created']) if b['created'] else None)},{q(b['created_by'])},{q(dubai(b['cancelled_at']) if b['cancelled_at'] else None)},"
            f"{q(b['cancel_reason'])},{round(b['fees'], 2)},{q(b['ref'])},'fresha')" for b in bookings]
    for i, part in enumerate(chunks(brow), 1):
        write(f"import_04_bookings_{i:02d}.sql",
              "insert into bookings (id, reference, client_id, status, labels, is_couple, created_at, created_by_name, cancelled_at, "
              "cancellation_reason, fees_charged_aed, fresha_ref, source) values\n" + ",\n".join(part).replace(",null,", ",null,")
              + "\non conflict (id) do nothing;\n")
    irow = [f"({q(x['id'])},{q(x['booking'])},{q(x['therapist'])},{q(dubai(x['start']))},{q(dubai(x['end']))},{q(x['service'])},"
            f"{q(x['category'])},{q(x['kind'])},{round(x['price'], 2)},{q(x['ref'])})" for x in items]
    for i, part in enumerate(chunks(irow), 1):
        write(f"import_05_items_{i:02d}.sql",
              "insert into booking_items (id, booking_id, therapist_id, starts_at, ends_at, service_name, category, kind, price_aed, fresha_ref)\n"
              "select v.id::uuid, v.booking_id::uuid, s.id, v.starts_at::timestamptz, v.ends_at::timestamptz, v.service_name, v.category, v.kind, v.price, v.fresha_ref\n"
              "from (values\n" + ",\n".join(part) + "\n) v(id, booking_id, therapist, starts_at, ends_at, service_name, category, kind, price, fresha_ref)\n"
              "left join staff s on s.display_name = v.therapist and s.role = 'therapist'\non conflict (id) do nothing;\n")

    # ---------- open gift cards and packages (run again at switch-over with a fresh export) ----------
    export_day = None
    m = re.search(r"(\d{4}-\d{2}-\d{2})", os.path.basename(glob.glob(os.path.join(src, "*packages-list*"))[0]))
    export_day = datetime.strptime(m.group(1), "%Y-%m-%d") if m else datetime.now()

    def client_by_name(name):
        fids = sorted({final(f) for f in name_to_fids.get(norm_name(name), [])})
        return clients[fids[0]]["id"] if fids else None

    gift = read(src, "*gift-card-list*")
    grow = []
    for _, r in gift[gift["Status"] == "Active"].iterrows():
        bal = float(clean(r["Closing balance"]) or 0)
        if bal <= 0:
            continue
        grow.append(f"({q(uid('gift', clean(r['Code'])))},{q(clean(r['Code']).upper())},{float(clean(r['Issued value']) or 0)},{bal},"
                    f"{q((clean(r['Issue date']) or '')[:10] or None)},{q((clean(r['Expiry date']) or '')[:10] or None)},"
                    f"{q(client_by_name(r['Purchased by']))},'fresha','active')")
    if grow:
        write("import_06_gift_cards.sql",
              "insert into gift_cards (id, code, issued_value_aed, balance_aed, issued_on, expires_on, purchaser_client_id, source, status) values\n"
              + ",\n".join(grow) + "\non conflict (code) do update set balance_aed = excluded.balance_aed, expires_on = excluded.expires_on;\n")

    KEYWORDS = ["Balinese", "Foot", "Reflexology", "Deep Tissue", "Sport", "Lymphatic", "Madero", "Muscle Relief", "Prenatal", "Postnatal",
                "Aromatherapy", "Hot Stone", "Cupping", "Warm Oil"]
    pk = read(src, "*packages-list*")
    prow = []
    pitems = []
    unmatched_pk = []
    for _, r in pk[pk["Status"].isin(["Active", "Paused"])].iterrows():
        name = clean(r["Name"]) or "Fresha package"
        cid = client_by_name(r["Client"])
        if not cid:
            unmatched_pk.append(name)
            continue
        total = int(float(clean(r["# Benefits included"]) or 0))
        used = int(float(clean(r["# Benefits redeemed"]) or 0))  # reserved sessions are used at checkout in LOTUS
        value = float(clean(r["Sale value"]) or 0)
        expires = (export_day + timedelta(days=int(float(clean(r["Days to expiry"]) or 0)))).strftime("%Y-%m-%d")
        sold = (clean(r["Sale date"]) or "")[:10] or None
        pid = uid("package", name, r["Client"], sold)
        status = "paused" if r["Status"] == "Paused" else "active"
        prow.append(f"({q(pid)},{q(cid)},{q(name)},{value},{q(sold)},{q(expires)},{q(status)},{q('Imported from Fresha')},{q(pid)})")
        kind = "surcharge" if "surcharge" in name.lower() else "service"
        words = [k for k in KEYWORDS if k.lower() in name.lower()]
        dur = re.search(r"(\d{2,3})\s*min", name, re.I)
        per = round(value / total, 2) if total else 0
        svc_sql = "'{}'::uuid[]" if kind == "surcharge" or not words else (
            "array(select id from services where category in ('massage', 'prenatal') and (" + " or ".join(f"name ilike {q('%' + w + '%')}" for w in words) + ")"
            + (f" and duration_min = {int(dur.group(1))}" if dur else "") + ")")
        pitems.append(f"select {q(uid('pkgitem', pid))}::uuid, {q(pid)}::uuid, {q(name)}, {q(kind)}, ids, {total}, {used}, "
                      f"coalesce((select max(price_aed) from services where id = any(ids)), {50 if kind == 'surcharge' else per}), {per} "
                      f"from (select {svc_sql} as ids) x")
    if prow:
        write("import_07_packages.sql",
              "insert into client_packages (id, client_id, name, price_aed, starts_on, expires_on, status, notes, fresha_ref) values\n"
              + ",\n".join(prow) + "\non conflict (id) do nothing;\n"
              "insert into client_package_items (id, client_package_id, label, kind, service_ids, sessions_total, sessions_used, list_value_aed, paid_per_session_aed)\n"
              + "\nunion all\n".join(pitems) + "\non conflict (id) do nothing;\n")

    net = sum(x["price"] for x in items)
    summary = [
        f"Clients in Fresha: {len(clients)}",
        f"Possible duplicate groups: {len(dup_groups)} ({sum(len(g) for g in dup_groups)} client cards)",
        f"Merges applied: {len(merge_into)}",
        f"Clients imported: {len(all_clients) + len(extra_clients)} (of which {len(extra_clients)} only exist in appointments)",
        f"Phone numbers: {len(phones)}, addresses: {len(addrs)}",
        f"Appointment lines: {len(items)}, grouped into {len(bookings)} bookings, couples: {sum(b['couple'] for b in bookings)}",
        f"Net sales on appointment lines: AED {net:,.2f}",
        f"Former team members added as inactive: {', '.join(former)}",
        "Appointment names matching more than one client card (picked by visit dates): "
        + f"{sum(guessed.values())} lines, {len(guessed)} names",
        f"Appointment names with no client card: {sum(unmatched.values())} lines, {len(unmatched)} names",
        f"Open gift cards: {len(grow)}; open packages: {len(prow)}" + (f" (not matched to a client: {', '.join(unmatched_pk)})" if unmatched_pk else ""),
        "",
        "SQL files, run in this order:",
        *files,
    ]
    with open(os.path.join(out, "summary.txt"), "w") as fh:
        fh.write("\n".join(summary) + "\n")
    print("\n".join(summary))


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
