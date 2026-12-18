# Teste completo da TA Hub API com o SEU login do Supabase.
# Uso (com a API rodando na porta 8000):   .\testar-api.ps1
# Cria um evento de teste, confere o criado_por e apaga o evento no final.

$ErrorActionPreference = 'Stop'
$base = 'http://localhost:8000/api'
$ok = 0; $falhas = 0

function Passo($nome, [scriptblock]$acao) {
    try {
        $r = & $acao
        Write-Host "[OK]    $nome" -ForegroundColor Green
        if ($r) { Write-Host "        $r" -ForegroundColor DarkGray }
        $script:ok++
    } catch {
        Write-Host "[FALHA] $nome -> $($_.Exception.Message)" -ForegroundColor Red
        if ($_.ErrorDetails.Message) { Write-Host "        $($_.ErrorDetails.Message)" -ForegroundColor DarkGray }
        $script:falhas++
    }
}

$email = Read-Host 'E-mail do Supabase'
$senhaSegura = Read-Host 'Senha' -AsSecureString
$senha = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($senhaSegura))

$sessao = $null
Passo 'Login (POST /auth/login)' {
    $body = @{ email = $email; senha = $senha } | ConvertTo-Json
    $script:sessao = Invoke-RestMethod "$base/auth/login" -Method Post -ContentType 'application/json; charset=utf-8' -Body $body
    "$($sessao.nome) | perfil: $($sessao.perfil) | ativo: $($sessao.ativo)"
}
$senha = $null
if (-not $sessao) { Write-Host 'Sem login, parando.' -ForegroundColor Red; exit 1 }

$h = @{ Authorization = "Bearer $($sessao.token)" }

Passo 'Renovar sessão (POST /auth/refresh)' {
    $body = @{ refresh_token = $sessao.refresh_token } | ConvertTo-Json
    $n = Invoke-RestMethod "$base/auth/refresh" -Method Post -ContentType 'application/json' -Body $body
    $script:h = @{ Authorization = "Bearer $($n.token)" }
    'token renovado'
}

Passo 'Dashboard (GET /dashboard)' {
    $d = Invoke-RestMethod "$base/dashboard" -Headers $h
    "realizados=$($d.eventos_realizados) futuros=$($d.eventos_futuros) leads=$($d.leads_gerados) presenciais=$($d.canais_atracao.presenciais) online=$($d.canais_atracao.online)"
}

$opcoes = $null
Passo 'Opções dos formulários (GET /opcoes)' {
    $script:opcoes = Invoke-RestMethod "$base/opcoes" -Headers $h
    "status=$($opcoes.status.Count) locais=$($opcoes.locais.Count) usuarios=$($opcoes.usuarios.Count) instituicoes=$($opcoes.instituicoes.Count)"
}

Passo 'Lista de eventos (GET /eventos)' { "$(@(Invoke-RestMethod "$base/eventos" -Headers $h).Count) eventos" }
Passo 'Regiões (GET /regioes)' { "$(@(Invoke-RestMethod "$base/regioes" -Headers $h).Count) regiões" }
Passo 'Candidatos (GET /candidatos)' { "$(@(Invoke-RestMethod "$base/candidatos" -Headers $h).Count) candidatos" }

$novo = $null
Passo 'Criar evento de teste (POST /eventos)' {
    $body = @{
        nome             = 'TESTE API - pode apagar'
        data_evento      = (Get-Date).AddDays(10).ToString('yyyy-MM-dd')
        id_status        = $opcoes.status[0].id_status
        id_local         = $opcoes.locais[0].id_local
        quantidade_vagas = 25
        descricao        = 'Criado pelo testar-api.ps1'
        responsaveis     = @($opcoes.usuarios[0].id_usuario)
        instituicoes     = @($opcoes.instituicoes[0].id_instituicao)
    } | ConvertTo-Json
    $script:novo = Invoke-RestMethod "$base/eventos" -Method Post -Headers $h -ContentType 'application/json; charset=utf-8' -Body $body
    "id_evento=$($novo.id_evento)"
}

if ($novo) {
    Passo 'criado_por preenchido com o seu usuário' {
        if (-not $novo.criado_por) { throw 'criado_por veio vazio' }
        "criado_por=$($novo.criado_por)"
    }
    Passo 'Evento aparece com responsável e instituição (GET /eventos)' {
        $e = @(Invoke-RestMethod "$base/eventos" -Headers $h) | Where-Object { $_.id_evento -eq $novo.id_evento }
        if (-not $e) { throw 'evento não encontrado na lista' }
        "$($e.status) | $($e.local_nome) | resp: $($e.responsaveis) | inst: $($e.instituicoes)"
    }
    Passo 'Editar evento (PATCH /eventos/{id})' {
        $u = Invoke-RestMethod "$base/eventos/$($novo.id_evento)" -Method Patch -Headers $h -ContentType 'application/json' -Body '{"quantidade_vagas": 40}'
        "vagas=$($u.quantidade_vagas)"
    }
    Passo 'Apagar evento de teste (DELETE /eventos/{id})' {
        Invoke-RestMethod "$base/eventos/$($novo.id_evento)" -Method Delete -Headers $h | Out-Null
        'apagado'
    }
}

Passo 'Rota protegida recusa sem token' {
    $codigo = 200
    try { Invoke-RestMethod "$base/eventos" | Out-Null }
    catch { $codigo = [int]$_.Exception.Response.StatusCode }
    if ($codigo -ne 401) { throw "esperava 401, veio $codigo" }
    '401 como esperado'
}

Write-Host ''
Write-Host "Resultado: $ok OK, $falhas falha(s)" -ForegroundColor $(if ($falhas) { 'Red' } else { 'Green' })
