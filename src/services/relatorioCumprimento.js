// Serviço do "Relatório de Cumprimento".
// Reúne lógica pura (moeda, normalização, classificação), o template fiel ao
// modelo oficial (7 metas + 14 projetos), a atribuição de despesas por
// professor/ação, a persistência no navegador e a produção do HTML/txt do
// relatório. Sem efeitos colaterais além do localStorage.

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

// Converte um valor monetário (string em formato brasileiro "3.262,00", número ou
// string numérica) para centavos inteiros. Usado para os valores previstos do
// template (mensal/anual) que chegam como texto com vírgula decimal.
export function moedaParaCents(valor) {
    if (valor == null) return 0;
    const s = String(valor).trim();
    if (!s) return 0;
    let num;
    if (s.includes(',')) {
        num = Number(s.replace(/\./g, '').replace(',', '.'));
    } else {
        num = Number(s);
    }
    if (!Number.isFinite(num)) return 0;
    return Math.round(num * 100);
}

// ---------------------------------------------------------------------------
// Rateio ponderado em centavos.
// `cents` é o total inteiro a distribuir; `pesos` são os pesos de cada linha
// (valores monetários em reais — string/número), convertidos internamente para
// centavos. Usa o método do "maior resto" para que a soma das partes preserve
// exatamente o total, mesmo quando a divisão não é exata.
// ---------------------------------------------------------------------------
export function ratearCents(cents, pesos) {
    const ws = (pesos || []).map((w) => Math.max(0, moedaParaCents(w)));
    if (ws.length === 0) return [];

    const total = ws.reduce((a, b) => a + b, 0);
    if (total <= 0) {
        // Pesos todos nulos: divisão igualitária com resto nos primeiros.
        const n = ws.length;
        const base = Math.floor(cents / n);
        let resto = cents - base * n;
        return ws.map(() => {
            const v = base + (resto > 0 ? 1 : 0);
            if (resto > 0) resto -= 1;
            return v;
        });
    }

    const partes = ws.map((w) => Math.floor((cents * w) / total));
    let resto = cents - partes.reduce((a, b) => a + b, 0);
    if (resto > 0) {
        // Ordena pelo maior resto fracionário (desempate: maior peso, depois índice).
        const restos = ws.map((w) => (cents * w) % total);
        const ordem = ws.map((_, i) => i).sort(
            (a, b) => (restos[b] - restos[a]) || (ws[b] - ws[a]) || (a - b)
        );
        for (let k = 0; k < resto; k += 1) {
            partes[ordem[k % ordem.length]] += 1;
        }
    }
    return partes;
}

