// Every option a permission role can have, grouped like Fresha's permission areas.
// Owners always have everything. Amna can make new roles and tick options per role in Settings > Permission roles.
// "db" marks options the database itself enforces; the others decide what LOTUS shows.
export const AREAS = [
  { key: "calendar", label: "Calendar", groups: [
    ["Appointments", [
      ["calendar.view_all", "Can see the calendar of all team members"],
      ["calendar.create", "Can book appointments"],
      ["calendar.reschedule", "Can reschedule appointments"],
      ["calendar.reassign", "Can move appointments to another team member"],
      ["calendar.cancel", "Can cancel appointments"],
      ["calendar.no_show", "Can mark appointments as a no-show"],
      ["calendar.late_exception", "Can waive the late-cancellation rule (exception)"],
      ["calendar.see_prices", "Can see booking prices"],
      ["calendar.own_commission", "Can see their own commission (never anyone else's)"],
    ]],
    ["Blocked times", [
      ["calendar.block_own", "Can block time in their own calendar"],
      ["calendar.block_all", "Can block time for all team members"],
    ]],
    ["Booking restrictions", [
      ["calendar.book_busy", "Can book a team member when she is busy or resting (overrides the warnings)"],
    ]],
  ] },
  { key: "sales", label: "Sales", groups: [
    ["Checkout", [
      ["sales.checkout", "Can check out sales"],
      ["sales.tips", "Can add a tip during checkout"],
      ["sales.edit_prices", "Can edit prices at checkout"],
      ["sales.discounts", "Can give discounts"],
      ["sales.part_payment", "Can accept a part payment (exception)"],
      ["sales.sell_items", "Can sell gift cards and packages"],
      ["sales.payment_links", "Can send payment links"],
      ["sales.refund", "Can refund a sale (credit note)"],
    ]],
    ["Sales lists and numbers", [
      ["sales.see_totals", "Can see sales totals and revenue (daily sales, totals, insights)", "db"],
      ["sales.view_all", "Can view all sales and payments"],
      ["sales.appointments_list", "Can view the list of appointments"],
      ["sales.packages_sold", "Can view packages sold"],
      ["sales.gift_cards_sold", "Can view gift cards sold"],
      ["sales.export", "Can export sales lists"],
    ]],
  ] },
  { key: "clients", label: "Clients", groups: [
    ["Client profile", [
      ["clients.view", "Can view client profiles"],
      ["clients.contact", "Can see client e-mail and phone numbers"],
      ["clients.edit", "Can add and edit clients"],
      ["clients.tags", "Can add and remove labels"],
      ["clients.notes", "Can create and edit client notes"],
      ["clients.merge", "Can merge duplicate clients"],
    ]],
    ["Clients list", [
      ["clients.download", "Can download client details"],
      ["clients.segments", "Can view client groups (segments)"],
    ]],
    ["Messaging", [
      ["clients.messages", "Can view and send client messages"],
    ]],
  ] },
  { key: "catalog", label: "Catalog", groups: [
    ["Catalog", [
      ["catalog.view", "Can view the service menu and packages"],
      ["catalog.services_edit", "Can create or change services and prices"],
      ["catalog.packages_edit", "Can create or change packages"],
      ["catalog.gift_cards_edit", "Can create or change gift cards"],
    ]],
  ] },
  { key: "team", label: "Team and drivers", groups: [
    ["Drivers and rides", [
      ["team.rides", "Can plan drivers, rides and Ubers"],
      ["team.journey", "Can see the journey of the day"],
      ["team.waiting", "Can see waiting times"],
    ]],
    ["Team", [
      ["team.edit", "Can add and edit team members"],
      ["team.schedule", "Can change working days and days off"],
      ["team.pay", "Can see and change pay, commission and payroll", "db"],
      ["team.allocation", "Can see the fair-turn hint for allocating clients"],
      ["team.permissions", "Can manage permission roles"],
    ]],
  ] },
  { key: "reports", label: "Reports", groups: [
    ["Reports", [
      ["reports.access", "Can open reports"],
      ["reports.team", "Can see every team member's numbers"],
      ["reports.vat", "Can see VAT and liabilities"],
    ]],
  ] },
  { key: "workspace", label: "Workspace", groups: [
    ["Settings", [
      ["settings.business", "Can change business details and invoices"],
      ["settings.rules", "Can change booking rules, areas and online booking"],
      ["settings.holidays", "Can enter public holidays"],
      ["settings.history", "Can see the history of every change"],
      ["settings.feedback", "Can add feedback and requests"],
    ]],
  ] },
];

export const ALL_PERMS = AREAS.flatMap((a) => a.groups.flatMap(([, list]) => list.map(([k]) => k)));
