import React, { useEffect } from 'react';
import { MapContainer, TileLayer, CircleMarker, Popup, Tooltip, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

// Cor do marcador = cobertura da região do local (mesmas categorias da tabela)
export const COR_COBERTURA = { Atendida: '#16A34A', Saturada: '#F2A600', Potencial: '#3483FA', 'Sem região': '#94A3B8' };

const CENTRO_BRASIL = [-15.8, -47.9];

function Enquadrar({ pontos }) {
  const map = useMap();
  useEffect(() => {
    if (pontos.length === 1) map.setView(pontos[0], 11);
    else if (pontos.length > 1) map.fitBounds(pontos, { padding: [40, 40], maxZoom: 12 });
  }, [map, pontos]);
  return null;
}

/**
 * locais:  [{ id_local, nome, endereco, cidade, estado, latitude, longitude, cobertura, regiao, total_eventos }]
 * regioes: [{ id, regiao, status, total_locais, eventos_realizados, eventos_futuros, centro: [lat, lng] }]
 *          Cada região aparece como um círculo na cor da cobertura, mesmo sem locais (ex.: regiões em potencial).
 */
export default function MapaCobertura({ locais, regioes = [], selecionado, onSelecionar, onSelecionarRegiao }) {
  const comCoordenadas = locais.filter((l) => l.latitude != null && l.longitude != null);
  const regioesNoMapa = regioes.filter((r) => r.centro);
  const pontos = [
    ...comCoordenadas.map((l) => [Number(l.latitude), Number(l.longitude)]),
    ...regioesNoMapa.map((r) => r.centro),
  ];
  const chave = pontos.map((p) => p.join(',')).join('|'); // reenquadra só quando os pontos mudam

  return (
    <div className="ta-mapa">
      <MapContainer center={CENTRO_BRASIL} zoom={4} scrollWheelZoom={false} style={{ height: '100%', width: '100%' }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Enquadrar key={chave} pontos={pontos} />

        {/* Regiões: círculo grande e translúcido, por baixo dos locais */}
        {regioesNoMapa.map((r) => {
          const cor = COR_COBERTURA[r.status] || COR_COBERTURA['Sem região'];
          return (
            <CircleMarker
              key={`regiao-${r.id}`}
              center={r.centro}
              radius={24}
              pathOptions={{ color: cor, weight: 2, dashArray: r.status === 'Potencial' ? '6 5' : undefined, fillColor: cor, fillOpacity: 0.18 }}
              eventHandlers={{ click: () => onSelecionarRegiao?.(r.regiao) }}
            >
              <Tooltip direction="top" offset={[0, -20]}>
                <strong>{r.regiao}</strong> · {r.status}
                <br />
                {r.total_locais} local(is) · {r.eventos_realizados} realizado(s) / {r.eventos_futuros} ativo(s)
                {r.centroAproximado && <><br /><em>Posição aproximada pelo nome da região</em></>}
              </Tooltip>
            </CircleMarker>
          );
        })}

        {/* Locais: ponto sólido */}
        {comCoordenadas.map((l) => {
          const ativo = selecionado === l.id_local;
          return (
            <CircleMarker
              key={l.id_local}
              center={[Number(l.latitude), Number(l.longitude)]}
              radius={ativo ? 11 : 8}
              pathOptions={{
                color: '#FFFFFF', weight: 2, fillOpacity: 0.95,
                fillColor: COR_COBERTURA[l.cobertura] || COR_COBERTURA['Sem região'],
              }}
              eventHandlers={{ click: () => onSelecionar?.(l.id_local) }}
            >
              <Popup>
                <strong>{l.nome}</strong>
                <br />
                {l.endereco} — {l.cidade}/{l.estado}
                <br />
                {l.regiao || 'Sem região'} · {l.cobertura}
                <br />
                {l.total_eventos} evento(s)
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>
      {pontos.length === 0 && (
        <div className="ta-mapa-vazio">Nenhuma região ou local com posição no mapa para os filtros atuais.</div>
      )}
    </div>
  );
}
