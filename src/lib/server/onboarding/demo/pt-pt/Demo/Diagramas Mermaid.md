---
description: 'Como transformar umas linhas de texto num diagrama, com exemplos.'
tags: [demo, diagramas]
---

# Diagramas Mermaid

O Mermaid transforma umas linhas de texto num diagrama. O texto fica na nota, por isso tu e o teu assistente podem ambos alterá-lo. O browser desenha o diagrama quando abres a nota. De volta ao MOC da pasta: [[Demo]].

## Como se faz

Escreve um bloco de código com a linguagem `mermaid`:

````markdown
```mermaid
flowchart LR
    A[Ideia] --> B[Nota]
```
````

Ou pede ao teu assistente: "Desenha isto num diagrama Mermaid, na nota." Ele escreve o bloco por ti.

## Um fluxo

Como uma decisão vai de uma conversa até ao caderno.

```mermaid
flowchart TD
    A[Conversa com o teu assistente] --> B{Decidiram alguma coisa?}
    B -- Sim --> C[O assistente guarda-a numa nota]
    B -- Ainda não --> A
    C --> D[Tu lês e corriges no browser]
    D --> E[A conversa seguinte parte da nota]
```

## Uma sequência

O que acontece quando pedes ao teu assistente para arrancar uma sessão nesta pasta.

```mermaid
sequenceDiagram
    participant Tu
    participant Assistente
    participant Caderno
    Tu->>Assistente: Arranca a sessão na pasta Demo
    Assistente->>Caderno: start_session
    Caderno-->>Assistente: MOC, skills da pasta, playbook
    Assistente->>Caderno: read_note Playbook
    Assistente-->>Tu: Uma resposta com o contexto
```

## Um mapa desta pasta

```mermaid
flowchart LR
    MOC[Demo] --> W[Boas-vindas]
    MOC --> M[Diagramas Mermaid]
    MOC --> B[Skills incluídas]
    MOC --> H[Como funcionam as skills]
    MOC --> P[Playbook]
    P --> S[Skills/playbook]
```

## Quando um diagrama ajuda

- Um processo: quem faz o quê, e por que ordem.
- As opções de uma decisão, e onde leva cada uma.
- Um mapa das notas de um projeto.
- Um plano com datas: o Mermaid também desenha cronologias e diagramas de Gantt.

## Dicas

- Faz cada diagrama pequeno. Dois diagramas pequenos leem-se melhor do que um grande.
- Um diagrama mais largo do que a página desliza para o lado.
- Quando um diagrama tem um erro, a nota diz que não o conseguiu desenhar e mostra o texto, para o poderes corrigir.
- A sintaxe completa está em mermaid.js.org.
