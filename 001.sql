begin;
create table profiles(id uuid primary key references auth.users, singleton boolean unique default true check(singleton) not null, ready boolean default false not null);
create function public.password_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.encrypted_password is distinct from old.encrypted_password and length(new.encrypted_password)>0 then
 update public.profiles set ready=true where id=new.id;
 end if;
 return new;
end $$;
create trigger rotated after update of encrypted_password on auth.users for each row execute function public.password_changed();
create table borrowers(id uuid primary key default gen_random_uuid(), name text not null check(trim(name)<>''), phone text,address text,notes text, archived boolean default false not null,created timestamptz default now());
create table loans(id uuid primary key, borrower uuid not null references borrowers, amount numeric(14,0) not null check(amount>=periods), issued date not null, rate numeric(7,3) not null check(rate between 0 and 1000), basis text not null check(basis in ('Flat','Reducing')), frequency text not null check(frequency in ('Daily','Weekly','Monthly')), periods int not null check(periods between 1 and 600), notes text,created timestamptz default now());
create index on loans(borrower);
create table repayment_schedules(loan uuid references loans, due date, principal numeric not null check(principal>0), interest numeric not null check(interest>=0),primary key(loan,due));
create index on repayment_schedules(due);
create table payments(id uuid primary key,loan uuid not null references loans,paid date not null,amount numeric(14,0) not null check(amount>0),method text not null,reference text,created timestamptz default clock_timestamp(),seq bigint generated always as identity unique);
create index on payments(loan,seq);
create table app_settings(id int primary key check(id=1),currency text not null check(currency in ('LKR','USD','EUR','GBP','INR')),rate numeric(7,3) check(rate between 0 and 1000),basis text check(basis in ('Flat','Reducing')),days int check(days between 1 and 365));
insert into app_settings values(1,'LKR',12,'Flat',7);
create table audit(seq bigint generated always as identity primary key,stamp timestamptz default now(),actor uuid,action text,payload jsonb);
do $$ declare t text;
begin
foreach t in array array['profiles','borrowers','loans','repayment_schedules','payments','app_settings','audit'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public, anon, authenticated',t);
end loop;
end $$;
grant select on profiles to authenticated;
create policy own on profiles for select to authenticated using(id=auth.uid());
create function ledger(op text,d jsonb) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 k uuid:=(d->>'id')::uuid;
 l loans;
 p numeric;
 bal numeric;
 denom int;
 i int;
 a numeric;
 dt date;
begin
 if not exists(select from profiles where id=auth.uid() and ready) then raise exception 'Admin password change required'; end if;
 if op='read' then
 return jsonb_build_object('b',(select jsonb_agg(b order by name) from borrowers b),'l',(select jsonb_agg(lx order by created desc) from loans lx),'s',(select jsonb_agg(s order by due) from repayment_schedules s),'p',(select jsonb_agg(x order by seq) from payments x),'cfg',(select to_jsonb(c) from app_settings c));
 end if;
 perform pg_advisory_xact_lock(543721);
 insert into audit(actor,action,payload) values(auth.uid(),op,d);
 if op='borrower' then
 insert into borrowers(id,name,phone,address,notes) values(k,d->>'name',d->>'phone',d->>'address',d->>'notes')
 on conflict(id) do update set name=excluded.name,phone=excluded.phone,address=excluded.address,notes=excluded.notes;
 elsif op='archive' then
 update borrowers set archived=(d->>'archived')::boolean where id=k;
 elsif op='settings' then
 if exists(select from loans) and (d->>'currency')<>(select currency from app_settings) then raise exception 'Currency locked after first loan'; end if;
 update app_settings set currency=d->>'currency',rate=(d->>'rate')::numeric,basis=d->>'basis',days=(d->>'days')::int;
 elsif op='edit' then
 update loans set notes=d->>'notes' where id=k;
 elsif op in ('loan','payment') then
 a:=(d->>'amount')::numeric*100;
 if a<>round(a) or a<=0 or a>99999999999999 then raise exception 'Invalid amount'; end if;
 if op='loan' then
 if not exists(select from borrowers where id=(d->>'borrower')::uuid and not archived) then raise exception 'Select active borrower'; end if;
 insert into loans(id,borrower,amount,issued,rate,basis,frequency,periods,notes) values(k,(d->>'borrower')::uuid,a,(d->>'issued')::date,(d->>'rate')::numeric,d->>'basis',d->>'frequency',(d->>'periods')::int,d->>'notes') returning * into l;
 if l.issued>(now() at time zone 'Asia/Colombo')::date then raise exception 'Future issue date'; end if;
 denom:=case l.frequency when 'Daily' then 365 when 'Weekly' then 52 else 12 end;
 bal:=a;
 for i in 1..l.periods loop
 p:=round(a*i/l.periods)-round(a*(i-1)/l.periods);
 dt:=case denom when 12 then (l.issued+make_interval(months=>i))::date when 52 then l.issued+7*i else l.issued+i end;
 insert into repayment_schedules values(k,dt,p,round((case l.basis when 'Flat' then a else bal end)*l.rate/(100*denom)));
 bal:=bal-p;
 end loop;
 else
 select * into strict l from loans where id=(d->>'loan')::uuid for update;
 dt:=(d->>'paid')::date;
 if dt<coalesce((select max(paid) from payments where loan=l.id),l.issued) or dt>(now() at time zone 'Asia/Colombo')::date then raise exception 'Payment date outside permitted range'; end if;
 if a>(select sum(principal+interest) from repayment_schedules where loan=l.id)-coalesce((select sum(amount) from payments where loan=l.id),0) then raise exception 'Payment exceeds remaining balance'; end if;
 insert into payments(id,loan,paid,amount,method,reference) values(k,l.id,dt,a,d->>'method',d->>'reference');
 end if;
 else raise exception 'Unknown operation';
 end if;
 return to_jsonb(k);
end $$;
revoke all on function ledger(text,jsonb) from public,anon;
grant execute on function ledger(text,jsonb) to authenticated;
commit;
