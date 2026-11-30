---
description: 'O que é o {{app}}, para que serve e como trabalhas nele com o teu assistente.'
tags: [demo, comecar-aqui]
status: exemplo
---

# Boas-vindas

{{app}} guarda notas em markdown que partilhas com o teu assistente de IA. O teu assistente lê e escreve notas através de um conector. Tu lês e editas as mesmas notas aqui, no browser. Esta pasta Demo mostra o que uma nota sabe fazer, e podes apagá-la quando quiseres.

## Para que serve o caderno

- Trabalho que dura dias ou semanas e precisa do mesmo contexto em cada conversa.
- Decisões que queres deixar escritas, com o porquê e a data.
- Ideias que crescem e se tornam várias notas com links entre si.

No fim de uma conversa longa, pede ao teu assistente para guardar o que decidiram. Na conversa seguinte, ele lê as notas tal como as deixaste.

## O caderno e a memória do teu assistente

Muitos assistentes têm uma memória própria. Serve bem para factos pequenos sobre ti, como o teu nome ou a língua que preferes. O caderno tem outra função: guarda o próprio trabalho.

|                 | A memória do teu assistente                     | Este caderno                                                                                                                        |
| --------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Quem a lê       | Só esse assistente                              | Tu, e cada assistente que ligares                                                                                                   |
| O que guarda    | Factos curtos que o assistente escolheu guardar | Notas longas, em pastas, com links                                                                                                  |
| Como a vês      | Nas definições desse assistente                 | Aqui, em notas que lês e editas                                                                                                     |
| Quando é usada  | Quando o assistente decide                      | Quando o trabalho precisa de uma nota, e o teu assistente lê-a de propósito                                                         |
| Alterações      | Depende do assistente                           | Cada alteração é uma versão que diz de onde veio: de qual dos teus assistentes, do site ou de uma pessoa com quem partilhas a pasta |
| Levá-la contigo | Depende do assistente                           | Exportas todas as tuas notas em markdown, quando quiseres                                                                           |

## Porquê guardar aqui o trabalho

- **Vês tudo.** Cada nota que o teu assistente escreve está aqui. Abre-a, corrige o que saiu mal e acrescenta o que falta.
- **Um caderno, qualquer assistente.** O Claude, o ChatGPT, o Cursor e outros assistentes que aceitam conectores remotos leem as mesmas notas. Um assistente novo começa com o contexto todo.
- **Podes voltar atrás.** Cada alteração é uma versão. Restauras uma versão anterior no Histórico, e uma nota apagada na Reciclagem.
- **Tu decides o que os assistentes veem.** Cada ligação pode só ler, ou ler e escrever, em todas as pastas ou só em algumas. Uma pasta privada fica invisível para todos os assistentes. Uma nota protegida pode ser lida por um assistente, mas nunca alterada.
- **Regras que ficam.** As skills são notas com instruções para o teu assistente. Escreves uma regra uma vez, e os teus assistentes recebem-na em todas as conversas. Vê [[Como funcionam as skills]].
- **As tuas notas continuam tuas.** São markdown simples, o código é aberto, e em Definições, Os teus dados exportas todas as tuas notas.

## Começa em três passos

1. **Liga o teu assistente.** Os passos no Início mostram o link do teu conector e um guia para cada assistente. Também estão em Definições, Assistentes e tokens.
2. **Pede-lhe para guardar alguma coisa.** Por exemplo: "Guarda no meu caderno as decisões desta conversa."
3. **Abre a nota aqui.** Lê-a e corrige-a. O teu assistente vê as tuas alterações da próxima vez.

## Experimenta com esta pasta

Com o teu assistente ligado, cola uma destas frases numa conversa:

- "Arranca a sessão na pasta Demo." O teu assistente lê o MOC da pasta, [[Demo]], e o [[Demo/Playbook|Playbook]] antes de responder.
- "Conhece-me." O teu assistente faz-te algumas perguntas, uma de cada vez, e guarda uma nota sobre ti, "Sobre mim", só com o que confirmares.
- "Guarda esta regra como skill: responde-me em frases curtas." O teu assistente guarda uma skill, e a partir daí os teus assistentes recebem-na em todas as conversas. Encontra-la em Definições, Skills.
- "Desenha os passos do meu projeto atual num diagrama Mermaid, numa nota nova."

## O que uma nota pode ter

- **Front matter**: o bloco entre duas linhas `---` no topo de uma nota. Esta nota tem `tags: [demo, comecar-aqui]` e `status: exemplo`. As etiquetas aparecem por baixo do título, e as outras chaves em Propriedades, por cima do texto.
- **Etiquetas**: as palavras em `tags` no front matter, ou uma palavra depois de `#` no texto. Aparecem por baixo do título, e o teu assistente consegue listar as notas de uma etiqueta.
- **Links**: dois parênteses retos à volta do nome de uma nota criam um link para ela, como [[Diagramas Mermaid]]. Quando mudas aqui o nome de uma nota ou a moves, os links para ela no teu caderno acompanham. Quando é um assistente a mover uma nota, só acompanham os links nas notas que ele pode alterar.
- **Tabelas**, como a de cima.
- **Listas de tarefas**: uma linha que começa por `- [ ]` é uma tarefa, e `- [x]` é uma tarefa feita.
- **Diagramas**: um bloco Mermaid passa a diagrama. Vê [[Diagramas Mermaid]].

As notas só têm texto. Não há anexos, e as imagens de outros sites não são carregadas.

## Esta pasta

- [[Demo]]: o MOC da pasta, o seu mapa de conteúdos.
- [[Diagramas Mermaid]]: como desenhar diagramas e quando ajudam.
- [[Skills incluídas]]: as skills que todos os assistentes recebem, e como acrescentar as tuas.
- [[Como funcionam as skills]]: as skills, e a pasta Skills de um projeto.
- [[Demo/Playbook|Playbook]]: o que o teu assistente lê no início de uma sessão sobre esta pasta.

## Quando acabares

Apaga a pasta: escolhe Demo, por cima do título desta nota, e depois Apagar pasta. As notas vão para a Reciclagem, e a pasta não volta a ser criada. Até lá, estas notas não contam para nenhum limite de notas.
