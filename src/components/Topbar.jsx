import React from 'react';
import { Navbar, Form, Button } from 'react-bootstrap';
import { Link, useNavigate } from 'react-router-dom';
import {  LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import logo from "../assets/mercado-livre-logo.png"

export default function Topbar({ searchTerm, onSearchChange }) {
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

      <Form className="ta-search-wrapper d-none d-md-block">
        <Form.Control
          type="search"
          className="ta-search-input"
          placeholder="Buscar evento, parceiro, região ou candidato"
          value={searchTerm}
          onChange={(e) => onSearchChange(e.target.value)}
          aria-label="Buscar evento, parceiro, região ou candidato"
        />
      </Form>

      <div className="d-flex align-items-center gap-3">
        <div className="ta-topbar-subtitle d-none sm-block">
          {user?.nome || 'TA Ops • Talent Attraction'}
        </div>
        <Button
          size="sm"
          variant="outline-dark"
          onClick={handleLogout}
          className="d-flex align-items-center gap-1 fw-semibold"
          title="Sair do sistema"
        >
          <LogOut size={15} />
          <span>Sair</span>
        </Button>
      </div>
    </Navbar>
  );
}