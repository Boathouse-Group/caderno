# O conector

O conector deixa um assistente de IA (Claude, ChatGPT, Cursor, Claude Code, Gemini, Antigravity ou qualquer cliente MCP) ler e escrever no teu caderno. Tu decides, em cada ligação, o que ele pode ver e fazer.

## Ligar

1. Copia o endereço do teu conector: `https://<o teu endereço>/mcp` (está na página das notas e nas Definições).
2. No teu assistente, junta um conector personalizado (ou servidor MCP) com esse endereço. Usa o endereço tal como está, sem `/` no fim. Guias passo a passo: Claude, ChatGPT, Cursor, Claude Code, Gemini, Antigravity e Gemini Enterprise (vê "Ligar" no menu).
3. Entra, dá um nome à ligação e escolhe:
   - **Só ler**, ou **ler e escrever**;
   - **Todas as pastas**, ou só algumas.

As pastas privadas nunca ficam visíveis para nenhum assistente. As notas e pastas protegidas podem ser lidas, nunca mudadas. Nas Definições vês o que cada ligação fez, e podes revogá-la.

Uma pasta que outras pessoas partilham contigo começa no topo do teu caderno, e o ícone dela mostra que é partilhada. Para a pores numa das tuas pastas, abre-a no site e escolhe "Mover". Numa pasta privada nenhum assistente a vê. Numa pasta protegida os assistentes só a podem ler.

Ferramentas sem OAuth (scripts, automações) podem usar um token de API das Definições, enviado como `Authorization: Bearer <token>`.

Assistentes que pedem um client ID e um client secret (como o Gemini Enterprise) usam um cliente OAuth que crias nas Definições, em Assistentes e tokens. O secret só aparece uma vez. Cada entrada por esse cliente passa na mesma pela página de ligação, onde escolhes o que o assistente pode ver e fazer.

## O que o assistente pode fazer

| Ferramenta                 | O que faz                                                                          | Muda notas? |
| -------------------------- | ---------------------------------------------------------------------------------- | ----------- |
| `start_session`            | Encontra a pasta de um tema e devolve a nota-índice, as regras e as notas recentes | Não         |
| `read_note`                | Lê uma nota, o índice dela, ou uma secção                                          | Não         |
| `list_notes`               | Lista notas, por pasta, nome, etiqueta ou data                                     | Não         |
| `list_folders`             | Lista as pastas que a ligação vê                                                   | Não         |
| `list_tags`                | Lista as etiquetas                                                                 | Não         |
| `get_note_metadata`        | Propriedades, etiquetas, links, backlinks, tamanho e datas                         | Não         |
| `search_notes`             | Pesquisa no texto, com excertos                                                    | Não         |
| `list_skills`, `get_skill` | As tuas instruções para o assistente                                               | Não         |
| `write_note`               | Cria uma nota ou substitui o conteúdo                                              | Sim         |
| `edit_note`                | Junta texto no fim ou no início, ou troca um texto, numa secção se for preciso     | Sim         |
| `move_note`                | Move ou muda o nome a uma nota e atualiza os links para ela                        | Sim         |
| `delete_note`              | Põe a nota na reciclagem                                                           | Sim         |
| `move_folder`              | Põe uma pasta que partilharam contigo numa das tuas pastas, ou de volta no topo    | Sim         |
| `delete_folder`            | Apaga uma pasta vazia ou, se pedires, uma com notas, que vão para a reciclagem     | Sim         |

Cada alteração a uma nota fica guardada como versão, que restauras com um clique, e as notas apagadas esperam na reciclagem.

## Exemplos para experimentar

- "Guarda no meu caderno as decisões desta conversa, na pasta Restaurante."
- "O que decidimos da última vez sobre a localização do restaurante?"
- "Faz um plano para o meu projeto e guarda-o como nota."
- "Encontra as minhas notas sobre o orçamento da cozinha."
- "Move a nota Ideias para a pasta Arquivo."

## Limites e segurança

- As escritas podem levar a versão que o assistente leu por último (`expected_version`): se mudaste a nota entretanto, o assistente é avisado para a ler outra vez, em vez de apagar a tua edição.
- As notas muito longas são devolvidas em parte; o assistente lê-as por secção.
- O produto nunca corre IA sobre as tuas notas. O fornecedor do teu assistente trata o que o assistente lê segundo os termos dele.

{{#if support|legal}}
## Suporte

{{#if support}}
Escreve para {{support}}.
{{/if}}
{{#if legal}}
Vê também a política de privacidade e os termos.
{{/if}}
{{/if}}
