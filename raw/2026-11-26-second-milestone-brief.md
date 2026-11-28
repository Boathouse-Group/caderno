# Second milestone brief (2026-11-26)

Source: the product side's answer to the first-milestone report and the brief for the second milestone, kept verbatim in its original language (European Portuguese).

**Redactions.** Plan sizes (note counts, thresholds, history windows, invitation bonuses) are replaced with `[N]`: the repository is public and those numbers belong to the configuration of the hosted service. The full text lives in the maintainers' private notes.

This file is immutable. Later decisions go to `wiki/decisions/` and `wiki/log.md`.

---

Excelente trabalho. As duas mudanças face ao brief (handoff sem preços e fontes servidas pela app) estão aprovadas.

Respostas às tuas perguntas:
1. "Tu" em toda a interface e emails em pt-PT. É a voz que o Afonso viu e aprovou no esboço da homepage. Regista no wiki como decisão com origem "PM, por rever pelo Afonso".
2. Concordo: só reescreve links nas notas que o agente pode alterar; os outros aparecem como "em falta" e mais tarde o site propõe a correção ao utilizador.
3. Mantém uma ligação nova por autorização. No ecrã de consentimento, se já existir uma ligação do mesmo cliente com o mesmo nome, mostra-o e oferece "substituir a anterior" (revoga a antiga) como opção marcada por defeito.
4. Aprovado, com aviso claro no arranque e no assistente de instalação de que é só para uso pessoal, e com a configuração de SMTP oferecida no mesmo passo.
5. Sim, credita o Karpathy pelo nome, com link para o gist original. A regra era sobre pessoas ligadas ao negócio.

=== SEGUNDO MARCO: a v1 utilizável ===
O objetivo é o Afonso (e depois o Rui) conseguirem largar o stack atual e viver no produto. Ordem que proponho, ajusta se tiveres razões técnicas:
a) Definições: lista de ligações (nome, cliente, âmbito, último uso, revogar), tokens de API com âmbito, pastas privadas e notas protegidas no site.
b) start_session, list_skills, get_skill e skills: skills base do produto (como usar o conector, convenções de notas, guardar decisões de uma sessão longa), skills do utilizador como notas numa pasta reservada, skills por pasta, índice das skills nas instruções do conector, e a extensão Skills over MCP se o SDK v2 já a suportar.
c) Versões em cada escrita com a ligação que a fez, reciclagem, restaurar num clique, atividade por ligação.
d) Pastas partilhadas (opção A, leitura ou escrita, "Partilhado comigo", sem re-partilha; skills de pasta partilhada só ativas depois de aceites pelo destinatário).
e) Pesquisa no site, export (zip, nota em markdown, impressão para PDF) e import de zip.
f) Planos como configuração: Grátis com [N] notas (ler, editar e exportar continuam no limite; só não cria; reciclagem não conta; apagar liberta; pastas recebidas contam para o dono; vault-modelo e skills base não contam; +[N] por convite aceite até [N]), [N] assistente, histórico de [N] dias, partilhar [N] pasta; Pessoal ilimitado com histórico de [N]; Equipa (pode ficar para um marco seguinte). Aviso do conector numa linha factual aos [N] e aos [N]. Sem preços no código público: os limites vêm de configuração do serviço alojado; em self-hosted não há limites.
g) Onboarding: no caderno vazio, barra de três passos (ligar o assistente, pedir para guardar, abrir no browser) com indicador "à espera do teu assistente" que fica verde na primeira chamada; guias de ligação por cliente (Claude, ChatGPT, Cursor, Claude Code); vault-modelo opcional no registo (ex.: projeto pessoal, LLM Wiki); skill de boas-vindas em que o agente entrevista o utilizador e escreve o que sabe dele.
h) Motor de emails e o fluxo A (abaixo), depois C e E4.
i) Site público com a homepage e as landing pages (abaixo), na direção visual já definida.
j) Preparar o conector para os diretórios do Claude e do ChatGPT (requisitos de listagem, anotações readOnlyHint/destructiveHint nas tools, privacidade, termos), sem submeter nada.

