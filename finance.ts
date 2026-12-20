export type Row = Record<string, any>;
export const sum = (rows: Row[], key: string) =>
  rows.reduce((t, r) => t + BigInt(r[key]), 0n);
export const date = (d: Date) => d.toISOString().slice(0, 10);
export function allocate(data: Row, today: string) {
  const b: Row[] = data.b || [],
    p: Row[] = data.p || [],
    s: Row[] = data.s || [],
    l: Row[] = data.l || [];
  for (const x of l) {
    const dues = s.filter((r) => r.loan === x.id),
      payments = p.filter((r) => r.loan === x.id);
    const name = b.find((r) => r.id === x.borrower)?.name;
    let index = 0;
    for (const r of dues)
      Object.assign(r, {
        name,
        left: BigInt(r.principal) + BigInt(r.interest),
        fee: BigInt(r.interest),
      });
    for (const y of payments) {
      let cash = BigInt(y.amount),
        earned = 0n;
      while (cash > 0n) {
        const r = dues[index],
          take = cash < r.left ? cash : r.left,
          fee = take < r.fee ? take : r.fee;
        r.left -= take;
        r.fee -= fee;
        cash -= take;
        earned += fee;
        if (!r.left) index++;
      }
      Object.assign(y, {
        earned,
        name,
        borrower: x.borrower,
        principal: BigInt(y.amount) - earned,
      });
    }
    const left = sum(dues, "left");
    Object.assign(x, {
      name,
      left,
      dues,
      payments,
      interest: sum(dues, "interest"),
      paid: sum(payments, "amount"),
      outstanding: BigInt(x.amount) - sum(payments, "principal"),
      status: !left
        ? "Completed"
        : dues.some((r) => r.left && r.due < today)
          ? "Overdue"
          : "Active",
    });
  }
  return { b, l, p, s, c: data.cfg };
}
