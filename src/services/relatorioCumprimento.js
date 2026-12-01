// Serviço do "Relatório de Cumprimento".
// Agrupa lógica pura (moeda, classificação, agregação), persistência no navegador
// e geração do texto do relatório. Sem efeitos colaterais além do localStorage.

// ---------------------------------------------------------------------------
// Moeda — precisão em centavos (inteiros), evita erro de ponto flutuante.
// ---------------------------------------------------------------------------
export function toCents(valor) {
    const n = Number(valor);
    if (!Number.isFinite(n)) return 0;
    return Math.round(n * 100);
}

export function formatCents(cents) {
    const c = Number.isFinite(Number(cents)) ? Number(cents) : 0;
    return (c / 100).toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

export function formatMoeda(valor) {
    const n = Number(valor);
    const v = Number.isFinite(n) ? n : 0;
    return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ---------------------------------------------------------------------------
// Classificação de ações por nome (custos indiretos / administrativos / metas).
// ---------------------------------------------------------------------------
export function classificarAcao(nome) {
    const n = String(nome || '').toLowerCase();
    if (/indirect|indiret/.test(n)) return 'INDIRETO';
    if (/administrativ|gest[aã]o/.test(n)) return 'ADMINISTRATIVO';
    return 'META';
}

// ---------------------------------------------------------------------------
// Agregação das despesas por ação (nome) e, dentro de cada ação, por instrutor.
// Grupos sem ação vinculada vão para "Outras despesas".
// ---------------------------------------------------------------------------
export function agregarDespesas(despesas) {
    const grupos = new Map();

    for (const d of despesas || []) {
        const cents = toCents(d.valor);
        const nomeAcao = (d.acaoGerr || '').trim() || null;
        const tipo = nomeAcao ? classificarAcao(nomeAcao) : 'OUTRAS';
        const chave = nomeAcao || '__OUTRAS__';

        if (!grupos.has(chave)) {
            grupos.set(chave, { nome: nomeAcao, tipo, totalCents: 0, count: 0, instrutores: new Map() });
        }
        const g = grupos.get(chave);
        g.totalCents += cents;
        g.count += 1;

        const ehInstrutor = !!((d.nomeInstrutor || '').trim());
        const favorecido = ehInstrutor
            ? d.nomeInstrutor.trim()
            : ((d.nomeEmpresa || d.emitente || '').trim() || null);
        const fchave = favorecido || '__sem_favorecido__';

        if (!g.instrutores.has(fchave)) {
            g.instrutores.set(fchave, { nome: favorecido, ehInstrutor, totalCents: 0, count: 0 });
        }
        const f = g.instrutores.get(fchave);
        f.totalCents += cents;
        f.count += 1;
    }

    const converter = (g) => ({
        nome: g.nome,
        tipo: g.tipo,
        totalCents: g.totalCents,
        count: g.count,
        instrutores: Array.from(g.instrutores.values())
            .map((f) => ({ ...f }))
            .sort((a, b) => b.totalCents - a.totalCents || String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR')),
    });

    const lista = Array.from(grupos.values()).map(converter);
    const porNome = (a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR');

    const metas = lista.filter((g) => g.tipo === 'META').sort(porNome);
    const administrativo = lista.filter((g) => g.tipo === 'ADMINISTRATIVO').sort(porNome);
    const indireto = lista.filter((g) => g.tipo === 'INDIRETO').sort(porNome);
    const outras = lista.filter((g) => g.tipo === 'OUTRAS');

    const somaCents = (arr) => arr.reduce((acc, g) => acc + g.totalCents, 0);

    return {
        metas,
        administrativo,
        indireto,
        outras,
        totalMetasCents: somaCents(metas),
        totalAdminCents: somaCents(administrativo),
        totalIndiretoCents: somaCents(indireto),
        totalOutrasCents: somaCents(outras),
        totalGeralCents: somaCents(lista),
        totalLancamentos: lista.reduce((acc, g) => acc + g.count, 0),
    };
}

// Soma das estimativas cadastradas por parcela, em centavos (inteiros).
export function totalEstimativasCents(estimativas) {
    return (estimativas || []).reduce((acc, e) => acc + toCents(e?.valor), 0);
}

// ---------------------------------------------------------------------------
// Persistência no navegador — chave namespaced por tenant/fomento/ano/categoria.
// ---------------------------------------------------------------------------
const PREFIXO = 'relatorio-cumprimento';

export function chaveConfig(tenantId, fomentoId, anoVigencia, categoria) {
    return [PREFIXO, tenantId || '?', fomentoId || '?', anoVigencia || '?', categoria || '?'].join(':');
}

export function carregarConfig(tenantId, fomentoId, anoVigencia, categoria) {
    try {
        const raw = localStorage.getItem(chaveConfig(tenantId, fomentoId, anoVigencia, categoria));
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        if (!parsed.metas || typeof parsed.metas !== 'object' || Array.isArray(parsed.metas)) parsed.metas = {};
        return parsed;
    } catch {
        return {};
    }
}

export function salvarConfig(tenantId, fomentoId, anoVigencia, categoria, config) {
    try {
        localStorage.setItem(chaveConfig(tenantId, fomentoId, anoVigencia, categoria), JSON.stringify(config));
    } catch {
        // storage indisponível/quota excedida — falha silenciosa e não bloqueante.
    }
}

export const OBJETO_PADRAO_CULTURA =
    'Organização e desenvolvimento das atividades artísticas, culturais e desportivas em parceria com o município com oficinas de violão onde o aluno começa do básico até o avançado, banda municipal onde tem a oportunidade de aprender vários instrumentos bem como de sopro, oficina de gaita na qual aprende a dedilhar os dedos e compor arranjos musicais, coral infanto Juvenil proporciona a crianças e adolescentes que se soltem e aprendem as técnicas e a forma correta de usufruir da sua voz, coral Adulto faz-se necessário para que nossos munícipes trabalhem a voz, a respiração e soltar as emoções, a dança é uma ótima aliada do bem-estar, autoestima e saúde.';

export const DEFAULT_CONFIG = {
    nomeOrganizacao: 'INSTITUTO DESPORTIVO ASSISTENCIAL E CULTURAL DE IPORÃ DO OESTE',
    cnpj: '05.758.675/0001-18',
    projeto: 'Organização e Desenvolvimento de Projetos Artísticos, Culturais e Desportivos',
    termoFomento: '',
    objeto: '',
    numeroRelatorio: '',
    dataRepasse: '',
    dataEncerramento: '',
    localEncerramento: '',
    municipio: 'Iporã do Oeste',
    valorAnual: '',
    metas: {},
};

// Número padrão do objeto derivado da parcela: "003/2026" (3 dígitos + "/" + ano).
export function numeroPadraoRelatorio(parcela) {
    const numero = parcela?.numero;
    const ano = parcela?.anoVigencia;
    if (numero == null || numero === '' || ano == null || ano === '') return '';
    return `${String(numero).padStart(3, '0')}/${ano}`;
}

// Mescla a configuração salva com os padrões. O objeto de Cultura é pré-preenchido
// apenas na primeira inicialização (chave `objeto` ausente); se a chave existe, mesmo
// vazia, a edição do usuário é preservada. Esporte mantém objeto vazio por padrão.
export function mesclarConfig(carregado, categoria = '') {
    const c = carregado && typeof carregado === 'object' && !Array.isArray(carregado) ? carregado : {};
    const objetoSalvo = typeof c.objeto === 'string';
    const objetoPadrao = String(categoria || '').toUpperCase() === 'CULTURA' ? OBJETO_PADRAO_CULTURA : '';
    return {
        ...DEFAULT_CONFIG,
        ...c,
        objeto: objetoSalvo ? c.objeto : objetoPadrao,
        metas: (c.metas && typeof c.metas === 'object' && !Array.isArray(c.metas)) ? c.metas : {},
    };
}

// Campos complementares por ação (meta física / plano físico).
export const CAMPOS_META = [
    { chave: 'unidade', rotulo: 'Unidade' },
    { chave: 'quantidade', rotulo: 'Quantidade' },
    { chave: 'valorAnualPrevisto', rotulo: 'Valor anual previsto (R$)' },
    { chave: 'objetivo', rotulo: 'Descrição / Objetivo' },
    { chave: 'contratoProfessor', rotulo: 'Contrato / Professor / Detalhes' },
    { chave: 'resultadoJustificativa', rotulo: 'Alunos / Resultado / Justificativa' },
];

export function metaDe(config, nomeAcao) {
    return (config?.metas && config.metas[nomeAcao]) || {};
}

// Situação de execução informada pelo usuário por meta/atividade.
// Padrão é sempre "NAO_INFORMADO": a execução física nunca é presumida pelas despesas.
export const STATUS_EXECUCAO_META = [
    { valor: 'NAO_INFORMADO', rotulo: 'Não informado' },
    { valor: 'SIM', rotulo: 'Sim' },
    { valor: 'PARCIAL', rotulo: 'Parcial' },
    { valor: 'NAO', rotulo: 'Não' },
];

const STATUS_VALIDOS = new Set(STATUS_EXECUCAO_META.map((s) => s.valor));

export function statusExecucaoDe(config, nomeAcao) {
    const v = metaDe(config, nomeAcao).metaExecutada;
    return STATUS_VALIDOS.has(v) ? v : 'NAO_INFORMADO';
}

export function rotuloStatusExecucao(valor) {
    return STATUS_EXECUCAO_META.find((s) => s.valor === valor)?.rotulo || 'Não informado';
}

// ---------------------------------------------------------------------------
// Geração do texto do relatório (formatado e copiável).
// ---------------------------------------------------------------------------
const fmtLinhaValor = (rotulo, valorCents, moeda = 'R$ ') => {
    return `  ${rotulo}: ${moeda}${formatCents(valorCents)}`;
};

const descricaoFavorecidos = (grupo) => {
    if (!grupo.instrutores || grupo.instrutores.length === 0) return [];
    return grupo.instrutores.map((f) => {
        const rotulo = f.ehInstrutor ? 'Professor(a)' : 'Favorecido';
        const nome = f.nome || 'Sem favorecido identificado';
        const lanc = f.count > 1 ? ` — ${f.count} lançamentos` : '';
        return `  ${rotulo}: ${nome} — R$ ${formatCents(f.totalCents)}${lanc}`;
    });
};

export function gerarRelatorio({ config, parcela, agreg, saldoCalculadoCents, estimativas = [] }) {
    const linhas = [];
    const push = (s = '') => linhas.push(s);
    const linhaEmBranco = () => push();

    const org = (config.nomeOrganizacao || '').trim();
    const cnpj = (config.cnpj || '').trim();
    const projeto = (config.projeto || '').trim();
    const objeto = (config.objeto || '').trim();
    const termo = (config.termoFomento || '').trim();
    const valorAnual = (config.valorAnual || '').toString().trim();
    const dataRepasse = (config.dataRepasse || '').trim();
    const dataEncerramento = (config.dataEncerramento || '').trim();
    const localEncerramento = (config.localEncerramento || '').trim();
    const municipio = (config.municipio || '').trim();

    const valorInicialCents = toCents(parcela?.valorInicial);
    const meses = (parcela?.mesesReferencia || '').trim();
    const numero = parcela?.numero != null ? String(parcela.numero) : '';
    const anoVigencia = parcela?.anoVigencia != null ? String(parcela.anoVigencia) : '';

    const categoria = String(parcela?.categoria || '').trim().toUpperCase();
    const numeroObjeto = (config.numeroRelatorio || '').toString().trim() || numeroPadraoRelatorio(parcela);
    const totalPrevistoCents = totalEstimativasCents(estimativas);

    const semMetas = !agreg.metas.length;
    const semAdmin = !agreg.administrativo.length;
    const semIndireto = !agreg.indireto.length;
    const semOutras = !agreg.outras.length;

    // Contagem das situações informadas para o título da seção de metas.
    const contagemStatus = { SIM: 0, PARCIAL: 0, NAO: 0, NAO_INFORMADO: 0 };
    agreg.metas.forEach((g) => { contagemStatus[statusExecucaoDe(config, g.nome)] += 1; });

    push(`RELATÓRIO DE EXECUÇÃO DO OBJETO${categoria ? ` ${categoria}` : ''}${numeroObjeto ? ` N. ${numeroObjeto}` : ''}`);
    linhaEmBranco();

    push('1. IDENTIFICAÇÃO DA ORGANIZAÇÃO');
    push(`   Organização: ${org || '(não informado)'}`);
    push(`   CNPJ: ${cnpj || '(não informado)'}`);
    linhaEmBranco();

    push('2. INSTRUMENTO');
    push(`   Termo de Fomento nº ${termo || '(não informado)'}`);
    linhaEmBranco();

    push('3. PROJETO');
    push(`   ${projeto || '(não informado)'}`);
    linhaEmBranco();

    push('4. OBJETO');
    push(`   ${objeto || '(não informado)'}`);
    linhaEmBranco();

    push('5. VALOR ANUAL DO REPASSE');
    push(`   R$ ${valorAnual || '(não informado)'}`);
    linhaEmBranco();

    push('6. DADOS DA PARCELA');
    push(`   Parcela nº ${numero}${meses ? ` — ${meses}` : ''}${anoVigencia ? ` (${anoVigencia})` : ''}`);
    if (dataRepasse) push(`   Data do repasse: ${dataRepasse}`);
    push(`   Valor repassado na parcela: R$ ${formatCents(valorInicialCents)}`);
    push(`   Valor total previsto na parcela (soma das estimativas): R$ ${formatCents(totalPrevistoCents)}`);
    push('   Aviso: as estimativas são cadastradas por parcela e não estão vinculadas automaticamente às atividades; os valores anuais previstos por atividade seguem os campos editáveis por ação.');
    linhaEmBranco();

    // ---- Metas e atividades ----
    if (semMetas) {
        push('7. METAS E ATIVIDADES');
        push('   Nenhuma meta/atividade com despesa lançada nesta parcela.');
    } else {
        push(`7. METAS E ATIVIDADES — SITUAÇÃO INFORMADA: ${contagemStatus.SIM} Sim, ${contagemStatus.PARCIAL} Parcial, ${contagemStatus.NAO} Não, ${contagemStatus.NAO_INFORMADO} Não informado`);
        agreg.metas.forEach((g, i) => {
            const m = metaDe(config, g.nome);
            push(`   ${i + 1}. ${g.nome}`);
            push(`      Meta executada?: ${rotuloStatusExecucao(statusExecucaoDe(config, g.nome))}`);
            if ((m.unidade || '').trim() || (m.quantidade || '').trim()) {
                const fisica = [m.unidade, m.quantidade].filter((v) => (v || '').toString().trim()).join(' — ');
                push(`      Meta física: ${fisica}`);
            }
            if ((m.valorAnualPrevisto || '').toString().trim()) {
                push(`      Valor anual previsto: R$ ${m.valorAnualPrevisto}`);
            }
            if ((m.objetivo || '').trim()) push(`      Objetivo: ${m.objetivo.trim()}`);
            if ((m.contratoProfessor || '').trim()) push(`      Contrato/Professor: ${m.contratoProfessor.trim()}`);
            if ((m.resultadoJustificativa || '').trim()) push(`      Alunos/Resultado/Justificativa: ${m.resultadoJustificativa.trim()}`);
            push(fmtLinhaValor('Despesas registradas na parcela', g.totalCents));
            descricaoFavorecidos(g).forEach(push);
        });
    }
    linhaEmBranco();

    // ---- Custos administrativos ----
    push('8. CUSTOS ADMINISTRATIVOS');
    if (semAdmin) {
        push('   Nenhuma despesa administrativa lançada nesta parcela.');
    } else {
        agreg.administrativo.forEach((g, i) => {
            push(`   ${i + 1}. ${g.nome} — R$ ${formatCents(g.totalCents)}`);
            descricaoFavorecidos(g).forEach(push);
        });
    }
    push(fmtLinhaValor('Total administrativo', agreg.totalAdminCents));
    linhaEmBranco();

    // ---- Custos indiretos ----
    push('9. CUSTOS INDIRETOS');
    if (semIndireto) {
        push('   Nenhuma despesa indireta lançada nesta parcela.');
    } else {
        agreg.indireto.forEach((g, i) => {
            push(`   ${i + 1}. ${g.nome} — R$ ${formatCents(g.totalCents)}`);
            descricaoFavorecidos(g).forEach(push);
        });
    }
    push(fmtLinhaValor('Total indireto', agreg.totalIndiretoCents));
    linhaEmBranco();

    // ---- Outras despesas ----
    push('10. OUTRAS DESPESAS (SEM AÇÃO VINCULADA)');
    if (semOutras) {
        push('   Nenhuma despesa sem ação vinculada nesta parcela.');
    } else {
        agreg.outras.forEach((g, i) => {
            push(`   ${i + 1}. ${g.nome || 'Despesas sem ação'} — R$ ${formatCents(g.totalCents)}`);
            descricaoFavorecidos(g).forEach(push);
        });
    }
    push(fmtLinhaValor('Total outras despesas', agreg.totalOutrasCents));
    linhaEmBranco();

    // ---- Demonstrativo financeiro ----
    push('11. DEMONSTRATIVO FINANCEIRO');
    push(fmtLinhaValor('Despesas registradas em metas e atividades', agreg.totalMetasCents));
    push(fmtLinhaValor('Custos administrativos', agreg.totalAdminCents));
    push(fmtLinhaValor('Custos indiretos', agreg.totalIndiretoCents));
    push(fmtLinhaValor('Outras despesas', agreg.totalOutrasCents));
    push(fmtLinhaValor('TOTAL GERAL DE DESPESAS REGISTRADAS', agreg.totalGeralCents));
    linhaEmBranco();

    push('12. SALDO A DEVOLVER AO MUNICÍPIO');
    push(`   Saldo a devolver (repasse menos despesas cadastradas): R$ ${formatCents(saldoCalculadoCents)}`);
    linhaEmBranco();

    push('13. TOTAL REPASSADO');
    push(`   R$ ${formatCents(valorInicialCents)}`);
    linhaEmBranco();

    push('14. ENCERRAMENTO');
    const local = [municipio, localEncerramento].filter(Boolean).join(', ');
    if (dataEncerramento) push(`   ${local ? local + ', ' : ''}${dataEncerramento}`);
    else if (local) push(`   ${local}`);

    return linhas.join('\n');
}
