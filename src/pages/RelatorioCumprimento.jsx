import { useState, useEffect, useMemo, useRef, Fragment } from 'react';
import {
    FileText, Loader2, CalendarDays, Copy, Download, AlertTriangle, Check,
    Building2, Wallet, Calculator, ClipboardList, Landmark, RotateCcw,
    ChevronDown, ChevronUp, ListChecks, TableProperties, Info,
    Pencil, Plus, Trash2, X, Save,
} from 'lucide-react';
import { api, obterMensagemErro } from '../services/api';
import { categoriaQueryParam, getSetorAtivo, selecionarParcela, salvarParcelaLembrada } from '../services/setor';
import { rotuloMeses } from '../services/meses';
import {
    toCents, formatCents, carregarConfig, salvarConfig, mesclarConfig,
    calcularRelatorio, construirCorpoHTML, gerarRelatorioHTML, gerarRelatorioTexto,
    CSS_RELATORIO, totalEstimativasCents, normalizarAliases, normalizarTexto,
    nomesDoProfessor, tokensNome,
} from '../services/relatorioCumprimento';

const heading = { fontFamily: "'Varela Round', sans-serif" };

// Campos "complementares" editados em um único formulário (Salvar explícito).
const CAMPOS_COMPLEMENTO = [
    'nomeOrganizacao', 'cnpj', 'projeto', 'objeto', 'termoFomento', 'numeroRelatorio',
    'dataRepasse', 'dataEncerramento', 'localEncerramento', 'municipio', 'valorAnual',
    'totalAnualPrevisto',
];

function complementosDe(cfg) {
    const out = {};
    for (const f of CAMPOS_COMPLEMENTO) out[f] = cfg?.[f] ?? '';
    return out;
}

// Rascunho de um projeto de/para o editor (guarda aliases como texto bruto).
function projetoDraftDe(p) {
    return {
        ...p,
        professores: p?.professores || [],
        aliasesTexto: (p?.professores || []).join(', '),
        keywordsTexto: (p?.keywords || []).join(', '),
    };
}

function projetoCommitDe(d) {
    const { aliasesTexto, keywordsTexto, ...rest } = d;
    return {
        ...rest,
        professores: normalizarAliases(aliasesTexto),
        keywords: normalizarAliases(keywordsTexto),
    };
}