// ---------------------------------------------------------------------------
// Normalização de texto (remove acento, caixa baixa, espaços duplicados).
// Usada no casamento EXATO de nomes de instrutores (sem includes parcial).
// ---------------------------------------------------------------------------
export function normalizarTexto(valor) {
    return String(valor ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

// Transforma uma lista de aliases digitada pelo usuário ("Luis Sehn, Luís Sehn")
// em um array limpo, sem duplicatas (comparação insensível a acento/caixa) e
// preservando a grafia original de cada alias para exibição.
export function normalizarAliases(str) {
    const vistos = new Set();
    const out = [];
    for (const parte of String(str ?? '').split(/[,;]/)) {
        const t = parte.trim();
        if (!t) continue;
        const chave = normalizarTexto(t);
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        out.push(t);
    }
    return out;
}

// ---------------------------------------------------------------------------
// Tokenização para casamento "tolerante" de nomes/ações.
// A normalização remove acentos/caixa; os tokens são sequências alfanuméricas.
// ---------------------------------------------------------------------------

// Partículas de ligação que não identificam uma pessoa (nomes próprios).
const PARTICULAS = new Set([
    'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'na', 'no', 'nas', 'nos',
    'a', 'as', 'o', 'os', 'ao', 'aos', 'um', 'uma', 'uns', 'umas',
    'para', 'com', 'sem', 'por',
]);

// Palavras genéricas de ação — presentes em quase todo lançamento/título e que
// não distinguem um projeto do outro.
const PALAVRAS_GENERICAS_ACAO = new Set([
    'professor', 'professora', 'instrutor', 'instrutora', 'aula', 'aulas',
    'atividade', 'atividades', 'grupo', 'projeto', 'municipal', 'municipio',
    'prefeitura', 'secretaria', 'esporte', 'esportes', 'cultura', 'ginasio',
    'gerr', 'termo', 'fomento', 'horas', 'hora', 'semanais', 'semanal', 'mes',
]);

// Quebra um valor em tokens alfanuméricos já normalizados (sem acento, caixa baixa).
function quebrarTokens(valor) {
    return String(valor ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .match(/[a-z0-9]+/g) || [];
}

// Tokens de um NOME: remove partículas de ligação e tokens muito curtos (< 2),
// preservando os componentes que de fato identificam a pessoa.
export function tokensNome(valor) {
    return quebrarTokens(valor)
        .filter((t) => t.length >= 2 && !PARTICULAS.has(t));
}

// Tokens de uma AÇÃO/TÍTULO: remove partículas e palavras genéricas, mantendo
// apenas tokens relevantes com 3+ caracteres.
export function tokensAcao(valor) {
    return quebrarTokens(valor)
        .filter((t) => t.length >= 3 && !PARTICULAS.has(t) && !PALAVRAS_GENERICAS_ACAO.has(t));
}

// Distância de Levenshtein (programação dinâmica) usada na tolerância de grafia
// de tokens de NOME (não é usada em tokens de ação — o casamento por ação segue exato).
export function levenshtein(a, b) {
    const s = String(a ?? '');
    const t = String(b ?? '');
    if (s === t) return 0;
    const m = s.length;
    const n = t.length;
    if (m === 0) return n;
    if (n === 0) return m;

    let prev = new Array(n + 1).fill(0).map((_, j) => j);
    let curr = new Array(n + 1).fill(0);
    for (let i = 1; i <= m; i += 1) {
        curr[0] = i;
        for (let j = 1; j <= n; j += 1) {
            const custo = s[i - 1] === t[j - 1] ? 0 : 1;
            curr[j] = Math.min(
                prev[j] + 1,       // deleção
                curr[j - 1] + 1,   // inserção
                prev[j - 1] + custo // substituição
            );
        }
        [prev, curr] = [curr, prev];
    }
    return prev[n];
}

// Dois tokens de NOME são "parecidos" quando são iguais ou, sendo ambos com
// 4+ caracteres, diferem por no máximo uma edição (tolera um erro de digitação
// em sobrenomes, sem aceitar casamentos de tokens curtos).
export function tokenParecido(a, b) {
    if (a === b) return true;
    if (a.length < 4 || b.length < 4) return false;
    return levenshtein(a, b) <= 1;
}

// Extrai o(s) nome(s) do professor a partir do campo `projeto.professor`,
// cortando em separadores como "–", " - ", "(" ou a palavra "Contrato".
// Ex.: "Marcos Adam – Contrato n.015/2026" → ["Marcos Adam"].
export function nomesDoProfessor(projeto) {
    const valor = String(projeto?.professor ?? '');
    const corte = valor.split(/\s*[–—]\s*|\s+-\s+|\(|Contrato/i)[0] || '';
    return normalizarAliases(corte);
}

// ---------------------------------------------------------------------------
// Classificação de ações por nome (custos indiretos / administrativos / metas).
// ---------------------------------------------------------------------------
export function classificarAcao(nome) {
    const n = normalizarTexto(nome);
    if (/indirect|indiret/.test(n)) return 'INDIRETO';
    if (/administrativ|gest[aa]o/.test(n)) return 'ADMINISTRATIVO';
    return 'META';
}

export const REGEX_ADMIN = /administrativ|gest[aa]o/;
export const REGEX_INDIRETO = /indirect|indiret/;

// ---------------------------------------------------------------------------
// Agregação genérica de despesas (mantida para compatibilidade / resumo).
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

// ---------------------------------------------------------------------------
// Template oficial (Cultura). Valores "previstos" são defaults do modelo;
// apenas os valores "executados" são calculados a partir das despesas.
// ---------------------------------------------------------------------------
export const CNPJ_INDACI = '05.758.675/0001-18';

export const OBJETO_PADRAO_CULTURA =
    'Organização e desenvolvimento das atividades artísticas, culturais e desportivas em parceria com o município com oficinas de violão onde o aluno começa do básico até o avançado, banda municipal onde tem a oportunidade de aprender vários instrumentos bem como de sopro, oficina de gaita na qual aprende a dedilhar os dedos e compor arranjos musicais, coral infanto Juvenil proporciona a crianças e adolescentes que se soltem e aprendem as técnicas e a forma correta de usufruir da sua voz, coral Adulto faz-se necessário para que nossos munícipes trabalhem a voz, a respiração e soltar as emoções, a dança é uma ótima aliada do bem-estar, autoestima e saúde.';

// 7 grupos fixos de metas (Tabela 1). `professores` (normalizados) determina o
// grupo unívoco; `tipo` ADMIN/INDIRETO usa palavra-chave da ação.
export const METAS_TEMPLATE = [
    {
        id: 'meta-danca',
        titulo: '1 – Atividades de dança',
        unidade: 'UN/02',
        valorAnual: '52.000,00',
        professores: ['marcos adam', 'juliane jantsch'],
        status: 'SIM',
        justificativa: 'Sim, executado por Marcos Adam e Juliane Jantsch;',
    },
    {
        id: 'meta-canto',
        titulo: '2 – Atividades de Canto Coral',
        unidade: 'UN /03',
        valorAnual: '110.000,00',
        professores: ['felipe babick', 'luis sehn', 'tonico wolfart'],
        status: 'SIM',
        justificativa: 'Sim – Executado por Felipe Babick, Luis Sehn e Tonico Wolfart',
    },
    {
        id: 'meta-admin',
        titulo: '3 – Despesas Administrativas e Gestão',
        unidade: 'UN/01',
        valorAnual: '25.000,00',
        tipo: 'ADMIN',
        professores: [],
        justificativa: '',
    },
    {
        id: 'meta-escola',
        titulo: '4 – Escola de Música',
        unidade: 'UN/04',
        valorAnual: '169.000,00',
        professores: ['alan junior mayer', 'felipe borba', 'fernando borba', 'jonathan kich leite'],
        status: 'SIM',
        justificativa: 'Sim – executado Alan Mayer, Felipe Borba, Fernando Borda e Jonathan Leite;',
    },
    {
        id: 'meta-indireto',
        titulo: '5 – Despesas Indiretas',
        unidade: 'UN/01',
        valorAnual: '36.000,00',
        tipo: 'INDIRETO',
        professores: [],
        justificativa: '/',
    },
    {
        id: 'meta-grupo-musica',
        titulo: '6 – Atividades Grupo de Música',
        unidade: 'UN/02',
        valorAnual: '75.000,00',
        professores: ['jonathan leite', 'darlei bienert'],
        status: 'SIM',
        justificativa: 'Sim, executado por Jonathan Leite e Darlei Bienert;',
    },
    {
        id: 'meta-movimento',
        titulo: '7- Movimento Cultural',
        unidade: 'UN/01',
        valorAnual: '5.300,00',
        professores: ['rogerio kochhann'],
        status: 'SIM',
        justificativa: 'Sim, executado por Rogério Kochhann',
    },
];

// 14 linhas do plano de aplicação (Tabela 2). `professores`/`keywords`
// (normalizados) são metadados de casamento; `keywords` desambigua professores
// que figuram em mais de uma linha (Felipe Babick, Luís Sehn).
export const PROJETOS_TEMPLATE = [
    {
        id: 'p-ctg',
        projeto: 'Professor de Dança para o Centro de Tradições Gaúchas - CTG',
        meta: 'O projeto tem por objetivo atender crianças, adolescentes e adultos do município, consistindo na prestação de serviços de instrutor e coordenador do CTG, ministrando aulas teóricas e práticas com carga horária de 20 horas semanais.',
        mensal: '2.355,00',
        anual: '25.905,00',
        professor: 'Marcos Adam – Contrato n.015/2026',
        resultado: 'O projeto atendeu em torno de 25 alunos, foram apresentadas lista de presença, relatório e fotos que comprovam as aulas. Sim, consideramos que o objetivo foi atendido.',
        metaId: 'meta-danca',
        professores: ['marcos adam'],
        keywords: [],
    },
    {
        id: 'p-alemas',
        projeto: 'Professor de Dança para o grupo de danças Alemãs',
        meta: 'O projeto tem por objetivo atender crianças, adolescentes e adultos do município, ministrando aulas teóricas e práticas com carga horaria de 10 horas semanais.',
        mensal: '2.355,00',
        anual: '38.500,00',
        professor: 'Juliane Jantsch – Contrato n. 013/2026',
        resultado: 'O projeto atendeu em torno de 24 alunos. Foi apresentada lista de presença e fotos. Sim, consideramos que o objetivo foi atendido.',
        metaId: 'meta-danca',
        professores: ['juliane jantsch'],
        keywords: [],
    },
    {
        id: 'p-gaita',
        projeto: 'Professor de música para aulas de gaita',
        meta: 'O projeto tem por objetivo atender as crianças, adolescentes e adultos do município, dos fundamentos básicos ao avançado, com carga horária de 10 horas semanais',
        mensal: '3.000,00',
        anual: '33.000,00',
        professor: 'Alan Junior Mayer – Contrato n. 006/2026',
        resultado: 'O projeto atendeu em torno de 16 alunos, conforme demonstrado na lista de presenças, também apresentou foto que comprova a execução das aulas. Sim, consideramos que o objetivo foi atendido.',
        metaId: 'meta-escola',
        professores: ['alan junior mayer'],
        keywords: [],
    },
    {
        id: 'p-orquestra',
        projeto: 'Professor/maestro/regente para aulas de Orquestra',
        meta: 'O projeto tem por objetivo atender crianças, adolescentes e adultos do município, com uma carga horária de 8 horas semanais',
        mensal: '3.500,00',
        anual: '38.500,00',
        professor: 'Jonathan Leite – Contrato N. 008/2026',
        resultado: 'O projeto de orquestra atendeu em torno de 12 alunos, conforme lista de presenças, relatório e fotos.',
        metaId: 'meta-grupo-musica',
        professores: ['jonathan leite'],
        keywords: [],
    },
    {
        id: 'p-coral-infanto',
        projeto: 'Professor/maestro/regente de música para aulas do coral Infanto',
        meta: 'O projeto tem por objetivo atender crianças e adolescentes do município de Iporã do Oeste, com uma carga horária de 04 horas semanais',
        mensal: '1.631,00',
        anual: '17.941,00',
        professor: 'Felipe Babick – Contrato N. 001/2026',
        resultado: 'O projeto atendeu em torno de 32 alunos, conforme demonstrado na lista de presenças, também contém foto, consideramos que o objetivo foi atendido. Sim, consideramos que o objetivo foi atendido.',
        metaId: 'meta-canto',
        professores: ['felipe babick'],
        keywords: ['infanto'],
    },
    {
        id: 'p-coral-quilombo',
        projeto: 'Professor/maestro/regente de música para aulas do coral da Linha Quilombo e São Lourenço',
        meta: 'O projeto tem por objetivo atender crianças, adolescentes e adultos do município. Instrutor, regente e maestro do Coral com uma carga horária de 08 horas semanais',
        mensal: '3.262,00',
        anual: '35.882,00',
        professor: 'Tonico Wolfart – Contrato N. 017/2026',
        resultado: 'O projeto atendeu 22 alunos em São Lourenço e 17 alunos em Quilombo, contém lista de presença, relatório e fotos. Sim, consideramos que o objetivo foi atendido, a meta cumprida.',
        metaId: 'meta-canto',
        professores: ['tonico wolfart'],
        keywords: [],
    },
    {
        id: 'p-coral-monte-maria',
        projeto: 'Professor/maestro/regente de música para aulas do coral da Linha Monte Maria',
        meta: 'O projeto tem por objetivo atender crianças, adolescentes do município, com uma carga horaria de 04 horas semanais',
        mensal: '1.631,00',
        anual: '17.941,00',
        professor: 'Felipe Babick – Contrato N. 001/2026',
        resultado: 'O projeto atendeu 16 alunos, conforme lista de presenças, relatório e fotos. Sim, consideramos que o objetivo foi atendido, a meta cumprida.',
        metaId: 'meta-canto',
        professores: ['felipe babick'],
        keywords: ['monte maria'],
    },
    {
        id: 'p-coral-cidade',
        projeto: 'Professor/maestro/regente de música para aulas do coral da Cidade Iporã do Oeste',
        meta: 'O projeto tem por objetivo atender adolescentes e adultos do município, com uma carga horária de 04 horas semanais',
        mensal: '1.631,00',
        anual: '17.941,00',
        professor: 'Luís Sehn – Contrato n. 007/2026',
        resultado: 'O projeto atendeu 32 alunos, contem lista de presença e foto que comprova a execução objeto. Sim, consideramos que o objetivo foi atingido.',
        metaId: 'meta-canto',
        professores: ['luis sehn'],
        keywords: ['cidade'],
    },
    {
        id: 'p-coral-macucozinho',
        projeto: 'Professor/maestro/regente de música para aulas do coral da Linha Macucozinho',
        meta: 'O projeto tem por objetivo atender crianças, adolescentes do município, com uma carga horária de 04 horas semanais',
        mensal: '1.631,00',
        anual: '17.941,00',
        professor: 'Luís Sehn – Contrato n. 007/2026',
        resultado: 'O projeto atendeu 18 alunos, contém lista de presença e foto que comprova a execução do objeto. Sim, consideramos que o objetivo foi atingido.',
        metaId: 'meta-canto',
        professores: ['luis sehn'],
        keywords: ['macucozinho'],
    },
    {
        id: 'p-fanfarra',
        projeto: 'Professor/instrutor de grupo de Fanfarra',
        meta: 'O projeto tem por objetivo atender crianças, adolescentes e adultos do município, com uma carga horaria de 10 horas semanais',
        mensal: '3.500,00',
        anual: '38.500,00',
        professor: 'Darlei Bienert – Contrato n. 004/2026',
        resultado: 'O projeto atendeu em torno de 60 alunos, conforme consta em lista de presença, relatório e fotos. Sim, consideramos que o objetivo foi atendido.',
        metaId: 'meta-grupo-musica',
        professores: ['darlei bienert'],
        keywords: [],
    },
    {
        id: 'p-violao',
        projeto: 'Instrutor/Professor de aulas de violão, cidade e São Lourenço',
        meta: 'O projeto tem por objetivo atender crianças, adolescentes e adultos do município, com uma carga horaria de 20 horas semanais.',
        mensal: '3.520,00',
        anual: '38.720,00',
        professor: 'Fernando Borba – Contrato n. 003/2026',
        resultado: 'O projeto atendeu em torno de 73 alunos na cidade e 55 em São Lourenço, conforme consta em lista de presença, relatório e fotos. Sim, consideramos que o objetivo foi atendido.',
        metaId: 'meta-escola',
        professores: ['fernando borba'],
        keywords: [],
    },
    {
        id: 'p-teclado',
        projeto: 'Instrutor/Professor de aulas de teclado, cidade e São Lourenço',
        meta: 'O projeto tem por objetivo atender crianças, adolescentes e adultos do município, com uma carga horaria de 20 horas semanais.',
        mensal: '3.520,00',
        anual: '38.720,00',
        professor: 'Felipe Borba – Contrato n. 002/2026',
        resultado: 'O projeto atendeu em torno de 48 alunos na cidade e 46 em São Lourenço, conforme consta em lista de presença, relatório e fotos. Sim, consideramos que o objetivo foi atendido.',
        metaId: 'meta-escola',
        professores: ['felipe borba'],
        keywords: [],
    },
    {
        id: 'p-escoteiros',
        projeto: 'Instrutor/Regente de grupo Escoteiros',
        meta: 'O projeto tem por objetivo atender crianças e adolescentes do município, com uma carga horaria de 02 horas semanais.',
        mensal: '480,00',
        anual: '5.280,00',
        professor: 'Rogério Kochhann – Contrato n. 005/2026',
        resultado: 'O projeto foi atendido, conforme consta em lista de presença, relatório e fotos. Sim, consideramos que o objetivo foi atendido.',
        metaId: 'meta-movimento',
        professores: ['rogerio kochhann'],
        keywords: [],
    },
    {
        id: 'p-musicalizacao',
        projeto: 'Instrutor/Professor de aulas de musicalização na escola CIEF e CIER.',
        meta: 'O projeto tem por objetivo atender crianças e adolescentes das escolas CIEF e CIER do município, com uma carga horaria de 10 horas semanais.',
        mensal: '5.278,00',
        anual: '58.058,00',
        professor: 'Jonathan Kich Leite – Contrato n. 008/2026',
        resultado: 'O projeto atendeu em torno de 105 alunos na escola CIER e 56 na escola CIEF, conforme consta em lista de presença, relatório e fotos. Sim, consideramos que o objetivo foi atendido.',
        metaId: 'meta-escola',
        professores: ['jonathan kich leite'],
        keywords: [],
    },
];

// ---------------------------------------------------------------------------
// Configuração padrão
// ---------------------------------------------------------------------------
export const DEFAULT_CONFIG = {
    _versao: 3,
    nomeOrganizacao: 'INSTITUTO DESPORTIVO ASSISTENCIAL E CULTURAL DE IPORÃ DO OESTE',
    cnpj: CNPJ_INDACI,
    projeto: '',
    objeto: '',
    termoFomento: '',
    numeroRelatorio: '',
    dataRepasse: '',
    dataEncerramento: '',
    localEncerramento: '',
    municipio: 'Iporã do Oeste',
    valorAnual: '',
    totalAnualPrevisto: '',
    metas: [],
    projetos: [],
    vinculos: [],
};

const DEFAULTS_CULTURA = {
    projeto: 'Organização e Desenvolvimento de Projetos Artísticos, Culturais e Desportivos',
    objeto: OBJETO_PADRAO_CULTURA,
    termoFomento: '002/2026',
    numeroRelatorio: '003/2026',
    dataRepasse: '24/06/2026',
    dataEncerramento: '21 de setembro de 2026',
    localEncerramento: 'Iporã do Oeste',
    valorAnual: '472.300,00',
    totalAnualPrevisto: '435.424,00',
    metas: METAS_TEMPLATE,
    projetos: PROJETOS_TEMPLATE,
};

const CAMPOS_TEXTO = [
    'nomeOrganizacao', 'cnpj', 'projeto', 'objeto', 'termoFomento', 'numeroRelatorio',
    'dataRepasse', 'dataEncerramento', 'localEncerramento', 'municipio', 'valorAnual',
    'totalAnualPrevisto',
];

// Mescla a configuração salva com os padrões. Configurações com `_versao` 3 são
// respeitadas literalmente (campo vazio = usuário limpou); formatos antigos ou
// sem `_versao` caem nos padrões do modelo. Para Cultura o template é completo;
// para Esporte os arrays começam vazios.
export function mesclarConfig(carregado, categoria = '') {
    const c = carregado && typeof carregado === 'object' && !Array.isArray(carregado) ? carregado : {};
    const isCultura = String(categoria || '').toUpperCase() === 'CULTURA';
    const padroes = isCultura ? DEFAULTS_CULTURA : {};
    const base = { ...DEFAULT_CONFIG, ...padroes };
    const jaMigrado = c._versao === 3;

    const out = { ...base };
    for (const f of CAMPOS_TEXTO) {
        if (jaMigrado) {
            out[f] = typeof c[f] === 'string' ? c[f] : base[f];
        } else {
            out[f] = (typeof c[f] === 'string' && c[f] !== '') ? c[f] : base[f];
        }
    }
    out.metas = (Array.isArray(c.metas) && c.metas.length > 0) ? c.metas : (base.metas || []);
    out.projetos = (Array.isArray(c.projetos) && c.projetos.length > 0) ? c.projetos : (base.projetos || []);
    // Vínculos explícitos (professor/ação → projeto) são sempre preservados do
    // config carregado, independentemente da versão — decisões conscientes do usuário.
    out.vinculos = Array.isArray(c.vinculos) ? c.vinculos : [];

    // Backfill de metaId (projetos) e status (metas) a partir do template oficial,
    // sem sobrescrever edições já feitas pelo usuário (idempotente).
    out.metas = out.metas.map((m) => {
        const ref = (base.metas || []).find((b) => b.id && b.id === m.id);
        if (ref && ref.status != null && m.status == null) return { ...m, status: ref.status };
        return m;
    });
    out.projetos = out.projetos.map((p) => {
        const ref = (base.projetos || []).find((b) => b.id && b.id === p.id);
        if (ref && ref.metaId && !p.metaId) return { ...p, metaId: ref.metaId };
        return p;
    });
    out._versao = 3;
    return out;
}

// ---------------------------------------------------------------------------
// Cálculo / atribuição de despesas
// ---------------------------------------------------------------------------
function textoDaDespesa(d) {
    return normalizarTexto(`${d.descricao || ''} ${d.observacao || ''} ${d.acaoGerr || ''}`);
}

// Distribui as despesas entre as metas (Tabela 1) e as linhas de projeto
// (Tabela 2).
// Precedência de casamento (da mais específica para a mais genérica):
//   1. Vínculo explícito (professor/ação → projeto) configurado pelo usuário;
//   2. Admin/Indireto: palavra-chave na ação (não exigem meta física);
//   3. Ação/descrição (keywords) identifica uma linha única;
//   4. Nome do instrutor: exato contra aliases (`professores` + `nomesDoProfessor`);
//      sem exato, casamento tolerante por tokens (subconjunto, maior score único);
//   5. Ação: tokens do texto contra o título de cada projeto (único no topo, >= 2).
// - Mesma pessoa em várias linhas e sem identificação única => rateio ponderado
//   pelo valor mensal previsto (preserva o total, centavo a centavo).
// - As metas superiores são agregadas a partir das linhas de projeto via
//   `metaId` (meta-mãe), nunca pela unicidade do professor em uma única meta.
export function calcularRelatorio({ despesas = [], config }) {
    const metas = (config?.metas || []).map((m, i) => ({ ...m, indice: i }));
    const projetos = (config?.projetos || []).map((p, i) => ({ ...p, indice: i }));

    const metaPorId = new Map();
    metas.forEach((m, i) => { if (m.id) metaPorId.set(m.id, i); });

    // Fallback legado: professor → meta (usado apenas quando o projeto não tem metaId).
    const profParaMeta = new Map();
    metas.forEach((m) => (m.professores || []).forEach((p) => profParaMeta.set(normalizarTexto(p), m.indice)));

    // alias (normalizado) → lista de linhas de projeto daquele professor.
    // Inclui `p.professores` e os nomes extraídos de `p.professor` (ex.: "Marcos Adam – Contrato ...").
    const aliasParaProjetos = new Map();
    const registrarAlias = (alias, indice) => {
        const chave = normalizarTexto(alias);
        if (!chave) return;
        if (!aliasParaProjetos.has(chave)) aliasParaProjetos.set(chave, []);
        const lista = aliasParaProjetos.get(chave);
        if (!lista.includes(indice)) lista.push(indice);
    };
    projetos.forEach((p, i) => {
        (p.professores || []).forEach((alias) => registrarAlias(alias, i));
        nomesDoProfessor(p).forEach((alias) => registrarAlias(alias, i));
    });

    // Tokens de cada alias (para o casamento tolerante de nomes) e do título de
    // cada projeto (para o casamento/disambiguação por ação).
    const tokensPorAlias = new Map();
    aliasParaProjetos.forEach((_, chave) => tokensPorAlias.set(chave, new Set(tokensNome(chave))));
    const acaoTokensPorProjeto = projetos.map((p) => new Set(tokensAcao(p.projeto)));

    // Título de meta sem o número ordinal inicial ("2 – Atividades de Canto Coral"
    // → "Atividades de Canto Coral"), usado para casar a ação com a meta e para
    // mensagens/sugestões de revisão.
    const tituloLimpo = (titulo) => String(titulo ?? '').replace(/^\s*\d+\s*[–-]\s*/, '');
    // Tokens (de AÇÃO) do título de cada meta — para identificar a meta a partir
    // da ação da despesa (interseção exata; sem tolerância de grafia).
    const metaTokens = metas.map((m) => new Set(tokensAcao(tituloLimpo(m.titulo))));

    // id → índice de linha (para resolução de vínculos explícitos).
    const projetoPorId = new Map();
    projetos.forEach((p, i) => { if (p.id) projetoPorId.set(p.id, i); });

    // meta-mãe de cada projeto (metaId explícito > fallback professor).
    const projetoMetaIndex = projetos.map((p) => {
        if (p.metaId && metaPorId.has(p.metaId)) return metaPorId.get(p.metaId);
        for (const prof of (p.professores || [])) {
            const n = normalizarTexto(prof);
            if (profParaMeta.has(n)) return profParaMeta.get(n);
        }
        return -1;
    });

    const indiceMetaAdmin = metas.findIndex((m) => m.tipo === 'ADMIN');
    const indiceMetaIndireto = metas.findIndex((m) => m.tipo === 'INDIRETO');

    const vinculos = Array.isArray(config?.vinculos) ? config.vinculos : [];

    // Contagem de elementos comuns entre dois conjuntos (menor primeiro).
    const intersecao = (a, b) => {
        const [menor, maior] = a.size <= b.size ? [a, b] : [b, a];
        let cont = 0;
        for (const t of menor) if (maior.has(t)) cont += 1;
        return cont;
    };

    // Interseção tolerante (por grafia) entre conjuntos de tokens de NOME.
    // Análoga a `intersecao`, mas casa cada token do menor conjunto com qualquer
    // token "parecido" do maior (tokenParecido).
    const intersecaoAprox = (a, b) => {
        const [menor, maior] = a.size <= b.size ? [a, b] : [b, a];
        let cont = 0;
        for (const t of menor) {
            let achou = false;
            for (const u of maior) {
                if (tokenParecido(t, u)) { achou = true; break; }
            }
            if (achou) cont += 1;
        }
        return cont;
    };

    // Score de similaridade tolerante entre conjuntos de tokens de NOME: mantém a
    // regra de subconjunto (interseção aproximada === tamanho do menor conjunto)
    // e score = interseção / max(tamanhos). NÃO altera o casamento por ação.
    const scoreTokensAprox = (a, b) => {
        if (a.size === 0 || b.size === 0) return -1;
        const inter = intersecaoAprox(a, b);
        if (inter === 0 || inter !== Math.min(a.size, b.size)) return -1;
        return inter / Math.max(a.size, b.size);
    };

    // Todos os aliases empatados no MAIOR score do casamento tolerante (score >=
    // 0.5), ou null. Diferente da versão anterior, não desiste no empate: o
    // chamador decide se o empate é homônimo (vários aliases) e como resolver.
    const aliasesTolerantes = (nomeTokens) => {
        if (nomeTokens.size === 0) return null;
        let melhorScore = -1;
        let chaves = [];
        tokensPorAlias.forEach((aliasTokens, chave) => {
            const score = scoreTokensAprox(nomeTokens, aliasTokens);
            if (score > melhorScore) { melhorScore = score; chaves = [chave]; }
            else if (score >= 0 && score === melhorScore) chaves.push(chave);
        });
        if (melhorScore < 0.5 || chaves.length === 0) return null;
        return { score: melhorScore, chaves };
    };

    // Desambiguação por ação restrita a um conjunto de linhas candidatas: conta a
    // interseção de tokens do texto da despesa com o título de cada linha; só
    // resolve quando o topo é único e tem >= 2 tokens em comum.
    const desambiguarPorAcao = (indicesCandidatos, despesaTokens) => {
        let melhorIndice = -1;
        let melhorCont = 0;
        let empatado = false;
        for (const i of indicesCandidatos) {
            const cont = intersecao(despesaTokens, acaoTokensPorProjeto[i]);
            if (cont > melhorCont) { melhorCont = cont; melhorIndice = i; empatado = false; }
            else if (cont > 0 && cont === melhorCont) empatado = true;
        }
        if (melhorCont >= 2 && !empatado) return melhorIndice;
        return null;
    };

    // Índice da META identificada pela ação da despesa (interseção exata de
    // `textoAcaoTokens` com os tokens do título de cada meta). Só resolve quando
    // o topo é único E tem >= 2 tokens em comum; senão -1.
    const metaDaAcao = (despesaTokens) => {
        if (despesaTokens.size === 0) return -1;
        let melhor = 0;
        let melhorIndice = -1;
        let empatado = false;
        metaTokens.forEach((mt, i) => {
            const cont = intersecao(despesaTokens, mt);
            if (cont > melhor) { melhor = cont; melhorIndice = i; empatado = false; }
            else if (cont > 0 && cont === melhor) empatado = true;
        });
        if (melhor < 2 || empatado || melhorIndice < 0) return -1;
        return melhorIndice;
    };

    // Títulos dos projetos sugeridos para revisão. Quando a ação identifica uma
    // meta, prioriza os projetos dessa meta (até 3), completando com a
    // similaridade de ação existente.
    const sugestoesPara = (despesaTokens, metaAcao) => {
        const base = [];
        if (metaAcao >= 0) {
            projetos.forEach((p, i) => {
                if (base.length < 3 && projetoMetaIndex[i] === metaAcao) base.push(p.projeto);
            });
        }
        if (base.length < 3) {
            const restantes = projetos
                .map((p, i) => ({ titulo: p.projeto, cont: intersecao(despesaTokens, acaoTokensPorProjeto[i]) }))
                .filter((x) => x.cont > 0 && !base.includes(x.titulo))
                .sort((a, b) => b.cont - a.cont || String(a.titulo || '').localeCompare(String(b.titulo || ''), 'pt-BR'))
                .slice(0, 3 - base.length)
                .map((x) => x.titulo);
            base.push(...restantes);
        }
        return base;
    };

    // Motivo claro de revisão, conforme o que faltou para o casamento.
    // Com `metaAcao < 0`, mantém as mensagens originais (comportamento/testes).
    const motivoRevisar = (nomeOriginal, nomeProf, despesaTokens, metaAcao) => {
        if (metaAcao < 0) {
            if (nomeProf) return `Professor "${nomeOriginal}" não está vinculado a nenhum projeto.`;
            const contagens = projetos.map((p, i) => intersecao(despesaTokens, acaoTokensPorProjeto[i]));
            const melhor = Math.max(0, ...contagens);
            if (melhor > 0 && contagens.filter((c) => c === melhor).length > 1) {
                return 'A ação identifica mais de um projeto.';
            }
            return 'Sem professor e ação não identifica um projeto único.';
        }
        const metaTitulo = tituloLimpo(metas[metaAcao].titulo);
        if (nomeProf) return `Professor "${nomeOriginal}" não foi vinculado a um projeto da meta "${metaTitulo}".`;
        return `A ação pertence à meta "${metaTitulo}", mas não identifica um projeto único.`;
    };

    const projetosExecutado = projetos.map(() => 0);
    let adminCents = 0;
    let indiretoCents = 0;
    const revisar = [];

    for (const d of despesas || []) {
        const cents = toCents(d.valor);
        const nomeProf = normalizarTexto(d.nomeInstrutor);
        const acaoNorm = normalizarTexto(d.acaoGerr);
        const texto = textoDaDespesa(d);
        const textoAcao = `${d.acaoGerr || ''} ${d.descricao || ''} ${d.observacao || ''}`;
        const textoAcaoTokens = new Set(tokensAcao(textoAcao));
        // Meta identificada pela ação (índice único no topo com >= 2 tokens), ou -1.
        const metaAcao = metaDaAcao(textoAcaoTokens);

        // 1) Vínculo explícito (decisão consciente do usuário; precede admin/metas).
        let vinculo = null;
        for (const v of vinculos) {
            const vProf = normalizarTexto(v?.professor);
            const vAcao = normalizarTexto(v?.acao);
            // (a) mesmo professor E mesma ação (ação não vazia).
            if (vAcao && vProf === nomeProf && vAcao === acaoNorm) { vinculo = v; break; }
        }
        if (!vinculo) {
            for (const v of vinculos) {
                const vProf = normalizarTexto(v?.professor);
                const vAcao = normalizarTexto(v?.acao);
                // (b) mesmo professor e ação vazia ("qualquer ação deste professor").
                if (vProf && !vAcao && vProf === nomeProf) { vinculo = v; break; }
            }
        }
        if (!vinculo) {
            for (const v of vinculos) {
                const vProf = normalizarTexto(v?.professor);
                const vAcao = normalizarTexto(v?.acao);
                // (c) professor vazio e mesma ação ("qualquer professor desta ação").
                if (!vProf && vAcao && vAcao === acaoNorm) { vinculo = v; break; }
            }
        }
        if (vinculo?.projetoId && projetoPorId.has(vinculo.projetoId)) {
            projetosExecutado[projetoPorId.get(vinculo.projetoId)] += cents;
            continue;
        }

        if (REGEX_ADMIN.test(acaoNorm)) { adminCents += cents; continue; }
        if (REGEX_INDIRETO.test(acaoNorm)) { indiretoCents += cents; continue; }

        // Linhas cuja keyword aparece no texto da despesa (ação/descrição).
        const porTexto = projetos
            .map((p, i) => ({ i, chaves: (p.keywords || []).filter((k) => texto.includes(normalizarTexto(k))) }))
            .filter((x) => x.chaves.length > 0);

        let alvos; // índices das linhas que recebem o valor (rateio se >1)

        // Empurra a despesa para a fila de revisão com motivo/sugestões coerentes.
        const registrarRevisao = () => {
            revisar.push({
                nomeInstrutor: d.nomeInstrutor || '',
                acao: d.acaoGerr || '',
                descricao: d.descricao || d.observacao || '',
                valorCents: cents,
                emMeta: false,
                motivo: motivoRevisar(d.nomeInstrutor || '', nomeProf, textoAcaoTokens, metaAcao),
                sugestoes: sugestoesPara(textoAcaoTokens, metaAcao),
            });
        };

        if (porTexto.length === 1) {
            // Ação/descrição identifica uma única linha de projeto.
            alvos = [porTexto[0].i];
        } else {
            // a) Candidatos: alias exato; se vazio, união dos projetos dos aliases
            //    tolerantes empatados no maior score.
            let candidatos = aliasParaProjetos.get(nomeProf) || [];
            let homonimo = false;
            if (candidatos.length === 0) {
                const tolerantes = aliasesTolerantes(new Set(tokensNome(nomeProf)));
                if (tolerantes) {
                    const set = new Set();
                    tolerantes.chaves.forEach((chave) => {
                        (aliasParaProjetos.get(chave) || []).forEach((i) => set.add(i));
                    });
                    candidatos = Array.from(set);
                    homonimo = tolerantes.chaves.length > 1;
                }
            }

            // b) Restringe os candidatos à meta identificada pela ação (se houver).
            if (metaAcao >= 0 && candidatos.length > 0) {
                const filtrados = candidatos.filter((i) => projetoMetaIndex[i] === metaAcao);
                if (filtrados.length > 0) {
                    candidatos = filtrados;
                    homonimo = false; // a meta resolveu a ambiguidade de homônimos.
                }
            }

            if (candidatos.length === 1) {
                alvos = [candidatos[0]];
            } else if (candidatos.length > 1) {
                // Desambigua por texto (keywords), depois pela ação restrita; senão
                // rateia entre as linhas do professor (comportamento atual) — a não
                // ser em caso de homônimos sem identificação, que vão a revisão.
                const intersecaoTexto = porTexto.filter((x) => candidatos.includes(x.i)).map((x) => x.i);
                if (intersecaoTexto.length > 0) {
                    alvos = intersecaoTexto;
                } else {
                    const unico = desambiguarPorAcao(candidatos, textoAcaoTokens);
                    if (unico != null) {
                        alvos = [unico];
                    } else if (homonimo) {
                        registrarRevisao();
                        continue;
                    } else {
                        alvos = candidatos;
                    }
                }
            } else {
                // d) Sem candidatos: ação sobre todos os projetos; senão, se a meta
                //    tiver UM único projeto, atribui a ele; caso contrário, revisão.
                const unico = desambiguarPorAcao(projetos.map((p, i) => i), textoAcaoTokens);
                if (unico != null) {
                    alvos = [unico];
                } else if (metaAcao >= 0) {
                    const daMeta = projetos.map((p, i) => i).filter((i) => projetoMetaIndex[i] === metaAcao);
                    if (daMeta.length === 1) {
                        alvos = [daMeta[0]];
                    } else {
                        registrarRevisao();
                        continue;
                    }
                } else {
                    registrarRevisao();
                    continue;
                }
            }
        }

        if (alvos.length === 1) {
            projetosExecutado[alvos[0]] += cents;
        } else {
            const partes = ratearCents(cents, alvos.map((i) => projetos[i].mensal));
            alvos.forEach((i, k) => { projetosExecutado[i] += partes[k]; });
        }
    }

    // Agrega as metas superiores a partir das linhas de projeto (meta-mãe) + admin/indireto.
    const metasExecutado = metas.map(() => 0);
    if (indiceMetaAdmin >= 0) metasExecutado[indiceMetaAdmin] += adminCents;
    if (indiceMetaIndireto >= 0) metasExecutado[indiceMetaIndireto] += indiretoCents;
    projetos.forEach((p, i) => {
        const mi = projetoMetaIndex[i];
        if (mi >= 0) metasExecutado[mi] += projetosExecutado[i];
    });

    const totalGeralCents = (despesas || []).reduce((acc, d) => acc + toCents(d.valor), 0);
    const totalProjetosCents = projetosExecutado.reduce((a, b) => a + b, 0);
    const totalMetasCents = metasExecutado.reduce((a, b) => a + b, 0);
    const adminIndiretoCents = adminCents + indiretoCents;
    const revisarCents = revisar.reduce((a, r) => a + r.valorCents, 0);

    return {
        metasExecutado,
        projetosExecutado,
        adminCents,
        indiretoCents,
        adminIndiretoCents,
        revisar,
        revisarCents,
        totalProjetosCents,
        totalMetasCents,
        totalGeralCents,
    };
}

// ---------------------------------------------------------------------------
// Escape HTML (prevenção de XSS em conteúdo editável).
// ---------------------------------------------------------------------------
export function escapeHtml(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[c]));
}

const moeda = (cents) => `R$ ${formatCents(cents)}`;
const previsto = (txt) => {
    const t = String(txt ?? '').trim();
    return t ? `R$ ${t}` : 'R$ -';
};

// Estilos inline (Word preserva bordas/tabelas ao colar) + CSS para impressão.
const TABLE_BORDA = 'border-collapse: collapse; width: 100%;';
const CELL_BORDA = 'border: 1px solid #000000; padding: 4px 6px; vertical-align: top; text-align: left;';
const CELL_CENTER = 'border: 1px solid #000000; padding: 4px 6px; vertical-align: top; text-align: center;';
const CELL_RIGHT = 'border: 1px solid #000000; padding: 4px 6px; vertical-align: top; text-align: right;';

// CSS compartilhado para a pré-visualização em tela (impressão A4 paisagem).
export const CSS_RELATORIO = `
  body { font-family: Arial, Calibri, 'Segoe UI', sans-serif; font-size: 10pt; color: #000; }
  .titulo { text-align: center; font-weight: bold; margin: 10px 0 8px 0; }
  @page { size: A4 landscape; margin: 1.2cm; }
  @media print {
    table { page-break-inside: auto; }
    tr { page-break-inside: avoid; }
  }
`;

function cabecalhoHTML({ config, logoUrl }) {
    const municipio = escapeHtml(String(config.municipio || 'Iporã do Oeste').toUpperCase());
    const cnpj = escapeHtml(config.cnpj || CNPJ_INDACI);
    return `
  <table width="100%" cellpadding="0" cellspacing="0" style="border: none;">
    <tr>
      <td width="96" style="vertical-align: middle; border: none;">
        <img src="${escapeHtml(logoUrl)}" alt="INDACI" style="width: 82px; height: auto;" />
      </td>
      <td style="text-align: center; vertical-align: middle; border: none;">
        <div style="font-weight: bold;">ESTADO DE SANTA CATARINA</div>
        <div style="font-weight: bold;">${municipio}</div>
        <div style="font-weight: bold;">INSTITUTO DESPORTIVO, ASSISTENCIAL E CULTURAL DE IPOR&Atilde; DO OESTE - INDACI</div>
        <div>CNPJ ${cnpj}</div>
      </td>
    </tr>
  </table>`;
}

function boxIdentificacaoHTML({ config, parcela }) {
    const org = escapeHtml(config.nomeOrganizacao);
    const cnpj = escapeHtml(config.cnpj);
    const termo = escapeHtml(config.termoFomento);
    const projeto = escapeHtml(config.projeto);
    const objeto = escapeHtml(config.objeto);
    const valorAnual = escapeHtml(config.valorAnual);
    const dataRepasse = escapeHtml(config.dataRepasse);
    const numero = parcela?.numero != null ? String(parcela.numero) : '1';
    const valorInicial = formatCents(toCents(parcela?.valorInicial));
    return `
  <table style="${TABLE_BORDA}">
    <tr><td style="${CELL_BORDA}">Organiza&ccedil;&atilde;o: ${org}</td></tr>
    <tr><td style="${CELL_BORDA}">CNPJ: ${cnpj}</td></tr>
    <tr><td style="${CELL_BORDA}">Instrumento da Parceria: Termo de Fomento N. ${termo}</td></tr>
    <tr><td style="${CELL_BORDA}">Projeto: ${projeto}</td></tr>
    <tr><td style="${CELL_BORDA}">Objeto: ${objeto}</td></tr>
    <tr><td style="${CELL_BORDA}">Valor do repasse anual: R$ ${valorAnual}</td></tr>
    <tr><td style="${CELL_BORDA}">${numero}&ordf; parcela paga em ${dataRepasse}: R$ ${valorInicial}</td></tr>
  </table>`;
}

function tabelaMetasHTML({ config, resultado }) {
    const metas = config.metas || [];
    const linhas = metas.map((m, i) => {
        const status = (m.status && String(m.status).trim()) || '';
        const statusHtml = status ? `<strong>${escapeHtml(status)}</strong><br/>` : '';
        return `
      <tr>
        <td style="${CELL_BORDA}">${escapeHtml(m.titulo)}</td>
        <td style="${CELL_CENTER}">${escapeHtml(m.unidade)}</td>
        <td style="${CELL_RIGHT}">${escapeHtml(previsto(m.valorAnual))}</td>
        <td style="${CELL_RIGHT}">${escapeHtml(moeda(resultado.metasExecutado[i] ?? 0))}</td>
        <td style="${CELL_BORDA}">${statusHtml}${escapeHtml(m.justificativa)}</td>
      </tr>`;
    }).join('');
    return `
  <table style="${TABLE_BORDA}">
    <thead>
      <tr>
        <th style="${CELL_CENTER}">Metas propostas no<br/>Plano de Trabalho<br/>aprovado pelo Munic&iacute;pio</th>
        <th style="${CELL_CENTER}">Indicador F&iacute;sico<br/>Unidade/Quantidade</th>
        <th style="${CELL_CENTER}">Valor Previsto<br/>Anual R$</th>
        <th style="${CELL_CENTER}">Valor Executado<br/>na Parcela R$</th>
        <th style="${CELL_CENTER}">Meta Executada<br/>SIM / N&Atilde;O /<br/>JUSTIFICATIVA/OBSERVA&Ccedil;&Atilde;O</th>
      </tr>
    </thead>
    <tbody>${linhas}</tbody>
  </table>`;
}

function tabelaPlanoHTML({ config, parcela, resultado }) {
    const projetos = config.projetos || [];
    const linhas = projetos.map((p, i) => `
      <tr>
        <td style="${CELL_BORDA}">${escapeHtml(p.projeto)}</td>
        <td style="${CELL_BORDA}">${escapeHtml(p.meta)}</td>
        <td style="${CELL_RIGHT}">${escapeHtml(previsto(p.mensal))}</td>
        <td style="${CELL_RIGHT}">${escapeHtml(previsto(p.anual))}</td>
        <td style="${CELL_RIGHT}">${escapeHtml(moeda(resultado.projetosExecutado[i] ?? 0))}</td>
        <td style="${CELL_BORDA}"><strong>${escapeHtml(p.professor)}</strong><br/>${escapeHtml(p.resultado)}</td>
      </tr>`).join('');

    const valorInicialCents = toCents(parcela?.valorInicial);
    const saldoCents = valorInicialCents - resultado.totalGeralCents;
    const totalAnualPrevisto = escapeHtml(previsto(config.totalAnualPrevisto));

    let linhasTotais = `
      <tr>
        <td style="${CELL_BORDA}"><strong>TOTAL</strong></td>
        <td style="${CELL_BORDA}"></td><td style="${CELL_BORDA}"></td>
        <td style="${CELL_RIGHT}"><strong>${totalAnualPrevisto}</strong></td>
        <td style="${CELL_RIGHT}"><strong>${escapeHtml(moeda(resultado.totalProjetosCents))}</strong></td>
        <td style="${CELL_BORDA}"></td>
      </tr>
      <tr>
        <td style="${CELL_BORDA}">Valores correspondentes a despesas indiretas</td>
        <td style="${CELL_BORDA}"></td><td style="${CELL_BORDA}"></td><td style="${CELL_BORDA}"></td>
        <td style="${CELL_RIGHT}">${escapeHtml(moeda(resultado.indiretoCents))}</td>
        <td style="${CELL_BORDA}"></td>
      </tr>
      <tr>
        <td style="${CELL_BORDA}">Valores correspondentes a despesas administrativas e gest&atilde;o</td>
        <td style="${CELL_BORDA}"></td><td style="${CELL_BORDA}"></td><td style="${CELL_BORDA}"></td>
        <td style="${CELL_RIGHT}">${escapeHtml(moeda(resultado.adminCents))}</td>
        <td style="${CELL_BORDA}"></td>
      </tr>`;

    if (resultado.revisarCents > 0) {
        linhasTotais += `
      <tr>
        <td style="${CELL_BORDA}">Despesas a revisar (sem projeto identificado)</td>
        <td style="${CELL_BORDA}"></td><td style="${CELL_BORDA}"></td><td style="${CELL_BORDA}"></td>
        <td style="${CELL_RIGHT}">${escapeHtml(moeda(resultado.revisarCents))}</td>
        <td style="${CELL_BORDA}"></td>
      </tr>`;
    }

    linhasTotais += `
      <tr>
        <td style="${CELL_BORDA}">Devolu&ccedil;&atilde;o ao Munic&iacute;pio do saldo n&atilde;o utilizado na aplica&ccedil;&atilde;o do objeto</td>
        <td style="${CELL_BORDA}"></td><td style="${CELL_BORDA}"></td><td style="${CELL_BORDA}"></td>
        <td style="${CELL_RIGHT}">${escapeHtml(moeda(saldoCents))}</td>
        <td style="${CELL_BORDA}"></td>
      </tr>
      <tr>
        <td style="${CELL_BORDA}"><strong>Total Repassado</strong></td>
        <td style="${CELL_BORDA}"></td><td style="${CELL_BORDA}"></td><td style="${CELL_BORDA}"></td>
        <td style="${CELL_RIGHT}"><strong>${escapeHtml(moeda(valorInicialCents))}</strong></td>
        <td style="${CELL_BORDA}"></td>
      </tr>`;

    return `
  <table style="${TABLE_BORDA}">
    <thead>
      <tr>
        <th style="${CELL_CENTER}">PROJETOS</th>
        <th style="${CELL_CENTER}">METAS</th>
        <th style="${CELL_CENTER}">VALOR PREVISTO<br/>MENSAL R$</th>
        <th style="${CELL_CENTER}">VALOR PREVISTO<br/>ANUAL R$</th>
        <th style="${CELL_CENTER}">VALOR EXECUTADO<br/>NA PARCELA R$</th>
        <th style="${CELL_CENTER}">PROJETO ATENDIDO<br/>SIM / N&Atilde;O /<br/>JUSTIFICATIVA/OBSERVA&Ccedil;&Otilde;ES/RESULTADO</th>
      </tr>
    </thead>
    <tbody>${linhas}${linhasTotais}</tbody>
  </table>`;
}

function revisarHTML({ resultado }) {
    if (!resultado.revisar || resultado.revisar.length === 0) return '';
    const linhas = resultado.revisar.map((r) => `
      <tr>
        <td style="${CELL_BORDA}">${escapeHtml(r.nomeInstrutor || '—')}</td>
        <td style="${CELL_BORDA}">${escapeHtml(r.acao || '—')}</td>
        <td style="${CELL_BORDA}">${escapeHtml(r.descricao || '—')}${r.motivo ? `<div style="font-size: 8pt;">${escapeHtml(r.motivo)}</div>` : ''}</td>
        <td style="${CELL_RIGHT}">${escapeHtml(moeda(r.valorCents))}</td>
      </tr>`).join('');
    return `
  <div style="margin-top: 12px; font-weight: bold;">Despesas a revisar (sem projeto identificado)</div>
  <table style="${TABLE_BORDA}">
    <thead>
      <tr><th style="${CELL_CENTER}">Professor</th><th style="${CELL_CENTER}">A&ccedil;&atilde;o</th><th style="${CELL_CENTER}">Descri&ccedil;&atilde;o</th><th style="${CELL_CENTER}">Valor R$</th></tr>
    </thead>
    <tbody>${linhas}</tbody>
  </table>
  <div style="font-size: 9pt; margin-top: 4px;">Para atribuir estes valores: no painel do Relat&oacute;rio de Cumprimento, vincule o professor/a&ccedil;&atilde;o ao projeto correspondente (ou crie uma linha de projeto a partir da despesa); alternativamente, inclua o nome do professor nos aliases ou um trecho da a&ccedil;&atilde;o nas palavras-chave do Plano de Aplica&ccedil;&atilde;o.</div>`;
}

// Corpo do relatório (fragmento). `logoUrl` pode ser data-URI (clipboard) ou
// caminho relativo (pré-visualização em tela).
export function construirCorpoHTML({ config, parcela, resultado, logoUrl }) {
    const categoria = String(parcela?.categoria || 'CULTURA').trim().toUpperCase();
    const numeroRelatorio = escapeHtml(config.numeroRelatorio || '');
    const local = escapeHtml(config.localEncerramento || config.municipio || '');
    const dataFecho = escapeHtml(config.dataEncerramento || '');
    const fecho = local && dataFecho ? `${local}, ${dataFecho}.` : (local || dataFecho);

    return `
${cabecalhoHTML({ config, logoUrl })}
<div style="text-align: center; font-weight: bold; margin: 10px 0 8px 0;">RELAT&Oacute;RIO DE EXECU&Ccedil;&Atilde;O DO OBJETO ${escapeHtml(categoria)}${numeroRelatorio ? ` N. ${numeroRelatorio}` : ''}</div>
${boxIdentificacaoHTML({ config, parcela })}
${tabelaMetasHTML({ config, resultado })}
<div style="text-align: center; font-weight: bold; margin: 10px 0 8px 0;">PLANO DE APLICA&Ccedil;&Atilde;O DOS RECURSOS FINANCEIROS ${escapeHtml(categoria)}</div>
${tabelaPlanoHTML({ config, parcela, resultado })}
${revisarHTML({ resultado })}
<div style="margin-top: 14px;">${fecho}</div>`;
}

export function gerarRelatorioHTML({ config, parcela, resultado, logoUrl }) {
    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<style>${CSS_RELATORIO}</style>
</head>
<body>
${construirCorpoHTML({ config, parcela, resultado, logoUrl })}
</body>
</html>`;
}

// Versão texto simples (fallback de clipboard / download).
export function gerarRelatorioTexto({ config, parcela, resultado }) {
    const L = [];
    const categoria = String(parcela?.categoria || 'CULTURA').trim().toUpperCase();
    L.push(`ESTADO DE SANTA CATARINA`);
    L.push((config.municipio || 'Iporã do Oeste').toUpperCase());
    L.push(`INSTITUTO DESPORTIVO, ASSISTENCIAL E CULTURAL DE IPORÃ DO OESTE - INDACI`);
    L.push(`CNPJ ${config.cnpj || CNPJ_INDACI}`);
    L.push('');
    L.push(`RELATÓRIO DE EXECUÇÃO DO OBJETO ${categoria}${config.numeroRelatorio ? ` N. ${config.numeroRelatorio}` : ''}`);
    L.push('');
    L.push(`Organização: ${config.nomeOrganizacao}`);
    L.push(`CNPJ: ${config.cnpj}`);
    L.push(`Instrumento da Parceria: Termo de Fomento N. ${config.termoFomento}`);
    L.push(`Projeto: ${config.projeto}`);
    L.push(`Objeto: ${config.objeto}`);
    L.push(`Valor do repasse anual: R$ ${config.valorAnual}`);
    L.push(`${parcela?.numero ?? 1}ª parcela paga em ${config.dataRepasse}: R$ ${formatCents(toCents(parcela?.valorInicial))}`);
    L.push('');
    L.push('METAS');
    (config.metas || []).forEach((m, i) => {
        const status = (m.status && String(m.status).trim()) ? `${m.status} — ` : '';
        L.push(`${m.titulo} | ${m.unidade} | R$ ${m.valorAnual} | R$ ${formatCents(resultado.metasExecutado[i] ?? 0)} | ${status}${m.justificativa}`);
    });
    L.push('');
    L.push('PLANO DE APLICAÇÃO DOS RECURSOS FINANCEIROS');
    (config.projetos || []).forEach((p, i) => {
        L.push(`${p.projeto} | ${p.mensal} | ${p.anual} | R$ ${formatCents(resultado.projetosExecutado[i] ?? 0)} | ${p.professor}`);
    });
    L.push(`TOTAL | R$ ${config.totalAnualPrevisto} | R$ ${formatCents(resultado.totalProjetosCents)}`);
    L.push(`Despesas indiretas | R$ ${formatCents(resultado.indiretoCents)}`);
    L.push(`Despesas administrativas e gestão | R$ ${formatCents(resultado.adminCents)}`);
    if (resultado.revisarCents > 0) L.push(`Despesas a revisar (sem projeto identificado) | R$ ${formatCents(resultado.revisarCents)}`);
    L.push(`Devolução ao Município do saldo não utilizado na aplicação do objeto | R$ ${formatCents(toCents(parcela?.valorInicial) - resultado.totalGeralCents)}`);
    L.push(`Total Repassado | R$ ${formatCents(toCents(parcela?.valorInicial))}`);
    if (resultado.revisar && resultado.revisar.length) {
        L.push('');
        L.push('DESPESAS A REVISAR:');
        resultado.revisar.forEach((r) => L.push(`- ${r.nomeInstrutor || '—'} / ${r.acao || '—'} / R$ ${formatCents(r.valorCents)} / ${r.motivo || ''}`));
    }
    L.push('');
    L.push(`${config.localEncerramento || config.municipio}, ${config.dataEncerramento}.`);
    return L.join('\n');
}
