---
description: 'As skills que todos os assistentes recebem e o que cada uma faz.'
tags: [demo, skills]
---

# Skills incluídas

{{app}} traz skills que todos os assistentes recebem, em todos os cadernos. Uma skill é um conjunto de instruções para o teu assistente: quando a usar e como fazer o trabalho. Encontras estas em Definições, Skills, em Skills incluídas. De volta ao MOC da pasta: [[Demo]].

## As skills incluídas

| Skill                    | O que faz                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `using-the-notebook`     | Como ler e escrever notas pelas ferramentas: arrancar primeiro uma sessão, ler só a secção de que precisa e nunca escrever por cima das tuas alterações.                        |
| `note-conventions`       | Como as notas se chamam, se organizam, se dividem e se ligam: uma nota principal por tema, um MOC por pasta, notas mais pequenas a partir dos 15 000 caracteres, mais ou menos. |
| `save-session-decisions` | O que fazer quando dizes "guarda isto": cada decisão com o porquê e a data, e a secção "Onde está o trabalho" do MOC reescrita.                                                 |
| `session-start-playbook` | Como seguir o playbook de uma pasta no início de uma sessão, e como escrever um. Vê [[Demo/Playbook]].                                                                          |
| `welcome-interview`      | Fica a conhecer-te com algumas perguntas e guarda uma nota "Sobre mim", só com o que confirmares.                                                                               |

Estão escritas em inglês. O teu assistente responde-te na mesma em português.

## Mudar uma skill incluída

1. Abre Definições, Skills.
2. Em Skills incluídas, escolhe Editar na skill. Isto cria a tua cópia, uma nota na pasta Skills no topo do teu caderno, e abre-a.
3. Muda o texto e guarda. A partir daí, os teus assistentes recebem a tua cópia em vez da incluída.

- Para desfazer, escolhe Voltar ao original. A tua cópia vai para a Reciclagem, e os teus assistentes voltam a receber o texto incluído.
- Quando sai uma versão mais recente do original, o cartão da skill avisa. A tua cópia mantém o teu texto: compara os dois e decide.

## Acrescentar uma skill para tudo

Uma skill na pasta Skills no topo do teu caderno vale para todas as conversas. Há duas maneiras de acrescentar uma:

- **Em Definições, Skills**: em Nova skill, dá-lhe um nome, diz quando o teu assistente a deve usar, escolhe Em todo o lado e escreve as instruções.
- **Pede ao teu assistente**: "Guarda esta regra como skill: responde-me em frases curtas." Ele escreve a nota da skill por ti.

Uma nota de skill começa com front matter:

```markdown
---
name: respostas-curtas
description: Usa em todas as conversas comigo.
---

Responde em frases curtas. Pergunta antes de escreveres uma nota longa.
```

`name` é o nome da skill, em minúsculas e com hífenes. `description` diz ao teu assistente, numa frase, quando a deve usar.

Para regras que valem só para um projeto, vê [[Como funcionam as skills]].
