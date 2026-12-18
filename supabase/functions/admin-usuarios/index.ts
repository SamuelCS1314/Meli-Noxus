// Edge Function: admin-usuarios
// Operações que exigem a Service Role Key (convite, banir, excluir conta do Auth).
// A chave existe só aqui, no servidor do Supabase. Quem chama precisa ser ADMIN ativo.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const BAN_INDEFINIDO = "876000h"; // ~100 anos

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const erro = (status: number, detail: string) => json(status, { detail });

async function exigirAdmin(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: u } = await admin
    .from("usuarios")
    .select("id_usuario, adm, ativo, perfis(codigo)")
    .eq("auth_id", data.user.id)
    .maybeSingle();
  // deno-lint-ignore no-explicit-any
  const codigo = (u as any)?.perfis?.codigo;
  if (!u || !u.ativo || !(u.adm || codigo === "admin")) return null;
  return u;
}

async function buscarUsuario(id_usuario: number) {
  const { data } = await admin
    .from("usuarios")
    .select("id_usuario, auth_id, login, ativo, senha_definida")
    .eq("id_usuario", id_usuario)
    .maybeSingle();
  return data;
}

// Gera o link de acesso SEM enviar e-mail (não conta no limite de e-mails do Supabase).
// Conta nova ou sem confirmar: link de convite. Conta já confirmada: link de redefinição.
async function gerarLink(email: string, redirectTo?: string, nome?: string) {
  const convite = await admin.auth.admin.generateLink({
    type: "invite",
    email,
    options: { redirectTo, ...(nome ? { data: { nome } } : {}) },
  });
  if (!convite.error) return { ...convite, tipo: "convite" as const };
  if (!/already|registered|exists/i.test(convite.error.message)) return { ...convite, tipo: "convite" as const };
  const rec = await admin.auth.admin.generateLink({ type: "recovery", email, options: { redirectTo } });
  return { ...rec, tipo: "redefinicao" as const };
}

// Link para a página do site com o token (não o /verify do Supabase): o token só é gasto
// quando a pessoa clica em "Continuar", e não quando um app abre a pré-visualização do link.
// deno-lint-ignore no-explicit-any
function linkDoSite(dados: any, tipo: "convite" | "redefinicao", redirectTo?: string) {
  const hash = dados?.properties?.hashed_token;
  if (!redirectTo || !hash) return dados?.properties?.action_link ?? null;
  const url = new URL(redirectTo);
  url.searchParams.set("token_hash", hash);
  url.searchParams.set("type", tipo === "convite" ? "invite" : "recovery");
  return url.toString();
}

// Falha ao ENVIAR o e-mail (limite, SMTP fora do ar, senha do SMTP errada...).
// Nesses casos o admin recebe o link para repassar, em vez de um erro.
const JA_EXISTE = /already|registered|exists/i;
const falhaEnvio = (status?: number, msg = "") =>
  !JA_EXISTE.test(msg) && (status === 429 || (status ?? 0) >= 500 || /rate limit|smtp|sending|mail|535/i.test(msg));