// Ao trocar o instrutor, substitui o nome antigo pelo novo nos aliases,
// mantendo as demais variações digitadas pelo usuário.
function aplicarProfessor(setDraft, valor) {
    setDraft((d) => {
        const antigo = nomesDoProfessor(d)[0] || '';
        const tokensAntigo = new Set(tokensNome(antigo));
        const restantes = normalizarAliases(d.aliasesTexto || '').filter((a) => {
            const t = tokensNome(a);
            return !(t.length > 0 && tokensAntigo.size > 0 && t.every((x) => tokensAntigo.has(x)));
        });
        const novoNome = (String(valor || '').split(/\s*[–—]\s*|\s+-\s+|\s*\(|\bcontrato\b/i)[0] || '').trim();
        const aliases = novoNome
            ? [novoNome, ...restantes.filter((a) => normalizarTexto(a) !== normalizarTexto(novoNome))]
            : restantes;
        return { ...d, professor: valor, aliasesTexto: aliases.join(', ') };
    });
}

const HINT_PROFESSOR = 'Ao alterar o instrutor, os nomes/aliases são atualizados automaticamente. Ajuste variações extras se necessário.';

function novoProjetoDraft() {
    return {
        id: `p-usuario-${Date.now()}`,
        projeto: '', meta: '', mensal: '', anual: '', professor: '',
        resultado: '', metaId: '', professores: [], keywords: [],
        aliasesTexto: '', keywordsTexto: '', _usuario: true,
    };
}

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

function InfoLinha({ rotulo, valor }) {
    return (
        <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-bold text-stone-400 uppercase">{rotulo}</span>
            <span className="text-sm text-stone-700 whitespace-pre-wrap">{valor || '—'}</span>
        </div>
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

const btnPrimary = "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-700 hover:bg-brand-800 text-white text-xs font-semibold transition-colors disabled:opacity-50";
const btnGhost = "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-cream-300 bg-white text-stone-600 text-xs font-semibold hover:bg-cream-50 transition-colors";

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

    // Complementos (dados gerais) — rascunho + salvar explícito.
    const [compDraft, setCompDraft] = useState(null);
    const [compSalvo, setCompSalvo] = useState(false);

    // Edição de meta (rascunho → Salvar / Cancelar).
    const [metaEditando, setMetaEditando] = useState(null);
    const [metaDraft, setMetaDraft] = useState(null);

    // Edição de projeto (rascunho → Salvar / Cancelar).
    const [projEditando, setProjEditando] = useState(null);
    const [projDraft, setProjDraft] = useState(null);

    // Novo projeto/atividade (Tabela 2).
    const [novoAberto, setNovoAberto] = useState(false);
    const [novoDraft, setNovoDraft] = useState(null);

    // Pendências de revisão: projeto escolhido por grupo (chave → projetoId).
    const [vinculoSel, setVinculoSel] = useState({});

    // Aviso transitório de "salvo".
    const [salvoMsg, setSalvoMsg] = useState(null);
    const salvoTimer = useRef(null);

    const previewRef = useRef(null);

    const tenantId = localStorage.getItem('tenantId') || '';

    // ------------------------------------------------------------------
    // Derivados
    // ------------------------------------------------------------------
    const resultado = useMemo(() => calcularRelatorio({ despesas, config }), [despesas, config]);

    // Agrupa as despesas não atribuídas por professor + ação (normalizados).
    const gruposRevisar = useMemo(() => {
        const mapa = new Map();
        for (const r of resultado.revisar || []) {
            const chave = normalizarTexto(r.nomeInstrutor) + '|' + normalizarTexto(r.acao);
            let g = mapa.get(chave);
            if (!g) {
                g = {
                    chave,
                    nomeInstrutor: r.nomeInstrutor || '',
                    acao: r.acao || '',
                    descricao: '',
                    count: 0,
                    totalCents: 0,
                    sugestoes: [],
                    motivo: '',
                };
                mapa.set(chave, g);
            }
            g.count += 1;
            g.totalCents += Number(r.valorCents) || 0;
            if (!g.descricao && r.descricao) g.descricao = r.descricao;
            if (!g.motivo && r.motivo) g.motivo = r.motivo;
            for (const s of r.sugestoes || []) {
                if (!g.sugestoes.includes(s)) g.sugestoes.push(s);
            }
        }
        return [...mapa.values()];
    }, [resultado]);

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

    const metas = config?.metas || [];
    const temProjetos = (config?.projetos || []).length > 0;

    // ------------------------------------------------------------------
    // Aviso de salvo (transitório)
    // ------------------------------------------------------------------
    const avisarSalvo = (msg) => {
        setSalvoMsg(msg);
        if (salvoTimer.current) clearTimeout(salvoTimer.current);
        salvoTimer.current = setTimeout(() => setSalvoMsg(null), 2400);
    };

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
        setMetaEditando(null);
        setMetaDraft(null);
        setProjEditando(null);
        setProjDraft(null);
        setNovoAberto(false);
        setNovoDraft(null);
        setCompSalvo(false);

        if (!parcelaSelecionada) {
            setConfig(null);
            setCompDraft(null);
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
        if (!carregado || carregado._versao == null) {
            const fomentoAnual = parcelaSelecionada.valorAnual;
            if (fomentoAnual != null && toCents(fomentoAnual) > 0) {
                cfg = { ...cfg, valorAnual: formatCents(toCents(fomentoAnual)) };
            }
            salvarConfig(tenantId, parcelaSelecionada.fomentoId, parcelaSelecionada.anoVigencia, parcelaSelecionada.categoria, cfg);
        }
        setConfig(cfg);
        setCompDraft(complementosDe(cfg));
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
    // Persistência (somente ao clicar em Salvar)
    // ------------------------------------------------------------------
    const persistir = (next) => {
        if (!parcelaSelecionada) return;
        salvarConfig(tenantId, parcelaSelecionada.fomentoId, parcelaSelecionada.anoVigencia, parcelaSelecionada.categoria, next);
    };

    const salvarComplementos = () => {
        if (!compDraft) return;
        const next = { ...config, ...compDraft };
        setConfig(next);
        persistir(next);
        setCompSalvo(true);
        setTimeout(() => setCompSalvo(false), 2400);
        avisarSalvo('Dados complementares salvos.');
    };

    const iniciarEdicaoMeta = (i) => {
        setMetaEditando(i);
        setMetaDraft({ ...config.metas[i] });
    };
    const cancelarMeta = () => { setMetaEditando(null); setMetaDraft(null); };
    const salvarMeta = () => {
        if (metaEditando == null || !metaDraft) return;
        const indice = metaEditando;
        const proximo = (config.metas || []).map((m, i) => (i === indice ? metaDraft : m));
        const next = { ...config, metas: proximo };
        setConfig(next);
        persistir(next);
        cancelarMeta();
        avisarSalvo('Meta salva.');
    };

    const iniciarEdicaoProjeto = (i) => {
        setProjEditando(i);
        setProjDraft(projetoDraftDe(config.projetos[i]));
    };
    const cancelarProjeto = () => { setProjEditando(null); setProjDraft(null); };
    const salvarProjeto = () => {
        if (projEditando == null || !projDraft) return;
        const indice = projEditando;
        const proximo = (config.projetos || []).map((p, i) => (i === indice ? projetoCommitDe(projDraft) : p));
        const next = { ...config, projetos: proximo };
        setConfig(next);
        persistir(next);
        cancelarProjeto();
        avisarSalvo('Projeto salvo.');
    };

    const iniciarNovoProjeto = () => {
        setNovoAberto(true);
        setNovoDraft(novoProjetoDraft());
    };
    const cancelarNovoProjeto = () => { setNovoAberto(false); setNovoDraft(null); };
    const salvarNovoProjeto = () => {
        if (!novoDraft) return;
        const projetos = [...(config.projetos || []), projetoCommitDe(novoDraft)];
        const next = { ...config, projetos };
        setConfig(next);
        persistir(next);
        cancelarNovoProjeto();
        avisarSalvo('Atividade/projeto adicionado.');
    };

    const removerProjeto = (i) => {
        if (!window.confirm('Remover esta linha adicionada? Essa ação não afeta as linhas originais do modelo.')) return;
        const projetos = (config.projetos || []).filter((_, k) => k !== i);
        const next = { ...config, projetos };
        setConfig(next);
        persistir(next);
        avisarSalvo('Linha removida.');
    };

    const vincularGrupo = (g) => {
        const projetoId = vinculoSel[g.chave];
        if (!projetoId || !config) return;
        const pn = normalizarTexto(g.nomeInstrutor);
        const an = normalizarTexto(g.acao);
        const mantidos = (config.vinculos || []).filter(
            (v) => !(normalizarTexto(v.professor) === pn && normalizarTexto(v.acao) === an)
        );
        const next = { ...config, vinculos: [...mantidos, { professor: g.nomeInstrutor, acao: g.acao, projetoId }] };
        setConfig(next);
        persistir(next);
        setVinculoSel((s) => {
            const resto = { ...s };
            delete resto[g.chave];
            return resto;
        });
        avisarSalvo('Vínculo salvo.');
    };

    const removerVinculo = (i) => {
        if (!config) return;
        const next = { ...config, vinculos: (config.vinculos || []).filter((_, k) => k !== i) };
        setConfig(next);
        persistir(next);
        avisarSalvo('Vínculo removido.');
    };

    const criarProjetoDeGrupo = (g) => {
        setNovoAberto(true);
        setNovoDraft({
            ...novoProjetoDraft(),
            projeto: g.acao || `Atividade de ${g.nomeInstrutor || 'instrutor'}`,
            professor: g.nomeInstrutor || '',
            aliasesTexto: g.nomeInstrutor || '',
            keywordsTexto: g.acao || '',
        });
        setTimeout(() => document.getElementById('editor-novo-projeto')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
    };

    const alternarMeta = (i) => setExpandirMeta((prev) => ({ ...prev, [i]: !prev[i] }));
    const alternarProjeto = (i) => setExpandirProjeto((prev) => ({ ...prev, [i]: !prev[i] }));

    const restaurarPadroes = () => {
        if (!parcelaSelecionada) return;
        if (!window.confirm('Restaurar o modelo padrão? As edições feitas neste fomento/parcela serão substituídas pelos valores do modelo.')) return;
        const novo = mesclarConfig({}, parcelaSelecionada.categoria);
        setConfig(novo);
        setCompDraft(complementosDe(novo));
        persistir(novo);
        setMetaEditando(null); setMetaDraft(null);
        setProjEditando(null); setProjDraft(null);
        setNovoAberto(false); setNovoDraft(null);
        avisarSalvo('Modelo padrão restaurado.');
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
    // Select de meta-mãe (compartilhado entre edição e nova linha).
    // ------------------------------------------------------------------
    const renderMetaSelect = (valor, onChange) => (
        <label className="block">
            <span className="block text-[11px] font-bold text-stone-600 uppercase mb-1">Meta principal (categoria-mãe)</span>
            <select
                className="w-full px-3 py-2 border border-cream-200 bg-white rounded-xl text-sm outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500"
                value={valor || ''}
                onChange={(e) => onChange(e.target.value)}
            >
                <option value="">— Selecione a meta —</option>
                {metas.map((m) => (
                    <option key={m.id} value={m.id}>{m.titulo}</option>
                ))}
            </select>
            <span className="block text-[11px] text-stone-400 mt-1">Os valores desta linha alimentam o agregado desta meta.</span>
        </label>
    );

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
                    <strong> Copiar para Word</strong> para colar (Ctrl+V) preservando as tabelas. As edições do modelo
                    ficam salvas no navegador e só são gravadas ao clicar em <strong>Salvar</strong>.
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
                    <p className="text-[11px] text-stone-400 -mt-3">
                        Despesas indiretas, administrativas e o saldo do município são calculados automaticamente a partir das despesas desta parcela.
                    </p>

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
                            <div className="flex-1 space-y-3">
                                <p className="font-bold">
                                    {resultado.revisar.length} lançamento(s) não atribuído(s) automaticamente — R$ {formatCents(resultado.revisarCents)}.
                                </p>
                                <p className="text-xs text-red-600">
                                    O nome do professor ou a ação do GERR não corresponde a nenhuma linha do Plano de Aplicação. Escolha o projeto abaixo para vincular (fica salvo) ou crie uma nova linha já preenchida.
                                </p>
                                <ul className="space-y-2">
                                    {gruposRevisar.map((g) => (
                                        <li key={g.chave} className="bg-white border border-red-200 rounded-lg px-3 py-2 space-y-2">
                                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                                <span className="font-semibold text-stone-800">{g.nomeInstrutor || 'Sem professor'}</span>
                                                <span className="text-xs text-stone-600 break-words min-w-0">{g.acao || '—'}</span>
                                                <span className="ml-auto text-xs font-semibold text-red-700 whitespace-nowrap">
                                                    {g.count}x · R$ {formatCents(g.totalCents)}
                                                </span>
                                            </div>
                                            {g.motivo && <p className="text-[11px] text-stone-500">{g.motivo}</p>}
                                            {g.sugestoes.length > 0 && (
                                                <p className="text-[11px] text-stone-500">Sugestão: {g.sugestoes.join(', ')}</p>
                                            )}
                                            <div className="flex flex-wrap items-center gap-2">
                                                {temProjetos ? (
                                                    <>
                                                        <select
                                                            className="px-3 py-1.5 border border-red-200 bg-white rounded-xl text-xs text-stone-800 outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500 min-w-[220px]"
                                                            value={vinculoSel[g.chave] || ''}
                                                            onChange={(e) => setVinculoSel((s) => ({ ...s, [g.chave]: e.target.value }))}
                                                        >
                                                            <option value="">Atribuir ao projeto...</option>
                                                            {(config?.projetos || []).map((p) => (
                                                                <option key={p.id} value={p.id}>{p.projeto}</option>
                                                            ))}
                                                        </select>
                                                        <button
                                                            type="button"
                                                            onClick={() => vincularGrupo(g)}
                                                            disabled={!vinculoSel[g.chave]}
                                                            className={btnPrimary}
                                                        >
                                                            <Check className="w-3.5 h-3.5" /> Vincular
                                                        </button>
                                                    </>
                                                ) : (
                                                    <span className="text-xs text-stone-500">
                                                        Nenhum projeto cadastrado neste setor. Clique em 'Criar projeto' para criar a primeira linha a partir desta despesa.
                                                    </span>
                                                )}
                                                <button type="button" onClick={() => criarProjetoDeGrupo(g)} className={btnGhost}>
                                                    <Plus className="w-3.5 h-3.5" /> Criar projeto
                                                </button>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    )}

                    {(config?.vinculos || []).length > 0 && (
                        <div className="bg-white border border-cream-200 rounded-2xl p-4">
                            <h4 className="text-[11px] font-bold text-stone-600 uppercase mb-2">Vínculos salvos</h4>
                            <ul className="space-y-1.5">
                                {config.vinculos.map((v, i) => (
                                    <li key={`${normalizarTexto(v.professor)}|${normalizarTexto(v.acao)}|${i}`} className="flex items-center gap-2 text-sm">
                                        <span className="flex-1 min-w-0 text-stone-700 break-words">
                                            {v.professor || 'Qualquer professor'} / {v.acao || 'Qualquer ação'}
                                            {' → '}
                                            <strong>{(config.projetos || []).find((p) => p.id === v.projetoId)?.projeto || v.projetoId}</strong>
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => removerVinculo(i)}
                                            className="px-2 py-1 text-stone-400 hover:text-red-600 transition-colors"
                                            title="Remover vínculo"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {/* Dados complementares */}
                    <SecaoCard icone={<Building2 className="w-5 h-5" />} titulo="Dados Complementares" dica="Salvos no navegador (por entidade e fomento)">
                        {config == null || compDraft == null ? (
                            <div className="flex items-center gap-2 text-stone-500 text-sm py-4">
                                <Loader2 className="w-4 h-4 animate-spin" /> Carregando configuração...
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <Campo rotulo="Organização" valor={compDraft.nomeOrganizacao} onChange={(v) => setCompDraft((p) => ({ ...p, nomeOrganizacao: v }))} />
                                <Campo rotulo="CNPJ" valor={compDraft.cnpj} onChange={(v) => setCompDraft((p) => ({ ...p, cnpj: v }))} placeholder="00.000.000/0000-00" />
                                <Campo rotulo="Nº Termo de Fomento" valor={compDraft.termoFomento} onChange={(v) => setCompDraft((p) => ({ ...p, termoFomento: v }))} placeholder="Ex: 002/2026" />
                                <Campo rotulo="Número do relatório no título" valor={compDraft.numeroRelatorio} onChange={(v) => setCompDraft((p) => ({ ...p, numeroRelatorio: v }))} placeholder="Ex: 003/2026" />
                                <Campo rotulo="Valor anual do repasse (R$)" valor={compDraft.valorAnual} onChange={(v) => setCompDraft((p) => ({ ...p, valorAnual: v }))} hint="Padrão do modelo: 472.300,00 (editável)." />
                                <Campo rotulo="Total anual previsto na tabela 2 (R$)" valor={compDraft.totalAnualPrevisto} onChange={(v) => setCompDraft((p) => ({ ...p, totalAnualPrevisto: v }))} hint="Padrão do modelo: 435.424,00 (editável)." />
                                <div className="md:col-span-2">
                                    <Campo rotulo="Projeto" valor={compDraft.projeto} onChange={(v) => setCompDraft((p) => ({ ...p, projeto: v }))} />
                                </div>
                                <div className="md:col-span-2">
                                    <Campo rotulo="Descrição do Objeto" valor={compDraft.objeto} onChange={(v) => setCompDraft((p) => ({ ...p, objeto: v }))} multiline />
                                </div>
                                <Campo rotulo="Data do repasse" valor={compDraft.dataRepasse} onChange={(v) => setCompDraft((p) => ({ ...p, dataRepasse: v }))} placeholder="DD/MM/AAAA" />
                                <Campo rotulo="Data do encerramento" valor={compDraft.dataEncerramento} onChange={(v) => setCompDraft((p) => ({ ...p, dataEncerramento: v }))} placeholder="Ex: 21 de setembro de 2026" />
                                <Campo rotulo="Local do encerramento" valor={compDraft.localEncerramento} onChange={(v) => setCompDraft((p) => ({ ...p, localEncerramento: v }))} />
                                <Campo rotulo="Município" valor={compDraft.municipio} onChange={(v) => setCompDraft((p) => ({ ...p, municipio: v }))} />
                                <div className="md:col-span-2 flex items-center justify-end gap-2">
                                    {compSalvo && <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1"><Check className="w-3.5 h-3.5" /> Salvo</span>}
                                    <button
                                        onClick={restaurarPadroes}
                                        className={btnGhost}
                                    >
                                        <RotateCcw className="w-3.5 h-3.5" /> Restaurar padrões do modelo
                                    </button>
                                    <button
                                        onClick={salvarComplementos}
                                        className={btnPrimary}
                                    >
                                        <Save className="w-3.5 h-3.5" /> Salvar dados complementares
                                    </button>
                                </div>
                                <p className="md:col-span-2 text-[11px] text-stone-400">
                                    As alterações só são gravadas ao clicar em <strong>Salvar dados complementares</strong>.
                                </p>
                            </div>
                        )}
                    </SecaoCard>

                    {/* Metas */}
                    <SecaoCard icone={<ListChecks className="w-5 h-5" />} titulo="Metas (Tabela 1)">
                        {config == null || carregandoDados ? (
                            <div className="flex items-center gap-2 text-stone-500 text-sm py-4">
                                <Loader2 className="w-4 h-4 animate-spin" /> Carregando...
                            </div>
                        ) : metas.length === 0 ? (
                            <p className="text-sm text-stone-500 text-center py-6">Nenhuma meta configurada para este setor.</p>
                        ) : (
                            <ul className="space-y-3">
                                {metas.map((m, i) => {
                                    const editando = metaEditando === i;
                                    const aberto = editando || !!expandirMeta[i];
                                    const ehFisica = m.tipo !== 'ADMIN' && m.tipo !== 'INDIRETO';
                                    return (
                                        <li key={m.id || i} className="border border-cream-200 rounded-xl overflow-hidden">
                                            <div className="flex items-center border-b border-cream-200 bg-cream-50/60">
                                                <button
                                                    type="button"
                                                    onClick={() => alternarMeta(i)}
                                                    className="flex-1 flex items-center gap-3 px-4 py-3 hover:bg-cream-100 transition-colors text-left"
                                                >
                                                    <span className="flex-1 text-sm font-semibold text-stone-800">{m.titulo}</span>
                                                    <span className="text-xs text-stone-500 whitespace-nowrap">
                                                        Executado: R$ {formatCents(resultado.metasExecutado[i] ?? 0)}
                                                    </span>
                                                    {aberto ? <ChevronUp className="w-4 h-4 text-stone-400" /> : <ChevronDown className="w-4 h-4 text-stone-400" />}
                                                </button>
                                                {!editando && (
                                                    <button type="button" onClick={() => iniciarEdicaoMeta(i)} className="px-3 py-3 text-stone-500 hover:text-brand-700 transition-colors" title="Editar meta">
                                                        <Pencil className="w-4 h-4" />
                                                    </button>
                                                )}
                                            </div>

                                            {editando && metaDraft ? (
                                                <div className="p-4 border-t border-cream-200 space-y-4">
                                                    <Campo rotulo="Título da meta" valor={metaDraft.titulo} onChange={(v) => setMetaDraft((d) => ({ ...d, titulo: v }))} />
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                        <Campo rotulo="Indicador físico (unidade)" valor={metaDraft.unidade} onChange={(v) => setMetaDraft((d) => ({ ...d, unidade: v }))} />
                                                        <Campo rotulo="Valor previsto anual (R$)" valor={metaDraft.valorAnual} onChange={(v) => setMetaDraft((d) => ({ ...d, valorAnual: v }))} />
                                                    </div>
                                                    {ehFisica ? (
                                                        <label className="block">
                                                            <span className="block text-[11px] font-bold text-stone-600 uppercase mb-1">Status de execução</span>
                                                            <select
                                                                className="w-full px-3 py-2 border border-cream-200 bg-white rounded-xl text-sm outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500"
                                                                value={metaDraft.status || 'SIM'}
                                                                onChange={(e) => setMetaDraft((d) => ({ ...d, status: e.target.value }))}
                                                            >
                                                                <option value="SIM">SIM</option>
                                                                <option value="PARCIAL">PARCIAL</option>
                                                                <option value="NÃO">NÃO</option>
                                                            </select>
                                                        </label>
                                                    ) : (
                                                        <p className="text-[11px] text-stone-400">Despesa administrativa/indireta — não exige status de meta física.</p>
                                                    )}
                                                    <Campo rotulo="Meta executada (Justificativa/Observação)" valor={metaDraft.justificativa} onChange={(v) => setMetaDraft((d) => ({ ...d, justificativa: v }))} multiline />
                                                    <div className="flex justify-end gap-2">
                                                        <button type="button" onClick={cancelarMeta} className={btnGhost}><X className="w-3.5 h-3.5" /> Cancelar</button>
                                                        <button type="button" onClick={salvarMeta} className={btnPrimary}><Save className="w-3.5 h-3.5" /> Salvar</button>
                                                    </div>
                                                </div>
                                            ) : (
                                                aberto && (
                                                    <div className="p-4 border-t border-cream-200 space-y-3">
                                                        <InfoLinha rotulo="Título" valor={m.titulo} />
                                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                                            <InfoLinha rotulo="Indicador físico" valor={m.unidade} />
                                                            <InfoLinha rotulo="Valor previsto anual" valor={`R$ ${m.valorAnual}`} />
                                                            {ehFisica && <InfoLinha rotulo="Status" valor={m.status || 'SIM'} />}
                                                        </div>
                                                        <InfoLinha rotulo="Justificativa/Observação" valor={m.justificativa} />
                                                    </div>
                                                )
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
                        ) : (
                            <div className="space-y-3">
                                <p className="text-[11px] text-stone-400">
                                    Quando um instrutor aparece em mais de uma linha, uma nota única é rateada proporcionalmente ao valor mensal previsto de cada linha.
                                </p>

                                {novoAberto && novoDraft && (
                                    <div id="editor-novo-projeto" className="border-2 border-brand-300 rounded-xl overflow-hidden">
                                        <div className="px-4 py-3 bg-brand-50 flex items-center">
                                            <span className="text-sm font-bold text-brand-700">Nova atividade/projeto</span>
                                            <span className="ml-auto text-[11px] text-stone-400">Linha adicional controlada por você</span>
                                        </div>
                                        <div className="p-4 space-y-4 bg-white">
                                            <Campo rotulo="Projeto" valor={novoDraft.projeto} onChange={(v) => setNovoDraft((d) => ({ ...d, projeto: v }))} />
                                            <Campo rotulo="Meta / Descrição" valor={novoDraft.meta} onChange={(v) => setNovoDraft((d) => ({ ...d, meta: v }))} multiline />
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <Campo rotulo="Valor previsto mensal (R$)" valor={novoDraft.mensal} onChange={(v) => setNovoDraft((d) => ({ ...d, mensal: v }))} />
                                                <Campo rotulo="Valor previsto anual (R$)" valor={novoDraft.anual} onChange={(v) => setNovoDraft((d) => ({ ...d, anual: v }))} />
                                            </div>
                                            <Campo rotulo="Professor / Contrato" valor={novoDraft.professor} onChange={(v) => aplicarProfessor(setNovoDraft, v)} hint={HINT_PROFESSOR} />
                                            <Campo rotulo="Resultado / Justificativa" valor={novoDraft.resultado} onChange={(v) => setNovoDraft((d) => ({ ...d, resultado: v }))} multiline />
                                            {renderMetaSelect(novoDraft.metaId, (v) => setNovoDraft((d) => ({ ...d, metaId: v })))}
                                            <Campo
                                                rotulo="Nomes/aliases para identificar despesas (separados por vírgula)"
                                                valor={novoDraft.aliasesTexto}
                                                onChange={(v) => setNovoDraft((d) => ({ ...d, aliasesTexto: v }))}
                                                hint="Nomes como aparecem nos lançamentos (ex.: Tonico Wolfart, Tonico). O casamento é exato."
                                            />
                                            <Campo
                                                rotulo="Palavras-chave da ação/descrição (separadas por vírgula)"
                                                valor={novoDraft.keywordsTexto}
                                                onChange={(v) => setNovoDraft((d) => ({ ...d, keywordsTexto: v }))}
                                                hint="Trechos que aparecem na ação ou descrição do GERR (ex.: atletismo, futsal, recreação CIEF). Ajuda a atribuir a despesa automaticamente."
                                            />
                                            <div className="flex justify-end gap-2">
                                                <button type="button" onClick={cancelarNovoProjeto} className={btnGhost}><X className="w-3.5 h-3.5" /> Cancelar</button>
                                                <button type="button" onClick={salvarNovoProjeto} className={btnPrimary}><Plus className="w-3.5 h-3.5" /> Adicionar linha</button>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div className="flex justify-end">
                                    {!novoAberto && (
                                        <button type="button" onClick={iniciarNovoProjeto} className={btnPrimary}>
                                            <Plus className="w-4 h-4" /> Adicionar projeto/atividade
                                        </button>
                                    )}
                                </div>

                                {!temProjetos && (
                                    <p className="text-sm text-stone-500 text-center py-6">
                                        Nenhum projeto configurado para este setor. Use o botão acima para criar a primeira linha.
                                    </p>
                                )}

                                <ul className="space-y-3">
                                    {(config.projetos || []).map((p, i) => {
                                        const editando = projEditando === i;
                                        const aberto = editando || !!expandirProjeto[i];
                                        const removivel = !!p._usuario;
                                        return (
                                            <li key={p.id || i} className="border border-cream-200 rounded-xl overflow-hidden">
                                                <div className="flex items-center border-b border-cream-200 bg-cream-50/60">
                                                    <button
                                                        type="button"
                                                        onClick={() => alternarProjeto(i)}
                                                        className="flex-1 flex items-center gap-3 px-4 py-3 hover:bg-cream-100 transition-colors text-left"
                                                    >
                                                        <span className="flex-1 text-sm font-semibold text-stone-800 truncate">{p.projeto}</span>
                                                        <span className="text-xs text-stone-500 whitespace-nowrap">
                                                            Executado: R$ {formatCents(resultado.projetosExecutado[i] ?? 0)}
                                                        </span>
                                                        {aberto ? <ChevronUp className="w-4 h-4 text-stone-400" /> : <ChevronDown className="w-4 h-4 text-stone-400" />}
                                                    </button>
                                                    {!editando && (
                                                        <button type="button" onClick={() => iniciarEdicaoProjeto(i)} className="px-3 py-3 text-stone-500 hover:text-brand-700 transition-colors" title="Editar projeto">
                                                            <Pencil className="w-4 h-4" />
                                                        </button>
                                                    )}
                                                    {!editando && removivel && (
                                                        <button type="button" onClick={() => removerProjeto(i)} className="px-3 py-3 text-stone-400 hover:text-red-600 transition-colors" title="Remover linha adicionada">
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    )}
                                                </div>

                                                {editando && projDraft ? (
                                                    <div className="p-4 border-t border-cream-200 space-y-4">
                                                        <Campo rotulo="Projeto" valor={projDraft.projeto} onChange={(v) => setProjDraft((d) => ({ ...d, projeto: v }))} />
                                                        <Campo rotulo="Meta / Descrição" valor={projDraft.meta} onChange={(v) => setProjDraft((d) => ({ ...d, meta: v }))} multiline />
                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                            <Campo rotulo="Valor previsto mensal (R$)" valor={projDraft.mensal} onChange={(v) => setProjDraft((d) => ({ ...d, mensal: v }))} />
                                                            <Campo rotulo="Valor previsto anual (R$)" valor={projDraft.anual} onChange={(v) => setProjDraft((d) => ({ ...d, anual: v }))} />
                                                        </div>
                                                        <Campo rotulo="Professor / Contrato" valor={projDraft.professor} onChange={(v) => aplicarProfessor(setProjDraft, v)} hint={HINT_PROFESSOR} />
                                                        <Campo rotulo="Resultado / Justificativa" valor={projDraft.resultado} onChange={(v) => setProjDraft((d) => ({ ...d, resultado: v }))} multiline />
                                                        {renderMetaSelect(projDraft.metaId, (v) => setProjDraft((d) => ({ ...d, metaId: v })))}
                                                        <Campo
                                                            rotulo="Nomes/aliases para identificar despesas (separados por vírgula)"
                                                            valor={projDraft.aliasesTexto}
                                                            onChange={(v) => setProjDraft((d) => ({ ...d, aliasesTexto: v }))}
                                                            hint="Nomes como aparecem nos lançamentos. O casamento é exato (sem match parcial)."
                                                        />
                                                        <Campo
                                                            rotulo="Palavras-chave da ação/descrição (separadas por vírgula)"
                                                            valor={projDraft.keywordsTexto}
                                                            onChange={(v) => setProjDraft((d) => ({ ...d, keywordsTexto: v }))}
                                                            hint="Trechos que aparecem na ação ou descrição do GERR (ex.: atletismo, futsal, recreação CIEF). Ajuda a atribuir a despesa automaticamente."
                                                        />
                                                        <div className="flex justify-end gap-2">
                                                            <button type="button" onClick={cancelarProjeto} className={btnGhost}><X className="w-3.5 h-3.5" /> Cancelar</button>
                                                            <button type="button" onClick={salvarProjeto} className={btnPrimary}><Save className="w-3.5 h-3.5" /> Salvar</button>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    aberto && (
                                                        <div className="p-4 border-t border-cream-200 space-y-3">
                                                            <InfoLinha rotulo="Projeto" valor={p.projeto} />
                                                            <InfoLinha rotulo="Meta / Descrição" valor={p.meta} />
                                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                                                <InfoLinha rotulo="Mensal" valor={`R$ ${p.mensal}`} />
                                                                <InfoLinha rotulo="Anual" valor={`R$ ${p.anual}`} />
                                                                <InfoLinha rotulo="Meta principal" valor={metas.find((mm) => mm.id === p.metaId)?.titulo || '—'} />
                                                            </div>
                                                            <InfoLinha rotulo="Professor / Contrato" valor={p.professor} />
                                                            <InfoLinha rotulo="Resultado" valor={p.resultado} />
                                                            <InfoLinha rotulo="Aliases" valor={(p.professores || []).join(', ')} />
                                                        </div>
                                                    )
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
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

            {/* Toast de salvo */}
            {salvoMsg && (
                <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 bg-emerald-600 text-white text-sm font-semibold px-4 py-2.5 rounded-xl shadow-lg">
                    <Check className="w-4 h-4" /> {salvoMsg}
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
