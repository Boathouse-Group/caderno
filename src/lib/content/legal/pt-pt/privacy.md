# Política de privacidade

Esta política aplica-se ao serviço alojado por nós em caderno.io. Quem instala o produto no seu próprio servidor é responsável pelos dados dessa instalação.

## Quem trata os teus dados

Boathouse Mast, Unipessoal Lda ("Boathouse Group"), sociedade com sede em Portugal, NIF 517251175. Para tudo o que tenha a ver com privacidade, escreve para privacy@caderno.io.

## Que dados guardamos

- **Conta:** o teu email e, se o deres, o teu nome.
- **Passkeys:** a chave pública de cada passkey que acrescentas e o nome que lhe dás. A chave privada fica no teu dispositivo.
- **As tuas notas:** o texto das notas, as pastas, as versões, a reciclagem, as notas que marcas como favoritas, a ordem que escolhes para a lista de notas e o sítio que dás a uma pasta que outras pessoas partilharam contigo.
- **Ligações:** os assistentes e tokens que ligaste, com o nome que lhes deste, o âmbito que escolheste e quando foram usados. Dos tokens guardamos só uma impressão digital, nunca o token.
- **Convites:** o email das pessoas a quem partilhas uma pasta ou que convidas para uma equipa, para lhes enviarmos o convite.
- **Atividade:** contagens diárias de leituras e escritas por ligação, as mudanças que fazes ao acesso de cada ligação e as pastas criadas, movidas, apagadas ou com novo nome no teu caderno, com quem o fez, durante 30 dias, para te mostrarmos o que cada assistente fez e o que mudou nas tuas pastas.
- **Emails:** que emails te enviámos e quando, e a tua escolha sobre dicas e novidades.
- **Contactos de empresas:** o nome, o email, a empresa e a mensagem que envias pelo formulário da página para empresas, que nos chegam por email.
- **Registos técnicos:** o endereço IP e o browser de cada sessão iniciada, e contagens de pedidos por endereço IP para travar abusos. Os registos de erros do servidor não guardam o teu endereço IP. Guardamos também uma cópia dos registos do servidor fora do servidor onde a aplicação corre, para podermos encontrar e corrigir erros. Essa cópia pode ter o identificador interno da tua conta, o teu nome ou email, os caminhos de notas e os nomes de pastas e de ligações.

Os pagamentos ainda não estão ativos, por isso não recolhemos dados de faturação. Antes de os ativarmos, atualizamos esta política.

Não usamos cookies de publicidade. Para percebermos como o serviço é usado, usamos o PostHog (ver abaixo), que não põe cookies nem guarda nada no teu browser. Os cookies que usamos servem para manter a sessão, a língua, se a barra lateral do caderno está aberta e a largura dela (guardadas também no armazenamento do teu browser), o tamanho do texto que escolheste para ler as notas, a tua resposta sobre dicas e novidades entre o pedido de entrada e a criação da conta (durante uma hora) e, se vieres por um convite, quem te convidou. Há ainda cookies de poucos minutos que só servem para concluir a entrada com uma passkey ou com um fornecedor de identidade.

## O teu assistente de IA

O produto nunca corre modelos de IA sobre as tuas notas. Quando ligas um assistente (por exemplo Claude ou ChatGPT), esse assistente lê e escreve as notas que o âmbito da ligação permite, e o fornecedor do assistente trata esse conteúdo segundo os termos dele. Tu escolhes, em cada ligação, o que o assistente pode ver e fazer, e podes revogá-la a qualquer momento. As pastas privadas nunca são visíveis para nenhum assistente.

## Para que usamos os dados e com que fundamento

- Prestar o serviço que pediste (execução do contrato).
- Enviar emails sobre a tua conta: entrada, primeiros passos para ligar o assistente, limites, segurança (execução do contrato).
- Enviar dicas e novidades, só se disseres que sim; podes sair em qualquer email (consentimento).
- Proteger o serviço e corrigir erros (interesse legítimo).
- Perceber como o serviço é usado, para o melhorar (interesse legítimo).

## Onde ficam e com quem partilhamos

As tuas notas, a tua conta e as cópias de segurança ficam em servidores próprios da Boathouse Group, em Portugal. Guardamos também uma versão cifrada das cópias de segurança na Cloudflare R2, na União Europeia. A cifra é feita antes de os dados saírem dos nossos servidores, por isso a Cloudflare não os consegue ler.

Usamos quatro subcontratantes:

