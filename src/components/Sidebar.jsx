import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarPlus,
  Users,
  Briefcase,
  MapPin,
  ShieldCheck,
} from 'lucide-react';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/eventos', label: 'Eventos', icon: CalendarPlus },
  { to: '/candidatos', label: 'Candidatos e leads', icon: Users },
  { to: '/parceiros', label: 'Parceiros e projetos', icon: Briefcase },
  { to: '/locais-regioes', label: 'Locais e regiões', icon: MapPin },
  { to: '/perfis-acessos', label: 'Perfis e acessos', icon: ShieldCheck },
];

export default function Sidebar() {
  return (
    <aside className="ta-sidebar" aria-label="Navegação principal">
      <nav className="d-flex flex-lg-column gap-1">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `ta-nav-link ${isActive ? 'active' : ''}`
            }
          >
            <Icon size={17} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
