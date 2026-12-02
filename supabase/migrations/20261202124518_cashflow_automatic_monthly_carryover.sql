-- Keep each contiguous cashflow sequence linked, separately per team/scenario.
-- Book/statement balances are independent reconciliation evidence, never overwritten.
create or replace function public.cashflow_computed_closing(r public.cashflow_monthly)
returns bigint language sql immutable security invoker set search_path=pg_catalog,public
as $$
 select case when r.opening_balance is null or not (r.sales_cash is not null or r.sales_cashless is not null or r.studio_sales_cash is not null or r.studio_sales_cashless is not null or r.long_loan_in is not null or r.short_loan_in is not null or r.other_finance_in is not null or r.purchase_cost is not null or r.director_salary is not null or r.employee_salary is not null or r.transportation is not null or r.entertainment is not null or r.advertising is not null or r.communications is not null or r.rent is not null or r.utilities is not null or r.other_operating is not null or r.taxes is not null or r.statutory_benefits is not null or r.outsourcing is not null or r.long_loan_out is not null or r.short_loan_out is not null or r.loan_interest is not null or r.other_finance_out is not null)
 then null else (r.opening_balance::numeric + coalesce(r.sales_cash,0)::numeric
   + coalesce(r.sales_cashless,0)::numeric
   + coalesce(r.studio_sales_cash,0)::numeric
   + coalesce(r.studio_sales_cashless,0)::numeric
   + coalesce(r.long_loan_in,0)::numeric
   + coalesce(r.short_loan_in,0)::numeric
   + coalesce(r.other_finance_in,0)::numeric
   + -coalesce(r.purchase_cost,0)::numeric
   + -coalesce(r.director_salary,0)::numeric
   + -coalesce(r.employee_salary,0)::numeric
   + -coalesce(r.transportation,0)::numeric
   + -coalesce(r.entertainment,0)::numeric
   + -coalesce(r.advertising,0)::numeric
   + -coalesce(r.communications,0)::numeric
   + -coalesce(r.rent,0)::numeric
   + -coalesce(r.utilities,0)::numeric
   + -coalesce(r.other_operating,0)::numeric
   + -coalesce(r.taxes,0)::numeric
   + -coalesce(r.statutory_benefits,0)::numeric
   + -coalesce(r.outsourcing,0)::numeric
   + -coalesce(r.long_loan_out,0)::numeric
   + -coalesce(r.short_loan_out,0)::numeric
   + -coalesce(r.loan_interest,0)::numeric
   + -coalesce(r.other_finance_out,0)::numeric)::bigint end;
$$;
revoke all on function public.cashflow_computed_closing(public.cashflow_monthly) from public,anon;
grant execute on function public.cashflow_computed_closing(public.cashflow_monthly) to authenticated,service_role;

create or replace function public.cashflow_link_opening()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public
as $$
declare prior public.cashflow_monthly;
begin
 select * into prior from public.cashflow_monthly
 where team_id=new.team_id and scenario=new.scenario
 and month=(new.month-interval '1 month')::date;
 if found then
  new.opening_balance:=public.cashflow_computed_closing(prior);
 end if;
 if tg_op='UPDATE' and new.opening_balance is distinct from old.opening_balance then
  new.status:='draft';new.reviewed_at:=null;new.reviewed_by:=null;
 end if;
 return new;
end;
$$;
revoke all on function public.cashflow_link_opening() from public,anon,authenticated;

create or replace function public.cashflow_link_following()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public
as $$
declare cursor_month date; balance bigint; following public.cashflow_monthly;
begin
 -- Nested updates run the BEFORE trigger but the outer loop owns propagation.
 if pg_trigger_depth()>1 then return null; end if;
 cursor_month:=new.month;balance:=public.cashflow_computed_closing(new);
 loop
  select * into following from public.cashflow_monthly
   where team_id=new.team_id and scenario=new.scenario
   and month=(cursor_month+interval '1 month')::date for update;
  exit when not found;
  if following.opening_balance is distinct from balance then
   update public.cashflow_monthly set opening_balance=balance,status='draft',
    reviewed_at=null,reviewed_by=null,updated_by=new.updated_by,updated_at=now()
    where id=following.id returning * into following;
  end if;
  cursor_month:=following.month;
  balance:=public.cashflow_computed_closing(following);
 end loop;
 return null;
end;
$$;
revoke all on function public.cashflow_link_following() from public,anon,authenticated;
drop trigger if exists cashflow_link_opening on public.cashflow_monthly;
create trigger cashflow_link_opening before insert or update on public.cashflow_monthly
 for each row execute function public.cashflow_link_opening();
drop trigger if exists cashflow_link_following on public.cashflow_monthly;
create trigger cashflow_link_following after insert or update on public.cashflow_monthly
 for each row execute function public.cashflow_link_following();

-- Reconcile existing sequences from their original first-month balance.
do $$
declare anchor public.cashflow_monthly;
begin
 for anchor in select c.* from public.cashflow_monthly c where not exists(
  select 1 from public.cashflow_monthly p where p.team_id=c.team_id
   and p.scenario=c.scenario and p.month=(c.month-interval '1 month')::date
 ) order by team_id,scenario,month loop
  update public.cashflow_monthly set opening_balance=opening_balance where id=anchor.id;
 end loop;
end;
$$;