- **Cloudflare, Inc.** (Estados Unidos). Todo o tráfego entre o teu browser ou o teu assistente e o nosso servidor passa pela rede da Cloudflare, que termina a ligação cifrada nos servidores dela e a volta a cifrar até nós. Por isso, a Cloudflare trata o teu endereço IP e o conteúdo dos pedidos enquanto eles passam, incluindo o texto das notas que lês ou escreves. Trata estes dados só para nos prestar o serviço, segundo o acordo de tratamento de dados que tem connosco. Essa passagem pode acontecer em servidores da Cloudflare fora da União Europeia, com as garantias que o RGPD exige para transferências internacionais. Guarda também a versão cifrada das cópias de segurança, na região da União Europeia.
- **Brevo (Sendinblue SAS)** (França). Envia os nossos emails: recebe o teu endereço de email e o conteúdo de cada email que te enviamos.
- **Sentry (Functional Software, Inc.)** (Estados Unidos), com os dados guardados na região da União Europeia, na Alemanha. Recebe relatórios técnicos dos erros que acontecem no servidor ou no teu browser e os avisos e erros dos registos do servidor, para os podermos corrigir. Antes de os enviarmos, retiramos deles o conteúdo, os títulos e os caminhos das notas, os endereços IP e os endereços de email. Os relatórios do teu browser passam pelo nosso servidor, por isso a Sentry nunca vê o teu endereço IP.
- **PostHog, Inc.** (Estados Unidos), com os dados guardados na região da União Europeia, em Frankfurt, na Alemanha. Recebe do teu browser as páginas que abres, os cliques que dás, o tipo de browser e de dispositivo, o tamanho do ecrã, a língua e o fuso horário, e gravações das tuas sessões em que todo o texto e tudo o que escreves aparece mascarado, para percebermos como o serviço é usado. O conteúdo, os títulos e os caminhos das notas e os nomes das pastas nunca chegam à PostHog: os endereços das páginas chegam-lhe sem eles (por exemplo, "/notes/[...path]"), sem pesquisas e sem o título da página. Com a sessão iniciada, a PostHog conhece-te por um identificador que derivamos da tua conta, que não é o teu email nem o teu nome. Do nosso servidor recebe ainda uma contagem das tentativas de criar conta enquanto os registos estão fechados, com a página, a língua e se a tentativa foi por email ou por um fornecedor de identidade, sem o endereço de email nem o endereço IP. A PostHog não põe cookies nem guarda nada no teu browser, e os pedidos do teu browser passam pelo nosso servidor, por isso nunca vê o teu endereço IP.

Não vendemos dados nem os usamos para publicidade.

## Segurança

As ligações são cifradas (TLS) entre ti e a Cloudflare e entre a Cloudflare e o nosso servidor. Os discos onde ficam a base de dados e as cópias de segurança estão cifrados. O servidor consegue ler as tuas notas, porque precisa delas para as mostrar a ti e aos teus assistentes. Não há cifra ponta a ponta.

## Quanto tempo guardamos

- As notas ficam até as apagares. As que apagas vão para a reciclagem e ficam lá até as apagares de vez.
- Guardamos as versões de cada nota enquanto a nota existir. O teu plano define até onde consegues ver e restaurar o histórico.
- Nunca apagamos notas por falta de pagamento ou por inatividade.
- O endereço IP e o browser de uma sessão ficam guardados enquanto a sessão estiver aberta, e são apagados até 7 dias depois de ela terminar. As contagens de pedidos por endereço IP são apagadas ao fim de uma hora.
- A atividade das ligações (as contagens diárias e as mudanças ao acesso) e o registo das mudanças nas pastas são apagados ao fim de 30 dias.
- A cópia dos registos do servidor é apagada no prazo de 15 dias.
- Os dados na PostHog: os eventos durante 1 ano e as gravações das sessões durante 30 dias. Se apagares a conta, estes dados ficam na PostHog sob o identificador pseudónimo até esse prazo acabar.
- Para apagar a conta, usa "Apagar a minha conta" nas Definições, em "Os teus dados": a conta e tudo o que ela contém são apagados de imediato. Também podes escrever para privacy@caderno.io a partir do email da conta, e apagamo-los até 30 dias depois do pedido. As pastas que partilhas desaparecem também para quem as aceitou. Ficam as alterações que fizeste em notas de outras pessoas, sem o teu nome; o registo das tuas mudanças nas pastas delas, também sem o teu nome, até 30 dias; o registo de atividade da equipa, que guarda o teu nome e email, e que saíste, para os administradores; e os dados na PostHog e na cópia dos registos do servidor, até ao fim dos prazos acima. A Brevo guarda só os registos de envio dos emails que te enviámos, durante 1 mês. As cópias de segurança são substituídas por outras mais recentes, e o que apagaste desaparece delas até 30 dias depois. Durante 30 dias guardamos um identificador irreversível da conta apagada, só para a voltar a apagar se tivermos de repor uma cópia de segurança.

## Os teus direitos

Podes pedir acesso, retificação, apagamento, portabilidade e limitação do tratamento, e opor-te a ele. Podes exportar todas as tuas notas a qualquer momento nas Definições. Para exercer os teus direitos escreve para privacy@caderno.io. Podes também apresentar queixa à Comissão Nacional de Proteção de Dados (CNPD).

## Alterações

Se mudarmos esta política de forma importante, avisamos por email antes de a mudança valer.

Última atualização: 14 de dezembro de 2026.
