import { useState as state, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "@supabase/supabase-js";
import {
  LayoutDashboard,
  Users,
  Wallet,
  ArrowDownLeft,
  ChartColumn,
  Settings,
  Layers,
  LogOut,
  Plus,
  Printer,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { allocate, sum, date, type Row } from "./finance";
import "./style.css";
const env = import.meta.env,
  email = env.VITE_ADMIN_EMAIL;
const db =
  env.VITE_SUPABASE_URL && env.VITE_SUPABASE_KEY && email
    ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_KEY)
    : null;
const tabs = [
  "Dashboard",
  "Borrowers",
  "Loans",
  "Payments",
  "Reports",
  "Settings",
];
const uid = () => crypto.randomUUID();
const short = (id: string) => id.slice(0, 8);
function table(head: string, rows: ReactNode[][]) {
  return (
    <div className="overflow-auto">
      <table>
        <thead>
          <tr>
            {head.split("|").map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="text-center py-8">No records to show</p>}
    </div>
  );
}
function field(
  label: string,
  name: string,
  value: any = "",
  type = "text",
  options?: any[],
  optional = false,
) {
  return (
    <label>
      {label}
      {options ? (
        <select name={name} defaultValue={value} required>
          {options.map((o) => (
            <option key={o.id ?? o} value={o.id ?? o}>
              {o.name ?? o}
            </option>
          ))}
        </select>
      ) : (
        <input
          name={name}
          type={type}
          defaultValue={value}
          required={!optional}
          minLength={type === "password" && name === "newPass" ? 12 : undefined}
          min={
            type === "number"
              ? name === "rate"
                ? 0
                : name === "amount"
                  ? 0.01
                  : 1
              : undefined
          }
          step={name === "amount" ? ".01" : name === "rate" ? ".001" : 1}
        />
      )}
    </label>
  );
}
function App() {
  const [session, S] = state("Loading"),
    [raw, R] = state<Row | null>(null),
    [busy, B] = state(false),
    [msg, M] = state(""),
    [tab, T] = state(0),
    [modal, A] = state(""),
    [item, I] = state<Row>({}),
    [q, Q] = state(""),
    [filter, F] = state("All"),
    [person, H] = state(""),
    [loan, L] = state(""),
    [report, G] = state("Daily"),
    [from, D] = state(""),
    [to, E] = state("");
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    B(true);
    M("");
    try {
      await fn();
    } catch (e: any) {
      M(e.message || "Unable to connect");
    } finally {
      B(false);
    }
  }
  async function rpc(op: string, d: Row = {}) {
    const { data, error } = await db!.rpc("ledger", { op, d });
    if (error) throw error;
    return data;
  }
  async function load() {
    const { data, error } = await db!.from("profiles").select("ready").single();
    if (error)
      throw Error(
        "Admin profile unavailable. Check your connection and account setup.",
      );
    if (!data.ready) {
      S("Change password");
      return;
    }
    R(await rpc("read"));
    S("Ready");
  }
  useEffect(() => {
    if (!db) return;
    const sub = db.auth.onAuthStateChange((event, s) => {
      if (!s) {
        S("Sign in");
        R(null);
        A("");
        T(0);
        H("");
        L("");
        I({});
        M("");
      } else if (
        event === "INITIAL_SESSION" && session === "Loading" ||
        (event === "SIGNED_IN" && session === "Sign in")
      )
        setTimeout(() => run(load), 0);
    });
    return () => sub.data.subscription.unsubscribe();
  }, [session]);
  const logout = (
    <button
      onClick={() =>
        run(async () => {
          const { error } = await db!.auth.signOut();
          if (error) throw error;
          location.reload();
        })
      }
    >
      <LogOut />
      Sign out
    </button>
  );
  const brand = (
    <h2 className="flex items-center gap-3">
      <Layers />
      Ledger
    </h2>
  );
  const password = (
    <>
      {field("New password · 12+ characters", "newPass", "", "password")}
      {field("Repeat password", "repeat", "", "password")}
    </>
  );
  async function change(d: Row) {
    if (d.newPass !== d.repeat) throw Error("Passwords must match");
    const { error } = await db!.auth.updateUser({ password: d.newPass });
    if (error) throw error;
    await load();
  }
  if (!db || !raw || session !== "Ready")
    return (
      <div className="gate">
        <section>
          {brand}
          {!db ? (
            <p>Configure Supabase using the setup guide.</p>
          ) : session === "Loading" ? (
            <>
              {msg ? (
                <>
                  <button onClick={() => run(load)}>Retry</button>
                  {logout}
                </>
              ) : (
                <p>Opening workspace…</p>
              )}
            </>
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = Object.fromEntries(new FormData(e.currentTarget));
                  run(async () => {
                    if (session === "Sign in") {
                      if (d.user !== "admin")
                        throw Error("Invalid credentials");
                      const { error } = await db.auth.signInWithPassword({
                        email,
                        password: String(d.pass),
                      });
                      if (error) throw error;
                      await load();
                    } else await change(d);
                  });
                }}
              >
                {session === "Sign in" ? (
                  <>
                    {field("Username", "user", "admin")}
                    {field("Password", "pass", "", "password")}
                  </>
                ) : (
                  password
                )}
                <button disabled={busy}>{session}</button>
              </form>
              {session !== "Sign in" && logout}
            </>
          )}
          <p role="alert">{msg}</p>
        </section>
      </div>
    );
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Colombo",
  });
  const { b, l, p, s, c } = allocate(raw, today);
  const money = (n: bigint | number) =>
    c.currency +
    " " +
    (BigInt(n) / 100n).toLocaleString("en-US") +
    "." +
    String(BigInt(n) % 100n).padStart(2, "0");
  const user = b.find((x) => x.id === person),
    detail = l.find((x) => x.id === loan);
  const ls = l.filter(
      (x) => (!person || x.borrower === person) && (!loan || x.id === loan),
    ),
    ps = p.filter(
      (x) => (!person || x.borrower === person) && (!loan || x.loan === loan),
    );
  const active = ls.filter((x) => x.left),
    late = s.filter((x) => x.left && x.due < today);
  const matches = (x: Row) =>
    [x.name, x.phone, x.id, x.reference, x.loan]
      .join(" ")
      .toLowerCase()
      .includes(q.toLowerCase());
  function open(name: string, row: Row = { id: uid() }) {
    A(name);
    I(row);
    M("");
  }
  function go(i: number) {
    T(i);
    Q("");
    F("All");
    H("");
    L("");
    M("");
  }
  const action = (title: string, fn: () => void) => (
    <button onClick={fn}>{title}</button>
  );
  const add = (op: string) => (
    <button onClick={() => open(op)}>
      <Plus />
      {op === "payment" ? "Record payment" : "New " + op}
    </button>
  );
  const link = (x: Row) => (
    <button
      className="link"
      onClick={() => {
        go(2);
        L(x.loan || x.id);
      }}
    >
      {short(x.loan || x.id)}
    </button>
  );
  const loans = (rows: Row[]) =>
    table(
      "Loan|Borrower|Issued|Principal|Interest|Paid|Balance|Status",
      rows.map((x) => [
        link(x),
        x.name,
        x.issued,
        money(x.amount),
        money(x.interest),
        money(x.paid),
        money(x.left),
        <span className={x.status}>{x.status}</span>,
      ]),
    );
  const dues = (rows: Row[]) =>
    table(
      "Due|Loan|Borrower|Principal|Interest|Remaining|Status",
      rows.map((x) => [
        x.due,
        link(x),
        x.name,
        money(x.principal),
        money(x.interest),
        money(x.left),
        !x.left ? "Paid" : x.due < today ? "Overdue" : "Upcoming",
      ]),
    );
  const payments = (rows: Row[]) =>
    table(
      "Date|Loan|Borrower|Amount|Interest|Method|Reference|Receipt",
      [...rows]
        .reverse()
        .map((x) => [
          x.paid,
          link(x),
          x.name,
          money(x.amount),
          money(x.earned),
          x.method,
          x.reference,
          action("Receipt", () => open("receipt", x)),
        ]),
    );
  const cards = (values: Row) => (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
      {Object.entries(values).map(([k, v]) => (
        <article key={k}>
          {k}
          <strong>{v}</strong>
        </article>
      ))}
    </div>
  );
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(today);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + i - 5);
    return {
      month: date(d).slice(0, 7),
      Collected:
        Number(
          sum(
            p.filter((x) => x.paid.startsWith(date(d).slice(0, 7))),
            "amount",
          ),
        ) / 100,
    };
  });
  const options = (values: string[], v: string, set: (x: string) => void) => (
    <select value={v} onChange={(e) => set(e.target.value)}>
      {values.map((x) => (
        <option key={x}>{x}</option>
      ))}
    </select>
  );
  const inRange = (v: string) => (!from || v >= from) && (!to || v <= to);
  const groups = new Map<string, Row[]>();
  for (const x of ps.filter((x) => inRange(x.paid))) {
    const d = new Date(x.paid);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    const key =
      report === "Weekly"
        ? date(d)
        : report === "Monthly"
          ? x.paid.slice(0, 7)
          : x.paid;
    groups.set(key, [...(groups.get(key) || []), x]);
  }
  const reports = () => (
    <section>
      <h2>
        {report} · {user?.name || "All borrowers"}
      </h2>
      <p>
        {from || "Beginning"} — {to || today} ·{" "}
        {["Loans", "Outstanding", "Completed"].includes(report)
          ? "Issue dates, current balances"
          : report === "Overdue"
            ? "Due dates"
            : "Payment dates"}
      </p>
      {report === "Overdue" ? (
        dues(
          late.filter((r) => ls.some((x) => x.id === r.loan) && inRange(r.due)),
        )
      ) : ["Loans", "Outstanding", "Completed"].includes(report) ? (
        loans(
          ls.filter(
            (x) =>
              inRange(x.issued) &&
              (report === "Loans" ||
                (report === "Completed" ? !x.left : x.left)),
          ),
        )
      ) : report === "Statement" ? (
        <>
          {loans(ls)}
          {payments(ps.filter((x) => inRange(x.paid)))}
        </>
      ) : (
        table(
          "Period start|Payments|Principal|Interest income|Collected",
          [...groups]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => [
              k,
              v.length,
              money(sum(v, "principal")),
              money(sum(v, "earned")),
              money(sum(v, "amount")),
            ]),
        )
      )}
    </section>
  );
  function csv() {
    const text = Array.from(document.querySelectorAll("main tr"), (r) =>
      Array.from(
        r.children,
        (x) =>
          '"' +
          (x.textContent || "")
            .replace(/^\s*[=+@-]/, "'$&")
            .replaceAll('"', '""') +
          '"',
      ).join(","),
    ).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff", text]));
    a.download = report + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const notes = field("Notes", "notes", item.notes, "text", undefined, true);
  const rate = (
    <>
      {field("Annual rate (%)", "rate", c.rate, "number")}
      {field("Interest method", "basis", c.basis, "text", ["Flat", "Reducing"])}
    </>
  );
  const printBtn = (
    <button type="button" onClick={() => window.print()}>
      <Printer />
      Print / PDF
    </button>
  );
  return (
    <>
      <aside>
        {brand}
        <nav>
          {tabs.map((t, i) => {
            const Icon = [
              LayoutDashboard,
              Users,
              Wallet,
              ArrowDownLeft,
              ChartColumn,
              Settings,
            ][i];
            return (
              <button
                key={t}
                className={tab === i ? "selected" : ""}
                onClick={() => go(i)}
              >
                <Icon />
                {t}
              </button>
            );
          })}
        </nav>
        {logout}
      </aside>
      <main>
        <header>
          <div>
            <p>{today} &nbsp; / &nbsp; ADMIN</p>
            <h1>{tabs[tab]}</h1>
          </div>
          {tab < 4 && add(["payment", "borrower", "loan", "payment"][tab])}
        </header>
        {!modal && msg && <p role="status">{msg}</p>}
        {tab === 0 && (
          <>
            {cards({
              "Principal lent": money(sum(l, "amount")),
              "Payments collected": money(sum(p, "amount")),
              "Outstanding principal": money(sum(l, "outstanding")),
              "Interest earned": money(sum(p, "earned")),
            })}
            <div className="grid lg:grid-cols-3 gap-5">
              <section className="lg:col-span-2 min-w-0">
                <h2>Monthly collections · {c.currency}</h2>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={months}>
                    <CartesianGrid vertical={false} stroke="#edf0f4" />
                    <XAxis
                      dataKey="month"
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                    />
                    <Tooltip />
                    <Bar
                      dataKey="Collected"
                      fill="#0d9488"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </section>
              <section>
                <h2>Portfolio</h2>
                {Object.entries({
                  "Active borrowers": new Set(active.map((x) => x.borrower))
                    .size,
                  "Active loans": active.length,
                  "Completed loans": l.length - active.length,
                  "Overdue installments": late.length,
                }).map(([k, v]) => (
                  <div
                    className="flex justify-between py-3 border-b border-slate-100"
                    key={k}
                  >
                    {k}
                    <b>{v}</b>
                  </div>
                ))}
              </section>
            </div>
            <section>
              <h2>Overdue · {money(sum(late, "left"))}</h2>
              {dues(late)}
            </section>
            <section>
              <h2>Upcoming collections · {c.days} days</h2>
              {dues(
                s.filter(
                  (x) =>
                    x.left &&
                    x.due >= today &&
                    x.due <=
                      date(new Date(Date.parse(today) + c.days * 86400000)),
                ),
              )}
            </section>
          </>
        )}
        {tab > 0 && tab < 4 && !user && !detail && (
          <section>
            <header>
              <input
                type="search"
                placeholder="Search records"
                value={q}
                onChange={(e) => Q(e.target.value)}
              />
              {options(
                tab === 1
                  ? ["All", "Current", "Archived"]
                  : tab === 2
                    ? ["All", "Active", "Overdue", "Completed"]
                    : ["All", "Cash", "Transfer", "Card", "Other"],
                filter,
                F,
              )}
            </header>
            {tab === 1
              ? table(
                  "Borrower|Phone|Address|Status|Balance",
                  b
                    .filter(
                      (x) =>
                        matches(x) &&
                        (filter === "All" ||
                          x.archived === (filter === "Archived")),
                    )
                    .map((x) => [
                      action(x.name, () => H(x.id)),
                      x.phone,
                      x.address,
                      x.archived ? "Archived" : "Current",
                      money(
                        sum(
                          l.filter((y) => y.borrower === x.id),
                          "left",
                        ),
                      ),
                    ]),
                )
              : tab === 2
                ? loans(
                    l.filter(
                      (x) =>
                        matches(x) && (filter === "All" || filter === x.status),
                    ),
                  )
                : payments(
                    p.filter(
                      (x) =>
                        matches(x) && (filter === "All" || filter === x.method),
                    ),
                  )}
          </section>
        )}
        {tab < 4 && (user || detail) && (
          <>
            <section>
              <header>
                {action("Back", () => go(tab))}
                <h2>{user?.name || detail?.name}</h2>
                {user ? (
                  <>
                    {action("Edit", () => open("borrower", user))}
                    {action(user.archived ? "Restore" : "Archive", () => {
                      if (confirm("Change borrower status?"))
                        run(async () => {
                          await rpc("archive", {
                            id: person,
                            archived: !user.archived,
                          });
                          await load();
                        });
                    })}
                  </>
                ) : (
                  <>
                    {action("Edit notes", () => open("edit", detail))}
                    {!!detail?.left && add("payment")}
                  </>
                )}
              </header>
              <p>
                {user
                  ? [user.phone, user.address, user.notes].join(" · ")
                  : [
                      detail?.id,
                      detail?.issued,
                      detail?.rate + "% annual",
                      detail?.basis,
                      detail?.periods + " " + detail?.frequency,
                      detail?.notes,
                    ].join(" · ")}
              </p>
            </section>
            {cards({
              Borrowed: money(sum(ls, "amount")),
              Interest: money(sum(ls, "interest")),
              Paid: money(sum(ls, "paid")),
              Balance: money(sum(ls, "left")),
            })}
            <section>
              <h2>
                {active.length} active · {ls.length - active.length} completed
              </h2>
              {loans(ls)}
            </section>
            <section>
              <h2>Schedule</h2>
              {dues(s.filter((r) => ls.some((x) => x.id === r.loan)))}
            </section>
            <section>
              <h2>Payments</h2>
              {payments(ps)}
            </section>
          </>
        )}
        {tab === 4 && (
          <>
            <header>
              {options(
                [
                  "Daily",
                  "Weekly",
                  "Monthly",
                  "Statement",
                  "Loans",
                  "Outstanding",
                  "Overdue",
                  "Interest",
                  "Completed",
                ],
                report,
                G,
              )}
              <select value={person} onChange={(e) => H(e.target.value)}>
                <option value="">All borrowers</option>
                {b.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
              <label>
                From
                <input
                  type="date"
                  value={from}
                  onChange={(e) => D(e.target.value)}
                />
              </label>
              <label>
                To
                <input
                  type="date"
                  value={to}
                  onChange={(e) => E(e.target.value)}
                />
              </label>
              {action("CSV", csv)}
              {printBtn}
            </header>
            {reports()}
          </>
        )}
        {tab === 5 && (
          <section>
            <h2>Preferences</h2>
            <p>
              {c.currency} · {c.rate}% {c.basis} · {c.days} day outlook
            </p>
            <header>
              {action("Edit preferences", () => open("settings"))}
              {action("Change password", () => open("password"))}
              {logout}
            </header>
          </section>
        )}
      </main>
      {modal && (
        <div className="overlay">
          <section role="dialog">
            <header>
              <h2 className="capitalize">{modal}</h2>
              {action("Close", () => A(""))}
            </header>
            {modal === "receipt" ? (
              <>
                <p>Payment receipt · {item.id}</p>
                <h1>{money(item.amount)}</h1>
                <p>
                  {item.name} · {item.paid}
                </p>
                <p>Loan {item.loan}</p>
                <p>
                  {item.method} · {item.reference}
                </p>
                <p>
                  Principal {money(item.principal)} · Interest{" "}
                  {money(item.earned)}
                </p>
                {printBtn}
              </>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = Object.fromEntries(new FormData(e.currentTarget));
                  run(async () => {
                    if (modal === "password") await change(d);
                    else {
                      if (
                        ["loan", "payment"].includes(modal) &&
                        !confirm(
                          "Confirm " +
                            modal +
                            " of " +
                            c.currency +
                            " " +
                            d.amount +
                            "? Financial entries are permanent.",
                        )
                      )
                        return;
                      await rpc(modal, { ...d, id: item.id });
                      A("");
                      await load();
                    }
                    A("");
                    M("Saved successfully");
                  });
                }}
              >
                {modal === "password" ? (
                  password
                ) : modal === "settings" ? (
                  <>
                    {field(
                      "Currency · locked after first loan",
                      "currency",
                      c.currency,
                      "text",
                      ["LKR", "USD", "EUR", "GBP", "INR"],
                    )}
                    {rate}
                    {field("Upcoming days", "days", c.days, "number")}
                  </>
                ) : modal === "borrower" ? (
                  <>
                    {field("Name (required)", "name", item.name)}
                    {field("Phone", "phone", item.phone, "tel", undefined, true)}
                    {field(
                      "Address",
                      "address",
                      item.address,
                      "text",
                      undefined,
                      true,
                    )}
                    {notes}
                  </>
                ) : modal === "edit" ? (
                  notes
                ) : modal === "loan" ? (
                  <>
                    {field(
                      "Borrower",
                      "borrower",
                      person,
                      "text",
                      b
                        .filter((x) => !x.archived)
                        .map((x) => ({ ...x, name: x.name + " · " + (x.phone || short(x.id)) })),
                    )}
                    {field("Principal", "amount", "", "number")}
                    {field("Issue date", "issued", today, "date")}
                    {rate}
                    {field("Frequency", "frequency", "Monthly", "text", [
                      "Daily",
                      "Weekly",
                      "Monthly",
                    ])}
                    {field("Installments", "periods", 12, "number")}
                    {notes}
                    <p>
                      Equal principal. Flat uses original principal. Reducing
                      uses each scheduled opening balance.
                    </p>
                  </>
                ) : (
                  <>
                    {field(
                      "Loan · balance",
                      "loan",
                      loan,
                      "text",
                      active.map((x) => ({
                        id: x.id,
                        name:
                          x.name + " · " + short(x.id) + " · " + money(x.left),
                      })),
                    )}
                    {field("Amount", "amount", "", "number")}
                    {field("Date", "paid", today, "date")}
                    {field("Method", "method", "Cash", "text", [
                      "Cash",
                      "Transfer",
                      "Card",
                      "Other",
                    ])}
                    {field(
                      "Reference",
                      "reference",
                      "",
                      "text",
                      undefined,
                      true,
                    )}
                  </>
                )}
                {modal === "payment" && !active.length ? (
                  <p>No open loans. Create a loan first.</p>
                ) : modal === "loan" && !b.some((x) => !x.archived) ? (
                  <p>Add a current borrower first.</p>
                ) : (
                  <button disabled={busy}>Save {modal}</button>
                )}
              </form>
            )}
            <p role="alert">{msg}</p>
          </section>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
