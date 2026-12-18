-- =====================================================================
-- Fretado com QR Code
-- Cadastro público do participante, envio do QR Code pelo WhatsApp (n8n + Evolution API)
-- e registro de presença no embarque (ida e volta) pelo motorista.
--
-- Viagem = um evento + uma rota (tabela eventos_rotas, que já existe).
-- Pontos de embarque vêm de pontos_embarque (já existe).
--
-- Segurança:
-- - Visitante sem login (anon) NÃO acessa nenhuma tabela nova. O cadastro público passa
--   só por funções que exigem o segredo da API (API_RPC_SECRET). No banco fica apenas o
--   hash desse segredo; quem tiver só a chave pública do Supabase não consegue chamar.
-- - O perfil "motorista" só enxerga o que a tela dele precisa (funções fretado_motorista_*).
-- - Presença única por participante + sentido (restrição UNIQUE + INSERT ... ON CONFLICT).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Perfil motorista
-- ---------------------------------------------------------------------
insert into public.perfis (codigo, nome, descricao)
values ('motorista', 'Motorista', 'Registra a presença no embarque do fretado lendo o QR Code. Não acessa o restante do sistema.')
on conflict (codigo) do nothing;

create or replace function app.eh_motorista()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(app.perfil_codigo() = 'motorista', false)
$$;

-- Quem pode registrar presença: motorista ou administrador
create or replace function app.pode_embarcar()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.eh_motorista() or app.eh_admin()
$$;

-- O motorista NÃO lê eventos, locais, usuários etc. (antes, qualquer perfil lia)
create or replace function app.pode_ler()
returns boolean language sql stable set search_path = '' as $$
  select (app.perfil_codigo() is not null and app.perfil_codigo() <> 'motorista') or app.eh_admin()
$$;

-- ---------------------------------------------------------------------
-- 2. Segredos (somente o hash SHA-256 fica no banco)
-- ---------------------------------------------------------------------
create table if not exists app.segredos (
  nome          text primary key,
  hash          text not null,
  atualizado_em timestamptz not null default now()
);
alter table app.segredos enable row level security;  -- sem políticas: só o dono (postgres) lê
revoke all on table app.segredos from public, anon, authenticated;

