import React from 'react';
import { Card, Container } from 'react-bootstrap';
import { CabecalhoPublico } from './CadastroFretado';
import { POLITICA_VERSAO, formatarDataBr } from '../utils/fretado';

// Preencha no .env (ou nas variáveis da Vercel). Enquanto estiver vazio, a página mostra o aviso em vermelho.
const CONTROLADOR = import.meta.env.VITE_PRIVACIDADE_CONTROLADOR || '';
const CONTATO = import.meta.env.VITE_PRIVACIDADE_CONTATO || '';

const Pendente = ({ children }) => <mark className="ta-pub-pendente">[{children}]</mark>;

export default function PoliticaPrivacidade() {
  const empresa = CONTROLADOR || <Pendente>PREENCHER: nome da empresa responsável</Pendente>;
  const contato = CONTATO
    ? <a href={`mailto:${CONTATO}`}>{CONTATO}</a>
    : <Pendente>PREENCHER: e-mail do encarregado (DPO)</Pendente>;

  return (
    <div className="ta-pub">
      <CabecalhoPublico />
      <Container className="ta-pub-container">
        <Card className="ta-pub-card">
          <Card.Body className="ta-pub-politica">
            <h1 className="ta-pub-titulo">Política de privacidade do fretado</h1>
            <p className="text-muted">Versão de {formatarDataBr(POLITICA_VERSAO)}</p>

            <h2>Quem cuida dos seus dados</h2>
            <p>{empresa}, que organiza o evento e o transporte.</p>

            <h2>Quais dados pedimos</h2>
            <p>Nome completo, CPF, celular com WhatsApp, e-mail (se você quiser informar) e o ponto de embarque.</p>

            <h2>Para que usamos</h2>
            <ul>
              <li>Confirmar sua vaga no fretado e enviar seu QR Code pelo WhatsApp.</li>
              <li>Registrar sua presença no embarque, na ida e na volta.</li>
              <li>Evitar cadastros repetidos (por isso pedimos o CPF).</li>
              <li>Registrar sua participação no evento e manter contato sobre oportunidades relacionadas a ele.</li>
            </ul>

            <h2>Com quem compartilhamos</h2>
            <p>
              Só com os serviços necessários para o transporte funcionar: o sistema que guarda os dados, a ferramenta
              que envia a mensagem pelo WhatsApp e o motorista, que vê apenas o seu nome e o ponto de embarque.
              Não vendemos seus dados.
            </p>

            <h2>O QR Code</h2>
            <p>O QR Code tem só um código aleatório. Ele não mostra seu nome, CPF nem telefone. Não compartilhe a imagem com outras pessoas.</p>

            <h2>Por quanto tempo guardamos</h2>
            <p>Pelo tempo necessário para o evento e para cumprir obrigações legais. Depois, os dados são apagados ou anonimizados.</p>

            <h2>Seus direitos</h2>
            <p>
              Você pode pedir a qualquer momento para ver, corrigir ou apagar seus dados, ou retirar o seu consentimento.
              Fale com o encarregado de dados: {contato}.
            </p>
            <p className="mb-0">
              Base legal: consentimento (art. 7º, I, da Lei 13.709/2018, LGPD), dado ao marcar a caixa no cadastro.
            </p>
          </Card.Body>
        </Card>
      </Container>
    </div>
  );
}
