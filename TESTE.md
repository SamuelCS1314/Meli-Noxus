# Como testar o TA Hub (front + API + Supabase)

## 1. Subir a API (terminal 1)

```powershell
cd C:\Denis_atualizado\Meli-Noxus
.\.venv\Scripts\python.exe -m uvicorn Api:app --reload --port 8000
```

Abra http://localhost:8000/docs: é a documentação interativa da API (Swagger).

> Se a pasta `.venv` não existir (outro computador):
> `python -m venv .venv` e depois `.\.venv\Scripts\pip install -r requirements.txt`

## 2. Subir o front (terminal 2)

```powershell
cd C:\Denis_atualizado\Meli-Noxus
npm run dev
```

Abra http://localhost:5173.

## 3. Teste automático da API (terminal 3)

```powershell
cd C:\Denis_atualizado\Meli-Noxus
powershell -ExecutionPolicy Bypass -File .\testar-api.ps1
```

O script pede seu e-mail e sua senha do Supabase e testa: login, renovação de sessão,
dashboard, opções, eventos, regiões, candidatos, **criação de evento (com `criado_por`)**,
edição, exclusão e bloqueio sem token. No fim ele mostra `Resultado: X OK, 0 falha(s)`.
O evento de teste é apagado sozinho.

## 4. Roteiro manual no navegador

| Tela | O que fazer | Esperado |
|---|---|---|
| Login | Entrar com e-mail e senha do Supabase | Vai para o Dashboard |
| Login | Senha errada | "E-mail ou senha inválidos." |
| Dashboard | Olhar os cards | Números reais (eventos futuros, leads, presenciais/online) |
| Novo evento | Ver os selects | Status, locais, responsáveis e instituições vindos do banco |
| Novo evento | Preencher e salvar | Mensagem verde; o evento aparece no Supabase com `criado_por` |
| Locais e regiões | Usar os filtros e a busca do topo | 15 regiões, filtrando por status e parceiro |
| Logout / F5 | Recarregar a página | Continua logado; o token é renovado sozinho |

Para conferir no Supabase (SQL Editor):

```sql
select id_evento, nome, criado_por, criado_em from eventos order by id_evento desc limit 5;
```

## Quem consegue fazer o quê (RLS)

- **admin, talent_attraction, ta_ops**: leem e criam/editam eventos.
- **online, pcd, divulgacao**: só leem.
- **Usuário sem cadastro ativo em `public.usuarios`**: faz login, mas não vê dados.
  Para liberar, ative o usuário em `usuarios.ativo` e escolha o perfil dele.

---

## 5. Gerenciamento de usuários (somente admin)

**Antes do primeiro convite, faça uma vez no painel do Supabase** (Authentication):

1. **URL Configuration → Redirect URLs**: adicione `http://localhost:5173/definir-senha`
   (e o endereço do site em produção, quando publicar, por exemplo `https://seusite.vercel.app/definir-senha`).
2. **E-mails**: o envio padrão do Supabase **só entrega para e-mails da sua equipe no Supabase** e tem limite
   de poucos e-mails por hora. Para convidar qualquer pessoa, configure um SMTP próprio
   (Authentication → Emails → SMTP Settings: Resend, Brevo, Gmail etc.).
3. Recomendado: **Sign In / Providers → Email → desligar "Allow new users to sign up"**, para que só convidados entrem.

| Teste | Esperado |
|---|---|
| Menu "Gerenciamento de usuários" | Aparece só para administradores |
| Usuário comum digitando `/usuarios` no endereço | Volta para o Dashboard |
| Adicionar usuário com e-mail inválido / já cadastrado | Mensagem de erro, nada é criado |
| Adicionar usuário com e-mail + perfil | "Convite enviado"; aparece como **Pendente** |
| Abrir o link do e-mail | Tela "Defina sua senha" |
| Salvar a senha | Entra no sistema; o status vira **Ativo** |
| Ícone ✈ (enviar) em um Pendente | Reenvia o convite |
| Ícone ✈ em um Ativo | Envia link para redefinir a senha |
| Desativar | Status **Desativado**; a pessoa não consegue mais entrar |
| Reativar | Volta a entrar |
| Excluir quem já criou eventos | Recusa e sugere desativar |
| Desativar / excluir / tirar o próprio admin | Recusado |
| Login → "Esqueci minha senha" | Mensagem de envio; o link abre "Redefinir senha" |

