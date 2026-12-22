# Ledger Lending

Single-admin React ledger for a small portfolio. Use Node 24. Run npm ci, npm test, npm run dev and npm run build. Tests execute the migration on PGlite with a simulated auth schema, then check access, payment allocation and rounding.

## Supabase
Use a dedicated project. Disable new signups in Authentication > Sign In / Providers, disable anonymous access and leave only email/password enabled. Set a minimum password length of 12. Run 001.sql and then 002.sql once each in SQL Editor as postgres. Add one confirmed Auth user with a unique private temporary password. The deployment uses admin@ledger-lending.invalid as a login alias with no inbox. Use the dashboard for account recovery. Bind the user by running this SQL after creation.

```sql
insert into public.profiles(id) select id from auth.users where email='admin@ledger-lending.invalid';
```

Verify exactly one profile. First sign-in as admin requires changing the password. Verify the old credential fails after signing out. Check a non-admin cannot read the ledger. Only the profile owner may read their readiness flag. All ledger access uses the admin-checked RPC. Never publish a database password or service key.

## Hosting
Copy .env.example to .env.local and fill in project URL, publishable key and the Auth alias. These three values are public in the browser build. For a new deployment configure the same names in GitHub Actions repository variables and replace any workflow defaults. Enable GitHub Actions as the Pages source. Push main including .github/workflows/pages.yml. Relative Vite paths and in-memory navigation work below a repository subpath. Set Supabase Site URL to the deployed HTTPS address.

## Accounting
Select currency before lending. Money uses numeric minor units in PostgreSQL and bigint in the client. Rates are nominal annual percentages divided by 365, 52 or 12. Equal principal uses cumulative rounding. Interest rounds per period on original principal or scheduled opening balance. No automatic interest rebates, penalties or rescheduling. Payments apply oldest installment first, interest before principal, in posting order. Dates use Colombo time and cannot precede the last payment. Active counts include overdue loans. Statements show current loan totals with filtered payments. Weeks start Monday. Print to PDF through the browser. CSV is Excel compatible.

Use Reverse to correct a repayment. A loan can be voided once it has no unreversed payments. Reversals and voids retain the underlying records. Use Archive for borrowers with loan history. Check the ledger before retrying a payment after network failure. Refresh to see changes made elsewhere. The app reads a whole portfolio per refresh. Test with expected volumes and arrange encrypted backups and restore tests before live use. Confirm local lending rules, rates and receipt requirements independently.

## Money ledger upgrade
For an existing 001 installation, run only 002.sql once. No initial capital or lender is assumed. Enter historical funding under Money ledger > New capital using the actual funding date. Cash equals capital in minus capital out minus lending plus collections. Negative cash can indicate unrecorded funding. Filters keep running balances from the full ledger. Currency locks after the first loan or capital entry.

Use Edit loan to assign an existing loan. Lender names are reporting labels under the single admin account. Scheduled loans retain their original interest terms. Simple loans have no interest and can omit their due date. Pay by borrower allocates oldest issue date first and records separate payments for each loan. Reversing a row affects only that loan allocation. Principal recovery excludes interest. The low cash threshold defaults to 5,000 and can be changed in Settings.
