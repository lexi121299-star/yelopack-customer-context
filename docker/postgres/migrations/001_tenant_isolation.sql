begin;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'customers_org_id_id_unique'
      and conrelid = 'customers'::regclass
  ) then
    alter table customers
      add constraint customers_org_id_id_unique unique (org_id, id);
  end if;
end $$;

alter table customer_memories
  drop constraint if exists customer_memories_customer_id_fkey;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'customer_memories_org_customer_fk'
      and conrelid = 'customer_memories'::regclass
  ) then
    alter table customer_memories
      add constraint customer_memories_org_customer_fk
      foreign key (org_id, customer_id)
      references customers (org_id, id)
      on delete cascade;
  end if;
end $$;

commit;