## 6. Status dos eventos

Em **Eventos → Eventos cadastrados**, cada evento tem um botão colorido:
Planejado (azul), Confirmado (verde), Em andamento (amarelo), Realizado (roxo), Adiado (laranja), Cancelado (vermelho).

Clique no botão e escolha outro status: ele muda na hora e já fica salvo no Supabase.
Aperte F5 para conferir que continuou. Perfis que só leem (Online, PCD, Divulgação) veem o botão sem poder alterar.

## 7. Eventos com vários responsáveis
1. Em **Eventos**, no campo **Responsáveis**, marque duas ou mais pessoas (dá para buscar pelo nome). Faça o mesmo com instituições e parceiros, se quiser.
2. Salve. Na lista, a coluna Responsáveis mostra todos os nomes.
3. Clique no lápis de um evento: o formulário volta para cima em modo **Editar evento**, já com todos os responsáveis vinculados. Tire ou acrescente alguém e clique **Salvar alterações**.
4. O olho abre os detalhes do evento.

## 8. Responsáveis (somente admin)
- Menu **Responsáveis**: **Adicionar responsável** (nome, e-mail, área). E-mail repetido é bloqueado.
- Editar (lápis), desativar e reativar. Uma pessoa desativada some da seleção de eventos.
- Administradores aparecem na lista, mas são geridos em **Gerenciamento de usuários**.

## 9. Candidatos, leads, parceiros e projetos
- **Candidatos e leads**, com as abas Candidatos e Leads. Você pode adicionar, editar e ver detalhes (com as inscrições). A seta verde converte um lead em candidato e o ícone amarelo marca como **Descartado**. A lixeira só aparece para o admin, e a exclusão é bloqueada se houver inscrições.
- **Parceiros e projetos**, com as abas Parceiros e Projetos. Você pode adicionar, editar, ver detalhes e vincular projetos a parceiros. Parceiros podem ser desativados e reativados; projetos são desativados como **Cancelado**.
- Validações: CPF com 11 dígitos, e-mail ou CPF repetido, nome de parceiro ou projeto repetido, e término antes do início.

## 10. Dashboard, badges e pesquisa
- **Dashboard**: filtros de período, região e status. Clique numa fatia de status ou numa barra de região para filtrar, e nos cartões para abrir a lista correspondente. Todos os números vêm do Supabase.
- **Badges**: os números no menu e nos ícones do topo mudam sozinhos quando você salva algo, e são conferidos a cada minuto.
- **Pesquisa** (topo): digite "sao" ou "feira". Os resultados aparecem agrupados (eventos, parcerias, regiões, candidatos), com ou sem acento. Clique para abrir o registro. O X limpa a pesquisa e Esc fecha a lista.

## 11. Locais e regiões
- O **mapa** mostra cada local cadastrado com coordenadas, colorido pela cobertura da região. A legenda mostra quantas regiões há em cada situação.
- Clique numa região da tabela para filtrar o mapa e a lista de locais (clique de novo para tirar o filtro).
- **Adicionar local**: nome, endereço, cidade, UF, CEP, região e, opcionalmente, latitude e longitude para aparecer no mapa. O mesmo endereço na mesma cidade é bloqueado. Um local com eventos não pode ser excluído.
- **Nova região** e editar região (lápis na tabela). Nome repetido na mesma UF é bloqueado.
- A cobertura agora conta todos os eventos ativos (planejado, confirmado, em andamento, adiado) e os realizados.

## 12. Cadastro rápido no evento
- Em **Eventos**, ao lado de **Local**, use **+ Novo local**. O local é criado e já fica selecionado no evento.
- Ao lado de **Responsáveis**, use **+ Novo responsável** (só aparece para o admin). A pessoa é criada e já entra na lista de responsáveis do evento.

## 13. Fretado com QR Code
Roteiro completo, com celulares reais, em **docs/FRETADO.md → seção 8**. Resumo:
1. Abra `/cadastro-fretado/1/1` no celular e cadastre seu número: chega o QR Code no WhatsApp.
2. Entre com um usuário de perfil **Motorista**: o sistema abre direto a tela de embarque.
3. Escolha a viagem e IDA, e leia o QR: tela verde. Leia de novo: amarela. QR de outra viagem: vermelha.
4. Menu **Fretado (QR Code)**: veja os status do WhatsApp e reenvie os que deram erro.
