/** How each AI app is connected: steps, commands and settings files for one portal's address. */
import { msg } from '@dashapp/platform-ui';

export type Place = { id: string; name: string; url: string };
export type ClientGuide = {
  id: string;
  name: string;
  steps: string[];
  /** Something to copy besides the address. */
  copy?: (p: Place) => Array<{ label: string; text: string }>;
  note?: string;
};

export const TOKEN_HOLDER = '<your token>';
/** The name the connection gets in an AI app: "dashapp-crm". */
export const connectorName = (p: Pick<Place, 'id'>) => `dashapp-${p.id}`;
const json = (value: unknown) => JSON.stringify(value, null, 2);

export const GUIDES: ClientGuide[] = [
  {
    id: 'claude',
    name: 'Claude',
    steps: [
      msg('Open Settings, then Connectors, and choose “Add custom connector”.'),
      msg('Give it a name and paste the address above. Leave the advanced settings empty.'),
      msg('Press Connect. This portal opens: check the app, choose your organization and press Allow.'),
      msg('In a chat, turn the connector on and ask, for example, “Who am I here, and what may you do?”.'),
    ],
    note: msg('On a Team or Enterprise plan, an owner of the Claude account adds the connector first; then each person presses Connect.'),
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    steps: [
      msg('Run the command below in a terminal.'),
      msg('Start Claude Code, type /mcp, choose the connection and then “Authenticate”. Your browser opens: choose your organization and press Allow.'),
    ],
    copy: (p) => [{ label: msg('Command'), text: `claude mcp add --transport http ${connectorName(p)} ${p.url}` }],
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    steps: [
      msg('Open Settings, then the page for apps and connectors. Under the advanced settings, turn on developer mode.'),
      msg('Create a connector: give it a name, paste the address above and choose OAuth as the sign-in.'),
      msg('Press Create. This portal opens: check the app, choose your organization and press Allow.'),
      msg('In a new chat, add the connector from the tools menu.'),
    ],
    note: msg('Which plans may add their own connectors, and where the setting is, changes from time to time. ChatGPT’s own help pages have the latest.'),
  },
  {
    id: 'cursor',
    name: 'Cursor',
    steps: [
      msg('Open the file ~/.cursor/mcp.json (or .cursor/mcp.json in a project) and add the part below.'),
      msg('In Cursor’s settings, open the MCP page and press the login button next to the connection. Choose your organization and press Allow.'),
    ],
    copy: (p) => [{ label: 'mcp.json', text: json({ mcpServers: { [connectorName(p)]: { url: p.url } } }) }],
  },
  {
    id: 'vscode',
    name: 'VS Code',
    steps: [
      msg('Make the file .vscode/mcp.json in your project with the part below.'),
      msg('Press Start above the connection in that file and allow the sign-in. Your browser opens: choose your organization and press Allow.'),
    ],
    copy: (p) => [{ label: '.vscode/mcp.json', text: json({ servers: { [connectorName(p)]: { type: 'http', url: p.url } } }) }],
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    steps: [
      msg('Run the command below in a terminal.'),
      msg('Start Gemini CLI and type /mcp auth with the name of the connection. Your browser opens: choose your organization and press Allow.'),
    ],
    copy: (p) => [{ label: msg('Command'), text: `gemini mcp add --transport http ${connectorName(p)} ${p.url}` }],
  },
  {
    id: 'other',
    name: msg('Other apps'),
    steps: [
      msg('Any AI app that can use a remote MCP server over HTTP works. Give it the address above; it finds the sign-in by itself.'),
      msg('An app or script that cannot open a browser uses a personal token instead: make one on the “Personal tokens” page and send it as below.'),
    ],
    copy: (p) => [
      { label: msg('Header'), text: `Authorization: Bearer ${TOKEN_HOLDER}` },
      { label: msg('Settings file'), text: json({ mcpServers: { [connectorName(p)]: { type: 'http', url: p.url, headers: { Authorization: `Bearer ${TOKEN_HOLDER}` } } } }) },
    ],
    note: msg('A token works like your password for these portals. Keep it out of files you share.'),
  },
];
