# Privacy policy

This policy covers the service we host at caderno.io. Whoever installs the product on their own server is responsible for the data of that installation.

## Who handles your data

Boathouse Mast, Unipessoal Lda ("Boathouse Group"), a company with its registered office in Portugal, VAT number PT517251175. For anything about privacy, write to privacy@caderno.io.

## What we keep

- **Account:** your email and, if you give it, your name.
- **Passkeys:** the public key of each passkey you add and the name you give it. The private key stays on your device.
- **Your notes:** the text of your notes, folders, versions, the recycle bin, the notes you mark as favourites, the order you choose for the notes list and the place you give to a folder other people shared with you.
- **Connections:** the assistants and tokens you connected, with the name you gave them, the scope you chose and when they were used. For tokens we keep only a fingerprint, never the token.
- **Invitations:** the email of the people you share a folder with or invite to a team, so we can send them the invitation.
- **Activity:** daily counts of reads and writes per connection, the changes you make to each connection's access, and the folders created, renamed, moved or deleted in your notebook, with who did it, for 30 days, to show you what each assistant did and what changed in your folders.
- **Emails:** which emails we sent you and when, and your choice about tips and news.
- **Business enquiries:** the name, email, company and message you send through the form on the business page, which reach us by email.
- **Technical logs:** the IP address and browser of each signed-in session, and counts of requests per IP address to stop abuse. The server's error logs do not keep your IP address. We also keep a copy of the server's logs outside the server that runs the app, so that we can find and fix errors. It can contain your account's internal identifier, your name or email, the paths of notes, and the names of folders and connections.

Payments are not live yet, so we collect no billing data. Before we turn them on, we update this policy.

We use no advertising cookies. To understand how the service is used, we use PostHog (see below), which sets no cookies and keeps nothing in your browser. Our cookies keep your session, your language, whether the notebook's sidebar is open and how wide it is (both also kept in your browser's storage), the text size you chose for reading notes, your answer about tips and news between asking to sign in and creating the account (for one hour) and, if you came through an invitation, who invited you. A few cookies last only minutes and serve only to finish signing in with a passkey or an identity provider.

## Your AI assistant

The product never runs AI models on your notes. When you connect an assistant (for example Claude or ChatGPT), that assistant reads and writes the notes the connection's scope allows, and the assistant's provider handles that content under its own terms. You choose, for each connection, what the assistant may see and do, and you can revoke it at any time. Private folders are never visible to any assistant.

## What we use data for, and on what basis

- To provide the service you asked for (performance of the contract).
- To send emails about your account: sign-in, first steps to connect your assistant, limits, security (performance of the contract).
- To send tips and news, only if you say yes; you can leave from any email (consent).
- To protect the service and fix errors (legitimate interest).
- To understand how the service is used, so that we can improve it (legitimate interest).

## Where it is kept and who we share it with

Your notes, your account and the backups are kept on Boathouse Group's own servers, in Portugal. An encrypted copy of the backups is also kept with Cloudflare R2, in the European Union. We encrypt it before it leaves our servers, so Cloudflare cannot read it.

We use four processors:

- **Cloudflare, Inc.** (United States). All traffic between your browser or your assistant and our server goes through Cloudflare's network, which ends the encrypted connection on its servers and encrypts it again on the way to us. Cloudflare therefore handles your IP address and the content of requests as they pass, including the text of the notes you read or write. It handles this data only to provide its service to us, under the data processing agreement it has with us. This can happen on Cloudflare servers outside the European Union, with the safeguards the GDPR requires for international transfers. It also stores the encrypted copy of the backups, in its European Union region.
- **Brevo (Sendinblue SAS)** (France). It sends our emails: it receives your email address and the content of each email we send you.
- **Sentry (Functional Software, Inc.)** (United States), with the data stored in its European Union region, in Germany. It receives technical reports of the errors that happen on the server or in your browser, and the warnings and errors in the server's logs, so that we can fix them. Before we send them, we remove the content, titles and paths of notes, IP addresses and email addresses. Reports from your browser go through our server, so Sentry never sees your IP address.
- **PostHog, Inc.** (United States), with the data stored in its European Union region, in Frankfurt, Germany. From your browser it receives the pages you open, the clicks you make, the kind of browser and device, the screen size, the language and the time zone, and recordings of your sessions in which all text and everything you type is masked, so that we can understand how the service is used. The content, titles and paths of notes and the names of folders never reach PostHog: page addresses reach it without them (for example, "/notes/[...path]"), without searches and without the page title. When you are signed in, PostHog knows you by an identifier we derive from your account, which is not your email or your name. From our server it also receives a count of attempts to create an account while sign-ups are closed, with the page, the language and whether the attempt was by email or through an identity provider, without the email address or the IP address. PostHog sets no cookies and keeps nothing in your browser, and the requests from your browser go through our server, so it never sees your IP address.

We do not sell data or use it for advertising.

## Security

Connections are encrypted (TLS) between you and Cloudflare and between Cloudflare and our server. The disks that hold the database and the backups are encrypted. The server can read your notes, because it needs them to show them to you and to your assistants. There is no end-to-end encryption.

## How long we keep it

- Notes stay until you delete them. Deleted notes go to the recycle bin and stay there until you delete them for good.
- We keep the versions of each note for as long as the note exists. Your plan sets how far back you can see and restore its history.
- We never delete notes for lack of payment or for inactivity.
- The IP address and browser of a session are kept while the session is open, and deleted within 7 days after it ends. Request counts per IP address are deleted after one hour.
- The activity of connections (the daily counts and the changes to access) and the record of changes to folders are deleted after 30 days.
- The copy of the server's logs is deleted within 15 days.
- The data at PostHog: events for 1 year and session recordings for 30 days. If you delete your account, this data stays at PostHog under the pseudonymous identifier until that period ends.
- To delete your account, use "Delete my account" in Settings, under "Your data": the account and everything in it are deleted at once. You can also write to privacy@caderno.io from the account's email address, and we delete them within 30 days of the request. Folders you share go for the people who accepted them too. What stays are the changes you made to other people's notes, without your name; the record of your changes to their folders, also without your name, for up to 30 days; the team's activity log, which keeps your name and email, and that you left, for its admins; and the data at PostHog and in the copy of the server's logs, until the periods above end. Brevo keeps only the sending logs of the emails we sent you, for 1 month. Backups are replaced by newer ones, and what you deleted is gone from them within 30 days after that. For 30 days we keep a one-way identifier of the deleted account, only to delete it again if we restore a backup.

## Your rights

You can ask for access, rectification, erasure, portability and restriction of processing, and you can object to it. You can export all your notes at any time in Settings. To exercise your rights, write to privacy@caderno.io. You can also complain to the Portuguese data protection authority, the Comissão Nacional de Proteção de Dados (CNPD).

## Changes

If we change this policy in an important way, we tell you by email before the change applies.

Last updated: 14 December 2026.
