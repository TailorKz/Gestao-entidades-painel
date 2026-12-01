import { useState, useEffect, useMemo, useRef, Fragment } from 'react';
import {
    FileText, Loader2, CalendarDays, Copy, Download, AlertTriangle, Check,
    Building2, Wallet, Calculator, ClipboardList, Landmark, RotateCcw,
    ChevronDown, ChevronUp, ListChecks, TableProperties, Info,
} from 'lucide-react';
import { api, obterMensagemErro } from '../services/api';
import { categoriaQueryParam, getSetorAtivo, selecionarParcela, salvarParcelaLembrada } from '../services/setor';
import { rotuloMeses } from '../services/meses';
import {
    toCents, formatCents, carregarConfig, salvarConfig, mesclarConfig,
    calcularRelatorio, construirCorpoHTML, gerarRelatorioHTML, gerarRelatorioTexto,
    CSS_RELATORIO, totalEstimativasCents,
} from '../services/relatorioCumprimento';

const heading = { fontFamily: "'Varela Round', sans-serif" };

function Campo({ rotulo, valor, onChange, type = 'text', placeholder, multiline = false, hint, className = '' }) {
    const base = "w-full px-3 py-2 border border-cream-200 bg-white rounded-xl text-sm outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500";
    return (
        <label className={"block " + className}>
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

function SecaoCard({ icone, titulo, dica, children }) {
    return (
        <section className="bg-white border border-cream-200 shadow-sm rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-cream-200 bg-cream-50 flex items-center gap-2">
                <span className="text-brand-700">{icone}</span>
                <h3 style={heading} className="text-sm text-stone-800 font-bold uppercase tracking-wide">{titulo}</h3>
                {dica && <span className="ml-auto text-[11px] text-stone-400 hidden sm:flex items-center gap-1"><Info className="w-3.5 h-3.5" /> {dica}</span>}
            </div>
            <div className="p-5">{children}</div>
        </section>
    );
}

async function obterLogoDataUri() {
    try {
        const res = await fetch('/logo-indaci.png');
        if (!res.ok) return null;
        const blob = await res.blob();
        return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch {
        return null;
    }
}

export default function RelatorioCumprimento() {
    const [parcelas, setParcelas] = useState([]);
    const [parcelaSelecionada, setParcelaSelecionada] = useState(null);

    const [despesas, setDespesas] = useState([]);
    const [estimativas, setEstimativas] = useState([]);

    const [carregandoParcelas, setCarregandoParcelas] = useState(true);
    const [carregandoDados, setCarregandoDados] = useState(false);
    const [erro, setErro] = useState('');

    const [config, setConfig] = useState(null);
    const [copiado, setCopiado] = useState(false);
    const [expandirMeta, setExpandirMeta] = useState({});
    const [expandirProjeto, setExpandirProjeto] = useState({});

    const previewRef = useRef(null);

    const tenantId = localStorage.getItem('tenantId') || '';

    // ------------------------------------------------------------------
    // Derivados
    // ------------------------------------------------------------------
    const resultado = useMemo(() => calcularRelatorio({ despesas, config }), [despesas, config]);

    const valorInicialCents = toCents(parcelaSelecionada?.valorInicial);
    const saldoCalculadoCents = valorInicialCents - resultado.totalGeralCents;
    const saldoAtualCents = toCents(parcelaSelecionada?.saldoAtual);
    const divergente = !!parcelaSelecionada && saldoCalculadoCents !== saldoAtualCents;

    const totalEstimadoCents = useMemo(
        () => totalEstimativasCents(estimativas),
        [estimativas]
    );

    const corpoHTML = useMemo(() => {
        if (!config || !parcelaSelecionada) return '';
        return construirCorpoHTML({ config, parcela: parcelaSelecionada, resultado, logoUrl: '/logo-indaci.png' });
    }, [config, parcelaSelecionada, resultado]);

    // ------------------------------------------------------------------
    // Carregamento das parcelas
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
    // Ao selecionar parcela: carrega config + despesas.
    // ------------------------------------------------------------------
    useEffect(() => {
        /* eslint-disable react-hooks/set-state-in-effect */
        if (!parcelaSelecionada) {
            setConfig(null);
            setDespesas([]);
            setEstimativas([]);
            return;
        }

        setErro('');
        setCarregandoDados(true);
        setDespesas([]);
        setEstimativas([]);

        const carregado = carregarConfig(tenantId, parcelaSelecionada.fomentoId, parcelaSelecionada.anoVigencia, parcelaSelecionada.categoria);
        let cfg = mesclarConfig(carregado, parcelaSelecionada.categoria);

        // Primeira carga (ou formato antigo): usa o valor anual do Fomento
        // (novo campo) como sugestão, caindo no padrão do modelo se ausente.
        if (carregado._versao !== 2) {
            const fomentoAnual = parcelaSelecionada.valorAnual;
            if (fomentoAnual != null && toCents(fomentoAnual) > 0) {
                cfg = { ...cfg, valorAnual: formatCents(toCents(fomentoAnual)) };
            }
            salvarConfig(tenantId, parcelaSelecionada.fomentoId, parcelaSelecionada.anoVigencia, parcelaSelecionada.categoria, cfg);
        }
        setConfig(cfg);
        /* eslint-enable react-hooks/set-state-in-effect */

        let ativo = true;
        Promise.all([
            api.get(`/despesas/parcela/${parcelaSelecionada.id}`),
            api.get(`/estimativas/parcela/${parcelaSelecionada.id}`).catch(() => ({ data: [] })),
        ])
            .then(([resDespesas, resEstimativas]) => {
                if (!ativo) return;
                setDespesas(resDespesas.data || []);
                setEstimativas(resEstimativas.data || []);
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
    // Persistência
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

    const atualizarMeta = (indice, patch) => {
        setConfig((prev) => {
            if (!prev) return prev;
            const metas = (prev.metas || []).map((m, i) => (i === indice ? { ...m, ...patch } : m));
            const next = { ...prev, metas };
            persistir(next);
            return next;
        });
    };

    const atualizarProjeto = (indice, patch) => {
        setConfig((prev) => {
            if (!prev) return prev;
            const projetos = (prev.projetos || []).map((p, i) => (i === indice ? { ...p, ...patch } : p));
            const next = { ...prev, projetos };
            persistir(next);
            return next;
        });
    };

    const alternarMeta = (i) => setExpandirMeta((prev) => ({ ...prev, [i]: !prev[i] }));
    const alternarProjeto = (i) => setExpandirProjeto((prev) => ({ ...prev, [i]: !prev[i] }));

    const restaurarPadroes = () => {
        if (!parcelaSelecionada) return;
        if (!window.confirm('Restaurar o modelo padrão? As edições feitas neste fomento/parcela serão substituídas pelos valores do modelo.')) return;
        const novo = mesclarConfig({}, parcelaSelecionada.categoria);
        setConfig(novo);
        persistir(novo);
    };

    // ------------------------------------------------------------------
    // Copiar para Word (rich HTML) com fallback execCommand.
    // ------------------------------------------------------------------
    const copiarParaWord = async () => {
        if (!parcelaSelecionada || !config) return;
        const logoUrl = (await obterLogoDataUri()) || `${window.location.origin}/logo-indaci.png`;
        const html = gerarRelatorioHTML({ config, parcela: parcelaSelecionada, resultado, logoUrl });
        const texto = gerarRelatorioTexto({ config, parcela: parcelaSelecionada, resultado });

        try {
            if (navigator.clipboard && window.ClipboardItem) {
                const blobHtml = new Blob([html], { type: 'text/html' });
                const blobTxt = new Blob([texto], { type: 'text/plain' });
                await navigator.clipboard.write([new ClipboardItem({ 'text/html': blobHtml, 'text/plain': blobTxt })]);
            } else {
                throw new Error('ClipboardItem indisponível');
            }
        } catch {
            try {
                const alvo = previewRef.current;
                if (alvo) {
                    const range = document.createRange();
                    range.selectNodeContents(alvo);
                    const sel = window.getSelection();
                    sel.removeAllRanges();
                    sel.addRange(range);
                    document.execCommand('copy');
                    sel.removeAllRanges();
                }
            } catch {
                // fallback silencioso
            }
        }
        setCopiado(true);
        setTimeout(() => setCopiado(false), 2200);
    };

    const baixarTxt = () => {
        if (!parcelaSelecionada || !config) return;
        const texto = gerarRelatorioTexto({ config, parcela: parcelaSelecionada, resultado });
        const blob = new Blob([texto], { type: 'text/plain;charset=utf-8' });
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
            <div>
                <h1 style={heading} className="text-xl text-stone-900 font-bold flex items-center gap-2">
                    <FileText className="w-6 h-6 text-brand-700" /> Relatório de Cumprimento
                </h1>
                <p className="text-sm text-stone-500 mt-1">
                    Reproduz o modelo oficial em tabelas. Selecione a parcela, confira os valores calculados e use
                    <strong> Copiar para Word</strong> para colar (Ctrl+V) preservando as tabelas. Os dados do modelo ficam salvos no seu navegador e podem ser editados.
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
                        <ResumoCard icone={<Calculator className="w-4 h-4" />} rotulo="Total aplicado" valor={formatCents(resultado.totalGeralCents)} destaque />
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

                    {resultado.revisar.length > 0 && (
                        <div className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <div className="flex-1">
                                <p className="font-bold mb-1">
                                    {resultado.revisar.length} despesa(s) sem projeto identificado — R$ {formatCents(resultado.revisarCents)}.
                                </p>
                                <p className="text-xs text-red-600">
                                    Ajuste o professor/ação do lançamento para que o valor seja atribuído automaticamente. Enquanto isso, elas aparecem como "A REVISAR".
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Dados complementares */}
                    <SecaoCard icone={<Building2 className="w-5 h-5" />} titulo="Dados Complementares" dica="Salvos no navegador (por entidade e fomento)">
                        {config == null ? (
                            <div className="flex items-center gap-2 text-stone-500 text-sm py-4">
                                <Loader2 className="w-4 h-4 animate-spin" /> Carregando configuração...
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <Campo rotulo="Organização" valor={config.nomeOrganizacao} onChange={(v) => atualizarConfig({ nomeOrganizacao: v })} />
                                <Campo rotulo="CNPJ" valor={config.cnpj} onChange={(v) => atualizarConfig({ cnpj: v })} placeholder="00.000.000/0000-00" />
                                <Campo rotulo="Nº Termo de Fomento" valor={config.termoFomento} onChange={(v) => atualizarConfig({ termoFomento: v })} placeholder="Ex: 002/2026" />
                                <Campo rotulo="Número do relatório no título" valor={config.numeroRelatorio} onChange={(v) => atualizarConfig({ numeroRelatorio: v })} placeholder="Ex: 003/2026" />
                                <Campo rotulo="Valor anual do repasse (R$)" valor={config.valorAnual} onChange={(v) => atualizarConfig({ valorAnual: v })} hint="Padrão do modelo: 472.300,00 (editável)." />
                                <Campo rotulo="Total anual previsto na tabela 2 (R$)" valor={config.totalAnualPrevisto} onChange={(v) => atualizarConfig({ totalAnualPrevisto: v })} hint="Padrão do modelo: 435.424,00 (editável)." />
                                <div className="md:col-span-2">
                                    <Campo rotulo="Projeto" valor={config.projeto} onChange={(v) => atualizarConfig({ projeto: v })} />
                                </div>
                                <div className="md:col-span-2">
                                    <Campo rotulo="Descrição do Objeto" valor={config.objeto} onChange={(v) => atualizarConfig({ objeto: v })} multiline />
                                </div>
                                <Campo rotulo="Data do repasse" valor={config.dataRepasse} onChange={(v) => atualizarConfig({ dataRepasse: v })} placeholder="DD/MM/AAAA" />
                                <Campo rotulo="Data do encerramento" valor={config.dataEncerramento} onChange={(v) => atualizarConfig({ dataEncerramento: v })} placeholder="Ex: 21 de setembro de 2026" />
                                <Campo rotulo="Local do encerramento" valor={config.localEncerramento} onChange={(v) => atualizarConfig({ localEncerramento: v })} />
                                <Campo rotulo="Município" valor={config.municipio} onChange={(v) => atualizarConfig({ municipio: v })} />
                                <div className="md:col-span-2 flex justify-end">
                                    <button
                                        onClick={restaurarPadroes}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-cream-300 bg-white text-stone-500 text-xs font-semibold hover:bg-cream-50 transition-colors"
                                    >
                                        <RotateCcw className="w-3.5 h-3.5" /> Restaurar padrões do modelo
                                    </button>
                                </div>
                            </div>
                        )}
                    </SecaoCard>

                    {/* Metas */}
                    <SecaoCard icone={<ListChecks className="w-5 h-5" />} titulo="Metas (Tabela 1)">
                        {config == null || carregandoDados ? (
                            <div className="flex items-center gap-2 text-stone-500 text-sm py-4">
                                <Loader2 className="w-4 h-4 animate-spin" /> Carregando...
                            </div>
                        ) : (config.metas || []).length === 0 ? (
                            <p className="text-sm text-stone-500 text-center py-6">Nenhuma meta configurada para este setor.</p>
                        ) : (
                            <ul className="space-y-3">
                                {(config.metas || []).map((m, i) => {
                                    const aberto = !!expandirMeta[i];
                                    return (
                                        <li key={m.id || i} className="border border-cream-200 rounded-xl overflow-hidden">
                                            <button
                                                type="button"
                                                onClick={() => alternarMeta(i)}
                                                className="w-full flex items-center gap-3 px-4 py-3 bg-cream-50/60 hover:bg-cream-100 transition-colors text-left"
                                            >
                                                <span className="flex-1 text-sm font-semibold text-stone-800">{m.titulo}</span>
                                                <span className="text-xs text-stone-500 whitespace-nowrap">
                                                    Executado: R$ {formatCents(resultado.metasExecutado[i] ?? 0)}
                                                </span>
                                                {aberto ? <ChevronUp className="w-4 h-4 text-stone-400" /> : <ChevronDown className="w-4 h-4 text-stone-400" />}
                                            </button>
                                            {aberto && (
                                                <div className="p-4 border-t border-cream-200 space-y-4">
                                                    <Campo rotulo="Título da meta" valor={m.titulo} onChange={(v) => atualizarMeta(i, { titulo: v })} />
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                        <Campo rotulo="Indicador físico (unidade)" valor={m.unidade} onChange={(v) => atualizarMeta(i, { unidade: v })} />
                                                        <Campo rotulo="Valor previsto anual (R$)" valor={m.valorAnual} onChange={(v) => atualizarMeta(i, { valorAnual: v })} />
                                                    </div>
                                                    <Campo rotulo="Meta executada (SIM / NÃO / Justificativa/Observação)" valor={m.justificativa} onChange={(v) => atualizarMeta(i, { justificativa: v })} multiline />
                                                </div>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </SecaoCard>

                    {/* Projetos */}
                    <SecaoCard icone={<TableProperties className="w-5 h-5" />} titulo="Plano de Aplicação — Projetos (Tabela 2)">
                        {config == null || carregandoDados ? (
                            <div className="flex items-center gap-2 text-stone-500 text-sm py-4">
                                <Loader2 className="w-4 h-4 animate-spin" /> Carregando...
                            </div>
                        ) : (config.projetos || []).length === 0 ? (
                            <p className="text-sm text-stone-500 text-center py-6">Nenhum projeto configurado para este setor.</p>
                        ) : (
                            <ul className="space-y-3">
                                {(config.projetos || []).map((p, i) => {
                                    const aberto = !!expandirProjeto[i];
                                    return (
                                        <li key={p.id || i} className="border border-cream-200 rounded-xl overflow-hidden">
                                            <button
                                                type="button"
                                                onClick={() => alternarProjeto(i)}
                                                className="w-full flex items-center gap-3 px-4 py-3 bg-cream-50/60 hover:bg-cream-100 transition-colors text-left"
                                            >
                                                <span className="flex-1 text-sm font-semibold text-stone-800 truncate">{p.projeto}</span>
                                                <span className="text-xs text-stone-500 whitespace-nowrap">
                                                    Executado: R$ {formatCents(resultado.projetosExecutado[i] ?? 0)}
                                                </span>
                                                {aberto ? <ChevronUp className="w-4 h-4 text-stone-400" /> : <ChevronDown className="w-4 h-4 text-stone-400" />}
                                            </button>
                                            {aberto && (
                                                <div className="p-4 border-t border-cream-200 space-y-4">
                                                    <Campo rotulo="Projeto" valor={p.projeto} onChange={(v) => atualizarProjeto(i, { projeto: v })} />
                                                    <Campo rotulo="Meta / Descrição" valor={p.meta} onChange={(v) => atualizarProjeto(i, { meta: v })} multiline />
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                        <Campo rotulo="Valor previsto mensal (R$)" valor={p.mensal} onChange={(v) => atualizarProjeto(i, { mensal: v })} />
                                                        <Campo rotulo="Valor previsto anual (R$)" valor={p.anual} onChange={(v) => atualizarProjeto(i, { anual: v })} />
                                                    </div>
                                                    <Campo rotulo="Professor / Contrato" valor={p.professor} onChange={(v) => atualizarProjeto(i, { professor: v })} />
                                                    <Campo rotulo="Resultado / Justificativa" valor={p.resultado} onChange={(v) => atualizarProjeto(i, { resultado: v })} multiline />
                                                </div>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </SecaoCard>

                    {/* Pré-visualização e cópia */}
                    <section className="bg-white border border-cream-200 shadow-sm rounded-2xl overflow-hidden">
                        <div className="px-5 py-4 border-b border-cream-200 bg-cream-50 flex flex-wrap items-center gap-2">
                            <FileText className="w-5 h-5 text-brand-700" />
                            <h3 style={heading} className="text-sm text-stone-800 font-bold uppercase tracking-wide">Pré-visualização (paisagem A4)</h3>
                            <div className="ml-auto flex items-center gap-2">
                                <button
                                    onClick={copiarParaWord}
                                    disabled={carregandoDados || config == null}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-700 hover:bg-brand-800 text-white text-sm font-semibold transition-colors disabled:opacity-50"
                                >
                                    {copiado ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                    {copiado ? 'Copiado!' : 'Copiar para Word'}
                                </button>
                                <button
                                    onClick={baixarTxt}
                                    disabled={carregandoDados || config == null}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cream-300 bg-white text-stone-600 text-sm font-semibold hover:bg-cream-50 transition-colors disabled:opacity-50"
                                >
                                    <Download className="w-4 h-4" /> .txt
                                </button>
                            </div>
                        </div>
                        <div className="p-4 bg-stone-100">
                            <div className="text-[11px] text-stone-500 mb-2">
                                Após copiar, abra o Word e pressione <strong>Ctrl+V</strong>. As tabelas e bordas são preservadas.
                            </div>
                            {carregandoDados || config == null ? (
                                <div className="flex items-center gap-2 text-stone-500 text-sm py-8 justify-center">
                                    <Loader2 className="w-4 h-4 animate-spin" /> Gerando relatório...
                                </div>
                            ) : (
                                <div className="bg-white shadow-sm rounded-xl overflow-x-auto">
                                    <style>{CSS_RELATORIO}</style>
                                    <div
                                        ref={previewRef}
                                        className="report-preview px-6 py-6 min-w-[820px]"
                                        style={{ fontFamily: "Arial, Calibri, 'Segoe UI', sans-serif", fontSize: '10pt', color: '#000' }}
                                        dangerouslySetInnerHTML={{ __html: corpoHTML }}
                                    />
                                </div>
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
