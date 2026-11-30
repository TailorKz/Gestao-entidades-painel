import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { categoriaQueryParam, getSetorAtivo, selecionarParcela, salvarParcelaLembrada } from '../services/setor';
import { Users, AlertCircle, CheckCircle2, Clock3, TrendingUp, CalendarDays, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Dumbbell, Package, ArrowRight, Loader2 } from 'lucide-react';

import { rotuloMeses } from '../services/meses';

const heading = { fontFamily: "'Varela Round', sans-serif" };

// ===== Utilitários de data (sempre no fuso local, sem toISOString) =====
const pad2 = (n) => String(n).padStart(2, '0');
const isoDeDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const hojeLocal = () => isoDeDate(new Date());
const parseIsoLocal = (iso) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (iso, n) => {
  const d = parseIsoLocal(iso);
  d.setDate(d.getDate() + n);
  return isoDeDate(d);
};
const fmtDataCurta = (iso) => {
  if (!iso) return '—';
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
};
const fmtDataBR = (iso) => {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

const MESES_NOMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const DIA_SEMANA_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const GINASIO_LABELS = { ARTHUR_FRIDRICH: 'Ginásio Arthur Friedrich', POLIESPORTIVO: 'Ginásio Poliesportivo' };

export default function DashboardGestor() {
    const userName = localStorage.getItem('usuarioNome') || 'Gestor';

    const [parcelas, setParcelas] = useState([]);
    const [parcelaSelecionada, setParcelaSelecionada] = useState(null);
    const [resumo, setResumo] = useState(null);
    const [loading, setLoading] = useState(true);

    // Agenda (empréstimos + eventos + grade dos ginásios)
    const [emprestimos, setEmprestimos] = useState([]);
    const [eventos, setEventos] = useState([]);
    const [gradeArthur, setGradeArthur] = useState(null);
    const [gradePoli, setGradePoli] = useState(null);
    const [carregandoAgenda, setCarregandoAgenda] = useState(true);
    const [erroAgenda, setErroAgenda] = useState(false);

    // Calendário
    const hoje = hojeLocal();
    const [dataRef, setDataRef] = useState(() => ({ ano: new Date().getFullYear(), mes: new Date().getMonth() }));
    const [diaSelecionado, setDiaSelecionado] = useState(null);

    // Tabela completa de instrutores pendentes (expandir/recolher)
    const [listaExpandida, setListaExpandida] = useState(false);

    const fetchParcelas = async () => {
        try {
            const res = await api.get('/parcelas', { params: categoriaQueryParam() });
            if (res.data.length > 0) {
                setParcelas(res.data);
                setParcelaSelecionada(prev => selecionarParcela({ parcelas: res.data, atual: prev, setor: getSetorAtivo() }));
            } else {
                setParcelas([]);
                setParcelaSelecionada(null);
                setLoading(false);
            }
        } catch (error) {
            console.error("Erro ao buscar parcelas:", error);
            setLoading(false);
        }
    };

    const carregarAgenda = async () => {
        setCarregandoAgenda(true);
        // 1 request empréstimos + 1 eventos + 2 grades (enum conhecido). Sem loop por item.
        const [emp, ev, g1, g2] = await Promise.allSettled([
            api.get('/emprestimos', { params: categoriaQueryParam() }),
            api.get('/ginasios/grade/eventos'),
            api.get('/ginasios/grade', { params: { ginasio: 'ARTHUR_FRIDRICH' } }),
            api.get('/ginasios/grade', { params: { ginasio: 'POLIESPORTIVO' } }),
        ]);
        setEmprestimos(emp.status === 'fulfilled' ? emp.value.data : []);
        setEventos(ev.status === 'fulfilled' ? ev.value.data : []);
        setGradeArthur(g1.status === 'fulfilled' ? g1.value.data : null);
        setGradePoli(g2.status === 'fulfilled' ? g2.value.data : null);
        setErroAgenda([emp, ev, g1, g2].every(r => r.status === 'rejected'));
        setCarregandoAgenda(false);
    };

    // 1. Carrega as parcelas e a agenda primeiro
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        fetchParcelas();
        carregarAgenda();
    }, []);

    // Recarrega quando o setor global muda
    useEffect(() => {
        const aoMudarSetor = () => { setLoading(true); fetchParcelas(); carregarAgenda(); };
        window.addEventListener('setor-changed', aoMudarSetor);
        return () => window.removeEventListener('setor-changed', aoMudarSetor);
    }, []);

    const carregarResumo = async (parcelaId) => {
        setLoading(true);
        try {
            const res = await api.get(`/dashboard/resumo/${parcelaId}`);
            setResumo(res.data);
        } catch (error) {
            console.error("Erro ao carregar resumo do dashboard:", error);
        } finally {
            setLoading(false);
        }
    };

    // 2. Quando a parcela muda, busca o resumo dela
    useEffect(() => {
        if (parcelaSelecionada) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            carregarResumo(parcelaSelecionada.id);
        }
    }, [parcelaSelecionada]);

    // ===== Derivações da agenda =====

    // Mapa data -> itens (retirada/entrega de empréstimo + eventos por dia do intervalo)
    const marcacoes = useMemo(() => {
        const mapa = new Map();
        const add = (data, item) => {
            if (!data) return;
            if (!mapa.has(data)) mapa.set(data, []);
            mapa.get(data).push({ ...item, data });
        };

        for (const e of emprestimos) {
            const entregue = !!e.dataEntrega;
            add(e.dataRetirada, {
                tipo: 'EMPRESTIMO',
                titulo: e.equipamento,
                subtitulo: `Retirado por ${e.nomeRetirante}`,
                status: entregue ? 'Entregue' : 'Em aberto',
            });
            if (e.dataEntrega) {
                add(e.dataEntrega, {
                    tipo: 'EMPRESTIMO',
                    titulo: e.equipamento,
                    subtitulo: `Entrega de ${e.nomeRetirante}`,
                    status: 'Entregue',
                });
            }
        }

        for (const ev of eventos) {
            const fim = ev.dataFim || ev.dataInicio;
            for (let d = ev.dataInicio; d <= fim; d = addDays(d, 1)) {
                add(d, {
                    tipo: 'EVENTO',
                    titulo: ev.titulo,
                    subtitulo: GINASIO_LABELS[ev.ginasio] || ev.ginasio,
                    hora: ev.horaInicio ? `${ev.horaInicio}–${ev.horaFim}` : 'Dia inteiro',
                });
            }
        }
        return mapa;
    }, [emprestimos, eventos]);

    // Próximos itens (a partir de hoje), para a lista compacta do calendário
    const proximosItens = useMemo(() => {
        const itens = [];
        for (const [data, lista] of marcacoes.entries()) {
            if (data < hoje) continue;
            for (const item of lista) itens.push({ ...item, data });
        }
        itens.sort((a, b) => (a.data === b.data ? (a.hora || '').localeCompare(b.hora || '') : a.data.localeCompare(b.data)));
        return itens.slice(0, 5);
    }, [marcacoes, hoje]);

    const itensDiaSelecionado = useMemo(
        () => (diaSelecionado ? (marcacoes.get(diaSelecionado) || []) : []),
        [diaSelecionado, marcacoes]
    );

    // Grade do calendário mensal (células alinhadas a domingo)
    const celulasCalendario = useMemo(() => {
        const { ano, mes } = dataRef;
        const primeiroDiaSemana = new Date(ano, mes, 1).getDay();
        const qtdDias = new Date(ano, mes + 1, 0).getDate();
        const celulas = [];
        for (let i = 0; i < primeiroDiaSemana; i++) celulas.push(null);
        for (let d = 1; d <= qtdDias; d++) celulas.push(`${ano}-${pad2(mes + 1)}-${pad2(d)}`);
        return celulas;
    }, [dataRef]);

    const mudarMes = (delta) => {
        setDataRef((prev) => {
            let mes = prev.mes + delta;
            let ano = prev.ano;
            if (mes < 0) { mes = 11; ano -= 1; }
            else if (mes > 11) { mes = 0; ano += 1; }
            return { ano, mes };
        });
        setDiaSelecionado(null);
    };

    const temAgenda = emprestimos.length > 0 || eventos.length > 0 || gradeArthur || gradePoli;

    const pendentes = resumo?.listaPendentes || [];
    const esperados = resumo?.pagamentosEsperadosPorInstrutor || 0;

    return (
        <div className="flex flex-col max-w-6xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
            {/* INDICADOR DO SETOR ATIVO */}
            <div className="flex items-center gap-2.5">
                <span className={`w-2.5 h-2.5 rounded-full ${getSetorAtivo() === 'ESPORTE' ? 'bg-brand-500' : 'bg-amber-500'}`} />
                <h2 style={heading} className="text-sm sm:text-base text-stone-700">
                    {getSetorAtivo() === 'ESPORTE' ? 'Departamento de Esporte' : 'Departamento de Cultura'}
                </h2>
            </div>

            {/* SAUDAÇÃO E SELETOR DE PERÍODO */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                    <h1 style={heading} className="text-2xl text-stone-900">
                        Olá, {userName}!
                    </h1>
                    <p className="text-sm text-stone-500 mt-1">
                        Aqui está o resumo das atividades e pendências da equipe.
                    </p>
                </div>

                <div className="bg-card px-4 py-2 rounded-xl border border-border flex items-center gap-3">
                    <CalendarDays className="w-5 h-5 text-brand-700" />
                    <div>
                        <p className="text-[10px] font-bold text-stone-400 uppercase tracking-wider mb-0.5">Analisando Período:</p>
                        <select
                            className="bg-transparent text-stone-800 text-sm font-semibold outline-none cursor-pointer"
                            value={parcelaSelecionada?.id || ''}
                            onChange={(e) => {
                                const p = parcelas.find(x => x.id === e.target.value);
                                setParcelaSelecionada(p);
                                salvarParcelaLembrada(p?.id);
                            }}
                        >
                            {parcelas.map(p => (
                                <option key={p.id} value={p.id}>
                                    {p.categoria === 'ESPORTE' ? 'Esporte' : 'Cultura'} — Parcela 0{p.numero} {rotuloMeses(p.mesesReferencia)}
                                </option>
                            ))}
                            {parcelas.length === 0 && <option>Nenhuma parcela cadastrada</option>}
                        </select>
                    </div>
                </div>
            </div>

            {loading ? (
                <div className="flex justify-center py-20 text-stone-400"><Clock3 className="w-8 h-8 animate-pulse" /></div>
            ) : (
                <>
                    {/* CARDS KPI */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm flex flex-col">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-xs font-bold text-stone-500 uppercase tracking-wider">Equipe Ativa</h3>
                                <div className="p-2 bg-brand-50 rounded-xl"><Users className="w-4 h-4 text-brand-700" /></div>
                            </div>
                            <p style={heading} className="text-3xl text-stone-900">{resumo?.totalInstrutores || 0}</p>
                            <p className="text-xs text-stone-500 mt-2">Instrutores cadastrados</p>
                        </div>

                        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm flex flex-col">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-xs font-bold text-stone-500 uppercase tracking-wider">Pagamentos Pendentes</h3>
                                <div className={`p-2 rounded-xl ${resumo?.instrutoresPendentes > 0 ? 'bg-amber-100' : 'bg-brand-50'}`}>
                                    <Clock3 className={`w-4 h-4 ${resumo?.instrutoresPendentes > 0 ? 'text-amber-600' : 'text-brand-700'}`} />
                                </div>
                            </div>
                            <p style={heading} className="text-3xl text-stone-900">{resumo?.pagamentosFaltantesTotal ?? 0}</p>
                            <p className={`text-xs mt-2 ${resumo?.instrutoresPendentes > 0 ? 'text-amber-700 font-semibold' : 'text-stone-500'}`}>
                                {resumo?.instrutoresPendentes > 0
                                    ? `Faltando em ${resumo.instrutoresPendentes} de ${resumo.totalInstrutores} instrutores`
                                    : 'Todos em dia'}
                            </p>
                        </div>

                        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm flex flex-col">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-xs font-bold text-emerald-600 uppercase tracking-wider">Notas Recebidas</h3>
                                <div className="p-2 bg-emerald-50 rounded-xl"><CheckCircle2 className="w-4 h-4 text-emerald-600" /></div>
                            </div>
                            <p style={heading} className="text-3xl text-stone-900">{resumo?.prestacoesRecebidas || 0}</p>
                            <p className="text-xs text-stone-500 mt-2">Prestações validadas</p>
                        </div>

                        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm flex flex-col">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-xs font-bold text-brand-700 uppercase tracking-wider">Saúde da Parcela</h3>
                                <div className="p-2 bg-brand-50 rounded-xl"><TrendingUp className="w-4 h-4 text-brand-700" /></div>
                            </div>
                            <p style={heading} className="text-3xl text-stone-900">{resumo?.saudeParcela || 0}%</p>
                            <p className="text-xs text-stone-500 mt-2">Do orçamento comprometido</p>
                        </div>
                    </div>

                    {/* LINHA 2: CALENDÁRIO + PRÓXIMAS RESERVAS */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {/* Calendário mensal compacto */}
                        <div className="bg-card border border-border rounded-2xl shadow-sm p-5 flex flex-col">
                            <div className="flex items-center justify-between mb-4">
                                <h3 style={heading} className="text-sm font-bold text-stone-800 flex items-center gap-2">
                                    <CalendarDays className="w-4 h-4 text-brand-600" /> Agenda
                                </h3>
                                <div className="flex items-center gap-1">
                                    <button
                                        onClick={() => mudarMes(-1)}
                                        aria-label="Mês anterior"
                                        className="p-1.5 rounded-lg text-stone-500 hover:bg-white hover:text-brand-700 transition-colors"
                                    >
                                        <ChevronLeft className="w-4 h-4" />
                                    </button>
                                    <span className="text-sm font-bold text-stone-700 min-w-[8.5rem] text-center">
                                        {MESES_NOMES[dataRef.mes]} {dataRef.ano}
                                    </span>
                                    <button
                                        onClick={() => mudarMes(1)}
                                        aria-label="Próximo mês"
                                        className="p-1.5 rounded-lg text-stone-500 hover:bg-white hover:text-brand-700 transition-colors"
                                    >
                                        <ChevronRight className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            <div className="grid grid-cols-7 gap-1 mb-1">
                                {DIA_SEMANA_CURTO.map((d) => (
                                    <span key={d} className="text-center text-[10px] font-bold uppercase text-stone-400 py-1">{d}</span>
                                ))}
                            </div>

                            <div className="grid grid-cols-7 gap-1">
                                {celulasCalendario.map((data, idx) => {
                                    if (!data) return <span key={`v-${idx}`} className="aspect-square" />;
                                    const marcado = (marcacoes.get(data) || []).length;
                                    const ehHoje = data === hoje;
                                    const selecionado = data === diaSelecionado;
                                    return (
                                        <button
                                            key={data}
                                            onClick={() => setDiaSelecionado(selecionado ? null : data)}
                                            aria-label={`${fmtDataBR(data)}${marcado ? `, ${marcado} item(ns)` : ''}`}
                                            aria-current={selecionado ? 'date' : undefined}
                                            className={`relative aspect-square rounded-lg text-xs font-semibold flex flex-col items-center justify-center transition-colors ${
                                                selecionado
                                                    ? 'bg-brand-600 text-white shadow-sm'
                                                    : ehHoje
                                                        ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-300'
                                                        : 'text-stone-700 hover:bg-white'
                                            }`}
                                        >
                                            {Number(data.slice(8, 10))}
                                            {marcado > 0 && (
                                                <span
                                                    aria-hidden="true"
                                                    className={`absolute bottom-1 w-1 h-1 rounded-full ${selecionado ? 'bg-white' : 'bg-amber-500'}`}
                                                />
                                            )}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Lista compacta */}
                            <div className="mt-4 flex-1 min-h-[7rem]">
                                {carregandoAgenda && !temAgenda ? (
                                    <div className="flex justify-center py-6 text-stone-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
                                ) : erroAgenda ? (
                                    <p className="text-sm text-stone-500 text-center py-6">Não foi possível carregar a agenda.</p>
                                ) : (
                                    <>
                                        <p className="text-[10px] font-bold text-stone-400 uppercase tracking-wider mb-2">
                                            {diaSelecionado ? `Itens de ${fmtDataBR(diaSelecionado)}` : 'Próximos itens'}
                                        </p>
                                        {(diaSelecionado ? itensDiaSelecionado : proximosItens).length === 0 ? (
                                            <p className="text-sm text-stone-500 py-2">
                                                {diaSelecionado ? 'Nenhum item nesta data.' : 'Nenhum item nos próximos dias.'}
                                            </p>
                                        ) : (
                                            <ul className="space-y-1.5">
                                                {(diaSelecionado ? itensDiaSelecionado : proximosItens).map((item, i) => (
                                                    <ItemAgenda key={`${item.data}-${i}`} item={item} />
                                                ))}
                                            </ul>
                                        )}
                                    </>
                                )}
                            </div>

                            <Link to="/emprestimos-eventos" className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 hover:text-brand-800 transition-colors self-start">
                                Ver empréstimos e eventos <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                        </div>

                        {/* Instrutores pendentes: resumo compacto + expandir/recolher */}
                        <div className="bg-card border border-border rounded-2xl shadow-sm p-5 flex flex-col">
                            <div className="flex items-center justify-between mb-4">
                                <h3 style={heading} className="text-sm font-bold text-stone-800 flex items-center gap-2">
                                    <AlertCircle className="w-4 h-4 text-amber-600" /> Instrutores Pendentes
                                </h3>
                                {pendentes.length > 0 && (
                                    <span className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-200 rounded-full px-2.5 py-1">
                                        {pendentes.length} {pendentes.length === 1 ? 'pendente' : 'pendentes'}
                                    </span>
                                )}
                            </div>

                            <div className="flex-1 min-h-[7rem]">
                                {pendentes.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center py-8 text-center">
                                        <CheckCircle2 className="w-8 h-8 text-emerald-500 mb-2" />
                                        <p className="text-sm text-stone-600 font-medium">
                                            {resumo?.instrutoresCompletos > 0
                                                ? `Todos os ${resumo.instrutoresCompletos} instrutores lançaram os ${esperados} pagamentos nesta parcela.`
                                                : `Todos os instrutores lançaram ${esperados} pagamentos nesta parcela.`}
                                        </p>
                                    </div>
                                ) : (
                                    <>
                                        <ul className="space-y-1.5">
                                            {pendentes.slice(0, 3).map((instrutor) => (
                                                <ItemPendente key={instrutor.id} instrutor={instrutor} />
                                            ))}
                                        </ul>
                                        {pendentes.length > 3 && (
                                            <p className="text-[11px] text-stone-500 mt-2">
                                                + {pendentes.length - 3} {pendentes.length - 3 === 1 ? 'outro' : 'outros'} na lista completa
                                            </p>
                                        )}
                                    </>
                                )}
                            </div>

                            {pendentes.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setListaExpandida((v) => !v)}
                                    aria-expanded={listaExpandida}
                                    aria-controls="tabela-instrutores-pendentes"
                                    className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 hover:text-brand-800 transition-colors self-start rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2"
                                >
                                    {listaExpandida ? 'Recolher lista' : 'Expandir lista'}
                                    {listaExpandida ? <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />}
                                </button>
                            )}
                        </div>
                    </div>

                    {/* TABELA ATENÇÃO REQUERIDA (renderizada apenas quando expandida) */}
                    {listaExpandida && pendentes.length > 0 && (
                    <div id="tabela-instrutores-pendentes" className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
                        <div className="bg-card border-b border-border px-5 py-3.5 flex items-center gap-2">
                            {resumo?.instrutoresPendentes > 0 ? (
                                <AlertCircle className="w-5 h-5 text-amber-600" />
                            ) : (
                                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                            )}
                            <h3 style={heading} className="text-sm font-bold text-stone-900">Atenção Requerida</h3>
                            {resumo?.instrutoresPendentes > 0 && (
                                <span className="ml-auto text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-200 rounded-full px-2.5 py-1">
                                    {resumo.instrutoresPendentes} instrutor{resumo.instrutoresPendentes === 1 ? '' : 'es'} pendente{resumo.instrutoresPendentes === 1 ? '' : 's'}
                                </span>
                            )}
                        </div>

                        <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse min-w-[560px]">
                                    <thead className="bg-brand-600 text-white">
                                        <tr className="text-xs uppercase tracking-wider">
                                            <th className="px-5 py-3 font-bold">Instrutor</th>
                                            <th className="px-5 py-3 font-bold">Categoria</th>
                                            <th className="px-5 py-3 font-bold w-52">Progresso na Parcela</th>
                                            <th className="px-5 py-3 font-bold text-right">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-cream-100 bg-white">
                                        {pendentes.map((instrutor) => {
                                            const pct = esperados > 0 ? Math.min(100, Math.round((instrutor.pagamentosLancados / esperados) * 100)) : 0;
                                            return (
                                                <tr key={instrutor.id} className="hover:bg-card transition-colors">
                                                    <td className="px-5 py-3">
                                                        <div className="flex items-center gap-3">
                                                            <div className="w-9 h-9 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center font-bold text-sm shrink-0">
                                                                {instrutor.nome.charAt(0)}
                                                            </div>
                                                            <span className="text-sm font-semibold text-stone-900">{instrutor.nome}</span>
                                                        </div>
                                                    </td>
                                                    <td className="px-5 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide">
                                                        {instrutor.categoria || 'Não definida'}
                                                    </td>
                                                    <td className="px-5 py-3">
                                                        <div className="flex items-center gap-2">
                                                            <div className="flex-1 h-2 rounded-full bg-cream-100 overflow-hidden">
                                                                <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} />
                                                            </div>
                                                            <span className="text-xs font-semibold text-stone-600 shrink-0">
                                                                {instrutor.pagamentosLancados}/{esperados}
                                                            </span>
                                                        </div>
                                                    </td>
                                                    <td className="px-5 py-3 text-right">
                                                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-200 px-2.5 py-1 rounded-full uppercase tracking-wide">
                                                            <Clock3 className="w-3 h-3" />
                                                            {instrutor.pagamentosLancados === 0
                                                                ? 'Aguardando envio'
                                                                : `Falta ${instrutor.pagamentosFaltantes}`}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                        </div>
                    </div>
                    )}
                </>
            )}
        </div>
    );
}

// ===== Subcomponentes internos (não exportados) =====
function ItemAgenda({ item }) {
    const Icone = item.tipo === 'EVENTO' ? Dumbbell : Package;
    return (
        <li className="flex items-center gap-3 bg-white rounded-xl px-3 py-2 border border-cream-100">
            <div className="w-8 h-8 rounded-lg bg-brand-50 flex items-center justify-center shrink-0">
                <Icone className="w-4 h-4 text-brand-600" />
            </div>
            <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-stone-800 truncate">{item.titulo}</p>
                <p className="text-[11px] text-stone-500 truncate">{item.subtitulo}{item.hora ? ` · ${item.hora}` : ''}</p>
            </div>
            <div className="text-right shrink-0">
                <p className="text-[11px] font-bold text-stone-500">{fmtDataCurta(item.data)}</p>
                {item.status && (
                    <span className={`text-[10px] font-bold uppercase tracking-wide ${item.status === 'Entregue' ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {item.status}
                    </span>
                )}
            </div>
        </li>
    );
}

function ItemPendente({ instrutor }) {
    const semEnvio = instrutor.pagamentosLancados === 0;
    return (
        <li className="flex items-center gap-3 bg-white rounded-xl px-3 py-2 border border-cream-100">
            <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center font-bold text-xs shrink-0">
                {instrutor.nome.charAt(0)}
            </div>
            <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-stone-800 truncate">{instrutor.nome}</p>
                <p className="text-[11px] text-stone-500 uppercase tracking-wide truncate">{instrutor.categoria || 'Não definida'}</p>
            </div>
            <span className="text-[10px] font-bold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full uppercase tracking-wide shrink-0">
                {semEnvio ? 'Aguardando envio' : `Falta ${instrutor.pagamentosFaltantes}`}
            </span>
        </li>
    );
}
