import React from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { LayoutDashboard, CalendarPlus, Users, Briefcase, MapPin, ShieldCheck, UserCog, Bus } from 'lucide-react';

// badge: chave de /api/contagens; titulo explica o número ao passar o mouse
const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/eventos', label: 'Eventos', icon: CalendarPlus, badge: 'eventos', titulo: 'eventos cadastrados' },
  { to: '/candidatos', label: 'Candidatos e leads', icon: Users, badge: 'candidatos', titulo: 'candidatos e leads', extra: 'leads' },
  { to: '/parceiros', label: 'Parceiros e projetos', icon: Briefcase, badge: 'parceiros', titulo: 'parceiros ativos' },
  { to: '/fretado', label: 'Fretado (QR Code)', icon: Bus, somenteCandidatos: true },
  { to: '/locais-regioes', label: 'Locais e regiões', icon: MapPin, badge: 'regioes', titulo: 'regiões' },
  { to: '/responsaveis', label: 'Responsáveis', icon: UserCog, badge: 'responsaveis', titulo: 'responsáveis ativos', somenteAdmin: true },
  { to: '/usuarios', label: 'Gerenciamento de usuários', icon: ShieldCheck, somenteAdmin: true },
];

export default function Sidebar({ contagens }) {
  const { user } = useAuth();
  const itens = NAV_ITEMS.filter((item) => (!item.somenteAdmin || user?.eh_admin)
    && (!item.somenteCandidatos || user?.pode_ver_candidatos));

  return (
    <aside className="ta-sidebar" aria-label="Navegação principal">
      <nav className="d-flex flex-lg-column gap-1">
        {itens.map(({ to, label, icon: Icon, badge, titulo, extra }) => {
          const total = badge && contagens ? contagens[badge] : null;
          const dica = total != null
            ? `${total} ${titulo}${extra && contagens?.[extra] != null ? ` (${contagens[extra]} leads)` : ''}`
            : undefined;
          return (
            <NavLink key={to} to={to} title={dica}
              className={({ isActive }) => `ta-nav-link ${isActive ? 'active' : ''}`}>
              <Icon size={17} />
              <span>{label}</span>
              {total != null && (
                <span className="ta-badge" aria-label={dica}>{total > 999 ? '999+' : total}</span>
              )}
            </NavLink>
          );
        })}
      </nav>
    </aside>
  );
}
