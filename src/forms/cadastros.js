// Campos de cadastro compartilhados entre telas (CrudTabela e cadastros rápidos do evento)

export const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'
  .split(' ')
  .map((u) => ({ value: u, label: u }));

// ---------- Local ----------
export const LOCAL_INICIAL = { nome: '', endereco: '', cidade: '', estado: '', cep: '', id_regiao: '', latitude: '', longitude: '' };

export const camposLocal = (regioes) => [
  { nome: 'nome', rotulo: 'Nome do local', obrigatorio: true, placeholder: 'Ex.: Centro de Convenções' },
  { nome: 'cep', rotulo: 'CEP', tipo: 'cep', placeholder: '00000-000', regioes },
  { nome: 'endereco', rotulo: 'Endereço', obrigatorio: true, md: 12, placeholder: 'Rua, número' },
  { nome: 'cidade', rotulo: 'Cidade', obrigatorio: true },
  { nome: 'estado', rotulo: 'UF', tipo: 'select', opcoes: UFS, obrigatorio: true },
  {
    nome: 'id_regiao', rotulo: 'Região', tipo: 'select', md: 12, placeholder: 'Sem região',
    opcoes: regioes.map((r) => ({ value: String(r.id), label: r.regiao })),
    ajuda: 'A região define a cobertura no mapa e nos filtros. Não achou? Crie em Locais e regiões → Nova região.',
  },
  { nome: 'latitude', rotulo: 'Latitude', tipo: 'number', placeholder: 'Ex.: -23.5505', ajuda: 'Preenchida pelo CEP. Pode ajustar à mão.' },
  { nome: 'longitude', rotulo: 'Longitude', tipo: 'number', placeholder: 'Ex.: -46.6333', ajuda: 'Para ajustar: no Google Maps, clique com o botão direito no local e copie as coordenadas.' },
];

const numero = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));

export const corpoLocal = (f) => ({
  nome: f.nome,
  endereco: f.endereco,
  cidade: f.cidade,
  estado: f.estado,
  cep: f.cep || null,
  id_regiao: f.id_regiao ? Number(f.id_regiao) : null,
  latitude: numero(f.latitude),
  longitude: numero(f.longitude),
});

export const localParaFormulario = (l) => ({
  nome: l.nome || '', endereco: l.endereco || '', cidade: l.cidade || '', estado: l.estado || '', cep: l.cep || '',
  id_regiao: l.id_regiao ? String(l.id_regiao) : '', latitude: l.latitude ?? '', longitude: l.longitude ?? '',
});

// ---------- Responsável ----------
export const RESPONSAVEL_INICIAL = { nome: '', email: '', id_perfil: '' };

export const camposResponsavel = (perfis) => [
  { nome: 'nome', rotulo: 'Nome', obrigatorio: true },
  {
    nome: 'email', rotulo: 'E-mail', tipo: 'email', obrigatorio: true,
    desabilitado: (_f, item) => !!item?.tem_acesso,
    ajuda: 'Não pode repetir. Para quem já tem login, o e-mail não é alterado aqui.',
  },
  { nome: 'id_perfil', rotulo: 'Área', tipo: 'select', opcoes: perfis, obrigatorio: true },
];

// perfis vindos de /api/perfis -> opções (sem administrador: esse é criado por convite)
export const opcoesPerfis = (perfis) =>
  perfis.filter((p) => p.codigo !== 'admin').map((p) => ({ value: String(p.id_perfil), label: p.nome }));
