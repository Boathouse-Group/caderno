/**
 * The notes of the demonstration account, as the MCP calls that write them (see seed-demo.ts).
 * European Portuguese, no real names or addresses: people appear as roles. The figures are
 * made up for the demonstration.
 */

export interface DemoStep {
	tool: 'write_note' | 'edit_note';
	args: Record<string, unknown>;
}

const FENCE = '```';

const lines = (...parts: string[]): string => parts.join('\n') + '\n';

const INDEX = 'Restaurante/Restaurante.md';
const COMPARISON = 'Restaurante/Comparação de localizações.md';
const DECISIONS = 'Restaurante/Decisões.md';

export const DEMO_STEPS: DemoStep[] = [
	{
		tool: 'write_note',
		args: {
			path: INDEX,
			content: lines(
				'---',
				'tags: [restaurante, projeto]',
				'status: em curso',
				'updated: 2026-11-26',
				'---',
				'# Restaurante',
				'',
				'Projeto de abrir um restaurante de cozinha portuguesa de mercado, com cerca de 40 lugares e uma ementa curta que muda com a estação. Esta nota é o índice: diz o que o projeto é e leva às outras.',
				'',
				'## O ponto de situação',
				'',
				'- A localização está escolhida, à espera da visita do empreiteiro: ver [[Comparação de localizações]].',
				'- A abertura está prevista para a primavera, só ao jantar nos primeiros meses: ver [[Decisões]].',
				'- As obras têm orçamento de trabalho em [[Orçamento das obras]].',
				'',
				'## Notas do projeto',
				'',
				'- [[Comparação de localizações]]: as duas opções, a decisão e o fluxo que a justifica.',
				'- [[Decisões]]: o registo datado do que ficou decidido e porquê.',
				'- [[Próximos passos]]: a lista do que falta fazer, com o que já está feito.',
				'- [[Orçamento das obras]]: a tabela de custos por trabalho.',
				'- [[Ementa de abertura]]: os pratos com que abrimos.',
				'- [[Escrever decisões]]: a skill que diz ao assistente como registar decisões deste projeto.',
				''
			)
		}
	},
	{
		tool: 'write_note',
		args: {
			path: COMPARISON,
			content: lines(
				'---',
				'tags: [restaurante, localizacao]',
				'status: rascunho',
				'updated: 2026-11-19',
				'---',
				'# Comparação de localizações',
				'',
				'Duas localizações em cima da mesa para o restaurante. Esta nota compara-as e regista a decisão quando houver uma. Índice: [[Restaurante]].',
				'',
				'## Opções',
				'',
				'### A: rés-do-chão no centro histórico',
				'',
				'- Muita gente a passar a pé e uma esplanada pequena.',
				'- A renda é mais alta e a sala tem só 28 lugares.',
				'- O edifício não prevê extração de fumos, e o condomínio ainda não respondeu.',
				'',
				'### B: antigo armazém junto ao mercado',
				'',
				'- Espaço para 40 lugares e uma cozinha aberta para a sala.',
				'- A renda é mais baixa e há estacionamento fácil para os fornecedores.',
				'- Pede obras maiores: instalação elétrica, extração e casas de banho.',
				'',
				'## Critérios',
				'',
				'| Critério | A: centro histórico | B: armazém |',
				'| --- | --- | --- |',
				'| Lugares | 28 | 40 |',
				'| Renda | Alta | Baixa |',
				'| Obras | Ligeiras, com a extração por resolver | Grandes |',
				'| Passagem a pé | Muita | Pouca, mas há o mercado |',
				'',
				'## Decisão',
				'',
				'Por decidir. Falta a visita do empreiteiro ao armazém.',
				'',
				'## Próximos passos',
				'',
				'- Marcar a visita com o empreiteiro.',
				''
			)
		}
	},
	{
		tool: 'write_note',
		args: {
			path: DECISIONS,
			content: lines(
				'---',
				'tags: [restaurante, decisoes]',
				'---',
				'# Decisões',
				'',
				'Registo datado das decisões do projeto, da mais antiga para a mais recente. Cada uma diz o que se decidiu, porquê e o que ficou de fora. Índice: [[Restaurante]]. A forma de as escrever está em [[Escrever decisões]].',
				'',
				'## 2026-11-12: abrir só ao jantar nos primeiros meses',
				'',
				'- **Decisão:** abrimos de terça a sábado, só ao jantar, até a equipa estar rodada.',
				'- **Porquê:** a cozinha tem duas pessoas e o almoço pede outra rotina de compras e de serviço.',
				'- **Ficou de fora:** abrir ao almoço desde o primeiro dia. Revê-se ao fim de três meses.',
				'',
				'## 2026-11-19: ementa curta e sazonal',
				'',
				'- **Decisão:** oito pratos no máximo, com uma sugestão do dia escrita no quadro.',
				'- **Porquê:** menos desperdício, compras mais simples e uma cozinha que consegue ser consistente.',
				'- **Ficou de fora:** uma carta longa com muitas opções. Ver a proposta em [[Ementa de abertura]].',
				''
			)
		}
	},
	{
		tool: 'write_note',
		args: {
			path: 'Restaurante/Próximos passos.md',
			content: lines(
				'---',
				'tags: [restaurante, tarefas]',
				'---',
				'# Próximos passos',
				'',
				'O que falta para abrir, por ordem aproximada. Índice: [[Restaurante]].',
				'',
				'- [x] Comparar as duas localizações ([[Comparação de localizações]])',
				'- [x] Fechar o modelo de serviço, só ao jantar ([[Decisões]])',
				'- [x] Escrever a primeira versão da ementa ([[Ementa de abertura]])',
				'- [ ] Visita do empreiteiro ao armazém e pedido de orçamento ([[Orçamento das obras]])',
				'- [ ] Reunir com a contabilista para escolher o enquadramento fiscal',
				'- [ ] Pedir a licença de utilização e o parecer sobre a extração de fumos',
				'- [ ] Escolher dois fornecedores de peixe e de hortícolas',
				'- [ ] Marcar o jantar de ensaio com amigos e família',
				''
			)
		}
	},
	{
		tool: 'write_note',
		args: {
			path: 'Restaurante/Orçamento das obras.md',
			content: lines(
				'---',
				'tags: [restaurante, orcamento]',
				'status: estimativa',
				'---',
				'# Orçamento das obras',
				'',
				'Estimativa de trabalho para as obras do armazém, com valores de exemplo. Serve para saber a ordem de grandeza até o empreiteiro enviar o orçamento. Índice: [[Restaurante]].',
				'',
				'| Trabalho | Estimativa | Estado |',
				'| --- | ---: | --- |',
				'| Instalação elétrica | 8 000 € | A confirmar com o empreiteiro |',
				'| Extração de fumos | 12 000 € | À espera de parecer |',
				'| Casas de banho | 6 500 € | Estimativa |',
				'| Cozinha: bancadas e equipamento | 15 000 € | Em comparação |',
				'| Pintura e acabamentos | 3 500 € | Estimativa |',
				'| **Total** | **45 000 €** | |',
				'',
				'A decisão sobre o espaço depende deste quadro: ver [[Comparação de localizações]].',
				''
			)
		}
	},
	{
		tool: 'write_note',
		args: {
			path: 'Restaurante/Ementa de abertura.md',
			content: lines(
				'---',
				'tags: [restaurante, ementa]',
				'status: proposta',
				'---',
				'# Ementa de abertura',
				'',
				'Proposta de ementa para as primeiras semanas, curta e de produto da época. Índice: [[Restaurante]]. A regra das oito opções vem de [[Decisões]].',
				'',
				'## Entradas',
				'',
				'- Pão da casa com manteiga e azeite',
				'- Salada morna de grão com ovo escalfado',
				'- Croquetes de cozido',
				'',
				'## Pratos',
				'',
				'- Arroz de pato no forno',
				'- Peixe do dia com batata e grelos',
				'- Bochecha de porco com puré de castanha',
				'- Prato vegetariano da estação',
				'',
				'## Sobremesas',
				'',
				'- Arroz-doce',
				'- Fruta da época com queijo',
				'',
				'A sugestão do dia escreve-se no quadro à entrada.',
				''
			)
		}
	},
	{
		tool: 'write_note',
		args: {
			path: 'Restaurante/Skills/Escrever decisões.md',
			content: lines(
				'---',
				'name: escrever-decisoes',
				'description: Como registar uma decisão do projeto do restaurante. Usa-a sempre que uma decisão ficar fechada numa conversa.',
				'---',
				'# Escrever decisões',
				'',
				'Quando uma decisão deste projeto ficar fechada, regista-a na nota [[Decisões]] antes de acabares a conversa.',
				'',
				'## Como',
				'',
				'1. Acrescenta uma secção no fim da nota, com o título `## AAAA-MM-DD: resumo em poucas palavras`.',
				'2. Escreve três linhas: **Decisão** (o que se decidiu), **Porquê** (a razão principal) e **Ficou de fora** (o que se rejeitou).',
				'3. Se a decisão substituir outra, não apagues a antiga: marca-a como substituída e liga as duas.',
				'4. Atualiza o ponto de situação do índice [[Restaurante]] e as tarefas de [[Próximos passos]] que a decisão tenha alterado.',
				'',
				'## Tom',
				'',
				'Frases curtas, em português europeu, a tratar a pessoa por tu. Sem nomes de pessoas: usa o papel (o empreiteiro, a contabilista).',
				''
			)
		}
	},
	{
		tool: 'write_note',
		args: {
			path: 'Pessoal/Ideias de leitura.md',
			content: lines(
				'---',
				'tags: [pessoal, leitura]',
				'---',
				'# Ideias de leitura',
				'',
				'Livros e artigos para ler quando as obras deixarem.',
				'',
				'- Um livro sobre a história da cozinha portuguesa, para a ementa de inverno.',
				'- Um romance longo para as noites de domingo.',
				'- Artigos sobre gestão de cozinhas pequenas, guardados no telemóvel.',
				'- Um livro de contos para ler no comboio.',
				''
			)
		}
	},
	{
		tool: 'write_note',
		args: {
			path: 'Pessoal/Checklist de viagem.md',
			content: lines(
				'---',
				'tags: [pessoal, viagem]',
				'---',
				'# Checklist de viagem',
				'',
				'Para fins de semana fora, sem pensar muito.',
				'',
				'- [x] Documentos de identificação',
				'- [x] Carregadores e uma bateria externa',
				'- [ ] Reserva do alojamento impressa ou guardada offline',
				'- [ ] Medicamentos habituais',
				'- [ ] Roupa para dois dias de chuva',
				'- [ ] Cartão de transportes carregado',
				''
			)
		}
	},
	// The comparison note gains versions: the decision, its diagram, the status and the next steps.
	{
		tool: 'edit_note',
		args: {
			path: COMPARISON,
			section: 'Decisão',
			operation: 'replace',
			content: lines(
				'Escolhemos o armazém (B), com uma condição: o empreiteiro confirma que as obras cabem no orçamento. Se não couberem, voltamos ao centro histórico (A) e negociamos a renda.',
				'',
				`${FENCE}mermaid`,
				'flowchart TD',
				'  S["Duas opções: centro histórico (A) ou armazém (B)"] --> V["Visita do empreiteiro ao armazém"]',
				'  V --> Q{"As obras cabem no orçamento?"}',
				'  Q -- "Sim" --> B["Escolher o armazém (B)"]',
				'  Q -- "Não" --> A["Escolher o centro histórico (A)"]',
				'  B --> O["Pedir o orçamento final ao empreiteiro"]',
				'  A --> R["Negociar a renda e a extração com o condomínio"]',
				FENCE
			)
		}
	},
	{
		tool: 'edit_note',
		args: {
			path: COMPARISON,
			operation: 'replace',
			old_text: 'status: rascunho\nupdated: 2026-11-19',
			content: 'status: decidido\nupdated: 2026-11-26'
		}
	},
	{
		tool: 'edit_note',
		args: {
			path: COMPARISON,
			operation: 'replace',
			old_text: '- Marcar a visita com o empreiteiro.',
			content: lines(
				'- Visita do empreiteiro ao armazém e pedido de orçamento ([[Orçamento das obras]]).',
				'- Falar com a contabilista sobre o arrendamento do espaço.',
				'- Registar a decisão em [[Decisões]].'
			).trimEnd()
		}
	},
	{
		tool: 'edit_note',
		args: {
			path: DECISIONS,
			operation: 'append',
			content: lines(
				'',
				'## 2026-11-26: localização, o armazém junto ao mercado',
				'',
				'- **Decisão:** ficamos com o armazém (B), se o orçamento das obras o permitir.',
				'- **Porquê:** cabem os 40 lugares e a renda é mais baixa, o que compensa as obras maiores.',
				'- **Ficou de fora:** o centro histórico (A), que só voltamos a considerar se o empreiteiro disser que não cabe no orçamento. Ver [[Comparação de localizações]].'
			)
		}
	}
];

/** The note paths the script writes, so it can refuse to overwrite them. */
export const DEMO_PATHS: string[] = DEMO_STEPS.filter((s) => s.tool === 'write_note').map(
	(s) => s.args.path as string
);
