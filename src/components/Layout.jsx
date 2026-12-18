import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import Topbar from './Topbar';
import Sidebar from './Sidebar';
import useContagens from '../hooks/useContagens';

export default function Layout() {
  const [searchTerm, setSearchTerm] = useState('');
  const contagens = useContagens();

  return (
    <div className="min-vh-100 d-flex flex-column">
      <Topbar searchTerm={searchTerm} onSearchChange={setSearchTerm} contagens={contagens} />
      <div className="ta-shell">
        <Sidebar contagens={contagens} />
        <main className="ta-main-content">
          {/* Contexto de busca disponível para todas as rotas filhas */}
          <Outlet context={{ searchTerm }} />
        </main>
      </div>
    </div>
  );
}
