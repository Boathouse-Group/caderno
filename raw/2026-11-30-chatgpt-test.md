# Test in ChatGPT on the Free plan (2026-11-30)

Source: the owner's test of Caderno in ChatGPT on 2026-11-30, recorded on [#53](https://github.com/Boathouse-Group/caderno/issues/53), and OpenAI's help page for custom MCP servers, read again on the same day. The quotes are short and were checked word for word against the downloaded page. This file is immutable, like the other raw files.

## The test

- **Date:** 2026-11-30.
- **Plan:** ChatGPT Free.
- **Where:** ChatGPT on the web, in Chrome.
- **Steps**, as the owner gave them for the guide: in ChatGPT, open "Plugins", press "Add" and choose "Add custom MCP server"; under "Name", the app's name; under "Connection", keep "Server URL" and paste `https://caderno.io/mcp`; under "Authentication", keep OAuth; tick "I understand and want to continue", press "Create as a plugin" and sign in to the app in the window that opens; then, in a new conversation, ask about the notes.
- **Result:** ChatGPT listed the folders and created a note. Reading and writing both worked.
- **Labels:** OpenAI's page calls the button that opens "Add custom MCP server" "the plus button"; the owner names it "Add", which the guide uses.
- **Not tested:** the ChatGPT mobile app, the desktop app, and the Go, Plus, Pro, Business, Enterprise and Edu plans.

## OpenAI's page, as read on 2026-11-30

- G3. https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-apps-in-chatgpt ("Connecting custom MCP servers in ChatGPT | OpenAI Help Center"), marked "Updated: yesterday" when read on 2026-11-30. The entry G3 of `raw/2026-11-30-comparison-research-rework.md` is the same page; this read adds the quotes below.
  - Plans: "Custom MCP server connections and full MCP support are available for ChatGPT Business and Enterprise/Edu customers on ChatGPT web."; "Full MCP is only available to Business and Enterprise/Edu users, currently."; "Pro users can connect custom MCP servers with read/fetch permissions." The page does not mention the Free, Go or Plus plans.
  - Who adds it: "Only admins and owners can create and publish plugins for custom MCP servers for a Business workspace."; on Enterprise/Edu, "Admins and owners can create and test connections to custom MCP servers."
  - Mobile: "Can I connect custom MCP servers on mobile? No - web only." The page does not mention the desktop app.
  - Developer mode: "You don’t need to turn on Developer Mode first."
  - Steps, in "the current Plugins experience": "Go to Plugins."; "Select the plus button, then select Add custom MCP server."; "Enter a name and, optionally, a description."; "Under Connection, enter your server’s public HTTPS MCP endpoint URL"; "Configure authentication for your server."; "Review the risk warning and select the I understand and want to continue checkbox."; "Select Create as a plugin, then review the discovered tools and metadata."
  - Use: "Use tools exposed by the server, including write actions."
  - OAuth: "If OAuth is configured without offline_access, ChatGPT may lose access after the original authorization expires because refresh-token renewal may be unavailable, and users may need to reauthenticate."

## What the two sources support together

- The app works in ChatGPT on the Free plan, on the web, for reading and writing (the test). OpenAI's page does not name the Free plan.
- On Business, Enterprise and Edu, OpenAI documents the connection and says that admins and owners add it. On Pro, OpenAI documents read and fetch only.
- Adding the server happens on the web: OpenAI says "No - web only" for mobile, and the test was on the web.
- Not supported by either source: Go, Plus, the mobile app and the desktop app.
