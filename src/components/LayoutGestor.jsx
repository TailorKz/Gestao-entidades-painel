import { useState, useEffect, useRef } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Users, LogOut, Wallet, Activity, Music, Send, ArrowLeftRight, Bell, Dumbbell, Menu, X, Landmark, Banknote, Settings, ClipboardCheck, CalendarClock, FileText } from 'lucide-react';
import { SETORES, getSetorAtivo, setSetorAtivo } from '../services/setor';
import { api } from '../services/api';

const heading = { fontFamily: "'Varela Round', sans-serif" };

const fmtDataBR = (iso) => {
  const [, m, d] = String(iso || '').split('-');
  return `${d}/${m}`;
};

const CORES_SETOR = {
  ESPORTE: {
    ativo: 'bg-brand-600 text-white border-brand-600 shadow-sm',
    inativo: 'text-stone-500 hover:text-brand-700 bg-transparent border-transparent',
    icone: 'text-brand-500',
  },
  CULTURA: {
    ativo: 'bg-brand-500 text-white border-brand-500 shadow-sm',
    inativo: 'text-stone-500 hover:text-brand-600 bg-transparent border-transparent',
    icone: 'text-brand-500',
  },
};

export default function LayoutGestor() {
  const location = useLocation();
  const navigate = useNavigate();

  const [menuAberto, setMenuAberto] = useState(false);

  // Pega o nome do gestor salvo no login
  const userName = localStorage.getItem('usuarioNome') || 'Gestor';
  const [setorAtivo, setSetorLocal] = useState(getSetorAtivo());
  const [lembretesHoje, setLembretesHoje] = useState([]);
  const [lembretesProximos, setLembretesProximos] = useState([]);
  const [bellAberto, setBellAberto] = useState(false);
  const bellRef = useRef(null);

  useEffect(() => {
    const carregarLembretes = async () => {
      try {
        const [hoje, proximos] = await Promise.all([
          api.get('/lembretes/hoje'),
          api.get('/lembretes/proximos'),
        ]);
        setLembretesHoje(hoje.data);
        const hojeStr = new Date().toISOString().slice(0, 10);
        setLembretesProximos(proximos.data.filter((l) => l.data > hojeStr));
      } catch {
        setLembretesHoje([]);
        setLembretesProximos([]);
      }
    };
    carregarLembretes();
    window.addEventListener('setor-changed', carregarLembretes);
    return () => window.removeEventListener('setor-changed', carregarLembretes);
  }, []);

  useEffect(() => {
    const aoClicarFora = (e) => {
      if (bellRef.current && !bellRef.current.contains(e.target)) setBellAberto(false);
    };
    document.addEventListener('mousedown', aoClicarFora);
    return () => document.removeEventListener('mousedown', aoClicarFora);
  }, []);

  // Fecha o drawer ao trocar de página
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMenuAberto(false);
  }, [location.pathname]);

  const handleLogout = () => {
    localStorage.clear(); // Limpa a sessão
    navigate('/'); // Manda pro login
  };

  const handleTrocarSetor = (valor) => {
    setSetorLocal(valor);
    setSetorAtivo(valor);
  };

  const ehSuperAdmin = localStorage.getItem('usuarioRole') === 'SUPER_ADMIN';

  const menuItems = [
    { path: '/gestor', label: 'Visão Geral', icon: LayoutDashboard },
    { path: '/prestacoes', label: 'Controle de Parcelas', icon: Wallet },
    { path: '/lancar-despesa', label: 'Lançar Despesa', icon: Send },
    { path: '/painel', label: 'Equipe de Instrutores', icon: Users },
    { path: '/checklist-pagamentos', label: 'Checklist de Pagamentos', icon: ClipboardCheck },
    { path: '/comprovantes', label: 'Comprovantes', icon: Landmark },
    { path: '/emprestimos-eventos', label: 'Empréstimos e Eventos', icon: ArrowLeftRight },
    { path: '/ginasios', label: 'Controle de Ginásios', icon: Dumbbell },
    { path: '/grade-ginasios', label: 'Horários Ginásios', icon: CalendarClock },
    { path: '/prestacao-bancos', label: 'Prestação Bancos', icon: Banknote },
    { path: '/relatorio-cumprimento', label: 'Relatório Cumprimento', icon: FileText },
    ...(ehSuperAdmin ? [{ path: '/acoes-gerr', label: 'Ações GERR', icon: Settings }] : []),
  ];

  const IconeSetor = setorAtivo === 'ESPORTE' ? Activity : Music;
  const nomeDepartamento = setorAtivo === 'ESPORTE' ? 'Departamento de Esporte' : 'Departamento de Cultura';

  const renderSetorButtons = (classe) =>
    SETORES.map((s) => {
      const cfg = CORES_SETOR[s.valor];
      const ativo = setorAtivo === s.valor;
      return (
        <button
          key={s.valor}
          onClick={() => handleTrocarSetor(s.valor)}
          aria-pressed={ativo}
          className={`flex items-center gap-2 ${classe} rounded-full text-xs sm:text-sm font-semibold border transition-all duration-200 ${
            ativo ? cfg.ativo : cfg.inativo
          }`}
        >
          {s.rotulo}
        </button>
      );
    });

  // ===== Itens de navegação reutilizados (sidebar e drawer) =====
  const renderNavItems = (onClickItem) =>
    menuItems.map((item) => {
      const isActive = location.pathname === item.path;
      const Icon = item.icon;
      return (
        <Link
          key={item.path}
          to={item.path}
          onClick={onClickItem}
          aria-current={isActive ? 'page' : undefined}
          className={`flex items-center gap-3 pl-5 pr-0 py-2.5 text-sm font-semibold transition-colors rounded-l-full ${
            isActive
              ? 'bg-white text-brand-700 shadow-sm'
              : 'text-white/80 hover:text-white hover:bg-white/10'
          }`}
        >
          <Icon className="w-4 h-4 shrink-0" /> {item.label}
        </Link>
      );
    });

  return (
    <div className="min-h-screen bg-white flex">
      {/* ===== SIDEBAR FIXA (desktop) ===== */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 z-40 w-64 flex-col bg-gradient-to-b from-brand-600 to-brand-800">
        {/* Marca */}
        <div className="flex items-center gap-3 px-5 pt-6 pb-5 border-b border-white/10">
          <div className="w-11 h-11 rounded-xl bg-white flex items-center justify-center overflow-hidden shrink-0 shadow-sm">
            <img src="/logo-indaci.png" alt="INDACI" className="max-h-8 w-auto object-contain" />
          </div>
          <div className="leading-tight">
            <h1 style={heading} className="text-base text-white">INDACI</h1>
            <p className="text-[10px] font-medium text-white/70">Prestação de Contas</p>
          </div>
        </div>

        {/* Navegação */}
        <nav className="flex-1 overflow-y-auto py-6 space-y-1.5">
          {renderNavItems(undefined)}
        </nav>

        {/* Rodapé com sair */}
        <div className="px-5 py-4 border-t border-white/10 space-y-3">
          <div className="flex items-center gap-2 px-2">
            <IconeSetor className={`w-4 h-4 ${CORES_SETOR[setorAtivo].icone}`} />
            <span className="text-xs text-white/70 truncate">{nomeDepartamento}</span>
          </div>
          <button
            onClick={handleLogout}
            title="Sair do Sistema"
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-semibold text-white/80 hover:text-white hover:bg-white/10 transition-colors"
          >
            <LogOut className="w-4 h-4" /> Sair
          </button>
        </div>
      </aside>

      {/* ===== COLUNA PRINCIPAL (desloca pela sidebar no desktop) ===== */}
      <div className="flex-1 flex flex-col min-h-screen min-w-0 lg:pl-64">
        {/* Topbar enxuta */}
        <header className="sticky top-0 z-30 bg-white border-b border-border">
          <div className="h-16 px-3 sm:px-6 flex items-center justify-between gap-2">
            {/* Esquerda: hambúrguer (mobile) + seletor de setor */}
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                onClick={() => setMenuAberto(true)}
                className="lg:hidden p-2 rounded-lg text-stone-600 hover:bg-card transition-colors"
                title="Abrir menu"
                aria-label="Abrir menu"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-1.5 bg-card border border-border rounded-full p-1">
                {renderSetorButtons('px-3 py-1.5 sm:px-4')}
              </div>
            </div>

            {/* Direita: notificações + usuário */}
            <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
              <div className="relative" ref={bellRef}>
                <button
                  onClick={() => setBellAberto((v) => !v)}
                  title="Lembretes de hoje"
                  aria-label={`Notificações de hoje: ${lembretesHoje.length}`}
                  aria-expanded={bellAberto}
                  className={`relative p-2 rounded-lg transition-colors cursor-pointer ${lembretesHoje.length > 0 ? 'text-amber-600 hover:bg-amber-50' : 'text-stone-400 hover:text-stone-600 hover:bg-card'}`}
                >
                  <Bell className="w-5 h-5" />
                  {lembretesHoje.length > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center px-1 border-2 border-white"
                    >
                      {lembretesHoje.length}
                    </span>
                  )}
                </button>
                <span role="status" className="sr-only">
                  {lembretesHoje.length > 0
                    ? `${lembretesHoje.length} lembrete${lembretesHoje.length > 1 ? 's' : ''} para hoje`
                    : 'Sem lembretes para hoje'}
                </span>
                {bellAberto && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white rounded-2xl border border-border shadow-lg overflow-hidden z-50">
                    <div className="px-4 py-3 border-b border-border bg-card">
                      <p style={heading} className="text-xs font-bold text-stone-700 uppercase tracking-widest">Lembretes de Hoje</p>
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                      {lembretesHoje.length === 0 ? (
                        <p className="px-4 py-4 text-sm text-stone-500 text-center">Nenhum lembrete para hoje.</p>
                      ) : (
                        lembretesHoje.map((l) => (
                          <div key={l.id} className="px-4 py-3 border-b border-cream-100 flex items-start gap-2.5">
                            <span className="mt-0.5 w-2 h-2 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
                            <span className="text-sm text-stone-700">{l.titulo}</span>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="px-4 py-3 border-b border-t border-border bg-card">
                      <p style={heading} className="text-xs font-bold text-stone-700 uppercase tracking-widest">Próximos Dias</p>
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                      {lembretesProximos.length === 0 ? (
                        <p className="px-4 py-4 text-sm text-stone-500 text-center">Nenhum lembrete nos próximos dias.</p>
                      ) : (
                        lembretesProximos.slice(0, 8).map((l) => (
                          <div key={l.id} className="px-4 py-3 border-b border-cream-100 flex items-start gap-2.5">
                            <span className="mt-1 w-10 shrink-0 text-right text-[11px] font-semibold text-stone-400">{fmtDataBR(l.data)}</span>
                            <span className="mt-0.5 w-2 h-2 rounded-full bg-brand-400 shrink-0" aria-hidden="true" />
                            <span className="text-sm text-stone-700">{l.titulo}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center text-xs font-bold">
                  {userName.charAt(0).toUpperCase()}
                </div>
                <span className="hidden md:block text-sm font-semibold text-stone-700">{userName}</span>
              </div>
            </div>
          </div>
        </header>

        {/* Conteúdo principal */}
        <main className="flex-1 bg-white">
          <Outlet />
        </main>
      </div>

      {/* ===== DRAWER MOBILE ===== */}
      {menuAberto && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-stone-900/40" onClick={() => setMenuAberto(false)} aria-hidden="true" />
          <aside className="absolute left-0 top-0 h-full w-72 max-w-[85vw] bg-gradient-to-b from-brand-600 to-brand-800 flex flex-col shadow-xl">
            <div className="flex items-center gap-3 px-5 pt-5 pb-4 border-b border-white/10">
              <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center overflow-hidden shrink-0">
                <img src="/logo-indaci.png" alt="INDACI" className="max-h-7 w-auto object-contain" />
              </div>
              <div className="leading-tight flex-1 min-w-0">
                <h1 style={heading} className="text-base text-white">INDACI</h1>
                <p className="text-[10px] font-medium text-white/70">Prestação de Contas</p>
              </div>
              <button
                onClick={() => setMenuAberto(false)}
                className="p-2 rounded-lg text-white/80 hover:bg-white/10 transition-colors"
                title="Fechar menu"
                aria-label="Fechar menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Seletor de setor no mobile */}
            <div className="flex items-center gap-1.5 bg-white/10 rounded-full p-1 mx-4 my-4 border border-white/15">
              {SETORES.map((s) => {
                const ativo = setorAtivo === s.valor;
                return (
                  <button
                    key={s.valor}
                    onClick={() => handleTrocarSetor(s.valor)}
                    aria-pressed={ativo}
                    className={`flex-1 justify-center flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all duration-200 ${
                      ativo ? 'bg-white text-brand-700 border-white shadow-sm' : 'text-white/70 hover:text-white bg-transparent border-transparent'
                    }`}
                  >
                    {s.rotulo}
                  </button>
                );
              })}
            </div>

            <nav className="flex-1 overflow-y-auto py-2 space-y-1.5">
              {renderNavItems(() => setMenuAberto(false))}
            </nav>

            <div className="px-4 py-4 border-t border-white/10">
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-semibold text-white/80 hover:text-white hover:bg-white/10 transition-colors"
              >
                <LogOut className="w-4 h-4" /> Sair
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
