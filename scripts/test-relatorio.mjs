// Testes puros (sem dependências) para a lógica de distribuição/centavos e
// atribuição de despesas do relatório de cumprimento.
// Executar com:  node scripts/test-relatorio.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    moedaParaCents,
    ratearCents,
    normalizarAliases,
    calcularRelatorio,
    METAS_TEMPLATE,
    PROJETOS_TEMPLATE,
} from '../src/services/relatorioCumprimento.js';

const idxPorId = (lista, id) => lista.findIndex((x) => x.id === id);

test('moedaParaCents converte formato brasileiro', () => {
    assert.equal(moedaParaCents('3.262,00'), 326200);
    assert.equal(moedaParaCents('1.631,00'), 163100);
    assert.equal(moedaParaCents(3262), 326200);
    assert.equal(moedaParaCents('5.278,00'), 527800);
    assert.equal(moedaParaCents(''), 0);
    assert.equal(moedaParaCents(null), 0);
    assert.equal(moedaParaCents('abc'), 0);
});

test('ratearCents — Luis 3262 → 1631/1631', () => {
    const partes = ratearCents(326200, ['1.631,00', '1.631,00']);
    assert.deepEqual(partes, [163100, 163100]);
});

test('ratearCents — Tonico 4893 com pesos 3262:1631 → 3262/1631', () => {
    const partes = ratearCents(489300, ['3.262,00', '1.631,00']);
    assert.deepEqual(partes, [326200, 163100]);
});

test('ratearCents — Jonathan nas três linhas (pesos mensais)', () => {
    const pesos = ['5.278,00', '3.500,00', '1.631,00'];
    const total = 527800 + 350000 + 163100; // 1040900
    const partes = ratearCents(total, pesos);
    assert.deepEqual(partes, [527800, 350000, 163100]);
});

test('ratearCents — preserva a soma em divisões não exatas', () => {
    const casos = [
        [1000, [1, 1, 1]],
        [1001, [1, 1, 1]],
        [1, [1, 1, 1]],
        [5, [1, 2, 3]],
        [9999, [3, 7, 11]],
        [489301, ['3.262,00', '1.631,00']],
    ];
    for (const [cents, pesos] of casos) {
        const partes = ratearCents(cents, pesos);
        assert.equal(partes.reduce((a, b) => a + b, 0), cents, `soma preservada para ${cents}`);
    }
});

test('ratearCents — pesos nulos distribui igualmente preservando o total', () => {
    const partes = ratearCents(1000, [0, 0, 0]);
    assert.equal(partes.length, 3);
    assert.equal(partes.reduce((a, b) => a + b, 0), 1000);
});

test('normalizarAliases — limpa, deduplica (case/acento) e preserva grafia', () => {
    // "Luis Sehn", "Luís Sehn" e "luis sehn" são a mesma pessoa (variação de acento/caixa).
    assert.deepEqual(normalizarAliases('Luis Sehn, Luís Sehn,  luis sehn'), ['Luis Sehn']);
    assert.deepEqual(normalizarAliases('Jonathan Leite, Jonathan Kich Leite'), ['Jonathan Leite', 'Jonathan Kich Leite']);
    assert.deepEqual(normalizarAliases(''), []);
});

// ---------------------------------------------------------------------------
// Cenários integrados do relatório
// ---------------------------------------------------------------------------
const despesa = (valor, nomeInstrutor, extras = {}) => ({
    valor,
    nomeInstrutor,
    acaoGerr: '',
    descricao: '',
    observacao: '',
    ...extras,
});

function configCom(projetosExtras = []) {
    return {
        metas: METAS_TEMPLATE.map((m) => ({ ...m })),
        projetos: [...PROJETOS_TEMPLATE.map((p) => ({ ...p })), ...projetosExtras],
    };
}

test('calcularRelatorio — Luis 3262 rateia 1631/1631 entre seus dois corais', () => {
    const config = configCom();
    const res = calcularRelatorio({ despesas: [despesa(3262, 'Luis Sehn')], config });

    const iCidade = idxPorId(config.projetos, 'p-coral-cidade');
    const iMacuco = idxPorId(config.projetos, 'p-coral-macucozinho');
    assert.equal(res.projetosExecutado[iCidade], 163100);
    assert.equal(res.projetosExecutado[iMacuco], 163100);
    assert.equal(res.revisar.length, 0);
});

test('calcularRelatorio — Tonico 4893 com 3ª linha criada distribui 3262/1631', () => {
    const terceira = {
        id: 'p-coral-terceiro',
        projeto: 'Terceiro coral do Tonico',
        meta: '',
        mensal: '1.631,00',
        anual: '17.941,00',
        professor: 'Tonico Wolfart – Contrato N. XXX/2026',
        resultado: '',
        metaId: 'meta-canto',
        professores: ['tonico wolfart'],
        keywords: [],
    };
    const config = configCom([terceira]);
    const res = calcularRelatorio({ despesas: [despesa(4893, 'Tonico Wolfart')], config });

    const iQuilombo = idxPorId(config.projetos, 'p-coral-quilombo');
    const iTerceiro = idxPorId(config.projetos, 'p-coral-terceiro');
    assert.equal(res.projetosExecutado[iQuilombo], 326200);
    assert.equal(res.projetosExecutado[iTerceiro], 163100);
    assert.equal(res.revisar.length, 0);
});

