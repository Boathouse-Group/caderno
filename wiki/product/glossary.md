# Glossary

Terms in alphabetical order. Use them with these meanings everywhere in the wiki, the code and the UI copy. Where the interface uses a word of its own, it follows the term as "UI: English / pt-PT", and that is the only word the interface uses for the concept ([i18n copy rules](../features/i18n.md)).

- **Admin**: a person who runs a team, or the instance admin of a self-hosted install. UI: admin / administrador (never "admin" in pt-PT).
- **API token**: a secret a person creates for an agent that cannot use OAuth. It carries the same scope options as a connection. UI: access token / token de acesso, explained where it appears as a secret key for tools that do not connect through the link. See [API tokens](../features/api-tokens.md).
- **Connection**: one authorization of one agent to one account, with a name (for example "Claude work"), an access level and a folder scope. It has a last-use time and can be revoked. UI: connection / ligação (used for nothing else). See [connections and OAuth](../features/connections-and-oauth.md).
- **Demo folder**: the folder "Demo" every new account starts with, in its language, with notes that show what a note can do, an example playbook and its folder skill. Its notes never count toward the note limit. UI: Demo in both languages. See [onboarding](../features/onboarding.md).
- **Description**: the `description` key of a note's front matter, from the Open Knowledge Format: one sentence that says what the note holds. `search_notes` returns it, and the site shows it under the note's title. No label in the UI. See [decision 0114](../decisions/0114-note-descriptions-from-the-open-knowledge-format.md).
- **Favourite**: a note a person marked with the star, shown first on Home. Each person has their own, also in shared folders and team spaces. UI: favourite / favorito, the section Favourites / Favoritos. See [home and favourites](../features/home-and-favourites.md).
- **Folder**: a node of the note hierarchy. A folder has an owner and can contain notes and other folders. UI: folder / pasta. See [notes and folders](../features/notes-and-folders.md).
- **Home**: the notebook's start page (`/notes`) and the sidebar item that opens it, with the favourites and then the recent notes. UI: Home / Início; the recent notes are Recent / Recentes.
- **Hosted service**: the instance of the app that Boathouse Group operates for people who do not want to run it. Its limits are configuration. See [plans and limits](../features/plans-and-limits.md).
- **Instance admin**: the first account of a self-hosted install, created by the setup wizard. Only the admin sees the instance settings. UI: the settings tab is Installation / Instalação. See [self-hosting](../features/self-hosting.md).
- **Link**: a reference from one note to another, usually a wikilink, and also a web address. UI: link / link (in pt-PT never "ligação", which is a connection).
- **MOC**: map of content. A note that indexes a topic and links to the notes about it. `start_session` returns the MOC of a topic. See [MCP connector](../features/mcp-connector.md).
- **Note**: a markdown document with optional YAML front matter. It lives in one folder. UI: note / nota. The front matter shows as properties / propriedades, and its tags as tags / etiquetas.
- **Passkey**: a sign-in key kept on a device. UI: passkey / chave de acesso. See [sign-in](../features/sign-in.md).
- **Playbook**: a note named `Playbook` directly inside a folder, with the reading order that brings a new conversation to the level of the last one. `start_session` names it, and the built-in skill `session-start-playbook` says how to follow and write one. In a shared folder or a team space it is locked and accepted like a skill. See [decision 0105](../decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md).
- **Private folder**: a folder visible in the web app and invisible to every agent. UI: private / privada. See [private folders and protected notes](../features/private-folders-and-protected-notes.md).
- **Protected note**: a note that agents can read and cannot change. UI: protected / protegida.
- **Recycle bin**: where deleted notes wait until they are restored or purged. Its content does not count toward note limits. UI: recycle bin / reciclagem; bringing something back is restore / restaurar. See [versions and activity](../features/versions-and-activity.md).
- **Revoke**: to end a connection, a token or a member's access at once. UI: revoke / revogar.
- **Scope**: what a connection or token may do. It has an access level (read-only or read-write) and a set of folders (all or a list). The server enforces it on every tool call. UI: never the word itself; the interface says what it can see and do / o que pode ver e fazer.
- **Self-hosted**: running the app on your own machine or server, with no plan limits. UI: the page and every link to it are "Self-hosted" in both languages, kept in English in pt-PT because it is the term technical people search for (the footer, the pricing and companies pages, the page title); one such install is installation / instalação, and a sentence that explains it says "instala no teu servidor". See [self-hosting](../features/self-hosting.md).
- **Settings file**: the JSON file on a self-hosted install's data volume with the choices of the setup wizard and the generated auth secret. See [decision 0023](../decisions/0023-settings-file-and-restart.md).
- **Setup code**: the code printed in the server log on a self-hosted install's first start. Only whoever has it can run the setup wizard. See [decision 0024](../decisions/0024-setup-code-and-first-admin.md).
- **Share**: a record that gives another user read or write access to a folder, once they accept it. UI: share / partilhar, accept / aceitar, decline / recusar; what others share appears under Shared with me / Partilhado comigo, first under Waiting for your answer / À espera da tua resposta. See [folder sharing](../features/folder-sharing.md).
- **Sign in**: to open one's account. UI: sign in / entrar; a password, where one exists, is password / palavra-passe.
- **Sign-in email**: the email a person asks for on the sign-in page, with a 6-digit code to type there and a link that signs in on the device that opens it. UI: code / código, link / link. See [sign-in](../features/sign-in.md) and [decision 0085](../decisions/0085-sign-in-by-a-code-in-the-email.md).
- **Skill**: a note in a reserved folder that gives the assistant instructions for a kind of work. UI: skill / skill. See [skills](../features/skills.md).
- **Team**: people on the team plan, with admins and members, seats and a team space. See [teams](../features/teams.md).
- **Team space**: the team's folder, mounted for every member as `@<team>/…`. UI: team space / espaço da equipa, named without the "@". Its notes belong to the team, and its skills are active for every member. See [decision 0027](../decisions/0027-team-space-owned-by-its-own-account.md).
- **Trial**: the free period of the team plan. UI: trial / experiência.
- **Version**: a snapshot created by every write, tagged with the connection (or the person) that made it. UI: version / versão, listed under History / Histórico. See [versions and activity](../features/versions-and-activity.md).
- **Wikilink**: a link between notes written as double square brackets around a note name. `move_note` keeps wikilinks valid.

## Related

- [Product overview](overview.md)
- [i18n](../features/i18n.md)
