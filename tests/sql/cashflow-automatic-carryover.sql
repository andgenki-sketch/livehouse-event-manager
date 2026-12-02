-- Run against a migrated test database. All fixtures are rolled back.
begin;
do $$
declare tid uuid; n bigint;
begin
 select id into tid from public.teams order by id limit 1;
 if tid is null then raise exception 'Create a test team first';end if;
 if exists(select 1 from public.cashflow_monthly where team_id=tid and month between '2090-10-01' and '2091-03-01') then
  raise exception 'Fixture dates must be unused';
 end if;
 insert into public.cashflow_monthly(team_id,month,scenario,opening_balance,sales_cash,employee_salary,reported_closing_balance)
 values(tid,'2090-10-01','plan',100000,30000,10000,999999);
 insert into public.cashflow_monthly(team_id,month,scenario,opening_balance,sales_cash,employee_salary)
 values(tid,'2090-11-01','plan',7,0,20000),(tid,'2090-12-01','plan',8,50000,0);
 select opening_balance into n from public.cashflow_monthly where team_id=tid and month='2090-12-01' and scenario='plan';
 if n<>100000 then raise exception 'initial chain failed: %',n;end if;
 insert into public.cashflow_monthly(team_id,month,scenario,opening_balance,sales_cash)
 values(tid,'2091-01-01','plan',1,0),(tid,'2091-03-01','plan',123,0);
 update public.cashflow_monthly set status='reviewed',reviewed_at=now()
 where team_id=tid and month='2090-12-01' and scenario='plan';
 update public.cashflow_monthly set sales_cash=60000 where team_id=tid and month='2090-10-01' and scenario='plan';
 select opening_balance into n from public.cashflow_monthly where team_id=tid and month='2090-12-01' and scenario='plan';
 if n<>130000 then raise exception 'cascade failed: %',n;end if;
 select opening_balance into n from public.cashflow_monthly where team_id=tid and month='2091-01-01' and scenario='plan';
 if n<>180000 then raise exception 'year boundary failed: %',n;end if;
 select opening_balance into n from public.cashflow_monthly where team_id=tid and month='2091-03-01' and scenario='plan';
 if n<>123 then raise exception 'gap anchor overwritten';end if;
 if exists(select 1 from public.cashflow_monthly where team_id=tid and month='2090-12-01' and scenario='plan' and (status<>'draft' or reviewed_at is not null)) then
  raise exception 'changed balances must require re-review';end if;
 select reported_closing_balance into n from public.cashflow_monthly where team_id=tid and month='2090-10-01' and scenario='plan';
 if n<>999999 then raise exception 'book evidence overwritten';end if;
 update public.cashflow_monthly set opening_balance=1 where team_id=tid and month='2090-11-01' and scenario='plan';
 select opening_balance into n from public.cashflow_monthly where team_id=tid and month='2090-11-01' and scenario='plan';
 if n<>150000 then raise exception 'stale client override: %',n;end if;
 insert into public.cashflow_monthly(team_id,month,scenario,opening_balance,sales_cash) values(tid,'2090-11-01','actual',77,0);
 select opening_balance into n from public.cashflow_monthly where team_id=tid and month='2090-11-01' and scenario='actual';
 if n<>77 then raise exception 'scenario isolation';end if;
 update public.cashflow_monthly set sales_cash=null,employee_salary=null where team_id=tid and month='2090-10-01' and scenario='plan';
 select opening_balance into n from public.cashflow_monthly where team_id=tid and month='2090-12-01' and scenario='plan';
 if n is not null then raise exception 'unknown must not become zero';end if;
end;
$$;
rollback;