-- Use no SQL Editor:  select app.definir_segredo('api', 'O MESMO VALOR DE API_RPC_SECRET');
create or replace function app.definir_segredo(p_nome text, p_valor text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_valor is null or length(p_valor) < 32 then
    raise exception 'O segredo precisa ter pelo menos 32 caracteres.';
  end if;
  insert into app.segredos (nome, hash) values (p_nome, encode(extensions.digest(p_valor, 'sha256'), 'hex'))
  on conflict (nome) do update set hash = excluded.hash, atualizado_em = now();
end $$;
revoke all on function app.definir_segredo(text, text) from public, anon, authenticated;

create or replace function app.conferir_segredo(p_nome text, p_valor text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(length(p_valor) >= 32, false) and exists (
    select 1 from app.segredos s
    where s.nome = p_nome and s.hash = encode(extensions.digest(p_valor, 'sha256'), 'hex'))
$$;
revoke all on function app.conferir_segredo(text, text) from public, anon, authenticated;

create or replace function app.exigir_segredo_api(p_valor text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.conferir_segredo('api', p_valor) then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
end $$;
revoke all on function app.exigir_segredo_api(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Validação de CPF (dígitos verificadores)
-- ---------------------------------------------------------------------
create or replace function app.cpf_valido(p_cpf text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  d int[];
  soma int;
  dv1 int;
  dv2 int;
begin
  if p_cpf is null or p_cpf !~ '^[0-9]{11}$' or p_cpf ~ '^(.)\1{10}$' then
    return false;
  end if;
  d := array(select substr(p_cpf, i, 1)::int from generate_series(1, 11) i);
  soma := 0;
  for i in 1..9 loop soma := soma + d[i] * (11 - i); end loop;
  dv1 := (soma * 10) % 11; if dv1 = 10 then dv1 := 0; end if;
  soma := 0;
  for i in 1..10 loop soma := soma + d[i] * (12 - i); end loop;
  dv2 := (soma * 10) % 11; if dv2 = 10 then dv2 := 0; end if;
  return dv1 = d[10] and dv2 = d[11];
end $$;

-- Data de hoje no horário de Brasília (o servidor do Supabase usa UTC)
create or replace function app.hoje_brasil()
returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

-- ---------------------------------------------------------------------
-- 4. Tabelas
-- ---------------------------------------------------------------------
create table if not exists public.participantes_fretado (
  id_participante   bigint generated always as identity primary key,
  id_evento         bigint not null,
  id_rota           bigint not null,
  id_ponto          bigint not null references public.pontos_embarque (id_ponto),
  id_candidato      bigint references public.candidatos (id_candidato) on delete set null,
  nome              text   not null check (char_length(nome) between 5 and 160),
  cpf               text   not null check (cpf ~ '^[0-9]{11}$'),
  telefone          text   not null check (telefone ~ '^\+55[1-9]{2}9[0-9]{8}$'),  -- celular no formato +55DDD9XXXXXXXX
  email             text   check (email is null or email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$'),
  consentimento_lgpd boolean not null check (consentimento_lgpd),
  consentimento_em  timestamptz not null default now(),
  politica_versao   text   not null,
  -- 32 bytes aleatórios (256 bits) em hexadecimal: é a ÚNICA coisa que vai dentro do QR Code
  token             text   not null unique default encode(extensions.gen_random_bytes(32), 'hex')
                    check (token ~ '^[0-9a-f]{64}$'),
  criado_em         timestamptz not null default now(),
  constraint participantes_fretado_viagem_fkey foreign key (id_evento, id_rota)
    references public.eventos_rotas (id_evento, id_rota),
  -- a mesma pessoa não se cadastra duas vezes no mesmo evento
  constraint participantes_fretado_evento_cpf_key unique (id_evento, cpf)
);
comment on table public.participantes_fretado is 'Cadastro público para o fretado. Dados pessoais: acesso só por quem pode ver candidatos.';
create index if not exists participantes_fretado_viagem_idx on public.participantes_fretado (id_evento, id_rota);
create index if not exists participantes_fretado_candidato_idx on public.participantes_fretado (id_candidato);

create table if not exists public.envios_mensagem (
  id_envio             bigint generated always as identity primary key,
  id_participante      bigint not null unique references public.participantes_fretado (id_participante) on delete cascade,
  canal                text   not null default 'whatsapp' check (canal in ('whatsapp')),
  status               text   not null default 'pendente' check (status in ('pendente', 'enviado', 'erro')),
  tentativas           int    not null default 0,
  ultimo_erro          text,
  id_mensagem_provedor text,
  enviado_em           timestamptz,
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now()
);
create index if not exists envios_mensagem_status_idx on public.envios_mensagem (status);

create table if not exists public.presencas (
  id_presenca     bigint generated always as identity primary key,
  id_participante bigint not null references public.participantes_fretado (id_participante) on delete cascade,
  id_evento       bigint not null,
  id_rota         bigint not null,
  sentido         text   not null check (sentido in ('ida', 'volta')),
  id_motorista    bigint not null references public.usuarios (id_usuario),
  metodo          text   not null check (metodo in ('qrcode', 'manual')),
  registrado_em   timestamptz not null default now(),
  constraint presencas_viagem_fkey foreign key (id_evento, id_rota) references public.eventos_rotas (id_evento, id_rota),
  -- impede presença duplicada: duas leituras simultâneas geram UMA presença
  constraint presencas_participante_sentido_key unique (id_participante, sentido)
);
create index if not exists presencas_viagem_idx on public.presencas (id_evento, id_rota, sentido);
create index if not exists presencas_motorista_idx on public.presencas (id_motorista);

-- Rate limit do cadastro público (IP guardado só como hash)
create table if not exists app.cadastro_tentativas (
  id        bigint generated always as identity primary key,
  ip_hash   text not null,
  criado_em timestamptz not null default now()
);
create index if not exists cadastro_tentativas_ip_idx on app.cadastro_tentativas (ip_hash, criado_em);
create index if not exists cadastro_tentativas_data_idx on app.cadastro_tentativas (criado_em);
alter table app.cadastro_tentativas enable row level security;
revoke all on table app.cadastro_tentativas from public, anon, authenticated;

create or replace trigger trg_envios_mensagem_upd before update on public.envios_mensagem
  for each row execute function app.set_atualizado_em();
create or replace trigger aud_participantes_fretado after insert or update or delete on public.participantes_fretado
  for each row execute function app.audit('id_participante');
create or replace trigger aud_presencas after insert or update or delete on public.presencas
  for each row execute function app.audit('id_presenca');

-- ---------------------------------------------------------------------
-- 5. Permissões e RLS (anon não acessa nenhuma tabela nova)
-- ---------------------------------------------------------------------
alter table public.participantes_fretado enable row level security;
alter table public.envios_mensagem enable row level security;
alter table public.presencas enable row level security;

revoke all on table public.participantes_fretado, public.envios_mensagem, public.presencas from public, anon, authenticated;
grant select, delete on table public.participantes_fretado to authenticated;
grant select on table public.envios_mensagem, public.presencas to authenticated;

drop policy if exists ler_participantes_fretado on public.participantes_fretado;
create policy ler_participantes_fretado on public.participantes_fretado
  for select to authenticated using (app.pode_ver_candidatos());
drop policy if exists excluir_participantes_fretado on public.participantes_fretado;
create policy excluir_participantes_fretado on public.participantes_fretado
  for delete to authenticated using (app.eh_admin());
drop policy if exists ler_envios_mensagem on public.envios_mensagem;
create policy ler_envios_mensagem on public.envios_mensagem
  for select to authenticated using (app.pode_ver_candidatos());
drop policy if exists ler_presencas on public.presencas;
create policy ler_presencas on public.presencas
  for select to authenticated using (app.pode_ver_candidatos());

-- ---------------------------------------------------------------------
-- 6. Funções públicas do cadastro (chamadas só pela API)
-- ---------------------------------------------------------------------

-- Viagens com cadastro aberto: evento hoje ou no futuro, não cancelado/realizado, rota ativa.
create or replace function app.viagem_aberta(p_id_evento bigint, p_id_rota bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.eventos_rotas er
    join public.eventos e on e.id_evento = er.id_evento
    join public.rotas_fretado r on r.id_rota = er.id_rota
    left join public.status_eventos s on s.id_status = e.id_status
    where er.id_evento = p_id_evento and er.id_rota = p_id_rota
      and r.ativa
      and e.data_evento >= app.hoje_brasil()
      and coalesce(s.nome, '') not in ('Cancelado', 'Realizado'))
$$;

create or replace function public.fretado_viagens_abertas()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(v order by v->>'data_evento', v->>'evento', v->>'rota'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id_evento', e.id_evento,
      'id_rota', r.id_rota,
      'evento', e.nome,
      'data_evento', e.data_evento,
      'horario_inicio', e.horario_inicio,
      'cidade', l.cidade,
      'estado', l.estado,
      'rota', r.nome,
      'pontos', coalesce((
        select jsonb_agg(jsonb_build_object('id_ponto', p.id_ponto, 'nome', p.nome, 'endereco', p.endereco,
                                            'horario', to_char(p.horario, 'HH24:MI')) order by p.ordem)
        from public.pontos_embarque p where p.id_rota = r.id_rota), '[]'::jsonb)
    ) as v
    from public.eventos_rotas er
    join public.eventos e on e.id_evento = er.id_evento
    join public.rotas_fretado r on r.id_rota = er.id_rota
    left join public.locais l on l.id_local = e.id_local
    where app.viagem_aberta(er.id_evento, er.id_rota)
  ) x
$$;

-- Descrição da viagem usada na mensagem
create or replace function app.descricao_viagem(p_id_participante bigint)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'evento', e.nome,
    'data_evento', e.data_evento,
    'rota', r.nome,
    'ponto', p.nome,
    'horario_ponto', to_char(p.horario, 'HH24:MI'),
    'viagem', e.nome || ' (' || to_char(e.data_evento, 'DD/MM/YYYY') || ') - ' || r.nome
              || ' - embarque: ' || p.nome || coalesce(' às ' || to_char(p.horario, 'HH24:MI'), ''))
  from public.participantes_fretado pf
  join public.eventos e on e.id_evento = pf.id_evento
  join public.rotas_fretado r on r.id_rota = pf.id_rota
  join public.pontos_embarque p on p.id_ponto = pf.id_ponto
  where pf.id_participante = p_id_participante
$$;

create or replace function public.fretado_cadastrar(
  p_chave text,
  p_ip_hash text,
  p_id_evento bigint,
  p_id_rota bigint,
  p_id_ponto bigint,
  p_nome text,
  p_cpf text,
  p_telefone text,
  p_email text,
  p_consentimento boolean,
  p_politica_versao text
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_nome  text := regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g');
  v_cpf   text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_tel   text := trim(coalesce(p_telefone, ''));
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_tel_local text;
  v_qtd   int;
  v_id    bigint;
  v_cand  bigint;
  v_token text;
begin
  perform app.exigir_segredo_api(p_chave);

  -- Rate limit: no máximo 10 tentativas por IP a cada 10 minutos
  if coalesce(p_ip_hash, '') = '' then
    raise exception 'IP ausente.' using errcode = '22023';
  end if;
  delete from app.cadastro_tentativas where criado_em < now() - interval '1 day';
  select count(*) into v_qtd from app.cadastro_tentativas
   where ip_hash = p_ip_hash and criado_em > now() - interval '10 minutes';
  if v_qtd >= 10 then
    return jsonb_build_object('resultado', 'limite');
  end if;
  insert into app.cadastro_tentativas (ip_hash) values (p_ip_hash);

  -- Validações (a API também valida; aqui é a garantia final)
  if not app.viagem_aberta(p_id_evento, p_id_rota) then
    return jsonb_build_object('resultado', 'viagem_indisponivel');
  end if;
  if not exists (select 1 from public.pontos_embarque where id_ponto = p_id_ponto and id_rota = p_id_rota) then
    return jsonb_build_object('resultado', 'invalido', 'campo', 'id_ponto');
  end if;
  if char_length(v_nome) < 5 or char_length(v_nome) > 160 or position(' ' in v_nome) = 0 then
    return jsonb_build_object('resultado', 'invalido', 'campo', 'nome');
  end if;
  if not app.cpf_valido(v_cpf) then
    return jsonb_build_object('resultado', 'invalido', 'campo', 'cpf');
  end if;
  if v_tel !~ '^\+55[1-9]{2}9[0-9]{8}$' then
    return jsonb_build_object('resultado', 'invalido', 'campo', 'telefone');
  end if;
  if v_email is not null and (char_length(v_email) > 160 or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$') then
    return jsonb_build_object('resultado', 'invalido', 'campo', 'email');
  end if;
  if p_consentimento is not true then
    return jsonb_build_object('resultado', 'invalido', 'campo', 'consentimento');
  end if;

  -- Cadastro (ON CONFLICT: dois envios iguais ao mesmo tempo geram um cadastro só)
  insert into public.participantes_fretado
    (id_evento, id_rota, id_ponto, nome, cpf, telefone, email, consentimento_lgpd, politica_versao)
  values
    (p_id_evento, p_id_rota, p_id_ponto, v_nome, v_cpf, v_tel, v_email, true, coalesce(nullif(trim(p_politica_versao), ''), 'sem-versao'))
  on conflict on constraint participantes_fretado_evento_cpf_key do nothing
  returning id_participante, token into v_id, v_token;

  if v_id is null then
    -- Já cadastrado neste evento: não devolve nenhum dado pessoal
    select id_participante into v_id from public.participantes_fretado
     where id_evento = p_id_evento and cpf = v_cpf;
    return jsonb_build_object('resultado', 'duplicado', 'id_participante', v_id);
  end if;

  -- Lead em candidatos (reaproveita se o CPF já existir, sem alterar os dados antigos)
  v_tel_local := '(' || substr(v_tel, 4, 2) || ') ' || substr(v_tel, 6, 5) || '-' || substr(v_tel, 11, 4);
  insert into public.candidatos (nome, cpf, telefone, email, origem, status_candidato)
  values (v_nome, v_cpf, v_tel_local,
          case when v_email is not null and not exists (select 1 from public.candidatos c where lower(c.email) = v_email)
               then v_email end,
          'fretado', 'lead')
  on conflict (cpf) do nothing
  returning id_candidato into v_cand;
  if v_cand is null then
    select id_candidato into v_cand from public.candidatos where cpf = v_cpf;
  end if;

  insert into public.inscricoes (id_evento, id_candidato) values (p_id_evento, v_cand)
  on conflict (id_evento, id_candidato) do nothing;

  update public.participantes_fretado set id_candidato = v_cand where id_participante = v_id;
  insert into public.envios_mensagem (id_participante) values (v_id);

  return jsonb_build_object(
    'resultado', 'criado',
    'id_participante', v_id,
    'token', v_token,
    'nome', v_nome,
    'telefone', v_tel,
    'email', v_email
  ) || app.descricao_viagem(v_id);
end $$;

-- Marca o envio como "pendente" (nova tentativa) e devolve os dados para o webhook do n8n.
-- p_publico = true: reenvio automático pedido pela tela pública (cadastro duplicado), com limites.
create or replace function public.fretado_iniciar_envio(p_chave text, p_id_participante bigint, p_publico boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_env public.envios_mensagem%rowtype;
  v_p   public.participantes_fretado%rowtype;
begin
  perform app.exigir_segredo_api(p_chave);

  select * into v_p from public.participantes_fretado where id_participante = p_id_participante;
  if not found then
    return jsonb_build_object('permitido', false, 'motivo', 'nao_encontrado');
  end if;

  insert into public.envios_mensagem (id_participante) values (p_id_participante)
  on conflict (id_participante) do nothing;
  select * into v_env from public.envios_mensagem where id_participante = p_id_participante for update;

  if p_publico and (
       v_env.tentativas >= 5
    or (v_env.status = 'enviado'  and v_env.atualizado_em > now() - interval '10 minutes')
    or (v_env.status = 'pendente' and v_env.atualizado_em > now() - interval '2 minutes')) then
    return jsonb_build_object('permitido', false, 'motivo', 'aguarde');
  end if;

  update public.envios_mensagem
     set status = 'pendente', tentativas = tentativas + 1, ultimo_erro = null
   where id_participante = p_id_participante;

  return jsonb_build_object(
    'permitido', true,
    'id_participante', v_p.id_participante,
    'token', v_p.token,
    'nome', v_p.nome,
    'telefone', v_p.telefone,
    'email', v_p.email
  ) || app.descricao_viagem(v_p.id_participante);
end $$;

-- Grava o resultado do envio (chamado pela API: falha ao chamar o n8n ou retorno do n8n)
create or replace function public.fretado_marcar_envio(
  p_chave text, p_id_participante bigint, p_status text, p_erro text default null, p_id_mensagem text default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.exigir_segredo_api(p_chave);
  if p_status not in ('pendente', 'enviado', 'erro') then
    raise exception 'Status inválido.' using errcode = '22023';
  end if;
  update public.envios_mensagem
     set status = p_status,
         ultimo_erro = case when p_status = 'erro' then left(coalesce(p_erro, 'Erro não informado.'), 500) end,
         id_mensagem_provedor = coalesce(left(p_id_mensagem, 200), id_mensagem_provedor),
         enviado_em = case when p_status = 'enviado' then now() else enviado_em end
   where id_participante = p_id_participante;
  return found;
end $$;

-- A imagem do QR Code só é gerada para tokens que existem
create or replace function public.fretado_token_existe(p_chave text, p_token text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.exigir_segredo_api(p_chave);
  return exists (select 1 from public.participantes_fretado where token = lower(p_token));
end $$;

-- ---------------------------------------------------------------------
-- 7. Funções do motorista (usuário logado com perfil motorista ou admin)
-- ---------------------------------------------------------------------
create or replace function app.exigir_embarque()
returns bigint language plpgsql stable security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not app.pode_embarcar() then
    raise exception 'Somente motoristas podem registrar presença.' using errcode = '42501';
  end if;
  select app.usuario_id() into v_id;
  return v_id;
end $$;

create or replace function app.contagem_viagem(p_id_evento bigint, p_id_rota bigint, p_sentido text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'presentes', (select count(*) from public.presencas
                   where id_evento = p_id_evento and id_rota = p_id_rota and sentido = p_sentido),
    'total', (select count(*) from public.participantes_fretado
               where id_evento = p_id_evento and id_rota = p_id_rota))
$$;

-- Viagens de ontem em diante (ontem: para a volta que termina depois da meia-noite)
create or replace function public.fretado_motorista_viagens()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.exigir_embarque();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id_evento', e.id_evento,
      'id_rota', r.id_rota,
      'evento', e.nome,
      'data_evento', e.data_evento,
      'rota', r.nome,
      'total', (select count(*) from public.participantes_fretado pf where pf.id_evento = e.id_evento and pf.id_rota = r.id_rota),
      'presentes_ida', (select count(*) from public.presencas pr where pr.id_evento = e.id_evento and pr.id_rota = r.id_rota and pr.sentido = 'ida'),
      'presentes_volta', (select count(*) from public.presencas pr where pr.id_evento = e.id_evento and pr.id_rota = r.id_rota and pr.sentido = 'volta')
    ) order by e.data_evento, e.nome, r.nome)
    from public.eventos_rotas er
    join public.eventos e on e.id_evento = er.id_evento
    join public.rotas_fretado r on r.id_rota = er.id_rota
    left join public.status_eventos s on s.id_status = e.id_status
    where e.data_evento >= app.hoje_brasil() - 1
      and coalesce(s.nome, '') <> 'Cancelado'), '[]'::jsonb);
end $$;

-- Registro atômico: a restrição UNIQUE (participante, sentido) + ON CONFLICT garante uma presença só
create or replace function app.registrar_presenca(
  p_id_participante bigint, p_id_evento bigint, p_id_rota bigint, p_sentido text, p_metodo text, p_id_motorista bigint)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_p      public.participantes_fretado%rowtype;
  v_quando timestamptz;
  v_ponto  text;
begin
  select * into v_p from public.participantes_fretado where id_participante = p_id_participante;
  if not found then
    return jsonb_build_object('resultado', 'invalido') || app.contagem_viagem(p_id_evento, p_id_rota, p_sentido);
  end if;

  if v_p.id_evento <> p_id_evento or v_p.id_rota <> p_id_rota then
    return jsonb_build_object(
      'resultado', 'outra_viagem',
      'viagem_correta', (select e.nome || ' - ' || r.nome from public.eventos e, public.rotas_fretado r
                          where e.id_evento = v_p.id_evento and r.id_rota = v_p.id_rota)
    ) || app.contagem_viagem(p_id_evento, p_id_rota, p_sentido);
  end if;

  select nome into v_ponto from public.pontos_embarque where id_ponto = v_p.id_ponto;

  insert into public.presencas (id_participante, id_evento, id_rota, sentido, id_motorista, metodo)
  values (v_p.id_participante, p_id_evento, p_id_rota, p_sentido, p_id_motorista, p_metodo)
  on conflict on constraint presencas_participante_sentido_key do nothing
  returning registrado_em into v_quando;

  if v_quando is null then
    select registrado_em into v_quando from public.presencas
     where id_participante = v_p.id_participante and sentido = p_sentido;
    return jsonb_build_object('resultado', 'repetida', 'nome', v_p.nome, 'ponto', v_ponto,
                              'primeira_leitura', v_quando)
           || app.contagem_viagem(p_id_evento, p_id_rota, p_sentido);
  end if;

  -- Na ida, marca a inscrição do evento como "compareceu"
  if p_sentido = 'ida' and v_p.id_candidato is not null then
    update public.inscricoes set status_participacao = 'compareceu'
     where id_evento = v_p.id_evento and id_candidato = v_p.id_candidato
       and status_participacao in ('inscrito', 'confirmado', 'faltou');
  end if;

  return jsonb_build_object('resultado', 'confirmada', 'nome', v_p.nome, 'ponto', v_ponto, 'registrado_em', v_quando)
         || app.contagem_viagem(p_id_evento, p_id_rota, p_sentido);
end $$;
revoke all on function app.registrar_presenca(bigint, bigint, bigint, text, text, bigint) from public, anon, authenticated;

create or replace function public.fretado_registrar_presenca(
  p_token text, p_id_evento bigint, p_id_rota bigint, p_sentido text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_motorista bigint := app.exigir_embarque();
  v_token text := lower(trim(coalesce(p_token, '')));
  v_id bigint;
begin
  if p_sentido not in ('ida', 'volta') then
    raise exception 'Sentido inválido.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.eventos_rotas where id_evento = p_id_evento and id_rota = p_id_rota) then
    raise exception 'Viagem não encontrada.' using errcode = '22023';
  end if;
  if v_token ~ '^[0-9a-f]{64}$' then
    select id_participante into v_id from public.participantes_fretado where token = v_token;
  end if;
  if v_id is null then
    return jsonb_build_object('resultado', 'invalido') || app.contagem_viagem(p_id_evento, p_id_rota, p_sentido);
  end if;
  return app.registrar_presenca(v_id, p_id_evento, p_id_rota, p_sentido, 'qrcode', v_motorista);
end $$;

create or replace function public.fretado_presenca_manual(
  p_id_participante bigint, p_id_evento bigint, p_id_rota bigint, p_sentido text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_motorista bigint := app.exigir_embarque();
begin
  if p_sentido not in ('ida', 'volta') then
    raise exception 'Sentido inválido.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.eventos_rotas where id_evento = p_id_evento and id_rota = p_id_rota) then
    raise exception 'Viagem não encontrada.' using errcode = '22023';
  end if;
  return app.registrar_presenca(p_id_participante, p_id_evento, p_id_rota, p_sentido, 'manual', v_motorista);
end $$;

-- Busca manual por nome (sem acento, sem diferenciar maiúsculas). Devolve só nome, ponto e horários.
create or replace function public.fretado_buscar_participantes(
  p_id_evento bigint, p_id_rota bigint, p_busca text default '')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_busca text := lower(extensions.unaccent(trim(coalesce(p_busca, ''))));
begin
  perform app.exigir_embarque();
  return coalesce((
    select jsonb_agg(x order by x->>'nome')
    from (
      select jsonb_build_object(
        'id_participante', pf.id_participante,
        'nome', pf.nome,
        'ponto', p.nome,
        'ida_em', (select registrado_em from public.presencas where id_participante = pf.id_participante and sentido = 'ida'),
        'volta_em', (select registrado_em from public.presencas where id_participante = pf.id_participante and sentido = 'volta')
      ) as x
      from public.participantes_fretado pf
      join public.pontos_embarque p on p.id_ponto = pf.id_ponto
      where pf.id_evento = p_id_evento and pf.id_rota = p_id_rota
        and (v_busca = '' or lower(extensions.unaccent(pf.nome)) like '%' || v_busca || '%')
      order by pf.nome
      limit 100
    ) t), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- 8. Quem executa cada função
-- ---------------------------------------------------------------------
revoke all on function public.fretado_viagens_abertas() from public, anon, authenticated;
revoke all on function public.fretado_cadastrar(text, text, bigint, bigint, bigint, text, text, text, text, boolean, text) from public, anon, authenticated;
revoke all on function public.fretado_iniciar_envio(text, bigint, boolean) from public, anon, authenticated;
revoke all on function public.fretado_marcar_envio(text, bigint, text, text, text) from public, anon, authenticated;
revoke all on function public.fretado_token_existe(text, text) from public, anon, authenticated;
revoke all on function public.fretado_motorista_viagens() from public, anon, authenticated;
revoke all on function public.fretado_registrar_presenca(text, bigint, bigint, text) from public, anon, authenticated;
revoke all on function public.fretado_presenca_manual(bigint, bigint, bigint, text) from public, anon, authenticated;
revoke all on function public.fretado_buscar_participantes(bigint, bigint, text) from public, anon, authenticated;

-- Cadastro público (a API chama com a chave pública; as que mexem em dados exigem o segredo da API)
grant execute on function public.fretado_viagens_abertas() to anon, authenticated;
grant execute on function public.fretado_cadastrar(text, text, bigint, bigint, bigint, text, text, text, text, boolean, text) to anon;
grant execute on function public.fretado_iniciar_envio(text, bigint, boolean) to anon;
grant execute on function public.fretado_marcar_envio(text, bigint, text, text, text) to anon;
grant execute on function public.fretado_token_existe(text, text) to anon;
-- Motorista (as funções conferem o perfil por dentro)
grant execute on function public.fretado_motorista_viagens() to authenticated;
grant execute on function public.fretado_registrar_presenca(text, bigint, bigint, text) to authenticated;
grant execute on function public.fretado_presenca_manual(bigint, bigint, bigint, text) to authenticated;
grant execute on function public.fretado_buscar_participantes(bigint, bigint, text) to authenticated;

-- Funções internas do schema app: ninguém de fora chama direto
revoke all on function app.viagem_aberta(bigint, bigint) from public, anon, authenticated;
revoke all on function app.descricao_viagem(bigint) from public, anon, authenticated;
revoke all on function app.exigir_embarque() from public, anon, authenticated;
revoke all on function app.contagem_viagem(bigint, bigint, text) from public, anon, authenticated;
