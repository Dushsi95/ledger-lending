begin;
alter table borrowers add column role text;
alter table loans add column lender text check(lender in ('Dushyantha','Hiruni')), add column simple boolean not null default false, add column voided timestamptz;
alter table payments add column notes text, add column batch uuid, add column voided timestamptz;
alter table app_settings add column threshold numeric(14,0) not null default 500000 check(threshold>=0), add column theme text not null default 'Light' check(theme in ('Light','Dark'));
create table capital(id uuid primary key,amount numeric(14,0) not null check(amount>0),kind text not null check(kind in ('Capital In','Capital Out')),posted date not null,notes text,created timestamptz not null default clock_timestamp());
alter table capital enable row level security;
revoke all on capital from public,anon,authenticated;
create index capital_date on capital(posted);
create index payment_batch on payments(batch);
create unique index payment_requests on audit((payload->>'id')) where action='fifo';
create or replace function ledger(op text,d jsonb) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 remaining numeric; portion numeric; part uuid; k uuid:=(d->>'id')::uuid;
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
 return jsonb_build_object('capital',(select jsonb_agg(z order by created) from capital z),'b',(select jsonb_agg(b order by name) from borrowers b),'l',(select jsonb_agg(lx order by created desc) from loans lx where lx.voided is null),'s',(select jsonb_agg(s order by due) from repayment_schedules s join loans ll on ll.id=s.loan where ll.voided is null),'p',(select jsonb_agg(x order by seq) from payments x where x.voided is null),'cfg',(select to_jsonb(c) from app_settings c));
 end if;
 perform pg_advisory_xact_lock(543721);
 insert into audit(actor,action,payload) values(auth.uid(),op,d);
 if op='remove' then
 if exists(select from loans where borrower=k) then raise exception 'Archive borrowers with loan history'; end if;
 delete from borrowers where id=k;
 elsif op='reverse' then
 update payments set voided=now() where id=k and voided is null;
 if not found then raise exception 'Payment unavailable'; end if;
 elsif op='void' then
 if exists(select from payments where loan=k and voided is null) then raise exception 'Reverse associated payments first'; end if;
 update loans set voided=now() where id=k and voided is null;
 elsif op='borrower' then
 insert into borrowers(id,name,phone,address,notes) values(k,d->>'name',d->>'phone',d->>'address',d->>'notes')
 on conflict(id) do update set name=excluded.name,phone=excluded.phone,address=excluded.address,notes=excluded.notes; update borrowers set role=d->>'role' where id=k;
 elsif op='archive' then
 update borrowers set archived=(d->>'archived')::boolean where id=k;
 elsif op='settings' then
 if (exists(select from loans) or exists(select from capital)) and (d->>'currency')<>(select currency from app_settings) then raise exception 'Currency locked after first loan'; end if;
 update app_settings set theme=coalesce(d->>'theme',theme),threshold=coalesce((d->>'threshold')::numeric*100,threshold),currency=d->>'currency',rate=(d->>'rate')::numeric,basis=d->>'basis',days=(d->>'days')::int;
 elsif op='edit' then
 update loans set lender=case when d?'lender' then nullif(d->>'lender','Unassigned') else lender end,notes=d->>'notes' where id=k;
 elsif op in ('loan','payment','capital','fifo') then
 a:=(d->>'amount')::numeric*100;
 if a<>round(a) or a<=0 or a>99999999999999 then raise exception 'Invalid amount'; end if;
 if op='capital' then
 if (d->>'posted')::date>(now() at time zone 'Asia/Colombo')::date then raise exception 'Future capital date'; end if;
 insert into capital(id,amount,kind,posted,notes) values(k,a,d->>'kind',(d->>'posted')::date,d->>'notes');
 elsif op='fifo' then
 remaining:=a;
 for l in select * from loans where borrower=(d->>'borrower')::uuid and voided is null order by issued,created,id loop
 select sum(principal+interest)-coalesce((select sum(amount) from payments where loan=l.id and voided is null),0) into bal from repayment_schedules where loan=l.id;
 if bal>0 then
 portion:=least(bal,remaining);part:=gen_random_uuid();
 perform public.ledger('payment',d||jsonb_build_object('id',part,'loan',l.id,'amount',portion/100));
 update payments set batch=k where id=part;
 remaining:=remaining-portion;
 end if;
 exit when remaining=0;
 end loop;
 if remaining<>0 then raise exception 'Payment exceeds borrower balance'; end if;
 elsif op='loan' then
 if d->>'plan'='Simple' then d:=d||'{"rate":0,"periods":1,"basis":"Flat","frequency":"Monthly"}'::jsonb; end if;
 if not exists(select from borrowers where id=(d->>'borrower')::uuid and not archived) then raise exception 'Select active borrower'; end if;
 insert into loans(id,borrower,amount,issued,rate,basis,frequency,periods,notes) values(k,(d->>'borrower')::uuid,a,(d->>'issued')::date,(d->>'rate')::numeric,d->>'basis',d->>'frequency',(d->>'periods')::int,d->>'notes') returning * into l;
 if l.issued>(now() at time zone 'Asia/Colombo')::date then raise exception 'Future issue date'; end if;
 update loans set lender=nullif(d->>'lender','Unassigned'),simple=coalesce(d->>'plan'='Simple',false) where id=k;
 if d->>'plan'='Simple' then
 dt:=coalesce(nullif(d->>'due','')::date,date '9999-12-31');
 if dt<l.issued then raise exception 'Due date precedes issue date'; end if;
 insert into repayment_schedules values(k,dt,a,0);
 else
 denom:=case l.frequency when 'Daily' then 365 when 'Weekly' then 52 else 12 end;
 bal:=a;
 for i in 1..l.periods loop
 p:=round(a*i/l.periods)-round(a*(i-1)/l.periods);
 dt:=case denom when 12 then (l.issued+make_interval(months=>i))::date when 52 then l.issued+7*i else l.issued+i end;
 insert into repayment_schedules values(k,dt,p,round((case l.basis when 'Flat' then a else bal end)*l.rate/(100*denom)));
 bal:=bal-p;
 end loop;
 end if;
 else
 select * into strict l from loans where id=(d->>'loan')::uuid and voided is null for update;
 dt:=(d->>'paid')::date;
 if dt<coalesce((select max(paid) from payments where loan=l.id and voided is null),l.issued) or dt>(now() at time zone 'Asia/Colombo')::date then raise exception 'Payment date outside permitted range'; end if;
 if a>(select sum(principal+interest) from repayment_schedules where loan=l.id)-coalesce((select sum(amount) from payments where loan=l.id and voided is null),0) then raise exception 'Payment exceeds remaining balance'; end if;
 insert into payments(id,loan,paid,amount,method,reference,notes) values(k,l.id,dt,a,d->>'method',d->>'reference',d->>'notes');
 end if;
 else raise exception 'Unknown operation';
 end if;
 return to_jsonb(k);
end $$;
revoke all on function ledger(text,jsonb) from public,anon;
grant execute on function ledger(text,jsonb) to authenticated;
commit;
