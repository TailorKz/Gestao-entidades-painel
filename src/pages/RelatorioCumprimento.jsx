import { useState, useEffect, useMemo, useRef, Fragment } from 'react';
import {
    FileText, Loader2, CalendarDays, Copy, Download, RefreshCw, AlertTriangle, Check,
    Building2, Wallet, Calculator, Info, ChevronDown, ChevronUp, ClipboardList, Landmark,
} from 'lucide-react';
import { api, obterMensagemErro } from '../services/api';
import { categoriaQueryParam, getSetorAtivo, selecionarParcela, salvarParcelaLembrada } from '../services/setor';
import { listarAcoesGerr } from '../services/acoesGerr';
import { rotuloMeses } from '../services/meses';
import {
    toCents, formatCents, classificarAcao, agregarDespesas,
    carregarConfig, salvarConfig, mesclarConfig, gerarRelatorio, metaDe, CAMPOS_META,
    numeroPadraoRelatorio, STATUS_EXECUCAO_META, statusExecucaoDe,
} from '../services/relatorioCumprimento';

const heading = { fontFamily: "'Varela Round', sans-serif" };

function Campo({ rotulo, valor, onChange, type = 'text', placeholder, multiline = false, hint }) {
    const base = "w-full px-3 py-2 border border-cream-200 bg-white rounded-xl text-sm outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500";
    return (
        <label className="block">
            <span className="block text-[11px] font-bold text-stone-600 uppercase mb-1">{rotulo}</span>
            {multiline ? (
                <textarea
                    rows={3}
                    className={base + " resize-y leading-relaxed"}
                    value={valor || ''}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder}
                />
            ) : (
                <input
                    type={type}
                    className={base}
                    value={valor || ''}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder}
                />
            )}
            {hint && <span className="block text-[11px] text-stone-400 mt-1">{hint}</span>}
        </label>
    );
}

const BADGE_TIPO = {
    META: 'bg-emerald-100 text-emerald-700',
    ADMINISTRATIVO: 'bg-amber-100 text-amber-700',
    INDIRETO: 'bg-sky-100 text-sky-700',
    OUTRAS: 'bg-stone-100 text-stone-500',
};

const ROTULO_TIPO = {
    META: 'Meta / Atividade',
    ADMINISTRATIVO: 'Administrativo',
    INDIRETO: 'Indireto',
    OUTRAS: 'Sem ação',
};

