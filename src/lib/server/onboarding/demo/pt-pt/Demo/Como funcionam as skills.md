---
description: 'Onde fica uma skill, a quem se aplica e como escreves uma.'
tags: [demo, skills]
---

# Como funcionam as skills

Uma skill é uma nota que diz ao teu assistente como fazer um tipo de trabalho. Fica diretamente numa pasta chamada Skills. Não há um formato nem um editor especiais: escreves uma skill como qualquer nota, e o teu assistente também. De volta ao MOC da pasta: [[Demo]].

## Onde fica uma skill

| Onde                         | Vale para                                  |
| ---------------------------- | ------------------------------------------ |
| `Skills/` no topo do caderno | Todas as conversas                         |
| `<pasta>/Skills/`            | Essa pasta e as suas subpastas             |
| Incluída                     | Todos os cadernos, vê [[Skills incluídas]] |

## A skill desta pasta

Esta pasta tem a sua própria pasta Skills, com uma skill: [[Demo/Skills/playbook|playbook]]. Diz uma só coisa: lê a nota Playbook da pasta para saberes que notas ler e por que ordem. A lista de leitura está no [[Demo/Playbook|Playbook]], por isso muda num só sítio.

Pede ao teu assistente para "escrever um playbook para esta pasta" em qualquer uma das tuas pastas, e ele escreve as duas notas por ti.

## Como o teu assistente encontra as skills

- Quando se liga, o teu assistente recebe a lista das skills, com o nome de cada uma e quando a usar.
- Quando o trabalho começa num tema, chama `start_session`. Isso dá-lhe o MOC da pasta, as skills da pasta completas e o nome do seu playbook.
- Também pode listar as skills e ler qualquer uma delas a qualquer momento.

## Escrever uma boa skill

- Uma skill para um tipo de trabalho.
- Uma `description` que diz, numa frase, quando usar a skill.
- Passos curtos, pela ordem em que acontecem.
- Os factos de um projeto ficam nas notas do projeto. Uma skill guarda a maneira de fazer o trabalho.

## Skills e segurança

- As skills são as únicas notas que o teu assistente recebe como instruções. Todas as outras notas lhe chegam como informação para ler.
- Uma skill numa pasta privada fica invisível para os assistentes, como qualquer nota que lá esteja.
- Protege uma pasta Skills quando quiseres que os assistentes leiam as regras e nunca as mudem.
