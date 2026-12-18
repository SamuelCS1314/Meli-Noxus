-- Réplica LOCAL (só para testes) do que já existe no Supabase do projeto.
-- Estrutura copiada do banco real (list_tables + definições das funções app.*).

-- Papéis e schema auth como no Supabase
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;
end $$;
grant anon, authenticated, service_role to authenticator;

create schema extensions;
create extension pgcrypto with schema extensions;
create extension unaccent with schema extensions;

create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::json->>'sub', '')::uuid
$$;
grant usage on schema auth to anon, authenticated;

-- Permissões padrão iguais às do Supabase (tabelas/funções novas em public liberadas para anon)
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create schema app;
grant usage on schema app to authenticated;

create table public.perfis (id_perfil bigint generated always as identity primary key, codigo text not null unique, nome text not null, descricao text);
create table public.usuarios (
  id_usuario bigint generated always as identity primary key, auth_id uuid unique references auth.users(id),
  nome text not null, login text not null unique, id_perfil bigint not null references public.perfis,
  ativo boolean not null default false, adm boolean not null default false,
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(),
  senha_definida boolean not null default true);
create table public.regioes (id_regiao bigint generated always as identity primary key, nome text not null, estado char(2) not null);
create table public.locais (id_local bigint generated always as identity primary key, nome text, endereco text not null, cidade text not null, estado char(2) not null, cep text, id_regiao bigint references public.regioes, latitude numeric, longitude numeric, criado_em timestamptz not null default now());
create table public.status_eventos (id_status bigint generated always as identity primary key, nome text not null unique);
create table public.eventos (
  id_evento bigint generated always as identity primary key, nome text not null, data_evento date not null,
  horario_inicio time, horario_fim time, id_local bigint references public.locais, id_status bigint not null references public.status_eventos,
  quantidade_vagas int not null default 0 check (quantidade_vagas >= 0), descricao text, criado_por bigint references public.usuarios,
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now());
create table public.rotas_fretado (id_rota bigint generated always as identity primary key, nome text not null unique, id_regiao bigint references public.regioes, ativa boolean not null default true, observacoes text);
create table public.pontos_embarque (id_ponto bigint generated always as identity primary key, id_rota bigint not null references public.rotas_fretado, nome text not null, endereco text, ordem int not null default 1, horario time, unique (id_rota, ordem));
create table public.eventos_rotas (id_evento bigint not null references public.eventos, id_rota bigint not null references public.rotas_fretado, primary key (id_evento, id_rota));
create table public.candidatos (
  id_candidato bigint generated always as identity primary key, nome text not null, cpf text unique, telefone text, email text,
  data_nascimento date, endereco text, cidade text, estado char(2),
  status_candidato text not null default 'lead' check (status_candidato = any (array['lead','em_processo','contratado','descartado'])),
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(),
  origem text check (origem is null or origem = any (array['evento','online','parceiro','indicacao','fretado','outro'])));
create table public.inscricoes (
  id_inscricao bigint generated always as identity primary key, id_evento bigint not null references public.eventos, id_candidato bigint not null references public.candidatos,
  data_inscricao date not null default current_date,
  status_participacao text not null default 'inscrito' check (status_participacao = any (array['inscrito','confirmado','compareceu','faltou','cancelado'])),
  unique (id_evento, id_candidato));
create table public.auditoria (id_auditoria bigint generated always as identity primary key, tabela text not null, operacao text not null, registro_id text, dados_antigos jsonb, dados_novos jsonb, id_usuario bigint, criado_em timestamptz not null default now());

create function app.perfil_codigo() returns text language sql stable security definer set search_path = '' as $$
  select p.codigo from public.usuarios u join public.perfis p on p.id_perfil = u.id_perfil
  where u.auth_id = (select auth.uid()) and u.ativo $$;
create function app.eh_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select u.adm or p.codigo = 'admin' from public.usuarios u join public.perfis p on p.id_perfil = u.id_perfil
                   where u.auth_id = (select auth.uid()) and u.ativo), false) $$;
create function app.usuario_id() returns bigint language sql stable security definer set search_path = '' as $$
  select u.id_usuario from public.usuarios u where u.auth_id = (select auth.uid()) $$;
create function app.pode_ler() returns boolean language sql stable set search_path = '' as $$
  select app.perfil_codigo() is not null or app.eh_admin() $$;
create function app.pode_editar() returns boolean language sql stable set search_path = '' as $$
  select app.eh_admin() or app.perfil_codigo() in ('talent_attraction','ta_ops') $$;
