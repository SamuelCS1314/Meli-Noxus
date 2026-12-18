import React from 'react';
import { Navbar, Button } from 'react-bootstrap';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, CalendarPlus, Users, Briefcase } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import BuscaGlobal from './BuscaGlobal';
import logo from '../assets/mercado-livre-logo.png';

// Ícones de acesso rápido com o total de cada módulo (de /api/contagens)
const ATALHOS = [
  { to: '/eventos', icon: CalendarPlus, chave: 'eventos', titulo: 'Eventos cadastrados' },
  { to: '/candidatos?aba=leads', icon: Users, chave: 'leads', titulo: 'Leads' },
  { to: '/parceiros', icon: Briefcase, chave: 'parceiros', titulo: 'Parceiros ativos' },
];

export default function Topbar({ searchTerm, onSearchChange, contagens }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <Navbar className="ta-topbar d-flex justify-content-between align-items-center gap-3">
      <Link to="/dashboard" className="ta-brand">
        <span className="ta-logo-badge">
          <img src={logo} alt="" height={56} />
        </span>
        <span>
          mercado
          <br />
          livre
        </span>
      </Link>

      <BuscaGlobal termo={searchTerm} onTermoChange={onSearchChange} />

      <div className="d-flex align-items-center gap-2">
        <div className="ta-atalhos d-none d-md-flex">
          {ATALHOS.map(({ to, icon: Icon, chave, titulo }) => {
            const total = contagens?.[chave];
            return (
              <Link key={chave} to={to} className="ta-atalho" title={total != null ? `${titulo}: ${total}` : titulo}
                aria-label={total != null ? `${titulo}: ${total}` : titulo}>
                <Icon size={18} />
                {total != null && <span className="ta-badge ta-badge-flutuante">{total > 99 ? '99+' : total}</span>}
              </Link>
            );
          })}
        </div>
        <div className="ta-topbar-subtitle d-none d-xl-block">{user?.nome || 'TA Ops • Talent Attraction'}</div>
        <Button size="sm" variant="outline-dark" onClick={handleLogout}
          className="d-flex align-items-center gap-1 fw-semibold" title="Sair do sistema">
          <LogOut size={15} />
          <span className="d-none d-sm-inline">Sair</span>
        </Button>
      </div>
    </Navbar>
  );
}