Deno.serve(async (req) => {
  if (req.method !== "POST") return erro(405, "Use POST.");

  const eu = await exigirAdmin(req);
  if (!eu) return erro(403, "Somente administradores podem gerenciar usuários.");

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return erro(400, "JSON inválido.");
  }
  const acao = String(body.acao || "");
  const redirectTo = typeof body.redirect_to === "string" ? body.redirect_to : undefined;

  // ---------- CONVIDAR ----------
  if (acao === "convidar") {
    const email = String(body.email || "").trim().toLowerCase();
    const id_perfil = Number(body.id_perfil);
    const nome = String(body.nome || "").trim() || email.split("@")[0];
    if (!EMAIL_RE.test(email)) return erro(422, "E-mail inválido.");
    if (!Number.isInteger(id_perfil)) return erro(422, "Selecione um perfil de acesso.");

    const { data: perfil } = await admin.from("perfis").select("codigo").eq("id_perfil", id_perfil).maybeSingle();
    if (!perfil) return erro(422, "Perfil de acesso inválido.");

    const { data: existente } = await admin
      .from("usuarios").select("id_usuario, auth_id").ilike("login", email).maybeSingle();
    if (existente?.auth_id) return erro(409, "Já existe um usuário com este e-mail.");

    let link: string | null = null;
    let { data: convite, error } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo,
      data: { nome },
    });
    if (error && falhaEnvio(error.status, error.message)) {
      // Limite de e-mails atingido: cria a conta mesmo assim e devolve o link para o admin repassar
      const r = await gerarLink(email, redirectTo, nome);
      error = r.error;
      if (!r.error) {
        convite = { user: r.data.user };
        link = linkDoSite(r.data, r.tipo, redirectTo);
      }
    }
    if (error || !convite?.user) {
      const msg = error && /already|registered|exists/i.test(error.message)
        ? "Já existe uma conta com este e-mail."
        : `Não foi possível enviar o convite: ${error?.message ?? "erro desconhecido"}`;
      return erro(error?.status === 429 ? 429 : 409, msg);
    }

    // O trigger app.handle_new_user já criou/vinculou a linha; completa os dados
    const { data: linha, error: e2 } = await admin
      .from("usuarios")
      .update({
        nome,
        login: email,
        id_perfil,
        adm: perfil.codigo === "admin",
        ativo: true,
        senha_definida: false,
      })
      .eq("auth_id", convite.user.id)
      .select("id_usuario")
      .single();
    if (e2) return erro(500, `Conta criada, mas falhou ao salvar o cadastro: ${e2.message}`);
    return json(201, { id_usuario: linha.id_usuario, email, status: "Pendente", link });
  }

  // Ações sobre um usuário existente
  const id_usuario = Number(body.id_usuario);
  if (!Number.isInteger(id_usuario)) return erro(422, "id_usuario inválido.");
  const alvo = await buscarUsuario(id_usuario);
  if (!alvo) return erro(404, "Usuário não encontrado.");
  const ehVoceMesmo = alvo.id_usuario === eu.id_usuario;

  // ---------- REENVIAR CONVITE / ENVIAR ACESSO ----------
  if (acao === "reenviar") {
    // E-mail não saiu: gera o link para o admin repassar
    const comLink = async () => {
      const { data, error, tipo } = await gerarLink(alvo.login, redirectTo);
      if (error) return erro(400, `Não foi possível enviar nem gerar o link: ${error.message}`);
      await admin.from("usuarios")
        .update({ ativo: true, ...(alvo.auth_id ? {} : { auth_id: data.user.id, senha_definida: false }) })
        .eq("id_usuario", id_usuario);
      return json(200, { ok: true, tipo, link: linkDoSite(data, tipo, redirectTo), motivo: "falha_email" });
    };
    if (!alvo.auth_id || !alvo.senha_definida) {
      // Sem conta ainda (cadastro antigo) ou convite pendente: (re)envia convite
      const { error } = await admin.auth.admin.inviteUserByEmail(alvo.login, { redirectTo });
      if (!error) {
        await admin.from("usuarios").update({ senha_definida: false, ativo: true }).eq("id_usuario", id_usuario);
        return json(200, { ok: true, tipo: "convite" });
      }
      if (falhaEnvio(error.status, error.message)) return await comLink();
      if (!JA_EXISTE.test(error.message)) return erro(400, `Falha ao reenviar: ${error.message}`);
    }
    // Conta já confirmada: envia link de redefinição de senha
    const { error } = await admin.auth.resetPasswordForEmail(alvo.login, { redirectTo });
    if (error) {
      if (falhaEnvio(error.status, error.message)) return await comLink();
      return erro(400, `Falha ao enviar link: ${error.message}`);
    }
    return json(200, { ok: true, tipo: "redefinicao" });
  }

  // ---------- GERAR LINK DE ACESSO (sem e-mail) ----------
  if (acao === "gerar_link") {
    const { data, error, tipo } = await gerarLink(alvo.login, redirectTo);
    if (error) return erro(400, `Não foi possível gerar o link: ${error.message}`);
    await admin.from("usuarios")
      .update({ ativo: true, ...(alvo.auth_id ? {} : { auth_id: data.user.id, senha_definida: false }) })
      .eq("id_usuario", id_usuario);
    return json(200, { ok: true, tipo, link: linkDoSite(data, tipo, redirectTo) });
  }

  // ---------- DESATIVAR / REATIVAR ----------
  if (acao === "desativar" || acao === "reativar") {
    if (ehVoceMesmo) return erro(400, "Você não pode desativar a sua própria conta.");
    const ativar = acao === "reativar";
    if (alvo.auth_id) {
      const { error } = await admin.auth.admin.updateUserById(alvo.auth_id, {
        ban_duration: ativar ? "none" : BAN_INDEFINIDO,
      });
      if (error) return erro(400, `Falha no Auth: ${error.message}`);
    }
    await admin.from("usuarios").update({ ativo: ativar }).eq("id_usuario", id_usuario);
    return json(200, { ok: true, ativo: ativar });
  }

  // ---------- EXCLUIR ----------
  if (acao === "excluir") {
    if (ehVoceMesmo) return erro(400, "Você não pode excluir a sua própria conta.");
    const { count } = await admin
      .from("eventos").select("id_evento", { count: "exact", head: true }).eq("criado_por", id_usuario);
    if ((count ?? 0) > 0) {
      return erro(409, `Este usuário criou ${count} evento(s) e não pode ser excluído. Desative a conta.`);
    }
    if (alvo.auth_id) {
      // Apagar no Auth apaga em cascata a linha de public.usuarios e eventos_responsaveis
      const { error } = await admin.auth.admin.deleteUser(alvo.auth_id);
      if (error) return erro(400, `Falha ao excluir no Auth: ${error.message}`);
    } else {
      const { error } = await admin.from("usuarios").delete().eq("id_usuario", id_usuario);
      if (error) return erro(400, `Falha ao excluir: ${error.message}`);
    }
    return json(200, { ok: true });
  }

  return erro(400, "Ação desconhecida.");
});