create function app.pode_ver_candidatos() returns boolean language sql stable set search_path = '' as $$
  select app.eh_admin() or app.perfil_codigo() in ('talent_attraction','ta_ops','pcd','online') $$;
create function app.audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare pk text := tg_argv[0]; reg text;
begin
  reg := coalesce(to_jsonb(new)->>pk, to_jsonb(old)->>pk);
  insert into public.auditoria (tabela, operacao, registro_id, dados_antigos, dados_novos, id_usuario)
  values (tg_table_name, tg_op, reg,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end,
          app.usuario_id());
  return coalesce(new, old);
end $$;
create function app.set_atualizado_em() returns trigger language plpgsql set search_path = '' as $$
begin new.atualizado_em = now(); return new; end $$;
create trigger aud_candidatos after insert or update or delete on public.candidatos for each row execute function app.audit('id_candidato');
create trigger aud_inscricoes after insert or update or delete on public.inscricoes for each row execute function app.audit('id_inscricao');
create trigger trg_candidatos_upd before update on public.candidatos for each row execute function app.set_atualizado_em();

-- RLS como no banco real
do $$ declare t text; begin
  foreach t in array array['perfis','usuarios','regioes','locais','status_eventos','eventos','rotas_fretado','pontos_embarque','eventos_rotas','candidatos','inscricoes','auditoria'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  foreach t in array array['regioes','locais','status_eventos','eventos','rotas_fretado','pontos_embarque','eventos_rotas'] loop
    execute format('create policy ler_%1$s on public.%1$I for select to authenticated using (app.pode_ler())', t);
    execute format('create policy editar_%1$s on public.%1$I for all to authenticated using (app.pode_editar()) with check (app.pode_editar())', t);
  end loop;
  foreach t in array array['candidatos','inscricoes'] loop
    execute format('create policy ler_%1$s on public.%1$I for select to authenticated using (app.pode_ver_candidatos())', t);
    execute format('create policy ins_%1$s on public.%1$I for insert to authenticated with check (app.pode_ver_candidatos())', t);
    execute format('create policy upd_%1$s on public.%1$I for update to authenticated using (app.pode_ver_candidatos()) with check (app.pode_ver_candidatos())', t);
  end loop;
end $$;
create policy ler_perfis on public.perfis for select to authenticated using (true);
create policy ler_usuarios on public.usuarios for select to authenticated using (auth_id = (select auth.uid()) or app.pode_ler());
create policy admin_ler_auditoria on public.auditoria for select to authenticated using (app.eh_admin());
revoke all on all tables in schema public from anon;  -- no banco real o anon não tem acesso às tabelas antigas

-- Dados (iguais aos do banco real nas partes usadas)
insert into public.perfis (codigo, nome) values ('admin','Administrador'),('talent_attraction','Talent Attraction'),('ta_ops','TAOPs'),('online','Online'),('pcd','PCD'),('divulgacao','Divulgação'),('parceiro','Parceiro');
insert into public.status_eventos (nome) values ('Planejado'),('Confirmado'),('Em andamento'),('Realizado'),('Adiado'),('Cancelado');
insert into public.regioes (nome, estado) values ('Baixada Santista','SP'),('Vale','SP');
insert into public.eventos (nome, data_evento, id_status) values
  ('Conexão de Talentos Santos', current_date + 30, 2),
  ('Feira de Oportunidades Vale', current_date + 60, 1),
  ('Evento Passado', current_date - 10, 4);
insert into public.rotas_fretado (nome, id_regiao, ativa) values ('Rota Santos - Centro',1,true),('Rota Vale - Centro',2,true),('Rota BH - Talentos',null,false);
insert into public.pontos_embarque (id_rota, nome, ordem, horario) values (1,'Terminal Santos',1,'07:00'),(1,'Praça Central Santos',2,'07:20'),(2,'Terminal São José',1,'06:30'),(3,'Terminal BH',1,'06:00');
insert into public.eventos_rotas values (1,1),(2,2),(1,3),(3,1);

-- Usuários de teste (senha de todos: "senha123", conferida pelo auth falso)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000001','admin@teste.com'),
  ('00000000-0000-0000-0000-000000000002','motorista@teste.com'),
  ('00000000-0000-0000-0000-000000000003','divulgacao@teste.com'),
  ('00000000-0000-0000-0000-000000000004','motorista.inativo@teste.com');
