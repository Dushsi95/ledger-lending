import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const db = new PGlite();
const id = crypto.randomUUID(),
  loan = crypto.randomUUID(),
  borrower = crypto.randomUUID();
await db.exec(`create role anon;create role authenticated;create schema auth;
create table auth.users(id uuid primary key,encrypted_password text);
create function auth.uid() returns uuid language sql as $$ select '${id}'::uuid $$;
insert into auth.users values('${id}',null);`);
await db.exec(readFileSync("001.sql", "utf8"));
const rpc = async (op, d = {}) =>
  (await db.query("select ledger($1,$2) as result", [op, JSON.stringify(d)]))
    .rows[0].result;
await assert.rejects(rpc("read"), /password change/);
await db.exec(
  `insert into profiles(id) values('${id}');set role authenticated`,
);
await assert.rejects(rpc("read"), /password change/);
await assert.rejects(db.query("select * from loans"));
await db.exec(
  "reset role;update auth.users set encrypted_password=gen_random_uuid()::text;set role authenticated",
);
await rpc("borrower", { id: borrower, name: "Test" });
const terms = {
  id: loan,
  borrower,
  amount: "100.01",
  issued: "2024-01-31",
  rate: 12,
  periods: 3,
  frequency: "Monthly",
  basis: "Reducing",
};
await rpc("loan", terms);
const { s } = await rpc("read");
assert.deepEqual(
  s.map((x) => x.interest),
  [100, 67, 33],
);
assert.equal(s[0].due, "2024-02-29");
assert.equal(
  s.reduce((a, x) => a + x.principal, 0),
  10001,
);
let pay = {
  id: crypto.randomUUID(),
  loan,
  amount: "1",
  paid: "2024-02-01",
  method: "Cash",
};
await rpc("payment", pay);
await assert.rejects(rpc("payment", pay), /duplicate/);
pay.id = crypto.randomUUID();
await assert.rejects(rpc("payment", { ...pay, amount: "101.02" }), /exceeds/);
await rpc("payment", { ...pay, amount: "101.01" });
await rpc("loan", { ...terms, id: crypto.randomUUID(), basis: "Flat" });
assert.equal(
  (await rpc("read")).s.reduce((t, x) => t + x.interest, 0),
  500,
);
const { allocate, sum } = await import("./finance.ts");
const ledger = allocate(await rpc("read"), "2024-06-01");
assert.equal(sum(ledger.p, "earned"), 200n);
assert.equal(sum(ledger.l, "outstanding"), 10001n);
assert.equal(ledger.l.find((x) => x.id === loan).left, 0n);

console.log("Ledger checks passed");

await db.exec("reset role");
await db.exec(readFileSync("002.sql", "utf8"));
await db.exec("set role authenticated");
await assert.rejects(db.query("select * from capital"));
await rpc("capital", {
  id: crypto.randomUUID(),
  amount: "200",
  posted: "2024-01-01",
  kind: "Capital In",
});
const simple = crypto.randomUUID();
await rpc("loan", {
  id: simple,
  plan: "Simple",
  borrower,
  issued: "2024-02-02",
  lender: "Hiruni",
  amount: "50",
});
const fifo = {
  id: crypto.randomUUID(),
  borrower,
  amount: "110",
  paid: "2024-03-01",
  method: "Cash",
};
await rpc("fifo", fifo);
await assert.rejects(rpc("fifo", fifo), /duplicate/);
await assert.rejects(
  rpc("fifo", { ...fifo, id: crypto.randomUUID(), amount: "50" }),
  /exceeds/,
);
const snap = await rpc("read");
assert.equal(snap.capital[0].amount, 20000);
assert.deepEqual(
  snap.p.slice(-2).map((x) => x.amount),
  [10301, 699],
);
await assert.rejects(rpc("void", { id: simple }), /Reverse/);
await rpc("reverse", { id: snap.p.at(-1).id });
await rpc("void", { id: simple });
assert.equal((await rpc("read")).l.length, 2);
await db.close();
console.log("Upgrade passed");