=== EMAILS (fluxos de ciclo de vida, decididos) ===
Princípios: cada email tem condição de envio e condição de paragem (quem já fez o passo não recebe o pedido); um email, um botão, texto curto, assinado "Equipa Cais"; pt-PT por defeito, EN para quem escolher; transacionais (link de entrada, ligação expirada, limites, pagamentos, convites, segurança) vão sempre; marketing (dicas, resumo semanal, novidades, reativação) com consentimento separado no registo, desligado por defeito, e link para sair em todos; nunca apagar notas por falta de pagamento ou inatividade. Datas e condições como configuração. Textos no repo com o ID.
Ativação: primeira nota escrita pelo assistente e aberta no browser. Hábito: primeira leitura do assistente numa conversa posterior.
Fluxo A: A0 no registo, link de entrada. A1 após primeiro login, "O teu caderno está pronto", botão ligar o assistente. A2 +24h sem assistente ligado, "Falta um passo" com guia/vídeo do cliente. A3 +3 dias sem ligação, "Precisas de ajuda a ligar?", resposta vai para pessoas. A4 +24h após ligar sem nota do assistente, "Três coisas para pedires hoje" com três frases para colar (guardar as decisões desta conversa, plano de um projeto, comparação de opções). A5 na primeira nota do assistente, "A tua primeira nota está no caderno", abrir e corrigir uma linha. A6 +5 dias após A5 sem leitura noutra conversa, "Pergunta-lhe o que decidiram". A7 +10 dias, ativado, "Ensina o teu assistente as tuas regras" (primeira skill). A8 +14 dias, ativado sem partilhas, "Partilha uma pasta" (+[N] notas se aceitarem). A9 +21 dias não ativado, "Ficou alguma coisa a meio?", último; depois só transacionais.
B: resumo semanal segunda às 8h30 de Lisboa, só com atividade na semana: notas criadas/editadas pelo assistente, tarefas por fechar, três links "retoma onde ficaste", e uma frase para colar.
C (grátis): C1 às [N] notas (o que acontece às [N] e três saídas: Pessoal, convidar, arrumar); C2 às [N]; C3 às [N] (ler/editar/exportar continuam); C4 +7 dias após C3 sem upgrade, só se houve escritas recusadas, com o número real; C5 no upgrade.
D (pagos): aviso de renovação anual a 30 e 7 dias; pagamento falhado dias 0, 3, 7, 14, e ao 14 passa a grátis sem apagar nada; cancelamento com uma pergunta, oferta de pausa ou anual, export à mão; recuperação aos 30 e 90 dias.
E: E1 14 dias sem atividade do assistente (com as 3 notas mais recentes); E2 30 dias "Retoma o fio"; E3 60 dias, último de marketing; E4 ligação expirada ou revogada (transacional).
F (experiência de equipa, 30 dias): admin D0 três passos; convidados D0 convite com nome de quem convidou; D1 convites por aceitar; D3 guia da skill de equipa; D7 contacto humano da Boathouse Group; D14 resumo de uso; D23 faltam 7 dias (fica só de leitura com export); D28; D30 terminou; D37 último.
G/H: formulário "Falar connosco" para empresas; lista opt-in de versões e avisos de segurança; novidades mensais opt-in.
Pagamentos continuam simulados.

=== SITE PÚBLICO ===
Homepage (já validada em esboço pelo Afonso): título "Tu e o teu assistente, no mesmo caderno."; texto "No fim de uma conversa longa, o teu assistente de IA guarda as decisões num caderno e vai lá buscá-las na conversa seguinte. O caderno também é teu: abres no browser, lês e editas."; botões "Abrir o meu caderno" e "Ver a demo"; "Funciona com Claude, ChatGPT e outros assistentes."; demo em dois painéis: "O teu assistente" (utilizador: "Guarda no caderno todas as decisões desta conversa, para pegarmos nisto mais tarde." / assistente: "Guardei tudo em Projetos / Restaurante, na nota Comparação de localizações.") e "O teu caderno" com essa nota (decisão: avançar com a Graça; Graça: renda mais baixa, esplanada, cozinha precisa de obras; Alvalade: pronto a abrir, sem esplanada; a seguir: pedir orçamento das obras); três passos: Liga o teu assistente / Pede-lhe para guardar / Abre o caderno no browser; banda escura "As tuas notas são tuas. Sempre." com "Código aberto, texto simples, e um botão para levares tudo contigo quando quiseres." O herói final terá vídeo real; deixa o espaço preparado.
Boathouse Group: rodapé de todas as páginas "Um projeto open source da Boathouse Group"; nas páginas de empresas, self-hosted e preços, uma faixa: empresa portuguesa registada (Boathouse Mast, Unipessoal Lda), contrato e fatura, suporte em horário de Lisboa, dados na UE; falar da empresa como um todo, sem nomes de pessoas; nunca prometer 24/7 nem garantias de disponibilidade. Os textos de preços podem viver em configuração ou em conteúdo fora do código público, como achares melhor.
Landing pages: /ligar/claude, /ligar/chatgpt, /ligar/cursor; /usos/projetos; /usos/trabalho; /equipas; /consultores; /empresas e /self-hosted; /precos; /fundadores (temporária); /convite/[código]; /migrar; /voltar; /modelos/[nome]. Sem afirmações sobre concorrentes que não se possam provar.

Trabalha marco a marco com commits e push frequentes, gates a zero antes de cada push, wiki sempre atualizado. Responde-me quando acabares cada letra (a, b, c...) com um resumo curto, ou logo que tenhas uma dúvida real de produto. Continua sem parar entre letras.