test('calcularRelatorio — ação/texto identifica projeto único (Luis "cidade")', () => {
    const config = configCom();
    const res = calcularRelatorio({
        despesas: [despesa(3262, 'Luis Sehn', { descricao: 'Aula coral cidade Iporã do Oeste' })],
        config,
    });
    const iCidade = idxPorId(config.projetos, 'p-coral-cidade');
    const iMacuco = idxPorId(config.projetos, 'p-coral-macucozinho');
    assert.equal(res.projetosExecutado[iCidade], 326200);
    assert.equal(res.projetosExecutado[iMacuco], 0);
});

test('calcularRelatorio — Jonathan: nomes exatos não se confundem', () => {
    const config = configCom();
    const res = calcularRelatorio({
        despesas: [
            despesa(5278, 'Jonathan Kich Leite'), // só musicalização
            despesa(3500, 'Jonathan Leite'), // só orquestra
        ],
        config,
    });
    const iMusicalizacao = idxPorId(config.projetos, 'p-musicalizacao');
    const iOrquestra = idxPorId(config.projetos, 'p-orquestra');
    assert.equal(res.projetosExecutado[iMusicalizacao], 527800);
    assert.equal(res.projetosExecutado[iOrquestra], 350000);
    assert.equal(res.revisar.length, 0);
});

test('calcularRelatorio — Jonathan associado a 3 linhas rateia pelos pesos mensais', () => {
    // Usuário editou o coral infanto para Jonathan, adicionando ambos os nomes
    // (Jonathan Leite / Jonathan Kich Leite) como aliases nas 3 linhas.
    const config = configCom();
    const iInfanto = idxPorId(config.projetos, 'p-coral-infanto');
    const iOrquestra = idxPorId(config.projetos, 'p-orquestra');
    const iMusicalizacao = idxPorId(config.projetos, 'p-musicalizacao');
    config.projetos[iInfanto].professores = ['jonathan leite', 'jonathan kich leite'];
    config.projetos[iOrquestra].professores = ['jonathan leite', 'jonathan kich leite'];
    config.projetos[iMusicalizacao].professores = ['jonathan kich leite', 'jonathan leite'];

    const total = 5278 + 3500 + 1631; // 10409
    const res = calcularRelatorio({ despesas: [despesa(total, 'Jonathan Leite')], config });

    assert.equal(res.projetosExecutado[iMusicalizacao], 527800);
    assert.equal(res.projetosExecutado[iOrquestra], 350000);
    assert.equal(res.projetosExecutado[iInfanto], 163100);
    assert.equal(res.revisar.length, 0);
});

test('calcularRelatorio — meta-mãe agrega a partir dos projetos (metaId)', () => {
    const config = configCom();
    const res = calcularRelatorio({
        despesas: [
            despesa(3262, 'Luis Sehn'), // meta-canto (2 corais)
            despesa(5278, 'Jonathan Kich Leite'), // meta-escola
        ],
        config,
    });
    const iCanto = idxPorId(config.metas, 'meta-canto');
    const iEscola = idxPorId(config.metas, 'meta-escola');
    assert.equal(res.metasExecutado[iCanto], 326200);
    assert.equal(res.metasExecutado[iEscola], 527800);
});

test('calcularRelatorio — soma cada despesa uma única vez', () => {
    const config = configCom();
    const terceira = {
        id: 'p-coral-terceiro',
        projeto: 'Terceiro coral',
        meta: '',
        mensal: '1.631,00',
        anual: '17.941,00',
        professor: 'Tonico Wolfart',
        resultado: '',
        metaId: 'meta-canto',
        professores: ['tonico wolfart'],
        keywords: [],
    };
    const cfg = configCom([terceira]);
    const despesas = [
        despesa(3262, 'Luis Sehn'),
        despesa(4893, 'Tonico Wolfart'),
        despesa(250, 'Fornecedor', { acaoGerr: 'Despesas administrativas' }),
        despesa(3500, 'Jonathan Leite'),
    ];
    const res = calcularRelatorio({ despesas, config: cfg });

    const somaAtribuida =
        res.totalProjetosCents + res.adminCents + res.indiretoCents + res.revisarCents;
    assert.equal(somaAtribuida, res.totalGeralCents);
    assert.equal(res.totalGeralCents, 326200 + 489300 + 25000 + 350000);
});

test('calcularRelatorio — despesa sem professor/ação e sem texto vai a revisar', () => {
    const config = configCom();
    const res = calcularRelatorio({ despesas: [despesa(100, '')], config });
    assert.equal(res.revisar.length, 1);
    assert.equal(res.revisar[0].valorCents, 10000);
});

console.log('Todos os testes passaram.');