export default function RelatorioCumprimento() {
    const [parcelas, setParcelas] = useState([]);
    const [parcelaSelecionada, setParcelaSelecionada] = useState(null);

    const [despesas, setDespesas] = useState([]);
    const [estimativas, setEstimativas] = useState([]);
    const [acoesGerr, setAcoesGerr] = useState([]);

    const [carregandoParcelas, setCarregandoParcelas] = useState(true);
    const [carregandoDados, setCarregandoDados] = useState(false);
    const [erro, setErro] = useState('');

    const [config, setConfig] = useState(null); // null = ainda não carregado
    const [relatorioTexto, setRelatorioTexto] = useState('');
    const [copiado, setCopiado] = useState(false);
    const [expandirMeta, setExpandirMeta] = useState({});

    const editouManualRef = useRef(false);

    const tenantId = localStorage.getItem('tenantId') || '';

    // ------------------------------------------------------------------
    // Derivados
    // ------------------------------------------------------------------
    const agreg = useMemo(() => agregarDespesas(despesas), [despesas]);
    const valorInicialCents = toCents(parcelaSelecionada?.valorInicial);
    const saldoCalculadoCents = valorInicialCents - agreg.totalGeralCents;
    const saldoAtualCents = toCents(parcelaSelecionada?.saldoAtual);
    const divergente = !!parcelaSelecionada && saldoCalculadoCents !== saldoAtualCents;

    const totalEstimadoCents = useMemo(
        () => estimativas.reduce((acc, e) => acc + toCents(e.valor), 0),
        [estimativas]
    );

    // Ações editáveis = união (ações GERR ordenadas) + grupos de despesas históricas.
    const acoesEditaveis = useMemo(() => {
        const nomes = [];
        const vistos = new Set();
        const ordenadas = [...acoesGerr].sort((a, b) => (a.posicao ?? 999) - (b.posicao ?? 999));
        for (const a of ordenadas) {
            const nome = (a.nome || '').trim();
            if (nome && !vistos.has(nome)) { vistos.add(nome); nomes.push(nome); }
        }
        const grupos = [...agreg.metas, ...agreg.administrativo, ...agreg.indireto].filter((g) => g.nome);
        for (const g of grupos) {
            if (!vistos.has(g.nome)) { vistos.add(g.nome); nomes.push(g.nome); }
        }
        return nomes;
    }, [acoesGerr, agreg]);

    const grupoPorNome = useMemo(() => {
        const m = new Map();
        for (const g of [...agreg.metas, ...agreg.administrativo, ...agreg.indireto, ...agreg.outras]) {
            if (g.nome) m.set(g.nome, g);
        }
        return m;
    }, [agreg]);

    // ------------------------------------------------------------------
    // Carregamento das parcelas (espelha PrestacaoGestor + setor-changed)
    // ------------------------------------------------------------------
    const carregarParcelas = async () => {
        try {
            const res = await api.get('/parcelas', { params: categoriaQueryParam() });
            if (res.data.length > 0) {
                setParcelas(res.data);
                const manter = parcelaSelecionada ? res.data.find((p) => p.id === parcelaSelecionada.id) : null;
                setParcelaSelecionada(selecionarParcela({ parcelas: res.data, atual: manter, setor: getSetorAtivo() }));
            } else {
                setParcelas([]);
                setParcelaSelecionada(null);
            }
        } catch (e) {
            setErro(obterMensagemErro(e, 'Erro ao carregar parcelas.'));
            setParcelas([]);
            setParcelaSelecionada(null);
        } finally {
            setCarregandoParcelas(false);
        }
    };

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        carregarParcelas();
        const aoMudarSetor = () => carregarParcelas();
        window.addEventListener('setor-changed', aoMudarSetor);
        return () => window.removeEventListener('setor-changed', aoMudarSetor);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ------------------------------------------------------------------
    // Ao selecionar parcela: carrega config + dados e gera relatório uma vez.
    // ------------------------------------------------------------------
    useEffect(() => {
        /* eslint-disable react-hooks/set-state-in-effect */
        if (!parcelaSelecionada) {
            setConfig(null);
            setRelatorioTexto('');
            setDespesas([]);
            setEstimativas([]);
            setAcoesGerr([]);
            return;
        }

        editouManualRef.current = false;
        setErro('');
        setCarregandoDados(true);
        setDespesas([]);
        setEstimativas([]);
        setAcoesGerr([]);

        // Config (síncrono) + sugestão de valor anual = soma das parcelas do fomento.
        const carregado = carregarConfig(tenantId, parcelaSelecionada.fomentoId, parcelaSelecionada.anoVigencia, parcelaSelecionada.categoria);
        let cfg = mesclarConfig(carregado, parcelaSelecionada.categoria);
        if (!(cfg.valorAnual || '').toString().trim()) {
            const somaAnual = parcelas
                .filter((p) => p.fomentoId === parcelaSelecionada.fomentoId)
                .reduce((acc, p) => acc + toCents(p.valorInicial), 0);
            if (somaAnual > 0) cfg = { ...cfg, valorAnual: formatCents(somaAnual) };
        }
        // Objeto pré-preenchido (Cultura, sem objeto guardado): persiste o padrão para ficar editável e salvo.
        const objetoGuardado = typeof carregado.objeto === 'string' ? carregado.objeto.trim() : '';
        if (cfg.objeto && !objetoGuardado) {
            salvarConfig(tenantId, parcelaSelecionada.fomentoId, parcelaSelecionada.anoVigencia, parcelaSelecionada.categoria, cfg);
        }
        setConfig(cfg);
        /* eslint-enable react-hooks/set-state-in-effect */

        let ativo = true;
        Promise.all([
            api.get(`/despesas/parcela/${parcelaSelecionada.id}`),
            api.get(`/estimativas/parcela/${parcelaSelecionada.id}`),
            listarAcoesGerr(parcelaSelecionada.categoria, true).catch(() => []),
        ])
            .then(([resDespesas, resEstimativas, resAcoes]) => {
                if (!ativo) return;
                const novasDespesas = resDespesas.data || [];
                const novasEstimativas = resEstimativas.data || [];
                setDespesas(novasDespesas);
                setEstimativas(novasEstimativas);
                setAcoesGerr(resAcoes || []);

                const novaAgreg = agregarDespesas(novasDespesas);
                const vInicial = toCents(parcelaSelecionada.valorInicial);
                const saldoCalc = vInicial - novaAgreg.totalGeralCents;
                                setRelatorioTexto(gerarRelatorio({ config: cfg, parcela: parcelaSelecionada, agreg: novaAgreg, saldoCalculadoCents: saldoCalc, estimativas: novasEstimativas }));
            })
            .catch((e) => {
                if (!ativo) return;
                setErro(obterMensagemErro(e, 'Erro ao carregar os dados da parcela.'));
            })
            .finally(() => {
                if (ativo) setCarregandoDados(false);
            });

        return () => { ativo = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [parcelaSelecionada?.id]);

    // ------------------------------------------------------------------
    // Persistência dos complementos
    // ------------------------------------------------------------------
    const persistir = (next) => {
        if (!parcelaSelecionada) return;
        salvarConfig(tenantId, parcelaSelecionada.fomentoId, parcelaSelecionada.anoVigencia, parcelaSelecionada.categoria, next);
    };

    const atualizarConfig = (patch) => {
        setConfig((prev) => {
            if (!prev) return prev;
            const next = { ...prev, ...patch };
            persistir(next);
            return next;
        });
    };

    const atualizarMeta = (nomeAcao, patch) => {
        setConfig((prev) => {
            if (!prev) return prev;
            const metas = { ...(prev.metas || {}), [nomeAcao]: { ...(prev.metas?.[nomeAcao] || {}), ...patch } };
            const next = { ...prev, metas };
            persistir(next);
            return next;
        });
    };

    const alternarMeta = (nome) => setExpandirMeta((prev) => ({ ...prev, [nome]: !prev[nome] }));

    const regenerar = () => {
        if (!parcelaSelecionada || config == null) return;
        setRelatorioTexto(gerarRelatorio({ config, parcela: parcelaSelecionada, agreg, saldoCalculadoCents, estimativas }));
        editouManualRef.current = false;
    };

    const copiar = async () => {
        try {
            await navigator.clipboard.writeText(relatorioTexto);
        } catch {
            const ta = document.createElement('textarea');
            ta.value = relatorioTexto;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
        }
        setCopiado(true);
        setTimeout(() => setCopiado(false), 2000);
    };

    const baixar = () => {
        const blob = new Blob([relatorioTexto], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Relatorio-Cumprimento-Parcela-${parcelaSelecionada?.numero || ''}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    // ------------------------------------------------------------------
    // Render
    // ------------------------------------------------------------------
    return (
        <div className="flex flex-col max-w-6xl w-full mx-auto p-6 lg:p-10 space-y-6">
            {/* Cabeçalho */}
            <div>
                <h1 style={heading} className="text-xl text-stone-900 font-bold flex items-center gap-2">
                    <FileText className="w-6 h-6 text-brand-700" /> Relatório de Cumprimento
                </h1>
                <p className="text-sm text-stone-500 mt-1">
                    Selecione uma parcela para gerar o relatório de execução e cumprimento do objeto. Os valores são
                    calculados a partir das despesas lançadas; os dados complementares ficam salvos no seu navegador e podem ser editados.
                </p>
            </div>

            {/* Seletor de parcela */}
            <div className="bg-white border border-cream-200 shadow-sm p-5 rounded-2xl">
                <h2 className="text-sm font-bold text-brand-700 uppercase tracking-widest mb-3 flex items-center gap-2">
                    <CalendarDays className="w-4 h-4" /> Parcela
                </h2>

                {carregandoParcelas ? (
                    <div className="flex items-center gap-2 text-stone-500 text-sm py-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Carregando parcelas...
                    </div>
                ) : parcelas.length === 0 ? (
                    <p className="text-sm text-stone-500">Nenhuma parcela cadastrada para o setor selecionado.</p>
                ) : (
                    <select
                        className="bg-brand-50 border border-brand-200 text-stone-800 text-base rounded-xl focus:ring-brand-500 focus:border-brand-500 block p-2.5 font-semibold outline-none cursor-pointer min-w-[220px] w-full sm:w-auto"
                        value={parcelaSelecionada?.id || ''}
                        onChange={(e) => {
                            const p = parcelas.find((x) => x.id === e.target.value);
                            setParcelaSelecionada(p);
                            salvarParcelaLembrada(p?.id);
                        }}
                    >
                        {parcelas.map((p) => (
                            <option key={p.id} value={p.id}>
                                {p.categoria === 'ESPORTE' ? 'Esporte' : 'Cultura'} — Parcela 0{p.numero} {rotuloMeses(p.mesesReferencia)} ({p.anoVigencia})
                            </option>
                        ))}
                    </select>
                )}
            </div>

            {erro && (
                <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-600 text-sm px-4 py-3 rounded-xl">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> {erro}
                </div>
            )}

            {parcelaSelecionada && (
                <Fragment>
                    {/* Resumo financeiro */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <ResumoCard icone={<Wallet className="w-4 h-4" />} rotulo="Valor repassado" valor={formatCents(valorInicialCents)} />
                        <ResumoCard icone={<Calculator className="w-4 h-4" />} rotulo="Total aplicado" valor={formatCents(agreg.totalGeralCents)} destaque />
                        <ResumoCard
                            icone={<Landmark className="w-4 h-4" />}
                            rotulo="Saldo restante"
                            valor={formatCents(saldoCalculadoCents)}
                            negativo={saldoCalculadoCents < 0}
                        />
                        <ResumoCard icone={<ClipboardList className="w-4 h-4" />} rotulo="Previsão (estimativas)" valor={formatCents(totalEstimadoCents)} neutro />
                    </div>

                    {divergente && (
                        <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-800 text-sm px-4 py-3 rounded-xl">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>
                                Divergência no saldo: o saldo calculado pelas despesas lançadas é{' '}
                                <strong>R$ {formatCents(saldoCalculadoCents)}</strong>, mas a parcela registra{' '}
                                <strong>R$ {formatCents(saldoAtualCents)}</strong>. O relatório usa o saldo calculado.
                            </span>
                        </div>
                    )}

                    {/* Dados complementares (editáveis) */}
                    <section className="bg-white border border-cream-200 shadow-sm rounded-2xl overflow-hidden">
                        <div className="px-5 py-4 border-b border-cream-200 bg-cream-50 flex items-center gap-2">
                            <Building2 className="w-5 h-5 text-brand-700" />
                            <h3 style={heading} className="text-sm text-stone-800 font-bold uppercase tracking-wide">Dados Complementares</h3>
                            <span className="ml-auto text-[11px] text-stone-400 flex items-center gap-1">
                                <Info className="w-3.5 h-3.5" /> Salvos no navegador (por entidade e fomento)
                            </span>
                        </div>

                        <div className="p-5">
                            {config == null ? (
                                <div className="flex items-center gap-2 text-stone-500 text-sm py-4">
                                    <Loader2 className="w-4 h-4 animate-spin" /> Carregando configuração...
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <Campo rotulo="Organização" valor={config.nomeOrganizacao} onChange={(v) => atualizarConfig({ nomeOrganizacao: v })} />
                                    <Campo rotulo="CNPJ" valor={config.cnpj} onChange={(v) => atualizarConfig({ cnpj: v })} placeholder="00.000.000/0000-00" />
                                    <Campo rotulo="Nº Termo de Fomento" valor={config.termoFomento} onChange={(v) => atualizarConfig({ termoFomento: v })} placeholder="Ex: 002/2026" />
                                    <Campo
                                        rotulo="Número do relatório no título (opcional)"
                                        valor={config.numeroRelatorio}
                                        onChange={(v) => atualizarConfig({ numeroRelatorio: v })}
                                        placeholder={numeroPadraoRelatorio(parcelaSelecionada)}
                                        hint={`Vazio usa o padrão da parcela${numeroPadraoRelatorio(parcelaSelecionada) ? `: ${numeroPadraoRelatorio(parcelaSelecionada)}` : ''}.`}
                                    />
                                    <Campo rotulo="Valor anual do repasse (R$)" valor={config.valorAnual} onChange={(v) => atualizarConfig({ valorAnual: v })} hint="Sugestão: soma das parcelas deste fomento — editável." />
                                    <div className="md:col-span-2">
                                        <Campo rotulo="Projeto" valor={config.projeto} onChange={(v) => atualizarConfig({ projeto: v })} />
                                    </div>
                                    <div className="md:col-span-2">
                                        <Campo rotulo="Descrição do Objeto" valor={config.objeto} onChange={(v) => atualizarConfig({ objeto: v })} multiline placeholder="Descreva o objeto do instrumento (ex.: execução de projetos artísticos, culturais e desportivos...)" />
                                    </div>
                                    <Campo rotulo="Data do repasse" valor={config.dataRepasse} onChange={(v) => atualizarConfig({ dataRepasse: v })} placeholder="DD/MM/AAAA" />
                                    <Campo rotulo="Data do encerramento" valor={config.dataEncerramento} onChange={(v) => atualizarConfig({ dataEncerramento: v })} placeholder="DD/MM/AAAA" />
                                    <Campo rotulo="Local do encerramento" valor={config.localEncerramento} onChange={(v) => atualizarConfig({ localEncerramento: v })} />
                                    <Campo rotulo="Município" valor={config.municipio} onChange={(v) => atualizarConfig({ municipio: v })} />
                                </div>
                            )}
                        </div>
                    </section>

                    {/* Meta física por ação */}
                    <section className="bg-white border border-cream-200 shadow-sm rounded-2xl overflow-hidden">
                        <div className="px-5 py-4 border-b border-cream-200 bg-cream-50 flex items-center gap-2">
                            <ClipboardList className="w-5 h-5 text-brand-700" />
                            <h3 style={heading} className="text-sm text-stone-800 font-bold uppercase tracking-wide">Metas e Atividades (meta física)</h3>
                        </div>

                        <div className="p-5">
                            {carregandoDados ? (
                                <div className="flex items-center gap-2 text-stone-500 text-sm py-4">
                                    <Loader2 className="w-4 h-4 animate-spin" /> Carregando despesas e ações...
                                </div>
                            ) : acoesEditaveis.length === 0 ? (
                                <p className="text-sm text-stone-500 text-center py-6">
                                    Nenhuma ação cadastrada nem despesa classificada nesta parcela.
                                </p>
                            ) : (
                                <ul className="space-y-3">
                                    {acoesEditaveis.map((nome) => {
                                        const grupo = grupoPorNome.get(nome);
                                        const tipo = grupo ? grupo.tipo : classificarAcao(nome);
                                        const meta = metaDe(config, nome);
                                        const aberto = !!expandirMeta[nome];
                                        return (
                                            <li key={nome} className="border border-cream-200 rounded-xl overflow-hidden">
                                                <button
                                                    type="button"
                                                    onClick={() => alternarMeta(nome)}
                                                    className="w-full flex items-center gap-3 px-4 py-3 bg-cream-50/60 hover:bg-cream-100 transition-colors text-left"
                                                >
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${BADGE_TIPO[tipo] || BADGE_TIPO.META}`}>
                                                        {ROTULO_TIPO[tipo] || ROTULO_TIPO.META}
                                                    </span>
                                                    <span className="flex-1 text-sm font-semibold text-stone-800">{nome}</span>
                                                    {grupo && (
                                                        <span className="text-xs text-stone-500 whitespace-nowrap">
                                                            Despesas: R$ {formatCents(grupo.totalCents)}
                                                            {grupo.count > 0 ? ` · ${grupo.count} lanç.` : ''}
                                                        </span>
                                                    )}
                                                    {aberto ? <ChevronUp className="w-4 h-4 text-stone-400" /> : <ChevronDown className="w-4 h-4 text-stone-400" />}
                                                </button>

                                                {aberto && (
                                                    <div className="p-4 border-t border-cream-200 space-y-4">
                                                        <label className="block md:w-1/2">
                                                            <span className="block text-[11px] font-bold text-stone-600 uppercase mb-1">Meta executada?</span>
                                                            <select
                                                                className="w-full px-3 py-2 border border-cream-200 bg-white rounded-xl text-sm outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500"
                                                                value={statusExecucaoDe(config, nome)}
                                                                onChange={(e) => atualizarMeta(nome, { metaExecutada: e.target.value })}
                                                            >
                                                                {STATUS_EXECUCAO_META.map((s) => (
                                                                    <option key={s.valor} value={s.valor}>{s.rotulo}</option>
                                                                ))}
                                                            </select>
                                                            <span className="block text-[11px] text-stone-400 mt-1">
                                                                Informe a situação confirmada. As despesas lançadas não comprovam a execução física.
                                                            </span>
                                                        </label>
                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                            {CAMPOS_META.map((campo) => (
                                                                <Campo
                                                                    key={campo.chave}
                                                                    rotulo={campo.rotulo}
                                                                    valor={meta[campo.chave]}
                                                                    onChange={(v) => atualizarMeta(nome, { [campo.chave]: v })}
                                                                    multiline={campo.chave === 'objetivo' || campo.chave === 'resultadoJustificativa'}
                                                                />
                                                            ))}
                                                        </div>

                                                        {grupo && grupo.instrutores.length > 0 && (
                                                            <div className="bg-cream-50 border border-cream-200 rounded-xl p-3">
                                                                <p className="text-[11px] font-bold text-stone-600 uppercase mb-1.5">Favorecidos / Instrutores (apuração automática)</p>
                                                                <ul className="space-y-1">
                                                                    {grupo.instrutores.map((f) => (
                                                                        <li key={(f.nome || 'sem') + f.totalCents} className="flex items-center justify-between gap-2 text-sm text-stone-700">
                                                                            <span className="truncate min-w-0">
                                                                                <span className={`inline-block w-16 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full mr-1.5 ${f.ehInstrutor ? 'bg-emerald-100 text-emerald-700' : 'bg-stone-100 text-stone-500'}`}>
                                                                                    {f.ehInstrutor ? 'Professor' : 'Favorecido'}
                                                                                </span>
                                                                                {f.nome || 'Sem favorecido'}
                                                                            </span>
                                                                            <span className="font-semibold whitespace-nowrap">
                                                                                R$ {formatCents(f.totalCents)}
                                                                                {f.count > 1 ? ` (${f.count}x)` : ''}
                                                                            </span>
                                                                        </li>
                                                                    ))}
                                                                </ul>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </div>
                    </section>

                    {/* Saída do relatório */}
                    <section className="bg-white border border-cream-200 shadow-sm rounded-2xl overflow-hidden">
                        <div className="px-5 py-4 border-b border-cream-200 bg-cream-50 flex flex-wrap items-center gap-2">
                            <FileText className="w-5 h-5 text-brand-700" />
                            <h3 style={heading} className="text-sm text-stone-800 font-bold uppercase tracking-wide">Texto do Relatório</h3>
                            <div className="ml-auto flex items-center gap-2">
                                <button
                                    onClick={regenerar}
                                    disabled={carregandoDados || config == null}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-cream-300 bg-white text-stone-600 text-xs font-semibold hover:bg-cream-50 transition-colors disabled:opacity-50"
                                    title="Regenerar o texto a partir dos dados e complementos"
                                >
                                    <RefreshCw className="w-3.5 h-3.5" /> Regenerar
                                </button>
                                <button
                                    onClick={copiar}
                                    disabled={!relatorioTexto}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-cream-300 bg-white text-stone-600 text-xs font-semibold hover:bg-cream-50 transition-colors disabled:opacity-50"
                                >
                                    {copiado ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                    {copiado ? 'Copiado' : 'Copiar'}
                                </button>
                                <button
                                    onClick={baixar}
                                    disabled={!relatorioTexto}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-700 hover:bg-brand-800 text-white text-xs font-semibold transition-colors disabled:opacity-50"
                                >
                                    <Download className="w-3.5 h-3.5" /> Baixar .txt
                                </button>
                            </div>
                        </div>

                        <div className="p-5">
                            {carregandoDados ? (
                                <div className="flex items-center gap-2 text-stone-500 text-sm py-8 justify-center">
                                    <Loader2 className="w-4 h-4 animate-spin" /> Gerando relatório...
                                </div>
                            ) : (
                                <textarea
                                    value={relatorioTexto}
                                    onChange={(e) => { setRelatorioTexto(e.target.value); editouManualRef.current = true; }}
                                    spellCheck={false}
                                    className="w-full min-h-[460px] p-4 border border-cream-200 rounded-xl text-sm leading-relaxed font-mono text-stone-800 bg-white outline-none focus:ring-2 focus:ring-brand-500/40 resize-y"
                                    placeholder="Selecione uma parcela para gerar o relatório."
                                />
                            )}
                        </div>
                    </section>
                </Fragment>
            )}

            {!parcelaSelecionada && !carregandoParcelas && !erro && parcelas.length === 0 && (
                <div className="flex flex-col items-center justify-center text-center py-16 text-stone-500">
                    <FileText className="w-10 h-10 text-stone-300 mb-3" />
                    <p className="text-sm">Cadastre parcelas para gerar o relatório de cumprimento.</p>
                </div>
            )}
        </div>
    );
}

function ResumoCard({ icone, rotulo, valor, destaque = false, negativo = false, neutro = false }) {
    const cor = negativo
        ? 'text-red-600'
        : destaque
            ? 'text-brand-700'
            : neutro
                ? 'text-stone-500'
                : 'text-stone-900';
    return (
        <div className="bg-white border border-cream-200 shadow-sm rounded-2xl p-4">
            <div className="flex items-center gap-2 text-stone-500 text-xs font-bold uppercase tracking-wide">
                {icone} {rotulo}
            </div>
            <div className={`mt-2 text-xl font-bold ${cor}`}>R$ {valor}</div>
        </div>
    );
}
