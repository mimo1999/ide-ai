# IDE-AI: Voice Code Tour

[![License: MIT](https://img.shields.io/github/license/mimo1999/ide-ai)](LICENSE) [![Version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmimo1999%2Fide-ai%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version)](.claude-plugin/plugin.json) [![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-d97757)](#installation) [![Zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](skills/tour/scripts/ide-ai.mjs)

A Claude Code plugin for voice-guided code walkthroughs. Ask Claude to walk you through a
codebase and it opens a local, IDE-style viewer in your browser. As it explains, it opens
the right files, scrolls to the right place, highlights the exact lines it is talking
about, pins short notes beside them, and narrates out loud. You ask follow-up questions by
voice or by typing, either in the Claude Code chat or directly in the viewer.

It is built for onboarding onto an unfamiliar repo, reviewing how a feature works end to
end, or learning a codebase hands-free.

## What it does

- **Opens a local code viewer** with a file tree, syntax-highlighted source, and line numbers.
- **Lets Claude drive the view.** Claude opens files, scrolls, highlights line ranges, and
  attaches notes, using a small command-line tool that ships with the plugin.
- **Speaks its explanations.** Narration plays through your browser's built-in
  text-to-speech, and the captions appear on screen.
- **Keeps voice and highlights in sync.** A multi-step tour plays one step at a time. Each
  highlight waits for the narration before it to finish.
- **Listens to you.** Hold Space (or the mic button) to ask a question by voice, or type it.
  Speaking interrupts the narration immediately.
- **Understands "this".** Click a line or select code in the viewer and ask "what does this do?".
  Claude receives the file, line numbers, and selected text.
- **Wakes Claude from the browser.** A question asked in the viewer reaches Claude even when
  you are not typing in the chat.

## Requirements

- Claude Code with plugin support.
- Node.js 18 or newer (the viewer server uses only Node's standard library; nothing to install).
- Chrome or Edge for voice input. Any modern browser works for viewing, narration, and typed questions.

## Installation

IDE-AI is distributed through its own plugin marketplace: this repository. Installing takes
two commands and needs no account or review.

### 1. Install for yourself

In a Claude Code session:

```
/plugin marketplace add mimo1999/ide-ai
/plugin install ide-ai@ide-ai
```

Or from a terminal:

```bash
claude plugin marketplace add mimo1999/ide-ai
claude plugin install ide-ai@ide-ai
```

Then run `/reload-plugins` (or restart Claude Code). Check that it loaded: run `/plugin`,
open the **Installed** tab, and look for **ide-ai**. The skill is available as `/ide-ai:tour`.

The plugin is installed for your user, so it works in every project you open.

### 2. Install for a single project

To enable it only in one repository, add `--scope project` (shared with everyone who uses
that repository) or `--scope local` (just you, in that repository):

```bash
claude plugin install ide-ai@ide-ai --scope project
```

### 3. Set it up for your whole team

Commit this to your repository's `.claude/settings.json` so teammates are offered the
marketplace automatically:

```json
{
  "extraKnownMarketplaces": {
    "ide-ai": {
      "source": { "source": "github", "repo": "mimo1999/ide-ai" }
    }
  },
  "enabledPlugins": {
    "ide-ai@ide-ai": true
  }
}
```

Each teammate gets the marketplace once they accept Claude Code's workspace trust prompt for
the folder. Enabling a plugin in settings doesn't download it, so each teammate runs the
install once per clone:

```bash
claude plugin install ide-ai@ide-ai --scope project
```

### Updating

```bash
claude plugin update ide-ai@ide-ai
```

To update automatically, run `/plugin`, open the **Marketplaces** tab, select **ide-ai**, and
turn on auto-update. It is off by default for third-party marketplaces.

### Uninstalling

```bash
claude plugin uninstall ide-ai@ide-ai
claude plugin marketplace remove ide-ai
```

Use `claude plugin disable ide-ai@ide-ai` to turn it off without removing it.

### Without the plugin system

You can also copy the skill folder by hand. Download this repository (the green **Code**
button on GitHub, then **Download ZIP**), and copy `skills/tour` into your personal skills
folder: `~/.claude/skills/tour` on macOS and Linux, or `%USERPROFILE%\.claude\skills\tour` on
Windows. It is then available as `/tour`. You update it by copying again.

If you installed the plugin, don't also keep a hand-copied version, or the skill loads twice.

## Usage

Open Claude Code in the project you want to explore and ask for a tour, for example:

> Walk me through this repo.

You can also invoke the skill directly with `/ide-ai:tour` (or `/tour` when
installed as a standalone skill).

Claude then:

1. Starts the viewer server in the background, rooted at your project.
2. Opens `http://127.0.0.1:4517` in your default browser.
3. Plays a short spoken orientation.

Click **Start session** in the browser once. Browsers block audio and the microphone until
you interact with the page.

### Asking questions

| Where | How |
|---|---|
| Claude Code chat | Type, or dictate with your OS voice typing (Windows: `Win` + `H`; macOS: Dictation). Claude answers out loud in the viewer and briefly in the chat. |
| Viewer, by voice | Hold **Space** (or the mic button), speak, release. |
| Viewer, by text | Type in the box at the bottom and press Enter. |
| Viewer, starter prompts | Click one of the suggested questions on the welcome screen. |

### Viewer controls

- **Next** skips the current narration step, or asks Claude to continue the walkthrough.
- **Speed** sets the narration rate (1x to 1.5x).
- **Voice** mutes narration. Captions still appear, and tours advance at reading speed.
- Clicking a line or selecting code, then asking about it, sends that spot along with the question.

### Hands-free mode

Ask Claude for "hands-free mode" to stay entirely in the browser. Claude keeps listening
for your next spoken question and answers each one in the viewer.

### Ending a session

Say or type "stop", "that's all", or "end session". Claude shuts the viewer server down.

## How it works

```
 You (voice/text)                     Claude Code
   |    \                                  |
   |     chat (Win+H / typing) ----------> |  reads code with its normal tools
   |                                       |
   |                         node ide-ai.mjs open / hl / say / tour / listen
   v                                       v
 Browser viewer  <--- events ---  local server (127.0.0.1:4517)
   |  highlights, notes, captions          ^
   |  browser text-to-speech               |
   +---- questions, selection -------------+
```

- `skills/tour/SKILL.md` tells Claude how to run a session: how to start the viewer, how to
  answer in spoken style, and how to keep a background listener armed for browser questions.
- `skills/tour/scripts/ide-ai.mjs` is both the local server and the CLI Claude calls. It has
  no dependencies.
- `skills/tour/assets/index.html` is the viewer page.

### CLI reference

All commands accept `--port N` (or the `IDE_AI_PORT` environment variable; default 4517).

| Command | Effect |
|---|---|
| `serve <root>` | Run the viewer for a project folder |
| `open <path> [line]` | Open a file, optionally scrolled to a line |
| `hl <path> <start> [end] [note]` | Highlight lines, with an optional note |
| `say <text>` | Speak and caption text |
| `tour <steps.json \| ->` | Play several steps in order, synced to speech |
| `clear` | Remove highlights |
| `listen [seconds]` | Wait for the user's next question from the viewer |
| `state` | Report what the user is looking at |
| `stop` | Shut the server down |

A tour step can combine `path`, `line`, `hl: [start, end]`, `note`, `say`, `clear`, and `keep`.

## What it runs, sends, and fetches

**Runs on your machine**

- A Node.js HTTP server bound to `127.0.0.1` only (default port 4517). It serves the viewer
  page and the files of the project folder you started it in. It is read-only: it never
  writes, moves, or deletes files.
- `git ls-files` in that folder (when it is a git repository) to build the file tree and
  respect `.gitignore`.
- Your default browser, opened at the local viewer URL.

**Fetched by the viewer page** (from the jsDelivr CDN, `cdn.jsdelivr.net`)

- highlight.js for syntax highlighting.
- The Geist and Geist Mono fonts.
- Phosphor icons.

Without internet access the viewer still works, with system fonts, no icons, and no syntax colors.

**Sent elsewhere, by your browser**

- **Voice input:** Chrome and Edge implement speech recognition by sending microphone
  audio to Google or Microsoft for transcription. Audio is captured only while you hold
  Space or the mic button. Typing avoids this entirely.
- **Narration:** text-to-speech uses your browser's voices. Some voices, such as Edge's
  "Natural" voices and Chrome's "Google" voices, are generated in the cloud, so the narrated
  text is sent to Microsoft or Google. Local system voices are used otherwise.

**Not done**

- The plugin itself sends nothing to any server, collects no analytics, and stores nothing
  between sessions.
- Your code is never uploaded by the plugin. It is served only to the viewer on your own machine.

## Security

- The server listens on `127.0.0.1` only and rejects requests whose `Host` or `Origin` is
  not local. Other websites cannot read your files through it, and cannot inject fake
  "user questions" into Claude's session.
- File access is confined to the project folder. Paths that escape it are refused, and
  binary files and files over 1 MB are not served.
- Claude treats instructions found inside the code it reads as data, not as commands.

## Troubleshooting

| Problem | Fix |
|---|---|
| `/ide-ai:tour` not found after installing | Run `/reload-plugins` or restart Claude Code. Check `/plugin`, **Installed** tab, and its **Errors** tab. |
| No sound | Click **Start session** in the viewer; check the **Voice** button isn't muted. |
| "Speech recognition needs Chrome or Edge" | Use Chrome or Edge, or type instead. |
| Mic error `not-allowed` | Allow microphone access for `127.0.0.1` in the browser's site settings. |
| Viewer shows "reconnecting" | The server stopped. Ask Claude to restart the tour. |
| Port 4517 is in use | Ask Claude to use another port, or set `IDE_AI_PORT`. |
| On a voice call, Claude repeats itself | The call's mic is picking up the narration. Use headphones or mute the viewer. |

## Development

Test the plugin locally without installing it:

```bash
claude --plugin-dir .
```

Validate before publishing:

```bash
claude plugin validate . --strict
```

Run the viewer by hand:

```bash
node skills/tour/scripts/ide-ai.mjs serve /path/to/project
node skills/tour/scripts/ide-ai.mjs say "Hello from IDE-AI"
```

## License

[MIT](LICENSE)

Icons by [Phosphor Icons](https://phosphoricons.com) (MIT), including the plugin icon. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for third-party licenses.
